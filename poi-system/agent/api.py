"""PoI Dashboard API — FastAPI backend for the React frontend.
Run: uvicorn api:app --port 8080 --reload
"""

from __future__ import annotations

import asyncio
import logging
import os
import uuid
from pathlib import Path
from typing import Optional

_env_file = Path(__file__).parent / ".env"
if _env_file.exists():
    for line in _env_file.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, _, val = line.partition("=")
            os.environ.setdefault(key.strip(), val.strip())

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from audit import get_audit_trail, _audit_log, subscribe, unsubscribe, _notify_subscribers
from main import run_poi_pipeline
from governance import hitl_pending, _mock_hitl_decisions, _decided_flow_ids
from chain import (
    check_governance_status_async,
    _weil_execute,
    GOVERNANCE_CONTRACT,
    USE_LIVE,
)

logging.basicConfig(level=logging.INFO, format="%(name)s | %(message)s")

app = FastAPI(title="PoI Dashboard API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_pipeline_jobs: dict[str, dict] = {}


class PipelineRequest(BaseModel):
    user_request: str
    agent_id: Optional[str] = None


class HITLDecision(BaseModel):
    namespace: str
    flow_id: str
    decision: str  # "approved" or "rejected"


class ModelSwitch(BaseModel):
    provider: str = "ollama"
    model: str = "llama3.1:8b"


_STEP_LABELS = {
    "reason": "LLM generating Intelligence Artifact...",
    "validate": "Validating artifact (rules + LLM meta-agent)...",
    "governance_hitl": "Awaiting human approval (HITL)...",
    "stake": "Staking WUSD on-chain...",
    "attest": "Submitting attestation to WeilChain...",
    "execute": "Executing tool calls...",
    "blocked": "Pipeline blocked by validation",
}


async def _run_pipeline_bg(job_id: str, user_request: str, agent_id: Optional[str] = None):
    """Run pipeline in background; blocks during HITL."""
    try:
        audit_start = len(_audit_log)
        result = await run_poi_pipeline(user_request, job_id=job_id, agent_id=agent_id)
        _pipeline_jobs[job_id]["status"] = "completed"
        _pipeline_jobs[job_id]["result"] = result
        _pipeline_jobs[job_id]["audit"] = list(_audit_log[audit_start:])
        _notify_subscribers(job_id, {"type": "done", "status": "completed"})
    except Exception as e:
        _pipeline_jobs[job_id]["status"] = "failed"
        _pipeline_jobs[job_id]["error"] = str(e)
        _notify_subscribers(job_id, {"type": "done", "status": "failed", "error": str(e)})


@app.post("/api/pipeline/run")
async def pipeline_run(req: PipelineRequest):
    """Start pipeline in background, return job_id."""
    job_id = str(uuid.uuid4())[:8]

    _pipeline_jobs[job_id] = {
        "status": "running",
        "user_request": req.user_request,
        "result": None,
        "audit": None,
        "error": None,
        "current_step": "reasoning",
        "step_detail": "LLM generating Intelligence Artifact...",
        "completed_steps": [],
        "_audit_start": len(_audit_log),
    }

    asyncio.create_task(_run_pipeline_bg(job_id, req.user_request, req.agent_id))

    return {"job_id": job_id, "status": "running"}


@app.get("/api/pipeline/status/{job_id}")
async def pipeline_status(job_id: str):
    """Check pipeline status with live step progress."""
    job = _pipeline_jobs.get(job_id)
    if not job:
        return {"status": "not_found"}

    if job["status"] == "running":
        audit_start = job.get("_audit_start", 0)
        recent_steps = [e["step"] for e in _audit_log[audit_start:]]
        completed_steps = [s for s in recent_steps if s in _STEP_LABELS]
        current_step = completed_steps[-1] if completed_steps else "reasoning"
        is_hitl_pending = any(p for p in hitl_pending if p["flow_id"] not in _decided_flow_ids)
        if is_hitl_pending and "governance_hitl" not in completed_steps:
            current_step = "governance_hitl"
        job["current_step"] = current_step
        job["step_detail"] = _STEP_LABELS.get(current_step, "Processing...")
        job["completed_steps"] = completed_steps

    return job


@app.get("/api/pipeline/stream/{job_id}")
async def pipeline_stream(job_id: str):
    """SSE stream of pipeline step events."""
    import json as _j

    async def event_generator():
        q = subscribe(job_id)
        try:
            while True:
                try:
                    event = await asyncio.wait_for(q.get(), timeout=30.0)
                    yield f"data: {_j.dumps(event)}\n\n"
                    if event.get("type") == "done":
                        break
                except asyncio.TimeoutError:
                    yield f": keepalive\n\n"
        finally:
            unsubscribe(job_id, q)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/pipeline/jobs")
async def pipeline_jobs():
    return _pipeline_jobs


@app.get("/api/pipeline/proof/{job_id}")
async def export_proof(job_id: str):
    from fastapi.responses import JSONResponse
    job = _pipeline_jobs.get(job_id)
    if not job or job["status"] != "completed":
        return JSONResponse({"error": "Job not found or not completed"}, status_code=404)
    proof = {
        "proof_of_intelligence": {
            "job_id": job_id,
            "user_request": job["user_request"],
            "artifact": job["result"].get("artifact") if job["result"] else None,
            "validation_result": job["result"].get("validation_result") if job["result"] else None,
            "governance_result": job["result"].get("governance_result") if job["result"] else None,
            "stake_id": job["result"].get("stake_id") if job["result"] else None,
            "attestation_id": job["result"].get("attestation_id") if job["result"] else None,
            "execution_result": job["result"].get("execution_result") if job["result"] else None,
            "audit_trail": job.get("audit", []),
        }
    }
    return JSONResponse(
        proof,
        headers={"Content-Disposition": f'attachment; filename="poi-proof-{job_id}.json"'}
    )


@app.get("/api/agents")
async def list_agents():
    """All agent profiles with trust scores."""
    from agents import ALL_AGENTS, compute_trust_score
    return {"agents": [compute_trust_score(aid) for aid in ALL_AGENTS]}


@app.post("/api/agents/{agent_id}/simulate")
async def simulate_agent(agent_id: str):
    """Run a random request for the given agent."""
    from agents import ALL_AGENTS, get_random_request
    from fastapi import HTTPException
    if agent_id not in ALL_AGENTS:
        raise HTTPException(status_code=404, detail="Agent not found")

    request = get_random_request(agent_id)
    job_id = str(uuid.uuid4())[:8]

    _pipeline_jobs[job_id] = {
        "status": "running",
        "user_request": request,
        "result": None,
        "audit": None,
        "error": None,
        "current_step": "reasoning",
        "step_detail": "LLM generating Intelligence Artifact...",
        "completed_steps": [],
        "_audit_start": len(_audit_log),
        "simulated_agent_id": agent_id,
    }
    asyncio.create_task(_run_pipeline_bg(job_id, request, agent_id))
    return {"job_id": job_id, "status": "running", "request": request}


@app.get("/api/audit")
async def audit_trail(agent_id: Optional[str] = None):
    """Audit trail, optionally filtered by agent_id."""
    return get_audit_trail(agent_id)


@app.get("/api/governance/pending")
async def governance_pending():
    """Pending HITL reviews (excludes already-decided ones)."""
    pending = [p for p in hitl_pending if p["flow_id"] not in _decided_flow_ids]
    return {"pending": pending}


@app.get("/api/governance/status")
async def governance_status(namespace: str, flow_id: str):
    """Check HITL status for a flow."""
    status = await check_governance_status_async(namespace, flow_id)
    return status


@app.post("/api/governance/decide")
async def governance_decide(req: HITLDecision):
    """Submit HITL approval/rejection (on-chain + in-memory fallback)."""
    _mock_hitl_decisions[req.flow_id] = req.decision

    if not USE_LIVE:
        return {"status": "ok", "decision": req.decision, "mode": "mock"}

    attach_resp = await _weil_execute(GOVERNANCE_CONTRACT, "attach_context", {
        "namespace": req.namespace,
        "flow_id": req.flow_id,
        "key": "approval",
        "value": req.decision,
    })
    if "error" in attach_resp:
        return {"status": "ok", "decision": req.decision, "mode": "fallback"}

    return {"status": "ok", "decision": req.decision, "mode": "on-chain"}


@app.get("/api/governance/stream")
async def governance_stream():
    """SSE stream for HITL review changes."""
    import json as _j

    async def event_generator():
        last_count = len(hitl_pending)
        while True:
            await asyncio.sleep(1)
            current = [p for p in hitl_pending if p["flow_id"] not in _decided_flow_ids]
            if len(current) != last_count:
                last_count = len(current)
                yield f"data: {_j.dumps({'pending': current})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/config/model")
async def get_model_config():
    provider = os.getenv("POI_LLM_PROVIDER", "ollama")
    model = os.getenv("POI_LLM_MODEL", "llama3.1:8b") if provider == "ollama" else os.getenv("POI_OPENAI_MODEL", "gpt-4o")
    return {"provider": provider, "model": model}


@app.post("/api/config/model")
async def switch_model(req: ModelSwitch):
    os.environ["POI_LLM_PROVIDER"] = req.provider
    if req.provider == "ollama":
        os.environ["POI_LLM_MODEL"] = req.model
    else:
        os.environ["POI_OPENAI_MODEL"] = req.model
    import intelligence
    intelligence._llm_instance = None
    return {"status": "ok", "provider": req.provider, "model": req.model}


@app.get("/api/config")
async def config():
    return {
        "agent_id": os.getenv("POI_AGENT_ID", ""),
        "staking_contract": os.getenv("POI_STAKING_CONTRACT", ""),
        "registry_contract": os.getenv("POI_REGISTRY_CONTRACT", ""),
        "governance_contract": os.getenv("POI_GOVERNANCE_CONTRACT", ""),
        "weilchain_live": os.getenv("WEILCHAIN_LIVE", "0") == "1",
    }


import json as _json


async def _query_applet(contract_addr: str, method: str, args: dict):
    """Query a WeilChain applet server-side."""
    if os.getenv("WEILCHAIN_LIVE", "0") != "1" or not contract_addr:
        return None
    resp = await _weil_execute(contract_addr, method, args)
    if "error" in resp:
        return None
    txn = resp.get("txn_result", "")
    try:
        parsed = _json.loads(txn) if isinstance(txn, str) else txn
        if isinstance(parsed, dict) and "Ok" in parsed:
            inner = parsed["Ok"]
            parsed = _json.loads(inner) if isinstance(inner, str) else inner
        return parsed
    except Exception:
        return txn


@app.get("/api/chain/agent_history")
async def chain_agent_history(agent_id: str = ""):
    """Agent attestation history (on-chain + in-memory fallback)."""
    agent_id = agent_id or os.getenv("POI_AGENT_ID", "")
    registry = os.getenv("POI_REGISTRY_CONTRACT", "")
    result = await _query_applet(registry, "get_agent_history", {"agent_id": agent_id})

    records = result if isinstance(result, list) else []

    from chain import _attestations
    on_chain_hashes = {r.get("artifact_hash", "") for r in records}
    for att in _attestations.values():
        if att.get("artifact_hash", "") not in on_chain_hashes:
            records.append(att)

    return {"records": records}


@app.get("/api/chain/attestation")
async def chain_attestation(artifact_hash: str):
    """Lookup a single attestation by hash."""
    registry = os.getenv("POI_REGISTRY_CONTRACT", "")
    result = await _query_applet(registry, "get_attestation", {"artifact_hash": artifact_hash})
    return {"record": result}


@app.get("/api/chain/stake")
async def chain_stake(stake_id: str):
    """Lookup a stake record."""
    staking = os.getenv("POI_STAKING_CONTRACT", "")
    result = await _query_applet(staking, "get_stake", {"stake_id": stake_id})
    return {"record": result}


@app.get("/api/chain/balance")
async def chain_balance(agent_id: str = ""):
    """Agent's staked WUSD balance."""
    agent_id = agent_id or os.getenv("POI_AGENT_ID", "")
    staking = os.getenv("POI_STAKING_CONTRACT", "")
    result = await _query_applet(staking, "get_balance", {"agent_id": agent_id})
    return {"balance": result if isinstance(result, (int, float)) else 0}


@app.get("/api/rag/query")
async def rag_query(q: str, n: int = 5):
    """Retrieve relevant policies for a query using RAG."""
    from rag import retrieve_policies
    policies = retrieve_policies(q, n_results=n)
    return {"query": q, "policies": policies, "count": len(policies)}


@app.post("/api/rag/add")
async def rag_add_policy(req: dict):
    """Add a new policy in plain English. Instantly active in RAG."""
    from rag import add_policy
    text = req.get("text", "").strip()
    category = req.get("category", "custom").strip()
    if not text:
        return {"error": "Policy text is required"}
    result = add_policy(text, category)
    return result


@app.post("/api/rag/reload")
async def rag_reload():
    """Reload policy documents from disk into ChromaDB."""
    from rag import reload_policies
    reload_policies()
    return {"status": "reloaded"}


@app.get("/api/report/{job_id}")
async def compliance_report(job_id: str):
    """Generate a compliance report for a completed pipeline run."""
    from rag import retrieve_policies
    from datetime import datetime, timezone

    job = _pipeline_jobs.get(job_id)
    if not job:
        return {"error": "Job not found"}

    result = job.get("result") or {}
    artifact = result.get("artifact") or {}
    validation = result.get("validation_result") or {}
    governance = result.get("governance_result") or {}
    execution = result.get("execution_result") or {}

    # Get matched policies for this request
    policies = retrieve_policies(job.get("user_request", ""), n_results=5)

    # Compute artifact hash
    artifact_hash = ""
    if artifact:
        try:
            from schemas.artifact import IntelligenceArtifact
            a = IntelligenceArtifact(**artifact)
            artifact_hash = a.compute_hash()
        except Exception:
            artifact_hash = validation.get("artifact_hash", "N/A")

    report = {
        "report_id": f"POI-RPT-{job_id}",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "status": job.get("status", "unknown"),

        "request": {
            "user_request": job.get("user_request", ""),
            "job_id": job_id,
        },

        "artifact_summary": {
            "artifact_id": artifact.get("artifact_id", "N/A"),
            "goal": artifact.get("goal", "N/A"),
            "risk_score": artifact.get("risk_score", "N/A"),
            "confidence_score": artifact.get("confidence_score", "N/A"),
            "risk_category": artifact.get("risk_category", "N/A"),
            "assumptions": artifact.get("assumptions", []),
            "reasoning_steps": len(artifact.get("reasoning_chain", [])),
            "tool_calls_planned": [tc.get("tool_name", "") for tc in artifact.get("predicted_tool_calls", [])],
            "fallback_plan": artifact.get("fallback_plan", "N/A"),
        },

        "validation": {
            "passed": validation.get("passed", False),
            "issues": validation.get("issues", []),
            "llm_quality": validation.get("llm_validation", {}).get("reasoning_quality", "N/A"),
        },

        "policies_matched": [
            {"text": p["text"], "category": p["category"], "similarity": p["similarity"]}
            for p in policies
        ],

        "governance": {
            "hitl_required": governance.get("hitl_required", False),
            "decision": "approved" if result.get("is_approved") else "rejected" if governance else "N/A",
        },

        "economic": {
            "stake_id": result.get("stake_id", "N/A"),
            "stake_amount": artifact.get("stake_amount", "N/A"),
            "stake_status": "released" if execution.get("status") == "success" else "slashed" if execution.get("status") == "failed" else "N/A",
        },

        "attestation": {
            "attestation_id": result.get("attestation_id", "N/A"),
            "artifact_hash": artifact_hash,
            "blockchain_verified": True if result.get("attestation_id") else False,
        },

        "execution": {
            "status": execution.get("status", "N/A"),
            "method": execution.get("execution_method", "N/A"),
            "tools_executed": execution.get("tool_calls_executed", []),
        },

        "audit_trail": job.get("audit", []),

        "compliance_note": (
            "This report is generated from a tamper-proof pipeline. "
            "The artifact hash can be verified on-chain to confirm "
            "that the reasoning record has not been modified since attestation."
        ),
    }

    return report


@app.get("/api/rl/states")
async def rl_states():
    """Get RL reward/penalty states for all tracked agents."""
    from reward_learning import get_all_agent_states
    return {"agents": get_all_agent_states()}


@app.get("/api/rl/agent/{agent_id}")
async def rl_agent_state(agent_id: str):
    """Get RL state for a specific agent."""
    from reward_learning import get_agent_state
    state = get_agent_state(agent_id)
    state["net_reward"] = state["total_reward"] - state["total_penalty"]
    return state


@app.get("/api/chain/governance_context")
async def chain_governance_context(namespace: str, flow_id: str):
    """Governance context for a flow."""
    gov = os.getenv("POI_GOVERNANCE_CONTRACT", "")
    result = await _query_applet(gov, "get_context", {"namespace": namespace, "flow_id": flow_id})
    ctx = result.get("context", {}) if isinstance(result, dict) else {}
    return {"context": ctx}
