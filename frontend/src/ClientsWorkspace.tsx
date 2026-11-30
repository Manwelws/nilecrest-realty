import { useCallback, useId, useState } from "react";
import type { AgentProfile } from "./api/auth";
import {
  clientTypeLabels,
  createClient,
  fetchClients,
  reassignClient,
  updateClient,
  type ClientPayload,
  type ClientRecord,
  type ClientType,
} from "./api/clients";
import {
  ClientDetailModal,
  ClientFormModal,
  ReassignClientModal,
} from "./clients/ClientModals";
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

interface ClientsWorkspaceProps {
  token: string;
  agent: AgentProfile;
  onError: (message: string | undefined) => void;
  onSuccess: (message: string) => void;
}

const TYPE_CHIPS: Array<{ value: ClientType; label: string }> = [
  { value: "end_user", label: "End User" },
  { value: "investor", label: "Investor" },
  { value: "corporate", label: "Corporate" },
];

export default function ClientsWorkspace({
  token,
  agent,
  onError,
  onSuccess,
}: ClientsWorkspaceProps) {
  const [search, setSearch] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [typeFilter, setTypeFilter] = useState<ClientType | "">("");
  const [offset, setOffset] = useState(0);
  const [reloadTick, setReloadTick] = useState(0);

  const [detailClientId, setDetailClientId] = useState<number>();
  const [reassignTarget, setReassignTarget] = useState<ClientRecord>();
  const [reassignError, setReassignError] = useState<string>();
  const [reassigning, setReassigning] = useState(false);

  const searchId = useId();
  const hasFilters = Boolean(search.trim() || onlyMine || typeFilter);
  const formModal = useCatalogModal<ClientRecord>(onError);

  const canReassignClient = (client: ClientRecord) => {
    if (agent.role === "branch_manager" || agent.role === "admin") return true;
    return agent.role === "team_lead" && client.can_edit;
  };

  const fetchList = useCallback(
    (signal: AbortSignal) => {
      void reloadTick;
      return fetchClients(
        token,
        {
          q: search.trim() || undefined,
          agent_id: onlyMine ? agent.agent_id : undefined,
          type: typeFilter || undefined,
          limit: PAGE_LIMIT,
          offset,
        },
        signal,
      );
    },
    [token, search, onlyMine, typeFilter, agent.agent_id, offset, reloadTick],
  );

  const { data, loading } = useCatalogQuery(fetchList, onError);
  const page = data ?? emptyPage<ClientRecord>();

  function clearFilters() {
    setSearch("");
    setOnlyMine(false);
    setTypeFilter("");
    setOffset(0);
  }

  function handleSaveClient(payload: ClientPayload) {
    const editing = formModal.editing;
    void formModal.submitForm(
      async () => {
        if (editing) {
          await updateClient(token, editing.client_id, payload);
        } else {
          await createClient(token, payload);
        }
      },
      editing ? "Client updated." : "Client created.",
      onSuccess,
      () => setReloadTick((n) => n + 1),
    );
  }

  async function handleConfirmReassign(targetAgentId: number) {
    if (!reassignTarget || reassigning) return;
    setReassigning(true);
    setReassignError(undefined);
    try {
      await reassignClient(token, reassignTarget.client_id, targetAgentId);
      onSuccess("Client reassigned.");
      setReassignTarget(undefined);
      setReloadTick((n) => n + 1);
    } catch (failure) {
      setReassignError(formatCatalogError(failure));
    } finally {
      setReassigning(false);
    }
  }

  return (
    <section aria-label="Clients directory" className="space-y-4">
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex-1 sm:max-w-md">
            <label htmlFor={searchId} className="mb-1.5 block text-sm font-medium text-slate-700">
              Search clients
            </label>
            <input
              id={searchId}
              type="search"
              className="form-input"
              placeholder="Search by name, email, 01..., or +201..."
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setOffset(0);
              }}
            />
          </div>
          <button
            type="button"
            className="primary-button shrink-0"
            onClick={() => formModal.openModal()}
          >
            Add Client
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Quick filters">
          <button
            type="button"
            aria-pressed={!onlyMine && !typeFilter}
            onClick={clearFilters}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              !onlyMine && !typeFilter
                ? "border-teal-700 bg-teal-700 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            All Clients
          </button>
          <button
            type="button"
            aria-pressed={onlyMine}
            onClick={() => {
              setOnlyMine((prev) => !prev);
              setOffset(0);
            }}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              onlyMine
                ? "border-teal-700 bg-teal-700 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            My Clients
          </button>
          {TYPE_CHIPS.map((chip) => {
            const active = typeFilter === chip.value;
            return (
              <button
                key={chip.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setTypeFilter(active ? "" : chip.value);
                  setOffset(0);
                }}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "border-teal-700 bg-teal-700 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      <WorkspaceTableShell
        loading={loading}
        empty={
          page.items.length === 0 ? (
            <TableEmptyState
              label="clients"
              hasFilters={hasFilters}
              onClearFilters={clearFilters}
            />
          ) : null
        }
        pagination={
          <PaginationBar
            total={page.total}
            limit={page.limit}
            offset={page.offset}
            loading={loading}
            onOffsetChange={setOffset}
          />
        }
      >
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <tr>
              <th scope="col" className="px-4 py-3 sm:px-5">Client</th>
              <th scope="col" className="px-4 py-3">Phone</th>
              <th scope="col" className="px-4 py-3">Email</th>
              <th scope="col" className="px-4 py-3">Type</th>
              <th scope="col" className="px-4 py-3">Assigned Agent</th>
              <th scope="col" className="px-4 py-3 text-right sm:px-5">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 bg-white">
            {page.items.map((client) => (
              <tr key={client.client_id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3.5 font-medium text-slate-900 sm:px-5">
                  <button
                    type="button"
                    onClick={() => setDetailClientId(client.client_id)}
                    className="text-left font-medium text-teal-800 underline-offset-2 hover:underline focus-visible:outline"
                  >
                    {client.name}
                  </button>
                </td>
                <td className="px-4 py-3.5 font-mono text-xs text-slate-700">
                  {client.phone}
                </td>
                <td className="px-4 py-3.5 text-slate-700">
                  {client.email ?? "—"}
                </td>
                <td className="px-4 py-3.5 text-slate-700">
                  {clientTypeLabels[client.type]}
                </td>
                <td className="px-4 py-3.5 text-slate-700">
                  <div>{client.agent_name}</div>
                  {client.team_name && (
                    <div className="text-xs text-slate-500">{client.team_name}</div>
                  )}
                </td>
                <td className="px-4 py-3.5 text-right sm:px-5">
                  <div className="inline-flex items-center justify-end gap-2">
                    {client.can_edit ? (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => formModal.openModal(client)}
                      >
                        Edit
                      </button>
                    ) : (
                      <span className="rounded-md border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                        Read-Only
                      </span>
                    )}
                    {canReassignClient(client) && (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => {
                          setReassignError(undefined);
                          setReassignTarget(client);
                        }}
                      >
                        Reassign
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </WorkspaceTableShell>

      <ClientFormModal
        open={formModal.open}
        editing={formModal.editing}
        token={token}
        agent={agent}
        submitting={formModal.submitting}
        error={formModal.modalError}
        onDismissError={() => formModal.setModalError(undefined)}
        onClose={formModal.closeModal}
        onSubmit={handleSaveClient}
      />

      <ReassignClientModal
        client={reassignTarget}
        token={token}
        caller={agent}
        submitting={reassigning}
        error={reassignError}
        onDismissError={() => setReassignError(undefined)}
        onClose={() => setReassignTarget(undefined)}
        onConfirm={handleConfirmReassign}
      />

      <ClientDetailModal
        clientId={detailClientId}
        token={token}
        onClose={() => setDetailClientId(undefined)}
      />
    </section>
  );
}
