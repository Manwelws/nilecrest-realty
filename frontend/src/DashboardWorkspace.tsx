import { useCallback, useId, useState } from "react";
import type { AgentProfile, AgentRole } from "./api/auth";
import { fetchDashboardSummary, type DashboardSummary } from "./api/dashboard";
import { formatPropertyPrice } from "./properties/propertyFields";
import { useCatalogQuery } from "./sellers/catalogShared";

interface DashboardWorkspaceProps {
  token: string;
  agent: AgentProfile;
  onError: (message: string | undefined) => void;
}

const scopeDescriptions: Record<AgentRole, string> = {
  broker: "Personal Deals & Clients · Brokerage-wide property inventory",
  team_lead: "Team Deals, Clients & leaderboard · Brokerage-wide property inventory",
  senior_broker: "Brokerage-wide Deals, Commissions, Clients & Leaderboard",
  branch_manager: "Brokerage-wide Deals, Commissions, Clients & Leaderboard",
  admin: "Brokerage-wide Deals, Commissions, Clients & Leaderboard",
};

function KpiCard({
  label,
  value,
  hint,
  emphasis = false,
}: {
  label: string;
  value: string | number;
  hint?: string;
  emphasis?: boolean;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</p>
      <p
        className={`mt-2 tabular-nums tracking-tight ${
          emphasis
            ? "text-xl font-bold text-teal-900 sm:text-2xl"
            : "text-2xl font-bold text-slate-900"
        }`}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-slate-600">{hint}</p>}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div role="status" className="space-y-4">
      <span className="sr-only">Loading dashboard analytics…</span>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="rounded-xl border border-slate-200 bg-white p-5">
            <div aria-hidden="true" className="h-3 w-1/2 rounded bg-slate-200 motion-safe:animate-pulse" />
            <div aria-hidden="true" className="mt-3 h-7 w-2/3 rounded bg-slate-200 motion-safe:animate-pulse" />
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div aria-hidden="true" className="h-3 w-1/3 rounded bg-slate-200 motion-safe:animate-pulse" />
        <div aria-hidden="true" className="mt-3 h-3 w-2/3 rounded bg-slate-200 motion-safe:animate-pulse" />
      </div>
    </div>
  );
}

export default function DashboardWorkspace({ token, agent, onError }: DashboardWorkspaceProps) {
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const dateFromId = useId();
  const dateToId = useId();

  const hasDateFilter = Boolean(dateFrom || dateTo);

  const fetchSummary = useCallback(
    (signal: AbortSignal) => {
      return fetchDashboardSummary(
        token,
        {
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
        },
        signal,
      );
    },
    [token, dateFrom, dateTo],
  );

  const { data: summary, loading } = useCatalogQuery<DashboardSummary>(fetchSummary, onError);

  function updateDateFrom(value: string) {
    onError(undefined);
    setDateFrom(value);
  }

  function updateDateTo(value: string) {
    onError(undefined);
    setDateTo(value);
  }

  function clearDateFilters() {
    onError(undefined);
    setDateFrom("");
    setDateTo("");
  }

  const totalInventory = summary
    ? summary.inventory_by_status.available +
      summary.inventory_by_status.reserved +
      summary.inventory_by_status.sold +
      summary.inventory_by_status.off_market
    : 0;

  return (
    <section aria-label="Brokerage dashboard" className="space-y-6">
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">Analytics scope</p>
          <p className="mt-1 text-sm text-slate-700">{scopeDescriptions[agent.role]}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor={dateFromId} className="mb-1.5 block text-sm font-medium text-slate-700">
              Deals from date
            </label>
            <input
              id={dateFromId}
              type="date"
              className="form-input"
              value={dateFrom}
              onChange={(event) => updateDateFrom(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor={dateToId} className="mb-1.5 block text-sm font-medium text-slate-700">
              Deals to date
            </label>
            <input
              id={dateToId}
              type="date"
              className="form-input"
              value={dateTo}
              onChange={(event) => updateDateTo(event.target.value)}
            />
          </div>
          {hasDateFilter && (
            <button type="button" className="secondary-button" onClick={clearDateFilters}>
              Clear dates
            </button>
          )}
        </div>
      </div>

      {loading && !summary ? (
        <DashboardSkeleton />
      ) : summary ? (
        <>
          <section aria-label="Inventory by status" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Available Properties"
              value={summary.inventory_by_status.available}
              hint={`${totalInventory} total listings`}
            />
            <KpiCard
              label="Reserved Properties"
              value={summary.inventory_by_status.reserved}
              hint="Active buyer holds"
            />
            <KpiCard
              label="Sold Properties"
              value={summary.inventory_by_status.sold}
              hint="Finalized deals"
            />
            <KpiCard
              label="Off-Market Properties"
              value={summary.inventory_by_status.off_market}
              hint="Paused inventory"
            />
          </section>

          <section aria-label="Deals and client KPIs" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Total Deal Volume"
              value={formatPropertyPrice(summary.deals_summary.total_final_price)}
              hint={`${summary.deals_summary.deal_count} finalized ${
                summary.deals_summary.deal_count === 1 ? "deal" : "deals"
              }`}
              emphasis
            />
            <KpiCard
              label="Agency Commission (4.5%)"
              value={formatPropertyPrice(summary.deals_summary.total_agency_commission)}
              hint="Brokerage share"
              emphasis
            />
            <KpiCard
              label="Broker Commission (0.5%)"
              value={formatPropertyPrice(summary.deals_summary.total_broker_commission)}
              hint="Closing Agent share"
              emphasis
            />
            <KpiCard
              label="Active Clients"
              value={summary.active_clients_count}
              hint={agent.role === "broker" ? "Assigned to you" : agent.role === "team_lead" ? "Your team" : "All brokerage"}
            />
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section
              aria-label="Inventory by category"
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h2 className="text-base font-semibold text-slate-900">Inventory by Category</h2>
              <p className="mt-1 text-xs text-slate-600">
                Current brokerage split between Primary launches and Resale units.
              </p>
              <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Primary Properties
                  </dt>
                  <dd className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                    {summary.inventory_by_category.primary}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Resale Properties
                  </dt>
                  <dd className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                    {summary.inventory_by_category.resale}
                  </dd>
                </div>
              </dl>
            </section>

            <section
              aria-label="Inventory by city"
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h2 className="text-base font-semibold text-slate-900">Inventory by City</h2>
              <p className="mt-1 text-xs text-slate-600">
                Active and historical property listings grouped by normalized city.
              </p>
              {summary.inventory_by_city.length === 0 ? (
                <p className="mt-4 text-sm text-slate-600">No properties have been listed yet.</p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-200">
                  {summary.inventory_by_city.map((entry) => (
                    <li key={entry.city} className="flex items-center justify-between py-2.5 text-sm">
                      <span className="font-medium text-slate-900">{entry.city}</span>
                      <span className="rounded-full bg-teal-50 px-2.5 py-0.5 font-semibold tabular-nums text-teal-900">
                        {entry.count}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section
            aria-label="Closing agent leaderboard"
            className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">Closing Agent Leaderboard</h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Ranked by finalized sales volume for the selected date range.
              </p>
            </div>
            {agent.role === "broker" ? (
              <p className="px-5 py-6 text-sm text-slate-600">
                Team and brokerage Closing Agent leaderboards are visible to Team Leads, Senior Brokers, Branch Managers, and Admins.
              </p>
            ) : summary.top_closing_agents.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <p className="text-sm text-slate-600">
                  {hasDateFilter
                    ? "No closed deals match the selected date range."
                    : "No finalized deals recorded yet."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] text-left text-sm">
                  <caption className="sr-only">Closing agent leaderboard</caption>
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th scope="col" className="px-5 py-3">Rank</th>
                      <th scope="col" className="px-4 py-3">Closing agent</th>
                      <th scope="col" className="px-4 py-3">Deals closed</th>
                      <th scope="col" className="px-4 py-3">Sales volume</th>
                      <th scope="col" className="px-5 py-3">Broker commission (0.5%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {summary.top_closing_agents.map((leader, idx) => (
                      <tr key={leader.agent_id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-5 py-3 font-semibold tabular-nums text-slate-700">
                          #{idx + 1}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">{leader.full_name}</td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-800">
                          {leader.deal_count}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums text-slate-900">
                          {formatPropertyPrice(leader.total_final_price)}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 tabular-nums text-slate-800">
                          {formatPropertyPrice(leader.total_broker_commission)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section
            aria-label="Recent finalized deals"
            className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">Recent Finalized Deals</h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Up to 10 most recent finalized deals within your scope.
              </p>
            </div>
            {summary.recent_deals.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <p className="text-sm text-slate-600">
                  {hasDateFilter
                    ? "No recent deals match the selected date range."
                    : "No finalized deals recorded yet."}
                </p>
                {hasDateFilter && (
                  <button type="button" className="secondary-button mt-3" onClick={clearDateFilters}>
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[56rem] text-left text-sm">
                  <caption className="sr-only">Recent finalized deals</caption>
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th scope="col" className="px-5 py-3">Deal date</th>
                      <th scope="col" className="px-4 py-3">Property</th>
                      <th scope="col" className="px-4 py-3">Client</th>
                      <th scope="col" className="px-4 py-3">Closing agent</th>
                      <th scope="col" className="px-4 py-3">Final price</th>
                      <th scope="col" className="px-4 py-3">Agency (4.5%)</th>
                      <th scope="col" className="px-5 py-3">Broker (0.5%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {summary.recent_deals.map((deal) => (
                      <tr key={deal.deal_id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-5 py-3 tabular-nums">
                          <p className="font-medium text-slate-900">{deal.deal_date}</p>
                          <p className="text-xs text-slate-600">Deal #{deal.deal_id}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{deal.property_title}</p>
                          <p className="text-xs text-slate-600">Listing Agent: {deal.property_agent_name}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{deal.client_name}</p>
                          <p className="text-xs text-slate-600">Client Agent: {deal.client_agent_name}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{deal.agent_name}</p>
                          {deal.team_name && <p className="text-xs text-slate-600">{deal.team_name}</p>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums text-slate-900">
                          {formatPropertyPrice(deal.final_price)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-800">
                          {formatPropertyPrice(deal.agency_commission)}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 tabular-nums text-slate-800">
                          {formatPropertyPrice(deal.broker_commission)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </section>
  );
}
