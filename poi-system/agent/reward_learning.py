"""Reinforcement Learning feedback loop for the PoI pipeline.

Uses the staking outcome (release/slash) as reward/penalty signal to adapt
agent behavior over time. Agents that get slashed receive stricter validation
and higher risk adjustments. Agents that consistently succeed earn trust
and get faster processing.

This implements a reward-based adaptive system inspired by RL:
  State   = agent's history (trust score, slash rate, past outcomes)
  Action  = generated Intelligence Artifact
  Reward  = stake released (positive) or slashed (negative)
  Policy  = risk adjustment + prompt adaptation based on cumulative rewards
"""

from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger("poi.rl")

# Tracks cumulative rewards per agent
# Positive = released stakes, Negative = slashed stakes
_agent_rewards: dict[str, dict] = {}


def get_agent_state(agent_id: str) -> dict:
    """Get the current RL state for an agent."""
    if agent_id not in _agent_rewards:
        _agent_rewards[agent_id] = {
            "total_reward": 0.0,
            "total_penalty": 0.0,
            "consecutive_successes": 0,
            "consecutive_failures": 0,
            "risk_adjustment": 0.0,
            "confidence_adjustment": 0.0,
            "total_episodes": 0,
            "history": [],
        }
    return _agent_rewards[agent_id]


def record_outcome(agent_id: str, outcome: str, risk_category: str, stake_amount: float):
    """Record a pipeline outcome as an RL episode.

    Args:
        agent_id: The agent that ran the pipeline.
        outcome: 'released' (success), 'slashed' (failure), or 'blocked' (validation failed).
        risk_category: The risk tier of the artifact.
        stake_amount: How much was staked.
    """
    state = get_agent_state(agent_id)
    state["total_episodes"] += 1

    if outcome == "released":
        # Positive reward proportional to stake amount
        reward = stake_amount * 1.0
        state["total_reward"] += reward
        state["consecutive_successes"] += 1
        state["consecutive_failures"] = 0
        logger.info(
            "RL REWARD [%s]: +%.2f (streak: %d successes)",
            agent_id[:12], reward, state["consecutive_successes"],
        )
    elif outcome == "slashed":
        # Negative penalty proportional to stake amount
        penalty = stake_amount * 2.0  # Penalty is 2x the stake
        state["total_penalty"] += penalty
        state["consecutive_failures"] += 1
        state["consecutive_successes"] = 0
        logger.info(
            "RL PENALTY [%s]: -%.2f (streak: %d failures)",
            agent_id[:12], penalty, state["consecutive_failures"],
        )
    elif outcome == "blocked":
        # Smaller penalty for being blocked at validation
        penalty = 0.5
        state["total_penalty"] += penalty
        state["consecutive_failures"] += 1
        state["consecutive_successes"] = 0
        logger.info(
            "RL BLOCKED [%s]: -0.50 (streak: %d failures)",
            agent_id[:12], state["consecutive_failures"],
        )

    # Update adaptive adjustments based on cumulative performance
    _update_policy(agent_id)

    # Keep last 20 outcomes for trend analysis
    state["history"].append({
        "outcome": outcome,
        "risk_category": risk_category,
        "stake_amount": stake_amount,
    })
    if len(state["history"]) > 20:
        state["history"] = state["history"][-20:]


def _update_policy(agent_id: str):
    """Update the agent's risk and confidence adjustments based on RL state.

    This is the 'policy update' step in RL — the agent's behavior changes
    based on accumulated rewards and penalties.
    """
    state = get_agent_state(agent_id)
    net_reward = state["total_reward"] - state["total_penalty"]
    episodes = max(state["total_episodes"], 1)

    # Risk adjustment: agents with bad history get risk bumped up
    # Good agents get slight risk reduction (faster processing)
    if state["consecutive_failures"] >= 3:
        state["risk_adjustment"] = 0.3  # Significant risk increase
    elif state["consecutive_failures"] >= 2:
        state["risk_adjustment"] = 0.15
    elif net_reward < 0:
        state["risk_adjustment"] = 0.1  # Slight risk increase
    elif state["consecutive_successes"] >= 5:
        state["risk_adjustment"] = -0.05  # Small reward for consistent good behavior
    else:
        state["risk_adjustment"] = 0.0

    # Confidence adjustment: agents with bad history need higher confidence
    if state["consecutive_failures"] >= 3:
        state["confidence_adjustment"] = 0.15  # Require higher confidence
    elif net_reward < -5.0:
        state["confidence_adjustment"] = 0.10
    else:
        state["confidence_adjustment"] = 0.0

    logger.info(
        "RL POLICY UPDATE [%s]: risk_adj=%.2f, conf_adj=%.2f, net_reward=%.2f",
        agent_id[:12],
        state["risk_adjustment"],
        state["confidence_adjustment"],
        net_reward,
    )


def apply_rl_adjustments(agent_id: str, risk_score: float, confidence_score: float) -> dict:
    """Apply RL-based adjustments to an artifact's risk and confidence scores.

    Called during validation to modify scores based on agent's track record.

    Returns:
        Dict with adjusted scores and explanation.
    """
    state = get_agent_state(agent_id)
    risk_adj = state["risk_adjustment"]
    conf_adj = state["confidence_adjustment"]

    original_risk = risk_score
    original_confidence = confidence_score

    # Adjust risk score (clamp to 0.0-1.0)
    adjusted_risk = min(1.0, max(0.0, risk_score + risk_adj))

    # Adjusted confidence threshold (agent needs higher confidence if penalized)
    effective_confidence_threshold = 0.7 + conf_adj

    adjustments = {
        "agent_id": agent_id,
        "original_risk_score": original_risk,
        "adjusted_risk_score": adjusted_risk,
        "risk_adjustment": risk_adj,
        "original_confidence": original_confidence,
        "effective_confidence_threshold": effective_confidence_threshold,
        "confidence_adjustment": conf_adj,
        "net_reward": state["total_reward"] - state["total_penalty"],
        "consecutive_successes": state["consecutive_successes"],
        "consecutive_failures": state["consecutive_failures"],
        "total_episodes": state["total_episodes"],
        "reason": _explain_adjustment(state),
    }

    if risk_adj != 0 or conf_adj != 0:
        logger.info(
            "RL APPLIED [%s]: risk %.2f→%.2f, conf_threshold %.2f→%.2f | %s",
            agent_id[:12], original_risk, adjusted_risk,
            0.7, effective_confidence_threshold,
            adjustments["reason"],
        )

    return adjustments


def _explain_adjustment(state: dict) -> str:
    """Human-readable explanation of why adjustments were applied."""
    if state["consecutive_failures"] >= 3:
        return "Agent has 3+ consecutive failures — risk increased, higher confidence required"
    elif state["consecutive_failures"] >= 2:
        return "Agent has 2 consecutive failures — moderate risk increase applied"
    elif state["total_reward"] - state["total_penalty"] < 0:
        return "Agent has net negative reward history — slight risk increase applied"
    elif state["consecutive_successes"] >= 5:
        return "Agent has 5+ consecutive successes — trusted, slight risk reduction"
    return "No adjustment — agent has neutral history"


def get_all_agent_states() -> dict:
    """Return RL states for all tracked agents."""
    return {
        agent_id: {
            **state,
            "net_reward": state["total_reward"] - state["total_penalty"],
        }
        for agent_id, state in _agent_rewards.items()
    }
