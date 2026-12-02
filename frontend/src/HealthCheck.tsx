import { useCallback, useEffect, useRef, useState } from "react";
import { fetchHealth, HealthCheckError } from "./api/health";

type HealthState =
  | { kind: "loading" }
  | { kind: "connected"; checkedAt: string }
  | { kind: "error"; error: HealthCheckError; checkedAt: string };

const API_STATUS = {
  checking: {
    label: "Checking...",
    dot: "bg-amber-500 motion-safe:animate-pulse",
    text: "text-amber-800",
  },
  online: { label: "Online", dot: "bg-emerald-600", text: "text-emerald-800" },
  reachable: { label: "Reachable", dot: "bg-emerald-600", text: "text-emerald-800" },
  noResponse: { label: "No response", dot: "bg-rose-600", text: "text-rose-800" },
} as const;

export default function HealthCheck() {
  const [health, setHealth] = useState<HealthState>({ kind: "loading" });
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const activeCheck = useRef<AbortController | null>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);

  const runHealthCheck = useCallback(async () => {
    activeCheck.current?.abort();
    const controller = new AbortController();
    activeCheck.current = controller;
    const { signal } = controller;
    setHealth({ kind: "loading" });
    setBannerDismissed(false);

    try {
      await fetchHealth(signal);
      if (signal.aborted) return;
      setHealth({
        kind: "connected",
        checkedAt: new Date().toLocaleTimeString(),
      });
    } catch (err) {
      if (signal.aborted) return;
      setHealth({
        kind: "error",
        error: err instanceof HealthCheckError
          ? err
          : new HealthCheckError("Could not complete the health check."),
        checkedAt: new Date().toLocaleTimeString(),
      });
    } finally {
      if (activeCheck.current === controller) activeCheck.current = null;
    }
  }, []);

  useEffect(() => {
    void runHealthCheck();
    return () => activeCheck.current?.abort();
  }, [runHealthCheck]);

  const isLoading = health.kind === "loading";
  const apiStatus = isLoading
    ? API_STATUS.checking
    : health.kind === "connected"
      ? API_STATUS.online
      : health.error.statusCode === undefined
        ? API_STATUS.noResponse
        : API_STATUS.reachable;

  const databaseStatus = isLoading
    ? "Checking..."
    : health.kind === "connected"
      ? "Connected"
      : health.error.databaseUnavailable
        ? "Disconnected"
        : "Unknown";

  return (
    <div className="[overflow-wrap:anywhere]">
      {health.kind === "error" && !bannerDismissed && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
        >
          <div className="min-w-0 flex-1 basis-full sm:basis-0">
            <p className="font-semibold">
              {health.error.databaseUnavailable ? "Database check failed" : "Health check failed"}
              {health.error.statusCode === undefined ? "" : ` (HTTP ${health.error.statusCode})`}
            </p>
            <p className="mt-1 text-rose-800">{health.error.message}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setBannerDismissed(true);
              refreshButton.current?.focus();
            }}
            aria-label="Dismiss connectivity error"
            className="min-h-11 min-w-11 rounded px-2 py-1 text-sm font-medium text-rose-800 hover:bg-rose-100 focus-visible:outline"
          >
            Dismiss
          </button>
        </div>
      )}

      <section
        aria-labelledby="health-heading"
        className="rounded-xl border border-slate-200 bg-white px-[16px] py-4 shadow-sm sm:p-6"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2
              id="health-heading"
              className="text-base font-semibold text-slate-900"
            >
              Platform &amp; Database Connectivity
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Live health status from <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">GET /api/health</code> verifying FastAPI and Microsoft SQL Server.
            </p>
          </div>

          <button
            ref={refreshButton}
            type="button"
            onClick={() => void runHealthCheck()}
            disabled={isLoading}
            className="inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white motion-safe:transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline"
          >
            {isLoading ? "Checking..." : "Refresh Health Check"}
          </button>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              API Status
            </p>
            <div className="mt-2 flex items-center gap-2" role="status">
              <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${apiStatus.dot}`} />
              <span className={`min-w-0 text-sm font-semibold ${apiStatus.text}`}>
                {apiStatus.label}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              SQL Server Database
            </p>
            <p className="mt-2 text-sm font-semibold text-slate-900">
              {databaseStatus}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Last Checked
            </p>
            <p className="mt-2 text-sm font-semibold text-slate-900">
              {health.kind === "loading" ? "Pending" : health.checkedAt}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
