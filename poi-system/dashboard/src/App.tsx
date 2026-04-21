import { useState, useEffect, useCallback, useRef } from "react";
import { Sidebar } from "./components/Sidebar";
import { Header } from "./components/Header";
import { Overview } from "./pages/Overview";
import { Pipeline } from "./pages/Pipeline";
import { Staking } from "./pages/Staking";
import { Attestations } from "./pages/Attestations";
import { Governance } from "./pages/Governance";
import { AuditExplorer } from "./pages/AuditExplorer";
import { Agents } from "./pages/Agents";
import { Policies } from "./pages/Policies";
import { Toasts } from "./components/Toasts";
import type { Toast } from "./components/Toasts";
import { useWallet } from "./hooks/useWallet";
import { useTheme } from "./hooks/useTheme";
import { getConfig, getAuditTrail, getGovernancePending, getPipelineStatus, startPipeline, getModelConfig, switchModel } from "./services/api";
import { subscribePipeline } from "./services/stream";
import { getStakeBalance } from "./services/weilchain";
import type { Page, PipelineResult, AuditEntry } from "./types";

const PAGE_TITLES: Record<Page, string> = {
  overview: "Overview",
  pipeline: "Pipeline",
  staking: "Staking",
  attestations: "Attestations",
  governance: "Governance",
  policies: "Policies (RAG)",
  audit: "Audit Explorer",
  agents: "Agents",
};

const STEP_LABELS: Record<string, string> = {
  reason: "LLM generating Intelligence Artifact...",
  validate: "Validating artifact (rules + LLM meta-agent)...",
  governance_hitl: "Awaiting human approval (HITL)...",
  stake: "Staking WUSD on-chain...",
  attest: "Submitting attestation to WeilChain...",
  execute: "Executing tool calls...",
  blocked: "Pipeline blocked by validation",
};

export interface LiveProgress {
  currentStep: string;
  stepDetail: string;
  completedSteps: string[];
}

export interface StepLogEntry {
  step: string;
  detail: string;
  time: string;
}

export default function App() {
  const [page, setPage] = useState<Page>("overview");
  const wallet = useWallet();
  const { theme, toggle: toggleTheme } = useTheme();

  const [config, setConfig] = useState({
    agent_id: "",
    staking_contract: "",
    registry_contract: "",
    governance_contract: "",
    weilchain_live: false,
  });
  const [runs, setRuns] = useState<PipelineResult[]>([]);
  const [jobIds, setJobIds] = useState<string[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [stakeBalance, setStakeBalance] = useState(0);
  const [pendingReviews, setPendingReviews] = useState<
    { namespace: string; flowId: string; request: string; riskCategory: string; artifactId: string; confidence: number }[]
  >([]);

  const [currentModel, setCurrentModel] = useState(() => localStorage.getItem("poi_model") || "llama3.1:8b");

  const [pipelineLoading, setPipelineLoading] = useState(false);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [liveProgress, setLiveProgress] = useState<LiveProgress | null>(null);
  const [streamMode, setStreamMode] = useState<"sse" | "poll" | null>(null);
  const [stepLog, setStepLog] = useState<StepLogEntry[]>([]);

  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastIdRef = useRef(0);

  const addToast = useCallback((step: string, detail: string, status: string) => {
    const id = String(++toastIdRef.current);
    setToasts((prev) => [...prev.slice(-4), { id, step, detail, status, timestamp: Date.now() }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    getConfig()
      .then(setConfig)
      .catch(() => {});
    const savedModel = localStorage.getItem("poi_model");
    if (savedModel) {
      switchModel("ollama", savedModel).catch(() => {});
    } else {
      getModelConfig()
        .then(({ model }) => setCurrentModel(model))
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    getAuditTrail()
      .then(setAudit)
      .catch(() => {});
  }, []);

  useEffect(() => {
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const mapPending = (pending: any[]) =>
      pending.map((p: any) => ({
        namespace: p.namespace,
        flowId: p.flow_id,
        request: p.request,
        riskCategory: p.risk_category,
        artifactId: p.artifact_id,
        confidence: p.confidence,
      }));

    const source = new EventSource("/api/governance/stream");
    let sseWorking = false;

    source.onmessage = (e) => {
      sseWorking = true;
      try {
        const data = JSON.parse(e.data);
        setPendingReviews(mapPending(data.pending || []));
      } catch {  }
    };

    source.onerror = () => {
      source.close();
      if (!sseWorking) startPoll();
    };

    const fallbackTimer = setTimeout(() => {
      if (!sseWorking) {
        source.close();
        startPoll();
      }
    }, 3000);

    function startPoll() {
      if (pollTimer) return;
      pollTimer = setInterval(() => {
        getGovernancePending()
          .then(({ pending }) => setPendingReviews(mapPending(pending)))
          .catch(() => {});
      }, 3000);
    }

    return () => {
      source.close();
      clearTimeout(fallbackTimer);
      if (pollTimer) clearInterval(pollTimer);
    };
  }, []);

  const handleModelSwitch = useCallback(async (model: string) => {
    setCurrentModel(model);
    localStorage.setItem("poi_model", model);
    try {
      await switchModel("ollama", model);
    } catch { }
  }, []);


  useEffect(() => {
    if (config.staking_contract && config.agent_id) {
      getStakeBalance(config.staking_contract, config.agent_id).then(
        setStakeBalance
      );
    }
  }, [config.staking_contract, config.agent_id]);

  const handleNewRun = useCallback((result: PipelineResult, newAudit: AuditEntry[], jobId?: string) => {
    setRuns((prev) => {
      const artifactId = result.artifact?.artifact_id;
      if (artifactId && prev.some((r) => r.artifact?.artifact_id === artifactId)) {
        return prev;
      }
      return [...prev, result];
    });
    if (jobId) {
      setJobIds((prev) => [...prev, jobId]);
    }
    setAudit((prev) => {
      const existingIds = new Set(prev.map((a) => a.entry_id));
      const fresh = newAudit.filter((a) => !existingIds.has(a.entry_id));
      return [...prev, ...fresh];
    });
  }, []);

  
  const finishRun = useCallback(async (jobId: string) => {
    try {
      const status = await getPipelineStatus(jobId);
      if (status.status === "completed" && status.result && status.audit) {
        handleNewRun(status.result, status.audit, jobId);
        addToast("execute", "Pipeline completed successfully", "ok");
      } else if (status.status === "failed") {
        setPipelineError(status.error || "Pipeline failed");
      }
    } catch {
      setPipelineError("Failed to fetch final result");
    }
    setPipelineLoading(false);
    setLiveProgress(null);
    setStreamMode(null);
    setStepLog([]);
  }, [handleNewRun, addToast]);

  const submitPipeline = useCallback(async (request: string) => {
    if (!request.trim() || pipelineLoading) return;
    setPipelineLoading(true);
    setPipelineError(null);
    setStepLog([]);
    setLiveProgress({ currentStep: "reasoning", stepDetail: "LLM generating Intelligence Artifact...", completedSteps: [] });
    try {
      const { job_id } = await startPipeline(request.trim());

      const completedSteps: string[] = [];
      let sseWorking = false;

      const unsub = subscribePipeline(
        job_id,
        (event) => {
          sseWorking = true;
          setStreamMode("sse");

          if (event.type === "step" && event.step) {
            completedSteps.push(event.step);
            const detail = event.detail || STEP_LABELS[event.step] || "Processing...";
            setStepLog((prev) => [...prev, {
              step: event.step!,
              detail,
              time: new Date().toLocaleTimeString(),
            }]);
            setLiveProgress({
              currentStep: event.step,
              stepDetail: detail,
              completedSteps: [...completedSteps],
            });
            addToast(event.step, detail, event.status || "ok");
          } else if (event.type === "done") {
            finishRun(job_id);
          }
        },
        () => {
          if (!sseWorking) {
            setStreamMode("poll");
            doPolling(job_id, completedSteps);
          }
        }
      );

      setTimeout(() => {
        if (!sseWorking) {
          setStreamMode("poll");
          doPolling(job_id, completedSteps);
          unsub();
        }
      }, 3000);
    } catch (e) {
      setPipelineError(e instanceof Error ? e.message : "Pipeline failed");
      setPipelineLoading(false);
      setLiveProgress(null);
    }
  }, [pipelineLoading, finishRun, addToast]);

  const doPolling = useCallback((jobId: string, completedSteps: string[]) => {
    let resolved = false;
    const poll = setInterval(async () => {
      if (resolved) return;
      try {
        const status = await getPipelineStatus(jobId);
        if (status.current_step) {
          const newSteps = (status.completed_steps || []).filter(
            (s: string) => !completedSteps.includes(s)
          );
          for (const s of newSteps) {
            completedSteps.push(s);
            const detail = STEP_LABELS[s] || "Processing...";
            setStepLog((prev) => [...prev, { step: s, detail, time: new Date().toLocaleTimeString() }]);
            addToast(s, detail, "ok");
          }
          setLiveProgress({
            currentStep: status.current_step,
            stepDetail: status.step_detail || "Processing...",
            completedSteps: status.completed_steps || [],
          });
        }
        if (status.status === "completed" || status.status === "failed") {
          resolved = true;
          clearInterval(poll);
          finishRun(jobId);
        }
      } catch { }
    }, 2000);
  }, [finishRun, addToast]);

  return (
    <div className="flex min-h-screen bg-(--bg-main) transition-colors duration-300">
      <Sidebar activePage={page} onNavigate={setPage} />
      <div className="flex-1 flex flex-col">
        <Header
          title={PAGE_TITLES[page]}
          walletAddress={wallet.address}
          isConnected={wallet.isConnected}
          isExtensionInstalled={wallet.isExtensionInstalled}
          connecting={wallet.connecting}
          onConnect={wallet.connect}
          onDisconnect={wallet.disconnect}
          networkLive={config.weilchain_live}
          theme={theme}
          onToggleTheme={toggleTheme}
          currentModel={currentModel}
          onModelSwitch={handleModelSwitch}
        />
        <main className="flex-1 p-6 overflow-y-auto">
          {page === "overview" && <Overview runs={runs} audit={audit} networkLive={config.weilchain_live} />}
          {page === "pipeline" && (
            <Pipeline
              runs={runs}
              onSubmit={submitPipeline}
              loading={pipelineLoading}
              error={pipelineError}
              liveProgress={liveProgress}
              streamMode={streamMode}
              stepLog={stepLog}
              jobIds={jobIds}
            />
          )}
          {page === "staking" && (
            <Staking runs={runs} onChainBalance={stakeBalance} />
          )}
          {page === "attestations" && (
            <Attestations
              agentId={config.agent_id}
              registryContract={config.registry_contract}
            />
          )}
          {page === "governance" && (
            <Governance
              runs={runs}
              pendingReviews={pendingReviews}
              onDecision={(flowId) =>
                setPendingReviews((prev) =>
                  prev.filter((r) => r.flowId !== flowId)
                )
              }
            />
          )}
          {page === "policies" && <Policies />}
          {page === "audit" && <AuditExplorer audit={audit} />}
          {page === "agents" && <Agents />}
        </main>
      </div>
      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
