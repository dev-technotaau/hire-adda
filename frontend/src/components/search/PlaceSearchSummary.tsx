'use client';

import { MapPin, Plus, SpellCheck, X, ZoomIn, ZoomOut } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PlaceSearchSummary as Summary } from '@/types/search';

interface PlaceSearchSummaryProps {
  /** The response's `places`: what the location box was read as */
  summary?: Summary | null;
  /** Results found, for the wider place's chip */
  total?: number;
  /** What's searched, for the wording */
  noun?: 'jobs' | 'candidates' | 'companies' | 'vendors';
  /** The "+ N pan-India" chip: include (true) or leave out (false) those */
  onPanIndia?: (include: boolean) => void;
  /** The wider place's chip: search it instead */
  onWiden?: (place: { id: string; label: string }) => void;
  /** A narrower place's chip (a city of the state searched): search it instead */
  onNarrow?: (place: { id: string; label: string }) => void;
  className?: string;
}

/** What a place stands for in a search, after its name */
function scopeNote(level: string): string | null {
  switch (level) {
    case 'country':
      return 'anywhere in the country';
    case 'state':
      return 'every city and town in it';
    case 'district':
      return 'every town in the district';
    case 'region':
      return 'every city in the region';
    case 'pincode':
    case 'area':
    case 'village':
    case 'subdistrict':
      return 'its district';
    default:
      return null;
  }
}

const joinOr = (items: string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;

/**
 * The place search said once above the results (backend services/places):
 * where was searched ("Jobs in Maharashtra: every city and town in it",
 * "Jobs in Suratgarh Tehsil: all of Sri Ganganagar District"), a
 * misspelt place read as the one meant, entries searched as words, and the
 * chips: "+ 120 pan-India jobs" (the 3 Nov 2026 rule leaves India-wide jobs
 * to India-wide searches unless asked), "Only 3 here · 2,100 in Pune" and,
 * for a state, district, region or India, the places in it with the most
 * results ("Narrow to: Pune 2,100 · Mumbai 1,800").
 */
export default function PlaceSearchSummary({
  summary,
  total,
  noun = 'jobs',
  onPanIndia,
  onWiden,
  onNarrow,
  className,
}: PlaceSearchSummaryProps) {
  if (!summary || (summary.resolved.length === 0 && summary.unresolved.length === 0)) {
    return null;
  }
  const places = summary.resolved;
  const corrected = places.filter((p) => p.corrected);
  const only = places.length === 1 ? places[0] : null;
  // A tehsil, village, pincode or post office searches its district: name it
  const note = only
    ? only.searches
      ? `all of ${only.searches.name}`
      : scopeNote(only.level)
    : null;
  const pan = summary.panIndia;
  const widen = summary.widen;
  // A place holding every result narrows nothing
  const narrow = (summary.narrow ?? []).filter((n) => typeof total !== 'number' || n.count < total);
  const anywhere = noun === 'candidates' ? 'open to anywhere in India' : 'pan-India';
  const nounLabel = noun.charAt(0).toUpperCase() + noun.slice(1);

  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-[var(--text-secondary)]',
        className,
      )}
    >
      {places.length > 0 && (
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <MapPin className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden />
          <span className="min-w-0">
            {nounLabel} in{' '}
            <span className="font-medium text-[var(--text)]">
              {joinOr(places.map((p) => (p.level === 'remote' ? 'Remote' : p.name)))}
            </span>
            {note && <span className="text-[var(--text-muted)]">: {note}</span>}
          </span>
        </span>
      )}

      {corrected.length > 0 && (
        <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
          <SpellCheck className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden />
          {corrected.map((p) => (
            <span key={p.id}>
              <q>{p.text}</q> read as {p.name}
            </span>
          ))}
        </span>
      )}

      {summary.unresolved.length > 0 && (
        <span className="text-[var(--text-muted)]">
          {joinOr(summary.unresolved.map((u) => `"${u}"`))} searched as written
          {noun === 'vendors' ? ' in the places vendors cover' : ' in the address'}
        </span>
      )}

      {pan && onPanIndia && (pan.included || pan.count > 0) && (
        <button
          type="button"
          onClick={() => onPanIndia(!pan.included)}
          aria-pressed={pan.included}
          className={cn(
            'tap-area inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
            pan.included
              ? 'border-primary text-primary bg-[var(--primary-light)]'
              : 'hover:border-primary hover:text-primary border-[var(--border)] text-[var(--text-secondary)]',
          )}
        >
          {pan.included ? (
            <>
              Including {anywhere} {noun}
              <X className="h-3 w-3" aria-hidden />
            </>
          ) : (
            <>
              <Plus className="h-3 w-3" aria-hidden />
              {pan.count.toLocaleString()} {anywhere} {noun}
            </>
          )}
        </button>
      )}

      {widen && onWiden && (
        <button
          type="button"
          onClick={() => onWiden({ id: widen.id, label: widen.label })}
          className="tap-area hover:border-primary hover:text-primary inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] transition-colors"
        >
          <ZoomOut className="h-3 w-3" aria-hidden />
          {typeof total === 'number' ? `Only ${total.toLocaleString()} here · ` : ''}
          {widen.count.toLocaleString()} in {widen.name}
        </button>
      )}

      {narrow.length > 0 && onNarrow && (
        <span
          role="group"
          aria-label="Narrow to a place"
          className="inline-flex flex-wrap items-center gap-1.5"
        >
          <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <ZoomIn className="h-3 w-3" aria-hidden />
            Narrow to
          </span>
          {narrow.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => onNarrow({ id: n.id, label: n.label })}
              className="tap-area hover:border-primary hover:text-primary inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] transition-colors"
            >
              {n.name}
              <span className="text-[var(--text-muted)] tabular-nums">
                {n.count.toLocaleString()}
              </span>
            </button>
          ))}
        </span>
      )}
    </div>
  );
}
