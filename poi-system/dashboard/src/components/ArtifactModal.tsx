import { X, Download, Shield, Brain, Wrench, AlertTriangle } from "lucide-react";
import { RiskBadge } from "./RiskBadge";
import { CopyHash } from "./CopyHash";
import type { PipelineResult } from "../types";

interface ArtifactModalProps {
  run: PipelineResult;
  onClose: () => void;
  jobId?: string;
}

export function ArtifactModal({ run, onClose, jobId }: ArtifactModalProps) {
  if (!run.artifact) return null;
  const a = run.artifact;

  const handleExport = () => {
    if (!jobId) {
      const proof = {
        proof_of_intelligence: {
          user_request: run.user_request,
          artifact: run.artifact,
          validation_result: run.validation_result,
          governance_result: run.governance_result,
          stake_id: run.stake_id,
          attestation_id: run.attestation_id,
          execution_result: run.execution_result,
        },
      };
      const blob = new Blob([JSON.stringify(proof, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `poi-proof-${a.artifact_id.slice(0, 8)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-3xl max-h-[85vh] overflow-y-auto m-4" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-slate-900 border-b border-slate-700 px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Brain className="w-5 h-5 text-blue-400" />
            <h2 className="text-lg font-semibold text-slate-100">Intelligence Artifact</h2>
            <RiskBadge level={a.risk_category} />
          </div>
          <div className="flex items-center gap-2">
            <button onClick={handleExport} className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-blue-400 transition-colors" title="Export proof">
              <Download className="w-4 h-4" />
            </button>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-6 py-5 space-y-6">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-xs text-slate-500 mb-1">Artifact ID</div>
              <CopyHash hash={a.artifact_id} />
            </div>
            <div>
              <div className="text-xs text-slate-500 mb-1">Agent ID</div>
              <CopyHash hash={a.agent_id} chars={12} />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="bg-slate-800/50 rounded-lg p-3 text-center">
              <div className="text-xs text-slate-500 mb-1">Risk Score</div>
              <div className={`text-xl font-bold ${a.risk_score >= 0.7 ? "text-red-400" : a.risk_score >= 0.4 ? "text-yellow-400" : "text-green-400"}`}>
                {(a.risk_score * 100).toFixed(0)}%
              </div>
            </div>
            <div className="bg-slate-800/50 rounded-lg p-3 text-center">
              <div className="text-xs text-slate-500 mb-1">Confidence</div>
              <div className={`text-xl font-bold ${a.confidence_score >= 0.7 ? "text-green-400" : "text-yellow-400"}`}>
                {(a.confidence_score * 100).toFixed(0)}%
              </div>
            </div>
            <div className="bg-slate-800/50 rounded-lg p-3 text-center">
              <div className="text-xs text-slate-500 mb-1">Risk Category</div>
              <div className="text-xl font-bold text-slate-200 uppercase">{a.risk_category}</div>
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 mb-1 flex items-center gap-1"><Brain className="w-3 h-3" /> Goal</div>
            <div className="text-sm text-slate-200 bg-slate-800/50 rounded-lg p-3">{a.goal}</div>
          </div>

          {a.context && (
            <div>
              <div className="text-xs text-slate-500 mb-1">Context</div>
              <div className="text-sm text-slate-300 bg-slate-800/50 rounded-lg p-3">{a.context}</div>
            </div>
          )}

          {a.assumptions.length > 0 && (
            <div>
              <div className="text-xs text-slate-500 mb-2">Assumptions</div>
              <div className="space-y-1">
                {a.assumptions.map((assumption, i) => (
                  <div key={i} className="flex items-start gap-2 text-sm text-slate-300">
                    <span className="text-slate-600 mt-0.5">&bull;</span>
                    <span>{assumption}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="text-xs text-slate-500 mb-2 flex items-center gap-1"><Shield className="w-3 h-3" /> Reasoning Chain</div>
            <div className="space-y-2">
              {a.reasoning_chain.map((step, i) => (
                <div key={i} className="flex gap-3 text-sm">
                  <div className="w-6 h-6 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center text-xs font-medium flex-shrink-0">{i + 1}</div>
                  <div className="text-slate-300 pt-0.5">{step}</div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 mb-2 flex items-center gap-1"><Wrench className="w-3 h-3" /> Predicted Tool Calls</div>
            <div className="space-y-2">
              {a.predicted_tool_calls.map((tc, i) => (
                <div key={i} className="bg-slate-800/50 rounded-lg p-3">
                  <div className="text-sm text-slate-200 font-mono mb-1">{tc.tool_name}</div>
                  <pre className="text-xs text-slate-400 font-mono">{JSON.stringify(tc.parameters, null, 2)}</pre>
                  <div className="text-xs text-slate-500 mt-1">Expected: {tc.expected_outcome}</div>
                </div>
              ))}
            </div>
          </div>

          {run.validation_result && (
            <div>
              <div className="text-xs text-slate-500 mb-2 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> Validation Result
              </div>
              <div className={`rounded-lg p-3 ${run.validation_result.passed ? "bg-green-500/10 border border-green-500/20" : "bg-red-500/10 border border-red-500/20"}`}>
                <div className={`text-sm font-medium ${run.validation_result.passed ? "text-green-400" : "text-red-400"}`}>
                  {run.validation_result.passed ? "Passed" : "Failed"}
                </div>
                {run.validation_result.issues.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {run.validation_result.issues.map((issue, i) => (
                      <div key={i} className="text-xs text-slate-400">&bull; {issue}</div>
                    ))}
                  </div>
                )}
                {run.validation_result.artifact_hash && (
                  <div className="mt-2">
                    <span className="text-xs text-slate-500">Hash: </span>
                    <CopyHash hash={run.validation_result.artifact_hash} chars={24} />
                  </div>
                )}
              </div>
            </div>
          )}

          {run.execution_result && run.execution_result.status !== "blocked" && (
            <div>
              <div className="text-xs text-slate-500 mb-2">Execution Result</div>
              <div className="bg-slate-800/50 rounded-lg p-3 space-y-2">
                <div className="flex items-center gap-3">
                  <span className={`text-xs font-medium px-2 py-0.5 rounded ${run.execution_result.status === "success" ? "bg-green-500/10 text-green-400" : "bg-red-500/10 text-red-400"}`}>
                    {run.execution_result.status}
                  </span>
                  {run.execution_result.execution_method && (
                    <span className="text-xs text-purple-400">via {run.execution_result.execution_method}</span>
                  )}
                </div>
                {run.execution_result.tool_calls_executed && run.execution_result.tool_calls_executed.length > 0 && (
                  <div>
                    <div className="text-xs text-slate-500 mb-1">Executed Tools</div>
                    {run.execution_result.tool_calls_executed.map((tc, i) => (
                      <div key={i} className="text-xs text-slate-300 font-mono">&bull; {tc}</div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {a.fallback_plan && (
            <div>
              <div className="text-xs text-slate-500 mb-1">Fallback Plan</div>
              <div className="text-sm text-slate-300 bg-slate-800/50 rounded-lg p-3">{a.fallback_plan}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
