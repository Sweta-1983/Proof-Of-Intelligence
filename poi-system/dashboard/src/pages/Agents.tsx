import { useState, useEffect, useCallback, useRef } from "react";
import { RefreshCw, Play } from "lucide-react";
import { getAgents, simulateAgent, getPipelineStatus } from "../services/api";
import type { AgentTrustScore } from "../types";

const _activeJobs: Map<string, { job_id: string; request: string }> = new Map();

const TIER_STYLES: Record<string, string> = {
  Trusted:     "bg-green-500/15 text-green-400 border border-green-500/30",
  Cautious:    "bg-yellow-500/15 text-yellow-400 border border-yellow-500/30",
  Untrusted:   "bg-orange-500/15 text-orange-400 border border-orange-500/30",
  Blacklisted: "bg-red-500/15 text-red-400 border border-red-500/30",
};

const TIER_RING_COLOR: Record<string, string> = {
  Trusted:     "#22c55e",
  Cautious:    "#eab308",
  Untrusted:   "#f97316",
  Blacklisted: "#ef4444",
};

function TrustRing({ score, tier }: { score: number; tier: string }) {
  const r = 30;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - score / 100);
  const color = TIER_RING_COLOR[tier] ?? "#64748b";
  return (
    <svg width="80" height="80" className="-rotate-90">
      <circle cx="40" cy="40" r={r} fill="none" stroke="#1e293b" strokeWidth="6" />
      <circle
        cx="40" cy="40" r={r} fill="none"
        stroke={color} strokeWidth="6"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        strokeLinecap="round"
        style={{ transition: "stroke-dashoffset 0.6s ease" }}
      />
      <text
        x="40" y="40"
        textAnchor="middle" dominantBaseline="central"
        fill={color}
        fontSize="13" fontWeight="700"
        style={{ transform: "rotate(90deg)", transformOrigin: "40px 40px" }}
      >
        {score}
      </text>
    </svg>
  );
}

function truncateId(id: string) {
  if (id.length <= 16) return id;
  return id.slice(0, 8) + "…" + id.slice(-6);
}

function AgentCard({ agent, onSimulated }: { agent: AgentTrustScore; onSimulated: () => void }) {
  const active = _activeJobs.get(agent.agent_id);
  const [simulating, setSimulating] = useState(() => !!active);
  const [simMsg, setSimMsg] = useState<{ text: string; ok: boolean } | null>(
    active ? { text: `Running: "${active.request.slice(0, 60)}${active.request.length > 60 ? "…" : ""}"`, ok: true } : null
  );
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startPolling = useCallback((job_id: string, request: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    setSimulating(true);
    setSimMsg({ text: `Running: "${request.slice(0, 60)}${request.length > 60 ? "…" : ""}"`, ok: true });

    pollRef.current = setInterval(async () => {
      try {
        const status = await getPipelineStatus(job_id);
        if (status.status === "completed" || status.status === "failed") {
          clearInterval(pollRef.current!);
          pollRef.current = null;
          _activeJobs.delete(agent.agent_id);
          setSimulating(false);
          setSimMsg({
            text: status.status === "completed" ? "Simulation completed" : "Simulation failed",
            ok: status.status === "completed",
          });
          onSimulated();
          setTimeout(() => setSimMsg(null), 3000);
        }
      } catch {
        clearInterval(pollRef.current!);
        pollRef.current = null;
        _activeJobs.delete(agent.agent_id);
        setSimulating(false);
      }
    }, 2000);
  }, [agent.agent_id, onSimulated]);

  // Pick up where we left off if the user navigated away mid-simulation
  useEffect(() => {
    const saved = _activeJobs.get(agent.agent_id);
    if (saved) startPolling(saved.job_id, saved.request);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [agent.agent_id, startPolling]);

  const handleSimulate = useCallback(async () => {
    if (simulating) return;
    setSimMsg(null);
    try {
      const { job_id, request } = await simulateAgent(agent.agent_id);
      _activeJobs.set(agent.agent_id, { job_id, request });
      startPolling(job_id, request);
    } catch (e) {
      setSimulating(false);
      setSimMsg({ text: e instanceof Error ? e.message : "Simulation failed", ok: false });
    }
  }, [agent.agent_id, simulating, startPolling]);

  return (
    <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base font-semibold text-slate-100">{agent.name}</h3>
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${TIER_STYLES[agent.reputation_tier]}`}>
              {agent.reputation_tier}
            </span>
          </div>
          <p className="text-xs text-slate-500 font-mono mt-1">{truncateId(agent.agent_id)}</p>
          <p className="text-sm text-slate-400 mt-1.5">{agent.description}</p>
        </div>
        <TrustRing score={agent.trust_score} tier={agent.reputation_tier} />
      </div>

      <div className="grid grid-cols-4 gap-2">
        {[
          { label: "Total Runs", value: agent.total_runs },
          { label: "Releases",   value: agent.releases,      color: "text-green-400" },
          { label: "Slashes",    value: agent.slashes,       color: "text-red-400" },
          { label: "Blocked",    value: agent.blocked_count, color: "text-yellow-400" },
        ].map(({ label, value, color }) => (
          <div key={label} className="bg-slate-900/50 rounded-lg p-2.5 text-center">
            <div className={`text-lg font-bold ${color ?? "text-slate-100"}`}>{value}</div>
            <div className="text-[10px] text-slate-500 mt-0.5">{label}</div>
          </div>
        ))}
      </div>

      <div>
        <div className="flex justify-between text-xs text-slate-500 mb-1">
          <span>Avg Confidence</span>
          <span>{(agent.confidence_avg * 100).toFixed(0)}%</span>
        </div>
        <div className="h-1.5 bg-slate-700 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-500 rounded-full transition-all duration-500"
            style={{ width: `${agent.confidence_avg * 100}%` }}
          />
        </div>
      </div>

      <button
        onClick={handleSimulate}
        disabled={simulating}
        className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 text-blue-400 text-sm font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {simulating ? (
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Play className="w-3.5 h-3.5" />
        )}
        {simulating ? "Simulating…" : "Simulate Request"}
      </button>

      {simMsg && (
        <p className={`text-xs px-3 py-2 rounded-lg ${simMsg.ok ? "bg-green-500/10 text-green-400" : "bg-red-500/10 text-red-400"}`}>
          {simMsg.text}
        </p>
      )}
    </div>
  );
}

export function Agents() {
  const [agents, setAgents] = useState<AgentTrustScore[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAgents = useCallback(async () => {
    try {
      const { agents: data } = await getAgents();
      setAgents(data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load agents");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAgents();
  }, [fetchAgents]);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-slate-400 text-sm mt-1">
            Three autonomous agents with distinct risk profiles. Trust scores update after each simulation.
          </p>
        </div>
        <button
          onClick={fetchAgents}
          className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 text-sm transition-all"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      <div className="bg-blue-500/5 border border-blue-500/20 rounded-xl p-4 text-sm text-slate-400">
        <span className="text-blue-400 font-medium">How trust scores work: </span>
        Each agent builds a reputation based on its history.{" "}
        <span className="text-green-400">Releases</span> increase trust,{" "}
        <span className="text-red-400">slashes</span> decrease it, and{" "}
        <span className="text-yellow-400">blocked</span> requests show policy violations.
        Click <span className="text-slate-300 font-medium">Simulate Request</span> to run a sample request through the PoI pipeline for that agent.
      </div>

      {loading && (
        <div className="flex items-center justify-center py-16 text-slate-500">
          <RefreshCw className="w-5 h-5 animate-spin mr-2" />
          Loading agents…
        </div>
      )}

      {error && (
        <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-red-400 text-sm">
          {error}
        </div>
      )}

      {!loading && !error && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {agents.map((agent) => (
            <AgentCard key={agent.agent_id} agent={agent} onSimulated={fetchAgents} />
          ))}
        </div>
      )}

      {!loading && !error && agents.length > 1 && (
        <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl overflow-x-auto">
          <div className="px-5 py-4 border-b border-slate-700/50">
            <h2 className="text-sm font-semibold text-slate-200">Agent Comparison</h2>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-700/30">
                <th className="px-5 py-3 font-medium">Metric</th>
                {agents.map(a => (
                  <th key={a.agent_id} className="px-5 py-3 font-medium text-center">{a.name}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/30">
              {[
                { label: "Trust Score", get: (a: AgentTrustScore) => a.trust_score, color: "" },
                { label: "Total Runs", get: (a: AgentTrustScore) => a.total_runs, color: "" },
                { label: "Releases", get: (a: AgentTrustScore) => a.releases, color: "text-green-400" },
                { label: "Slashes", get: (a: AgentTrustScore) => a.slashes, color: "text-red-400" },
                { label: "Blocked", get: (a: AgentTrustScore) => a.blocked_count, color: "text-yellow-400" },
                { label: "Avg Confidence", get: (a: AgentTrustScore) => `${(a.confidence_avg * 100).toFixed(0)}%`, color: "" },
                { label: "Total Staked", get: (a: AgentTrustScore) => `${a.total_stakes.toFixed(2)} WUSD`, color: "" },
                { label: "Tier", get: (a: AgentTrustScore) => a.reputation_tier, color: "" },
              ].map(({ label, get, color }) => (
                <tr key={label}>
                  <td className="px-5 py-2.5 text-slate-400">{label}</td>
                  {agents.map(a => (
                    <td key={a.agent_id} className={`px-5 py-2.5 text-center font-medium ${color || "text-slate-200"}`}>
                      {get(a)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
