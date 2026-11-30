import type { AgentProfile } from "./auth";
import { requestJson } from "./client";
import { fetchLocations, fetchProjects, fetchSellers, type PaginatedResponse, type SellerType } from "./sellers";

export const propertyTypes = {
  apartment: "Apartment",
  villa: "Villa",
  townhouse: "Townhouse",
  twin_house: "Twin House",
  duplex: "Duplex",
  penthouse: "Penthouse",
  chalet: "Chalet",
  studio: "Studio",
  commercial: "Commercial",
} as const;

export const propertyCategories = { primary: "Primary", resale: "Resale" } as const;

export const finishingLevels = {
  core_and_shell: "Core and Shell",
  semi_finished: "Semi-Finished",
  fully_finished: "Fully Finished",
  furnished: "Furnished",
} as const;

export const propertyStatuses = {
  available: "Available",
  reserved: "Reserved",
  off_market: "Off Market",
  sold: "Sold — Locked",
} as const;

export type PropertyType = keyof typeof propertyTypes;
export type PropertyCategory = keyof typeof propertyCategories;
export type FinishingLevel = keyof typeof finishingLevels;
export type PropertyStatus = keyof typeof propertyStatuses;
export type EditableStatus = Exclude<PropertyStatus, "sold">;

export interface PropertyRecord {
  property_id: number;
  type: PropertyType;
  category: PropertyCategory;
  area_sqm: string;
  price: string;
  view: string | null;
  finishing_level: FinishingLevel;
  status: PropertyStatus;
  delivery_date: string | null;
  last_updated: string;
  created_at: string;
  location_id: number;
  city: string;
  area: string;
  owner_id: number;
  owner_name: string;
  owner_type: SellerType;
  project_id: number | null;
  project_name: string | null;
  agent_id: number;
  agent_name: string;
  team_id: number | null;
  team_name: string | null;
  can_edit: boolean;
}

export interface PropertyDetail extends PropertyRecord {
  deal: {
    deal_id: number;
    deal_date: string;
    final_price: string;
    closing_agent_id: number;
    closing_agent_name: string;
    client_id: number;
    client_name: string;
  } | null;
}

export interface PropertyPayload {
  type: string;
  category: PropertyCategory;
  area_sqm: string;
  price: string;
  view: string | null;
  finishing_level: string;
  location_id: number;
  owner_id: number | null;
  project_id: number | null;
  delivery_date: string | null;
  status?: string;
  agent_id?: number;
}

interface TeamLookup {
  team_id: number;
  name: string;
}

type Params = Record<string, string | number | undefined>;

function propertyRequest<T>(path: string, token: string, signal?: AbortSignal) {
  return requestJson<T>(path, { headers: { Authorization: `Bearer ${token}` }, signal });
}

export function fetchProperties(token: string, params: Params, signal?: AbortSignal) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  return propertyRequest<PaginatedResponse<PropertyRecord>>(`/api/properties?${search}`, token, signal);
}

export function fetchProperty(token: string, id: number, signal?: AbortSignal) {
  return propertyRequest<PropertyDetail>(`/api/properties/${id}`, token, signal);
}

function writeProperty(token: string, path: string, method: "POST" | "PUT" | "PATCH", payload: unknown) {
  return requestJson<PropertyRecord>(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
}

export function saveProperty(token: string, id: number | undefined, payload: PropertyPayload) {
  return id === undefined
    ? writeProperty(token, "/api/properties", "POST", payload)
    : writeProperty(token, `/api/properties/${id}`, "PUT", payload);
}

export function changePropertyStatus(token: string, id: number, status: EditableStatus) {
  return writeProperty(token, `/api/properties/${id}/status`, "PATCH", { status });
}

export function reassignProperty(token: string, id: number, agentId: number) {
  return writeProperty(token, `/api/properties/${id}/reassign`, "PATCH", { agent_id: agentId });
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

export async function fetchPropertyLookups(token: string, signal: AbortSignal) {
  const [locations, projects, sellers, agents, teams] = await Promise.all([
    fetchAll((offset) => fetchLocations(token, { limit: 200, offset }, signal)),
    fetchAll((offset) => fetchProjects(token, { limit: 200, offset }, signal)),
    fetchAll((offset) => fetchSellers(token, { limit: 200, offset }, signal)),
    propertyRequest<AgentProfile[]>("/api/agents", token, signal),
    propertyRequest<TeamLookup[]>("/api/teams", token, signal),
  ]);
  return { locations, projects, sellers, agents, teams };
}

export type PropertyLookups = Awaited<ReturnType<typeof fetchPropertyLookups>>;
