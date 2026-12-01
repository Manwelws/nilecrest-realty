import { useCallback, useId, useState } from "react";
import type { AgentProfile } from "./api/auth";
import {
  createDeal,
  fetchDealLookups,
  fetchDeals,
  type DealCreatePayload,
  type DealRecord,
} from "./api/deals";
import RecordDealModal from "./deals/RecordDealModal";
import { ErrorBanner } from "./Feedback";
import { formatPropertyPrice } from "./properties/propertyFields";
import {
  emptyPage,
  PAGE_LIMIT,
  PaginationBar,
  TableEmptyState,
  useCatalogModal,
  useCatalogQuery,
  WorkspaceTableShell,
} from "./sellers/catalogShared";

interface DealsWorkspaceProps {
  token: string;
  agent: AgentProfile;
  onError: (message: string | undefined) => void;
  onSuccess: (message: string) => void;
}

export default function DealsWorkspace({
  token,
  agent,
  onError,
  onSuccess,
}: DealsWorkspaceProps) {
  const [agentFilter, setAgentFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [lookupError, setLookupError] = useState<string>();
  const modal = useCatalogModal<undefined>(onError);

  const agentSelectId = useId();
  const dateFromId = useId();
  const dateToId = useId();

  const hasFilters = Boolean(agentFilter || dateFrom || dateTo);

  const fetchList = useCallback(
    (signal: AbortSignal) => {
      void revision;
      return fetchDeals(
        token,
        {
          agent_id: agentFilter ? Number(agentFilter) : undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          limit: PAGE_LIMIT,
          offset,
        },
        signal,
      );
    },
    [token, agentFilter, dateFrom, dateTo, offset, revision],
  );

  const fetchLookups = useCallback(
    (signal: AbortSignal) => {
      void revision;
      return fetchDealLookups(token, signal);
    },
    [token, revision],
  );

  const { data, loading } = useCatalogQuery(fetchList, onError);
  const { data: lookups } = useCatalogQuery(fetchLookups, setLookupError);
  const page = data ?? emptyPage<DealRecord>();

  function clearFilters() {
    setAgentFilter("");
    setDateFrom("");
    setDateTo("");
    setOffset(0);
  }

  function handleRecordDeal(payload: DealCreatePayload) {
    void modal.submitForm(
      async () => {
        await createDeal(token, payload);
      },
      "Deal recorded and Property marked as Sold.",
      onSuccess,
      () => setRevision((current) => current + 1),
    );
  }

  return (
    <section aria-label="Finalized deals ledger" className="space-y-4">
      {lookupError && !modal.open && (
        <ErrorBanner message={lookupError} onDismiss={() => setLookupError(undefined)} />
      )}

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="grid flex-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={agentSelectId} className="mb-1.5 block text-sm font-medium text-slate-700">
              Closing agent
            </label>
            <select
              id={agentSelectId}
              className="form-input"
              value={agentFilter}
              onChange={(event) => {
                setAgentFilter(event.target.value);
                setOffset(0);
              }}
            >
              <option value="">All agents</option>
              {(lookups?.agents ?? []).map((candidate) => (
                <option key={candidate.agent_id} value={candidate.agent_id}>
                  {candidate.full_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={dateFromId} className="mb-1.5 block text-sm font-medium text-slate-700">
              From date
            </label>
            <input
              id={dateFromId}
              type="date"
              className="form-input"
              value={dateFrom}
              onChange={(event) => {
                setDateFrom(event.target.value);
                setOffset(0);
              }}
            />
          </div>
          <div>
            <label htmlFor={dateToId} className="mb-1.5 block text-sm font-medium text-slate-700">
              To date
            </label>
            <input
              id={dateToId}
              type="date"
              className="form-input"
              value={dateTo}
              onChange={(event) => {
                setDateTo(event.target.value);
                setOffset(0);
              }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="primary-button"
            onClick={() => modal.openModal()}
          >
            Record Finalized Deal
          </button>
        </div>
      </div>

      <WorkspaceTableShell
        loading={loading}
        empty={
          page.items.length === 0 ? (
            <TableEmptyState
              label="deals"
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
        {page.items.length > 0 && (
          <table className="w-full min-w-[60rem] text-left text-sm">
            <caption className="sr-only">Finalized deals</caption>
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-3 sm:px-5">Deal date</th>
                <th scope="col" className="px-4 py-3">Property</th>
                <th scope="col" className="px-4 py-3">Client</th>
                <th scope="col" className="px-4 py-3">Closing agent</th>
                <th scope="col" className="px-4 py-3">Final price</th>
                <th scope="col" className="px-4 py-3">Agency commission (4.5%)</th>
                <th scope="col" className="px-4 py-3 sm:px-5">Broker commission (0.5%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {page.items.map((deal) => (
                <tr key={deal.deal_id} className="hover:bg-slate-50/70">
                  <td className="whitespace-nowrap px-4 py-3.5 sm:px-5">
                    <p className="font-medium text-slate-900 tabular-nums">{deal.deal_date}</p>
                    <p className="text-xs text-slate-600">Deal #{deal.deal_id}</p>
                  </td>
                  <td className="px-4 py-3.5">
                    <p className="font-medium text-slate-900">{deal.property_title}</p>
                    <p className="text-xs text-slate-600">
                      Property #{deal.property_id} · Listing Agent: {deal.property_agent_name}
                    </p>
                  </td>
                  <td className="px-4 py-3.5">
                    <p className="font-medium text-slate-900">{deal.client_name}</p>
                    <p className="text-xs text-slate-600">Client Agent: {deal.client_agent_name}</p>
                  </td>
                  <td className="px-4 py-3.5">
                    <p className="font-medium text-slate-900">{deal.agent_name}</p>
                    {deal.team_name && <p className="text-xs text-slate-600">{deal.team_name}</p>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-slate-900 tabular-nums">
                    {formatPropertyPrice(deal.final_price)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-slate-800 tabular-nums">
                    {formatPropertyPrice(deal.agency_commission)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-slate-800 tabular-nums sm:px-5">
                    {formatPropertyPrice(deal.broker_commission)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </WorkspaceTableShell>

      {modal.open && (
        <RecordDealModal
          lookups={lookups ?? { sellableProperties: [], clients: [], agents: [] }}
          caller={agent}
          submitting={modal.submitting}
          error={modal.modalError}
          onDismissError={() => modal.setModalError(undefined)}
          onClose={() => {
            if (!modal.submitting) modal.closeModal();
          }}
          onSubmit={handleRecordDeal}
        />
      )}
    </section>
  );
}
