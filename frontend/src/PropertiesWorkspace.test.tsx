import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";

const agent = {
  agent_id: 5,
  team_id: 10,
  team_name: "Fifth Settlement Sales",
  branch_id: 1,
  branch_name: "New Cairo HQ",
  full_name: "Ziad Hassan",
  role: "team_lead",
  email: "agent@nilecrest.eg",
  is_active: true,
  created_at: "2026-02-01T00:00:00",
};

const property = {
  property_id: 102,
  type: "villa",
  category: "primary",
  area_sqm: "225.50",
  price: "987654321.49",
  view: "Park",
  finishing_level: "fully_finished",
  status: "available",
  delivery_date: "2027-05-01",
  created_at: "2026-02-01T00:00:00",
  last_updated: "2026-02-01T00:00:00",
  location_id: 1,
  city: "Cairo",
  area: "Fifth Settlement",
  owner_id: 10,
  owner_name: "Nile Development",
  owner_type: "developer",
  project_id: 1,
  project_name: "Villette",
  agent_id: 5,
  agent_name: "Ziad Hassan",
  team_id: 10,
  team_name: "Fifth Settlement Sales",
  can_edit: true,
};

const sold = {
  ...property,
  property_id: 103,
  project_name: "Mivida",
  status: "sold",
  can_edit: false,
};

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
}

function page(items: unknown[]) {
  return { items, total: items.length, limit: 50, offset: 0 };
}

function mockApi(writes?: (path: string, init: RequestInit) => Response) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init = {}) => {
    const { pathname, searchParams } = new URL(String(input), "http://localhost");
    if (init.method && init.method !== "GET" && writes) return writes(pathname, init);
    switch (pathname) {
      case "/api/auth/me":
        return json(agent);
      case "/api/properties":
        return json(page(searchParams.get("status") === "sold" ? [sold] : [property, sold]));
      case "/api/properties/103":
        return json({
          ...sold,
          deal: {
            deal_id: 15,
            deal_date: "2026-07-17",
            final_price: "987654321.49",
            closing_agent_id: 7,
            closing_agent_name: "Salma Abdo",
            client_id: 23,
            client_name: "Omar Fathy",
          },
        });
      case "/api/projects":
        return json(page([{ project_id: 1, owner_id: 10, owner_name: "Nile Development", name: "Villette" }]));
      case "/api/sellers":
        return json(page([
          { owner_id: 10, name: "Nile Development", owner_type: "developer" },
          { owner_id: 11, name: "Farida Salem", owner_type: "individual" },
        ]));
      case "/api/locations":
        return json(page([{ location_id: 1, city: "Cairo", area: "Fifth Settlement" }]));
      case "/api/agents":
        return json([
          agent,
          { ...agent, agent_id: 6, full_name: "Mona El-Sayed" },
          { ...agent, agent_id: 7, full_name: "West Cairo Agent", team_id: 20 },
          { ...agent, agent_id: 8, full_name: "Former Agent", is_active: false },
        ]);
      case "/api/teams":
        return json([{ team_id: 10, name: "Fifth Settlement Sales" }]);
      default:
        return json({ detail: `Unhandled ${pathname}` }, 404);
    }
  });
}

beforeEach(() => {
  window.sessionStorage.setItem("nilecrest.access_token", "test-token");
  window.history.replaceState(null, "", "/properties");
});

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

it("renders the Properties ledger and filters by status", async () => {
  const fetchSpy = mockApi();
  render(<App />);
  const rows = await screen.findAllByRole("row");
  expect(rows).toHaveLength(3);
  expect(within(rows[1]).getByText("EGP 987,654,321.49")).toBeInTheDocument();
  expect(within(rows[1]).getByText("225.50 m²")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Status"), { target: { value: "sold" } });
  await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(2));
  expect(fetchSpy.mock.calls.some(([url]) => String(url).includes("status=sold"))).toBe(true);
  expect(within(screen.getByRole("table")).getByText("Sold — Locked")).toBeInTheDocument();
});

it("locks the Primary Seller to its Project and submits precise price and area strings", async () => {
  const writes = vi.fn((_path: string, _init: RequestInit) => json(property, 201));
  mockApi(writes);
  render(<App />);
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Add Property" }));
  const form = within(await screen.findByRole("dialog", { name: "Add Property" }));
  fireEvent.change(form.getByLabelText("Category"), { target: { value: "primary" } });
  const projectSelect = form.getByLabelText("Project *");
  expect(projectSelect).toBeRequired();
  expect(form.getByLabelText("Delivery date *")).toBeRequired();

  fireEvent.change(projectSelect, { target: { value: "1" } });
  expect(form.getByLabelText("Seller")).toBeDisabled();
  expect(form.getByLabelText("Seller")).toHaveDisplayValue("Nile Development");

  fireEvent.change(form.getByLabelText("Type"), { target: { value: "villa" } });
  fireEvent.change(form.getByLabelText("Location"), { target: { value: "1" } });
  fireEvent.change(form.getByLabelText("Price (EGP)"), { target: { value: "987654321.49" } });
  fireEvent.change(form.getByLabelText("Area (m²)"), { target: { value: "225.50" } });
  fireEvent.change(form.getByLabelText("Delivery date *"), { target: { value: "2027-05-01" } });
  fireEvent.click(form.getByRole("button", { name: "Create Property" }));

  await screen.findByText("Property created.");
  const [path, request] = writes.mock.calls[0];
  expect([path, request.method]).toEqual(["/api/properties", "POST"]);
  expect(JSON.parse(String(request.body))).toMatchObject({
    category: "primary",
    owner_id: 10,
    project_id: 1,
    delivery_date: "2027-05-01",
    area_sqm: "225.50",
    price: "987654321.49",
  });
});

it("reserves a non-sold Property, offers scoped Agent reassignment, and keeps a sold Property locked", async () => {
  const writes = vi.fn((path: string, _init: RequestInit) => (
    json(path.endsWith("/status") ? { ...property, status: "reserved" } : { ...property, agent_id: 6 })
  ));
  mockApi(writes);
  render(<App />);
  const propertyRow = (await screen.findByRole("button", { name: "Villa · Primary, Property #102" })).closest("tr")!;
  fireEvent.click(within(propertyRow).getByRole("button", { name: "Reserve" }));
  await screen.findByText("Property status updated.");
  expect(JSON.parse(String(writes.mock.calls[0][1].body))).toEqual({ status: "reserved" });

  fireEvent.click(await screen.findByRole("button", { name: "Reassign" }));
  const reassign = within(await screen.findByRole("dialog", { name: "Reassign Agent" }));
  expect(reassign.getByRole("option", { name: "Mona El-Sayed" })).toBeInTheDocument();
  expect(reassign.queryByRole("option", { name: "West Cairo Agent" })).not.toBeInTheDocument();
  expect(reassign.queryByRole("option", { name: "Former Agent" })).not.toBeInTheDocument();
  fireEvent.change(reassign.getByLabelText("Agent"), { target: { value: "6" } });
  fireEvent.click(reassign.getByRole("button", { name: "Reassign" }));
  await screen.findByText("Property reassigned.");
  expect(JSON.parse(String(writes.mock.calls[1][1].body))).toEqual({ agent_id: 6 });

  const viewSold = await screen.findByRole("button", { name: "Villa · Primary, Property #103" });
  const soldRow = within(viewSold.closest("tr")!);
  expect(soldRow.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  expect(soldRow.queryByRole("button", { name: "Reserve" })).not.toBeInTheDocument();
  expect(soldRow.queryByRole("button", { name: "Reassign" })).not.toBeInTheDocument();
  fireEvent.click(viewSold);
  const details = within(await screen.findByRole("dialog", { name: "Property #103" }));
  expect(await details.findByText(/Create a new Property listing for a resale/)).toBeInTheDocument();
  expect(details.getByText("Salma Abdo")).toBeInTheDocument();
});

it("clears projectId when switching category from primary back to resale", async () => {
  const writes = vi.fn((_path: string, _init: RequestInit) => json({ ...property, category: "resale", project_id: null }, 201));
  mockApi(writes);
  render(<App />);
  await screen.findByRole("table");

  fireEvent.click(screen.getByRole("button", { name: "Add Property" }));
  const form = within(await screen.findByRole("dialog", { name: "Add Property" }));

  fireEvent.change(form.getByLabelText("Category"), { target: { value: "primary" } });
  fireEvent.change(form.getByLabelText("Project *"), { target: { value: "1" } });
  expect(form.getByLabelText("Project *")).toHaveValue("1");

  fireEvent.change(form.getByLabelText("Category"), { target: { value: "resale" } });
  const projectSelect = form.getByLabelText("Project") as HTMLSelectElement;
  expect(projectSelect).toHaveValue("");

  fireEvent.change(form.getByLabelText("Type"), { target: { value: "villa" } });
  fireEvent.change(form.getByLabelText("Seller"), { target: { value: "11" } });
  fireEvent.change(form.getByLabelText("Location"), { target: { value: "1" } });
  fireEvent.change(form.getByLabelText("Price (EGP)"), { target: { value: "7500000.00" } });
  fireEvent.change(form.getByLabelText("Area (m²)"), { target: { value: "300.50" } });
  fireEvent.click(form.getByRole("button", { name: "Create Property" }));

  await screen.findByText("Property created.");
  expect(JSON.parse(String(writes.mock.calls[0][1].body))).toMatchObject({
    category: "resale",
    project_id: null,
    owner_id: 11,
  });
});
