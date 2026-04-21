import { Activity, ShieldCheck, Coins, Scale, Brain, Cpu } from "lucide-react";
import { StatCard } from "../components/StatCard";
import { RiskDonut, SuccessFailBar, StakingOverTime, StepLatencyChart, RiskHeatmap } from "../components/Charts";
import { EmptyState } from "../components/LoadingSkeleton";
import type { AuditEntry, PipelineResult } from "../types";

interface OverviewProps {
  runs: PipelineResult[];
  audit: AuditEntry[];
  networkLive?: boolean;
}

export function Overview({ runs, audit, networkLive }: OverviewProps) {
  const totalRuns = runs.length;
  const successRuns = runs.filter(
    (r) => r.execution_result?.status === "success"
  ).length;
  const attestations = runs.filter((r) => r.attestation_id).length;
  const hitlPending = runs.filter(
    (r) =>
      r.governance_result?.hitl_required && !r.governance_result?.approved
  ).length;

  return (
    <div className="space-y-6">
      <div className={`rounded-lg px-4 py-2.5 text-sm flex items-center gap-2 ${
        networkLive
          ? "bg-green-500/10 border border-green-500/20 text-green-400"
          : "bg-yellow-500/10 border border-yellow-500/20 text-yellow-400"
      }`}>
        <div className={`w-2 h-2 rounded-full ${networkLive ? "bg-green-400" : "bg-yellow-400"}`} />
        <span className="font-medium">{networkLive ? "Live Chain" : "Mock Mode"}</span>
        <span className="text-xs opacity-70 ml-1">
          {networkLive
            ? "On-chain data persists across sessions (WeilChain asia-south)"
            : "In-memory data — resets on server restart"}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          icon={<Activity className="w-5 h-5" />}
          label="Pipeline Runs"
          value={totalRuns}
          sub={`${successRuns} successful`}
        />
        <StatCard
          icon={<Coins className="w-5 h-5" />}
          label="Total Staked"
          value={`${runs
            .reduce((sum, r) => {
              const tier: Record<string, number> = {
                low: 0.01,
                medium: 0.1,
                high: 1.0,
                critical: 10.0,
              };
              return sum + (tier[r.artifact?.risk_category || "low"] || 0);
            }, 0)
            .toFixed(2)} WUSD`}
          sub="Across all runs"
        />
        <StatCard
          icon={<ShieldCheck className="w-5 h-5" />}
          label="On-Chain Attestations"
          value={attestations}
          sub="Verified on WeilChain"
        />
        <StatCard
          icon={<Scale className="w-5 h-5" />}
          label="HITL Pending"
          value={hitlPending}
          sub="Awaiting approval"
        />
      </div>

      {runs.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <RiskDonut runs={runs} />
          <SuccessFailBar runs={runs} />
          <StakingOverTime runs={runs} />
          <StepLatencyChart audit={audit} />
          <RiskHeatmap runs={runs} />
        </div>
      )}


      <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-slate-200 mb-3">
          System Stack
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="flex items-center gap-2 bg-slate-900/50 rounded-lg px-3 py-2">
            <Brain className="w-4 h-4 text-purple-400" />
            <div>
              <div className="text-xs text-slate-500">Intelligence</div>
              <div className="text-xs text-slate-300 font-medium">Ollama / OpenAI</div>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-slate-900/50 rounded-lg px-3 py-2">
            <ShieldCheck className="w-4 h-4 text-blue-400" />
            <div>
              <div className="text-xs text-slate-500">Validation</div>
              <div className="text-xs text-slate-300 font-medium">LLM Meta-Agent</div>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-slate-900/50 rounded-lg px-3 py-2">
            <Cpu className="w-4 h-4 text-green-400" />
            <div>
              <div className="text-xs text-slate-500">Execution</div>
              <div className="text-xs text-slate-300 font-medium">Icarus MCP</div>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-slate-900/50 rounded-lg px-3 py-2">
            <Scale className="w-4 h-4 text-orange-400" />
            <div>
              <div className="text-xs text-slate-500">Governance</div>
              <div className="text-xs text-slate-300 font-medium">Cerebrum HITL</div>
            </div>
          </div>
        </div>
      </div>

 
      <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl">
        <div className="px-5 py-4 border-b border-slate-700/50">
          <h2 className="text-sm font-semibold text-slate-200">
            Recent Activity
          </h2>
        </div>
        <div className="divide-y divide-slate-700/30">
          {audit.length === 0 ? (
            <EmptyState
              icon={<Activity className="w-8 h-8" />}
              title="No activity yet"
              description="Run a pipeline to see results here."
            />
          ) : (
            audit.slice(-10).reverse().map((entry) => (
              <div
                key={entry.entry_id}
                className="px-5 py-3 flex items-center gap-4 hover:bg-slate-700/10 transition-colors"
              >
                <div
                  className={`w-2 h-2 rounded-full ${
                    entry.status === "ok" || entry.status === "approved" || entry.status === "success"
                      ? "bg-green-400"
                      : entry.status === "failed" || entry.status === "blocked" || entry.status === "rejected"
                      ? "bg-red-400"
                      : "bg-yellow-400"
                  }`}
                />
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-slate-200 font-medium">
                    {entry.step}
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {entry.artifact_hash
                      ? `${entry.artifact_hash.slice(0, 16)}...`
                      : "—"}
                  </div>
                </div>
                <div className="text-xs text-slate-500">
                  {entry.status}
                </div>
                <div className="text-xs text-slate-600">
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
