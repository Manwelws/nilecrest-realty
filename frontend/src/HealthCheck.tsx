import { useCallback, useEffect, useState } from "react";
import { fetchHealth, HealthCheckError, type HealthResponse } from "./api/health";

type HealthState =
  | { kind: "loading" }
  | { kind: "connected"; data: HealthResponse; checkedAt: string }
  | { kind: "error"; message: string; statusCode?: number; checkedAt: string };

export default function HealthCheck() {
  const [health, setHealth] = useState<HealthState>({ kind: "loading" });
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const runHealthCheck = useCallback(async (signal?: AbortSignal) => {
    setHealth({ kind: "loading" });
    setBannerDismissed(false);

    try {
      const data = await fetchHealth(signal);
      if (signal?.aborted) {
        return;
      }
      setHealth({
        kind: "connected",
        data,
        checkedAt: new Date().toLocaleTimeString(),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : "Unknown error checking /api/health.";
      const statusCode =
        err instanceof HealthCheckError ? err.statusCode : undefined;
      setHealth({
        kind: "error",
        message,
        statusCode,
        checkedAt: new Date().toLocaleTimeString(),
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void runHealthCheck(controller.signal);
    return () => controller.abort();
  }, [runHealthCheck]);

  const isLoading = health.kind === "loading";

  return (
    <>
    {health.kind === "error" && !bannerDismissed && (
      <div
        role="alert"
        className="mb-6 flex items-start justify-between gap-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
      >
        <div>
          <p className="font-semibold">
            Backend or SQL Server connectivity check failed
            {health.statusCode ? ` (HTTP ${health.statusCode})` : ""}
          </p>
          <p className="mt-1 text-rose-800">{health.message}</p>
        </div>
        <button
          type="button"
          onClick={() => setBannerDismissed(true)}
          aria-label="Dismiss connectivity error"
          className="rounded px-2 py-1 text-xs font-medium text-rose-800 hover:bg-rose-100 focus-visible:outline"
        >
          Dismiss
        </button>
      </div>
    )}

    <section
      aria-labelledby="health-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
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
          type="button"
          onClick={() => void runHealthCheck()}
          disabled={isLoading}
          className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline"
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
            {health.kind === "loading" && (
              <>
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 animate-pulse rounded-full bg-amber-500"
                />
                <span className="text-sm font-semibold text-amber-800">
                  Checking...
                </span>
              </>
            )}
            {health.kind === "connected" && (
              <>
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full bg-emerald-600"
                />
                <span className="text-sm font-semibold text-emerald-800">
                  Online ({health.data.status})
                </span>
              </>
            )}
            {health.kind === "error" && (
              <>
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full bg-rose-600"
                />
                <span className="text-sm font-semibold text-rose-800">
                  Unavailable
                </span>
              </>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            SQL Server Database
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {health.kind === "loading"
              ? "Verifying SELECT 1..."
              : health.kind === "connected"
                ? `Connected (${health.data.database})`
                : "Disconnected"}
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

    </>
  );
}
