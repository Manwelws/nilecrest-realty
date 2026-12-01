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

const manager = {
  ...broker,
  agent_id: 2,
  team_id: null,
  team_name: null,
  branch_id: null,
  branch_name: null,
  full_name: "Salma Mansour",
  role: "branch_manager",
  email: "manager@nilecrest.eg",
};

const availableProperty = {
  property_id: 102,
  type: "villa",
  category: "resale",
  area_sqm: "300.50",
  price: "7500000.00",
  view: "Park",
  finishing_level: "furnished",
  status: "available",
  delivery_date: null,
  last_updated: "2026-02-01T00:00:00",
  created_at: "2026-02-01T00:00:00",
  location_id: 1,
  city: "Cairo",
  area: "Fifth Settlement",
  owner_id: 11,
  owner_name: "Farida Salem",
  owner_type: "individual",
  project_id: null,
  project_name: null,
  agent_id: 6,
  agent_name: "Nourhan Adel",
  team_id: 20,
  team_name: "West Cairo Sales",
  can_edit: false,
};

const reservedProperty = {
  ...availableProperty,
  property_id: 103,
  type: "apartment",
  status: "reserved",
  price: "4200000.00",
};

const soldProperty = {
  ...availableProperty,
  property_id: 100,
  status: "sold",
};

const offMarketProperty = {
  ...availableProperty,
  property_id: 105,
  status: "off_market",
};

const crossAgentClient = {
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
};

const sampleDeal = {
  deal_id: 11,
  agent_id: 5,
  agent_name: "Ziad Hassan",
  team_id: 10,
  team_name: "Fifth Settlement Sales",
  client_id: 1,
  client_name: "Omar Fathy",
  client_agent_id: 5,
  client_agent_name: "Ziad Hassan",
  property_id: 101,
  property_type: "twin_house",
  property_category: "primary",
  area_sqm: "260.00",
  city: "Cairo",
  area: "Fifth Settlement",
  project_name: "Villette",
  property_title: "Villette · Twin House (Primary) · Fifth Settlement, Cairo",
  property_agent_id: 4,
  property_agent_name: "Mona El-Sayed",
  deal_date: "2026-02-20",
  final_price: "5000000.00",
  agency_commission: "225000.00",
  broker_commission: "25000.00",
  created_at: "2026-02-20T12:00:00",
};

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function page(items: unknown[]) {
  return { items, total: items.length, limit: 50, offset: 0 };
}

beforeEach(() => {
  window.sessionStorage.setItem("nilecrest.access_token", "test-token");
  window.history.replaceState(null, "", "/deals");
});

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

it("renders the Deals ledger with DB commissions, filters, and Clear filters recovery", async () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const { pathname, searchParams } = new URL(String(input), "http://localhost");
    switch (pathname) {
      case "/api/auth/me":
        return json(broker);
      case "/api/deals":
        if (searchParams.get("date_from") === "2026-03-01") {
          return json(page([]));
        }
        return json(page([sampleDeal]));
      case "/api/agents":
        return json([
          broker,
          { ...broker, agent_id: 4, full_name: "Mona El-Sayed", role: "senior_broker" },
        ]);
      case "/api/properties":
        return json(page([]));
      case "/api/clients":
        return json(page([]));
      default:
        return json({ detail: `Unhandled ${pathname}` }, 404);
    }
  });

  render(<App />);

  const table = await screen.findByRole("table");
  const rows = within(table).getAllByRole("row");
  expect(rows).toHaveLength(2);
  expect(within(rows[1]).getByText("2026-02-20")).toBeInTheDocument();
  expect(within(rows[1]).getByText("Villette · Twin House (Primary) · Fifth Settlement, Cairo")).toBeInTheDocument();
  expect(within(rows[1]).getByText("Omar Fathy")).toBeInTheDocument();
  expect(within(rows[1]).getByText("Ziad Hassan")).toBeInTheDocument();
  expect(within(rows[1]).getByText("EGP 5,000,000.00")).toBeInTheDocument();
  expect(within(rows[1]).getByText("EGP 225,000.00")).toBeInTheDocument();
  expect(within(rows[1]).getByText("EGP 25,000.00")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-03-01" } });
  expect(await screen.findByText("No deals match your filters.")).toBeInTheDocument();
  expect(fetchSpy.mock.calls.some(([url]) => String(url).includes("date_from=2026-03-01"))).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  await waitFor(() => expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(2));
});

it("filters sellable properties, computes live 4.5%/0.5% commission preview, locks Closing Agent for broker, and surfaces 409 conflict", async () => {
  let rejectFirst = true;
  const writes = vi.fn((_path: string, _init: RequestInit) => {
    if (rejectFirst) {
      rejectFirst = false;
      return json({ detail: "This Property already has a finalized Deal." }, 409);
    }
    return json({ ...sampleDeal, deal_id: 14, final_price: "987654321.49" }, 201);
  });

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init = {}) => {
    const { pathname, searchParams } = new URL(String(input), "http://localhost");
    if (init.method === "POST" && pathname === "/api/deals") return writes(pathname, init);
    switch (pathname) {
      case "/api/auth/me":
        return json(broker);
      case "/api/deals":
        return json(page([sampleDeal]));
      case "/api/agents":
        return json([
          broker,
          { ...broker, agent_id: 6, full_name: "Nourhan Adel" },
        ]);
      case "/api/properties": {
        const status = searchParams.get("status");
        if (status === "available") return json(page([availableProperty]));
        if (status === "reserved") return json(page([reservedProperty]));
        return json(page([availableProperty, reservedProperty, soldProperty, offMarketProperty]));
      }
      case "/api/clients":
        return json(page([crossAgentClient]));
      default:
        return json({ detail: `Unhandled ${pathname}` }, 404);
    }
  });

  render(<App />);
  await screen.findByRole("table");

  fireEvent.click(screen.getByRole("button", { name: "Record Finalized Deal" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Record Finalized Deal" }));

  // Irreversibility warning & SQL Server authoritative commission note
  expect(dialog.getByText(/Finalizing a Deal is irreversible and will atomically mark the Property as Sold\./)).toBeInTheDocument();
  expect(dialog.getByText(/Preview — calculated and stored authoritatively by SQL Server on save/)).toBeInTheDocument();

  // Property options include available & reserved only (not sold/off_market)
  const propSelect = dialog.getByLabelText("Property");
  expect(within(propSelect).getByText(/#102/)).toBeInTheDocument();
  expect(within(propSelect).getByText(/#103/)).toBeInTheDocument();
  expect(within(propSelect).queryByText(/#100/)).not.toBeInTheDocument();
  expect(within(propSelect).queryByText(/#105/)).not.toBeInTheDocument();

  // Client displays assigned Agent for cross-agent clarity
  const clientSelect = dialog.getByLabelText("Client");
  expect(within(clientSelect).getByText(/Dina Khalil.*Mona El-Sayed/)).toBeInTheDocument();

  // Closing Agent is read-only (disabled) for broker
  const closingAgent = dialog.getByLabelText("Closing agent");
  expect(closingAgent).toBeDisabled();
  expect(closingAgent).toHaveDisplayValue(/Ziad Hassan/);

  // Enter large Decimal price and verify exact live 4.5% / 0.5% / 5.0% preview
  fireEvent.change(propSelect, { target: { value: "103" } });
  fireEvent.change(clientSelect, { target: { value: "2" } });
  fireEvent.change(dialog.getByLabelText("Deal date"), { target: { value: "2026-03-01" } });
  fireEvent.change(dialog.getByLabelText("Final price (EGP)"), { target: { value: "987654321.49" } });

  expect(dialog.getByText("EGP 44,444,444.47")).toBeInTheDocument();
  expect(dialog.getByText("EGP 4,938,271.61")).toBeInTheDocument();
  expect(dialog.getByText("EGP 49,382,716.08")).toBeInTheDocument();

  // 409 Conflict renders in modal alert
  fireEvent.click(dialog.getByRole("button", { name: "Finalize Deal" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("This Property already has a finalized Deal.");

  // Retry succeeds and never submits commission fields or non-manager agent_id
  fireEvent.click(dialog.getByRole("button", { name: "Finalize Deal" }));
  await screen.findByText("Deal recorded and Property marked as Sold.");
  const payload = JSON.parse(String(writes.mock.calls[1][1].body));
  expect(payload).toEqual({
    property_id: 103,
    client_id: 2,
    deal_date: "2026-03-01",
    final_price: "987654321.49",
  });
  expect("agency_commission" in payload).toBe(false);
  expect("broker_commission" in payload).toBe(false);
  expect("agent_id" in payload).toBe(false);
});

it("allows branch_manager to override Closing Agent with an active Agent", async () => {
  const writes = vi.fn((_path: string, _init: RequestInit) => json({ ...sampleDeal, deal_id: 15, agent_id: 6 }, 201));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init = {}) => {
    const { pathname, searchParams } = new URL(String(input), "http://localhost");
    if (init.method === "POST" && pathname === "/api/deals") return writes(pathname, init);
    switch (pathname) {
      case "/api/auth/me":
        return json(manager);
      case "/api/deals":
        return json(page([]));
      case "/api/agents":
        return json([
          manager,
          { ...broker, agent_id: 6, full_name: "Nourhan Adel", is_active: true },
          { ...broker, agent_id: 7, full_name: "Former Broker", is_active: false },
        ]);
      case "/api/properties":
        return json(page(searchParams.get("status") === "available" ? [availableProperty] : []));
      case "/api/clients":
        return json(page([crossAgentClient]));
      default:
        return json({ detail: `Unhandled ${pathname}` }, 404);
    }
  });

  render(<App />);
  await screen.findByText("No deals have been added yet.");

  fireEvent.click(screen.getByRole("button", { name: "Record Finalized Deal" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Record Finalized Deal" }));

  const closingAgent = dialog.getByLabelText("Closing agent");
  expect(closingAgent).not.toBeDisabled();
  expect(within(closingAgent).getByRole("option", { name: /Nourhan Adel/ })).toBeInTheDocument();
  expect(within(closingAgent).queryByRole("option", { name: /Former Broker/ })).not.toBeInTheDocument();

  fireEvent.change(dialog.getByLabelText("Property"), { target: { value: "102" } });
  fireEvent.change(dialog.getByLabelText("Client"), { target: { value: "2" } });
  fireEvent.change(dialog.getByLabelText("Deal date"), { target: { value: "2026-03-02" } });
  fireEvent.change(dialog.getByLabelText("Final price (EGP)"), { target: { value: "7500000.00" } });
  fireEvent.change(closingAgent, { target: { value: "6" } });
  fireEvent.click(dialog.getByRole("button", { name: "Finalize Deal" }));

  await screen.findByText("Deal recorded and Property marked as Sold.");
  expect(JSON.parse(String(writes.mock.calls[0][1].body))).toEqual({
    property_id: 102,
    client_id: 2,
    deal_date: "2026-03-02",
    final_price: "7500000.00",
    agent_id: 6,
  });
});
