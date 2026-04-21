//! PoI Executor MCP Server (WeilChain Applet)
//!
//! An MCP server for the Proof-of-Intelligence execution layer (Layer 6).
//! Exposes WUSD operations, attestation queries, and batch tool-call execution
//! for Cerebrum Base Agents on WeilChain.
//!
//! ## Tools
//! - `check_balance`     — Query WUSD balance for an address
//! - `transfer_wusd`     — Transfer WUSD between addresses
//! - `get_attestation`   — Query attestation record by artifact hash
//! - `get_stake`         — Query stake record by stake ID
//! - `execute_tool_calls`— Batch-execute tool calls from an Intelligence Artifact

use serde::{Deserialize, Serialize};
use weil_macros::{constructor, mutate, query, smart_contract, WeilType};
use weil_rs::runtime::Runtime;

// ── Execution log ───────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, WeilType, Clone)]
pub struct ExecutionLog {
    pub artifact_id: String,
    pub tool_name:   String,
    pub status:      String,
    pub result:      String,
    pub timestamp:   u64,
}

// ── Contract state ──────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, WeilType)]
pub struct PoiExecutorState {
    logs:    Vec<ExecutionLog>,
    counter: u64,
}

// ── Tool call from artifact ─────────────────────────────────────────────────

#[derive(Deserialize)]
struct ToolCallInput {
    tool_name:        String,
    parameters:       serde_json::Value,
    #[allow(dead_code)]
    expected_outcome: String,
}

// ── Trait (mirrors poi_executor.widl) ───────────────────────────────────────

trait PoiExecutor {
    fn new() -> Result<Self, String>
    where
        Self: Sized;

    async fn check_balance(&self, address: String) -> Result<String, String>;

    async fn transfer_wusd(
        &mut self,
        from_addr: String,
        to_addr:   String,
        amount:    u64,
    ) -> Result<String, String>;

    async fn get_attestation(&self, artifact_hash: String) -> Result<String, String>;
    async fn get_stake(&self, stake_id: String) -> Result<String, String>;
    async fn execute_tool_calls(&mut self, tool_calls_json: String) -> Result<String, String>;

    fn tools(&self) -> String;
    fn prompts(&self) -> String;
}

// ── Implementation ──────────────────────────────────────────────────────────

#[smart_contract]
impl PoiExecutor for PoiExecutorState {
    #[constructor]
    fn new() -> Result<Self, String>
    where
        Self: Sized,
    {
        Ok(PoiExecutorState {
            logs:    Vec::new(),
            counter: 0,
        })
    }

    /// Query WUSD balance for an address via the Ledger applet.
    #[query]
    async fn check_balance(&self, address: String) -> Result<String, String> {
        let ledger_id = Runtime::contract_id_for_name("Ledger")
            .map_err(|e| format!("ledger not found: {}", e))?;

        let args = serde_json::json!({
            "addr": address,
            "symbol": "WUSD"
        });

        let balance = Runtime::call_contract::<u64>(
            ledger_id,
            "balance_for".to_string(),
            Some(serde_json::to_string(&args).map_err(|e| e.to_string())?),
        )
        .map_err(|e| format!("balance query failed: {}", e))?;

        let wusd = balance as f64 / 1_000_000.0;
        Ok(serde_json::json!({
            "address": address,
            "balance_micro": balance,
            "balance_wusd": wusd
        })
        .to_string())
    }

    /// Transfer WUSD between addresses via the Ledger applet.
    #[mutate]
    async fn transfer_wusd(
        &mut self,
        from_addr: String,
        to_addr:   String,
        amount:    u64,
    ) -> Result<String, String> {
        let ledger_id = Runtime::contract_id_for_name("Ledger")
            .map_err(|e| format!("ledger not found: {}", e))?;

        let args = serde_json::json!({
            "symbol": "WUSD",
            "from_addr": from_addr,
            "to_addr": to_addr,
            "amount": amount
        });

        Runtime::call_contract::<()>(
            ledger_id,
            "transfer".to_string(),
            Some(serde_json::to_string(&args).map_err(|e| e.to_string())?),
        )
        .map_err(|e| format!("transfer failed: {}", e))?;

        self.counter += 1;
        self.logs.push(ExecutionLog {
            artifact_id: String::new(),
            tool_name:   "transfer_wusd".to_string(),
            status:      "success".to_string(),
            result:      format!("{} micro-WUSD from {} to {}", amount, from_addr, to_addr),
            timestamp:   self.counter,
        });

        let wusd = amount as f64 / 1_000_000.0;
        Ok(serde_json::json!({
            "status": "success",
            "from": from_addr,
            "to": to_addr,
            "amount_micro": amount,
            "amount_wusd": wusd
        })
        .to_string())
    }

    /// Query attestation record from the PoI registry applet.
    #[query]
    async fn get_attestation(&self, artifact_hash: String) -> Result<String, String> {
        let registry_id = Runtime::contract_id_for_name("poi-registry")
            .map_err(|e| format!("poi-registry not found: {}", e))?;

        let args = serde_json::json!({ "artifact_hash": artifact_hash }).to_string();

        let result = Runtime::call_contract::<String>(
            registry_id,
            "get_attestation".to_string(),
            Some(args),
        )
        .map_err(|e| format!("attestation query failed: {}", e))?;

        Ok(result)
    }

    /// Query stake record from the PoI staking applet.
    #[query]
    async fn get_stake(&self, stake_id: String) -> Result<String, String> {
        let staking_id = Runtime::contract_id_for_name("poi-staking")
            .map_err(|e| format!("poi-staking not found: {}", e))?;

        let args = serde_json::json!({ "stake_id": stake_id }).to_string();

        let result = Runtime::call_contract::<String>(
            staking_id,
            "get_stake".to_string(),
            Some(args),
        )
        .map_err(|e| format!("stake query failed: {}", e))?;

        Ok(result)
    }

    /// Execute a batch of tool calls from an Intelligence Artifact.
    ///
    /// Accepts a JSON array of tool calls:
    /// ```json
    /// [{"tool_name":"check_balance","parameters":{"address":"0x..."},"expected_outcome":"..."}]
    /// ```
    #[mutate]
    async fn execute_tool_calls(&mut self, tool_calls_json: String) -> Result<String, String> {
        let tool_calls: Vec<ToolCallInput> =
            serde_json::from_str(&tool_calls_json).map_err(|e| format!("invalid JSON: {}", e))?;

        let mut results: Vec<serde_json::Value> = Vec::new();

        for tc in &tool_calls {
            let result = match tc.tool_name.as_str() {
                "check_balance" => {
                    let addr = tc
                        .parameters
                        .get("address")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    self.check_balance(addr).await
                }
                "transfer_wusd" => {
                    let from = tc
                        .parameters
                        .get("from_addr")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let to = tc
                        .parameters
                        .get("to_addr")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let amount = tc
                        .parameters
                        .get("amount")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0);
                    self.transfer_wusd(from, to, amount).await
                }
                "get_attestation" => {
                    let hash = tc
                        .parameters
                        .get("artifact_hash")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    self.get_attestation(hash).await
                }
                "get_stake" => {
                    let sid = tc
                        .parameters
                        .get("stake_id")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    self.get_stake(sid).await
                }
                other => Err(format!("unknown tool: {}", other)),
            };

            self.counter += 1;
            let (status, res_str) = match &result {
                Ok(r)  => ("success".to_string(), r.clone()),
                Err(e) => ("error".to_string(), e.clone()),
            };

            self.logs.push(ExecutionLog {
                artifact_id: String::new(),
                tool_name:   tc.tool_name.clone(),
                status:      status.clone(),
                result:      res_str.clone(),
                timestamp:   self.counter,
            });

            results.push(serde_json::json!({
                "tool_name": tc.tool_name,
                "status": status,
                "result": res_str,
            }));
        }

        Ok(serde_json::to_string(&results).map_err(|e| e.to_string())?)
    }

    /// MCP tool manifest for AI agent discovery.
    #[query]
    fn tools(&self) -> String {
        r#"[
  {
    "type": "function",
    "function": {
      "name": "check_balance",
      "description": "Check WUSD balance for an address on WeilChain",
      "parameters": {
        "type": "object",
        "properties": {
          "address": {
            "type": "string",
            "description": "WeilChain wallet address to check balance for"
          }
        },
        "required": ["address"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "transfer_wusd",
      "description": "Transfer WUSD tokens between two addresses on WeilChain",
      "parameters": {
        "type": "object",
        "properties": {
          "from_addr": {
            "type": "string",
            "description": "Sender WeilChain wallet address"
          },
          "to_addr": {
            "type": "string",
            "description": "Recipient WeilChain wallet address"
          },
          "amount": {
            "type": "integer",
            "description": "Amount in micro-WUSD (1 WUSD = 1000000)"
          }
        },
        "required": ["from_addr", "to_addr", "amount"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "get_attestation",
      "description": "Query attestation record for an artifact hash from the PoI registry",
      "parameters": {
        "type": "object",
        "properties": {
          "artifact_hash": {
            "type": "string",
            "description": "SHA-256 hash of the Intelligence Artifact"
          }
        },
        "required": ["artifact_hash"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "get_stake",
      "description": "Query staking record by stake ID from the PoI staking applet",
      "parameters": {
        "type": "object",
        "properties": {
          "stake_id": {
            "type": "string",
            "description": "Stake ID to query"
          }
        },
        "required": ["stake_id"]
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "execute_tool_calls",
      "description": "Execute a batch of tool calls from an Intelligence Artifact. Takes a JSON array of tool call objects.",
      "parameters": {
        "type": "object",
        "properties": {
          "tool_calls_json": {
            "type": "string",
            "description": "JSON array of tool calls: [{tool_name, parameters, expected_outcome}]"
          }
        },
        "required": ["tool_calls_json"]
      }
    }
  }
]"#
        .to_string()
    }

    /// Placeholder for prompt templates.
    #[query]
    fn prompts(&self) -> String {
        r#"{ "prompts": [] }"#.to_string()
    }
}
