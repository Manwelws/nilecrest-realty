export interface HealthResponse {
  status: string;
  database: string;
}

export class HealthCheckError extends Error {
  readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = "HealthCheckError";
    this.statusCode = statusCode;
  }
}

/**
 * Query GET /api/health to verify FastAPI and Microsoft SQL Server connectivity.
 */
export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  let response: Response;
  try {
    response = await fetch("/api/health", {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new HealthCheckError(
      "Unable to reach the FastAPI backend. Ensure run.py is running."
    );
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const detail =
      typeof payload === "object" &&
      payload !== null &&
      "detail" in payload &&
      typeof (payload as { detail: unknown }).detail === "string"
        ? (payload as { detail: string }).detail
        : `Health check failed with HTTP ${response.status}.`;
    throw new HealthCheckError(detail, response.status);
  }

  if (
    typeof payload !== "object" ||
    payload === null ||
    typeof (payload as { status?: unknown }).status !== "string" ||
    typeof (payload as { database?: unknown }).database !== "string"
  ) {
    throw new HealthCheckError(
      "Received an unexpected health check payload from /api/health.",
      response.status
    );
  }

  return payload as HealthResponse;
}
