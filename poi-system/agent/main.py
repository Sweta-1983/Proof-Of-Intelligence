"""LangGraph state machine for the PoI 7-layer pipeline.

Flow: reason -> validate -> [route_by_risk]
  low/medium    -> stake -> attest -> execute -> END
  high/critical -> governance_hitl -> stake -> attest -> execute -> END
  failed        -> blocked -> END
"""

from __future__ import annotations

import logging
import os
from typing import Any, Literal, Optional

from langgraph.graph import StateGraph, END
from typing_extensions import TypedDict

from schemas.artifact import IntelligenceArtifact, RiskCategory
from intelligence import generate_artifact, generate_artifact_mock, get_llm
from validator import validate_artifact
from governance import check_governance, cerebrum_hitl_approval, requires_hitl
from chain import (
    stake_wusd_async, submit_attestation_async,
    update_attestation_status_async, release_stake_async, slash_stake_async,
    execute_via_agent_async,
    orchestrator_start_async, orchestrator_update_async,
)
from audit import log_step
from reward_learning import record_outcome

logger = logging.getLogger("poi.agent")

DEFAULT_AGENT_ID = os.getenv("POI_AGENT_ID", "")


class PoIState(TypedDict):
    user_request: str
    artifact: Optional[dict]
    validation_result: Optional[dict]
    governance_result: Optional[dict]
    stake_id: Optional[str]
    attestation_id: Optional[str]
    is_approved: bool
    execution_result: Optional[dict]
    error: Optional[str]
    orchestrator_flow_id: Optional[str]
    job_id: Optional[str]


async def reason_node(state: PoIState) -> dict:
    """Layer 1: Generate an Intelligence Artifact from the user request (LLM)."""
    user_request = state["user_request"]
    agent_id = os.getenv("_POI_AGENT_ID_OVERRIDE") or DEFAULT_AGENT_ID

    use_mock = os.getenv("POI_USE_MOCK", "0") == "1"
    if use_mock:
        artifact = generate_artifact_mock(user_request, agent_id)
    else:
        artifact = generate_artifact(user_request, agent_id)

    artifact_dict = artifact.model_dump(mode="json")

    orch = await orchestrator_start_async(
        user_request=user_request,
        agent_id=agent_id,
        artifact_hash=artifact.compute_hash(),
        risk_category=artifact.risk_category.value,
    )
    flow_id = orch.get("flow_id", "")

    log_step(
        step_name="reason",
        agent_id=agent_id,
        artifact_hash=artifact.compute_hash(),
        input_data={"user_request": user_request},
        output_data={"artifact_id": artifact.artifact_id, "risk": artifact.risk_category.value, "detail": f"Risk: {artifact.risk_category.value}, Confidence: {artifact.confidence_score:.0%}"},
        job_id=state.get("job_id"),
    )
    return {"artifact": artifact_dict, "orchestrator_flow_id": flow_id}


async def validate_node(state: PoIState) -> dict:
    """Layer 2: Validate the Intelligence Artifact (rules + LLM meta-agent)."""
    artifact = IntelligenceArtifact(**state["artifact"])
    flow_id = state.get("orchestrator_flow_id", "")

    use_mock = os.getenv("POI_USE_MOCK", "0") == "1"
    llm = None if use_mock else get_llm()
    result = validate_artifact(artifact, llm=llm)

    if flow_id:
        await orchestrator_update_async(flow_id, "validation_passed", str(result["passed"]).lower())

    log_step(
        step_name="validate",
        agent_id=artifact.agent_id,
        artifact_hash=artifact.compute_hash(),
        input_data={"artifact_id": artifact.artifact_id},
        output_data={**result, "detail": "Passed" if result["passed"] else f"Failed: {', '.join(result.get('issues', [])[:2])}"},
        status="ok" if result["passed"] else "failed",
        job_id=state.get("job_id"),
    )
    return {"validation_result": result}


async def governance_hitl_node(state: PoIState) -> dict:
    """Layer 4: Governance check + HITL approval for high/critical risk."""
    artifact = IntelligenceArtifact(**state["artifact"])
    gov_result = check_governance(artifact)

    approved = gov_result["passed"]
    if approved and gov_result["hitl_required"]:
        approved = await cerebrum_hitl_approval(artifact)

    gov_result["approved"] = approved

    log_step(
        step_name="governance_hitl",
        agent_id=artifact.agent_id,
        artifact_hash=artifact.compute_hash(),
        output_data={**gov_result, "detail": "Approved by HITL" if approved else "Rejected by governance"},
        status="approved" if approved else "rejected",
        job_id=state.get("job_id"),
    )
    return {"governance_result": gov_result, "is_approved": approved}


async def stake_node(state: PoIState) -> dict:
    """Layer 3: Stake WUSD proportional to risk tier."""
    artifact = IntelligenceArtifact(**state["artifact"])
    attestation_id = state.get("attestation_id") or "pending"
    flow_id = state.get("orchestrator_flow_id", "")

    stake_id = await stake_wusd_async(
        agent_id=artifact.agent_id,
        attestation_id=attestation_id,
        amount=artifact.stake_amount,
    )

    if flow_id:
        await orchestrator_update_async(flow_id, "stake_id", stake_id)

    log_step(
        step_name="stake",
        agent_id=artifact.agent_id,
        artifact_hash=artifact.compute_hash(),
        output_data={"stake_id": stake_id, "amount": artifact.stake_amount, "detail": f"Staked {artifact.stake_amount} WUSD"},
        job_id=state.get("job_id"),
    )
    return {"stake_id": stake_id}


async def attest_node(state: PoIState) -> dict:
    """Layer 5: Submit artifact hash to WeilChain attestation registry."""
    artifact = IntelligenceArtifact(**state["artifact"])
    validation = state.get("validation_result") or {}
    flow_id = state.get("orchestrator_flow_id", "")

    attestation_id = await submit_attestation_async(
        agent_id=artifact.agent_id,
        artifact_hash=artifact.compute_hash(),
        risk_category=artifact.risk_category.value,
        validation_passed=validation.get("passed", False),
    )

    if flow_id:
        await orchestrator_update_async(flow_id, "attestation_id", attestation_id)

    log_step(
        step_name="attest",
        agent_id=artifact.agent_id,
        artifact_hash=artifact.compute_hash(),
        output_data={"attestation_id": attestation_id, "detail": f"Hash attested on-chain"},
        job_id=state.get("job_id"),
    )
    return {"attestation_id": attestation_id}


async def execute_node(state: PoIState) -> dict:
    """Layer 6: Execute tool calls via Cerebrum agent / MCP / mock."""
    artifact = IntelligenceArtifact(**state["artifact"])
    stake_id = state.get("stake_id")
    attestation_id = state.get("attestation_id")

    tool_calls = [
        {
            "tool_name": tc.tool_name,
            "parameters": tc.parameters,
            "expected_outcome": tc.expected_outcome,
        }
        for tc in artifact.predicted_tool_calls
    ]

    agent_result = await execute_via_agent_async(tool_calls)

    exec_result = {
        "status": agent_result.get("status", "success"),
        "artifact_id": artifact.artifact_id,
        "tool_calls_executed": [tc.tool_name for tc in artifact.predicted_tool_calls],
        "execution_method": agent_result.get("method", "unknown"),
        "execution_detail": agent_result,
    }

    exec_status = "success" if exec_result["status"] == "success" else "failed"
    if attestation_id:
        await update_attestation_status_async(attestation_id, exec_status)
    if stake_id:
        if exec_status == "success":
            await release_stake_async(stake_id)
            record_outcome(artifact.agent_id, "released", artifact.risk_category.value, artifact.stake_amount)
        else:
            await slash_stake_async(stake_id)
            record_outcome(artifact.agent_id, "slashed", artifact.risk_category.value, artifact.stake_amount)

    flow_id = state.get("orchestrator_flow_id", "")
    if flow_id:
        await orchestrator_update_async(flow_id, "execution_status", exec_status)

    log_step(
        step_name="execute",
        agent_id=artifact.agent_id,
        artifact_hash=artifact.compute_hash(),
        output_data={**exec_result, "detail": f"Executed via {exec_result.get('execution_method', 'unknown')}"},
        job_id=state.get("job_id"),
    )
    return {"execution_result": exec_result}


def blocked_node(state: PoIState) -> dict:
    """Terminal node: validation failed, execution blocked."""
    artifact_data = state.get("artifact") or {}
    agent_id = artifact_data.get("agent_id", "unknown")
    risk_category = artifact_data.get("risk_category", "low")
    validation = state.get("validation_result") or {}

    record_outcome(agent_id, "blocked", risk_category, 0.0)

    log_step(
        step_name="blocked",
        agent_id=agent_id,
        output_data={"reason": "validation_failed", "issues": validation.get("issues", []), "detail": "Blocked by validation"},
        status="blocked",
        job_id=state.get("job_id"),
    )
    return {
        "execution_result": {
            "status": "blocked",
            "reason": "validation_failed",
            "issues": validation.get("issues", []),
        }
    }


def route_after_validation(state: PoIState) -> Literal["stake", "governance_hitl", "blocked"]:
    """Conditional edge after validation node."""
    validation = state.get("validation_result") or {}
    if not validation.get("passed", False):
        return "blocked"

    artifact = IntelligenceArtifact(**state["artifact"])
    if requires_hitl(artifact):
        return "governance_hitl"
    return "stake"


def route_after_governance(state: PoIState) -> Literal["stake", "blocked"]:
    """Conditional edge after governance HITL node."""
    if state.get("is_approved", False):
        return "stake"
    return "blocked"


def build_graph() -> StateGraph:
    """Construct the PoI LangGraph state machine."""
    graph = StateGraph(PoIState)

    graph.add_node("reason", reason_node)
    graph.add_node("validate", validate_node)
    graph.add_node("governance_hitl", governance_hitl_node)
    graph.add_node("stake", stake_node)
    graph.add_node("attest", attest_node)
    graph.add_node("execute", execute_node)
    graph.add_node("blocked", blocked_node)

    graph.set_entry_point("reason")

    graph.add_edge("reason", "validate")
    graph.add_conditional_edges("validate", route_after_validation)
    graph.add_conditional_edges("governance_hitl", route_after_governance)
    graph.add_edge("stake", "attest")
    graph.add_edge("attest", "execute")
    graph.add_edge("execute", END)
    graph.add_edge("blocked", END)

    return graph


def compile_graph():
    """Build and compile the graph into a runnable."""
    return build_graph().compile()


async def run_poi_pipeline(user_request: str, job_id: str | None = None, agent_id: str | None = None) -> dict:
    """Run the full PoI pipeline for a user request. Returns final state."""
    import os as _os
    if agent_id:
        _os.environ["_POI_AGENT_ID_OVERRIDE"] = agent_id
    else:
        _os.environ.pop("_POI_AGENT_ID_OVERRIDE", None)

    app = compile_graph()
    initial_state: PoIState = {
        "user_request": user_request,
        "artifact": None,
        "validation_result": None,
        "governance_result": None,
        "stake_id": None,
        "attestation_id": None,
        "is_approved": False,
        "execution_result": None,
        "error": None,
        "orchestrator_flow_id": None,
        "job_id": job_id,
    }
    final_state = await app.ainvoke(initial_state)
    return final_state


if __name__ == "__main__":
    import asyncio
    import sys

    logging.basicConfig(level=logging.INFO, format="%(name)s | %(message)s")

    request = " ".join(sys.argv[1:]) if len(sys.argv) > 1 else "Check my WUSD balance"
    sep = "=" * 60
    print(f"\n{sep}")
    print(f"PoI Pipeline - request: {request}")
    print(f"{sep}\n")

    result = asyncio.run(run_poi_pipeline(request))

    print(f"\n{sep}")
    print("Final state:")
    print(f"  Artifact ID:  {result['artifact']['artifact_id']}")
    print(f"  Risk:         {result['artifact']['risk_category']}")
    print(f"  Validated:    {result['validation_result']['passed']}")
    print(f"  Stake ID:     {result.get('stake_id', 'N/A')}")
    print(f"  Attestation:  {result.get('attestation_id', 'N/A')}")
    print(f"  Execution:    {result['execution_result']['status']}")
    print(f"{sep}\n")
