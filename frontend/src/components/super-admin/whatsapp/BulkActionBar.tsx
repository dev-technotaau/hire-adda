'use client';

import { Archive, CheckCircle2, X, Loader2 } from 'lucide-react';

/**
 * Sticky bar shown above the conversation list when one or more rows are
 * selected. Bulk-archive or bulk-resolve the selection (the parent loops the
 * underlying per-conversation mutations).
 */
export default function BulkActionBar({
  count,
  busy,
  onArchive,
  onResolve,
  onClear,
}: {
  count: number;
  busy: boolean;
  onArchive: () => void;
  onResolve: () => void;
  onClear: () => void;
}) {
  if (count === 0) return null;
  return (
    <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--primary-light)] px-3 py-2">
      <span className="text-primary text-xs font-semibold">{count} selected</span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onResolve}
          disabled={busy}
          className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" />
          )}
          Resolve
        </button>
        <button
          type="button"
          onClick={onArchive}
          disabled={busy}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] disabled:opacity-60"
        >
          <Archive className="h-3.5 w-3.5" /> Archive
        </button>
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selection"
          className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
