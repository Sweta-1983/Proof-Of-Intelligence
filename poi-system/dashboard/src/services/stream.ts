/** SSE client for real-time pipeline step streaming. */

export interface StepEvent {
  type: "step" | "done";
  step?: string;
  status?: string;
  detail?: string;
  timestamp?: string;
  error?: string;
}

export function subscribePipeline(
  jobId: string,
  onEvent: (event: StepEvent) => void,
  onError?: (err: Event) => void
): () => void {
  const source = new EventSource(`/api/pipeline/stream/${jobId}`);

  source.onmessage = (e) => {
    try {
      const data: StepEvent = JSON.parse(e.data);
      onEvent(data);
      if (data.type === "done") {
        source.close();
      }
    } catch {
      // ignore parse errors
    }
  };

  source.onerror = (e) => {
    onError?.(e);
    source.close();
  };

  return () => source.close();
}
