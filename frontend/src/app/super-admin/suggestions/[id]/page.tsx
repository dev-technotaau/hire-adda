'use client';

/**
 * One suggestion-list entry (11 Nov 2026): how it stands and why it is or
 * isn't offered, who uses it and in which fields, its other spellings, the
 * contextual lists that show it, the records using it and its history, with
 * every action an admin may take on it. Backend: services/suggestions/admin.ts.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  GitMerge,
  Loader2,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Pagination from '@/components/ui/Pagination';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import {
  DataTable,
  STANDARD_TABLE,
  standardColumns,
  type DataTableColumn,
} from '@/components/ui/data-table';
import {
  EditEntryDialog,
  MergeDialog,
  NoteDialog,
} from '@/components/super-admin/suggestions/Dialogs';
import type { PickedEntry } from '@/components/super-admin/suggestions/EntryPicker';
import {
  ACTION_LABEL,
  KIND_LABEL,
  SOURCE_LABEL,
  STATUS_BADGE,
  STATUS_LABEL,
  errorOf,
  fmtNum,
  fmtWhen,
  offeredBecause,
  plural,
} from '@/components/super-admin/suggestions/labels';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { useListHref } from '@/hooks/use-url-state';
import { suggestionsAdminService as svc } from '@/services/suggestions-admin.service';
import type {
  SuggestionEntryDetail,
  SuggestionOwnerKind,
  SuggestionUseRow,
} from '@/types/suggestions-admin';

const KIND_OPTIONS = [
  { value: 'CANDIDATE', label: 'Candidates' },
  { value: 'COMPANY', label: 'Companies' },
  { value: 'JOB', label: 'Open jobs' },
];

function UsageNumbers({ detail }: { detail: SuggestionEntryDetail }) {
  const e = detail.entry;
  const cells = [
    { label: 'Candidates', value: e.candidateCount },
    { label: 'Companies run by people', value: e.companyCount },
    { label: 'Open jobs', value: e.jobCount },
    { label: 'From job feeds', value: e.feedCount },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {cells.map((c) => (
        <div key={c.label} className="rounded-lg bg-[var(--bg-secondary)] p-3">
          <p className="text-xl font-semibold text-[var(--text)] tabular-nums">{fmtNum(c.value)}</p>
          <p className="text-xs text-[var(--text-secondary)]">{c.label}</p>
        </div>
      ))}
    </div>
  );
}

function ownerLink(r: SuggestionUseRow): string | null {
  if (r.kind === 'JOB') return ROUTES.SUPER_ADMIN.JOB_DETAIL(r.id);
  if (r.userId) return ROUTES.SUPER_ADMIN.USER_DETAIL(r.userId);
  if (r.kind === 'COMPANY' && r.slug) return `/companies/${r.slug}`;
  return null;
}

function RecordsUsing({ id }: { id: string }) {
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const { data, isLoading } = useQuery({
    queryKey: ['suggestions-admin', 'uses', id, kind, page, pageSize],
    queryFn: () =>
      svc.uses(id, {
        kind: (kind || undefined) as SuggestionOwnerKind | undefined,
        page,
        pageSize,
      }),
    placeholderData: keepPreviousData,
  });
  const rows = data?.items ?? [];
  const columns: DataTableColumn<SuggestionUseRow>[] = [
    {
      id: 'name',
      header: 'Record',
      value: (r) => r.name,
      cell: (r) => {
        const href = ownerLink(r);
        return (
          <div className="min-w-[12rem]">
            {href ? (
              <Link href={href} className="hover:text-primary font-medium text-[var(--text)]">
                {r.name}
              </Link>
            ) : (
              <span className="font-medium text-[var(--text)]">{r.name}</span>
            )}
            {r.detail && <p className="text-xs text-[var(--text-muted)]">{r.detail}</p>}
          </div>
        );
      },
    },
    {
      id: 'kind',
      header: 'Kind',
      type: 'enum',
      value: (r) => KIND_LABEL[r.kind],
      cell: (r) => (
        <span className="whitespace-nowrap">
          {KIND_LABEL[r.kind]}
          {r.fromFeed && <span className="text-xs text-[var(--text-muted)]"> · job feed</span>}
        </span>
      ),
    },
    {
      id: 'fields',
      header: 'In',
      value: (r) => r.fields.join(', '),
      cell: (r) => <span className="text-[var(--text-secondary)]">{r.fields.join(', ')}</span>,
    },
    {
      id: 'spellings',
      header: 'Written as',
      value: (r) => r.spellings.join(', '),
      cell: (r) => <span className="text-[var(--text-secondary)]">{r.spellings.join(', ')}</span>,
    },
    {
      id: 'since',
      header: 'Since',
      type: 'date',
      value: (r) => r.since,
      cell: (r) => <span className="whitespace-nowrap">{fmtWhen(r.since)}</span>,
    },
  ];
  return (
    <Card
      padding="sm"
      header={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-[var(--text)]">
            Records using it {data ? `(${fmtNum(data.total)})` : ''}
          </h2>
          <Select
            options={KIND_OPTIONS}
            value={kind}
            onChange={(v) => {
              setKind(v);
              setPage(1);
            }}
            placeholder="Every kind"
            className="w-44"
          />
        </div>
      }
    >
      <DataTable<SuggestionUseRow>
        id="sa-suggestion-uses"
        mode="server"
        data={rows}
        columns={standardColumns(columns)}
        rowKey={(r) => `${r.kind}:${r.id}`}
        {...STANDARD_TABLE}
        exportCsv="suggestion-uses"
        renderBodyState={(colSpan) =>
          isLoading ? (
            <tr>
              <td colSpan={colSpan} className="px-4 py-8 text-center text-[var(--text-muted)]">
                Loading…
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={colSpan} className="px-4 py-8 text-center text-[var(--text-muted)]">
                No record uses it now.
              </td>
            </tr>
          ) : null
        }
      />
      {data && data.total > pageSize && (
        <Pagination
          currentPage={page}
          totalPages={Math.ceil(data.total / pageSize)}
          onPageChange={setPage}
          totalItems={data.total}
          pageSize={pageSize}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(1);
          }}
          className="mt-3"
        />
      )}
    </Card>
  );
}

function History({ id }: { id: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['suggestions-admin', 'history', id],
    queryFn: () => svc.history(id),
  });
  return (
    <Card padding="md" header={<h2 className="font-semibold text-[var(--text)]">History</h2>}>
      {isLoading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading…</p>
      ) : !data || data.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">
          No admin has changed it yet. Starter entries and what records bring in have no history.
        </p>
      ) : (
        <ol className="space-y-3">
          {data.map((h) => {
            const details = (h.details ?? {}) as Record<string, unknown>;
            const body = (details.body ?? {}) as Record<string, unknown>;
            const note = typeof body.note === 'string' ? body.note : null;
            return (
              <li key={h.id} className="flex gap-3 text-sm">
                <span className="bg-primary mt-1.5 h-2 w-2 shrink-0 rounded-full" aria-hidden />
                <div className="min-w-0">
                  <p className="text-[var(--text)]">
                    <span className="font-medium">{ACTION_LABEL[h.action] ?? h.action}</span>
                    {h.outcome && h.outcome !== 'SUCCESS' && (
                      <span className="text-[var(--error)]"> · {h.outcome.toLowerCase()}</span>
                    )}
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {fmtWhen(h.at)} · {h.by?.name ?? 'System'}
                  </p>
                  {note && <p className="mt-0.5 text-[var(--text-secondary)]">“{note}”</p>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

export default function SuggestionEntryPage() {
  const params = useParams<{ id: string }>();
  const id = String(params.id);
  const router = useRouter();
  const qc = useQueryClient();
  const backHref = useListHref(ROUTES.SUPER_ADMIN.SUGGESTIONS);
  const { can } = usePermissions();
  const canReview = can(PERM.SUGGESTIONS_REVIEW);
  const canEdit = can(PERM.SUGGESTIONS_EDIT);
  const canDelete = can(PERM.SUGGESTIONS_DELETE);
  const canRecords = can(PERM.SUGGESTIONS_RECORDS);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['suggestions-admin', 'entry', id],
    queryFn: () => svc.entry(id),
    refetchInterval: (q) => {
      const state = q.state.data?.rewrite?.state;
      return state === 'queued' || state === 'running' ? 5_000 : false;
    },
  });
  const overview = useQuery({
    queryKey: ['suggestions-admin', 'overview'],
    queryFn: () => svc.overview(),
    staleTime: 60_000,
  });
  const livePeople = overview.data?.liveRule.people ?? 2;

  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState<{ target?: PickedEntry | null } | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [unmerging, setUnmerging] = useState<{ id: string; text: string } | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['suggestions-admin'] });
    qc.invalidateQueries({ queryKey: ['nav-counters'] });
  };

  async function act(fn: () => Promise<unknown>, done: string) {
    try {
      await fn();
      showToast.success(done);
      refresh();
    } catch (err) {
      showToast.error(errorOf(err).message);
    }
  }

  if (isLoading) {
    return (
      <DashboardLayout
        requiredRole={['ADMIN', 'SUPER_ADMIN']}
        requiredPermission={PERM.SUGGESTIONS_VIEW}
      >
        <div className="flex items-center justify-center gap-2 py-24 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Loading…
        </div>
      </DashboardLayout>
    );
  }
  if (isError || !data) {
    return (
      <DashboardLayout
        requiredRole={['ADMIN', 'SUPER_ADMIN']}
        requiredPermission={PERM.SUGGESTIONS_VIEW}
      >
        <div className="space-y-3 py-16 text-center">
          <p className="text-sm text-[var(--text-muted)]">This entry doesn’t exist any more.</p>
          <Link href={backHref} className="text-primary text-sm font-medium hover:underline">
            Back to the lists
          </Link>
        </div>
      </DashboardLayout>
    );
  }

  const e = data.entry;
  const isSpelling = e.status === 'MERGED';
  const rewrite = data.rewrite;

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.SUGGESTIONS_VIEW}
    >
      <div className="space-y-5">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1 text-sm text-[var(--text-secondary)] hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> Suggestion lists
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm text-[var(--text-muted)]">{e.listLabel}</p>
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold break-words text-[var(--text)]">
              {e.text}
              {e.pinned && <Pin className="text-primary h-5 w-5" aria-label="Pinned" />}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge variant={STATUS_BADGE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
              <Badge variant={e.live ? 'success' : 'neutral'}>
                {e.live ? 'Offered to everyone' : 'Not offered'}
              </Badge>
              <span className="text-xs text-[var(--text-muted)]">
                {SOURCE_LABEL[e.source]} · added {fmtWhen(e.createdAt)}
                {e.createdBy?.name ? ` by ${e.createdBy.name}` : ''}
                {e.region ? ` · ${e.region}` : ''}
                {e.parent ? ` · ${e.parent}` : ''}
              </span>
            </div>
            <p className="mt-2 max-w-3xl text-sm text-[var(--text-secondary)]">
              {offeredBecause(e, livePeople)}
            </p>
            {e.reviewedAt && (
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Reviewed {fmtWhen(e.reviewedAt)}
                {e.reviewedBy?.name ? ` by ${e.reviewedBy.name}` : ''}
                {e.reviewNote ? `: “${e.reviewNote}”` : ''}
              </p>
            )}
            {isSpelling && e.mergedInto && (
              <Link
                href={ROUTES.SUPER_ADMIN.SUGGESTION(e.mergedInto.id)}
                className="text-primary mt-2 inline-flex items-center gap-1 text-sm font-medium hover:underline"
              >
                Open “{e.mergedInto.text}” <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {isSpelling ? (
              canEdit && (
                <Button
                  variant="outline"
                  leftIcon={<Undo2 className="h-4 w-4" />}
                  onClick={() => setUnmerging({ id: e.id, text: e.text })}
                >
                  Undo the merge
                </Button>
              )
            ) : (
              <>
                {canReview && e.status !== 'APPROVED' && (
                  <Button
                    leftIcon={<Check className="h-4 w-4" />}
                    onClick={() =>
                      act(() => svc.review(e.id, 'approve'), 'Approved: offered to everyone')
                    }
                  >
                    Approve
                  </Button>
                )}
                {canReview && e.status !== 'REJECTED' && (
                  <Button
                    variant="outline"
                    leftIcon={<X className="h-4 w-4" />}
                    onClick={() => setRejecting(true)}
                  >
                    Reject
                  </Button>
                )}
                {canReview && e.status !== 'PENDING' && (
                  <Button
                    variant="ghost"
                    leftIcon={<RotateCcw className="h-4 w-4" />}
                    onClick={() =>
                      act(() => svc.review(e.id, 'review'), 'Waiting for review again')
                    }
                  >
                    Back to review
                  </Button>
                )}
                {canEdit && (
                  <>
                    <Button
                      variant="outline"
                      leftIcon={<Pencil className="h-4 w-4" />}
                      onClick={() => setEditing(true)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      leftIcon={<GitMerge className="h-4 w-4" />}
                      onClick={() => setMerging({})}
                    >
                      Merge into…
                    </Button>
                    {e.status !== 'REJECTED' && (
                      <Button
                        variant="ghost"
                        leftIcon={
                          e.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />
                        }
                        onClick={() =>
                          act(() => svc.pin(e.id, !e.pinned), e.pinned ? 'Unpinned' : 'Pinned')
                        }
                      >
                        {e.pinned ? 'Unpin' : 'Pin'}
                      </Button>
                    )}
                  </>
                )}
              </>
            )}
            {canDelete && (
              <Button
                variant="ghost"
                leftIcon={<Trash2 className="h-4 w-4" />}
                onClick={() => setDeleting(true)}
                className="text-[var(--error)]"
              >
                Delete
              </Button>
            )}
          </div>
        </div>

        {rewrite && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text-secondary)]">
            {rewrite.state === 'done' ? (
              <>
                Records updated {fmtWhen(rewrite.at)}:{' '}
                {plural(rewrite.changed?.candidates ?? 0, 'candidate', 'candidates')},{' '}
                {plural(rewrite.changed?.companies ?? 0, 'company', 'companies')} and{' '}
                {plural(rewrite.changed?.jobs ?? 0, 'job', 'jobs')} now hold the new spelling.
              </>
            ) : (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Changing the spelling in records
                {rewrite.total !== undefined
                  ? `: ${fmtNum(rewrite.done ?? 0)} of ${fmtNum(rewrite.total)}`
                  : '…'}
              </span>
            )}
          </div>
        )}

        {!isSpelling && <UsageNumbers detail={data} />}

        <div className="grid gap-4 lg:grid-cols-2">
          <Card
            padding="md"
            header={<h2 className="font-semibold text-[var(--text)]">Where it’s used</h2>}
          >
            {data.usage.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">
                {isSpelling
                  ? 'Its uses count for the entry it’s a spelling of.'
                  : 'No record uses it now.'}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border)] text-sm">
                {data.usage.map((u) => (
                  <li
                    key={`${u.kind}:${u.field}:${u.fromFeed}`}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <span className="min-w-0 text-[var(--text)]">
                      {KIND_LABEL[u.kind]}: {u.label}
                      {u.fromFeed && (
                        <span className="text-xs text-[var(--text-muted)]"> (job feeds)</span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums">{fmtNum(u.count)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card
            padding="md"
            header={<h2 className="font-semibold text-[var(--text)]">Spellings</h2>}
          >
            <ul className="divide-y divide-[var(--border)] text-sm">
              <li className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 font-medium text-[var(--text)]">
                  {e.text}{' '}
                  <span className="text-xs font-normal text-[var(--text-muted)]">(its own)</span>
                </span>
                <span className="shrink-0 tabular-nums">
                  {plural(data.ownUses, 'record', 'records')}
                </span>
              </li>
              {data.spellings.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                  <Link
                    href={ROUTES.SUPER_ADMIN.SUGGESTION(s.id)}
                    className="hover:text-primary min-w-0 break-words text-[var(--text)]"
                  >
                    {s.text}
                  </Link>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="tabular-nums">{plural(s.uses, 'record', 'records')}</span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setUnmerging({ id: s.id, text: s.text })}
                        className="text-primary text-xs font-medium hover:underline"
                      >
                        Undo merge
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {data.spellings.length === 0 && !isSpelling && (
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                No other spelling is merged into it. Merge one from its own page, or rename this
                entry: the old spelling stays as another spelling of it.
              </p>
            )}
          </Card>
        </div>

        {data.groups.length > 0 && (
          <Card
            padding="md"
            header={
              <h2 className="font-semibold text-[var(--text)]">Contextual lists that show it</h2>
            }
          >
            <ul className="flex flex-wrap gap-2">
              {data.groups.map((g) => (
                <li key={g.key}>
                  <Link
                    href={`${ROUTES.SUPER_ADMIN.SUGGESTIONS}?tab=contextual&group=${encodeURIComponent(g.key)}`}
                    className="hover:border-primary/40 inline-flex rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--text)]"
                  >
                    {g.label}
                    <span className="ml-1 text-[var(--text-muted)]">#{g.position + 1}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {!isSpelling && <RecordsUsing id={e.id} />}
        <History id={e.id} />
      </div>

      <EditEntryDialog
        entry={e}
        isOpen={editing}
        onClose={() => setEditing(false)}
        onSaved={refresh}
        canChangeRecords={canRecords}
        onMergeInstead={(existing) => {
          setEditing(false);
          setMerging({
            target: { id: existing.id, text: existing.text, status: existing.status, useCount: 0 },
          });
        }}
      />
      <MergeDialog
        entries={[e]}
        list={e.category}
        isOpen={merging !== null}
        onClose={() => setMerging(null)}
        presetTarget={merging?.target ?? null}
        canChangeRecords={canRecords}
        onDone={async (targetId, updateRecords) => {
          try {
            const r = await svc.merge(e.id, targetId, updateRecords);
            showToast.success(
              r.rewrite?.queued
                ? 'Merged. The records that hold this spelling are being changed.'
                : 'Merged',
            );
            refresh();
            router.push(ROUTES.SUPER_ADMIN.SUGGESTION(targetId));
          } catch (err) {
            showToast.error(errorOf(err).message);
          }
        }}
      />
      <NoteDialog
        isOpen={rejecting}
        onClose={() => setRejecting(false)}
        title={`Reject “${e.text}”`}
        message="It will be offered to no one. What people already saved stays on their records; you can approve it again later."
        confirmLabel="Reject"
        danger
        onConfirm={(note) =>
          act(() => svc.review(e.id, 'reject', note), 'Rejected: offered to no one')
        }
      />
      <ConfirmDialog
        isOpen={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={async () => {
          try {
            await svc.remove(e.id);
            showToast.success(`“${e.text}” deleted`);
            refresh();
            router.push(backHref);
          } catch (err) {
            showToast.error(errorOf(err).message);
          } finally {
            setDeleting(false);
          }
        }}
        title={`Delete “${e.text}”`}
        message="Delete it for good? Only an entry nothing uses can be deleted: no record holds it, and no other spelling or contextual list points at it. A deleted starter entry doesn't come back; if someone types it later, it comes back as new, for review."
        confirmLabel="Delete"
        variant="danger"
      />
      <ConfirmDialog
        isOpen={unmerging !== null}
        onClose={() => setUnmerging(null)}
        onConfirm={async () => {
          if (!unmerging) return;
          await act(() => svc.unmerge(unmerging.id), `“${unmerging.text}” is its own entry again`);
          setUnmerging(null);
        }}
        title={`Undo the merge of “${unmerging?.text ?? ''}”`}
        message="It becomes its own entry again: approved if it came from the starter lists or an admin, otherwise waiting for review. The records that hold this spelling count for it again."
        confirmLabel="Undo the merge"
        variant="warning"
      />
    </DashboardLayout>
  );
}
