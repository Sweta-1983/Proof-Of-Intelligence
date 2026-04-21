import { useState } from "react";
import { Send, ChevronDown, ChevronUp, Loader2, Wifi, WifiOff, Eye, FileText } from "lucide-react";
import { RiskBadge } from "../components/RiskBadge";
import { CopyHash } from "../components/CopyHash";
import { PipelineFlow } from "../components/PipelineFlow";
import { ArtifactModal } from "../components/ArtifactModal";
import { ComplianceReport } from "../components/ComplianceReport";
import type { PipelineResult, RiskLevel } from "../types";
import type { LiveProgress, StepLogEntry } from "../App";

interface PipelineProps {
  runs: PipelineResult[];
  onSubmit: (request: string) => void;
  loading: boolean;
  error: string | null;
  liveProgress: LiveProgress | null;
  streamMode: "sse" | "poll" | null;
  stepLog: StepLogEntry[];
  jobIds?: string[];
}

export function Pipeline({ runs, onSubmit, loading, error, liveProgress, streamMode, stepLog, jobIds = [] }: PipelineProps) {
  const [request, setRequest] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [inspecting, setInspecting] = useState<number | null>(null);
  const [reportJobId, setReportJobId] = useState<string | null>(null);

  const submit = () => {
    if (!request.trim() || loading) return;
    onSubmit(request.trim());
    setRequest("");
  };

  function getCompletedSteps(run: PipelineResult): string[] {
    const steps: string[] = [];
    if (run.artifact) steps.push("reason");
    if (run.validation_result) steps.push("validate");
    if (run.governance_result) steps.push("governance_hitl");
    if (run.stake_id) steps.push("stake");
    if (run.attestation_id) steps.push("attest");
    if (run.execution_result) steps.push("execute");
    return steps;
  }

  function getSkippedSteps(run: PipelineResult): string[] {
    if (
      run.artifact &&
      !run.governance_result &&
      run.execution_result?.status !== "blocked"
    ) {
      return ["governance_hitl"];
    }
    return [];
  }

  return (
    <div className="space-y-6">
    
      <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-slate-200 mb-3">
          New Pipeline Request
        </h2>
        <div className="flex gap-3">
          <input
            type="text"
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="e.g. Transfer 500 WUSD to account xyz"
            className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-4 py-2.5 text-sm text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-blue-500 transition-colors"
          />
          <button
            onClick={submit}
            disabled={loading || !request.trim()}
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            Run
          </button>
        </div>
        {error && (
          <div className="mt-3 text-sm text-red-400 bg-red-500/10 rounded-lg px-4 py-2">
            {error}
          </div>
        )}
      </div>

      {liveProgress && (
        <div className="bg-blue-500/5 border border-blue-500/20 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
            <span className="text-sm font-medium text-blue-300">Pipeline Running</span>
            <div className="flex-1" />
            {streamMode && (
              <span className={`flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded ${
                streamMode === "sse"
                  ? "bg-green-500/10 text-green-400"
                  : "bg-yellow-500/10 text-yellow-400"
              }`}>
                {streamMode === "sse" ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                {streamMode === "sse" ? "Live Stream" : "Polling"}
              </span>
            )}
          </div>
          <PipelineFlow
            completedSteps={liveProgress.completedSteps}
            activeStep={liveProgress.currentStep}
          />
          <div className="text-xs text-slate-400">{liveProgress.stepDetail}</div>

          {stepLog.length > 0 && (
            <div className="mt-2 space-y-1 border-t border-slate-700/30 pt-2">
              {stepLog.map((entry, i) => (
                <div key={i} className="flex items-center gap-2 text-xs animate-fade-in">
                  <span className="text-slate-600 font-mono w-16 flex-shrink-0">{entry.time}</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400 flex-shrink-0" />
                  <span className="text-slate-400 font-medium">{entry.step}</span>
                  <span className="text-slate-500">{entry.detail}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl">
        <div className="px-5 py-4 border-b border-slate-700/50">
          <h2 className="text-sm font-semibold text-slate-200">
            Pipeline Runs ({runs.length})
          </h2>
        </div>

        {runs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-8 text-center">
            <div className="p-4 rounded-2xl bg-slate-800/50 text-slate-500 mb-4">
              <Send className="w-8 h-8" />
            </div>
            <h3 className="text-sm font-semibold text-slate-200 mb-1">No pipeline runs yet</h3>
            <p className="text-xs text-slate-500 max-w-xs">Submit a request above to run the 7-layer PoI pipeline and see results here.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-700/30">
            {[...runs].reverse().map((run, idx) => {
              const realIdx = runs.length - 1 - idx;
              const isExpanded = expanded === realIdx;
              const status = run.execution_result?.status || "unknown";

              return (
                <div key={realIdx}>
                  <button
                    onClick={() =>
                      setExpanded(isExpanded ? null : realIdx)
                    }
                    className="w-full px-5 py-3.5 flex items-center gap-4 hover:bg-slate-700/20 transition-colors"
                  >
                    <div
                      className={`w-2 h-2 rounded-full flex-shrink-0 ${
                        status === "success"
                          ? "bg-green-400"
                          : status === "blocked"
                          ? "bg-red-400"
                          : "bg-yellow-400"
                      }`}
                    />
                    <div className="flex-1 text-left min-w-0">
                      <div className="text-sm text-slate-200 truncate">
                        {run.user_request}
                      </div>
                    </div>
                    {run.artifact && (
                      <RiskBadge
                        level={run.artifact.risk_category as RiskLevel}
                      />
                    )}
                    {run.execution_result?.execution_method && (
                      <span className="text-xs font-medium px-2 py-0.5 rounded bg-purple-500/10 text-purple-400">
                        {run.execution_result.execution_method === "cerebrum"
                          ? "Cerebrum"
                          : run.execution_result.execution_method === "mcp_direct"
                          ? "MCP"
                          : "Mock"}
                      </span>
                    )}
                    <span
                      className={`text-xs font-medium px-2 py-0.5 rounded ${
                        status === "success"
                          ? "bg-green-500/10 text-green-400"
                          : status === "blocked"
                          ? "bg-red-500/10 text-red-400"
                          : "bg-yellow-500/10 text-yellow-400"
                      }`}
                    >
                      {status}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-500" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500" />
                    )}
                  </button>

                  {isExpanded && run.artifact && (
                    <div className="px-5 pb-5 space-y-4 bg-slate-800/30 relative">
                      <div className="absolute top-3 right-3 flex gap-2">
                        {jobIds[realIdx] && (
                          <button
                            onClick={() => setReportJobId(jobIds[realIdx])}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-500/10 hover:bg-green-500/20 border border-green-500/20 text-green-400 text-xs font-medium transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            Report
                          </button>
                        )}
                        <button
                          onClick={() => setInspecting(realIdx)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 text-blue-400 text-xs font-medium transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Inspect
                        </button>
                      </div>

                      <PipelineFlow
                        completedSteps={getCompletedSteps(run)}
                        failedStep={
                          status === "blocked" ? "blocked" : undefined
                        }
                        skippedSteps={getSkippedSteps(run)}
                      />

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <div className="text-xs text-slate-500 mb-1">
                            Artifact ID
                          </div>
                          <CopyHash hash={run.artifact.artifact_id} />
                        </div>
                        <div>
                          <div className="text-xs text-slate-500 mb-1">
                            Attestation Hash
                          </div>
                          {run.attestation_id ? (
                            <CopyHash hash={run.attestation_id} />
                          ) : (
                            <span className="text-sm text-slate-600">—</span>
                          )}
                        </div>
                        <div>
                          <div className="text-xs text-slate-500 mb-1">
                            Confidence
                          </div>
                          <div className="text-sm text-slate-200">
                            {(run.artifact.confidence_score * 100).toFixed(0)}%
                          </div>
                        </div>
                        <div>
                          <div className="text-xs text-slate-500 mb-1">
                            Stake
                          </div>
                          <div className="text-sm text-slate-200">
                            {run.stake_id || "—"}
                          </div>
                        </div>
                      </div>

                   
                      <div>
                        <div className="text-xs text-slate-500 mb-1">Goal</div>
                        <div className="text-sm text-slate-300">
                          {run.artifact.goal}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 mb-2">
                          Reasoning Chain
                        </div>
                        <div className="space-y-1.5">
                          {run.artifact.reasoning_chain.map((step, i) => (
                            <div
                              key={i}
                              className="flex gap-2 text-sm text-slate-400"
                            >
                              <span className="text-slate-600 flex-shrink-0">
                                {i + 1}.
                              </span>
                              {step}
                            </div>
                          ))}
                        </div>
                      </div>

                  
                      <div>
                        <div className="text-xs text-slate-500 mb-2">
                          Predicted Tool Calls
                        </div>
                        {run.artifact.predicted_tool_calls.map((tc, i) => (
                          <div
                            key={i}
                            className="text-sm text-slate-400 font-mono bg-slate-900/50 rounded px-3 py-2 mb-1"
                          >
                            {tc.tool_name}(
                            {JSON.stringify(tc.parameters)})
                          </div>
                        ))}
                      </div>

                    
                      {run.validation_result &&
                        !run.validation_result.passed && (
                          <div>
                            <div className="text-xs text-red-400 mb-1">
                              Validation Issues
                            </div>
                            {run.validation_result.issues.map((issue, i) => (
                              <div
                                key={i}
                                className="text-sm text-red-300"
                              >
                                - {issue}
                              </div>
                            ))}
                          </div>
                        )}

                      {run.execution_result && run.execution_result.status !== "blocked" && (
                        <div>
                          <div className="text-xs text-slate-500 mb-2">
                            Execution Details
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <div className="bg-slate-900/50 rounded px-3 py-2">
                              <div className="text-xs text-slate-500">Method</div>
                              <div className="text-sm text-slate-200 font-mono">
                                {run.execution_result.execution_method === "cerebrum"
                                  ? "Cerebrum Base Agent"
                                  : run.execution_result.execution_method === "mcp_direct"
                                  ? "MCP Direct (poi-executor)"
                                  : "Mock (local)"}
                              </div>
                            </div>
                            <div className="bg-slate-900/50 rounded px-3 py-2">
                              <div className="text-xs text-slate-500">Intelligence</div>
                              <div className="text-sm text-slate-200 font-mono">
                                Ollama / OpenAI (LLM)
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {inspecting !== null && runs[inspecting] && (
        <ArtifactModal run={runs[inspecting]} onClose={() => setInspecting(null)} />
      )}

      {reportJobId && (
        <ComplianceReport jobId={reportJobId} onClose={() => setReportJobId(null)} />
      )}
    </div>
  );
}
