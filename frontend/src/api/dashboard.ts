import { requestJson } from "./client";
import type { DealRecord } from "./deals";

export interface InventoryByStatus {
  available: number;
  reserved: number;
  sold: number;
  off_market: number;
}

export interface InventoryByCategory {
  primary: number;
  resale: number;
}

export interface InventoryByCityItem {
  city: string;
  count: number;
}

export interface DealsSummary {
  deal_count: number;
  total_final_price: string;
  total_agency_commission: string;
  total_broker_commission: string;
}

export interface TopClosingAgentItem {
  agent_id: number;
  full_name: string;
  deal_count: number;
  total_final_price: string;
  total_broker_commission: string;
}

export interface DashboardSummary {
  inventory_by_status: InventoryByStatus;
  inventory_by_category: InventoryByCategory;
  inventory_by_city: InventoryByCityItem[];
  deals_summary: DealsSummary;
  active_clients_count: number;
  top_closing_agents: TopClosingAgentItem[];
  recent_deals: DealRecord[];
}

export interface DashboardFilters {
  date_from?: string;
  date_to?: string;
}

export function fetchDashboardSummary(
  token: string,
  params: DashboardFilters = {},
  signal?: AbortSignal,
) {
  const search = new URLSearchParams();
  if (params.date_from) search.set("date_from", params.date_from);
  if (params.date_to) search.set("date_to", params.date_to);
  const query = search.toString();
  return requestJson<DashboardSummary>(
    query ? `/api/dashboard/summary?${query}` : "/api/dashboard/summary",
    {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    },
  );
}
