import { useState, useEffect } from "react";
import {
  Scale,
  CheckCircle,
  XCircle,
  Clock,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { StatCard } from "../components/StatCard";
import { RiskBadge } from "../components/RiskBadge";
import { CopyHash } from "../components/CopyHash";
import { submitGovernanceDecision } from "../services/api";
import type { PipelineResult, RiskLevel } from "../types";

function HitlTimer({ createdAt }: { createdAt?: number }) {
  const [remaining, setRemaining] = useState(300);

  useEffect(() => {
    const start = createdAt || Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      setRemaining(Math.max(0, 300 - elapsed));
    }, 1000);
    return () => clearInterval(timer);
  }, [createdAt]);

  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  const urgent = remaining < 60;

  return (
    <span className={`text-xs font-mono px-2 py-0.5 rounded ${urgent ? "bg-red-500/10 text-red-400 animate-pulse" : "bg-slate-700/50 text-slate-400"}`}>
      {mins}:{secs.toString().padStart(2, "0")}
    </span>
  );
}

interface PendingReview {
  namespace: string;
  flowId: string;
  request: string;
  riskCategory: string;
  artifactId: string;
  confidence: number;
}

interface GovernanceProps {
  runs: PipelineResult[];
  pendingReviews: PendingReview[];
  onDecision: (flowId: string, decision: "approved" | "rejected") => void;
}

export function Governance({ runs, pendingReviews, onDecision }: GovernanceProps) {
  const [deciding, setDeciding] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const govRuns = runs.filter((r) => r.governance_result);
  const approved = govRuns.filter((r) => r.governance_result?.approved).length;
  const rejected = govRuns.filter(
    (r) => r.governance_result && !r.governance_result.approved
  ).length;
  const handleDecision = async (
    review: PendingReview,
    decision: "approved" | "rejected"
  ) => {
    setDeciding(review.flowId);
    setDecisionError(null);
    try {
      await submitGovernanceDecision(
        review.namespace,
        review.flowId,
        decision
      );
      onDecision(review.flowId, decision);
    } catch (e) {
      setDecisionError(
        e instanceof Error ? e.message : "Decision failed"
      );
    } finally {
      setDeciding(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatCard
          icon={<Scale className="w-5 h-5" />}
          label="Governance Reviews"
          value={govRuns.length}
          sub="Total processed"
        />
        <StatCard
          icon={<CheckCircle className="w-5 h-5" />}
          label="Approved"
          value={approved}
          sub={`${govRuns.length > 0 ? ((approved / govRuns.length) * 100).toFixed(0) : 0}% approval rate`}
        />
        <StatCard
          icon={<XCircle className="w-5 h-5" />}
          label="Rejected"
          value={rejected}
          sub="Blocked by governance"
        />
        <StatCard
          icon={<Clock className="w-5 h-5" />}
          label="Pending Reviews"
          value={pendingReviews.length}
          sub="Awaiting human decision"
        />
      </div>

      {pendingReviews.length > 0 && (
        <div className="bg-purple-500/5 border border-purple-500/20 rounded-xl">
          <div className="px-5 py-4 border-b border-purple-500/20 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-purple-400 animate-pulse-dot" />
            <h2 className="text-sm font-semibold text-purple-300">
              Pending HITL Reviews ({pendingReviews.length})
            </h2>
          </div>
          {decisionError && (
            <div className="px-5 py-2 text-sm text-red-400 bg-red-500/5">
              {decisionError}
            </div>
          )}
          <div className="divide-y divide-purple-500/10">
            {pendingReviews.map((review) => (
              <div
                key={review.flowId}
                className="px-5 py-4 space-y-3"
              >
                <div className="flex items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-slate-200 truncate">
                      {review.request}
                    </div>
                    <div className="flex items-center gap-3 mt-1">
                      <span className="text-xs text-slate-500">
                        Flow: <span className="font-mono">{review.flowId}</span>
                      </span>
                      <span className="text-xs text-slate-500">
                        Confidence: {(review.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                  </div>
                  <HitlTimer />
                  <RiskBadge level={review.riskCategory as RiskLevel} />
                </div>
                <div className="flex items-center gap-3 mt-2">
                  <CopyHash hash={review.artifactId} />
                  <div className="flex-1" />
                  <button
                    onClick={() => handleDecision(review, "rejected")}
                    disabled={deciding === review.flowId}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 text-sm font-medium transition-colors disabled:opacity-50"
                  >
                    <XCircle className="w-4 h-4" />
                    Reject
                  </button>
                  <button
                    onClick={() => handleDecision(review, "approved")}
                    disabled={deciding === review.flowId}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-green-500/10 text-green-400 border border-green-500/20 hover:bg-green-500/20 text-sm font-medium transition-colors disabled:opacity-50"
                  >
                    {deciding === review.flowId ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle className="w-4 h-4" />
                    )}
                    Approve
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-slate-200 mb-4">
          Governance Policy
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {[
            { label: "Max Transfer (no HITL)", value: "100 WUSD" },
            { label: "Min Confidence", value: "0.70" },
            { label: "Max Risk (no HITL)", value: "MEDIUM" },
            { label: "Cooldown After Slash", value: "3600s" },
            { label: "Max Consecutive Fails", value: "3" },
          ].map((p) => (
            <div key={p.label} className="bg-slate-900/50 rounded-lg p-3">
              <div className="text-[10px] text-slate-500 mb-1">{p.label}</div>
              <div className="text-sm font-semibold text-slate-200">
                {p.value}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-slate-200 mb-3">
          Cerebrum Step Agent Flow
        </h2>
        <div className="flex items-center gap-2 overflow-x-auto py-2">
          {[
            { step: "ReceiveArtifact", desc: "Validate input" },
            { step: "ApplyPolicy", desc: "Check thresholds" },
            { step: "HitlCheckpoint", desc: "PAUSE for human" },
            { step: "RecordDecision", desc: "Log approval" },
            { step: "Complete", desc: "Resume pipeline" },
          ].map((s, i) => (
            <div key={s.step} className="flex items-center">
              <div
                className={`px-3 py-2 rounded-lg border ${
                  s.step === "HitlCheckpoint"
                    ? "bg-purple-500/15 border-purple-500/30 text-purple-400"
                    : "bg-slate-700/30 border-slate-600/30 text-slate-400"
                }`}
              >
                <div className="text-xs font-medium whitespace-nowrap">
                  {s.step}
                </div>
                <div className="text-[10px] opacity-60">{s.desc}</div>
              </div>
              {i < 4 && (
                <div className="w-4 h-0.5 bg-slate-700" />
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl">
        <div className="px-5 py-4 border-b border-slate-700/50">
          <h2 className="text-sm font-semibold text-slate-200">
            Governance History
          </h2>
        </div>
        {govRuns.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            No governance reviews yet. Run a high-risk pipeline request.
          </div>
        ) : (
          <div className="divide-y divide-slate-700/30">
            {[...govRuns].reverse().map((run, i) => {
              const gov = run.governance_result!;
              return (
                <div
                  key={i}
                  className="px-5 py-4 flex items-center gap-4"
                >
                  <div
                    className={`p-2 rounded-lg ${
                      gov.approved
                        ? "bg-green-500/10 text-green-400"
                        : "bg-red-500/10 text-red-400"
                    }`}
                  >
                    {gov.approved ? (
                      <CheckCircle className="w-4 h-4" />
                    ) : (
                      <XCircle className="w-4 h-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-slate-200 truncate">
                      {run.user_request}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {gov.hitl_required ? "HITL review" : "Auto-reviewed"}
                      {gov.reasons.length > 0 &&
                        ` — ${gov.reasons.join(", ")}`}
                    </div>
                  </div>
                  {run.artifact && (
                    <RiskBadge
                      level={run.artifact.risk_category as RiskLevel}
                    />
                  )}
                  <span
                    className={`text-xs font-medium px-2 py-0.5 rounded ${
                      gov.approved
                        ? "bg-green-500/10 text-green-400"
                        : "bg-red-500/10 text-red-400"
                    }`}
                  >
                    {gov.approved ? "Approved" : "Rejected"}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
