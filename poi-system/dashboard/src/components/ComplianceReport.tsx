import { useState } from "react";
import { getComplianceReport } from "../services/api";
import type { ComplianceReport as ReportType } from "../types";

interface Props {
  jobId: string;
  onClose: () => void;
}

const categoryColor = (cat: string) => {
  switch (cat) {
    case "financial": return "text-yellow-400";
    case "security": return "text-red-400";
    case "compliance": return "text-blue-400";
    default: return "text-purple-400";
  }
};

const statusColor = (status: string) => {
  if (["success", "released", "approved", "passed"].includes(status?.toLowerCase())) return "text-green-400";
  if (["failed", "slashed", "rejected", "blocked"].includes(status?.toLowerCase())) return "text-red-400";
  return "text-yellow-400";
};

export function ComplianceReport({ jobId, onClose }: Props) {
  const [report, setReport] = useState<ReportType | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useState(() => {
    getComplianceReport(jobId)
      .then((r) => { setReport(r); setLoading(false); })
      .catch((e) => { setError(e.message); setLoading(false); });
  });

  if (loading) {
    return (
      <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
        <div className="bg-slate-800 rounded-xl p-8 text-slate-300">Loading report...</div>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
        <div className="bg-slate-800 rounded-xl p-8">
          <p className="text-red-400 mb-4">{error || "Report not available"}</p>
          <button onClick={onClose} className="px-4 py-2 bg-slate-700 text-white rounded-lg">Close</button>
        </div>
      </div>
    );
  }

  const a = report.artifact_summary;
  const v = report.validation;
  const g = report.governance;
  const e = report.economic;
  const att = report.attestation;
  const ex = report.execution;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-slate-800 border border-slate-700 rounded-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="sticky top-0 bg-slate-800 border-b border-slate-700 px-6 py-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-100">Compliance Report</h2>
            <p className="text-xs text-slate-400">{report.report_id} | {new Date(report.generated_at).toLocaleString()}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl">&times;</button>
        </div>

        <div className="p-6 space-y-5">
          {/* Request */}
          <Section title="Request">
            <Row label="User Request" value={report.request.user_request} />
            <Row label="Job ID" value={report.request.job_id} mono />
            <Row label="Status" value={report.status} color={statusColor(report.status)} />
          </Section>

          {/* Artifact */}
          <Section title="Intelligence Artifact">
            <Row label="Artifact ID" value={a.artifact_id} mono />
            <Row label="Goal" value={a.goal} />
            <Row label="Risk Score" value={String(a.risk_score)} />
            <Row label="Risk Category" value={a.risk_category} color={
              a.risk_category === "critical" ? "text-red-400" :
              a.risk_category === "high" ? "text-orange-400" :
              a.risk_category === "medium" ? "text-yellow-400" : "text-green-400"
            } />
            <Row label="Confidence" value={`${(Number(a.confidence_score) * 100).toFixed(0)}%`} />
            <Row label="Reasoning Steps" value={String(a.reasoning_steps)} />
            <Row label="Planned Tools" value={a.tool_calls_planned.join(", ") || "N/A"} />
            <Row label="Fallback Plan" value={a.fallback_plan || "N/A"} />
          </Section>

          {/* Validation */}
          <Section title="Validation">
            <Row label="Passed" value={v.passed ? "YES" : "NO"} color={v.passed ? "text-green-400" : "text-red-400"} />
            <Row label="LLM Quality" value={v.llm_quality} />
            {v.issues.length > 0 && (
              <div className="mt-2">
                <span className="text-xs text-slate-400">Issues:</span>
                <ul className="mt-1 space-y-1">
                  {v.issues.map((issue, i) => (
                    <li key={i} className="text-xs text-red-300 bg-red-500/10 rounded px-2 py-1">{issue}</li>
                  ))}
                </ul>
              </div>
            )}
          </Section>

          {/* Matched Policies */}
          <Section title="RAG Policies Matched">
            {report.policies_matched.length === 0 ? (
              <p className="text-sm text-slate-500">No policies matched</p>
            ) : (
              <div className="space-y-2">
                {report.policies_matched.map((p, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm">
                    <span className={`text-xs font-medium ${categoryColor(p.category)}`}>[{p.category.toUpperCase()}]</span>
                    <span className="text-slate-300 flex-1">{p.text}</span>
                    <span className={`text-xs font-mono ${p.similarity > 0.75 ? "text-green-400" : "text-yellow-400"}`}>
                      {(p.similarity * 100).toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {/* Governance */}
          <Section title="Governance">
            <Row label="HITL Required" value={g.hitl_required ? "YES" : "NO"} />
            <Row label="Decision" value={g.decision} color={statusColor(g.decision)} />
          </Section>

          {/* Economic */}
          <Section title="Economic Staking">
            <Row label="Stake ID" value={e.stake_id} mono />
            <Row label="Amount" value={`${e.stake_amount} tokens`} />
            <Row label="Status" value={e.stake_status} color={statusColor(e.stake_status)} />
          </Section>

          {/* Attestation */}
          <Section title="Blockchain Attestation">
            <Row label="Attestation ID" value={att.attestation_id} mono />
            <Row label="Artifact Hash" value={att.artifact_hash} mono />
            <Row label="Blockchain Verified" value={att.blockchain_verified ? "YES" : "NO"} color={att.blockchain_verified ? "text-green-400" : "text-slate-400"} />
          </Section>

          {/* Execution */}
          <Section title="Execution">
            <Row label="Status" value={ex.status} color={statusColor(ex.status)} />
            <Row label="Method" value={ex.method} />
            <Row label="Tools Executed" value={ex.tools_executed.join(", ") || "N/A"} />
          </Section>

          {/* Compliance Note */}
          <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-4">
            <p className="text-xs text-blue-300">{report.compliance_note}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-300 mb-2 uppercase tracking-wider">{title}</h3>
      <div className="bg-slate-900/50 border border-slate-700 rounded-lg p-4 space-y-1.5">
        {children}
      </div>
    </div>
  );
}

function Row({ label, value, mono, color }: { label: string; value: string; mono?: boolean; color?: string }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-slate-400">{label}</span>
      <span className={`${mono ? "font-mono text-xs" : ""} ${color || "text-slate-200"} max-w-[60%] text-right break-all`}>
        {value || "N/A"}
      </span>
    </div>
  );
}
