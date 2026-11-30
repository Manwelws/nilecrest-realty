import type { AgentRole } from "./auth";
import { requestJson } from "./client";

export type SellerType = "developer" | "individual";

export interface SellerContactDetails {
  phone: string;
  email: string;
  address?: string | null;
}

export interface Seller {
  owner_id: number;
  name: string;
  owner_type: SellerType;
  contact_details: SellerContactDetails;
  created_at: string;
}

export interface SellerPayload {
  name: string;
  owner_type: SellerType;
  contact_details: {
    phone: string;
    email: string;
    address?: string | null;
  };
}

export interface Project {
  project_id: number;
  owner_id: number;
  owner_name: string;
  name: string;
  created_at: string;
}

export interface ProjectPayload {
  owner_id: number;
  name: string;
}

export interface LocationRecord {
  location_id: number;
  city: string;
  area: string;
  created_at: string;
}

export interface LocationPayload {
  city: string;
  area: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

const CATALOG_EDITOR_ROLES: ReadonlySet<AgentRole> = new Set([
  "senior_broker",
  "team_lead",
  "branch_manager",
  "admin",
]);

export function canEditCatalog(role: AgentRole): boolean {
  return CATALOG_EDITOR_ROLES.has(role);
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

function jsonWriteOptions(token: string, method: "POST" | "PUT", body: unknown): RequestInit {
  return {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  };
}

export function fetchSellers(
  token: string,
  params: { owner_type?: SellerType; q?: string; limit?: number; offset?: number } = {},
  signal?: AbortSignal,
) {
  return requestJson<PaginatedResponse<Seller>>(
    `/api/sellers${buildQuery(params)}`,
    { headers: { Authorization: `Bearer ${token}` }, signal },
  );
}

export function createSeller(token: string, payload: SellerPayload) {
  return requestJson<Seller>("/api/sellers", jsonWriteOptions(token, "POST", payload));
}

export function updateSeller(token: string, ownerId: number, payload: SellerPayload) {
  return requestJson<Seller>(`/api/sellers/${ownerId}`, jsonWriteOptions(token, "PUT", payload));
}

export function fetchProjects(
  token: string,
  params: { owner_id?: number; q?: string; limit?: number; offset?: number } = {},
  signal?: AbortSignal,
) {
  return requestJson<PaginatedResponse<Project>>(
    `/api/projects${buildQuery(params)}`,
    { headers: { Authorization: `Bearer ${token}` }, signal },
  );
}

export function createProject(token: string, payload: ProjectPayload) {
  return requestJson<Project>("/api/projects", jsonWriteOptions(token, "POST", payload));
}

export function updateProject(token: string, projectId: number, payload: ProjectPayload) {
  return requestJson<Project>(`/api/projects/${projectId}`, jsonWriteOptions(token, "PUT", payload));
}

export function fetchLocations(
  token: string,
  params: { city?: string; q?: string; limit?: number; offset?: number } = {},
  signal?: AbortSignal,
) {
  return requestJson<PaginatedResponse<LocationRecord>>(
    `/api/locations${buildQuery(params)}`,
    { headers: { Authorization: `Bearer ${token}` }, signal },
  );
}

export function createLocation(token: string, payload: LocationPayload) {
  return requestJson<LocationRecord>("/api/locations", jsonWriteOptions(token, "POST", payload));
}

export function updateLocation(token: string, locationId: number, payload: LocationPayload) {
  return requestJson<LocationRecord>(`/api/locations/${locationId}`, jsonWriteOptions(token, "PUT", payload));
}
