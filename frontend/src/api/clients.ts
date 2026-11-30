import type { AgentProfile } from "./auth";
import { requestJson } from "./client";
import type { PaginatedResponse } from "./sellers";

export type ClientType = "end_user" | "investor" | "corporate";

export const clientTypeLabels: Record<ClientType, string> = {
  end_user: "End User",
  investor: "Investor",
  corporate: "Corporate",
};

export interface ClientRecord {
  client_id: number;
  agent_id: number;
  agent_name: string;
  team_id: number | null;
  team_name: string | null;
  name: string;
  phone: string;
  email: string | null;
  type: ClientType;
  created_at: string;
  can_edit: boolean;
}

export interface ClientDealSummary {
  deal_id: number;
  deal_date: string;
  property_id: number;
  property_title: string;
  agent_id: number;
  agent_name: string;
  final_price: string;
  agency_commission: string;
  broker_commission: string;
  created_at: string;
}

export interface ClientDetail extends ClientRecord {
  recent_deals: ClientDealSummary[];
}

export interface ClientPayload {
  name: string;
  phone: string;
  email?: string | null;
  type: ClientType;
  agent_id?: number;
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

export function fetchClients(
  token: string,
  params: {
    q?: string;
    phone?: string;
    type?: ClientType;
    agent_id?: number;
    team_id?: number;
    limit?: number;
    offset?: number;
  } = {},
  signal?: AbortSignal,
) {
  return requestJson<PaginatedResponse<ClientRecord>>(
    `/api/clients${buildQuery(params)}`,
    { headers: { Authorization: `Bearer ${token}` }, signal },
  );
}

export function fetchClientDetail(token: string, clientId: number, signal?: AbortSignal) {
  return requestJson<ClientDetail>(`/api/clients/${clientId}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
}

export function createClient(token: string, payload: ClientPayload) {
  return requestJson<ClientRecord>("/api/clients", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
}

export function updateClient(
  token: string,
  clientId: number,
  payload: Omit<ClientPayload, "agent_id">,
) {
  return requestJson<ClientRecord>(`/api/clients/${clientId}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
}

export function reassignClient(token: string, clientId: number, agentId: number) {
  return requestJson<ClientRecord>(`/api/clients/${clientId}/reassign`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ agent_id: agentId }),
  });
}

export function fetchActiveAgents(token: string, teamId?: number, signal?: AbortSignal) {
  return requestJson<AgentProfile[]>(
    `/api/agents${buildQuery({ is_active: true, team_id: teamId })}`,
    { headers: { Authorization: `Bearer ${token}` }, signal },
  );
}
