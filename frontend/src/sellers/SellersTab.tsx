import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import {
  createSeller,
  fetchSellers,
  updateSeller,
  type Seller,
  type SellerPayload,
  type SellerType,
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

const SELLER_TYPE_LABELS: Record<SellerType, string> = {
  developer: "Developer",
  individual: "Individual",
};

interface SellersTabProps {
  token: string;
  canEdit: boolean;
  onError: (message: string | undefined) => void;
  onSuccess: (message: string) => void;
}

function SellerFormModal({
  open,
  editing,
  error,
  submitting,
  onDismissError,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editing?: Seller;
  error?: string;
  submitting: boolean;
  onDismissError: () => void;
  onClose: () => void;
  onSubmit: (payload: SellerPayload) => void;
}) {
  const formId = useId();
  const [name, setName] = useState("");
  const [ownerType, setOwnerType] = useState<SellerType>("developer");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? "");
    setOwnerType(editing?.owner_type ?? "developer");
    setPhone(editing?.contact_details.phone ?? "");
    setEmail(editing?.contact_details.email ?? "");
    setAddress(editing?.contact_details.address ?? "");
  }, [open, editing]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedAddress = address.trim();
    onSubmit({
      name: name.trim(),
      owner_type: ownerType,
      contact_details: {
        phone: phone.trim(),
        email: email.trim(),
        address: trimmedAddress || null,
      },
    });
  }

  return (
    <ModalDialog
      open={open}
      title={editing ? "Edit Seller" : "Add Seller"}
      error={error}
      onDismissError={onDismissError}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={`${formId}-seller-name`} className="mb-1.5 block text-sm font-medium">
            Seller Name
          </label>
          <input
            id={`${formId}-seller-name`}
            type="text"
            required
            maxLength={180}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="form-input"
          />
        </div>
        <div>
          <label htmlFor={`${formId}-seller-type`} className="mb-1.5 block text-sm font-medium">
            Seller Type
          </label>
          <select
            id={`${formId}-seller-type`}
            value={ownerType}
            onChange={(event) => setOwnerType(event.target.value as SellerType)}
            className="form-input"
          >
            <option value="developer">Developer</option>
            <option value="individual">Individual</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${formId}-seller-phone`} className="mb-1.5 block text-sm font-medium">
            Phone
          </label>
          <input
            id={`${formId}-seller-phone`}
            type="tel"
            required
            placeholder="01012345678 or +201012345678"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            className="form-input"
          />
          <p className="mt-1 text-xs text-slate-500">
            Local Egyptian numbers starting with 01... automatically normalize to +201...
          </p>
        </div>
        <div>
          <label htmlFor={`${formId}-seller-email`} className="mb-1.5 block text-sm font-medium">
            Email
          </label>
          <input
            id={`${formId}-seller-email`}
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="form-input"
          />
        </div>
        <div>
          <label htmlFor={`${formId}-seller-address`} className="mb-1.5 block text-sm font-medium">
            Address (optional)
          </label>
          <input
            id={`${formId}-seller-address`}
            type="text"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            className="form-input"
          />
        </div>
        <CatalogModalFooter submitting={submitting} saveLabel="Save Seller" onClose={onClose} />
      </form>
    </ModalDialog>
  );
}

export default function SellersTab({ token, canEdit, onError, onSuccess }: SellersTabProps) {
  const filterId = useId();
  const [query, setQuery] = useState("");
  const [ownerType, setOwnerType] = useState<SellerType | "">("");
  const [offset, setOffset] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);
  const modal = useCatalogModal<Seller>(onError);

  const loadSellers = useCallback(
    (signal: AbortSignal) =>
      fetchSellers(
        token,
        {
          owner_type: ownerType || undefined,
          q: query.trim() || undefined,
          limit: PAGE_LIMIT,
          offset,
        },
        signal,
      ),
    [token, ownerType, query, offset, refreshTick],
  );

  const { data, loading } = useCatalogQuery(loadSellers, onError);
  const page = data ?? emptyPage<Seller>();
  const hasFilters = Boolean(query.trim() || ownerType);

  return (
    <>
      <CatalogFilterBar
        filters={
          <>
            <div>
              <label htmlFor={`${filterId}-seller-q`} className="mb-1 block text-xs font-medium text-slate-700">
                Search Sellers
              </label>
              <input
                id={`${filterId}-seller-q`}
                type="search"
                placeholder="Name, phone, email, address…"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setOffset(0);
                }}
                className="form-input"
              />
            </div>
            <div>
              <label htmlFor={`${filterId}-seller-type`} className="mb-1 block text-xs font-medium text-slate-700">
                Filter by Seller Type
              </label>
              <select
                id={`${filterId}-seller-type`}
                value={ownerType}
                onChange={(event) => {
                  setOwnerType(event.target.value as SellerType | "");
                  setOffset(0);
                }}
                className="form-input"
              >
                <option value="">All types</option>
                <option value="developer">Developer</option>
                <option value="individual">Individual</option>
              </select>
            </div>
          </>
        }
        addAction={
          canEdit && (
            <button type="button" className="primary-button shrink-0" onClick={() => modal.openModal()}>
              Add Seller
            </button>
          )
        }
      />

      <WorkspaceTableShell
        loading={loading}
        empty={
          page.items.length === 0 ? (
            <TableEmptyState
              label="sellers"
              hasFilters={hasFilters}
              onClearFilters={() => {
                setQuery("");
                setOwnerType("");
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
              {page.items.map((seller) => (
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
                        onClick={() => modal.openModal(seller)}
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

      <SellerFormModal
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
                await updateSeller(token, editing.owner_id, payload);
              } else {
                await createSeller(token, payload);
              }
            },
            editing ? "Seller updated." : "Seller created.",
            onSuccess,
            () => setRefreshTick((tick) => tick + 1),
          );
        }}
      />
    </>
  );
}
