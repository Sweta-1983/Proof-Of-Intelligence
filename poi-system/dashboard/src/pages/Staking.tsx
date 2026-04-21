import { Coins, TrendingUp, AlertTriangle, CheckCircle } from "lucide-react";
import { StatCard } from "../components/StatCard";
import type { PipelineResult } from "../types";

const TIERS = [
  { level: "LOW", amount: "0.01 WUSD", hitl: false, color: "bg-green-500" },
  { level: "MEDIUM", amount: "0.10 WUSD", hitl: false, color: "bg-yellow-500" },
  { level: "HIGH", amount: "1.00 WUSD", hitl: true, color: "bg-orange-500" },
  { level: "CRITICAL", amount: "10.00 WUSD", hitl: true, color: "bg-red-500" },
];

interface StakingProps {
  runs: PipelineResult[];
  onChainBalance: number;
}

export function Staking({ runs, onChainBalance }: StakingProps) {
  const stakeAmounts: Record<string, number> = {
    low: 0.01,
    medium: 0.1,
    high: 1.0,
    critical: 10.0,
  };

  const stakedRuns = runs.filter((r) => r.stake_id);
  const totalStaked = stakedRuns.reduce(
    (sum, r) => sum + (stakeAmounts[r.artifact?.risk_category || "low"] || 0),
    0
  );
  const released = runs.filter(
    (r) => r.stake_id && r.execution_result?.status === "success"
  ).length;
  const slashed = runs.filter(
    (r) => r.stake_id && r.execution_result?.status === "failed"
  ).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          icon={<Coins className="w-5 h-5" />}
          label="Total Staked"
          value={`${totalStaked.toFixed(2)} WUSD`}
          sub={`${stakedRuns.length} stakes`}
        />
        <StatCard
          icon={<CheckCircle className="w-5 h-5" />}
          label="Released"
          value={released}
          sub="Successful executions"
        />
        <StatCard
          icon={<AlertTriangle className="w-5 h-5" />}
          label="Slashed"
          value={slashed}
          sub="Failed executions"
        />
      </div>

      {(() => {
        const agentStakes = new Map<string, { staked: number; released: number; slashed: number }>();
        stakedRuns.forEach(r => {
          const id = r.artifact?.agent_id || "default";
          const current = agentStakes.get(id) || { staked: 0, released: 0, slashed: 0 };
          const amount = stakeAmounts[r.artifact?.risk_category || "low"] || 0;
          current.staked += amount;
          if (r.execution_result?.status === "success") current.released += amount;
          if (r.execution_result?.status === "failed") current.slashed += amount;
          agentStakes.set(id, current);
        });

        if (agentStakes.size <= 1) return null;

        return (
          <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-200 mb-3">Per-Agent Staking</h2>
            <div className="space-y-3">
              {Array.from(agentStakes.entries()).map(([id, stats]) => (
                <div key={id} className="flex items-center gap-4 bg-slate-900/50 rounded-lg p-3">
                  <div className="text-xs text-slate-400 font-mono w-24 truncate">{id.slice(0, 8)}...</div>
                  <div className="flex-1 flex gap-4 text-xs">
                    <span className="text-slate-300">Staked: <strong>{stats.staked.toFixed(2)}</strong></span>
                    <span className="text-green-400">Released: <strong>{stats.released.toFixed(2)}</strong></span>
                    <span className="text-red-400">Slashed: <strong>{stats.slashed.toFixed(2)}</strong></span>
                  </div>
                  <div className="h-1.5 w-32 bg-slate-700 rounded-full overflow-hidden flex">
                    {stats.staked > 0 && (
                      <>
                        <div className="h-full bg-green-500" style={{ width: `${(stats.released / stats.staked) * 100}%` }} />
                        <div className="h-full bg-red-500" style={{ width: `${(stats.slashed / stats.staked) * 100}%` }} />
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}
      {onChainBalance > 0 && (
        <div className="bg-purple-500/10 border border-purple-500/20 rounded-xl p-5">
          <div className="flex items-center gap-3">
            <TrendingUp className="w-5 h-5 text-purple-400" />
            <div>
              <div className="text-sm font-semibold text-purple-300">
                On-Chain Balance
              </div>
              <div className="text-lg font-bold text-purple-200">
                {(onChainBalance / 1_000_000).toFixed(6)} WUSD
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-slate-200 mb-4">
          Staking Tiers
        </h2>
        <div className="grid grid-cols-4 gap-3">
          {TIERS.map((tier) => (
            <div
              key={tier.level}
              className="bg-slate-900/50 rounded-lg p-3 border border-slate-700/30"
            >
              <div className="flex items-center gap-2 mb-2">
                <div className={`w-2.5 h-2.5 rounded-full ${tier.color}`} />
                <span className="text-xs font-semibold text-slate-300">
                  {tier.level}
                </span>
              </div>
              <div className="text-lg font-bold text-slate-200">
                {tier.amount}
              </div>
              <div className="text-[10px] text-slate-500 mt-1">
                {tier.hitl ? "HITL Required" : "Auto-approved"}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl">
        <div className="px-5 py-4 border-b border-slate-700/50">
          <h2 className="text-sm font-semibold text-slate-200">
            Recent Stakes
          </h2>
        </div>
        {stakedRuns.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            No stakes yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-700/30">
                  <th className="px-5 py-3 font-medium">Stake ID</th>
                  <th className="px-5 py-3 font-medium">Risk</th>
                  <th className="px-5 py-3 font-medium">Amount</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Request</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/30">
                {[...stakedRuns].reverse().map((run, i) => {
                  const risk = run.artifact?.risk_category || "low";
                  const amount = stakeAmounts[risk] || 0;
                  const execStatus =
                    run.execution_result?.status || "pending";
                  return (
                    <tr
                      key={i}
                      className="hover:bg-slate-700/20 transition-colors"
                    >
                      <td className="px-5 py-3 font-mono text-slate-300">
                        {run.stake_id}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-block w-2 h-2 rounded-full mr-2 ${
                            risk === "low"
                              ? "bg-green-500"
                              : risk === "medium"
                              ? "bg-yellow-500"
                              : risk === "high"
                              ? "bg-orange-500"
                              : "bg-red-500"
                          }`}
                        />
                        {risk}
                      </td>
                      <td className="px-5 py-3 text-slate-200">
                        {amount.toFixed(2)} WUSD
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`text-xs font-medium px-2 py-0.5 rounded ${
                            execStatus === "success"
                              ? "bg-green-500/10 text-green-400"
                              : execStatus === "blocked"
                              ? "bg-red-500/10 text-red-400"
                              : "bg-yellow-500/10 text-yellow-400"
                          }`}
                        >
                          {execStatus === "success"
                            ? "Released"
                            : execStatus === "failed"
                            ? "Slashed"
                            : "Locked"}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-slate-400 max-w-xs truncate">
                        {run.user_request}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
