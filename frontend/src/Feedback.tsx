export function ErrorBanner({ message, onDismiss }: { message?: string; onDismiss: () => void }) {
  if (!message) return null;

  return (
    <div role="alert" className="mb-5 flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-950">
      <p className="break-words py-1">{message}</p>
      <button
        type="button"
        aria-label="Dismiss error"
        className="rounded px-2 py-1 font-semibold text-rose-900 hover:bg-rose-100"
        onClick={onDismiss}
      >
        Dismiss
      </button>
    </div>
  );
}

export function SuccessToast({ message }: { message?: string }) {
  return (
    <div role="status" aria-atomic="true" className="pointer-events-none fixed inset-x-4 bottom-4 z-30 flex justify-end sm:inset-x-6 sm:bottom-6">
      {message && (
        <p className="rounded-lg bg-teal-950 px-4 py-3 text-sm font-medium text-white shadow-lg">
          {message}
        </p>
      )}
    </div>
  );
}
