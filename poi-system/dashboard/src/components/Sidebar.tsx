import {
  LayoutDashboard,
  Workflow,
  Coins,
  ShieldCheck,
  Scale,
  ScrollText,
  Users,
  BookOpen,
} from "lucide-react";
import type { Page } from "../types";

const NAV_ITEMS: { key: Page; label: string; icon: typeof LayoutDashboard }[] = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "pipeline", label: "Pipeline", icon: Workflow },
  { key: "staking", label: "Staking", icon: Coins },
  { key: "attestations", label: "Attestations", icon: ShieldCheck },
  { key: "governance", label: "Governance", icon: Scale },
  { key: "policies", label: "Policies (RAG)", icon: BookOpen },
  { key: "audit", label: "Audit Explorer", icon: ScrollText },
  { key: "agents", label: "Agents", icon: Users },
];

interface SidebarProps {
  activePage: Page;
  onNavigate: (page: Page) => void;
}

export function Sidebar({ activePage, onNavigate }: SidebarProps) {
  return (
    <aside className="w-56 bg-slate-900/50 border-r border-slate-800 flex flex-col h-screen sticky top-0">
      {/* Logo */}
      <div className="p-5 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-sm font-bold">
            PoI
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-100">
              Proof of Intelligence
            </div>
            <div className="text-[10px] text-slate-500 uppercase tracking-wider">
              Dashboard
            </div>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.key;
          return (
            <button
              key={item.key}
              onClick={() => onNavigate(item.key)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                active
                  ? "bg-blue-500/10 text-blue-400 border border-blue-500/20"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="p-4 border-t border-slate-800">
        <div className="text-[10px] text-slate-600 uppercase tracking-wider">
          Graphethon 2026
        </div>
      </div>
    </aside>
  );
}
