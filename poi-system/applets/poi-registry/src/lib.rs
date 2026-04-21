//! PoI Registry Applet
//!
//! Stores SHA-256 hashes of Intelligence Artifacts as immutable attestation
//! records on WeilChain. Every validated artifact gets an on-chain record
//! before execution proceeds.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use weil_macros::{constructor, mutate, query, smart_contract, WeilType};

// ── Execution status ──────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, WeilType, Clone, PartialEq)]
pub enum ExecutionStatus {
    Pending,
    Success,
    Failed,
}

// ── On-chain record ───────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, WeilType, Clone)]
pub struct AttestationRecord {
    pub agent_id:         String,
    pub artifact_hash:    String,
    pub risk_category:    String,
    pub validation_passed: bool,
    pub execution_status: ExecutionStatus,
    pub created_at:       u64,
}

// ── Contract state ────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, WeilType)]
pub struct PoiRegistryState {
    /// artifact_hash -> AttestationRecord
    records: BTreeMap<String, AttestationRecord>,
    counter: u64,
}

// ── Trait (mirrors poi_registry.widl) ────────────────────────────────────────

trait PoiRegistry {
    fn new() -> Result<Self, String>
    where
        Self: Sized;

    async fn submit_attestation(
        &mut self,
        agent_id:         String,
        artifact_hash:    String,
        risk_category:    String,
        validation_passed: bool,
    ) -> Result<String, String>;

    async fn update_status(
        &mut self,
        artifact_hash: String,
        status:        String,
    ) -> Result<(), String>;

    async fn get_attestation(
        &self,
        artifact_hash: String,
    ) -> Result<AttestationRecord, String>;

    async fn get_agent_history(
        &self,
        agent_id: String,
    ) -> Vec<AttestationRecord>;

    async fn verify_artifact(&self, artifact_hash: String) -> bool;
    async fn tools(&self) -> String;
}

// ── Implementation ─────────────────────────────────────────────────────────────

#[smart_contract]
impl PoiRegistry for PoiRegistryState {
    #[constructor]
    fn new() -> Result<Self, String>
    where
        Self: Sized,
    {
        Ok(PoiRegistryState {
            records: BTreeMap::new(),
            counter: 0,
        })
    }

    /// Submit a new attestation record for a validated artifact.
    /// Returns the artifact_hash (used as the on-chain record key).
    #[mutate]
    async fn submit_attestation(
        &mut self,
        agent_id:         String,
        artifact_hash:    String,
        risk_category:    String,
        validation_passed: bool,
    ) -> Result<String, String> {
        if self.records.contains_key(&artifact_hash) {
            return Err(format!("attestation already exists: {}", artifact_hash));
        }

        self.counter += 1;
        let record = AttestationRecord {
            agent_id,
            artifact_hash: artifact_hash.clone(),
            risk_category,
            validation_passed,
            execution_status: ExecutionStatus::Pending,
            created_at: self.counter,
        };

        self.records.insert(artifact_hash.clone(), record);
        Ok(artifact_hash)
    }

    /// Update execution status after the pipeline completes.
    #[mutate]
    async fn update_status(
        &mut self,
        artifact_hash: String,
        status:        String,
    ) -> Result<(), String> {
        let record = self.records.get_mut(&artifact_hash)
            .ok_or_else(|| format!("attestation not found: {}", artifact_hash))?;

        record.execution_status = match status.as_str() {
            "success" | "Success" => ExecutionStatus::Success,
            "failed"  | "Failed"  => ExecutionStatus::Failed,
            "pending" | "Pending" => ExecutionStatus::Pending,
            other => return Err(format!("unknown status: {}", other)),
        };
        Ok(())
    }

    /// Retrieve a full attestation record by artifact hash.
    #[query]
    async fn get_attestation(
        &self,
        artifact_hash: String,
    ) -> Result<AttestationRecord, String> {
        self.records.get(&artifact_hash)
            .cloned()
            .ok_or_else(|| format!("attestation not found: {}", artifact_hash))
    }

    /// Get all attestation records for a given agent.
    #[query]
    async fn get_agent_history(&self, agent_id: String) -> Vec<AttestationRecord> {
        self.records.values()
            .filter(|r| r.agent_id == agent_id)
            .cloned()
            .collect()
    }

    /// Returns true if this artifact hash has been attested on-chain.
    #[query]
    async fn verify_artifact(&self, artifact_hash: String) -> bool {
        self.records.contains_key(&artifact_hash)
    }

    /// MCP tool manifest — describes callable methods for AI agents.
    #[query]
    async fn tools(&self) -> String {
        r#"[
  {
    "type": "function",
    "function": {
      "name": "submit_attestation",
      "description": "Store a SHA-256 artifact hash on-chain as an immutable attestation record.",
      "parameters": {
        "type": "object",
        "properties": {
          "agent_id":          { "type": "string", "description": "WeilChain wallet address of the agent" },
          "artifact_hash":     { "type": "string", "description": "SHA-256 hash of the Intelligence Artifact" },
          "risk_category":     { "type": "string", "description": "low | medium | high | critical" },
          "validation_passed": { "type": "boolean", "description": "Whether validation succeeded" }
        },
        "required": ["agent_id", "artifact_hash", "risk_category", "validation_passed"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "verify_artifact",
      "description": "Check whether an artifact hash has been attested on-chain.",
      "parameters": {
        "type": "object",
        "properties": {
          "artifact_hash": { "type": "string" }
        },
        "required": ["artifact_hash"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "get_agent_history",
      "description": "Retrieve all attestation records for a given agent.",
      "parameters": {
        "type": "object",
        "properties": {
          "agent_id": { "type": "string" }
        },
        "required": ["agent_id"]
      }
    }
  }
]"#.to_string()
    }
}
