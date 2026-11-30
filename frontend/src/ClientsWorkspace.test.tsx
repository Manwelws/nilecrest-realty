import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";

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

const teamLead = {
  ...broker,
  agent_id: 3,
  full_name: "Tarek Abdelrahman",
  role: "team_lead",
  email: "lead.cairo@nilecrest.eg",
};

const sampleClients = [
  {
    client_id: 2,
    agent_id: 4,
    agent_name: "Mona El-Sayed",
    team_id: 10,
    team_name: "Fifth Settlement Sales",
    name: "Dina Khalil",
    phone: "+201122334455",
    email: "dina@invest.eg",
    type: "investor",
    created_at: "2026-02-01T00:00:00",
    can_edit: false,
  },
  {
    client_id: 1,
    agent_id: 5,
    agent_name: "Ziad Hassan",
    team_id: 10,
    team_name: "Fifth Settlement Sales",
    name: "Omar Fathy",
    phone: "+201012345678",
    email: "omar@example.eg",
    type: "end_user",
    created_at: "2026-02-01T00:00:00",
    can_edit: true,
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

function getSearch(input: RequestInfo | URL): URLSearchParams {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  return new URL(url, "http://localhost").searchParams;
}

beforeEach(() => {
  window.sessionStorage.setItem("nilecrest.access_token", "test-token");
  window.history.replaceState(null, "", "/clients");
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

it("renders clients directory with quick filter chips, search, and Read-Only badges", async () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = getPathname(input);
    const search = getSearch(input);
    if (path === "/api/auth/me") return json(broker);
    if (path === "/api/clients") {
      if (search.get("q") === "0101" || search.get("agent_id") === "5") {
        return json({ items: [sampleClients[1]], total: 1, limit: 50, offset: 0 });
      }
      return json({ items: sampleClients, total: 2, limit: 50, offset: 0 });
    }
    return json({ detail: `Unhandled ${path}` }, 404);
  });

  render(<App />);

  await screen.findByText("Omar Fathy");
  expect(screen.getByText("Dina Khalil")).toBeInTheDocument();

  const dinaRow = screen.getByText("Dina Khalil").closest("tr")!;
  expect(within(dinaRow).getByText("Read-Only")).toBeInTheDocument();
  expect(within(dinaRow).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();

  const omarRow = screen.getByText("Omar Fathy").closest("tr")!;
  expect(within(omarRow).getByRole("button", { name: "Edit" })).toBeInTheDocument();

  // Quick filter chip: My Clients
  fireEvent.click(screen.getByRole("button", { name: "My Clients" }));
  await waitFor(() => {
    expect(fetchSpy.mock.calls.some(([url]) => getSearch(url).get("agent_id") === "5")).toBe(true);
  });

  // Search with Egyptian local prefix 0101
  fireEvent.change(screen.getByLabelText("Search clients"), { target: { value: "0101" } });
  await waitFor(() => {
    expect(fetchSpy.mock.calls.some(([url]) => getSearch(url).get("q") === "0101")).toBe(true);
  });
});


it("opens Create/Edit Client modal with E.164 hint and surfaces 409 Conflict banner", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = getPathname(input);
    const method = init?.method ?? "GET";
    if (path === "/api/auth/me") return json(broker);
    if (path === "/api/clients" && method === "GET") {
      return json({ items: sampleClients, total: 2, limit: 50, offset: 0 });
    }
    if (path === "/api/clients" && method === "POST") {
      return json({ detail: "Client phone number already registered." }, 409);
    }
    if (path === "/api/clients/1" && method === "PUT") {
      return json({ ...sampleClients[1], name: "Omar Fathy Jr." });
    }
    return json({ detail: `Unhandled ${method} ${path}` }, 404);
  });

  render(<App />);
  await screen.findByText("Omar Fathy");

  // Create modal with E.164 hint and 409 conflict banner
  fireEvent.click(screen.getByRole("button", { name: "Add Client" }));
  const dialog = screen.getByRole("dialog");
  expect(
    within(dialog).getByText("Local Egyptian numbers starting with 01... automatically normalize to +201..."),
  ).toBeInTheDocument();

  fireEvent.change(within(dialog).getByLabelText("Client name"), { target: { value: "New Lead" } });
  fireEvent.change(within(dialog).getByLabelText("Phone"), { target: { value: "01012345678" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save client" }));

  await within(dialog).findByText("Client phone number already registered.");
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

  // Edit own client
  const omarRow = screen.getByText("Omar Fathy").closest("tr")!;
  fireEvent.click(within(omarRow).getByRole("button", { name: "Edit" }));
  const editDialog = screen.getByRole("dialog");
  fireEvent.change(within(editDialog).getByLabelText("Client name"), { target: { value: "Omar Fathy Jr." } });
  fireEvent.click(within(editDialog).getByRole("button", { name: "Save changes" }));

  await screen.findByText("Client updated.");
});

it("allows Team Lead to reassign a team client and view client detail with recent deals", async () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = getPathname(input);
    const search = getSearch(input);
    const method = init?.method ?? "GET";
    if (path === "/api/auth/me") return json(teamLead);
    if (path === "/api/clients" && method === "GET") {
      return json({
        items: sampleClients.map((c) => ({ ...c, can_edit: true })),
        total: 2,
        limit: 50,
        offset: 0,
      });
    }
    if (path === "/api/agents") {
      expect(search.get("is_active")).toBe("true");
      expect(search.get("team_id")).toBe("10");
      return json([
        teamLead,
        { ...broker, agent_id: 4, full_name: "Mona El-Sayed", role: "senior_broker" },
        broker,
      ]);
    }
    if (path === "/api/clients/1/reassign" && method === "PATCH") {
      return json({ ...sampleClients[1], agent_id: 4, agent_name: "Mona El-Sayed", can_edit: true });
    }
    if (path === "/api/clients/1" && method === "GET") {
      return json({
        ...sampleClients[1],
        can_edit: true,
        recent_deals: [
          {
            deal_id: 11,
            deal_date: "2026-02-20",
            property_id: 101,
            property_title: "Villette Twin House B4",
            agent_id: 5,
            agent_name: "Ziad Hassan",
            final_price: "5000000.00",
            agency_commission: "225000.00",
            broker_commission: "25000.00",
            created_at: "2026-02-20T00:00:00",
          },
        ],
      });
    }
    return json({ detail: `Unhandled ${method} ${path}` }, 404);
  });

  render(<App />);
  await screen.findByText("Omar Fathy");

  // Open Client Detail modal
  fireEvent.click(screen.getByRole("button", { name: "Omar Fathy" }));
  const detailDialog = screen.getByRole("dialog");
  await within(detailDialog).findByText("Villette Twin House B4");
  expect(within(detailDialog).getByText("5,000,000.00 EGP")).toBeInTheDocument();
  fireEvent.click(within(detailDialog).getByRole("button", { name: "Close" }));

  // Open Reassign modal
  const omarRow = screen.getByText("Omar Fathy").closest("tr")!;
  fireEvent.click(within(omarRow).getByRole("button", { name: "Reassign" }));
  const reassignDialog = screen.getByRole("dialog");
  await within(reassignDialog).findByRole("option", { name: /Mona El-Sayed/ });
  fireEvent.change(within(reassignDialog).getByLabelText("Assign to Agent"), { target: { value: "4" } });
  fireEvent.click(within(reassignDialog).getByRole("button", { name: "Confirm reassignment" }));

  await screen.findByText("Client reassigned.");
  expect(fetchSpy.mock.calls.some(([url, init]) => getPathname(url) === "/api/clients/1/reassign" && init?.method === "PATCH")).toBe(true);
});
