import { useEffect, useState } from "react";
import { ShieldCheck, ExternalLink, RefreshCw } from "lucide-react";
import { StatCard } from "../components/StatCard";
import { CopyHash } from "../components/CopyHash";
import { RiskBadge } from "../components/RiskBadge";
import { getAgentHistory } from "../services/weilchain";
import type { AttestationRecord, RiskLevel } from "../types";

const EXPLORER_URL = "https://marauder.weilliptic.ai";

interface AttestationsProps {
  agentId: string;
  registryContract: string;
}

export function Attestations({ agentId, registryContract }: AttestationsProps) {
  const [records, setRecords] = useState<AttestationRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetch_ = async () => {
    if (!registryContract) {
      setError("Registry contract not configured");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await getAgentHistory(registryContract, agentId);
      setRecords(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to fetch");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (registryContract && agentId) fetch_();
  }, [registryContract, agentId]);

  const verified = records.filter((r) => r.execution_status === "Success").length;

  return (
    <div className="space-y-6">
      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          icon={<ShieldCheck className="w-5 h-5" />}
          label="Total Attestations"
          value={records.length}
          sub="On WeilChain"
        />
        <StatCard
          icon={<ShieldCheck className="w-5 h-5" />}
          label="Verified (Success)"
          value={verified}
          sub={`${records.length > 0 ? ((verified / records.length) * 100).toFixed(0) : 0}% success rate`}
        />
        <StatCard
          icon={<ShieldCheck className="w-5 h-5" />}
          label="Agent"
          value={`${agentId.slice(0, 8)}...${agentId.slice(-4)}`}
          sub="Wallet address"
        />
      </div>

      {/* Table */}
      <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl">
        <div className="px-5 py-4 border-b border-slate-700/50 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-200">
            On-Chain Attestation Records
          </h2>
          <button
            onClick={fetch_}
            disabled={loading}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-blue-400 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {error && (
          <div className="px-5 py-3 text-sm text-red-400 bg-red-500/5">
            {error}
          </div>
        )}

        {records.length === 0 && !error ? (
          <div className="px-5 py-12 text-center text-sm text-slate-500">
            {loading
              ? "Loading attestations from WeilChain..."
              : "No attestation records found."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-700/30">
                  <th className="px-5 py-3 font-medium">Artifact Hash</th>
                  <th className="px-5 py-3 font-medium">Risk</th>
                  <th className="px-5 py-3 font-medium">Validated</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Explorer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/30">
                {[...records].reverse().map((record, i) => (
                  <tr
                    key={i}
                    className="hover:bg-slate-700/20 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <CopyHash hash={record.artifact_hash} chars={12} />
                    </td>
                    <td className="px-5 py-3">
                      <RiskBadge
                        level={record.risk_category as RiskLevel}
                      />
                    </td>
                    <td className="px-5 py-3">
                      {record.validation_passed ? (
                        <span className="text-green-400 text-xs">Passed</span>
                      ) : (
                        <span className="text-red-400 text-xs">Failed</span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`text-xs font-medium px-2 py-0.5 rounded ${
                          record.execution_status === "Success"
                            ? "bg-green-500/10 text-green-400"
                            : record.execution_status === "Failed"
                            ? "bg-red-500/10 text-red-400"
                            : "bg-yellow-500/10 text-yellow-400"
                        }`}
                      >
                        {record.execution_status}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <a
                        href={EXPLORER_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-400 hover:text-blue-300 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
