export interface ToolCall {
  tool_name: string;
  parameters: Record<string, unknown>;
  expected_outcome: string;
}

export interface IntelligenceArtifact {
  artifact_id: string;
  agent_id: string;
  timestamp: string;
  goal: string;
  context: string;
  assumptions: string[];
  reasoning_chain: string[];
  predicted_tool_calls: ToolCall[];
  risk_score: number;
  confidence_score: number;
  risk_category: "low" | "medium" | "high" | "critical";
  estimated_impact: Record<string, unknown>;
  fallback_plan: string | null;
}

export interface ValidationResult {
  passed: boolean;
  issues: string[];
  artifact_id: string;
  artifact_hash: string;
}

export interface GovernanceResult {
  passed: boolean;
  hitl_required: boolean;
  approved: boolean;
  reasons: string[];
  policy: {
    max_transfer: number;
    min_confidence: number;
    max_risk_no_hitl: string;
  };
}

export interface PipelineResult {
  user_request: string;
  artifact: IntelligenceArtifact | null;
  validation_result: ValidationResult | null;
  governance_result: GovernanceResult | null;
  stake_id: string | null;
  attestation_id: string | null;
  is_approved: boolean;
  execution_result: {
    status: string;
    artifact_id?: string;
    tool_calls_executed?: string[];
    execution_method?: "cerebrum" | "mcp_direct" | "mock";
    execution_detail?: Record<string, unknown>;
    reason?: string;
    issues?: string[];
  } | null;
  error: string | null;
}

export interface AuditEntry {
  entry_id: string;
  step: string;
  agent_id: string;
  artifact_hash: string | null;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  status: string;
  timestamp: string;
}

export interface AttestationRecord {
  agent_id: string;
  artifact_hash: string;
  risk_category: string;
  validation_passed: boolean;
  execution_status: string;
  created_at: number;
}

export interface StakeRecord {
  agent_id: string;
  attestation_id: string;
  amount: number;
  status: string;
  created_at: number;
}

export type RiskLevel = "low" | "medium" | "high" | "critical";

export type Page = "overview" | "pipeline" | "staking" | "attestations" | "governance" | "audit" | "agents" | "policies";

export interface PolicyMatch {
  text: string;
  category: string;
  source: string;
  similarity: number;
}

export interface ComplianceReport {
  report_id: string;
  generated_at: string;
  status: string;
  request: { user_request: string; job_id: string };
  artifact_summary: {
    artifact_id: string;
    goal: string;
    risk_score: number;
    confidence_score: number;
    risk_category: string;
    assumptions: string[];
    reasoning_steps: number;
    tool_calls_planned: string[];
    fallback_plan: string;
  };
  validation: { passed: boolean; issues: string[]; llm_quality: string };
  policies_matched: PolicyMatch[];
  governance: { hitl_required: boolean; decision: string };
  economic: { stake_id: string; stake_amount: number; stake_status: string };
  attestation: { attestation_id: string; artifact_hash: string; blockchain_verified: boolean };
  execution: { status: string; method: string; tools_executed: string[] };
  audit_trail: AuditEntry[];
  compliance_note: string;
}

export interface AgentTrustScore {
  agent_id: string;
  name: string;
  description: string;
  trust_score: number;
  reputation_tier: "Trusted" | "Cautious" | "Untrusted" | "Blacklisted";
  tier_color: string;
  total_runs: number;
  slashes: number;
  releases: number;
  blocked_count: number;
  confidence_avg: number;
  total_stakes: number;
}
