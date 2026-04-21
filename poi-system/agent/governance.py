"""Governance rules and HITL escalation for the PoI protocol.

High/critical risk artifacts are sent to the Cerebrum on-chain step agent
and paused until a human approves or rejects via the dashboard.
Falls back to dashboard-only HITL when WEILCHAIN_LIVE=0.
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from dataclasses import dataclass

from schemas.artifact import IntelligenceArtifact, RiskCategory, HITL_REQUIRED_TIERS

logger = logging.getLogger("poi.governance")

USE_LIVE = os.getenv("WEILCHAIN_LIVE", "0") == "1"
GOVERNANCE_POLL_INTERVAL = int(os.getenv("POI_GOVERNANCE_POLL_INTERVAL", "5"))
GOVERNANCE_TIMEOUT = int(os.getenv("POI_GOVERNANCE_TIMEOUT", "300"))

# api.py reads this to show pending reviews in the dashboard
hitl_pending: list[dict] = []


@dataclass(frozen=True)
class GovernancePolicy:
    """Protocol-level governance thresholds."""
    max_transfer_without_approval: float = 100.0
    required_confidence_score: float = 0.7
    max_risk_without_hitl: RiskCategory = RiskCategory.MEDIUM
    cooldown_after_slash_seconds: int = 3600
    max_consecutive_failures: int = 3


POLICY = GovernancePolicy()


def requires_hitl(artifact: IntelligenceArtifact) -> bool:
    """Determine if this artifact needs Human-in-the-Loop approval."""
    return artifact.risk_category in HITL_REQUIRED_TIERS


def check_governance(artifact: IntelligenceArtifact) -> dict:
    """Run all governance checks. Returns dict with pass/fail and reasons."""
    reasons: list[str] = []
    passed = True

    if artifact.confidence_score < POLICY.required_confidence_score:
        passed = False
        reasons.append(
            f"confidence {artifact.confidence_score:.2f} below minimum {POLICY.required_confidence_score}"
        )

    transfer_amount = artifact.estimated_impact.get("transfer_amount", 0)
    if transfer_amount > POLICY.max_transfer_without_approval:
        if not requires_hitl(artifact):
            passed = False
            reasons.append(
                f"transfer {transfer_amount} WUSD exceeds {POLICY.max_transfer_without_approval} without HITL"
            )

    hitl_needed = requires_hitl(artifact)

    result = {
        "passed": passed,
        "hitl_required": hitl_needed,
        "reasons": reasons,
        "policy": {
            "max_transfer": POLICY.max_transfer_without_approval,
            "min_confidence": POLICY.required_confidence_score,
            "max_risk_no_hitl": POLICY.max_risk_without_hitl.value,
        },
    }
    logger.info(
        "GOVERNANCE %s | hitl=%s | reasons=%s",
        "PASS" if passed else "FAIL",
        hitl_needed,
        reasons or "none",
    )
    return result


def mock_hitl_approval(artifact: IntelligenceArtifact) -> bool:
    """Simulate Cerebrum HITL approval. Auto-approves (fallback)."""
    logger.info(
        "HITL auto-approved (mock) for artifact %s [risk=%s]",
        artifact.artifact_id,
        artifact.risk_category.value,
    )
    return True


_mock_hitl_decisions: dict[str, str] = {}  # flow_id -> "approved"/"rejected"
_decided_flow_ids: set[str] = set()  # used to filter the pending list immediately


async def _mock_hitl_with_dashboard(artifact: IntelligenceArtifact) -> bool:
    """Mock HITL that waits for dashboard approval instead of auto-approving."""
    flow_id = f"mock-{artifact.artifact_id[:8]}"
    namespace = "poi-governance"

    pending_entry = {
        "namespace": namespace,
        "flow_id": flow_id,
        "request": artifact.goal,
        "risk_category": artifact.risk_category.value,
        "artifact_id": artifact.artifact_id,
        "confidence": artifact.confidence_score,
    }
    hitl_pending.append(pending_entry)

    logger.info(
        "HITL pending (mock) for artifact %s [risk=%s] — awaiting dashboard approval",
        artifact.artifact_id, artifact.risk_category.value,
    )

    start = time.time()
    try:
        while (time.time() - start) < GOVERNANCE_TIMEOUT:
            decision = _mock_hitl_decisions.get(flow_id)
            if decision == "approved":
                _decided_flow_ids.add(flow_id)
                logger.info("HITL APPROVED (mock) for %s", artifact.artifact_id)
                return True
            if decision == "rejected":
                _decided_flow_ids.add(flow_id)
                logger.info("HITL REJECTED (mock) for %s", artifact.artifact_id)
                return False
            await asyncio.sleep(GOVERNANCE_POLL_INTERVAL)

        logger.warning("HITL timeout (mock) after %ds for %s", GOVERNANCE_TIMEOUT, artifact.artifact_id)
        return False
    finally:
        hitl_pending[:] = [p for p in hitl_pending if p["flow_id"] != flow_id]
        _mock_hitl_decisions.pop(flow_id, None)
        _decided_flow_ids.discard(flow_id)


async def cerebrum_hitl_approval(artifact: IntelligenceArtifact) -> bool:
    """Submit artifact to Cerebrum step agent for HITL approval.

    Calls the on-chain governance step agent which pauses at HitlCheckpoint.
    Polls for human approval until timeout. In mock mode, registers
    pending HITL and polls for dashboard approval.
    """
    if not USE_LIVE:
        return await _mock_hitl_with_dashboard(artifact)

    from chain import (
        submit_governance_request_async,
        check_governance_status_async,
        resume_governance_async,
    )

    result = await submit_governance_request_async(
        agent_id=artifact.agent_id,
        artifact_hash=artifact.compute_hash(),
        risk_category=artifact.risk_category.value,
        confidence_score=artifact.confidence_score,
    )

    if result.get("status") == "mock":
        return result.get("approved", True)

    if result.get("status") == "error":
        logger.error("Governance submission failed: %s", result)
        return False

    namespace = result["namespace"]
    flow_id = result["flow_id"]
    on_chain_failed = result.get("on_chain_failed", False)

    if on_chain_failed:
        logger.info(
            "HITL on-chain governance failed (stale deploy) — using dashboard HITL [%s/%s] for artifact %s [risk=%s]",
            namespace, flow_id, artifact.artifact_id, artifact.risk_category.value,
        )
    else:
        logger.info(
            "HITL submitted to Cerebrum [%s/%s] for artifact %s [risk=%s] — awaiting human approval",
            namespace, flow_id, artifact.artifact_id, artifact.risk_category.value,
        )

    pending_entry = {
        "namespace": namespace,
        "flow_id": flow_id,
        "request": artifact.goal,
        "risk_category": artifact.risk_category.value,
        "artifact_id": artifact.artifact_id,
        "confidence": artifact.confidence_score,
    }
    hitl_pending.append(pending_entry)

    start = time.time()
    try:
        while (time.time() - start) < GOVERNANCE_TIMEOUT:
            if on_chain_failed:
                decision = _mock_hitl_decisions.get(flow_id)
                if decision == "approved":
                    _decided_flow_ids.add(flow_id)
                    logger.info("HITL APPROVED (dashboard) for %s", artifact.artifact_id)
                    return True
                if decision == "rejected":
                    _decided_flow_ids.add(flow_id)
                    logger.info("HITL REJECTED (dashboard) for %s", artifact.artifact_id)
                    return False
                logger.info(
                    "HITL status=pending [%s/%s], polling in %ds",
                    namespace, flow_id, GOVERNANCE_POLL_INTERVAL,
                )
            else:
                status = await check_governance_status_async(namespace, flow_id)
                hitl_status = status.get("status", "unknown")

                if status.get("approved"):
                    resume_result = await resume_governance_async(namespace, flow_id)
                    approved = resume_result.get("approved", False)
                    logger.info(
                        "HITL %s for artifact %s",
                        "APPROVED" if approved else "REJECTED",
                        artifact.artifact_id,
                    )
                    return approved

                if status.get("rejected") or hitl_status == "rejected":
                    logger.info("HITL REJECTED for artifact %s", artifact.artifact_id)
                    return False

                logger.info(
                    "HITL status=%s [%s/%s], polling in %ds",
                    hitl_status, namespace, flow_id, GOVERNANCE_POLL_INTERVAL,
                )

            await asyncio.sleep(GOVERNANCE_POLL_INTERVAL)

        logger.warning(
            "HITL timeout after %ds for artifact %s",
            GOVERNANCE_TIMEOUT, artifact.artifact_id,
        )
        return False
    finally:
        hitl_pending[:] = [p for p in hitl_pending if p["flow_id"] != flow_id]
        _mock_hitl_decisions.pop(flow_id, None)
        _decided_flow_ids.discard(flow_id)
