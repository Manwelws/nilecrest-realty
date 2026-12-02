import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";

const manager = {
  agent_id: 2,
  team_id: null,
  team_name: null,
  branch_id: null,
  branch_name: null,
  full_name: "Salma Mansour",
  role: "branch_manager",
  email: "manager@nilecrest.eg",
  is_active: true,
  created_at: "2026-02-01T00:00:00",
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

const fullSummary = {
  inventory_by_status: {
    available: 4,
    reserved: 2,
    sold: 6,
    off_market: 1,
  },
  inventory_by_category: {
    primary: 8,
    resale: 5,
  },
  inventory_by_city: [
    { city: "Cairo", count: 9 },
    { city: "Giza", count: 4 },
  ],
  deals_summary: {
    deal_count: 3,
    total_final_price: "30200000.49",
    total_agency_commission: "1359000.02",
    total_broker_commission: "151000.00",
  },
  active_clients_count: 14,
  top_closing_agents: [
    {
      agent_id: 6,
      full_name: "Nourhan Adel",
      deal_count: 2,
      total_final_price: "15200000.00",
      total_broker_commission: "76000.00",
    },
    {
      agent_id: 5,
      full_name: "Ziad Hassan",
      deal_count: 1,
      total_final_price: "15000000.49",
      total_broker_commission: "75000.00",
    },
  ],
  recent_deals: [
    {
      deal_id: 13,
      agent_id: 6,
      agent_name: "Nourhan Adel",
      team_id: 20,
      team_name: "West Cairo Sales",
      client_id: 3,
      client_name: "Misr Holdings",
      client_agent_id: 6,
      client_agent_name: "Nourhan Adel",
      property_id: 106,
      property_type: "penthouse",
      property_category: "resale",
      area_sqm: "320.00",
      city: "Cairo",
      area: "Fifth Settlement",
      project_name: null,
      property_title: "Penthouse (Resale) · Fifth Settlement, Cairo",
      property_agent_id: 3,
      property_agent_name: "Tarek Abdelrahman",
      deal_date: "2026-02-26",
      final_price: "9200000.00",
      agency_commission: "414000.00",
      broker_commission: "46000.00",
      created_at: "2026-02-26T10:00:00",
    },
  ],
};

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  window.sessionStorage.setItem("nilecrest.access_token", "test-token");
  window.history.replaceState(null, "", "/dashboard");
});

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

it("renders KPI cards, breakdowns, recent deals, and leaderboard with Decimal-safe EGP formatting", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const { pathname } = new URL(String(input), "http://localhost");
    if (pathname === "/api/auth/me") return json(manager);
    if (pathname === "/api/dashboard/summary") return json(fullSummary);
    return json({ detail: "Unexpected route" }, 404);
  });

  render(<App />);

  await screen.findByRole("heading", { name: "Dashboard" });
  await screen.findByText("EGP 30,200,000.49");

  expect(screen.getByText("EGP 1,359,000.02")).toBeInTheDocument();
  expect(screen.getByText("EGP 151,000.00")).toBeInTheDocument();
  expect(screen.getByText("14")).toBeInTheDocument();

  const statusCard = screen.getByRole("region", { name: "Inventory by status" });
  expect(within(statusCard).getByText("4")).toBeInTheDocument();
  expect(within(statusCard).getByText("2")).toBeInTheDocument();
  expect(within(statusCard).getByText("6")).toBeInTheDocument();
  expect(within(statusCard).getByText("1")).toBeInTheDocument();
  expect(within(statusCard).getByText("Active Client holds")).toBeInTheDocument();
  expect(screen.queryByText(/\bbuyer\b/i)).not.toBeInTheDocument();

  const categorySection = screen.getByRole("region", { name: "Inventory by category" });
  expect(within(categorySection).getByText("8")).toBeInTheDocument();
  expect(within(categorySection).getByText("5")).toBeInTheDocument();
  expect(
    within(categorySection).getByText("Current brokerage split between Primary and Resale Properties."),
  ).toBeInTheDocument();
  expect(screen.queryByText(/\bunits?\b/i)).not.toBeInTheDocument();

  const citySection = screen.getByRole("region", { name: "Inventory by city" });
  expect(within(citySection).getByText("Cairo")).toBeInTheDocument();
  expect(within(citySection).getByText("9")).toBeInTheDocument();
  expect(within(citySection).getByText("Giza")).toBeInTheDocument();

  const dealsTable = screen.getByRole("table", { name: "Recent finalized deals" });
  expect(within(dealsTable).getByText("Penthouse (Resale) · Fifth Settlement, Cairo")).toBeInTheDocument();
  expect(within(dealsTable).getByText("EGP 9,200,000.00")).toBeInTheDocument();
  expect(within(dealsTable).getByText("EGP 414,000.00")).toBeInTheDocument();

  const leaderboard = screen.getByRole("table", { name: "Closing agent leaderboard" });
  expect(within(leaderboard).getByText("Nourhan Adel")).toBeInTheDocument();
  expect(within(leaderboard).getByText("EGP 15,000,000.49")).toBeInTheDocument();
});

it("filters by date range, shows empty range state with Clear filters recovery, and hides leaderboard for brokers", async () => {
  const emptySummary = {
    ...fullSummary,
    deals_summary: {
      deal_count: 0,
      total_final_price: "0.00",
      total_agency_commission: "0.00",
      total_broker_commission: "0.00",
    },
    active_clients_count: 2,
    top_closing_agents: [],
    recent_deals: [],
  };

  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const { pathname, searchParams } = new URL(String(input), "http://localhost");
    if (pathname === "/api/auth/me") return json(broker);
    if (pathname === "/api/dashboard/summary") {
      if (searchParams.get("date_from") === "2099-01-01" && searchParams.get("date_to") === "2099-12-31") {
        return json(emptySummary);
      }
      return json({ ...fullSummary, active_clients_count: 2, top_closing_agents: [] });
    }
    return json({ detail: "Unexpected route" }, 404);
  });

  render(<App />);

  await screen.findByText("EGP 30,200,000.49");
  expect(screen.queryByRole("table", { name: "Closing agent leaderboard" })).not.toBeInTheDocument();
  expect(
    screen.getByText(/leaderboards are visible to Team Leads, Senior Brokers, Branch Managers, and Admins/i),
  ).toBeInTheDocument();
  expect(screen.getByText("Assigned to you")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Deals from date"), { target: { value: "2099-01-01" } });
  fireEvent.change(screen.getByLabelText("Deals to date"), { target: { value: "2099-12-31" } });

  await waitFor(() => {
    expect(screen.getByText("No recent deals match the selected date range.")).toBeInTheDocument();
  });
  expect(screen.getAllByText("EGP 0.00")).toHaveLength(3);
  expect(
    fetchSpy.mock.calls.some(([url]) => String(url) === "/api/dashboard/summary?date_from=2099-01-01&date_to=2099-12-31"),
  ).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  await screen.findByText("EGP 30,200,000.49");
});

it("surfaces API errors from /api/dashboard/summary in the error banner", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const { pathname } = new URL(String(input), "http://localhost");
    if (pathname === "/api/auth/me") return json(manager);
    if (pathname === "/api/dashboard/summary") {
      return json({ detail: "Dashboard query failed." }, 500);
    }
    return json({ detail: "Unexpected route" }, 404);
  });

  render(<App />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Dashboard query failed.");
});

