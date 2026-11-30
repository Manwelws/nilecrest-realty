import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import type { AgentRole } from "./api/auth";
import { ApiError } from "./api/client";
import {
  canEditCatalog,
  createLocation,
  createProject,
  createSeller,
  fetchLocations,
  fetchProjects,
  fetchSellers,
  updateLocation,
  updateProject,
  updateSeller,
  type LocationRecord,
  type PaginatedResponse,
  type Project,
  type Seller,
  type SellerType,
} from "./api/sellers";
import ModalDialog from "./ModalDialog";

type CatalogTab = "sellers" | "projects" | "locations";

const PAGE_LIMIT = 50;

const SELLER_TYPE_LABELS: Record<SellerType, string> = {
  developer: "Developer",
  individual: "Individual",
};

interface SellersWorkspaceProps {
  token: string;
  role: AgentRole;
  onError: (message: string | undefined) => void;
  onSuccess: (message: string) => void;
}

type ActiveModal =
  | { kind: "seller"; editing?: Seller }
  | { kind: "project"; editing?: Project }
  | { kind: "location"; editing?: LocationRecord }
  | null;

function formatError(failure: unknown): string {
  return failure instanceof ApiError ? failure.message : "Could not complete the request.";
}

function PaginationBar({
  total,
  limit,
  offset,
  loading,
  onOffsetChange,
}: {
  total: number;
  limit: number;
  offset: number;
  loading: boolean;
  onOffsetChange: (nextOffset: number) => void;
}) {
  if (total <= limit && offset === 0) return null;
  const start = total === 0 ? 0 : offset + 1;
  const end = Math.min(offset + limit, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm text-slate-600 sm:px-5">
      <p>
        Showing <span className="font-medium text-slate-900">{start}</span>–
        <span className="font-medium text-slate-900">{end}</span> of{" "}
        <span className="font-medium text-slate-900">{total}</span>
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="secondary-button"
          disabled={loading || offset === 0}
          onClick={() => onOffsetChange(Math.max(0, offset - limit))}
        >
          Previous
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={loading || offset + limit >= total}
          onClick={() => onOffsetChange(offset + limit)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

function TableEmptyState({
  label,
  hasFilters,
  onClearFilters,
}: {
  label: string;
  hasFilters: boolean;
  onClearFilters: () => void;
}) {
  return (
    <div className="px-5 py-10 text-center">
      <p className="text-sm text-slate-600">
        {hasFilters ? `No ${label} match your filters.` : `No ${label} have been added yet.`}
      </p>
      {hasFilters && (
        <button type="button" className="secondary-button mt-3" onClick={onClearFilters}>
          Clear filters
        </button>
      )}
    </div>
  );
}

function WorkspaceTableShell({
  loading,
  empty,
  pagination,
  children,
}: {
  loading: boolean;
  empty: ReactNode;
  pagination: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {loading ? (
        <div role="status" className="space-y-3 p-6">
          <span className="sr-only">Loading records…</span>
          <div aria-hidden="true" className="h-3 w-2/3 rounded bg-slate-200 motion-safe:animate-pulse" />
          <div aria-hidden="true" className="h-3 w-1/2 rounded bg-slate-200 motion-safe:animate-pulse" />
          <div aria-hidden="true" className="h-3 w-3/4 rounded bg-slate-200 motion-safe:animate-pulse" />
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">{children}</div>
          {empty}
          {pagination}
        </>
      )}
    </div>
  );
}

export default function SellersWorkspace({
  token,
  role,
  onError,
  onSuccess,
}: SellersWorkspaceProps) {
  const canEdit = canEditCatalog(role);
  const [activeTab, setActiveTab] = useState<CatalogTab>("sellers");
  const [refreshTick, setRefreshTick] = useState(0);

  // Sellers filter & pagination state
  const [sellerQ, setSellerQ] = useState("");
  const [sellerType, setSellerType] = useState<SellerType | "">("");
  const [sellerOffset, setSellerOffset] = useState(0);
  const [sellersPage, setSellersPage] = useState<PaginatedResponse<Seller>>({
    items: [],
    total: 0,
    limit: PAGE_LIMIT,
    offset: 0,
  });
  const [sellersLoading, setSellersLoading] = useState(true);

  // Projects filter & pagination state
  const [projectQ, setProjectQ] = useState("");
  const [projectOwnerId, setProjectOwnerId] = useState<string>("");
  const [projectOffset, setProjectOffset] = useState(0);
  const [projectsPage, setProjectsPage] = useState<PaginatedResponse<Project>>({
    items: [],
    total: 0,
    limit: PAGE_LIMIT,
    offset: 0,
  });
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [developerSellers, setDeveloperSellers] = useState<Seller[]>([]);

  // Locations filter & pagination state
  const [locationQ, setLocationQ] = useState("");
  const [locationCity, setLocationCity] = useState("");
  const [locationOffset, setLocationOffset] = useState(0);
  const [locationsPage, setLocationsPage] = useState<PaginatedResponse<LocationRecord>>({
    items: [],
    total: 0,
    limit: PAGE_LIMIT,
    offset: 0,
  });
  const [locationsLoading, setLocationsLoading] = useState(true);
  const [availableCities, setAvailableCities] = useState<string[]>([]);

  // Modal state
  const [modal, setModal] = useState<ActiveModal>(null);
  const [modalError, setModalError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  // Form fields
  const [sellerName, setSellerName] = useState("");
  const [sellerTypeField, setSellerTypeField] = useState<SellerType>("developer");
  const [sellerPhone, setSellerPhone] = useState("");
  const [sellerEmail, setSellerEmail] = useState("");
  const [sellerAddress, setSellerAddress] = useState("");

  const [projectName, setProjectName] = useState("");
  const [projectOwnerField, setProjectOwnerField] = useState("");

  const [locationCityField, setLocationCityField] = useState("");
  const [locationAreaField, setLocationAreaField] = useState("");

  const baseId = useId();

  // Load Sellers tab data
  useEffect(() => {
    if (activeTab !== "sellers") return;
    const controller = new AbortController();
    setSellersLoading(true);
    void fetchSellers(
      token,
      {
        owner_type: sellerType || undefined,
        q: sellerQ.trim() || undefined,
        limit: PAGE_LIMIT,
        offset: sellerOffset,
      },
      controller.signal,
    ).then(
      (page) => {
        if (!controller.signal.aborted) {
          setSellersPage(page);
          setSellersLoading(false);
        }
      },
      (failure) => {
        if (!controller.signal.aborted) {
          setSellersLoading(false);
          onError(formatError(failure));
        }
      },
    );
    return () => controller.abort();
  }, [activeTab, token, sellerType, sellerQ, sellerOffset, refreshTick, onError]);

  // Load Projects tab data + Developer Seller dropdown options
  useEffect(() => {
    if (activeTab !== "projects") return;
    const controller = new AbortController();
    setProjectsLoading(true);
    void Promise.all([
      fetchProjects(
        token,
        {
          owner_id: projectOwnerId ? Number(projectOwnerId) : undefined,
          q: projectQ.trim() || undefined,
          limit: PAGE_LIMIT,
          offset: projectOffset,
        },
        controller.signal,
      ),
      fetchSellers(token, { owner_type: "developer", limit: 200, offset: 0 }, controller.signal),
    ]).then(
      ([projectsResult, developersResult]) => {
        if (!controller.signal.aborted) {
          setProjectsPage(projectsResult);
          setDeveloperSellers(developersResult.items);
          setProjectsLoading(false);
        }
      },
      (failure) => {
        if (!controller.signal.aborted) {
          setProjectsLoading(false);
          onError(formatError(failure));
        }
      },
    );
    return () => controller.abort();
  }, [activeTab, token, projectOwnerId, projectQ, projectOffset, refreshTick, onError]);

  // Load Locations tab data + distinct cities for filter dropdown
  useEffect(() => {
    if (activeTab !== "locations") return;
    const controller = new AbortController();
    setLocationsLoading(true);
    void Promise.all([
      fetchLocations(
        token,
        {
          city: locationCity || undefined,
          q: locationQ.trim() || undefined,
          limit: PAGE_LIMIT,
          offset: locationOffset,
        },
        controller.signal,
      ),
      fetchLocations(token, { limit: 200, offset: 0 }, controller.signal),
    ]).then(
      ([locationsResult, allLocationsResult]) => {
        if (!controller.signal.aborted) {
          setLocationsPage(locationsResult);
          const cities = Array.from(
            new Set(allLocationsResult.items.map((item) => item.city)),
          ).sort((a, b) => a.localeCompare(b));
          setAvailableCities(cities);
          setLocationsLoading(false);
        }
      },
      (failure) => {
        if (!controller.signal.aborted) {
          setLocationsLoading(false);
          onError(formatError(failure));
        }
      },
    );
    return () => controller.abort();
  }, [activeTab, token, locationCity, locationQ, locationOffset, refreshTick, onError]);

  const closeModal = useCallback(() => {
    setModal(null);
    setModalError(undefined);
  }, []);

  function openSellerModal(editing?: Seller) {
    onError(undefined);
    setModalError(undefined);
    setSellerName(editing?.name ?? "");
    setSellerTypeField(editing?.owner_type ?? "developer");
    setSellerPhone(editing?.contact_details.phone ?? "");
    setSellerEmail(editing?.contact_details.email ?? "");
    setSellerAddress(editing?.contact_details.address ?? "");
    setModal({ kind: "seller", editing });
  }

  function openProjectModal(editing?: Project) {
    onError(undefined);
    setModalError(undefined);
    setProjectName(editing?.name ?? "");
    setProjectOwnerField(
      editing ? String(editing.owner_id) : developerSellers[0] ? String(developerSellers[0].owner_id) : "",
    );
    setModal({ kind: "project", editing });
  }

  function openLocationModal(editing?: LocationRecord) {
    onError(undefined);
    setModalError(undefined);
    setLocationCityField(editing?.city ?? "");
    setLocationAreaField(editing?.area ?? "");
    setModal({ kind: "location", editing });
  }

  async function submitSellerForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || modal?.kind !== "seller") return;
    setSubmitting(true);
    setModalError(undefined);
    const trimmedAddress = sellerAddress.trim();
    const payload = {
      name: sellerName.trim(),
      owner_type: sellerTypeField,
      contact_details: {
        phone: sellerPhone.trim(),
        email: sellerEmail.trim(),
        address: trimmedAddress || null,
      },
    };
    try {
      if (modal.editing) {
        await updateSeller(token, modal.editing.owner_id, payload);
        onSuccess("Seller updated.");
      } else {
        await createSeller(token, payload);
        onSuccess("Seller created.");
      }
      closeModal();
      setRefreshTick((tick) => tick + 1);
    } catch (failure) {
      setModalError(formatError(failure));
    } finally {
      setSubmitting(false);
    }
  }

  async function submitProjectForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || modal?.kind !== "project") return;
    setSubmitting(true);
    setModalError(undefined);
    const payload = {
      owner_id: Number(projectOwnerField),
      name: projectName.trim(),
    };
    try {
      if (modal.editing) {
        await updateProject(token, modal.editing.project_id, payload);
        onSuccess("Project updated.");
      } else {
        await createProject(token, payload);
        onSuccess("Project created.");
      }
      closeModal();
      setRefreshTick((tick) => tick + 1);
    } catch (failure) {
      setModalError(formatError(failure));
    } finally {
      setSubmitting(false);
    }
  }

  async function submitLocationForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || modal?.kind !== "location") return;
    setSubmitting(true);
    setModalError(undefined);
    const payload = {
      city: locationCityField.trim(),
      area: locationAreaField.trim(),
    };
    try {
      if (modal.editing) {
        await updateLocation(token, modal.editing.location_id, payload);
        onSuccess("Location updated.");
      } else {
        await createLocation(token, payload);
        onSuccess("Location created.");
      }
      closeModal();
      setRefreshTick((tick) => tick + 1);
    } catch (failure) {
      setModalError(formatError(failure));
    } finally {
      setSubmitting(false);
    }
  }

  const tabs: Array<{ id: CatalogTab; label: string }> = [
    { id: "sellers", label: "Sellers" },
    { id: "projects", label: "Projects" },
    { id: "locations", label: "Locations" },
  ];

  const hasSellerFilters = Boolean(sellerQ.trim() || sellerType);
  const hasProjectFilters = Boolean(projectQ.trim() || projectOwnerId);
  const hasLocationFilters = Boolean(locationQ.trim() || locationCity);

  return (
    <section aria-label="Sellers, Projects and Locations catalog" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Catalog sections" className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`${baseId}-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`${baseId}-panel-${tab.id}`}
                onClick={() => {
                  onError(undefined);
                  setActiveTab(tab.id);
                }}
                className={`rounded-md px-3.5 py-2 text-sm font-medium transition-colors ${
                  selected
                    ? "bg-teal-700 text-white"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {!canEdit && (
          <span className="rounded-md border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700">
            Read-only access
          </span>
        )}
      </div>

      {activeTab === "sellers" && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-sellers`}
          aria-labelledby={`${baseId}-tab-sellers`}
          className="space-y-4"
        >
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
              <div>
                <label htmlFor={`${baseId}-seller-q`} className="mb-1 block text-xs font-medium text-slate-700">
                  Search Sellers
                </label>
                <input
                  id={`${baseId}-seller-q`}
                  type="search"
                  placeholder="Name, phone, email, address…"
                  value={sellerQ}
                  onChange={(event) => {
                    setSellerQ(event.target.value);
                    setSellerOffset(0);
                  }}
                  className="form-input"
                />
              </div>
              <div>
                <label htmlFor={`${baseId}-seller-type`} className="mb-1 block text-xs font-medium text-slate-700">
                  Filter by Seller Type
                </label>
                <select
                  id={`${baseId}-seller-type`}
                  value={sellerType}
                  onChange={(event) => {
                    setSellerType(event.target.value as SellerType | "");
                    setSellerOffset(0);
                  }}
                  className="form-input"
                >
                  <option value="">All types</option>
                  <option value="developer">Developer</option>
                  <option value="individual">Individual</option>
                </select>
              </div>
            </div>
            {canEdit && (
              <button type="button" className="primary-button shrink-0" onClick={() => openSellerModal()}>
                Add Seller
              </button>
            )}
          </div>

          <WorkspaceTableShell
            loading={sellersLoading}
            empty={
              sellersPage.items.length === 0 ? (
                <TableEmptyState
                  label="sellers"
                  hasFilters={hasSellerFilters}
                  onClearFilters={() => {
                    setSellerQ("");
                    setSellerType("");
                    setSellerOffset(0);
                  }}
                />
              ) : null
            }
            pagination={
              <PaginationBar
                total={sellersPage.total}
                limit={sellersPage.limit}
                offset={sellersPage.offset}
                loading={sellersLoading}
                onOffsetChange={setSellerOffset}
              />
            }
          >
            {sellersPage.items.length > 0 && (
              <table className="w-full min-w-[42rem] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-3">Seller Name</th>
                    <th scope="col" className="px-4 py-3">Seller Type</th>
                    <th scope="col" className="px-4 py-3">Phone</th>
                    <th scope="col" className="px-4 py-3">Email</th>
                    <th scope="col" className="px-4 py-3">Address</th>
                    {canEdit && <th scope="col" className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sellersPage.items.map((seller) => (
                    <tr key={seller.owner_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900">{seller.name}</td>
                      <td className="px-4 py-3">
                        <span className="role-badge">{SELLER_TYPE_LABELS[seller.owner_type]}</span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{seller.contact_details.phone}</td>
                      <td className="px-4 py-3 text-slate-700">{seller.contact_details.email}</td>
                      <td className="px-4 py-3 text-slate-600">{seller.contact_details.address ?? "—"}</td>
                      {canEdit && (
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            aria-label={`Edit ${seller.name}`}
                            className="secondary-button"
                            onClick={() => openSellerModal(seller)}
                          >
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </WorkspaceTableShell>
        </div>
      )}

      {activeTab === "projects" && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-projects`}
          aria-labelledby={`${baseId}-tab-projects`}
          className="space-y-4"
        >
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
              <div>
                <label htmlFor={`${baseId}-project-q`} className="mb-1 block text-xs font-medium text-slate-700">
                  Search Projects
                </label>
                <input
                  id={`${baseId}-project-q`}
                  type="search"
                  placeholder="Project or Developer name…"
                  value={projectQ}
                  onChange={(event) => {
                    setProjectQ(event.target.value);
                    setProjectOffset(0);
                  }}
                  className="form-input"
                />
              </div>
              <div>
                <label htmlFor={`${baseId}-project-owner`} className="mb-1 block text-xs font-medium text-slate-700">
                  Filter by Developer Seller
                </label>
                <select
                  id={`${baseId}-project-owner`}
                  value={projectOwnerId}
                  onChange={(event) => {
                    setProjectOwnerId(event.target.value);
                    setProjectOffset(0);
                  }}
                  className="form-input"
                >
                  <option value="">All developer sellers</option>
                  {developerSellers.map((seller) => (
                    <option key={seller.owner_id} value={seller.owner_id}>
                      {seller.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {canEdit && (
              <button
                type="button"
                className="primary-button shrink-0"
                disabled={developerSellers.length === 0}
                onClick={() => openProjectModal()}
              >
                Add Project
              </button>
            )}
          </div>

          <WorkspaceTableShell
            loading={projectsLoading}
            empty={
              projectsPage.items.length === 0 ? (
                <TableEmptyState
                  label="projects"
                  hasFilters={hasProjectFilters}
                  onClearFilters={() => {
                    setProjectQ("");
                    setProjectOwnerId("");
                    setProjectOffset(0);
                  }}
                />
              ) : null
            }
            pagination={
              <PaginationBar
                total={projectsPage.total}
                limit={projectsPage.limit}
                offset={projectsPage.offset}
                loading={projectsLoading}
                onOffsetChange={setProjectOffset}
              />
            }
          >
            {projectsPage.items.length > 0 && (
              <table className="w-full min-w-[32rem] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-3">Project Name</th>
                    <th scope="col" className="px-4 py-3">Developer Seller</th>
                    {canEdit && <th scope="col" className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {projectsPage.items.map((project) => (
                    <tr key={project.project_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900">{project.name}</td>
                      <td className="px-4 py-3 text-slate-700">{project.owner_name}</td>
                      {canEdit && (
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            aria-label={`Edit ${project.name}`}
                            className="secondary-button"
                            onClick={() => openProjectModal(project)}
                          >
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </WorkspaceTableShell>
        </div>
      )}

      {activeTab === "locations" && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-locations`}
          aria-labelledby={`${baseId}-tab-locations`}
          className="space-y-4"
        >
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
              <div>
                <label htmlFor={`${baseId}-location-q`} className="mb-1 block text-xs font-medium text-slate-700">
                  Search Locations
                </label>
                <input
                  id={`${baseId}-location-q`}
                  type="search"
                  placeholder="City or Area…"
                  value={locationQ}
                  onChange={(event) => {
                    setLocationQ(event.target.value);
                    setLocationOffset(0);
                  }}
                  className="form-input"
                />
              </div>
              <div>
                <label htmlFor={`${baseId}-location-city`} className="mb-1 block text-xs font-medium text-slate-700">
                  Filter by City
                </label>
                <select
                  id={`${baseId}-location-city`}
                  value={locationCity}
                  onChange={(event) => {
                    setLocationCity(event.target.value);
                    setLocationOffset(0);
                  }}
                  className="form-input"
                >
                  <option value="">All cities</option>
                  {availableCities.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {canEdit && (
              <button type="button" className="primary-button shrink-0" onClick={() => openLocationModal()}>
                Add Location
              </button>
            )}
          </div>

          <WorkspaceTableShell
            loading={locationsLoading}
            empty={
              locationsPage.items.length === 0 ? (
                <TableEmptyState
                  label="locations"
                  hasFilters={hasLocationFilters}
                  onClearFilters={() => {
                    setLocationQ("");
                    setLocationCity("");
                    setLocationOffset(0);
                  }}
                />
              ) : null
            }
            pagination={
              <PaginationBar
                total={locationsPage.total}
                limit={locationsPage.limit}
                offset={locationsPage.offset}
                loading={locationsLoading}
                onOffsetChange={setLocationOffset}
              />
            }
          >
            {locationsPage.items.length > 0 && (
              <table className="w-full min-w-[28rem] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-3">City</th>
                    <th scope="col" className="px-4 py-3">Area</th>
                    {canEdit && <th scope="col" className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {locationsPage.items.map((loc) => (
                    <tr key={loc.location_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900">{loc.city}</td>
                      <td className="px-4 py-3 text-slate-700">{loc.area}</td>
                      {canEdit && (
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            aria-label={`Edit ${loc.city} - ${loc.area}`}
                            className="secondary-button"
                            onClick={() => openLocationModal(loc)}
                          >
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </WorkspaceTableShell>
        </div>
      )}

      <ModalDialog
        open={modal?.kind === "seller"}
        title={modal?.kind === "seller" && modal.editing ? "Edit Seller" : "Add Seller"}
        error={modalError}
        onDismissError={() => setModalError(undefined)}
        onClose={closeModal}
      >
        <form onSubmit={submitSellerForm} className="space-y-4">
          <div>
            <label htmlFor={`${baseId}-seller-name`} className="mb-1.5 block text-sm font-medium">
              Seller Name
            </label>
            <input
              id={`${baseId}-seller-name`}
              type="text"
              required
              maxLength={180}
              value={sellerName}
              onChange={(event) => setSellerName(event.target.value)}
              className="form-input"
            />
          </div>
          <div>
            <label htmlFor={`${baseId}-seller-type-input`} className="mb-1.5 block text-sm font-medium">
              Seller Type
            </label>
            <select
              id={`${baseId}-seller-type-input`}
              value={sellerTypeField}
              onChange={(event) => setSellerTypeField(event.target.value as SellerType)}
              className="form-input"
            >
              <option value="developer">Developer</option>
              <option value="individual">Individual</option>
            </select>
          </div>
          <div>
            <label htmlFor={`${baseId}-seller-phone`} className="mb-1.5 block text-sm font-medium">
              Phone
            </label>
            <input
              id={`${baseId}-seller-phone`}
              type="tel"
              required
              placeholder="01012345678 or +201012345678"
              value={sellerPhone}
              onChange={(event) => setSellerPhone(event.target.value)}
              className="form-input"
            />
            <p className="mt-1 text-xs text-slate-500">
              Local Egyptian numbers starting with 01... automatically normalize to +201...
            </p>
          </div>
          <div>
            <label htmlFor={`${baseId}-seller-email`} className="mb-1.5 block text-sm font-medium">
              Email
            </label>
            <input
              id={`${baseId}-seller-email`}
              type="email"
              required
              value={sellerEmail}
              onChange={(event) => setSellerEmail(event.target.value)}
              className="form-input"
            />
          </div>
          <div>
            <label htmlFor={`${baseId}-seller-address`} className="mb-1.5 block text-sm font-medium">
              Address (optional)
            </label>
            <input
              id={`${baseId}-seller-address`}
              type="text"
              value={sellerAddress}
              onChange={(event) => setSellerAddress(event.target.value)}
              className="form-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="secondary-button" disabled={submitting} onClick={closeModal}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={submitting}>
              {submitting ? "Saving…" : "Save Seller"}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={modal?.kind === "project"}
        title={modal?.kind === "project" && modal.editing ? "Edit Project" : "Add Project"}
        error={modalError}
        onDismissError={() => setModalError(undefined)}
        onClose={closeModal}
      >
        <form onSubmit={submitProjectForm} className="space-y-4">
          <div>
            <label htmlFor={`${baseId}-project-name`} className="mb-1.5 block text-sm font-medium">
              Project Name
            </label>
            <input
              id={`${baseId}-project-name`}
              type="text"
              required
              maxLength={180}
              value={projectName}
              onChange={(event) => setProjectName(event.target.value)}
              className="form-input"
            />
          </div>
          <div>
            <label htmlFor={`${baseId}-project-owner-input`} className="mb-1.5 block text-sm font-medium">
              Developer Seller
            </label>
            <select
              id={`${baseId}-project-owner-input`}
              required
              value={projectOwnerField}
              onChange={(event) => setProjectOwnerField(event.target.value)}
              className="form-input"
            >
              {developerSellers.map((seller) => (
                <option key={seller.owner_id} value={seller.owner_id}>
                  {seller.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="secondary-button" disabled={submitting} onClick={closeModal}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={submitting || !projectOwnerField}>
              {submitting ? "Saving…" : "Save Project"}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={modal?.kind === "location"}
        title={modal?.kind === "location" && modal.editing ? "Edit Location" : "Add Location"}
        error={modalError}
        onDismissError={() => setModalError(undefined)}
        onClose={closeModal}
      >
        <form onSubmit={submitLocationForm} className="space-y-4">
          <div>
            <label htmlFor={`${baseId}-location-city-input`} className="mb-1.5 block text-sm font-medium">
              City
            </label>
            <input
              id={`${baseId}-location-city-input`}
              type="text"
              required
              maxLength={100}
              value={locationCityField}
              onChange={(event) => setLocationCityField(event.target.value)}
              className="form-input"
            />
          </div>
          <div>
            <label htmlFor={`${baseId}-location-area-input`} className="mb-1.5 block text-sm font-medium">
              Area
            </label>
            <input
              id={`${baseId}-location-area-input`}
              type="text"
              required
              maxLength={120}
              value={locationAreaField}
              onChange={(event) => setLocationAreaField(event.target.value)}
              className="form-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="secondary-button" disabled={submitting} onClick={closeModal}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={submitting}>
              {submitting ? "Saving…" : "Save Location"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </section>
  );
}
