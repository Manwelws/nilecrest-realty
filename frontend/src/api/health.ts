const DATABASE_UNAVAILABLE = "SQL Server connection unavailable";
export const HEALTH_CHECK_TIMEOUT_MS = 5_000;

interface HealthResponse {
  status: "ok";
  database: "connected";
}

export class HealthCheckError extends Error {
  readonly statusCode?: number;
  readonly databaseUnavailable: boolean;

  constructor(message: string, statusCode?: number, databaseUnavailable = false) {
    super(message);
    this.name = "HealthCheckError";
    this.statusCode = statusCode;
    this.databaseUnavailable = databaseUnavailable;
  }
}

/**
 * Query GET /api/health to verify FastAPI and Microsoft SQL Server connectivity.
 */
export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const controller = new AbortController();
  const abortRequest = () => controller.abort();
  if (signal?.aborted) abortRequest();
  signal?.addEventListener("abort", abortRequest, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    abortRequest();
  }, HEALTH_CHECK_TIMEOUT_MS);

  let response: Response | undefined;
  try {
    response = await fetch("/api/health", {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    const payload: unknown = await response.json().catch(() => null);
    if (controller.signal.aborted) throw controller.signal.reason;

    if (!response.ok) {
      const detail =
        typeof payload === "object" &&
        payload !== null &&
        "detail" in payload &&
        typeof payload.detail === "string"
          ? payload.detail
          : `Health check failed with HTTP ${response.status}.`;
      throw new HealthCheckError(
        detail,
        response.status,
        response.status === 503 && detail === DATABASE_UNAVAILABLE
      );
    }

    if (
      typeof payload === "object" &&
      payload !== null &&
      "status" in payload &&
      payload.status === "ok" &&
      "database" in payload &&
      payload.database === "connected"
    ) {
      return { status: payload.status, database: payload.database };
    }
    throw new HealthCheckError(
      "Received an unexpected health check payload from /api/health.",
      response.status
    );
  } catch (err) {
    if (timedOut) {
      throw new HealthCheckError("The health check timed out. Try again.", response?.status);
    }
    if (controller.signal.aborted || err instanceof HealthCheckError) throw err;
    throw new HealthCheckError(
      "Unable to reach the FastAPI backend. Ensure run.py is running."
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abortRequest);
  }
}
