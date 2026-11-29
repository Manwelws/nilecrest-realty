import { requestJson } from "./client";

export type AgentRole = "broker" | "senior_broker" | "team_lead" | "branch_manager" | "admin";

export interface AgentProfile {
  agent_id: number;
  team_id: number | null;
  team_name: string | null;
  branch_id: number | null;
  branch_name: string | null;
  full_name: string;
  role: AgentRole;
  email: string;
  is_active: boolean;
  created_at: string;
}

interface LoginResponse {
  access_token: string;
  token_type: "bearer";
  agent: AgentProfile;
}

export const roleLabels: Record<AgentRole, string> = {
  admin: "Admin",
  branch_manager: "Branch Manager",
  team_lead: "Team Lead",
  senior_broker: "Senior Broker",
  broker: "Broker",
};

export function signIn(email: string, password: string) {
  return requestJson<LoginResponse>("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

export function fetchProfile(token: string, signal: AbortSignal) {
  return requestJson<AgentProfile>("/api/auth/me", {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
}
