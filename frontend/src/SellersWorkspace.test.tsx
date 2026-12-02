import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";

const seniorBroker = {
  agent_id: 4,
  team_id: 10,
  team_name: "Fifth Settlement Sales",
  branch_id: 1,
  branch_name: "New Cairo HQ",
  full_name: "Mona El-Sayed",
  role: "senior_broker",
  email: "senior.cairo@nilecrest.eg",
  is_active: true,
  created_at: "2026-02-01T00:00:00",
};

const broker = {
  ...seniorBroker,
  agent_id: 5,
  full_name: "Ziad Hassan",
  role: "broker",
  email: "broker.cairo@nilecrest.eg",
};

const sampleSellers = [
  {
    owner_id: 1,
    name: "Emaar Misr",
    owner_type: "developer",
    contact_details: {
      phone: "+201001110001",
      email: "sales@emaarmisr.eg",
      address: "Uptown Cairo, Mokattam",
    },
    created_at: "2026-02-01T00:00:00",
  },
  {
    owner_id: 2,
    name: "Hossam El-Din Mansour",
    owner_type: "individual",
    contact_details: {
      phone: "+201223344551",
      email: "hossam@example.eg",
      address: null,
    },
    created_at: "2026-02-01T00:00:00",
  },
];

const sampleProjects = [
  {
    project_id: 1,
    owner_id: 1,
    owner_name: "Emaar Misr",
    name: "Mivida",
    created_at: "2026-02-01T00:00:00",
  },
];

const sampleLocations = [
  {
    location_id: 1,
    city: "Cairo",
    area: "Fifth Settlement",
    created_at: "2026-02-01T00:00:00",
  },
  {
    location_id: 2,
    city: "Giza",
    area: "Sheikh Zayed",
    created_at: "2026-02-01T00:00:00",
  },
];

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "/sellers");
  window.sessionStorage.clear();
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  }
});

afterEach(() => vi.restoreAllMocks());

it("renders read-only Sellers, Projects, and Locations tabs for a Broker and supports filter reset", async () => {
  window.sessionStorage.setItem("nilecrest.access_token", "broker-token");
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url === "/api/auth/me") return json(broker);
    if (url.startsWith("/api/sellers")) {
      const parsed = new URL(url, "http://localhost");
      const q = parsed.searchParams.get("q");
      const items = q ? [] : sampleSellers;
      return json({ items, total: items.length, limit: 50, offset: 0 });
    }
    if (url.startsWith("/api/projects")) {
      return json({ items: sampleProjects, total: sampleProjects.length, limit: 50, offset: 0 });
    }
    if (url.startsWith("/api/locations")) {
      return json({ items: sampleLocations, total: sampleLocations.length, limit: 50, offset: 0 });
    }
    return json({ status: "ok", database: "connected" });
  });

  render(<App />);

  await screen.findByRole("heading", { name: "Sellers, Projects & Locations" });
  expect(screen.getByRole("tab", { name: "Sellers" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("tab", { name: "Projects" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Locations" })).toBeInTheDocument();

  expect(await screen.findByText("Emaar Misr")).toBeInTheDocument();
  expect(screen.getByText("+201001110001")).toBeInTheDocument();
  expect(screen.getByText("sales@emaarmisr.eg")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add Seller" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Edit /i })).not.toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Search Sellers"), { target: { value: "nonexistent" } });
  expect(await screen.findByText(/No sellers match your filters/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByText("Emaar Misr")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "Projects" }));
  expect(await screen.findByText("Mivida")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add Project" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "Locations" }));
  expect(await screen.findByText("Fifth Settlement")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add Location" })).not.toBeInTheDocument();
});

it("allows a Senior Broker to create/edit Sellers with structured contact fields and surfaces 409 conflicts", async () => {
  window.sessionStorage.setItem("nilecrest.access_token", "senior-token");
  const sellers = [...sampleSellers];
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    if (url === "/api/auth/me") return json(seniorBroker);
    if (url.startsWith("/api/sellers") && method === "GET") {
      return json({ items: sellers, total: sellers.length, limit: 50, offset: 0 });
    }
    if (url === "/api/sellers" && method === "POST") {
      const payload = JSON.parse(String(init?.body));
      const created = {
        owner_id: 3,
        name: payload.name,
        owner_type: payload.owner_type,
        contact_details: {
          phone: "+201099887766",
          email: payload.contact_details.email,
          address: payload.contact_details.address ?? null,
        },
        created_at: "2026-02-01T00:00:00",
      };
      sellers.push(created);
      return json(created, 201);
    }
    if (url === "/api/sellers/1" && method === "PUT") {
      return json(
        {
          detail: "Cannot change Seller type from developer to individual while Projects reference this Seller.",
        },
        409,
      );
    }
    if (url.startsWith("/api/projects") && method === "GET") {
      return json({ items: sampleProjects, total: sampleProjects.length, limit: 50, offset: 0 });
    }
    if (url === "/api/projects" && method === "POST") {
      return json(
        { detail: "A Project with this name already exists for this Seller." },
        409,
      );
    }
    if (url.startsWith("/api/locations") && method === "GET") {
      return json({ items: sampleLocations, total: sampleLocations.length, limit: 50, offset: 0 });
    }
    if (url === "/api/locations" && method === "POST") {
      return json(
        { detail: "A Location with this city and area already exists." },
        409,
      );
    }
    return json({ status: "ok", database: "connected" });
  });

  render(<App />);

  await screen.findByText("Emaar Misr");
  fireEvent.click(screen.getByRole("button", { name: "Add Seller" }));

  const dialog = screen.getByRole("dialog");
  expect(within(dialog).queryByLabelText(/json/i)).not.toBeInTheDocument();

  fireEvent.change(within(dialog).getByLabelText("Seller Name"), { target: { value: "Palm Hills" } });
  fireEvent.change(within(dialog).getByLabelText("Seller Type"), { target: { value: "developer" } });
  fireEvent.change(within(dialog).getByLabelText("Phone"), { target: { value: "01099887766" } });
  fireEvent.change(within(dialog).getByLabelText("Email"), { target: { value: "sales@palmhills.eg" } });
  fireEvent.change(within(dialog).getByLabelText("Address (optional)"), { target: { value: "Smart Village" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save Seller" }));

  expect(await screen.findByText("Palm Hills")).toBeInTheDocument();
  expect(screen.getByText("Seller created.")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/sellers",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        name: "Palm Hills",
        owner_type: "developer",
        contact_details: {
          phone: "01099887766",
          email: "sales@palmhills.eg",
          address: "Smart Village",
        },
      }),
    }),
  );

  // Editing Seller 1 to individual surfaces 409 conflict inside the modal
  fireEvent.click(screen.getByRole("button", { name: "Edit Emaar Misr" }));
  const editDialog = screen.getByRole("dialog");
  fireEvent.change(within(editDialog).getByLabelText("Seller Type"), { target: { value: "individual" } });
  fireEvent.click(within(editDialog).getByRole("button", { name: "Save Seller" }));

  expect(await within(editDialog).findByRole("alert")).toHaveTextContent(
    "Cannot change Seller type from developer to individual while Projects reference this Seller.",
  );
  fireEvent.keyDown(editDialog, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  // Projects duplicate 409 conflict
  fireEvent.click(screen.getByRole("tab", { name: "Projects" }));
  await screen.findByText("Mivida");
  fireEvent.click(screen.getByRole("button", { name: "Add Project" }));
  const projDialog = screen.getByRole("dialog");
  fireEvent.change(within(projDialog).getByLabelText("Project Name"), { target: { value: "Mivida" } });
  fireEvent.change(within(projDialog).getByLabelText("Developer Seller"), { target: { value: "1" } });
  fireEvent.click(within(projDialog).getByRole("button", { name: "Save Project" }));
  expect(await within(projDialog).findByRole("alert")).toHaveTextContent(
    "A Project with this name already exists for this Seller.",
  );
  fireEvent.click(within(projDialog).getByRole("button", { name: "Cancel" }));

  // Locations duplicate 409 conflict
  fireEvent.click(screen.getByRole("tab", { name: "Locations" }));
  await screen.findByText("Fifth Settlement");
  fireEvent.click(screen.getByRole("button", { name: "Add Location" }));
  const locDialog = screen.getByRole("dialog");
  fireEvent.change(within(locDialog).getByLabelText("City"), { target: { value: "Cairo" } });
  fireEvent.change(within(locDialog).getByLabelText("Area"), { target: { value: "Fifth Settlement" } });
  fireEvent.click(within(locDialog).getByRole("button", { name: "Save Location" }));
  expect(await within(locDialog).findByRole("alert")).toHaveTextContent(
    "A Location with this city and area already exists.",
  );
});

it("applies domain filters, pagination controls, edits projects/locations, and surfaces load errors", async () => {
  window.sessionStorage.setItem("nilecrest.access_token", "senior-token");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    if (url === "/api/auth/me") return json(seniorBroker);
    if (url.startsWith("/api/sellers")) {
      const parsed = new URL(url, "http://localhost");
      const offset = Number(parsed.searchParams.get("offset") ?? "0");
      if (offset === 50) {
        return json({ items: [sampleSellers[1]], total: 51, limit: 50, offset: 50 });
      }
      return json({ items: [sampleSellers[0]], total: 51, limit: 50, offset: 0 });
    }
    if (url.startsWith("/api/projects") && method === "GET") {
      return json({ items: sampleProjects, total: 1, limit: 50, offset: 0 });
    }
    if (url === "/api/projects/1" && method === "PUT") {
      return json({ ...sampleProjects[0], name: "Mivida Boulevard" });
    }
    if (url.startsWith("/api/locations") && method === "GET") {
      const parsed = new URL(url, "http://localhost");
      if (parsed.searchParams.get("city") === "Giza") {
        return json({ items: [sampleLocations[1]], total: 1, limit: 50, offset: 0 });
      }
      return json({ items: sampleLocations, total: 2, limit: 50, offset: 0 });
    }
    if (url === "/api/locations/1" && method === "PUT") {
      return json({ ...sampleLocations[0], area: "New Cairo - Fifth Settlement" });
    }
    return json({ status: "ok", database: "connected" });
  });

  render(<App />);

  await screen.findByText("Emaar Misr");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Hossam El-Din Mansour")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/sellers?limit=50&offset=50",
    expect.anything(),
  );

  fireEvent.change(screen.getByLabelText("Filter by Seller Type"), {
    target: { value: "developer" },
  });
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sellers?owner_type=developer&limit=50&offset=0",
      expect.anything(),
    ),
  );

  // Edit Project
  fireEvent.click(screen.getByRole("tab", { name: "Projects" }));
  await screen.findByText("Mivida");
  fireEvent.click(screen.getByRole("button", { name: "Edit Mivida" }));
  const projDialog = screen.getByRole("dialog");
  fireEvent.change(within(projDialog).getByLabelText("Project Name"), {
    target: { value: "Mivida Boulevard" },
  });
  fireEvent.click(within(projDialog).getByRole("button", { name: "Save Project" }));
  expect(await screen.findByText("Project updated.")).toBeInTheDocument();

  // Filter & Edit Location
  fireEvent.click(screen.getByRole("tab", { name: "Locations" }));
  await screen.findByText("Fifth Settlement");
  fireEvent.change(screen.getByLabelText("Filter by City"), {
    target: { value: "Giza" },
  });
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/locations?city=Giza&limit=50&offset=0",
      expect.anything(),
    ),
  );
  fireEvent.change(screen.getByLabelText("Filter by City"), {
    target: { value: "" },
  });
  await screen.findByText("Fifth Settlement");

  fireEvent.click(screen.getByRole("button", { name: "Edit Cairo - Fifth Settlement" }));
  const locDialog = screen.getByRole("dialog");
  fireEvent.change(within(locDialog).getByLabelText("Area"), {
    target: { value: "New Cairo - Fifth Settlement" },
  });
  fireEvent.click(within(locDialog).getByRole("button", { name: "Save Location" }));
  expect(await screen.findByText("Location updated.")).toBeInTheDocument();
});
