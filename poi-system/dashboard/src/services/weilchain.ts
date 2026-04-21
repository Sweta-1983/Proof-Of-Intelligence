import type { AttestationRecord, StakeRecord } from "../types";

const BASE = "/api/chain";

export async function getAgentHistory(
  _registryContract: string,
  agentId: string
): Promise<AttestationRecord[]> {
  try {
    const res = await fetch(`${BASE}/agent_history?agent_id=${encodeURIComponent(agentId)}`);
    if (!res.ok) return [];
    const data = await res.json();
    return data.records || [];
  } catch {
    return [];
  }
}

export async function getAttestationRecord(
  _registryContract: string,
  artifactHash: string
): Promise<AttestationRecord | null> {
  try {
    const res = await fetch(`${BASE}/attestation?artifact_hash=${encodeURIComponent(artifactHash)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data.record || null;
  } catch {
    return null;
  }
}

export async function getStakeRecord(
  _stakingContract: string,
  stakeId: string
): Promise<StakeRecord | null> {
  try {
    const res = await fetch(`${BASE}/stake?stake_id=${encodeURIComponent(stakeId)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data.record || null;
  } catch {
    return null;
  }
}

export async function getStakeBalance(
  _stakingContract: string,
  agentId: string
): Promise<number> {
  try {
    const res = await fetch(`${BASE}/balance?agent_id=${encodeURIComponent(agentId)}`);
    if (!res.ok) return 0;
    const data = await res.json();
    return data.balance || 0;
  } catch {
    return 0;
  }
}

export async function getGovernanceContext(
  _governanceContract: string,
  namespace: string,
  flowId: string
): Promise<Record<string, string>> {
  try {
    const res = await fetch(
      `${BASE}/governance_context?namespace=${encodeURIComponent(namespace)}&flow_id=${encodeURIComponent(flowId)}`
    );
    if (!res.ok) return {};
    const data = await res.json();
    return data.context || {};
  } catch {
    return {};
  }
}
