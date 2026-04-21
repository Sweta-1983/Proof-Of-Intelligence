import { useState, useMemo } from "react";
import {
  Search,
  Filter,
  ChevronDown,
  ChevronUp,
  Clock,
  CheckCircle,
  XCircle,
  AlertTriangle,
  FileText,
} from "lucide-react";
import { CopyHash } from "../components/CopyHash";
import { RiskBadge } from "../components/RiskBadge";
import type { AuditEntry, RiskLevel } from "../types";

interface AuditExplorerProps {
  audit: AuditEntry[];
}

const STEP_ICONS: Record<string, typeof Clock> = {
  reason: FileText,
  validate: CheckCircle,
  governance_hitl: AlertTriangle,
  stake: Clock,
  attest: CheckCircle,
  execute: CheckCircle,
  blocked: XCircle,
};

const STEP_COLORS: Record<string, string> = {
  reason: "text-blue-400 bg-blue-500/10",
  validate: "text-emerald-400 bg-emerald-500/10",
  governance_hitl: "text-purple-400 bg-purple-500/10",
  stake: "text-yellow-400 bg-yellow-500/10",
  attest: "text-cyan-400 bg-cyan-500/10",
  execute: "text-green-400 bg-green-500/10",
  blocked: "text-red-400 bg-red-500/10",
};

export function AuditExplorer({ audit }: AuditExplorerProps) {
  const [search, setSearch] = useState("");
  const [filterStep, setFilterStep] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [expanded, setExpanded] = useState<string | null>(null);

  const steps = useMemo(() => {
    const s = new Set(audit.map((a) => a.step));
    return Array.from(s).sort();
  }, [audit]);

  const statuses = useMemo(() => {
    const s = new Set(audit.map((a) => a.status));
    return Array.from(s).sort();
  }, [audit]);

  const filtered = useMemo(() => {
    return [...audit].reverse().filter((entry) => {
      if (filterStep !== "all" && entry.step !== filterStep) return false;
      if (filterStatus !== "all" && entry.status !== filterStatus) return false;
      if (search) {
        const q = search.toLowerCase();
        return (
          entry.step.toLowerCase().includes(q) ||
          entry.status.toLowerCase().includes(q) ||
          entry.entry_id.toLowerCase().includes(q) ||
          (entry.artifact_hash || "").toLowerCase().includes(q) ||
          JSON.stringify(entry.output).toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [audit, search, filterStep, filterStatus]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { ok: 0, failed: 0, blocked: 0, other: 0 };
    audit.forEach((a) => {
      if (a.status === "ok" || a.status === "approved" || a.status === "success") counts.ok++;
      else if (a.status === "failed" || a.status === "blocked" || a.status === "rejected") counts.failed++;
      else counts.other++;
    });
    return counts;
  }, [audit]);

  return (
    <div className="space-y-6">

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="card-bg rounded-xl p-4 text-center">
          <div className="text-2xl font-bold text-slate-100">{audit.length}</div>
          <div className="text-xs text-muted mt-1">Total Entries</div>
        </div>
        <div className="card-bg rounded-xl p-4 text-center">
          <div className="text-2xl font-bold text-green-400">{statusCounts.ok}</div>
          <div className="text-xs text-muted mt-1">Successful</div>
        </div>
        <div className="card-bg rounded-xl p-4 text-center">
          <div className="text-2xl font-bold text-red-400">{statusCounts.failed}</div>
          <div className="text-xs text-muted mt-1">Failed / Blocked</div>
        </div>
        <div className="card-bg rounded-xl p-4 text-center">
          <div className="text-2xl font-bold text-slate-400">{steps.length}</div>
          <div className="text-xs text-muted mt-1">Unique Steps</div>
        </div>
      </div>

      <div className="card-bg rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search entries..."
              className="w-full input-bg border border-slate-700 rounded-lg pl-9 pr-4 py-2 text-sm text-primary placeholder:text-slate-600 focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-slate-500" />
            <select
              value={filterStep}
              onChange={(e) => setFilterStep(e.target.value)}
              className="input-bg border border-slate-700 rounded-lg px-3 py-2 text-sm text-primary focus:outline-none focus:border-blue-500"
            >
              <option value="all">All Steps</option>
              {steps.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="input-bg border border-slate-700 rounded-lg px-3 py-2 text-sm text-primary focus:outline-none focus:border-blue-500"
            >
              <option value="all">All Status</option>
              {statuses.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>
      </div>


      <div className="card-bg rounded-xl">
        <div className="px-5 py-4 border-b border-divider flex items-center justify-between">
          <h2 className="text-sm font-semibold text-primary">
            Audit Timeline ({filtered.length} entries)
          </h2>
        </div>

        {filtered.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-muted">
            No matching audit entries found.
          </div>
        ) : (
          <div className="relative">
            <div className="absolute left-8 top-0 bottom-0 w-px bg-slate-700/50" />

            <div className="divide-y divide-divider">
              {filtered.map((entry) => {
                const isOpen = expanded === entry.entry_id;
                const Icon = STEP_ICONS[entry.step] || Clock;
                const colorClass = STEP_COLORS[entry.step] || "text-slate-400 bg-slate-500/10";
                const isSuccess = entry.status === "ok" || entry.status === "approved" || entry.status === "success";
                const isFailed = entry.status === "failed" || entry.status === "blocked" || entry.status === "rejected";
                const riskCategory = (entry.output as any)?.risk_category;

                return (
                  <div key={entry.entry_id} className="relative">
                    <button
                      onClick={() => setExpanded(isOpen ? null : entry.entry_id)}
                      className="w-full px-5 py-3.5 flex items-center gap-4 hover:bg-slate-700/10 transition-colors text-left"
                    >
                      
                      <div className={`relative z-10 p-1.5 rounded-lg ${colorClass}`}>
                        <Icon className="w-3.5 h-3.5" />
                      </div>

                   
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-primary">{entry.step}</span>
                          {riskCategory && <RiskBadge level={riskCategory as RiskLevel} />}
                        </div>
                        <div className="text-xs text-muted mt-0.5">
                          {entry.artifact_hash ? (
                            <span className="font-mono">{entry.artifact_hash.slice(0, 16)}...</span>
                          ) : (
                            <span>No artifact hash</span>
                          )}
                        </div>
                      </div>

                      <span className={`text-xs font-medium px-2 py-0.5 rounded ${
                        isSuccess
                          ? "bg-green-500/10 text-green-400"
                          : isFailed
                          ? "bg-red-500/10 text-red-400"
                          : "bg-yellow-500/10 text-yellow-400"
                      }`}>
                        {entry.status}
                      </span>

                      <span className="text-xs text-muted font-mono w-20 text-right flex-shrink-0">
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </span>

                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-500 flex-shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-500 flex-shrink-0" />
                      )}
                    </button>

               
                    {isOpen && (
                      <div className="px-5 pb-4 ml-14 space-y-3 animate-fade-in">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="input-bg rounded-lg p-3">
                            <div className="text-[10px] text-muted mb-1">Entry ID</div>
                            <CopyHash hash={entry.entry_id} chars={16} />
                          </div>
                          <div className="input-bg rounded-lg p-3">
                            <div className="text-[10px] text-muted mb-1">Agent ID</div>
                            <CopyHash hash={entry.agent_id} chars={12} />
                          </div>
                        </div>
                        {entry.artifact_hash && (
                          <div className="input-bg rounded-lg p-3">
                            <div className="text-[10px] text-muted mb-1">Artifact Hash</div>
                            <CopyHash hash={entry.artifact_hash} chars={32} />
                          </div>
                        )}

                        {Object.keys(entry.input).length > 0 && (
                          <div>
                            <div className="text-xs text-muted mb-1">Input</div>
                            <pre className="input-bg rounded-lg p-3 text-xs text-secondary overflow-x-auto font-mono max-h-40 overflow-y-auto">
                              {JSON.stringify(entry.input, null, 2)}
                            </pre>
                          </div>
                        )}

                       
                        {Object.keys(entry.output).length > 0 && (
                          <div>
                            <div className="text-xs text-muted mb-1">Output</div>
                            <pre className="input-bg rounded-lg p-3 text-xs text-secondary overflow-x-auto font-mono max-h-40 overflow-y-auto">
                              {JSON.stringify(entry.output, null, 2)}
                            </pre>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
