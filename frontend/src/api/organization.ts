import type { AgentProfile, AgentRole } from "./auth";
import { requestJson } from "./client";

export interface BranchRecord {
  branch_id: number;
  name: string;
  city: string;
  team_count: number;
  created_at: string;
}

export interface BranchPayload {
  name: string;
  city: string;
}

export interface TeamLeadSummary {
  agent_id: number;
  full_name: string;
}

export interface TeamRecord {
  team_id: number;
  branch_id: number;
  name: string;
  branch_name: string;
  active_agent_count: number;
  team_lead: TeamLeadSummary | null;
  created_at: string;
}

export interface TeamPayload {
  branch_id: number;
  name: string;
}

export interface AgentCreatePayload {
  full_name: string;
  role: AgentRole;
  team_id: number | null;
  email: string;
  password: string;
}

export interface AgentUpdatePayload {
  full_name: string;
  role: AgentRole;
  team_id: number | null;
  email: string;
  password?: string;
}

export interface OffboardPreview {
  clients_count: number;
  non_sold_properties_count: number;
  sold_properties_count: number;
}

export interface OffboardResponse {
  offboarded_agent: AgentProfile;
  reassigned_clients: number;
  reassigned_non_sold_properties: number;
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

function authJsonHeaders(token: string, includeContentType = false): HeadersInit {
  return includeContentType
    ? { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
    : { Authorization: `Bearer ${token}` };
}

export function fetchBranches(token: string, signal?: AbortSignal) {
  return requestJson<BranchRecord[]>("/api/branches", {
    headers: authJsonHeaders(token),
    signal,
  });
}

export function createBranch(token: string, payload: BranchPayload) {
  return requestJson<BranchRecord>("/api/branches", {
    method: "POST",
    headers: authJsonHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

export function updateBranch(token: string, branchId: number, payload: BranchPayload) {
  return requestJson<BranchRecord>(`/api/branches/${branchId}`, {
    method: "PUT",
    headers: authJsonHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

export function fetchTeams(token: string, branchId?: number, signal?: AbortSignal) {
  return requestJson<TeamRecord[]>(`/api/teams${buildQuery({ branch_id: branchId })}`, {
    headers: authJsonHeaders(token),
    signal,
  });
}

export function createTeam(token: string, payload: TeamPayload) {
  return requestJson<TeamRecord>("/api/teams", {
    method: "POST",
    headers: authJsonHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

export function updateTeam(token: string, teamId: number, payload: TeamPayload) {
  return requestJson<TeamRecord>(`/api/teams/${teamId}`, {
    method: "PUT",
    headers: authJsonHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

export function fetchAgents(
  token: string,
  params: {
    is_active?: boolean;
    team_id?: number;
    branch_id?: number;
    role?: AgentRole;
    q?: string;
  } = {},
  signal?: AbortSignal,
) {
  return requestJson<AgentProfile[]>(`/api/agents${buildQuery(params)}`, {
    headers: authJsonHeaders(token),
    signal,
  });
}

export function createAgent(token: string, payload: AgentCreatePayload) {
  return requestJson<AgentProfile>("/api/agents", {
    method: "POST",
    headers: authJsonHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

export function updateAgent(token: string, agentId: number, payload: AgentUpdatePayload) {
  return requestJson<AgentProfile>(`/api/agents/${agentId}`, {
    method: "PUT",
    headers: authJsonHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

export function fetchOffboardPreview(token: string, agentId: number, signal?: AbortSignal) {
  return requestJson<OffboardPreview>(`/api/agents/${agentId}/offboard-preview`, {
    headers: authJsonHeaders(token),
    signal,
  });
}

export function offboardAgent(token: string, agentId: number, targetAgentId: number) {
  return requestJson<OffboardResponse>(`/api/agents/${agentId}/offboard`, {
    method: "POST",
    headers: authJsonHeaders(token, true),
    body: JSON.stringify({ target_agent_id: targetAgentId }),
  });
}
