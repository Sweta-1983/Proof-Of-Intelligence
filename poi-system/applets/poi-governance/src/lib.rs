//! PoI Governance Step Agent — Cerebrum HITL for high/critical risk actions.
//!
//! 5-step governance pipeline as a WeilChain pausable step agent:
//!   ReceiveArtifact -> ApplyPolicy -> HitlCheckpoint (PAUSE) -> RecordDecision -> Complete
//!
//! Step C (HitlCheckpoint) returns RunStatus::Pending, pausing execution.
//! A human reviewer calls attach_context(key="approval", value="approved"|"rejected"),
//! then resume() continues at Step D (RecordDecision).

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use weil_macros::{WeilType, constructor, mutate, query, smart_contract};
use weil_rs::ai::agents::{Model, flow_registry::FlowRegistry};
use weil_rs::runtime::Runtime;

const FLOW_REGISTRY_NAME: &str = "flow_registry::weil";
const MAX_CONTEXT_SIZE: usize = 1024;

// Governance policy constants (mirror Python governance.py)
const REQUIRED_CONFIDENCE: f64 = 0.7;

// ── State trait ──────────────────────────────────────────────────────────────

#[typetag::serde(tag = "type")]
pub(crate) trait State: Send + Sync {
    fn name(&self) -> &'static str;
    fn do_work(
        &self,
        mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<Step>, RunStatus);
}

// ── Enums & structs (match WIDL) ─────────────────────────────────────────────

#[derive(Debug, Clone, Eq, Ord, PartialEq, PartialOrd, Serialize, Deserialize, Hash, WeilType)]
pub enum Step {
    ReceiveArtifact,
    ApplyPolicy,
    HitlCheckpoint,
    RecordDecision,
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
    pub step: Option<Step>,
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

trait PoiGovernanceAgent {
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
pub struct PoiGovernanceAgentState {
    mcp_contract_addresses: Vec<String>,
    handlers: BTreeMap<Step, Box<dyn State>>,
}

impl weil_rs::traits::WeilType for PoiGovernanceAgentState {}

#[smart_contract]
impl PoiGovernanceAgent for PoiGovernanceAgentState {
    #[constructor]
    fn new(mcp_contract_addresses: Vec<String>) -> Result<Self, String>
    where
        Self: Sized,
    {
        let mut handlers: BTreeMap<Step, Box<dyn State>> = BTreeMap::new();
        handlers.insert(Step::ReceiveArtifact, Box::new(StateReceiveArtifact));
        handlers.insert(Step::ApplyPolicy, Box::new(StateApplyPolicy));
        handlers.insert(Step::HitlCheckpoint, Box::new(StateHitlCheckpoint));
        handlers.insert(Step::RecordDecision, Box::new(StateRecordDecision));
        handlers.insert(Step::Complete, Box::new(StateComplete));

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
                    // Persist context to FlowRegistry so get_context/resume can find it
                    let flow_registry_address =
                        Runtime::contract_id_for_name(FLOW_REGISTRY_NAME).unwrap();
                    let flow_registry = FlowRegistry::new(flow_registry_address);
                    let serialized = serde_json::to_string(&context).unwrap();
                    flow_registry
                        .persist_execution_context(
                            namespace,
                            flow_id,
                            serialized,
                        )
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

// ── Step A: Receive Artifact ─────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateReceiveArtifact;

#[typetag::serde]
impl State for StateReceiveArtifact {
    fn name(&self) -> &'static str {
        "ReceiveArtifact"
    }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<Step>, RunStatus) {
        let has_risk = ctx.context.contains_key("risk_category");
        let has_hash = ctx.context.contains_key("artifact_hash");
        let has_agent = ctx.context.contains_key("agent_id");

        if !has_risk || !has_hash || !has_agent {
            ctx.answers.push(
                "ERROR: Missing required artifact data (risk_category, artifact_hash, agent_id)"
                    .to_string(),
            );
            return (None, RunStatus::Failed);
        }

        let risk = ctx.context.get("risk_category").unwrap().clone();
        if risk != "high" && risk != "critical" {
            ctx.answers.push(format!(
                "ERROR: Risk category '{}' does not require HITL",
                risk
            ));
            return (None, RunStatus::Failed);
        }

        ctx.answers.push(format!(
            "Artifact received: risk={}, hash={}",
            risk,
            ctx.context.get("artifact_hash").unwrap()
        ));

        (Some(Step::ApplyPolicy), RunStatus::Continue)
    }
}

// ── Step B: Apply Policy ─────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateApplyPolicy;

#[typetag::serde]
impl State for StateApplyPolicy {
    fn name(&self) -> &'static str {
        "ApplyPolicy"
    }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<Step>, RunStatus) {
        // Check confidence score
        if let Some(conf_str) = ctx.context.get("confidence_score") {
            if let Ok(conf) = conf_str.parse::<f64>() {
                if conf < REQUIRED_CONFIDENCE {
                    ctx.context
                        .insert("policy_passed".to_string(), "false".to_string());
                    ctx.answers.push(format!(
                        "POLICY FAILED: confidence {} below minimum {}",
                        conf, REQUIRED_CONFIDENCE
                    ));
                    return (None, RunStatus::Failed);
                }
            }
        }

        ctx.context
            .insert("policy_passed".to_string(), "true".to_string());
        ctx.answers
            .push("Policy checks passed, proceeding to HITL".to_string());

        (Some(Step::HitlCheckpoint), RunStatus::Continue)
    }
}

// ── Step C: HITL Checkpoint (Pause Point) ────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateHitlCheckpoint;

#[typetag::serde]
impl State for StateHitlCheckpoint {
    fn name(&self) -> &'static str {
        "HitlCheckpoint"
    }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<Step>, RunStatus) {
        // HITL pause point. Human must call attach_context with
        // key="approval", value="approved" or "rejected", then resume().
        ctx.answers
            .push("HITL checkpoint: awaiting human approval".to_string());
        ctx.context
            .insert("hitl_status".to_string(), "pending".to_string());

        // Set next step so resume() continues at RecordDecision
        ctx.step = Some(Step::RecordDecision);

        (Some(Step::RecordDecision), RunStatus::Pending)
    }
}

// ── Step D: Record Decision ──────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateRecordDecision;

#[typetag::serde]
impl State for StateRecordDecision {
    fn name(&self) -> &'static str {
        "RecordDecision"
    }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<Step>, RunStatus) {
        let approval = ctx
            .context
            .get("approval")
            .cloned()
            .unwrap_or_default();

        match approval.as_str() {
            "approved" => {
                ctx.context
                    .insert("hitl_status".to_string(), "approved".to_string());
                ctx.answers
                    .push("HITL: Human approved the action".to_string());
                (Some(Step::Complete), RunStatus::Continue)
            }
            "rejected" => {
                ctx.context
                    .insert("hitl_status".to_string(), "rejected".to_string());
                ctx.answers
                    .push("HITL: Human rejected the action".to_string());
                (None, RunStatus::Failed)
            }
            _ => {
                ctx.answers.push(format!(
                    "HITL: Invalid or missing approval value: '{}'",
                    approval
                ));
                (None, RunStatus::Failed)
            }
        }
    }
}

// ── Step E: Complete 

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateComplete;

#[typetag::serde]
impl State for StateComplete {
    fn name(&self) -> &'static str {
        "Complete"
    }

    fn do_work(
        &self,
        _mcp_addresses: Vec<String>,
        ctx: &mut ExecutionContext,
    ) -> (Option<Step>, RunStatus) {
        ctx.context
            .insert("governance_result".to_string(), "approved".to_string());
        ctx.answers
            .push("Governance pipeline complete: APPROVED".to_string());
        ctx.step = None;

        (None, RunStatus::Done)
    }
}
