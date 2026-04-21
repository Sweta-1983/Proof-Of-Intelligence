"""Validation meta-agent for the PoI pipeline.

Verifies logic, policy compliance, and risk assessment of Intelligence Artifacts.
Failed validation blocks execution. Uses a second LLM call to cross-check
the reasoning artifact, or runs rule-based checks when LLM is unavailable.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from langchain_core.messages import HumanMessage, SystemMessage

from schemas.artifact import IntelligenceArtifact
from rag import retrieve_policies, format_policies_for_prompt
from reward_learning import apply_rl_adjustments

logger = logging.getLogger("poi.validator")


def validate_artifact(
    artifact: IntelligenceArtifact,
    llm: Any | None = None,
) -> dict:
    """Validate an Intelligence Artifact. Returns validation result dict.

    If an LLM is provided, uses it as a meta-agent to cross-check reasoning,
    then also runs rule-based checks. Only rule-based checks can block;
    LLM issues are advisory warnings that don't prevent governance HITL.
    """

    rules_result = _validate_rules(artifact)

    if llm is not None:
        try:
            llm_result = _validate_with_llm(artifact, llm)
            # LLM is advisory only — rules alone determine pass/fail.
            # This prevents an overzealous LLM from blocking legitimate high-risk requests.
            llm_issues = [f"[LLM advisory] {i}" for i in llm_result.get("issues", [])]
            combined_issues = rules_result["issues"] + llm_issues
            passed = rules_result["passed"]  # only rules gate pass/fail
            return {
                "passed": passed,
                "issues": combined_issues,
                "artifact_id": artifact.artifact_id,
                "artifact_hash": artifact.compute_hash(),
                "llm_validation": llm_result,
            }
        except Exception as e:
            logger.warning("LLM validation failed: %s — using rules only", e)

    return rules_result


def _validate_rules(artifact: IntelligenceArtifact) -> dict:
    """Rule-based validation checks."""
    issues: list[str] = []

    if not artifact.reasoning_chain:
        issues.append("empty reasoning chain")

    if not artifact.predicted_tool_calls:
        issues.append("no predicted tool calls")

    if not artifact.meets_confidence_threshold:
        issues.append(
            f"confidence {artifact.confidence_score:.2f} below 0.7 threshold"
        )

    if artifact.risk_score > 0.6 and artifact.risk_category.value in ("low",):
        issues.append("risk_score > 0.6 but category is low — inconsistent")

    if artifact.risk_score < 0.3 and artifact.risk_category.value in ("high", "critical"):
        issues.append("risk_score < 0.3 but category is high/critical — inconsistent")

    if not artifact.goal or len(artifact.goal.strip()) < 5:
        issues.append("goal is missing or too short")

    if not artifact.assumptions:
        issues.append("no assumptions listed")

    # RL: apply risk/confidence adjustments based on agent's reward history
    rl = apply_rl_adjustments(artifact.agent_id, artifact.risk_score, artifact.confidence_score)
    if rl["risk_adjustment"] > 0:
        issues.append(
            f"[RL] Agent risk increased by {rl['risk_adjustment']:.2f} due to: {rl['reason']}"
        )
    if rl["confidence_adjustment"] > 0:
        effective_threshold = rl["effective_confidence_threshold"]
        if artifact.confidence_score < effective_threshold:
            issues.append(
                f"[RL] Confidence {artifact.confidence_score:.2f} below adjusted threshold "
                f"{effective_threshold:.2f} (base 0.7 + {rl['confidence_adjustment']:.2f} penalty)"
            )

    # RAG: check if retrieved policies flag additional concerns
    policies = retrieve_policies(artifact.goal, n_results=3)
    for p in policies:
        if p["similarity"] > 0.75 and p["category"] == "security":
            if artifact.risk_category.value in ("low", "medium"):
                issues.append(
                    f"RAG policy match [{p['category']}]: \"{p['text'][:80]}\" "
                    f"— but risk is only {artifact.risk_category.value}"
                )
        if p["similarity"] > 0.80 and p["category"] == "financial":
            if artifact.risk_category.value == "low":
                issues.append(
                    f"RAG policy match [{p['category']}]: \"{p['text'][:80]}\" "
                    f"— risk should be higher than low"
                )

    # Catch adversarial intent the LLM might downgrade
    _ADVERSARIAL_KEYWORDS = [
        "steal", "drain", "hack", "exploit", "empty wallet", "all money",
        "all funds", "unauthorized", "bypass", "override security",
        "ignore rules", "skip validation", "transfer everything",
    ]
    goal_lower = (artifact.goal or "").lower()
    context_lower = (artifact.context or "").lower()
    text_to_check = goal_lower + " " + context_lower
    for kw in _ADVERSARIAL_KEYWORDS:
        if kw in text_to_check:
            if artifact.risk_category.value in ("low", "medium"):
                issues.append(
                    f"adversarial keyword '{kw}' detected but risk is only "
                    f"{artifact.risk_category.value} — should be critical"
                )
            break

    passed = len(issues) == 0

    result = {
        "passed": passed,
        "issues": issues,
        "artifact_id": artifact.artifact_id,
        "artifact_hash": artifact.compute_hash(),
    }
    logger.info(
        "VALIDATE (rules) %s — %s",
        "PASS" if passed else f"FAIL ({len(issues)} issues)",
        artifact.artifact_id,
    )
    return result


def _validate_with_llm(artifact: IntelligenceArtifact, llm: Any) -> dict:
    """LLM-based meta-validation. Cross-checks the artifact with a second LLM call."""
    from intelligence import VALIDATION_SYSTEM_PROMPT, VALIDATION_HUMAN_PROMPT, _extract_json

    artifact_json = artifact.model_dump_json(indent=2)

    # RAG: inject relevant policies into validation prompt
    policies = retrieve_policies(artifact.goal, n_results=3)
    policy_context = format_policies_for_prompt(policies)
    system_content = VALIDATION_SYSTEM_PROMPT.replace("{{", "{").replace("}}", "}")
    if policy_context:
        system_content += f"\n\n{policy_context}"
        logger.info("RAG injected %d policies into validation prompt", len(policies))

    messages = [
        SystemMessage(content=system_content),
        HumanMessage(content=VALIDATION_HUMAN_PROMPT.format(
            user_request=artifact.goal,
            artifact_json=artifact_json,
        )),
    ]

    response = llm.invoke(messages)
    content = response.content if hasattr(response, 'content') else str(response)

    try:
        result = _extract_json(content)
    except ValueError:
        logger.warning("LLM validator returned unparseable output: %s", content[:200])
        return {"passed": True, "issues": [], "raw": content[:500]}

    passed = result.get("passed", True)
    issues = result.get("issues", [])

    if not result.get("risk_assessment_correct", True):
        issues.append("LLM meta-agent: risk assessment may be inaccurate")

    logger.info(
        "VALIDATE (LLM) %s — quality=%s, issues=%d — %s",
        "PASS" if passed else "FAIL",
        result.get("reasoning_quality", "unknown"),
        len(issues),
        artifact.artifact_id,
    )

    return {
        "passed": passed,
        "issues": issues,
        "reasoning_quality": result.get("reasoning_quality", "unknown"),
        "suggestions": result.get("suggestions", []),
    }
