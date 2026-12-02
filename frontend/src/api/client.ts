export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export function buildQuery(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

export async function fetchAll<T>(
  fetchPage: (offset: number) => Promise<PaginatedResponse<T>>,
): Promise<T[]> {
  const items: T[] = [];
  let offset = 0;
  while (true) {
    const page = await fetchPage(offset);
    items.push(...page.items);
    offset += page.items.length;
    if (offset >= page.total || page.items.length === 0) return items;
  }
}

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "ApiError";
  }
}

function responseDetail(payload: unknown): string | undefined {
  if (typeof payload !== "object" || payload === null || !("detail" in payload)) {
    return undefined;
  }
  if (typeof payload.detail === "string") return payload.detail;
  if (!Array.isArray(payload.detail)) return undefined;

  const messages = payload.detail.flatMap((issue: unknown) => {
    if (typeof issue !== "object" || issue === null || !("msg" in issue) || typeof issue.msg !== "string") {
      return [];
    }
    const field = "loc" in issue && Array.isArray(issue.loc) ? issue.loc[issue.loc.length - 1] : undefined;
    return [typeof field === "string" && field !== "body"
      ? `${field.replace(/_/g, " ")} — ${issue.msg}`
      : issue.msg];
  });
  return messages.join(". ") || undefined;
}

export async function requestJson<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");

  let response: Response;
  try {
    response = await fetch(path, { cache: "no-store", ...options, headers });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError("Could not reach NileCrest Realty. Check your connection and retry.");
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      responseDetail(payload) ?? `The request failed (HTTP ${response.status}).`,
      response.status,
    );
  }

  if (payload === null) {
    throw new ApiError("NileCrest Realty returned an unreadable response.", response.status);
  }
  return payload as T;
}
