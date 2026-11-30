import { useId, useState } from "react";
import type { AgentRole } from "./api/auth";
import { canEditCatalog } from "./api/sellers";
import LocationsTab from "./sellers/LocationsTab";
import ProjectsTab from "./sellers/ProjectsTab";
import SellersTab from "./sellers/SellersTab";

type CatalogTab = "sellers" | "projects" | "locations";

const TABS: Array<{ id: CatalogTab; label: string }> = [
  { id: "sellers", label: "Sellers" },
  { id: "projects", label: "Projects" },
  { id: "locations", label: "Locations" },
];

interface SellersWorkspaceProps {
  token: string;
  role: AgentRole;
  onError: (message: string | undefined) => void;
  onSuccess: (message: string) => void;
}

export default function SellersWorkspace({
  token,
  role,
  onError,
  onSuccess,
}: SellersWorkspaceProps) {
  const canEdit = canEditCatalog(role);
  const [activeTab, setActiveTab] = useState<CatalogTab>("sellers");
  const baseId = useId();

  return (
    <section aria-label="Sellers, Projects and Locations catalog" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Catalog sections"
          className="inline-flex rounded-lg border border-slate-200 bg-white p-1"
        >
          {TABS.map((tab) => {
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

      <div
        role="tabpanel"
        id={`${baseId}-panel-${activeTab}`}
        aria-labelledby={`${baseId}-tab-${activeTab}`}
        className="space-y-4"
      >
        {activeTab === "sellers" && (
          <SellersTab token={token} canEdit={canEdit} onError={onError} onSuccess={onSuccess} />
        )}
        {activeTab === "projects" && (
          <ProjectsTab token={token} canEdit={canEdit} onError={onError} onSuccess={onSuccess} />
        )}
        {activeTab === "locations" && (
          <LocationsTab token={token} canEdit={canEdit} onError={onError} onSuccess={onSuccess} />
        )}
      </div>
    </section>
  );
}
