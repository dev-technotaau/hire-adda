'use client';

import {
  CheckCircle2,
  Clock,
  GitMerge,
  ListChecks,
  Loader2,
  MapPin,
  XCircle,
  CalendarPlus,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import {
  DataTable,
  STANDARD_TABLE,
  standardColumns,
  type DataTableColumn,
} from '@/components/ui/data-table';
import type {
  PlaceSearchCounts,
  RebuildStatus,
  SuggestionListStats,
  SuggestionsOverview,
} from '@/types/suggestions-admin';
import { fmtNum, fmtWhen, plural } from './labels';

function Stat({
  icon: Icon,
  label,
  value,
  note,
  tone = 'default',
  onClick,
}: {
  icon: typeof Clock;
  label: string;
  value: number;
  note?: string;
  tone?: 'default' | 'attention';
  onClick?: () => void;
}) {
  const body = (
    <div className="flex items-start gap-3">
      <span
        className={
          tone === 'attention'
            ? 'rounded-lg bg-amber-50 p-2 text-amber-700'
            : 'bg-primary/10 text-primary rounded-lg p-2'
        }
      >
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-2xl font-semibold text-[var(--text)] tabular-nums">{fmtNum(value)}</p>
        <p className="text-sm text-[var(--text-secondary)]">{label}</p>
        {note && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{note}</p>}
      </div>
    </div>
  );
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className="hover:border-primary/40 rounded-xl border border-[var(--border)] bg-white p-4 text-left transition-colors"
    >
      {body}
    </button>
  ) : (
    <div className="rounded-xl border border-[var(--border)] bg-white p-4">{body}</div>
  );
}

/** The headline numbers: what's waiting, what's offered, what was added lately. */
export function OverviewCards({
  data,
  onReview,
}: {
  data: SuggestionsOverview;
  onReview: () => void;
}) {
  const t = data.totals;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <Stat
        icon={Clock}
        label="Added by people, waiting for review"
        value={t.waitingFromPeople}
        note={
          t.waitingFromFeeds > 0 ? `and ${fmtNum(t.waitingFromFeeds)} from job feeds` : undefined
        }
        tone={t.waitingFromPeople > 0 ? 'attention' : 'default'}
        onClick={onReview}
      />
      <Stat
        icon={CheckCircle2}
        label="Offered to everyone"
        value={t.live}
        note={`of ${fmtNum(t.entries)} entries in ${fmtNum(data.lists.length)} lists`}
      />
      <Stat icon={CalendarPlus} label="New in the last 7 days" value={t.addedThisWeek} />
      <Stat
        icon={XCircle}
        label="Rejected"
        value={t.rejected}
        note={`${plural(t.spellings, 'other spelling', 'other spellings')} merged`}
      />
      <Stat
        icon={ListChecks}
        label="Contextual lists"
        value={t.contextualLists}
        note={`${fmtNum(t.contextualItems)} entries shown first by the forms`}
      />
    </div>
  );
}

/**
 * The place search's own numbers (8 Dec 2026), read only: its villages,
 * tehsils, towns, pincodes and post offices come from government data, not
 * these lists, so the totals above don't count them. The Places list holds
 * the places people use; rejecting one there hides it from the search too.
 */
export function PlaceSearchNote({ counts }: { counts: PlaceSearchCounts }) {
  const kinds = [
    plural(counts.villages, 'village', 'villages'),
    plural(counts.postOffices, 'post office', 'post offices'),
    plural(counts.pincodes, 'pincode', 'pincodes'),
    plural(counts.subDistricts, 'tehsil', 'tehsils'),
    plural(counts.towns, 'town or city', 'towns and cities'),
    plural(counts.others, 'other', 'others'),
  ];
  return (
    <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-white px-4 py-3">
      <span className="bg-primary/10 text-primary shrink-0 rounded-lg p-2">
        <MapPin className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0 text-sm">
        <p className="text-[var(--text)]">
          <span className="font-semibold tabular-nums">{fmtNum(counts.total)}</span> places in the
          place search the location boxes use: {kinds.join(', ')}.
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
          They come from government data, not from these lists, so the numbers above don’t count
          them. The Places list holds the places people use. To stop a place being suggested, add it
          here and reject it.
        </p>
      </div>
    </div>
  );
}

/** How the last rebuild went, or the one running now. */
export function RebuildNote({ status }: { status: RebuildStatus }) {
  const current = status.current;
  if (current && (current.state === 'queued' || current.state === 'running')) {
    return (
      <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        {current.state === 'queued' ? 'Rebuild waiting to start…' : 'Rebuilding from every record…'}
      </p>
    );
  }
  if (current?.state === 'failed') {
    return (
      <p className="text-error text-xs">
        The last rebuild failed ({fmtWhen(current.at)}): {current.error ?? 'unknown error'}
      </p>
    );
  }
  const last = status.last;
  if (!last) return <p className="text-xs text-[var(--text-muted)]">Not rebuilt yet.</p>;
  return (
    <p className="text-xs text-[var(--text-muted)]">
      Last rebuilt {fmtWhen(last.finishedAt)}: {plural(last.candidates, 'candidate', 'candidates')},{' '}
      {plural(last.companies, 'company', 'companies')} and{' '}
      {plural(last.jobs, 'open job', 'open jobs')} read in {fmtNum(last.seconds)} s. Nightly at 3:00
      IST.
    </p>
  );
}

const n = (v: number) =>
  v ? (
    <span className="tabular-nums">{fmtNum(v)}</span>
  ) : (
    <span className="text-[var(--text-muted)]">0</span>
  );

/** Every list with its numbers; a row opens the list's entries. */
export function ListsPanel({
  lists,
  onOpen,
}: {
  lists: SuggestionListStats[];
  onOpen: (list: string, tab: 'review' | 'entries') => void;
}) {
  const sum = (rows: SuggestionListStats[], k: keyof SuggestionListStats) =>
    fmtNum(rows.reduce((s, r) => s + (typeof r[k] === 'number' ? (r[k] as number) : 0), 0));
  const columns: DataTableColumn<SuggestionListStats>[] = [
    {
      id: 'label',
      header: 'List',
      value: (r) => r.label,
      cell: (r) => (
        <button
          type="button"
          onClick={() => onOpen(r.list, 'entries')}
          className="hover:text-primary text-left font-medium text-[var(--text)]"
        >
          {r.label}
        </button>
      ),
      footer: () => <span className="font-medium">All lists</span>,
    },
    {
      id: 'total',
      header: 'Entries',
      type: 'number',
      value: (r) => r.total,
      cell: (r) => n(r.total),
      footer: (rows) => sum(rows, 'total'),
    },
    {
      id: 'live',
      header: 'Offered',
      type: 'number',
      value: (r) => r.live,
      cell: (r) => n(r.live),
      footer: (rows) => sum(rows, 'live'),
    },
    {
      id: 'approved',
      header: 'Approved',
      type: 'number',
      value: (r) => r.approved,
      cell: (r) => n(r.approved),
      footer: (rows) => sum(rows, 'approved'),
    },
    {
      id: 'waitingFromPeople',
      header: 'Waiting: people',
      type: 'number',
      value: (r) => r.waitingFromPeople,
      cell: (r) =>
        r.waitingFromPeople ? (
          <button
            type="button"
            onClick={() => onOpen(r.list, 'review')}
            className="font-medium text-amber-700 tabular-nums hover:underline"
          >
            {fmtNum(r.waitingFromPeople)}
          </button>
        ) : (
          n(0)
        ),
      footer: (rows) => sum(rows, 'waitingFromPeople'),
    },
    {
      id: 'waitingFromFeeds',
      header: 'Waiting: job feeds',
      type: 'number',
      value: (r) => r.waitingFromFeeds,
      cell: (r) => n(r.waitingFromFeeds),
      footer: (rows) => sum(rows, 'waitingFromFeeds'),
    },
    {
      id: 'rejected',
      header: 'Rejected',
      type: 'number',
      value: (r) => r.rejected,
      cell: (r) => n(r.rejected),
      footer: (rows) => sum(rows, 'rejected'),
    },
    {
      id: 'spellings',
      header: (
        <span className="inline-flex items-center gap-1">
          <GitMerge className="h-3.5 w-3.5" aria-hidden /> Other spellings
        </span>
      ),
      label: 'Other spellings',
      type: 'number',
      value: (r) => r.spellings,
      cell: (r) => n(r.spellings),
      footer: (rows) => sum(rows, 'spellings'),
    },
    {
      id: 'addedByPeople',
      header: 'Added by people',
      type: 'number',
      defaultHidden: true,
      value: (r) => r.addedByPeople,
      cell: (r) => n(r.addedByPeople),
      footer: (rows) => sum(rows, 'addedByPeople'),
    },
  ];
  return (
    <Card padding="sm">
      <DataTable<SuggestionListStats>
        id="sa-suggestion-lists"
        data={lists}
        columns={standardColumns(columns).map((c) => ({ ...c, footerClassName: 'px-4 py-3' }))}
        rowKey={(r) => r.list}
        {...STANDARD_TABLE}
        defaultSort={[{ id: 'total', desc: true }]}
        exportCsv="suggestion-lists"
        searchPlaceholder="Find a list…"
        footerRowClassName="border-t border-[var(--border)] font-medium"
      />
    </Card>
  );
}
