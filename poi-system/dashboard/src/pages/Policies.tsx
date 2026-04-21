import { useState } from "react";
import { addPolicy, queryPolicies, reloadPolicies } from "../services/api";
import type { PolicyMatch } from "../types";

const CATEGORIES = ["financial", "security", "compliance", "custom"];

export function Policies() {
  const [newPolicyText, setNewPolicyText] = useState("");
  const [newPolicyCategory, setNewPolicyCategory] = useState("custom");
  const [addStatus, setAddStatus] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PolicyMatch[]>([]);
  const [searching, setSearching] = useState(false);

  const [reloadStatus, setReloadStatus] = useState<string | null>(null);

  const handleAddPolicy = async () => {
    if (!newPolicyText.trim()) return;
    try {
      setAddStatus(null);
      const result = await addPolicy(newPolicyText.trim(), newPolicyCategory);
      setAddStatus(`Policy added: ${result.id}`);
      setNewPolicyText("");
    } catch (e) {
      setAddStatus("Failed to add policy");
    }
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const { policies } = await queryPolicies(searchQuery.trim());
      setSearchResults(policies);
    } catch {
      setSearchResults([]);
    }
    setSearching(false);
  };

  const handleReload = async () => {
    setReloadStatus(null);
    try {
      await reloadPolicies();
      setReloadStatus("Policies reloaded from disk");
    } catch {
      setReloadStatus("Reload failed");
    }
  };

  const categoryColor = (cat: string) => {
    switch (cat) {
      case "financial": return "text-yellow-400 bg-yellow-500/10 border-yellow-500/20";
      case "security": return "text-red-400 bg-red-500/10 border-red-500/20";
      case "compliance": return "text-blue-400 bg-blue-500/10 border-blue-500/20";
      default: return "text-purple-400 bg-purple-500/10 border-purple-500/20";
    }
  };

  return (
    <div className="space-y-6">
      {/* Add Policy */}
      <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-6">
        <h2 className="text-lg font-semibold text-slate-100 mb-1">Add Policy</h2>
        <p className="text-sm text-slate-400 mb-4">
          Type a new policy in plain English. It will be instantly embedded and active in RAG validation.
        </p>
        <div className="flex gap-3 mb-3">
          <select
            value={newPolicyCategory}
            onChange={(e) => setNewPolicyCategory(e.target.value)}
            className="bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</option>
            ))}
          </select>
          <input
            type="text"
            value={newPolicyText}
            onChange={(e) => setNewPolicyText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAddPolicy()}
            placeholder="e.g. No transfers allowed on weekends without VP approval"
            className="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-4 py-2 text-sm text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
          <button
            onClick={handleAddPolicy}
            disabled={!newPolicyText.trim()}
            className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-500 text-white text-sm font-medium rounded-lg transition-colors"
          >
            Add Policy
          </button>
        </div>
        {addStatus && (
          <p className={`text-sm ${addStatus.includes("Failed") ? "text-red-400" : "text-green-400"}`}>
            {addStatus}
          </p>
        )}
      </div>

      {/* Search Policies */}
      <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-6">
        <h2 className="text-lg font-semibold text-slate-100 mb-1">Search Policies (RAG)</h2>
        <p className="text-sm text-slate-400 mb-4">
          Test which policies match a given request. Shows similarity scores.
        </p>
        <div className="flex gap-3 mb-4">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSearch()}
            placeholder="e.g. Transfer 500 tokens to external wallet"
            className="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-4 py-2 text-sm text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
          <button
            onClick={handleSearch}
            disabled={!searchQuery.trim() || searching}
            className="px-5 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-700 disabled:text-slate-500 text-white text-sm font-medium rounded-lg transition-colors"
          >
            {searching ? "Searching..." : "Search"}
          </button>
        </div>

        {searchResults.length > 0 && (
          <div className="space-y-2">
            {searchResults.map((p, i) => (
              <div key={i} className="flex items-center gap-3 bg-slate-900/50 border border-slate-700 rounded-lg px-4 py-3">
                <span className={`text-xs font-medium px-2 py-0.5 rounded border ${categoryColor(p.category)}`}>
                  {p.category.toUpperCase()}
                </span>
                <span className="flex-1 text-sm text-slate-300">{p.text}</span>
                <span className={`text-xs font-mono ${p.similarity > 0.75 ? "text-green-400" : p.similarity > 0.5 ? "text-yellow-400" : "text-slate-500"}`}>
                  {(p.similarity * 100).toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Reload */}
      <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">Reload Policies</h2>
            <p className="text-sm text-slate-400">Reload all policy documents from disk into ChromaDB.</p>
          </div>
          <button
            onClick={handleReload}
            className="px-5 py-2 bg-slate-700 hover:bg-slate-600 text-white text-sm font-medium rounded-lg transition-colors"
          >
            Reload
          </button>
        </div>
        {reloadStatus && (
          <p className="text-sm text-green-400 mt-2">{reloadStatus}</p>
        )}
      </div>
    </div>
  );
}
