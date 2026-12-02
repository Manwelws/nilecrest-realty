import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../api/client";
import type { PaginatedResponse } from "../api/sellers";

export const PAGE_LIMIT = 50;

export function emptyPage<T>(): PaginatedResponse<T> {
  return { items: [], total: 0, limit: PAGE_LIMIT, offset: 0 };
}

export function formatCatalogError(failure: unknown): string {
  return failure instanceof ApiError ? failure.message : "Could not complete the request.";
}

export function useCatalogQuery<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  onError: (message: string | undefined) => void,
) {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void fetcher(controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) {
          setData(result);
          setLoading(false);
        }
      },
      (failure) => {
        if (!controller.signal.aborted) {
          setLoading(false);
          onErrorRef.current(formatCatalogError(failure));
        }
      },
    );
    return () => controller.abort();
  }, [fetcher]);

  return { data, loading };
}

export function useCatalogModal<TItem>(onError: (message: string | undefined) => void) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TItem | undefined>(undefined);
  const [modalError, setModalError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const openModal = useCallback((item?: TItem) => {
    onErrorRef.current(undefined);
    setModalError(undefined);
    setEditing(item);
    setOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setOpen(false);
    setEditing(undefined);
    setModalError(undefined);
  }, []);

  const submitForm = useCallback(
    async (
      action: () => Promise<void>,
      successMessage: string,
      onSuccess: (message: string) => void,
      onCompleted: () => void,
    ) => {
      if (submitting) return;
      setSubmitting(true);
      setModalError(undefined);
      try {
        await action();
        onSuccess(successMessage);
        closeModal();
        onCompleted();
      } catch (failure) {
        setModalError(formatCatalogError(failure));
      } finally {
        setSubmitting(false);
      }
    },
    [closeModal, submitting],
  );

  return {
    open,
    editing,
    modalError,
    setModalError,
    submitting,
    openModal,
    closeModal,
    submitForm,
  };
}

export function CatalogFilterBar({
  filters,
  addAction,
}: {
  filters: ReactNode;
  addAction?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:max-w-xl">{filters}</div>
      {addAction}
    </div>
  );
}

export function PaginationBar({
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

export function TableEmptyState({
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

export function WorkspaceTableShell({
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

export function CatalogModalFooter({
  submitting,
  submitDisabled,
  saveLabel,
  onClose,
}: {
  submitting: boolean;
  submitDisabled?: boolean;
  saveLabel: string;
  onClose: () => void;
}) {
  return (
    <div className="flex justify-end gap-2 pt-2">
      <button type="button" className="secondary-button" disabled={submitting} onClick={onClose}>
        Cancel
      </button>
      <button type="submit" className="primary-button" disabled={submitting || submitDisabled}>
        {submitting ? "Saving…" : saveLabel}
      </button>
    </div>
  );
}
