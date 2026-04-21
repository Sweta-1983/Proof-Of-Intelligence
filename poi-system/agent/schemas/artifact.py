"""Intelligence Artifact schema for the Proof-of-Intelligence protocol.

Defines the structured reasoning format that agents must produce before
any on-chain action. Every artifact includes goals, assumptions, tool calls,
risk/confidence scores, and a deterministic SHA-256 hash for attestation.
"""

from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Optional

from pydantic import BaseModel, Field, field_validator


class RiskCategory(str, Enum):
    """Risk classification tiers that determine staking amount and HITL requirements."""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


# WUSD staking amounts per risk tier
STAKING_TIERS: dict[RiskCategory, float] = {
    RiskCategory.LOW: 0.01,
    RiskCategory.MEDIUM: 0.10,
    RiskCategory.HIGH: 1.00,
    RiskCategory.CRITICAL: 10.00,
}

# Risk tiers that require Human-in-the-Loop approval
HITL_REQUIRED_TIERS: set[RiskCategory] = {RiskCategory.HIGH, RiskCategory.CRITICAL}


class ToolCall(BaseModel):
    """A predicted tool invocation within the reasoning chain."""

    tool_name: str = Field(..., description="Name of the MCP tool or action to invoke")
    parameters: dict[str, Any] = Field(
        default_factory=dict, description="Arguments to pass to the tool"
    )
    expected_outcome: str = Field(
        ..., description="What the agent expects this call to produce"
    )


class IntelligenceArtifact(BaseModel):
    """Structured reasoning artifact produced by an agent before execution.

    This is the core data structure of the PoI protocol. Every agent action
    must first produce an Intelligence Artifact that is validated, staked,
    and attested on-chain before execution proceeds.
    """

    artifact_id: str = Field(
        default_factory=lambda: str(uuid.uuid4()),
        description="Unique identifier for this artifact",
    )
    agent_id: str = Field(
        ..., description="WeilChain wallet address of the agent"
    )
    timestamp: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        description="UTC timestamp of artifact creation",
    )
    goal: str = Field(
        ..., description="What the agent is trying to accomplish"
    )
    context: str = Field(
        ..., description="Relevant context informing the decision"
    )
    assumptions: list[str] = Field(
        default_factory=list,
        description="Assumptions the agent is making about the environment",
    )
    reasoning_chain: list[str] = Field(
        default_factory=list,
        description="Step-by-step reasoning leading to the planned action",
    )
    predicted_tool_calls: list[ToolCall] = Field(
        default_factory=list,
        description="Ordered list of tool invocations the agent plans to make",
    )
    risk_score: float = Field(
        ..., ge=0.0, le=1.0, description="Quantified risk level (0.0 = safe, 1.0 = max risk)"
    )
    confidence_score: float = Field(
        ..., ge=0.0, le=1.0, description="Agent's confidence in its reasoning (0.0 = uncertain, 1.0 = certain)"
    )
    risk_category: RiskCategory = Field(
        ..., description="Categorical risk tier: low, medium, high, critical"
    )
    estimated_impact: dict[str, Any] = Field(
        default_factory=dict,
        description="Projected impact of execution (e.g., tokens moved, state changes)",
    )
    fallback_plan: Optional[str] = Field(
        default=None,
        description="What to do if execution fails or is rejected",
    )

    @field_validator("estimated_impact", mode="before")
    @classmethod
    def coerce_estimated_impact(cls, v: Any) -> dict:
        if isinstance(v, str):
            return {"description": v}
        if v is None:
            return {}
        return v

    @field_validator("risk_category", mode="before")
    @classmethod
    def normalize_risk_category(cls, v: str | RiskCategory) -> RiskCategory:
        if isinstance(v, str):
            return RiskCategory(v.lower())
        return v

    def compute_hash(self) -> str:
        """Compute deterministic SHA-256 hash of the artifact for on-chain attestation.

        Excludes artifact_id so the hash is based solely on the reasoning content.
        This hash is what gets stored on WeilChain as the attestation record.
        """
        payload = self.model_dump_json(exclude={"artifact_id"})
        return hashlib.sha256(payload.encode()).hexdigest()

    @property
    def requires_hitl(self) -> bool:
        """Whether this artifact's risk level requires Human-in-the-Loop approval."""
        return self.risk_category in HITL_REQUIRED_TIERS

    @property
    def stake_amount(self) -> float:
        """WUSD amount that must be staked for this artifact's risk tier."""
        return STAKING_TIERS[self.risk_category]

    @property
    def meets_confidence_threshold(self) -> bool:
        """Whether the confidence score meets the governance minimum (0.7)."""
        return self.confidence_score >= 0.7
