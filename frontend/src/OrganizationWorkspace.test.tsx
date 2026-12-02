import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

const branchManager = {
  ...admin,
  agent_id: 2,
  full_name: "Nadia Mansour",
  role: "branch_manager",
  email: "manager@nilecrest.eg",
};

const broker = {
  agent_id: 5,
  team_id: 10,
  team_name: "Fifth Settlement Sales",
  branch_id: 1,
  branch_name: "New Cairo HQ",
  full_name: "Ziad Hassan",
  role: "broker",
  email: "broker.cairo@nilecrest.eg",
  is_active: true,
  created_at: "2026-02-01T00:00:00",
};

const sampleBranches = [
  {
    branch_id: 1,
    name: "New Cairo HQ",
    city: "Cairo",
    team_count: 1,
    created_at: "2026-02-01T00:00:00",
  },
  {
    branch_id: 2,
    name: "Sheikh Zayed Branch",
    city: "Giza",
    team_count: 1,
    created_at: "2026-02-01T00:00:00",
  },
];

const sampleTeams = [
  {
    team_id: 10,
    branch_id: 1,
    name: "Fifth Settlement Sales",
    branch_name: "New Cairo HQ",
    active_agent_count: 2,
    team_lead: { agent_id: 3, full_name: "Tarek Abdelrahman" },
    created_at: "2026-02-01T00:00:00",
  },
  {
    team_id: 20,
    branch_id: 2,
    name: "West Cairo Luxury",
    branch_name: "Sheikh Zayed Branch",
    active_agent_count: 1,
    team_lead: null,
    created_at: "2026-02-01T00:00:00",
  },
];

const sampleAgents = [
  admin,
  branchManager,
  {
    agent_id: 3,
    team_id: 10,
    team_name: "Fifth Settlement Sales",
    branch_id: 1,
    branch_name: "New Cairo HQ",
    full_name: "Tarek Abdelrahman",
    role: "team_lead",
    email: "lead.cairo@nilecrest.eg",
    is_active: true,
    created_at: "2026-02-01T00:00:00",
  },
  broker,
  {
    agent_id: 6,
    team_id: 20,
    team_name: "West Cairo Luxury",
    branch_id: 2,
    branch_name: "Sheikh Zayed Branch",
    full_name: "Youssef Nabil",
    role: "broker",
    email: "broker.west@nilecrest.eg",
    is_active: true,
    created_at: "2026-02-01T00:00:00",
  },
  {
    agent_id: 7,
    team_id: 10,
    team_name: "Fifth Settlement Sales",
    branch_id: 1,
    branch_name: "New Cairo HQ",
    full_name: "Former Broker",
    role: "broker",
    email: "former@nilecrest.eg",
    is_active: false,
    created_at: "2026-02-01T00:00:00",
  },
];

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function getPathname(input: RequestInfo | URL): string {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  return new URL(url, "http://localhost").pathname;
}

beforeEach(() => {
  window.sessionStorage.setItem("nilecrest.access_token", "test-token");
  window.history.replaceState(null, "", "/organization");
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

it("manages Branches and Teams and surfaces 409 conflict banners", async () => {
  let branches = [...sampleBranches];
  let teams = [...sampleTeams];

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = getPathname(input);
    const method = init?.method ?? "GET";

    if (path === "/api/auth/me") return json(branchManager);
    if (path === "/api/branches" && method === "GET") return json(branches);
    if (path === "/api/teams" && method === "GET") return json(teams);
    if (path === "/api/agents" && method === "GET") return json(sampleAgents);

    if (path === "/api/branches" && method === "POST") {
      const body = JSON.parse(String(init?.body)) as { name: string; city: string };
      if (body.name === "New Cairo HQ") {
        return json({ detail: "A Branch with this name and city already exists." }, 409);
      }
      const created = {
        branch_id: 3,
        name: body.name,
        city: body.city,
        team_count: 0,
        created_at: "2026-02-01T00:00:00",
      };
      branches = [...branches, created];
      return json(created, 201);
    }

    if (path === "/api/teams" && method === "POST") {
      const body = JSON.parse(String(init?.body)) as { branch_id: number; name: string };
      const created = {
        team_id: 30,
        branch_id: body.branch_id,
        name: body.name,
        branch_name: "North Coast Desk",
        active_agent_count: 0,
        team_lead: null,
        created_at: "2026-02-01T00:00:00",
      };
      teams = [...teams, created];
      return json(created, 201);
    }

    return json({ detail: `Unhandled ${method} ${path}` }, 404);
  });

  render(<App />);

  await screen.findByText("Fifth Settlement Sales");
  expect(screen.getAllByText("New Cairo HQ").length).toBeGreaterThanOrEqual(2);
  expect(screen.getByText("Tarek Abdelrahman")).toBeInTheDocument();

  // Attempt duplicate Branch -> 409 banner in modal
  fireEvent.click(screen.getByRole("button", { name: "Add Branch" }));
  const branchDialog = screen.getByRole("dialog");
  fireEvent.change(within(branchDialog).getByLabelText("Branch Name"), {
    target: { value: "New Cairo HQ" },
  });
  fireEvent.change(within(branchDialog).getByLabelText("City"), {
    target: { value: "Cairo" },
  });
  fireEvent.click(within(branchDialog).getByRole("button", { name: "Create Branch" }));

  expect(await within(branchDialog).findByRole("alert")).toHaveTextContent(
    "A Branch with this name and city already exists.",
  );

  // Fix name and create Branch successfully
  fireEvent.change(within(branchDialog).getByLabelText("Branch Name"), {
    target: { value: "North Coast Desk" },
  });
  fireEvent.change(within(branchDialog).getByLabelText("City"), {
    target: { value: "Alexandria" },
  });
  fireEvent.click(within(branchDialog).getByRole("button", { name: "Create Branch" }));

  await screen.findByText("Branch created.");
  expect(screen.getAllByText("North Coast Desk").length).toBeGreaterThanOrEqual(1);

  // Create Team on new branch
  fireEvent.click(screen.getByRole("button", { name: "Add Team" }));
  const teamDialog = screen.getByRole("dialog");
  fireEvent.change(within(teamDialog).getByLabelText("Branch"), { target: { value: "3" } });
  fireEvent.change(within(teamDialog).getByLabelText("Team Name"), {
    target: { value: "Marina Sales" },
  });
  fireEvent.click(within(teamDialog).getByRole("button", { name: "Create Team" }));

  await screen.findByText("Team created.");
  expect(screen.getByText("Marina Sales")).toBeInTheDocument();
});

it("enforces role hierarchy in Agents Directory and surfaces Team Lead 409 conflict", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = getPathname(input);
    const method = init?.method ?? "GET";

    if (path === "/api/auth/me") return json(branchManager);
    if (path === "/api/branches") return json(sampleBranches);
    if (path === "/api/teams") return json(sampleTeams);
    if (path === "/api/agents" && method === "GET") return json(sampleAgents);
    if (path === "/api/agents" && method === "POST") {
      return json({ detail: "This Team already has an active Team Lead." }, 409);
    }

    return json({ detail: `Unhandled ${method} ${path}` }, 404);
  });

  render(<App />);

  await screen.findByText("Fifth Settlement Sales");
  fireEvent.click(screen.getByRole("tab", { name: "Agents & Offboarding" }));

  await screen.findByText("Tarek Abdelrahman");
  expect(screen.getByText("Former Broker")).toBeInTheDocument();

  // branch_manager cannot edit/offboard admin or branch_manager rows
  const adminRow = screen.getByText("Karim El-Masry").closest("tr")!;
  expect(within(adminRow).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  expect(within(adminRow).queryByRole("button", { name: "Offboard Agent" })).not.toBeInTheDocument();

  // Add Agent modal for branch_manager excludes branch_manager and admin roles
  fireEvent.click(screen.getByRole("button", { name: "Add Agent" }));
  const agentDialog = screen.getByRole("dialog");
  const roleSelect = within(agentDialog).getByLabelText("Role") as HTMLSelectElement;
  const roleValues = Array.from(roleSelect.options).map((o) => o.value);
  expect(roleValues).toEqual(["broker", "senior_broker", "team_lead"]);

  fireEvent.change(within(agentDialog).getByLabelText("Full Name"), {
    target: { value: "Second Lead" },
  });
  fireEvent.change(roleSelect, { target: { value: "team_lead" } });
  fireEvent.change(within(agentDialog).getByLabelText(/^Team/), { target: { value: "10" } });
  fireEvent.change(within(agentDialog).getByLabelText("Email"), {
    target: { value: "lead2@nilecrest.eg" },
  });
  fireEvent.change(within(agentDialog).getByLabelText("Password"), {
    target: { value: "Password123!" },
  });
  fireEvent.click(within(agentDialog).getByRole("button", { name: "Create Agent" }));

  expect(await within(agentDialog).findByRole("alert")).toHaveTextContent(
    "This Team already has an active Team Lead.",
  );
});

it("runs guided atomic offboarding preview and confirmation flow", async () => {
  let agents = [...sampleAgents];
  const offboardCalls: Array<{ url: string; body: unknown }> = [];

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = getPathname(input);
    const method = init?.method ?? "GET";

    if (path === "/api/auth/me") return json(admin);
    if (path === "/api/branches") return json(sampleBranches);
    if (path === "/api/teams") return json(sampleTeams);
    if (path === "/api/agents" && method === "GET") return json(agents);

    if (path === "/api/agents/3/offboard-preview") {
      return json({
        clients_count: 4,
        non_sold_properties_count: 3,
        sold_properties_count: 2,
      });
    }

    if (path === "/api/agents/3/offboard" && method === "POST") {
      const body = JSON.parse(String(init?.body));
      offboardCalls.push({ url: path, body });
      const offboarded = { ...agents.find((a) => a.agent_id === 3)!, is_active: false };
      agents = agents.map((a) => (a.agent_id === 3 ? offboarded : a));
      return json({
        offboarded_agent: offboarded,
        reassigned_clients: 4,
        reassigned_non_sold_properties: 3,
      });
    }

    return json({ detail: `Unhandled ${method} ${path}` }, 404);
  });

  render(<App />);

  await screen.findByText("Fifth Settlement Sales");
  fireEvent.click(screen.getByRole("tab", { name: "Agents & Offboarding" }));
  await screen.findByText("Tarek Abdelrahman");

  const tarekRow = screen.getByText("Tarek Abdelrahman").closest("tr")!;
  fireEvent.click(within(tarekRow).getByRole("button", { name: "Offboard Agent" }));

  const dialog = screen.getByRole("dialog");
  await within(dialog).findByText(/Clients to transfer/i);
  expect(within(dialog).getByText("4")).toBeInTheDocument();
  expect(within(dialog).getByText("3")).toBeInTheDocument();
  expect(within(dialog).getByText("2")).toBeInTheDocument();
  expect(within(dialog).getByText(/sold Properties remain/i)).toBeInTheDocument();

  const targetSelect = within(dialog).getByLabelText("Target Agent") as HTMLSelectElement;
  const targetIds = Array.from(targetSelect.options).map((o) => o.value).filter(Boolean);
  expect(targetIds).not.toContain("3");
  expect(targetIds).not.toContain("7");

  fireEvent.change(targetSelect, { target: { value: "5" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm Offboarding" }));

  await waitFor(() => expect(offboardCalls).toHaveLength(1));
  expect(offboardCalls[0]).toEqual({
    url: "/api/agents/3/offboard",
    body: { target_agent_id: 5 },
  });
  expect(await screen.findByRole("status")).toHaveTextContent(
    /Offboarded Tarek Abdelrahman.*4 Clients.*3 non-sold Properties/i,
  );
});

it("filters Agents with Clear filters recovery and lets Admin edit an Agent without password or promote to Branch Manager", async () => {
  let agents = [...sampleAgents];
  const putPayloads: unknown[] = [];

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = getPathname(input);
    const method = init?.method ?? "GET";

    if (path === "/api/auth/me") return json(admin);
    if (path === "/api/branches") return json(sampleBranches);
    if (path === "/api/teams") return json(sampleTeams);
    if (path === "/api/agents" && method === "GET") return json(agents);

    if (path === "/api/agents/5" && method === "PUT") {
      const body = JSON.parse(String(init?.body));
      putPayloads.push(body);
      const updated = {
        ...agents.find((a) => a.agent_id === 5)!,
        ...body,
        team_name: body.team_id ? "Fifth Settlement Sales" : null,
        branch_id: body.team_id ? 1 : null,
        branch_name: body.team_id ? "New Cairo HQ" : null,
      };
      agents = agents.map((a) => (a.agent_id === 5 ? updated : a));
      return json(updated);
    }

    return json({ detail: `Unhandled ${method} ${path}` }, 404);
  });

  render(<App />);

  await screen.findByText("Fifth Settlement Sales");
  fireEvent.click(screen.getByRole("tab", { name: "Agents & Offboarding" }));
  await screen.findByText("Ziad Hassan");

  // Search with no match -> Clear filters recovery
  fireEvent.change(screen.getByLabelText("Search Agents"), { target: { value: "NoSuchAgent" } });
  expect(screen.getByText("No Agents match your filters.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByText("Ziad Hassan")).toBeInTheDocument();

  // Admin edits Ziad Hassan and switches role to branch_manager -> Team becomes disabled & null
  const ziadRow = screen.getByText("Ziad Hassan").closest("tr")!;
  fireEvent.click(within(ziadRow).getByRole("button", { name: "Edit" }));

  const dialog = screen.getByRole("dialog");
  const roleSelect = within(dialog).getByLabelText("Role") as HTMLSelectElement;
  expect(Array.from(roleSelect.options).map((o) => o.value)).toEqual([
    "broker",
    "senior_broker",
    "team_lead",
    "branch_manager",
    "admin",
  ]);
  const teamSelect = within(dialog).getByLabelText(/^Team/) as HTMLSelectElement;
  expect(teamSelect).not.toBeDisabled();

  fireEvent.change(roleSelect, { target: { value: "branch_manager" } });
  expect(teamSelect).toBeDisabled();
  expect(teamSelect).toHaveValue("");

  fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }));

  await screen.findByText("Agent updated.");
  expect(putPayloads).toEqual([
    {
      full_name: "Ziad Hassan",
      role: "branch_manager",
      team_id: null,
      email: "broker.cairo@nilecrest.eg",
    },
  ]);
});

it("keeps OffboardAgentModal open and disables Close/Cancel while offboarding is in flight", async () => {
  let resolveOffboard!: (response: Response) => void;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = getPathname(input);
    const method = init?.method ?? "GET";

    if (path === "/api/auth/me") return json(admin);
    if (path === "/api/branches") return json(sampleBranches);
    if (path === "/api/teams") return json(sampleTeams);
    if (path === "/api/agents" && method === "GET") return json(sampleAgents);
    if (path === "/api/agents/3/offboard-preview") {
      return json({
        clients_count: 1,
        non_sold_properties_count: 1,
        sold_properties_count: 0,
      });
    }
    if (path === "/api/agents/3/offboard" && method === "POST") {
      return new Promise<Response>((resolve) => {
        resolveOffboard = resolve;
      });
    }
    return json({ detail: `Unhandled ${method} ${path}` }, 404);
  });

  render(<App />);

  await screen.findByText("Fifth Settlement Sales");
  fireEvent.click(screen.getByRole("tab", { name: "Agents & Offboarding" }));
  await screen.findByText("Tarek Abdelrahman");

  const tarekRow = screen.getByText("Tarek Abdelrahman").closest("tr")!;
  fireEvent.click(within(tarekRow).getByRole("button", { name: "Offboard Agent" }));

  const dialog = screen.getByRole("dialog");
  await within(dialog).findByText(/Clients to transfer/i);
  fireEvent.change(within(dialog).getByLabelText("Target Agent"), { target: { value: "5" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm Offboarding" }));

  const closeBtn = within(dialog).getByRole("button", { name: "Close dialog" });
  const cancelBtn = within(dialog).getByRole("button", { name: "Cancel" });
  expect(closeBtn).toBeDisabled();
  expect(cancelBtn).toBeDisabled();

  fireEvent.click(closeBtn);
  fireEvent.click(cancelBtn);
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.getByRole("dialog")).toBeInTheDocument();

  resolveOffboard(
    json({
      offboarded_agent: { ...sampleAgents[2], is_active: false },
      reassigned_clients: 1,
      reassigned_non_sold_properties: 1,
    }),
  );

  expect(await screen.findByRole("status")).toHaveTextContent(/Offboarded Tarek Abdelrahman/i);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
