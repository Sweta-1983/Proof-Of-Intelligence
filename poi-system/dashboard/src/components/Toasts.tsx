import { useEffect } from "react";
import { CheckCircle, XCircle, Shield, Coins, FileCheck, Cpu, Brain, AlertTriangle } from "lucide-react";

export interface Toast {
  id: string;
  step: string;
  detail: string;
  status: string;
  timestamp: number;
}

const STEP_ICONS: Record<string, React.ReactNode> = {
  reason: <Brain className="w-4 h-4" />,
  validate: <FileCheck className="w-4 h-4" />,
  governance_hitl: <Shield className="w-4 h-4" />,
  stake: <Coins className="w-4 h-4" />,
  attest: <FileCheck className="w-4 h-4" />,
  execute: <Cpu className="w-4 h-4" />,
  blocked: <AlertTriangle className="w-4 h-4" />,
};

const STEP_COLORS: Record<string, { bg: string; border: string; text: string; icon: string }> = {
  reason: { bg: "bg-blue-500/10", border: "border-blue-500/30", text: "text-blue-300", icon: "text-blue-400" },
  validate: { bg: "bg-emerald-500/10", border: "border-emerald-500/30", text: "text-emerald-300", icon: "text-emerald-400" },
  governance_hitl: { bg: "bg-purple-500/10", border: "border-purple-500/30", text: "text-purple-300", icon: "text-purple-400" },
  stake: { bg: "bg-yellow-500/10", border: "border-yellow-500/30", text: "text-yellow-300", icon: "text-yellow-400" },
  attest: { bg: "bg-cyan-500/10", border: "border-cyan-500/30", text: "text-cyan-300", icon: "text-cyan-400" },
  execute: { bg: "bg-green-500/10", border: "border-green-500/30", text: "text-green-300", icon: "text-green-400" },
  blocked: { bg: "bg-red-500/10", border: "border-red-500/30", text: "text-red-300", icon: "text-red-400" },
};

const STEP_TITLES: Record<string, string> = {
  reason: "Artifact Generated",
  validate: "Validation Complete",
  governance_hitl: "Governance Review",
  stake: "WUSD Staked",
  attest: "Attestation Submitted",
  execute: "Execution Complete",
  blocked: "Pipeline Blocked",
};

interface ToastsProps {
  toasts: Toast[];
  onDismiss: (id: string) => void;
}

export function Toasts({ toasts, onDismiss }: ToastsProps) {
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), 4000);
    return () => clearTimeout(timer);
  }, [toast.id, onDismiss]);

  const colors = STEP_COLORS[toast.step] || STEP_COLORS.reason;
  const icon = STEP_ICONS[toast.step] || <CheckCircle className="w-4 h-4" />;
  const title = STEP_TITLES[toast.step] || toast.step;
  const isError = toast.status === "failed" || toast.status === "blocked" || toast.status === "rejected";

  return (
    <div
      className={`animate-toast-in ${colors.bg} border ${colors.border} rounded-lg px-4 py-3 shadow-lg backdrop-blur-sm cursor-pointer`}
      onClick={() => onDismiss(toast.id)}
    >
      <div className="flex items-center gap-2.5">
        <span className={colors.icon}>{icon}</span>
        <div className="flex-1 min-w-0">
          <div className={`text-xs font-semibold ${colors.text}`}>
            {isError ? <XCircle className="w-3 h-3 inline mr-1" /> : <CheckCircle className="w-3 h-3 inline mr-1" />}
            {title}
          </div>
          {toast.detail && (
            <div className="text-[10px] text-slate-400 truncate mt-0.5">{toast.detail}</div>
          )}
        </div>
      </div>
    </div>
  );
}
