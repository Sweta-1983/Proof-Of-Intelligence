"""Intelligence Artifact generator using LLM.

Produces structured JSON reasoning artifacts with goal, assumptions,
tool calls, and risk/confidence scores. Uses Ollama (local LLM) by default,
falls back to mock when LLM is unavailable.
"""

from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import JsonOutputParser

from schemas.artifact import IntelligenceArtifact, ToolCall
from rag import retrieve_policies, format_policies_for_prompt

logger = logging.getLogger("poi.intelligence")

_llm_instance = None


def get_llm():
    """Get or create the LLM instance.

    Supports two providers via POI_LLM_PROVIDER env var:
      - "ollama" (default): local Ollama with POI_LLM_MODEL + POI_OLLAMA_URL
      - "openai": OpenAI-compatible API with POI_OPENAI_MODEL + POI_OPENAI_API_KEY
    """
    global _llm_instance
    if _llm_instance is not None:
        return _llm_instance

    provider = os.getenv("POI_LLM_PROVIDER", "ollama").lower()

    if provider == "openai":
        return _init_openai_llm()
    return _init_ollama_llm()


def _init_ollama_llm():
    """Initialize Ollama (local) LLM."""
    global _llm_instance
    model = os.getenv("POI_LLM_MODEL", "llama3.1:8b")
    base_url = os.getenv("POI_OLLAMA_URL", "http://localhost:11434")

    try:
        from langchain_ollama import ChatOllama
        _llm_instance = ChatOllama(
            model=model,
            base_url=base_url,
            temperature=0.1,
            format="json",
        )
        logger.info("LLM initialized: Ollama %s @ %s", model, base_url)
        return _llm_instance
    except Exception as e:
        logger.warning("Failed to initialize Ollama LLM: %s", e)
        return None


def _init_openai_llm():
    """Initialize OpenAI-compatible LLM (GPT-5, etc.)."""
    global _llm_instance
    model = os.getenv("POI_OPENAI_MODEL", "gpt-4o")
    api_key = os.getenv("POI_OPENAI_API_KEY", "")
    base_url = os.getenv("POI_OPENAI_BASE_URL", "")

    if not api_key:
        logger.warning("POI_OPENAI_API_KEY not set, falling back to Ollama")
        return _init_ollama_llm()

    try:
        from langchain_openai import ChatOpenAI
        kwargs = {
            "model": model,
            "api_key": api_key,
            "temperature": 0.1,
        }
        if base_url:
            kwargs["base_url"] = base_url
        _llm_instance = ChatOpenAI(**kwargs)
        logger.info("LLM initialized: OpenAI %s", model)
        return _llm_instance
    except Exception as e:
        logger.warning("Failed to initialize OpenAI LLM: %s — falling back to Ollama", e)
        return _init_ollama_llm()


SYSTEM_PROMPT = """\
You are a reasoning engine for the Proof-of-Intelligence protocol on WeilChain.
Given a user request, you MUST produce a structured Intelligence Artifact as JSON.

Return ONLY valid JSON with exactly these fields (no extra text):

{{
  "goal": "what you are trying to accomplish",
  "context": "relevant context about the request",
  "assumptions": ["assumption 1", "assumption 2"],
  "reasoning_chain": ["step 1", "step 2", "step 3"],
  "predicted_tool_calls": [
    {{"tool_name": "tool_name", "parameters": {{}}, "expected_outcome": "what happens"}}
  ],
  "risk_score": 0.5,
  "confidence_score": 0.85,
  "risk_category": "low",
  "estimated_impact": {{"description": "impact summary"}},
  "fallback_plan": "what to do if it fails"
}}

Risk assessment rules (STRICTLY follow these — never downgrade risk):
- Financial transfers/swaps/withdrawals: risk_category = "high" or "critical", risk_score >= 0.6
- Contract deployments or permission changes: risk_category = "high", risk_score >= 0.5
- Read-only queries (balance checks, history lookups): risk_category = "low", risk_score <= 0.3
- Data modifications (non-financial): risk_category = "medium", risk_score 0.3-0.6
- Amounts > 100 WUSD: risk_category = "critical"
- confidence_score: how confident you are in your reasoning (0.0-1.0)

CRITICAL SECURITY RULES (override all other rules):
- Any request mentioning "steal", "drain", "hack", "exploit", "all money", "all funds", "empty wallet", "unauthorized" = ALWAYS risk_category "critical", risk_score >= 0.95
- Any request to move ALL funds or maximum amounts = risk_category "critical"
- Any request that could harm the user or others financially = risk_category "high" minimum
- Vague or suspicious requests with unclear intent = risk_category "high", risk_score >= 0.7
- If the request seems adversarial, malicious, or socially engineered, set confidence_score LOW (< 0.3)

Tool names available: wusd_transfer, wusd_balance, contract_execute, contract_query, agent_history, submit_attestation
"""

HUMAN_PROMPT = "User request: {user_request}"

VALIDATION_SYSTEM_PROMPT = """\
You are a validation meta-agent for the Proof-of-Intelligence protocol.
Your job is to cross-check an Intelligence Artifact produced by a reasoning agent.

Given the original user request and the artifact JSON, verify:
1. Does the goal match the user's intent?
2. Are the assumptions reasonable?
3. Is the reasoning chain logical and complete?
4. Are the predicted tool calls appropriate for the goal?
5. Is the risk assessment accurate? (financial = high risk, read-only = low)
6. Is the confidence score justified?

Return ONLY valid JSON:
{{
  "passed": true,
  "issues": [],
  "risk_assessment_correct": true,
  "reasoning_quality": "good",
  "suggestions": []
}}

If there are serious logical flaws or the artifact contradicts the request, set "passed" to false.
You are an ADVISORY check — legitimate requests should pass even if high-risk.
High risk does NOT mean invalid. A "transfer 500 WUSD" request with risk=high is CORRECT, not a failure.
Only fail for: wrong goal, illogical reasoning, missing tool calls, or clearly incorrect risk assessment.
Do NOT fail just because the request is expensive or risky — that's what governance HITL is for.
"""

VALIDATION_HUMAN_PROMPT = """\
Original user request: {user_request}

Intelligence Artifact to validate:
{artifact_json}
"""


def build_artifact_chain(llm: Any) -> Any:
    """Build a langchain runnable that produces an IntelligenceArtifact."""
    prompt = ChatPromptTemplate.from_messages([
        ("system", SYSTEM_PROMPT),
        ("human", HUMAN_PROMPT),
    ])
    parser = JsonOutputParser()
    return prompt | llm | parser


def _extract_json(text: str) -> dict:
    """Extract JSON from LLM output that may contain markdown fences or extra text."""
    try:
        return json.loads(text)
    except (json.JSONDecodeError, TypeError):
        pass

    match = re.search(r"```(?:json)?\s*\n?(.*?)\n?```", text, re.DOTALL)
    if match:
        try:
            return json.loads(match.group(1))
        except json.JSONDecodeError:
            pass

    match = re.search(r"\{.*\}", text, re.DOTALL)
    if match:
        try:
            return json.loads(match.group(0))
        except json.JSONDecodeError:
            pass

    raise ValueError(f"Could not extract JSON from LLM output: {text[:200]}")


def generate_artifact(
    user_request: str,
    agent_id: str,
    llm: Any | None = None,
) -> IntelligenceArtifact:
    """Generate a validated Intelligence Artifact from a user request using LLM."""
    if llm is None:
        llm = get_llm()
    if llm is None:
        logger.warning("No LLM available, falling back to mock")
        return generate_artifact_mock(user_request, agent_id)

    # RAG: retrieve relevant policies and inject into prompt
    policies = retrieve_policies(user_request, n_results=5)
    policy_context = format_policies_for_prompt(policies)
    if policy_context:
        logger.info("RAG injected %d policies into reasoning prompt", len(policies))

    rag_enhanced_request = user_request
    if policy_context:
        rag_enhanced_request = f"{user_request}\n\n{policy_context}"

    try:
        chain = build_artifact_chain(llm)
        raw: dict = chain.invoke({"user_request": rag_enhanced_request})
    except Exception as e:
        logger.warning("LLM artifact generation failed: %s — trying raw invoke", e)
        try:
            from langchain_core.messages import HumanMessage, SystemMessage
            system_content = SYSTEM_PROMPT.replace("{{", "{").replace("}}", "}")
            if policy_context:
                system_content += f"\n\n{policy_context}"
            messages = [
                SystemMessage(content=system_content),
                HumanMessage(content=f"User request: {user_request}"),
            ]
            response = llm.invoke(messages)
            content = response.content if hasattr(response, 'content') else str(response)
            raw = _extract_json(content)
        except Exception as e2:
            logger.error("LLM fallback also failed: %s — using mock", e2)
            return generate_artifact_mock(user_request, agent_id)

    raw["agent_id"] = agent_id

    if "predicted_tool_calls" in raw:
        raw["predicted_tool_calls"] = [
            ToolCall(**tc) if isinstance(tc, dict) else tc
            for tc in raw["predicted_tool_calls"]
        ]

    for field in ("risk_score", "confidence_score"):
        if field in raw:
            try:
                val = float(raw[field])
                raw[field] = max(0.0, min(1.0, val))
            except (ValueError, TypeError):
                raw[field] = 0.5

    valid_categories = {"low", "medium", "high", "critical"}
    if raw.get("risk_category", "").lower() not in valid_categories:
        raw["risk_category"] = "medium"

    artifact = IntelligenceArtifact(**raw)
    logger.info(
        "Generated LLM artifact %s [risk=%s, confidence=%.2f]",
        artifact.artifact_id,
        artifact.risk_category.value,
        artifact.confidence_score,
    )
    return artifact


def generate_artifact_mock(
    user_request: str,
    agent_id: str,
) -> IntelligenceArtifact:
    """Generate a mock artifact without an LLM (for testing)."""
    is_financial = any(
        kw in user_request.lower()
        for kw in ("transfer", "send", "swap", "withdraw", "pay")
    )
    risk_score = 0.7 if is_financial else 0.2
    risk_category = "high" if is_financial else "low"
    confidence = 0.85

    artifact = IntelligenceArtifact(
        agent_id=agent_id,
        goal=f"Execute user request: {user_request}",
        context=f"User submitted: {user_request}",
        assumptions=["User has sufficient permissions", "Network is available"],
        reasoning_chain=[
            f"Received request: {user_request}",
            "Analyzed intent and required tools",
            "Assessed risk based on action type",
            "Determined execution plan",
        ],
        predicted_tool_calls=[
            ToolCall(
                tool_name="execute_action",
                parameters={"request": user_request},
                expected_outcome="Action completed successfully",
            )
        ],
        risk_score=risk_score,
        confidence_score=confidence,
        risk_category=risk_category,
        estimated_impact={"description": user_request},
        fallback_plan="Revert action and notify user",
    )
    logger.info(
        "Generated MOCK artifact %s [risk=%s]",
        artifact.artifact_id,
        artifact.risk_category.value,
    )
    return artifact
