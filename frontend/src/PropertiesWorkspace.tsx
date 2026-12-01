import { useCallback, useState } from "react";
import type { AgentProfile } from "./api/auth";
import { ErrorBanner } from "./Feedback";
import ModalDialog from "./ModalDialog";
import {
  changePropertyStatus,
  fetchProperties,
  fetchPropertyLookups,
  propertyCategories,
  propertyStatuses,
  propertyTypes,
  reassignProperty,
  saveProperty,
  type EditableStatus,
  type PropertyPayload,
  type PropertyRecord,
} from "./api/properties";
import PropertyFilterBar, { type PropertyFilters } from "./properties/PropertyFilters";
import { PropertyDetailModal, PropertyFormModal, ReassignPropertyModal } from "./properties/PropertyModals";
import { formatPropertyPrice, statusActions } from "./properties/propertyFields";
import {
  emptyPage,
  formatCatalogError,
  PAGE_LIMIT,
  PaginationBar,
  TableEmptyState,
  useCatalogModal,
  useCatalogQuery,
  WorkspaceTableShell,
} from "./sellers/catalogShared";

interface PropertiesWorkspaceProps {
  token: string;
  agent: AgentProfile;
  onError: (message: string | undefined) => void;
  onSuccess: (message: string) => void;
}

const statusStyles = {
  available: "bg-teal-100 text-teal-950",
  reserved: "bg-amber-100 text-amber-950",
  off_market: "bg-slate-100 text-slate-700",
  sold: "bg-slate-200 text-slate-900",
};

export default function PropertiesWorkspace({ token, agent, onError, onSuccess }: PropertiesWorkspaceProps) {
  const [filters, setFilters] = useState<PropertyFilters>({});
  const [sorting, setSorting] = useState("created_at.desc");
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [detailId, setDetailId] = useState<number>();
  const [lookupRevision, setLookupRevision] = useState(0);
  const [lookupError, setLookupError] = useState<string>();
  const [statusPending, setStatusPending] = useState(false);
  const form = useCatalogModal<PropertyRecord>(onError);
  const assignment = useCatalogModal<PropertyRecord>(onError);

  function refreshList() {
    setRevision((current) => current + 1);
  }

  const fetchList = useCallback((signal: AbortSignal) => {
    void revision;
    const [sort_by, sort_dir] = sorting.split(".");
    return fetchProperties(token, { ...filters, sort_by, sort_dir, limit: PAGE_LIMIT, offset }, signal);
  }, [token, filters, sorting, offset, revision]);

  const fetchLookups = useCallback((signal: AbortSignal) => {
    void lookupRevision;
    return fetchPropertyLookups(token, signal);
  }, [token, lookupRevision]);
  const { data: lookups, loading: loadingLookups } = useCatalogQuery(fetchLookups, setLookupError);
  const { data, loading } = useCatalogQuery(fetchList, onError);
  const page = data ?? emptyPage<PropertyRecord>();
  const hasFilters = Object.values(filters).some((value) => value.trim() !== "");
  const canAssign = agent.role === "admin" || agent.role === "branch_manager" || agent.role === "team_lead";
  const agentOptions = (lookups?.agents ?? []).filter((candidate) =>
    candidate.is_active && (
      candidate.agent_id === agent.agent_id ||
      (canAssign && (agent.role !== "team_lead" || candidate.team_id === agent.team_id))
    ),
  );

  function openPropertyForm(record?: PropertyRecord) {
    form.openModal(record);
  }

  function submitProperty(payload: PropertyPayload) {
    void form.submitForm(
      async () => {
        await saveProperty(token, form.editing?.property_id, payload);
      },
      form.editing ? "Property updated." : "Property created.",
      onSuccess,
      refreshList,
    );
  }

  function submitReassignment(agentId: number) {
    const record = assignment.editing;
    if (!record) return;
    void assignment.submitForm(
      async () => {
        await reassignProperty(token, record.property_id, agentId);
      },
      "Property reassigned.",
      onSuccess,
      refreshList,
    );
  }

  async function updateStatus(record: PropertyRecord, status: EditableStatus) {
    if (statusPending) return;
    setStatusPending(true);
    onError(undefined);
    try {
      await changePropertyStatus(token, record.property_id, status);
      onSuccess("Property status updated.");
    } catch (error) {
      onError(formatCatalogError(error));
    } finally {
      setStatusPending(false);
      refreshList();
    }
  }

  function clearFilters() {
    setFilters({});
    setOffset(0);
  }

  return (
    <section aria-label="Property inventory" className="space-y-4">
      {lookupError && !form.open && !assignment.open && (
        <ErrorBanner message={lookupError} onDismiss={() => setLookupError(undefined)} />
      )}
      <PropertyFilterBar
        values={filters}
        sorting={sorting}
        lookups={lookups}
        hasFilters={hasFilters}
        onFilter={(name, value) => {
          setFilters((current) => ({ ...current, [name]: value }));
          setOffset(0);
        }}
        onSort={(value) => {
          setSorting(value);
          setOffset(0);
        }}
        onClear={clearFilters}
        onAdd={() => openPropertyForm()}
      />
      <WorkspaceTableShell
        loading={loading}
        empty={page.items.length === 0 && (
          <TableEmptyState label="properties" hasFilters={hasFilters} onClearFilters={clearFilters} />
        )}
        pagination={(
          <PaginationBar {...page} loading={loading} onOffsetChange={setOffset} />
        )}
      >
        {page.items.length > 0 && (
          <table className="w-full min-w-[56rem] text-left text-sm">
            <caption className="sr-only">Property listings</caption>
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-3">Property</th>
                <th scope="col" className="px-4 py-3">Location</th>
                <th scope="col" className="px-4 py-3">Price and area</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Agent</th>
                <th scope="col" className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {page.items.map((record) => (
                <tr key={record.property_id}>
                  <th scope="row" className="px-4 py-3 font-normal">
                    <button
                      type="button"
                      aria-label={`${propertyTypes[record.type]} · ${propertyCategories[record.category]}, Property #${record.property_id}`}
                      className="text-left font-semibold text-teal-800 underline-offset-2 hover:underline"
                      onClick={() => setDetailId(record.property_id)}
                    >
                      {propertyTypes[record.type]} · {propertyCategories[record.category]}
                    </button>
                    <p className="text-slate-600">{record.project_name ?? record.owner_name}</p>
                  </th>
                  <td className="px-4 py-3">
                    <p className="font-medium">{record.area}</p>
                    <p className="text-slate-600">{record.city}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                    <p className="font-medium">{formatPropertyPrice(record.price)}</p>
                    <p className="text-slate-600">{record.area_sqm} m²</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold ${statusStyles[record.status]}`}>
                      {propertyStatuses[record.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium">{record.agent_name}</p>
                    {record.team_name && <p className="text-slate-600">{record.team_name}</p>}
                  </td>
                  <td className="px-4 py-3">
                    {record.can_edit && record.status !== "sold" ? (
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" className="secondary-button" onClick={() => openPropertyForm(record)}>
                          Edit
                        </button>
                        {statusActions[record.status].map(({ label, value }) => (
                          <button
                            key={value}
                            type="button"
                            className="secondary-button"
                            disabled={statusPending}
                            onClick={() => void updateStatus(record, value)}
                          >
                            {label}
                          </button>
                        ))}
                        {canAssign && (
                          <button type="button" className="secondary-button" onClick={() => assignment.openModal(record)}>
                            Reassign
                          </button>
                        )}
                      </div>
                    ) : record.status !== "sold" ? (
                      <span className="text-xs font-medium text-slate-600">Read-only</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </WorkspaceTableShell>
      {detailId !== undefined && <PropertyDetailModal token={token} id={detailId} onClose={() => setDetailId(undefined)} />}
      {form.open && lookups && (
        <PropertyFormModal
          record={form.editing}
          lookups={lookups}
          agentOptions={agentOptions}
          caller={agent}
          submitting={form.submitting}
          error={form.modalError}
          onDismissError={() => form.setModalError(undefined)}
          onClose={() => {
            if (!form.submitting) form.closeModal();
          }}
          onSubmit={submitProperty}
        />
      )}
      {assignment.open && assignment.editing && lookups && (
        <ReassignPropertyModal
          record={assignment.editing}
          agents={agentOptions}
          submitting={assignment.submitting}
          error={assignment.modalError}
          onDismissError={() => assignment.setModalError(undefined)}
          onClose={() => {
            if (!assignment.submitting) assignment.closeModal();
          }}
          onSubmit={submitReassignment}
        />
      )}
      {!lookups && (form.open || assignment.open) && (
        <ModalDialog
          open
          title={assignment.open ? "Reassign Agent" : form.editing ? "Edit Property" : "Add Property"}
          error={lookupError}
          onDismissError={() => setLookupError(undefined)}
          onClose={assignment.open ? assignment.closeModal : form.closeModal}
        >
          {loadingLookups ? (
            <p role="status" className="text-sm text-slate-700">Loading Property options…</p>
          ) : (
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setLookupError(undefined);
                setLookupRevision((current) => current + 1);
              }}
            >
              Retry loading Property options
            </button>
          )}
        </ModalDialog>
      )}
    </section>
  );
}
