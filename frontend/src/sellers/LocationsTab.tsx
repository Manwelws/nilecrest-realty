import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import {
  createLocation,
  fetchLocations,
  updateLocation,
  type LocationPayload,
  type LocationRecord,
} from "../api/sellers";
import ModalDialog from "../ModalDialog";
import {
  CatalogFilterBar,
  CatalogModalFooter,
  emptyPage,
  PAGE_LIMIT,
  PaginationBar,
  TableEmptyState,
  useCatalogModal,
  useCatalogQuery,
  WorkspaceTableShell,
} from "./catalogShared";

interface LocationsTabProps {
  token: string;
  canEdit: boolean;
  onError: (message: string | undefined) => void;
  onSuccess: (message: string) => void;
}

function LocationFormModal({
  open,
  editing,
  error,
  submitting,
  onDismissError,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editing?: LocationRecord;
  error?: string;
  submitting: boolean;
  onDismissError: () => void;
  onClose: () => void;
  onSubmit: (payload: LocationPayload) => void;
}) {
  const formId = useId();
  const [city, setCity] = useState("");
  const [area, setArea] = useState("");

  useEffect(() => {
    if (!open) return;
    setCity(editing?.city ?? "");
    setArea(editing?.area ?? "");
  }, [open, editing]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit({
      city: city.trim(),
      area: area.trim(),
    });
  }

  return (
    <ModalDialog
      open={open}
      title={editing ? "Edit Location" : "Add Location"}
      error={error}
      onDismissError={onDismissError}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={`${formId}-location-city`} className="mb-1.5 block text-sm font-medium">
            City
          </label>
          <input
            id={`${formId}-location-city`}
            type="text"
            required
            maxLength={100}
            value={city}
            onChange={(event) => setCity(event.target.value)}
            className="form-input"
          />
        </div>
        <div>
          <label htmlFor={`${formId}-location-area`} className="mb-1.5 block text-sm font-medium">
            Area
          </label>
          <input
            id={`${formId}-location-area`}
            type="text"
            required
            maxLength={120}
            value={area}
            onChange={(event) => setArea(event.target.value)}
            className="form-input"
          />
        </div>
        <CatalogModalFooter submitting={submitting} saveLabel="Save Location" onClose={onClose} />
      </form>
    </ModalDialog>
  );
}

export default function LocationsTab({ token, canEdit, onError, onSuccess }: LocationsTabProps) {
  const filterId = useId();
  const [query, setQuery] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);
  const modal = useCatalogModal<LocationRecord>(onError);

  const loadLocations = useCallback(
    async (signal: AbortSignal) => {
      const [locations, allLocations] = await Promise.all([
        fetchLocations(
          token,
          {
            city: cityFilter || undefined,
            q: query.trim() || undefined,
            limit: PAGE_LIMIT,
            offset,
          },
          signal,
        ),
        fetchLocations(token, { limit: 200, offset: 0 }, signal),
      ]);
      const cities = Array.from(new Set(allLocations.items.map((item) => item.city))).sort((a, b) =>
        a.localeCompare(b),
      );
      return { locations, cities };
    },
    [token, cityFilter, query, offset, refreshTick],
  );

  const { data, loading } = useCatalogQuery(loadLocations, onError);
  const page = data?.locations ?? emptyPage<LocationRecord>();
  const availableCities = data?.cities ?? [];
  const hasFilters = Boolean(query.trim() || cityFilter);

  return (
    <>
      <CatalogFilterBar
        filters={
          <>
            <div>
              <label htmlFor={`${filterId}-location-q`} className="mb-1 block text-xs font-medium text-slate-700">
                Search Locations
              </label>
              <input
                id={`${filterId}-location-q`}
                type="search"
                placeholder="City or Area…"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setOffset(0);
                }}
                className="form-input"
              />
            </div>
            <div>
              <label htmlFor={`${filterId}-location-city`} className="mb-1 block text-xs font-medium text-slate-700">
                Filter by City
              </label>
              <select
                id={`${filterId}-location-city`}
                value={cityFilter}
                onChange={(event) => {
                  setCityFilter(event.target.value);
                  setOffset(0);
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
          </>
        }
        addAction={
          canEdit && (
            <button type="button" className="primary-button shrink-0" onClick={() => modal.openModal()}>
              Add Location
            </button>
          )
        }
      />

      <WorkspaceTableShell
        loading={loading}
        empty={
          page.items.length === 0 ? (
            <TableEmptyState
              label="locations"
              hasFilters={hasFilters}
              onClearFilters={() => {
                setQuery("");
                setCityFilter("");
                setOffset(0);
              }}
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
          <table className="w-full min-w-[28rem] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-3">City</th>
                <th scope="col" className="px-4 py-3">Area</th>
                {canEdit && <th scope="col" className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {page.items.map((loc) => (
                <tr key={loc.location_id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-900">{loc.city}</td>
                  <td className="px-4 py-3 text-slate-700">{loc.area}</td>
                  {canEdit && (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        aria-label={`Edit ${loc.city} - ${loc.area}`}
                        className="secondary-button"
                        onClick={() => modal.openModal(loc)}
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

      <LocationFormModal
        open={modal.open}
        editing={modal.editing}
        error={modal.modalError}
        submitting={modal.submitting}
        onDismissError={() => modal.setModalError(undefined)}
        onClose={modal.closeModal}
        onSubmit={(payload) => {
          const editing = modal.editing;
          void modal.submitForm(
            async () => {
              if (editing) {
                await updateLocation(token, editing.location_id, payload);
              } else {
                await createLocation(token, payload);
              }
            },
            editing ? "Location updated." : "Location created.",
            onSuccess,
            () => setRefreshTick((tick) => tick + 1),
          );
        }}
      />
    </>
  );
}
