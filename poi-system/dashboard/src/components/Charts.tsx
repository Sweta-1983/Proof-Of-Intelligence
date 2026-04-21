import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
  AreaChart,
  Area,
} from "recharts";
import type { PipelineResult, AuditEntry } from "../types";

const RISK_COLORS: Record<string, string> = {
  low: "#22c55e",
  medium: "#eab308",
  high: "#f97316",
  critical: "#ef4444",
};

const STATUS_COLORS: Record<string, string> = {
  success: "#22c55e",
  blocked: "#ef4444",
  pending: "#eab308",
};



export function RiskDonut({ runs }: { runs: PipelineResult[] }) {
  const data = (["low", "medium", "high", "critical"] as const).map((level) => ({
    name: level.charAt(0).toUpperCase() + level.slice(1),
    value: runs.filter((r) => r.artifact?.risk_category === level).length,
    color: RISK_COLORS[level],
  })).filter((d) => d.value > 0);

  if (data.length === 0) return null;

  return (
    <div className="card-bg rounded-xl p-5">
      <h3 className="text-sm font-semibold text-primary mb-3">Risk Distribution</h3>
      <ResponsiveContainer width="100%" height={200}>
        <PieChart>
          <Pie
            data={data}
            innerRadius={50}
            outerRadius={80}
            paddingAngle={3}
            dataKey="value"
            stroke="none"
          >
            {data.map((entry, i) => (
              <Cell key={i} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              background: "#1e293b",
              border: "1px solid #334155",
              borderRadius: "8px",
              color: "#e2e8f0",
              fontSize: "12px",
            }}
          />
          <Legend
            formatter={(value: string) => (
              <span style={{ color: "#94a3b8", fontSize: "11px" }}>{value}</span>
            )}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SuccessFailBar({ runs }: { runs: PipelineResult[] }) {
  const data = [
    {
      name: "Success",
      count: runs.filter((r) => r.execution_result?.status === "success").length,
      color: STATUS_COLORS.success,
    },
    {
      name: "Blocked",
      count: runs.filter((r) => r.execution_result?.status === "blocked").length,
      color: STATUS_COLORS.blocked,
    },
    {
      name: "Pending",
      count: runs.filter(
        (r) =>
          !r.execution_result ||
          (r.execution_result.status !== "success" && r.execution_result.status !== "blocked")
      ).length,
      color: STATUS_COLORS.pending,
    },
  ].filter((d) => d.count > 0);

  if (data.length === 0) return null;

  return (
    <div className="card-bg rounded-xl p-5">
      <h3 className="text-sm font-semibold text-primary mb-3">Pipeline Outcomes</h3>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} barSize={36}>
          <XAxis
            dataKey="name"
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              background: "#1e293b",
              border: "1px solid #334155",
              borderRadius: "8px",
              color: "#e2e8f0",
              fontSize: "12px",
            }}
          />
          <Bar dataKey="count" radius={[6, 6, 0, 0]}>
            {data.map((entry, i) => (
              <Cell key={i} fill={entry.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function StakingOverTime({ runs }: { runs: PipelineResult[] }) {
  const stakeAmounts: Record<string, number> = {
    low: 0.01,
    medium: 0.1,
    high: 1.0,
    critical: 10.0,
  };

  const data = runs
    .filter((r) => r.stake_id && r.artifact)
    .map((r, i) => ({
      index: i + 1,
      staked: stakeAmounts[r.artifact!.risk_category] || 0,
      cumulative: 0,
    }));

  let cum = 0;
  data.forEach((d) => {
    cum += d.staked;
    d.cumulative = parseFloat(cum.toFixed(2));
  });

  if (data.length === 0) return null;

  return (
    <div className="card-bg rounded-xl p-5">
      <h3 className="text-sm font-semibold text-primary mb-3">Cumulative Staking</h3>
      <ResponsiveContainer width="100%" height={200}>
        <AreaChart data={data}>
          <defs>
            <linearGradient id="stakeGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.3} />
              <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="index"
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            label={{ value: "Run #", position: "insideBottom", offset: -5, fill: "#64748b", fontSize: 10 }}
          />
          <YAxis
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            label={{ value: "WUSD", angle: -90, position: "insideLeft", fill: "#64748b", fontSize: 10 }}
          />
          <Tooltip
            contentStyle={{
              background: "#1e293b",
              border: "1px solid #334155",
              borderRadius: "8px",
              color: "#e2e8f0",
              fontSize: "12px",
            }}
            formatter={(value) => [`${value} WUSD`, "Total Staked"]}
          />
          <Area
            type="monotone"
            dataKey="cumulative"
            stroke="#8b5cf6"
            strokeWidth={2}
            fill="url(#stakeGrad)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RiskHeatmap({ runs }: { runs: PipelineResult[] }) {
  if (runs.length === 0) return null;

  return (
    <div className="card-bg rounded-xl p-5">
      <h3 className="text-sm font-semibold text-primary mb-3">Risk Timeline</h3>
      <div className="flex flex-wrap gap-1.5">
        {runs.map((run, i) => {
          const risk = run.artifact?.risk_category || "low";
          const colors: Record<string, string> = {
            low: "bg-green-500",
            medium: "bg-yellow-500",
            high: "bg-orange-500",
            critical: "bg-red-500",
          };
          return (
            <div
              key={i}
              className={`w-5 h-5 rounded-sm ${colors[risk]} opacity-80 hover:opacity-100 transition-opacity cursor-default`}
              title={`Run ${i + 1}: ${risk} risk — ${run.user_request.slice(0, 50)}`}
            />
          );
        })}
      </div>
      <div className="flex items-center gap-3 mt-3 text-xs text-slate-500">
        <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-green-500" /> Low</span>
        <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-yellow-500" /> Medium</span>
        <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-orange-500" /> High</span>
        <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-red-500" /> Critical</span>
      </div>
    </div>
  );
}

export function StepLatencyChart({ audit }: { audit: AuditEntry[] }) {
  const stepCounts: Record<string, number> = {};

  audit.forEach((a) => {
    stepCounts[a.step] = (stepCounts[a.step] || 0) + 1;
  });

  const data = Object.entries(stepCounts)
    .map(([step, count]) => ({ step, count }))
    .sort((a, b) => b.count - a.count);

  if (data.length === 0) return null;

  const STEP_BAR_COLORS: Record<string, string> = {
    reason: "#3b82f6",
    validate: "#10b981",
    governance_hitl: "#8b5cf6",
    stake: "#eab308",
    attest: "#06b6d4",
    execute: "#22c55e",
    blocked: "#ef4444",
  };

  return (
    <div className="card-bg rounded-xl p-5">
      <h3 className="text-sm font-semibold text-primary mb-3">Audit Steps Frequency</h3>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} layout="vertical" barSize={20}>
          <XAxis
            type="number"
            allowDecimals={false}
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            type="category"
            dataKey="step"
            tick={{ fill: "#94a3b8", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={100}
          />
          <Tooltip
            contentStyle={{
              background: "#1e293b",
              border: "1px solid #334155",
              borderRadius: "8px",
              color: "#e2e8f0",
              fontSize: "12px",
            }}
          />
          <Bar dataKey="count" radius={[0, 6, 6, 0]}>
            {data.map((entry, i) => (
              <Cell key={i} fill={STEP_BAR_COLORS[entry.step] || "#64748b"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
