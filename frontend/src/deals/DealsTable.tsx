import type { DealRecord } from "../api/deals";
import { formatPropertyPrice } from "../properties/propertyFields";

interface DealsTableProps {
  deals: DealRecord[];
  caption?: string;
}

export default function DealsTable({ deals, caption = "Finalized deals" }: DealsTableProps) {
  return (
    <table className="w-full min-w-[60rem] text-left text-sm">
      <caption className="sr-only">{caption}</caption>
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
        {deals.map((deal) => (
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
  );
}
