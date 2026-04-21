import type { AuditEntry, PipelineResult, AgentTrustScore, PolicyMatch, ComplianceReport } from "../types";

const BASE = "/api";

export async function startPipeline(
  userRequest: string
): Promise<{ job_id: string; status: string }> {
  const res = await fetch(`${BASE}/pipeline/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_request: userRequest }),
  });
  if (!res.ok) throw new Error(`Pipeline failed: ${res.status}`);
  return res.json();
}

export async function getPipelineStatus(jobId: string): Promise<{
  status: string;
  user_request: string;
  result: PipelineResult | null;
  audit: AuditEntry[] | null;
  error: string | null;
  current_step?: string;
  step_detail?: string;
  completed_steps?: string[];
}> {
  const res = await fetch(`${BASE}/pipeline/status/${jobId}`);
  if (!res.ok) throw new Error(`Status check failed: ${res.status}`);
  return res.json();
}

export async function getAuditTrail(agentId?: string): Promise<AuditEntry[]> {
  const url = agentId
    ? `${BASE}/audit?agent_id=${encodeURIComponent(agentId)}`
    : `${BASE}/audit`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Audit fetch failed: ${res.status}`);
  return res.json();
}

export async function getGovernancePending(): Promise<{
  pending: {
    namespace: string;
    flow_id: string;
    request: string;
    risk_category: string;
    artifact_id: string;
    confidence: number;
  }[];
}> {
  const res = await fetch(`${BASE}/governance/pending`);
  if (!res.ok) throw new Error(`Governance pending failed: ${res.status}`);
  return res.json();
}

export async function getGovernanceStatus(
  namespace: string,
  flowId: string
): Promise<{ status: string; approved: boolean }> {
  const res = await fetch(
    `${BASE}/governance/status?namespace=${encodeURIComponent(namespace)}&flow_id=${encodeURIComponent(flowId)}`
  );
  if (!res.ok) throw new Error(`Governance status failed: ${res.status}`);
  return res.json();
}

export async function submitGovernanceDecision(
  namespace: string,
  flowId: string,
  decision: "approved" | "rejected"
): Promise<{ status: string; approved: boolean }> {
  const res = await fetch(`${BASE}/governance/decide`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ namespace, flow_id: flowId, decision }),
  });
  if (!res.ok) throw new Error(`Governance decision failed: ${res.status}`);
  return res.json();
}

export async function getAgents(): Promise<{ agents: AgentTrustScore[] }> {
  const res = await fetch(`${BASE}/agents`);
  if (!res.ok) throw new Error(`Agents fetch failed: ${res.status}`);
  return res.json();
}

export async function simulateAgent(
  agentId: string
): Promise<{ job_id: string; status: string; request: string }> {
  const res = await fetch(`${BASE}/agents/${encodeURIComponent(agentId)}/simulate`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(`Simulate failed: ${res.status}`);
  return res.json();
}

export async function getModelConfig(): Promise<{ provider: string; model: string }> {
  const res = await fetch(`${BASE}/config/model`);
  if (!res.ok) throw new Error("Failed");
  return res.json();
}

export async function switchModel(provider: string, model: string): Promise<void> {
  const res = await fetch(`${BASE}/config/model`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, model }),
  });
  if (!res.ok) throw new Error("Failed");
}

export async function getConfig(): Promise<{
  agent_id: string;
  staking_contract: string;
  registry_contract: string;
  governance_contract: string;
  weilchain_live: boolean;
}> {
  const res = await fetch(`${BASE}/config`);
  if (!res.ok) throw new Error(`Config fetch failed: ${res.status}`);
  return res.json();
}

export async function getComplianceReport(jobId: string): Promise<ComplianceReport> {
  const res = await fetch(`${BASE}/report/${jobId}`);
  if (!res.ok) throw new Error(`Report failed: ${res.status}`);
  return res.json();
}

export async function queryPolicies(query: string, n: number = 5): Promise<{ policies: PolicyMatch[]; count: number }> {
  const res = await fetch(`${BASE}/rag/query?q=${encodeURIComponent(query)}&n=${n}`);
  if (!res.ok) throw new Error(`RAG query failed: ${res.status}`);
  return res.json();
}

export async function addPolicy(text: string, category: string = "custom"): Promise<{ id: string; text: string; category: string; status: string }> {
  const res = await fetch(`${BASE}/rag/add`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, category }),
  });
  if (!res.ok) throw new Error(`Add policy failed: ${res.status}`);
  return res.json();
}

export async function reloadPolicies(): Promise<{ status: string }> {
  const res = await fetch(`${BASE}/rag/reload`, { method: "POST" });
  if (!res.ok) throw new Error(`Reload failed: ${res.status}`);
  return res.json();
}
