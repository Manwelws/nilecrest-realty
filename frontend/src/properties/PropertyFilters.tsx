import {
  finishingLevels,
  propertyCategories,
  propertyStatuses,
  propertyTypes,
  type PropertyLookups,
} from "../api/properties";
import { FieldInput, FieldSelect, labelOptions } from "./propertyFields";

export type PropertyFilters = Partial<Record<
  "q" | "status" | "category" | "type" | "finishing_level"
  | "location_id" | "project_id" | "owner_id" | "agent_id" | "team_id"
  | "min_price" | "max_price" | "min_area" | "max_area",
  string
>>;

interface PropertyFilterProps {
  values: PropertyFilters;
  sorting: string;
  lookups?: PropertyLookups;
  onFilter: (name: keyof PropertyFilters, value: string) => void;
  onSort: (sort: string) => void;
  onClear: () => void;
  onAdd: () => void;
  hasFilters: boolean;
}

const sortOptions = [
  { value: "created_at.desc", label: "Newest listings" },
  { value: "created_at.asc", label: "Oldest listings" },
  { value: "price.asc", label: "Price, low to high" },
  { value: "price.desc", label: "Price, high to low" },
  { value: "area_sqm.asc", label: "Area, small to large" },
  { value: "area_sqm.desc", label: "Area, large to small" },
  { value: "last_updated.desc", label: "Recently updated" },
  { value: "delivery_date.asc", label: "Earliest delivery" },
];

export default function PropertyFilterBar({
  values, sorting, lookups, onFilter, onSort, onClear, onAdd, hasFilters,
}: PropertyFilterProps) {
  function binding(name: keyof PropertyFilters) {
    return { value: values[name] ?? "", onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onFilter(name, event.target.value) };
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <FieldInput
            label="Search properties"
            type="search"
            placeholder="City, area, project, seller, agent, or view"
            maxLength={255}
            {...binding("q")}
          />
        </div>
        <FieldSelect label="Status" options={labelOptions(propertyStatuses)} placeholder="All statuses" {...binding("status")} />
        <button type="button" className="primary-button shrink-0" onClick={onAdd}>Add Property</button>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FieldSelect label="Category" options={labelOptions(propertyCategories)} placeholder="All categories" {...binding("category")} />
        <FieldSelect label="Type" options={labelOptions(propertyTypes)} placeholder="All types" {...binding("type")} />
        <FieldSelect label="Finishing level" options={labelOptions(finishingLevels)} placeholder="All finishing levels" {...binding("finishing_level")} />
        <FieldSelect label="Sort by" options={sortOptions} value={sorting} onChange={(event) => onSort(event.target.value)} />
      </div>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-t border-slate-200 pt-3">
        <details className="min-w-0 flex-1">
          <summary className="w-fit cursor-pointer py-1 text-sm font-semibold text-teal-800">More filters</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <FieldSelect label="Location" options={lookups?.locations.map(({ location_id, area, city }) => ({ value: location_id, label: `${area}, ${city}` })) ?? []} placeholder="All locations" {...binding("location_id")} />
            <FieldSelect label="Project" options={lookups?.projects.map(({ project_id, name, owner_name }) => ({ value: project_id, label: `${name} · ${owner_name}` })) ?? []} placeholder="All projects" {...binding("project_id")} />
            <FieldSelect label="Seller" options={lookups?.sellers.map(({ owner_id, name }) => ({ value: owner_id, label: name })) ?? []} placeholder="All sellers" {...binding("owner_id")} />
            <FieldSelect label="Agent" options={lookups?.agents.map(({ agent_id, full_name }) => ({ value: agent_id, label: full_name })) ?? []} placeholder="All agents" {...binding("agent_id")} />
            <FieldSelect label="Team" options={lookups?.teams.map(({ team_id, name }) => ({ value: team_id, label: name })) ?? []} placeholder="All teams" {...binding("team_id")} />
            <FieldInput label="Minimum price (EGP)" type="number" min="0" step="0.01" {...binding("min_price")} />
            <FieldInput label="Maximum price (EGP)" type="number" min="0" step="0.01" {...binding("max_price")} />
            <FieldInput label="Minimum area (m²)" type="number" min="0" step="0.01" {...binding("min_area")} />
            <FieldInput label="Maximum area (m²)" type="number" min="0" step="0.01" {...binding("max_area")} />
          </div>
        </details>
        {hasFilters && (
          <button type="button" className="secondary-button" onClick={onClear}>Reset filters</button>
        )}
      </div>
    </div>
  );
}
