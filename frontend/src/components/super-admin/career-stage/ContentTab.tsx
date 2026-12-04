'use client';

/**
 * Career content on the super admin's Career stage page (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md FP2, FP4, §9.2): the project
 * briefs or the interview questions, as drafts to review, edit and approve.
 * Only approved content reaches candidates. "Load Hire Adda's drafts" adds
 * the drafted ones (skipping any already here); every change is audited.
 *
 * The whole list arrives at once and is searched, filtered and paged here
 * (28 Nov 2026); the search, filters and page stay in the address, each tab
 * under its own keys. The selection row picks this page or everything the
 * filters match, and "Approve all drafts" approves the drafts the search and
 * topic match (every draft when neither is set).
 */

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, CheckCircle2, Download, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import Pagination from '@/components/ui/Pagination';
import Select from '@/components/ui/Select';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { useBulkSelect } from '@/hooks/use-bulk-select';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlNumber, useUrlPageSize, useUrlParam, useUrlSearch } from '@/hooks/use-url-state';
import { cn } from '@/lib/utils';
import {
  careerStageAdmin,
  type CareerContent,
  type CareerContentKind,
  type CareerContentStatus,
} from '@/services/career-stage-admin.service';
import ContentEditModal from './ContentEditModal';

const STATUS_BADGE: Record<CareerContentStatus, 'warning' | 'success' | 'neutral'> = {
  DRAFT: 'warning',
  APPROVED: 'success',
  ARCHIVED: 'neutral',
};
const STATUS_LABEL: Record<CareerContentStatus, string> = {
  DRAFT: 'Draft',
  APPROVED: 'Approved',
  ARCHIVED: 'Archived',
};
const STATUS_FILTERS: readonly (CareerContentStatus | '')[] = ['', 'DRAFT', 'APPROVED', 'ARCHIVED'];

/** Each tab's words, and its prefix for the address keys (the page's tab keys) */
const NOUN: Record<CareerContentKind, { one: string; many: string; key: string }> = {
  PROJECT_BRIEF: { one: 'project brief', many: 'project briefs', key: 'briefs' },
  INTERVIEW_QUESTION: { one: 'interview question', many: 'interview questions', key: 'questions' },
};

/** What a status change did, for its toast */
const DONE: Record<CareerContentStatus, string> = {
  DRAFT: 'back to drafts',
  APPROVED: 'approved',
  ARCHIVED: 'archived',
};

/** Where a status change came from: a row's button, the selection row, "Approve all drafts" */
type ChangeFrom = 'row' | 'bar' | 'all';

/** The most ids one status change takes (POST /content/status); longer lists go in parts */
const MAX_IDS = 500;

export const CAREER_CONTENT_KEY = ['super-admin', 'career-stage', 'content'];

/** "already approved", "already a draft" or "already drafts" */
function already(n: number, to: CareerContentStatus): string {
  if (to === 'DRAFT') return `already ${n === 1 ? 'a draft' : 'drafts'}`;
  return `already ${DONE[to]}`;
}

export default function ContentTab({ kind }: { kind: CareerContentKind }) {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can(PERM.CAREER_CONTENT_EDIT);
  const canApprove = can(PERM.CAREER_CONTENT_APPROVE);
  const noun = NOUN[kind];
  const what = noun.many;
  const count = (n: number) => `${n} ${n === 1 ? noun.one : noun.many}`;

  // In the address, as on the site's other lists: briefs.q, questions.page …
  const p = noun.key;
  const [search, setSearch] = useUrlSearch(`${p}.q`, { resetKeys: [`${p}.page`] });
  const [status, setStatus] = useUrlParam<CareerContentStatus | ''>(
    `${p}.status`,
    '',
    STATUS_FILTERS,
  );
  const [topic, setTopic] = useUrlParam(`${p}.topic`, '');
  const [page, setPage] = useUrlNumber(`${p}.page`, 1);
  const [pageSize, setPageSize] = useUrlPageSize(`${p}.size`, 20);
  const sel = useBulkSelect();
  const [editing, setEditing] = useState<CareerContent | 'new' | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: [...CAREER_CONTENT_KEY, kind],
    queryFn: () => careerStageAdmin.content({ kind }),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: CAREER_CONTENT_KEY });

  const topics = useMemo(
    () => [...new Set((data?.rows ?? []).map((r) => r.topic))].sort((a, b) => a.localeCompare(b)),
    [data],
  );
  // A topic in the address that isn't in the list is no filter
  const pickedTopic = topics.includes(topic) ? topic : '';
  const words = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      (data?.rows ?? []).filter(
        (r) =>
          (!status || r.status === status) &&
          (!pickedTopic || r.topic === pickedTopic) &&
          (!words ||
            `${r.topic} ${r.title} ${r.body} ${r.extra ?? ''}`.toLowerCase().includes(words)),
      ),
    [data, status, pickedTopic, words],
  );
  const counts = data?.counts[kind];
  const topicLabel = (t: string) => (kind === 'INTERVIEW_QUESTION' ? (data?.families[t] ?? t) : t);

  // This page of what the filters match; a page past the end (the list got
  // shorter) shows the last one
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pageCount);
  const pageRows = rows.slice((current - 1) * pageSize, current * pageSize);
  const pageIds = pageRows.map((r) => r.id);
  const filtered = !!(status || pickedTopic || words);

  // What a bulk action acts on: every row the filters match, or the ticked
  // rows the filters still show (one approved on its own under "Drafts" has
  // left the list, so it's left out)
  const rowIds = new Set(rows.map((r) => r.id));
  const picked = sel.allMatching ? rows.map((r) => r.id) : sel.ids.filter((id) => rowIds.has(id));
  const anyPicked = picked.length > 0;
  // "Select all N": once something is ticked, or when the list runs past this page
  const offerAll =
    !sel.allMatching && rows.length > picked.length && (anyPicked || rows.length > pageIds.length);

  // "Approve all drafts": the drafts the search and topic match
  const narrowed = !!(pickedTopic || words);
  const drafts = rows.filter((r) => r.status === 'DRAFT');

  // A new search or filter starts on the first page with nothing ticked
  const restart = () => {
    setPage(1);
    sel.clear();
  };

  const change = useMutation({
    mutationFn: async ({
      ids,
      to,
    }: {
      ids: string[];
      to: CareerContentStatus;
      from: ChangeFrom;
    }) => {
      let changed = 0;
      for (let i = 0; i < ids.length; i += MAX_IDS) {
        changed += (await careerStageAdmin.setStatus(ids.slice(i, i + MAX_IDS), to)).changed;
      }
      // The server changes only rows not already in that status
      return { changed, unchanged: ids.length - changed };
    },
    onSuccess: ({ changed, unchanged }, { to, from }) => {
      if (changed === 0) {
        showToast.info(`${unchanged === 1 ? 'It was' : 'They were'} ${already(unchanged, to)}`);
      } else {
        const rest =
          unchanged > 0
            ? `; ${unchanged} ${unchanged === 1 ? 'was' : 'were'} ${already(unchanged, to)}`
            : '';
        showToast.success(`${count(changed)} ${DONE[to]}${rest}`);
      }
      if (from !== 'row') sel.clear();
      void refresh();
    },
    onError: () => {
      showToast.error('Could not change them. Try again.');
      // A long list goes in parts: show what did change
      void refresh();
    },
  });
  const runBulk = (to: CareerContentStatus) => change.mutate({ ids: picked, to, from: 'bar' });
  const running = (from: ChangeFrom, to: CareerContentStatus) =>
    change.isPending && change.variables?.from === from && change.variables.to === to;

  const load = useMutation({
    mutationFn: () => careerStageAdmin.loadDrafts(),
    onSuccess: (r) => {
      showToast.success(r.added ? `${r.added} drafts added` : 'Every draft is already here');
      void refresh();
    },
    onError: () => showToast.error('Could not load the drafts. Try again.'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => careerStageAdmin.remove(id),
    onSuccess: () => {
      showToast.success('Deleted');
      void refresh();
    },
    onError: () => showToast.error('Could not delete it.'),
  });

  const toggleRow = (id: string) => {
    // Unticking one of "all that match" keeps the others ticked
    if (sel.allMatching) {
      sel.setPage(
        rows.map((r) => r.id).filter((x) => x !== id),
        true,
      );
    } else {
      sel.toggle(id);
    }
  };

  const approveAllDrafts = async () => {
    const n = drafts.length;
    const which = n === 1 ? `the draft ${noun.one}` : `the ${n} draft ${noun.many}`;
    if (
      await confirmDialog({
        title: narrowed ? 'Approve the matching drafts' : 'Approve all drafts',
        message: `Approves ${which}${
          narrowed ? ` that ${n === 1 ? 'matches' : 'match'} the search and filters` : ''
        }. Candidates see ${n === 1 ? 'it' : 'them'} straight away.`,
        confirmLabel: n === 1 ? 'Approve it' : `Approve ${n}`,
      })
    ) {
      change.mutate({ ids: drafts.map((r) => r.id), to: 'APPROVED', from: 'all' });
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[var(--text-secondary)]">
            {counts
              ? `${counts.APPROVED} approved · ${counts.DRAFT} drafts · ${counts.ARCHIVED} archived. Candidates see approved ${what} only.`
              : 'Loading…'}
          </p>
          <div className="flex flex-wrap gap-2">
            {canApprove && drafts.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                isLoading={running('all', 'APPROVED')}
                disabled={change.isPending}
                onClick={() => void approveAllDrafts()}
              >
                {narrowed
                  ? `Approve ${drafts.length} matching ${drafts.length === 1 ? 'draft' : 'drafts'}`
                  : `Approve all drafts (${drafts.length})`}
              </Button>
            )}
            {canEdit && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Download className="h-4 w-4" />}
                isLoading={load.isPending}
                onClick={async () => {
                  if (
                    await confirmDialog({
                      title: 'Load Hire Adda’s drafts',
                      message: `Adds the drafted ${what} as drafts, skipping any already here. Nothing reaches candidates until you approve it.`,
                      confirmLabel: 'Load drafts',
                    })
                  ) {
                    load.mutate();
                  }
                }}
              >
                Load Hire Adda’s drafts
              </Button>
            )}
            {canEdit && (
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setEditing('new')}
              >
                {kind === 'PROJECT_BRIEF' ? 'New brief' : 'New question'}
              </Button>
            )}
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <Input
            placeholder="Search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              restart();
            }}
            inputSize="sm"
          />
          <Select
            size="sm"
            value={status}
            onChange={(v) => {
              setStatus(v as CareerContentStatus | '');
              restart();
            }}
            options={[
              { value: '', label: 'Every status' },
              { value: 'DRAFT', label: 'Drafts' },
              { value: 'APPROVED', label: 'Approved' },
              { value: 'ARCHIVED', label: 'Archived' },
            ]}
          />
          <Select
            size="sm"
            value={pickedTopic}
            onChange={(v) => {
              setTopic(v);
              restart();
            }}
            options={[
              { value: '', label: kind === 'PROJECT_BRIEF' ? 'Every skill' : 'Every role family' },
              ...topics.map((t) => ({ value: t, label: topicLabel(t) })),
            ]}
          />
        </div>
      </Card>

      {canApprove && pageRows.length > 0 && (
        <div
          className={cn(
            'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-4 py-2.5',
            anyPicked
              ? 'border-primary/30 bg-primary/5 sticky top-0 z-20 shadow-sm'
              : 'border-[var(--border)] bg-white',
          )}
        >
          <Checkbox
            checked={sel.allMatching || sel.allOnPage(pageIds)}
            indeterminate={!sel.allMatching && sel.someOnPage(pageIds)}
            onChange={(e) => sel.setPage(pageIds, e.target.checked)}
            label={anyPicked ? undefined : 'Select all on this page'}
            aria-label={`Select every ${noun.one} on this page`}
          />
          {anyPicked && (
            <span className="text-sm font-semibold text-[var(--text)]">
              {sel.allMatching ? `All ${count(rows.length)} selected` : `${picked.length} selected`}
            </span>
          )}
          {offerAll && (
            <button
              type="button"
              onClick={sel.selectAllMatching}
              className="text-primary text-sm font-medium underline-offset-2 hover:underline"
            >
              {filtered
                ? `Select all ${rows.length} that match the filters`
                : `Select all ${count(rows.length)}`}
            </button>
          )}
          {anyPicked && (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                isLoading={running('bar', 'APPROVED')}
                disabled={change.isPending}
                onClick={() => runBulk('APPROVED')}
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<RotateCcw className="h-4 w-4" />}
                isLoading={running('bar', 'DRAFT')}
                disabled={change.isPending}
                onClick={() => runBulk('DRAFT')}
              >
                Back to drafts
              </Button>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Archive className="h-4 w-4" />}
                isLoading={running('bar', 'ARCHIVED')}
                disabled={change.isPending}
                onClick={() => runBulk('ARCHIVED')}
              >
                Archive
              </Button>
              <Button
                size="sm"
                variant="ghost"
                leftIcon={<X className="h-4 w-4" />}
                onClick={sel.clear}
              >
                Clear
              </Button>
            </div>
          )}
        </div>
      )}

      {isLoading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading…</p>
      ) : rows.length === 0 ? (
        <Card>
          <p className="text-sm text-[var(--text-muted)]">
            {data?.rows.length
              ? 'Nothing matches these filters.'
              : `No ${what} yet. Load Hire Adda’s drafts to start reviewing them.`}
          </p>
        </Card>
      ) : (
        <ul className="space-y-2">
          {pageRows.map((r) => (
            <li key={r.id}>
              <Card padding="sm">
                <div className="flex items-start gap-3">
                  {canApprove && (
                    <Checkbox
                      className="shrink-0"
                      checked={sel.isSelected(r.id)}
                      onChange={() => toggleRow(r.id)}
                      aria-label={`Select ${r.title}`}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={STATUS_BADGE[r.status]} size="sm">
                        {STATUS_LABEL[r.status]}
                      </Badge>
                      <span className="text-xs font-medium text-[var(--text-muted)]">
                        {topicLabel(r.topic)}
                      </span>
                      {r.note && (
                        <span className="text-xs text-[var(--text-muted)]">· {r.note}</span>
                      )}
                    </div>
                    <p className="mt-1 font-medium text-[var(--text)]">{r.title}</p>
                    <p className="mt-1 text-sm whitespace-pre-line text-[var(--text-secondary)]">
                      {r.body}
                    </p>
                    {r.extra && (
                      <p className="mt-2 rounded-md bg-[var(--bg-secondary)] p-2 text-xs text-[var(--text-secondary)]">
                        <span className="font-semibold">
                          {kind === 'PROJECT_BRIEF' ? 'Resume line: ' : 'Why it’s asked: '}
                        </span>
                        {r.extra}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1">
                    {canApprove && r.status !== 'APPROVED' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => change.mutate({ ids: [r.id], to: 'APPROVED', from: 'row' })}
                      >
                        Approve
                      </Button>
                    )}
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<Pencil className="h-3.5 w-3.5" />}
                        onClick={() => setEditing(r)}
                      >
                        Edit
                      </Button>
                    )}
                    {canEdit && r.status !== 'APPROVED' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={async () => {
                          if (
                            await confirmDialog({
                              title: 'Delete it',
                              message: 'It’s removed for good. Archive it instead to keep it.',
                              confirmLabel: 'Delete',
                              variant: 'danger',
                            })
                          ) {
                            remove.mutate(r.id);
                          }
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {rows.length > 0 && (
        <Pagination
          currentPage={current}
          totalPages={pageCount}
          onPageChange={(n) => {
            setPage(n);
            // "All that match" spans the pages; a hand-picked selection is this page's
            if (!sel.allMatching) sel.clear();
          }}
          totalItems={rows.length}
          pageSize={pageSize}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(1);
            if (!sel.allMatching) sel.clear();
          }}
        />
      )}

      {editing && (
        <ContentEditModal
          kind={kind}
          row={editing === 'new' ? null : editing}
          families={data?.families ?? {}}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void refresh();
          }}
        />
      )}
    </div>
  );
}
