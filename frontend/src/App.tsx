import { useCallback, useEffect, useState } from "react";
import { fetchHealth, HealthCheckError, type HealthResponse } from "./api/health";

type HealthState =
  | { kind: "loading" }
  | { kind: "connected"; data: HealthResponse; checkedAt: string }
  | { kind: "error"; message: string; statusCode?: number; checkedAt: string };

const PLANNED_WORKSPACES = [
  { name: "Dashboard", path: "/dashboard", status: "Planned (Issue #8)" },
  { name: "Properties", path: "/properties", status: "Planned (Issue #5)" },
  { name: "Deals", path: "/deals", status: "Planned (Issue #6)" },
  { name: "Clients", path: "/clients", status: "Planned (Issue #4)" },
  {
    name: "Sellers, Projects & Locations",
    path: "/sellers",
    status: "Planned (Issue #3)",
  },
  {
    name: "Organization & Offboarding",
    path: "/organization",
    status: "Planned (Issue #7)",
  },
] as const;

export default function App() {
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
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-700 text-sm font-bold text-white"
            >
              NC
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900">
                NileCrest Realty
              </h1>
              <p className="text-xs text-slate-500">
                Real Estate Brokerage Management System
              </p>
            </div>
          </div>

          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
            SQL Server T-SQL · FastAPI · React
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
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

        <section
          aria-labelledby="workspaces-heading"
          className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <h2
            id="workspaces-heading"
            className="text-base font-semibold text-slate-900"
          >
            Brokerage Workspaces
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Domain modules covering Branches, Teams, Team Leads, Agents, Sellers, Projects, Locations, Properties, Clients, and Deals.
          </p>

          <nav
            aria-label="Planned brokerage workspaces"
            className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            {PLANNED_WORKSPACES.map((workspace) => (
              <div
                key={workspace.path}
                className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-4"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {workspace.name}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Route: <code>{workspace.path}</code>
                  </p>
                </div>
                <span className="mt-3 inline-flex w-fit items-center rounded bg-slate-200/80 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {workspace.status}
                </span>
              </div>
            ))}
          </nav>
        </section>
      </main>
    </div>
  );
}
