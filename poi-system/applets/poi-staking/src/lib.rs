//! PoI Staking Applet
//!
//! WUSD stake / release / slash for the Proof-of-Intelligence protocol.
//! Agents stake before execution; bad reasoning is slashed, success releases.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use weil_macros::{constructor, mutate, query, smart_contract, WeilType};

// ── Stake status ─────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, WeilType, Clone, PartialEq)]
pub enum StakeStatus {
    Locked,
    Released,
    Slashed,
}

// ── On-chain record ──────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, WeilType, Clone)]
pub struct StakeRecord {
    pub agent_id:       String,
    pub attestation_id: String,
    /// Amount in micro-WUSD (1 WUSD = 1_000_000)
    pub amount:         u64,
    pub status:         StakeStatus,
    pub created_at:     u64,
}

// ── Contract state ───────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, WeilType)]
pub struct PoiStakingState {
    stakes:  BTreeMap<String, StakeRecord>,
    counter: u64,
}

// ── Trait (mirrors poi_staking.widl) ─────────────────────────────────────────

trait PoiStaking {
    fn new() -> Result<Self, String>
    where
        Self: Sized;

    async fn stake(
        &mut self,
        agent_id:       String,
        attestation_id: String,
        amount:         u64,
    ) -> Result<String, String>;

    async fn release(&mut self, stake_id: String) -> Result<(), String>;
    async fn slash(&mut self, stake_id: String) -> Result<(), String>;
    async fn get_stake(&self, stake_id: String) -> Result<StakeRecord, String>;
    async fn get_balance(&self, agent_id: String) -> u64;
    async fn tools(&self) -> String;
}

// ── Implementation ────────────────────────────────────────────────────────────

#[smart_contract]
impl PoiStaking for PoiStakingState {
    #[constructor]
    fn new() -> Result<Self, String>
    where
        Self: Sized,
    {
        Ok(PoiStakingState {
            stakes:  BTreeMap::new(),
            counter: 0,
        })
    }

    /// Lock WUSD stake for an artifact. Returns the stake_id.
    #[mutate]
    async fn stake(
        &mut self,
        agent_id:       String,
        attestation_id: String,
        amount:         u64,
    ) -> Result<String, String> {
        self.counter += 1;
        let stake_id = format!("stake-{}-{}", &agent_id[..8.min(agent_id.len())], self.counter);

        let record = StakeRecord {
            agent_id:       agent_id.clone(),
            attestation_id,
            amount,
            status:     StakeStatus::Locked,
            created_at: self.counter,   // ordinal timestamp (replace with block time in prod)
        };

        self.stakes.insert(stake_id.clone(), record);
        Ok(stake_id)
    }

    /// Release a locked stake after successful execution.
    #[mutate]
    async fn release(&mut self, stake_id: String) -> Result<(), String> {
        let record = self.stakes.get_mut(&stake_id)
            .ok_or_else(|| format!("stake not found: {}", stake_id))?;

        if record.status != StakeStatus::Locked {
            return Err(format!("stake {} is not locked", stake_id));
        }
        record.status = StakeStatus::Released;
        Ok(())
    }

    /// Slash a locked stake after failed reasoning or validation.
    #[mutate]
    async fn slash(&mut self, stake_id: String) -> Result<(), String> {
        let record = self.stakes.get_mut(&stake_id)
            .ok_or_else(|| format!("stake not found: {}", stake_id))?;

        if record.status != StakeStatus::Locked {
            return Err(format!("stake {} is not locked", stake_id));
        }
        record.status = StakeStatus::Slashed;
        Ok(())
    }

    /// Retrieve a stake record by ID.
    #[query]
    async fn get_stake(&self, stake_id: String) -> Result<StakeRecord, String> {
        self.stakes.get(&stake_id)
            .cloned()
            .ok_or_else(|| format!("stake not found: {}", stake_id))
    }

    /// Total locked WUSD for an agent (micro-WUSD).
    #[query]
    async fn get_balance(&self, agent_id: String) -> u64 {
        self.stakes.values()
            .filter(|r| r.agent_id == agent_id && r.status == StakeStatus::Locked)
            .map(|r| r.amount)
            .sum()
    }

    /// MCP tool manifest — describes callable methods for AI agents.
    #[query]
    async fn tools(&self) -> String {
        r#"[
  {
    "type": "function",
    "function": {
      "name": "stake",
      "description": "Lock WUSD stake proportional to risk tier before execution.",
      "parameters": {
        "type": "object",
        "properties": {
          "agent_id":       { "type": "string", "description": "WeilChain wallet address" },
          "attestation_id": { "type": "string", "description": "Related attestation ID" },
          "amount":         { "type": "number", "description": "Micro-WUSD to lock" }
        },
        "required": ["agent_id", "attestation_id", "amount"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "release",
      "description": "Release locked stake after successful execution.",
      "parameters": {
        "type": "object",
        "properties": {
          "stake_id": { "type": "string" }
        },
        "required": ["stake_id"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "slash",
      "description": "Slash locked stake after bad reasoning or failed validation.",
      "parameters": {
        "type": "object",
        "properties": {
          "stake_id": { "type": "string" }
        },
        "required": ["stake_id"]
      }
    }
  }
]"#.to_string()
    }
}
