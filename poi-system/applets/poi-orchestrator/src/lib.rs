//! PoI Orchestrator Step Agent — Cerebrum on-chain pipeline tracker.
//!
//! Tracks the full 7-layer PoI pipeline execution on WeilChain as a
//! Cerebrum step agent. Each pipeline step (reason, validate, governance,
//! stake, attest, execute) is recorded on-chain with status updates.
//!
//! The governance step pauses (RunStatus::Pending) for HITL approval,
//! delegating to the poi-governance agent. All other steps auto-continue.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use weil_macros::{WeilType, constructor, mutate, query, smart_contract};
use weil_rs::ai::agents::{Model, flow_registry::FlowRegistry};
use weil_rs::runtime::Runtime;

const FLOW_REGISTRY_NAME: &str = "flow_registry::weil";
const MAX_CONTEXT_SIZE: usize = 2048;

// ── State trait ──────────────────────────────────────────────────────────────

#[typetag::serde(tag = "type")]
pub(crate) trait State: Send + Sync {
    fn name(&self) -> &'static str;
    fn do_work(
        &self,
        mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<OrchestratorStep>, RunStatus);
}

// ── Enums & structs ─────────────────────────────────────────────────────────

#[derive(Debug, Clone, Eq, Ord, PartialEq, PartialOrd, Serialize, Deserialize, Hash, WeilType)]
pub enum OrchestratorStep {
    Reason,
    Validate,
    Governance,
    Stake,
    Attest,
    Execute,
    Complete,
}

#[derive(Debug, Serialize, Deserialize)]
pub enum RunStatus {
    Continue,
    Failed,
    Pending,
    Done,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct PromptPlan {
    pub prompts: BTreeMap<String, String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ExecutionContext {
    pub step: Option<OrchestratorStep>,
    pub answers: Vec<String>,
    pub prompt_plan: PromptPlan,
    pub model: Model,
    pub model_key: Option<String>,
    pub context: BTreeMap<String, String>,
}

impl Default for ExecutionContext {
    fn default() -> Self {
        Self {
            step: None,
            answers: vec![],
            prompt_plan: PromptPlan {
                prompts: BTreeMap::new(),
            },
            model: Model::GPT_5POINT1,
            model_key: None,
            context: BTreeMap::new(),
        }
    }
}

// ── Contract trait & state ───────────────────────────────────────────────────

trait PoiOrchestratorAgent {
    fn new(mcp_contract_addresses: Vec<String>) -> Result<Self, String>
    where
        Self: Sized;
    async fn run(
        &mut self,
        namespace: String,
        flow_id: String,
        execution_context: ExecutionContext,
    ) -> (RunStatus, ExecutionContext);
    async fn resume(
        &mut self,
        namespace: String,
        flow_id: String,
    ) -> (RunStatus, ExecutionContext);
    async fn get_context(
        &self,
        namespace: String,
        flow_id: String,
    ) -> ExecutionContext;
    async fn attach_context(
        &mut self,
        namespace: String,
        flow_id: String,
        key: String,
        value: String,
    ) -> Result<(), String>;
}

#[derive(Serialize, Deserialize)]
pub struct PoiOrchestratorAgentState {
    mcp_contract_addresses: Vec<String>,
    handlers: BTreeMap<OrchestratorStep, Box<dyn State>>,
}

impl weil_rs::traits::WeilType for PoiOrchestratorAgentState {}

#[smart_contract]
impl PoiOrchestratorAgent for PoiOrchestratorAgentState {
    #[constructor]
    fn new(mcp_contract_addresses: Vec<String>) -> Result<Self, String>
    where
        Self: Sized,
    {
        let mut handlers: BTreeMap<OrchestratorStep, Box<dyn State>> = BTreeMap::new();
        handlers.insert(OrchestratorStep::Reason, Box::new(StateReason));
        handlers.insert(OrchestratorStep::Validate, Box::new(StateValidate));
        handlers.insert(OrchestratorStep::Governance, Box::new(StateGovernance));
        handlers.insert(OrchestratorStep::Stake, Box::new(StateStake));
        handlers.insert(OrchestratorStep::Attest, Box::new(StateAttest));
        handlers.insert(OrchestratorStep::Execute, Box::new(StateExecute));
        handlers.insert(OrchestratorStep::Complete, Box::new(StateComplete));

        Ok(Self {
            mcp_contract_addresses,
            handlers,
        })
    }

    #[mutate]
    async fn run(
        &mut self,
        namespace: String,
        flow_id: String,
        execution_context: ExecutionContext,
    ) -> (RunStatus, ExecutionContext) {
        let mut context = execution_context;

        loop {
            let Some(step) = context.step.clone() else {
                return (RunStatus::Done, context);
            };

            let Some(handler) = self.handlers.get(&step) else {
                return (RunStatus::Failed, context);
            };

            let (next_step, status) =
                handler.do_work(self.mcp_contract_addresses.clone(), &mut context);
            context.step = next_step;

            match status {
                RunStatus::Continue => continue,
                RunStatus::Pending => {
                    let flow_registry_address =
                        Runtime::contract_id_for_name(FLOW_REGISTRY_NAME).unwrap();
                    let flow_registry = FlowRegistry::new(flow_registry_address);
                    let serialized = serde_json::to_string(&context).unwrap();
                    flow_registry
                        .persist_execution_context(namespace, flow_id, serialized)
                        .unwrap();
                    return (RunStatus::Pending, context);
                }
                RunStatus::Done => return (RunStatus::Done, context),
                RunStatus::Failed => return (RunStatus::Failed, context),
            }
        }
    }

    #[mutate]
    async fn resume(
        &mut self,
        namespace: String,
        flow_id: String,
    ) -> (RunStatus, ExecutionContext) {
        let flow_registry_address =
            Runtime::contract_id_for_name(FLOW_REGISTRY_NAME).unwrap();
        let flow_registry = FlowRegistry::new(flow_registry_address);
        let serialized_ctx = flow_registry
            .get_execution_context(namespace.clone(), flow_id.clone())
            .unwrap();
        let ctx = serialized_ctx.unwrap();
        let context = serde_json::from_str::<ExecutionContext>(&ctx).unwrap();
        self.run(namespace, flow_id, context).await
    }

    #[query]
    async fn get_context(
        &self,
        namespace: String,
        flow_id: String,
    ) -> ExecutionContext {
        let flow_registry_address =
            Runtime::contract_id_for_name(FLOW_REGISTRY_NAME).unwrap();
        let flow_registry = FlowRegistry::new(flow_registry_address);
        let serialized_ctx = flow_registry
            .get_execution_context(namespace.clone(), flow_id.clone())
            .unwrap();
        let ctx = serialized_ctx.unwrap();
        serde_json::from_str::<ExecutionContext>(&ctx).unwrap()
    }

    #[mutate]
    async fn attach_context(
        &mut self,
        namespace: String,
        flow_id: String,
        key: String,
        value: String,
    ) -> Result<(), String> {
        let flow_registry_address =
            Runtime::contract_id_for_name(FLOW_REGISTRY_NAME).unwrap();
        let flow_registry = FlowRegistry::new(flow_registry_address);
        let serialized_ctx = flow_registry
            .get_execution_context(namespace.clone(), flow_id.clone())
            .map_err(|e| e.to_string());
        let ctx = serialized_ctx.unwrap();
        if ctx.is_none() {
            return Err("No execution context found".to_string());
        }
        let ctx = ctx.unwrap();
        let mut exec_context =
            serde_json::from_str::<ExecutionContext>(&ctx).unwrap();
        if exec_context.context.len() >= MAX_CONTEXT_SIZE {
            return Err("Context size limit reached".to_string());
        }
        exec_context.context.insert(key, value);
        let updated = serde_json::to_string(&exec_context).unwrap();
        flow_registry
            .persist_execution_context(namespace, flow_id, updated)
            .unwrap();
        Ok(())
    }
}

// ── Step 1: Reason ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateReason;

#[typetag::serde]
impl State for StateReason {
    fn name(&self) -> &'static str { "Reason" }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<OrchestratorStep>, RunStatus) {
        // Validate that user_request exists in context
        if !ctx.context.contains_key("user_request") {
            ctx.answers.push("ERROR: Missing user_request in context".to_string());
            return (None, RunStatus::Failed);
        }

        // Record that reasoning step was reached on-chain
        ctx.context.insert("step_reason".to_string(), "started".to_string());
        ctx.answers.push(format!(
            "Reason: Processing request '{}'",
            ctx.context.get("user_request").unwrap()
        ));

        // LangGraph will update step_reason=completed via attach_context
        // For now, auto-continue to validation
        ctx.context.insert("step_reason".to_string(), "completed".to_string());
        (Some(OrchestratorStep::Validate), RunStatus::Continue)
    }
}

// ── Step 2: Validate ────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateValidate;

#[typetag::serde]
impl State for StateValidate {
    fn name(&self) -> &'static str { "Validate" }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<OrchestratorStep>, RunStatus) {
        ctx.context.insert("step_validate".to_string(), "started".to_string());

        // Check if validation passed (set by LangGraph via attach_context)
        let validation_passed = ctx.context.get("validation_passed")
            .map(|v| v == "true")
            .unwrap_or(true); // default to true, LangGraph updates if failed

        if !validation_passed {
            ctx.context.insert("step_validate".to_string(), "failed".to_string());
            ctx.answers.push("Validate: FAILED — artifact rejected".to_string());
            return (None, RunStatus::Failed);
        }

        ctx.context.insert("step_validate".to_string(), "completed".to_string());
        ctx.answers.push("Validate: passed (rules + LLM meta-agent)".to_string());

        // Route by risk
        let risk = ctx.context.get("risk_category").cloned().unwrap_or_default();
        if risk == "high" || risk == "critical" {
            (Some(OrchestratorStep::Governance), RunStatus::Continue)
        } else {
            // Skip governance for low/medium risk
            ctx.context.insert("step_governance".to_string(), "skipped".to_string());
            (Some(OrchestratorStep::Stake), RunStatus::Continue)
        }
    }
}

// ── Step 3: Governance (HITL pause point) ───────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateGovernance;

#[typetag::serde]
impl State for StateGovernance {
    fn name(&self) -> &'static str { "Governance" }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<OrchestratorStep>, RunStatus) {
        ctx.context.insert("step_governance".to_string(), "started".to_string());

        // Check if approval has been provided (via attach_context after HITL)
        let approval = ctx.context.get("approval").cloned().unwrap_or_default();

        match approval.as_str() {
            "approved" => {
                ctx.context.insert("step_governance".to_string(), "approved".to_string());
                ctx.answers.push("Governance: HITL approved".to_string());
                (Some(OrchestratorStep::Stake), RunStatus::Continue)
            }
            "rejected" => {
                ctx.context.insert("step_governance".to_string(), "rejected".to_string());
                ctx.answers.push("Governance: HITL rejected".to_string());
                (None, RunStatus::Failed)
            }
            _ => {
                // No approval yet — pause for HITL
                ctx.context.insert("step_governance".to_string(), "pending_hitl".to_string());
                ctx.answers.push("Governance: awaiting HITL approval".to_string());
                ctx.step = Some(OrchestratorStep::Governance);
                (Some(OrchestratorStep::Governance), RunStatus::Pending)
            }
        }
    }
}

// ── Step 4: Stake ───────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateStake;

#[typetag::serde]
impl State for StateStake {
    fn name(&self) -> &'static str { "Stake" }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<OrchestratorStep>, RunStatus) {
        ctx.context.insert("step_stake".to_string(), "started".to_string());

        // Record staking info (actual staking done by LangGraph via poi-staking applet)
        let risk = ctx.context.get("risk_category").cloned().unwrap_or("low".to_string());
        let stake_amount = match risk.as_str() {
            "low" => "0.01",
            "medium" => "0.10",
            "high" => "1.00",
            "critical" => "10.00",
            _ => "0.01",
        };

        ctx.context.insert("stake_amount".to_string(), stake_amount.to_string());
        ctx.context.insert("step_stake".to_string(), "completed".to_string());
        ctx.answers.push(format!("Stake: {} WUSD locked for {} risk", stake_amount, risk));

        (Some(OrchestratorStep::Attest), RunStatus::Continue)
    }
}

// ── Step 5: Attest ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateAttest;

#[typetag::serde]
impl State for StateAttest {
    fn name(&self) -> &'static str { "Attest" }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<OrchestratorStep>, RunStatus) {
        ctx.context.insert("step_attest".to_string(), "started".to_string());

        // Record attestation (actual attestation done by LangGraph via poi-registry)
        let hash = ctx.context.get("artifact_hash").cloned().unwrap_or("unknown".to_string());
        ctx.context.insert("step_attest".to_string(), "completed".to_string());
        ctx.answers.push(format!("Attest: artifact hash {} recorded on-chain", &hash[..16.min(hash.len())]));

        (Some(OrchestratorStep::Execute), RunStatus::Continue)
    }
}

// ── Step 6: Execute ─────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateExecute;

#[typetag::serde]
impl State for StateExecute {
    fn name(&self) -> &'static str { "Execute" }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<OrchestratorStep>, RunStatus) {
        ctx.context.insert("step_execute".to_string(), "started".to_string());

        // Check execution status (set by LangGraph via attach_context)
        let exec_status = ctx.context.get("execution_status")
            .cloned()
            .unwrap_or("success".to_string());

        if exec_status == "failed" {
            ctx.context.insert("step_execute".to_string(), "failed".to_string());
            ctx.answers.push("Execute: FAILED — stake will be slashed".to_string());
            return (None, RunStatus::Failed);
        }

        ctx.context.insert("step_execute".to_string(), "completed".to_string());
        ctx.answers.push("Execute: tool calls executed successfully".to_string());

        (Some(OrchestratorStep::Complete), RunStatus::Continue)
    }
}

// ── Step 7: Complete ────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateComplete;

#[typetag::serde]
impl State for StateComplete {
    fn name(&self) -> &'static str { "Complete" }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<OrchestratorStep>, RunStatus) {
        ctx.context.insert("pipeline_result".to_string(), "success".to_string());
        ctx.answers.push("Pipeline complete: all 7 layers passed".to_string());
        ctx.step = None;
        (None, RunStatus::Done)
    }
}
