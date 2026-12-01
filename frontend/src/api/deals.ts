import type { AgentProfile } from "./auth";
import { requestJson } from "./client";
import { fetchClients, type ClientRecord } from "./clients";
import { fetchProperties, type PropertyRecord } from "./properties";
import type { PaginatedResponse } from "./sellers";

export interface DealRecord {
  deal_id: number;
  agent_id: number;
  agent_name: string;
  team_id: number | null;
  team_name: string | null;
  client_id: number;
  client_name: string;
  client_agent_id: number;
  client_agent_name: string;
  property_id: number;
  property_type: string;
  property_category: string;
  area_sqm: string;
  city: string;
  area: string;
  project_name: string | null;
  property_title: string;
  property_agent_id: number;
  property_agent_name: string;
  deal_date: string;
  final_price: string;
  agency_commission: string;
  broker_commission: string;
  created_at: string;
}

export interface DealCreatePayload {
  property_id: number;
  client_id: number;
  deal_date: string;
  final_price: string;
  agent_id?: number;
}

export interface DealFilters {
  agent_id?: number;
  client_id?: number;
  property_id?: number;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
}

function dealRequest<T>(path: string, token: string, signal?: AbortSignal) {
  return requestJson<T>(path, { headers: { Authorization: `Bearer ${token}` }, signal });
}

export function fetchDeals(token: string, params: DealFilters = {}, signal?: AbortSignal) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const query = search.toString();
  return dealRequest<PaginatedResponse<DealRecord>>(
    query ? `/api/deals?${query}` : "/api/deals",
    token,
    signal,
  );
}

export function createDeal(token: string, payload: DealCreatePayload) {
  return requestJson<DealRecord>("/api/deals", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
}

async function fetchAll<T>(fetchPage: (offset: number) => Promise<PaginatedResponse<T>>) {
  const items: T[] = [];
  let offset = 0;
  while (true) {
    const page = await fetchPage(offset);
    items.push(...page.items);
    offset += page.items.length;
    if (offset >= page.total || page.items.length === 0) return items;
  }
}

export async function fetchDealLookups(token: string, signal: AbortSignal) {
  const [available, reserved, clients, agents] = await Promise.all([
    fetchAll((offset) => fetchProperties(token, { status: "available", limit: 200, offset }, signal)),
    fetchAll((offset) => fetchProperties(token, { status: "reserved", limit: 200, offset }, signal)),
    fetchAll((offset) => fetchClients(token, { limit: 200, offset }, signal)),
    dealRequest<AgentProfile[]>("/api/agents", token, signal),
  ]);
  const sellableProperties = [...available, ...reserved]
    .filter((item) => item.status === "available" || item.status === "reserved")
    .sort((a, b) => a.property_id - b.property_id);
  return {
    sellableProperties,
    clients,
    agents,
  };
}

export type DealLookups = {
  sellableProperties: PropertyRecord[];
  clients: ClientRecord[];
  agents: AgentProfile[];
};
