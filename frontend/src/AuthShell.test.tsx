import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";

const admin = {
  agent_id: 1,
  team_id: null,
  team_name: null,
  branch_id: null,
  branch_name: null,
  full_name: "Karim El-Masry",
  role: "admin",
  email: "admin@nilecrest.eg",
  is_active: true,
  created_at: "2026-02-01T00:00:00",
};

const emptyDashboard = {
  inventory_by_status: { available: 0, reserved: 0, sold: 0, off_market: 0 },
  inventory_by_category: { primary: 0, resale: 0 },
  inventory_by_city: [],
  deals_summary: {
    deal_count: 0,
    total_final_price: "0.00",
    total_agency_commission: "0.00",
    total_broker_commission: "0.00",
  },
  active_clients_count: 0,
  top_closing_agents: [],
  recent_deals: [],
};

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
});

afterEach(() => vi.restoreAllMocks());

it("fills demo credentials, signs in, and allows an admin to open Organization", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (url === "/api/auth/login") {
      return json({ access_token: "demo-token", token_type: "bearer", agent: admin });
    }
    if (url === "/api/auth/me") return json(admin);
    if (url === "/api/auth/me") return json(admin);
    const path = new URL(String(url), "http://localhost").pathname;
    if (path === "/api/dashboard/summary") return json(emptyDashboard);
    if (path === "/api/branches" || path === "/api/teams" || path === "/api/agents") {
      return json([]);
    }
    return json({ status: "ok", database: "connected" });
  });
  window.history.replaceState(null, "", "/deals");
  render(<App />);

  const fill = await screen.findByRole("button", { name: "Fill Admin credentials" });
  expect(window.location.pathname).toBe("/login");
  fireEvent.click(fill);
  expect(screen.getByLabelText("Email address")).toHaveValue("admin@nilecrest.eg");
  expect(screen.getByLabelText("Password")).toHaveValue("DemoPass123!");
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

  await screen.findByRole("heading", { name: "Dashboard" });
  expect(window.location.pathname).toBe("/dashboard");
  expect(screen.getByText("Brokerage-wide")).toBeInTheDocument();
  expect(screen.getByText("Karim El-Masry")).toBeInTheDocument();
  expect(screen.getByText("Signed in successfully.")).toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url]) => url === "/api/auth/me")).toBe(false);
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/auth/login",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ email: "admin@nilecrest.eg", password: "DemoPass123!" }),
    }),
  );

  fireEvent.click(screen.getByRole("link", { name: "Organization" }));
  await screen.findByRole("heading", { name: "Organization & Offboarding" });
  expect(window.location.pathname).toBe("/organization");

  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(window.location.pathname).toBe("/login"));
});

it("restores a Broker session, blocks a direct Organization URL, and recovers from an unknown route", async () => {
  window.history.replaceState(null, "", "/organization");
  window.sessionStorage.setItem("nilecrest.access_token", "broker-token");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (url === "/api/auth/me") {
      return json({
        ...admin,
        agent_id: 2,
        full_name: "Ziad Hassan",
        role: "broker",
        team_id: 10,
        team_name: "Fifth Settlement Sales",
        branch_id: 1,
        branch_name: "New Cairo HQ",
      });
    }
    if (String(url).startsWith("/api/dashboard/summary")) return json(emptyDashboard);
    return json({ status: "ok", database: "connected" });
  });

  render(<App />);

  expect(screen.getByRole("heading", { name: "Checking your session" })).toBeInTheDocument();
  await screen.findByRole("heading", { name: "Access denied" });
  expect(screen.getByText("New Cairo HQ / Fifth Settlement Sales")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Organization" })).not.toBeInTheDocument();
  expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get("Authorization")).toBe("Bearer broker-token");

  window.history.pushState(null, "", "/archived-workspace");
  fireEvent.popState(window);
  await screen.findByRole("heading", { name: "Page not found" });
  fireEvent.click(screen.getByRole("link", { name: "Back to Dashboard" }));
  await screen.findByRole("heading", { name: "Dashboard" });
});

it("returns an offboarded Agent to sign-in and announces the API detail", async () => {
  window.history.replaceState(null, "", "/properties");
  window.sessionStorage.setItem("nilecrest.access_token", "old-token");
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    json({ detail: "Agent account is inactive" }, 403),
  );

  render(<App />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Agent account is inactive");
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/login");
  expect(window.sessionStorage.getItem("nilecrest.access_token")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss error" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("uses the current Agent role before opening a guarded workspace", async () => {
  const formerAdmin = {
    ...admin,
    role: "broker",
    team_id: 10,
    team_name: "Fifth Settlement Sales",
    branch_id: 1,
    branch_name: "New Cairo HQ",
  };
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (url === "/api/auth/login") {
      return json({ access_token: "demo-token", token_type: "bearer", agent: admin });
    }
    if (url === "/api/auth/me") return json(formerAdmin);
    if (String(url).startsWith("/api/dashboard/summary")) return json(emptyDashboard);
    return json({ status: "ok", database: "connected" });
  });
  render(<App />);

  fireEvent.click(screen.getByRole("button", { name: "Fill Admin credentials" }));
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("heading", { name: "Dashboard" });
  window.sessionStorage.clear();
  fireEvent.click(screen.getByRole("link", { name: "Organization" }));

  expect(screen.getByRole("heading", { name: "Checking your session" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Organization & Offboarding" })).not.toBeInTheDocument();
  await screen.findByRole("heading", { name: "Access denied" });
  expect(screen.getByText("New Cairo HQ / Fifth Settlement Sales")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Organization" })).not.toBeInTheDocument();
  const verification = fetchMock.mock.calls.find(([url]) => url === "/api/auth/me");
  expect(new Headers(verification?.[1]?.headers).get("Authorization")).toBe("Bearer demo-token");
});

it("keeps the new workspace open after a superseded session check fails", async () => {
  let rejectPreviousCheck: ((response: Response) => void) | undefined;
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (url === "/api/auth/login") {
      return json({ access_token: "demo-token", token_type: "bearer", agent: admin });
    }
    if (url === "/api/auth/me") {
      if (rejectPreviousCheck) return json(admin);
      return new Promise<Response>((resolve) => { rejectPreviousCheck = resolve; });
    }
    const path = new URL(String(url), "http://localhost").pathname;
    if (path === "/api/dashboard/summary") return json(emptyDashboard);
    if (["/api/properties", "/api/locations", "/api/projects", "/api/sellers"].includes(path)) {
      return json({ items: [], total: 0, limit: 50, offset: 0 });
    }
    if (path === "/api/agents" || path === "/api/teams") return json([]);
    return json({ status: "ok", database: "connected" });
  });
  render(<App />);

  fireEvent.click(screen.getByRole("button", { name: "Fill Admin credentials" }));
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("link", { name: "Organization" }));
  expect(screen.getByRole("heading", { name: "Checking your session" })).toBeInTheDocument();
  const previousCheck = fetchMock.mock.calls.find(([url]) => url === "/api/auth/me");

  fireEvent.click(screen.getByRole("link", { name: "Properties" }));
  await screen.findByRole("heading", { name: "Properties" });
  expect(previousCheck?.[1]?.signal?.aborted).toBe(true);
  await act(async () => rejectPreviousCheck?.(json({ detail: "Agent account is inactive" }, 403)));

  expect(window.location.pathname).toBe("/properties");
  expect(screen.getByRole("heading", { name: "Properties" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it.each([
  [401, "Invalid or expired access token."],
  [403, "Agent account is inactive"],
])("ends the active session when workspace navigation returns HTTP %i", async (status, detail) => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    if (url === "/api/auth/login") {
      return json({ access_token: "demo-token", token_type: "bearer", agent: admin });
    }
    if (url === "/api/auth/me") return json({ detail }, status);
    if (String(url).startsWith("/api/dashboard/summary")) return json(emptyDashboard);
    return json({ status: "ok", database: "connected" });
  });
  render(<App />);

  fireEvent.click(screen.getByRole("button", { name: "Fill Admin credentials" }));
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("heading", { name: "Dashboard" });
  fireEvent.click(screen.getByRole("link", { name: "Organization" }));

  expect(screen.queryByRole("heading", { name: "Organization & Offboarding" })).not.toBeInTheDocument();
  expect(await screen.findByRole("alert")).toHaveTextContent(detail);
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/login");
  expect(window.sessionStorage.getItem("nilecrest.access_token")).toBeNull();
});

it.each([
  [400, "The request could not be processed."],
  [409, "A record with these values already exists."],
  [422, "email — Field required"],
])("shows a dismissible HTTP %i error with the API detail", async (status, message) => {
  const detail = status === 422 ? [{ loc: ["body", "email"], msg: "Field required" }] : message;
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ detail }, status));
  render(<App />);

  fireEvent.click(screen.getByRole("button", { name: "Fill Broker credentials" }));
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
  expect(screen.getByText("Signing in…", { selector: "[role='status']" })).toBeInTheDocument();

  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss error" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
