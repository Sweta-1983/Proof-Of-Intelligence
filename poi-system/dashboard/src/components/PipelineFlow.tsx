const STEPS = [
  { key: "reason", label: "Reason", layer: 1 },
  { key: "validate", label: "Validate", layer: 2 },
  { key: "governance_hitl", label: "Governance", layer: 4 },
  { key: "stake", label: "Stake", layer: 3 },
  { key: "attest", label: "Attest", layer: 5 },
  { key: "execute", label: "Execute", layer: 6 },
];

type StepStatus = "completed" | "active" | "pending" | "failed" | "skipped";

interface PipelineFlowProps {
  completedSteps: string[];
  activeStep?: string;
  failedStep?: string;
  skippedSteps?: string[];
}

function getStepStatus(
  step: string,
  completed: string[],
  active?: string,
  failed?: string,
  skipped?: string[]
): StepStatus {
  if (failed === step) return "failed";
  if (skipped?.includes(step)) return "skipped";
  if (active === step) return "active";
  if (completed.includes(step)) return "completed";
  return "pending";
}

const statusStyles: Record<StepStatus, string> = {
  completed: "bg-green-500/20 border-green-500 text-green-400",
  active: "bg-blue-500/20 border-blue-500 text-blue-400 animate-pulse-dot",
  pending: "bg-slate-700/50 border-slate-600 text-slate-500",
  failed: "bg-red-500/20 border-red-500 text-red-400",
  skipped: "bg-slate-800/50 border-slate-700 text-slate-600",
};

const connectorStyles: Record<StepStatus, string> = {
  completed: "bg-green-500",
  active: "bg-blue-500",
  pending: "bg-slate-700",
  failed: "bg-red-500",
  skipped: "bg-slate-700",
};

export function PipelineFlow({
  completedSteps,
  activeStep,
  failedStep,
  skippedSteps,
}: PipelineFlowProps) {
  return (
    <div className="flex items-center gap-1 overflow-x-auto py-2">
      {STEPS.map((step, i) => {
        const status = getStepStatus(
          step.key,
          completedSteps,
          activeStep,
          failedStep,
          skippedSteps
        );
        return (
          <div key={step.key} className="flex items-center">
            <div
              className={`flex flex-col items-center gap-1 px-3 py-2 rounded-lg border transition-all duration-300 ${statusStyles[status]} ${status === "completed" ? "animate-step-complete" : ""}`}
            >
              <span className="text-[10px] font-medium uppercase tracking-wider opacity-60">
                L{step.layer}
              </span>
              <span className="text-xs font-medium whitespace-nowrap">{step.label}</span>
            </div>
            {i < STEPS.length - 1 && (
              <div className={`w-6 h-0.5 ${connectorStyles[status]}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}
