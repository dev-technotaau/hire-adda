'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Check, Crown, Merge, Split, Unlink } from 'lucide-react';
import Button from '@/components/ui/Button';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import { DataTable } from '@/components/ui/data-table';
import {
  Check as CheckBox,
  ErrorBox,
  KV,
  Loading,
  Notice,
  Section,
  StatusBadge,
  T,
  XJ,
  XjPage,
  fmtDateTime,
  fmtNum,
  jobHref,
  useAct,
  useCan,
  useWatchBulkJob,
} from '@/components/super-admin/external-jobs/ui';
import {
  CATEGORY_LABEL,
  CLUSTER_STATUS_LABEL,
  LEGAL_BASIS_LABEL,
  MATCH_TYPE_LABEL,
} from '@/components/super-admin/external-jobs/labels';
import Tooltip from '@/components/ui/Tooltip';

const R = ROUTES.SUPER_ADMIN;

/** One duplicate cluster: swap the canonical copy, split, merge, "not a duplicate" (free-routes §3.16). */
export default function ClusterPage() {
  const { id } = useParams<{ id: string }>();
  const {
    data: c,
    isLoading,
    error,
    refetch,
  } = useQuery({ queryKey: [XJ, 'cluster', id], queryFn: () => xjService.cluster(id) });
  const [selected, setSelected] = useState<string[]>([]);
  const { act, busy } = useAct();
  const watchBulkJob = useWatchBulkJob();
  const { can } = useCan();
  const canDecide = can(PERM.EXTERNAL_JOBS_DUPLICATES_DECIDE);

  if (isLoading) {
    return (
      <XjPage title="Cluster" permission={PERM.EXTERNAL_JOBS_DUPLICATES_VIEW}>
        <Loading />
      </XjPage>
    );
  }
  if (error || !c) {
    return (
      <XjPage
        title="Cluster"
        permission={PERM.EXTERNAL_JOBS_DUPLICATES_VIEW}
        back={{ href: R.XJ_DUPLICATES, label: 'Duplicates' }}
      >
        <ErrorBox error={error ?? new Error('Cluster not found')} onRetry={() => refetch()} />
      </XjPage>
    );
  }

  const nativeWins = Boolean(c.native);

  async function notDuplicate(linkId: string, title: string) {
    const note = await promptDialog({
      title: `“${title}” is not a duplicate`,
      message:
        'It leaves the cluster, and the pair is remembered so they are never clustered again.',
      label: 'Note',
      confirmLabel: 'Not a duplicate',
    });
    if (note === null) return;
    const res = await act(
      `nd-${linkId}`,
      () => xjService.notDuplicate(id, linkId, note || undefined),
      { success: 'Split off and remembered' },
    );
    if (res?.jobId) watchBulkJob(res.jobId);
  }

  async function split() {
    const note = await promptDialog({
      title: `Split ${selected.length} cop${selected.length === 1 ? 'y' : 'ies'} out`,
      message:
        'They leave this cluster (remembered as different jobs) and are decided again on their own.',
      label: 'Note',
      confirmLabel: 'Split',
    });
    if (note === null) return;
    const res = await act('split', () => xjService.splitCluster(id, selected, note || undefined), {
      success: (r) => `${fmtNum(r.split)} split off`,
    });
    if (res) setSelected([]);
    if (res?.jobId) watchBulkJob(res.jobId);
  }

  async function merge() {
    const other = await promptDialog({
      title: 'Merge with another cluster',
      message:
        'Paste the other cluster’s id (from its page address). Its copies join this cluster and one winner is kept.',
      label: 'Other cluster id',
      confirmLabel: 'Merge',
      required: true,
    });
    if (other === null) return;
    await act('merge', () => xjService.mergeClusters(id, other.trim()), { success: 'Merged' });
  }

  return (
    <XjPage
      title={
        <span className="flex flex-wrap items-center gap-3">
          Duplicate cluster <StatusBadge value={c.status} label={CLUSTER_STATUS_LABEL[c.status]} />
        </span>
      }
      description={`${MATCH_TYPE_LABEL[c.matchType]} match, ${c.confidence}% confident · ${fmtNum(c.memberCount)} cop${c.memberCount === 1 ? 'y' : 'ies'}`}
      permission={PERM.EXTERNAL_JOBS_DUPLICATES_VIEW}
      back={{ href: R.XJ_DUPLICATES, label: 'Duplicates' }}
      actions={
        canDecide ? (
          <>
            {c.status !== 'REVIEWED' && c.status !== 'DISSOLVED' && (
              <Button
                size="sm"
                leftIcon={<Check className="h-4 w-4" />}
                isLoading={busy === 'confirm'}
                onClick={() =>
                  act('confirm', () => xjService.confirmCluster(id), { success: 'Marked reviewed' })
                }
              >
                Confirm as is
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Split className="h-4 w-4" />}
              disabled={!selected.length}
              isLoading={busy === 'split'}
              onClick={split}
            >
              Split selected
            </Button>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Merge className="h-4 w-4" />}
              isLoading={busy === 'merge'}
              onClick={merge}
            >
              Merge with…
            </Button>
          </>
        ) : null
      }
    >
      {c.native && (
        <Notice tone="info">
          A native job wins this cluster:{' '}
          <a
            href={jobHref(c.native.slug, c.native.id)}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium underline"
          >
            {c.native.title}
          </a>{' '}
          ({c.native.status.toLowerCase()}). A native job always wins; the external copies stay
          hidden.
        </Notice>
      )}
      <Section title="Cluster">
        <KV
          cols={4}
          items={[
            ['Match', MATCH_TYPE_LABEL[c.matchType]],
            ['Confidence', `${c.confidence}%`],
            ['Reviewed', c.reviewedAt ? fmtDateTime(c.reviewedAt) : 'Not yet'],
            ['Updated', fmtDateTime(c.updatedAt)],
          ]}
        />
      </Section>
      <Section
        title="Copies"
        description="Highest precedence first wins; ties go to the longer description, then the first seen."
        bodyClassName="p-0"
      >
        <div className="p-3">
          <DataTable
            id="xj-cluster-copies"
            data={[...c.members].sort(
              (a, b) => Number(b.canonical) - Number(a.canonical) || b.precedence - a.precedence,
            )}
            rowKey={(m) => m.id}
            exportCsv={`duplicate-${id}-copies`}
            searchPlaceholder="Search copies…"
            tableClassName={`${T.table} min-w-[1100px]`}
            headClassName={T.head}
            rowClassName={T.row}
            emptyText="No copies."
            columns={[
              {
                id: 'select',
                header: '',
                label: 'Select',
                pin: 'start',
                hideable: false,
                exportable: false,
                headerClassName: 'w-10 px-3 py-2.5',
                cellClassName: 'px-3 py-2.5 align-top',
                cell: (m) => (
                  <CheckBox
                    label={`Select ${m.title}`}
                    checked={selected.includes(m.id)}
                    onChange={(on) =>
                      setSelected((s) => (on ? [...s, m.id] : s.filter((x) => x !== m.id)))
                    }
                  />
                ),
              },
              {
                id: 'copy',
                header: 'Copy',
                value: (m) => m.displayTitle ?? m.title,
                searchText: (m) => [m.title, m.companyName, m.city].filter(Boolean).join(' '),
                headerClassName: T.th,
                cellClassName: `${T.td} max-w-sm`,
                cell: (m) => (
                  <>
                    <div className="flex items-center gap-1.5">
                      {m.canonical && (
                        <Crown className="h-4 w-4 shrink-0 text-amber-500" aria-label="Canonical" />
                      )}
                      <Tooltip
                        content={
                          m.displayTitle && m.displayTitle !== m.title
                            ? `Source title: ${m.title}`
                            : undefined
                        }
                        inline
                      >
                        <Link href={R.XJ_RECORD(m.id)} className={T.link}>
                          {m.displayTitle ?? m.title}
                        </Link>
                      </Tooltip>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {m.companyName}
                      {m.city ? ` · ${m.city}` : ''}
                    </div>
                    {m.jobPost && (
                      <a
                        href={jobHref(m.jobPost.slug, m.jobPost.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary text-xs hover:underline"
                      >
                        Job ({m.jobPost.status.toLowerCase()})
                      </a>
                    )}
                  </>
                ),
              },
              {
                id: 'company',
                header: 'Company',
                defaultHidden: true,
                value: (m) => m.companyName,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (m) => m.companyName,
              },
              {
                id: 'city',
                header: 'City',
                type: 'enum',
                defaultHidden: true,
                value: (m) => m.city,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (m) => m.city ?? '—',
              },
              {
                id: 'canonical',
                header: 'Public copy',
                type: 'boolean',
                filter: true,
                defaultHidden: true,
                value: (m) => m.canonical,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (m) => (m.canonical ? 'Yes' : 'No'),
              },
              {
                id: 'source',
                header: 'Source',
                type: 'enum',
                filter: true,
                value: (m) => m.source.displayName,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (m) => (
                  <>
                    {m.source.displayName}
                    <div className="text-xs text-[var(--text-muted)]">
                      {CATEGORY_LABEL[m.source.category]} · {LEGAL_BASIS_LABEL[m.source.legalBasis]}
                    </div>
                  </>
                ),
              },
              {
                id: 'precedence',
                header: 'Precedence',
                type: 'number',
                value: (m) => m.precedence,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (m) => m.precedence,
              },
              {
                id: 'description',
                header: 'Description',
                type: 'number',
                value: (m) => m.descriptionLength,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (m) => `${fmtNum(m.descriptionLength)} chars`,
              },
              {
                id: 'quality',
                header: 'Quality',
                type: 'number',
                value: (m) => m.qualityScore,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (m) => m.qualityScore,
              },
              {
                id: 'firstSeen',
                header: 'First seen',
                type: 'date',
                value: (m) => m.firstSeenAt,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (m) => fmtDateTime(m.firstSeenAt),
              },
              {
                id: 'state',
                header: 'State',
                type: 'enum',
                filter: true,
                value: (m) => m.state,
                headerClassName: T.th,
                cellClassName: T.td,
                cell: (m) => <StatusBadge value={m.state} />,
              },
              {
                id: 'actions',
                header: '',
                label: 'Actions',
                pin: 'end',
                exportable: false,
                headerClassName: T.th,
                cellClassName: `${T.td} text-right whitespace-nowrap`,
                cell: (m) =>
                  canDecide && (
                    <div className="flex justify-end gap-1">
                      {!m.canonical && !nativeWins && (
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<Crown className="h-3.5 w-3.5" />}
                          isLoading={busy === `swap-${m.id}`}
                          onClick={() =>
                            act(`swap-${m.id}`, () => xjService.swapCanonical(id, m.id), {
                              confirm: {
                                title: 'Make this the public copy',
                                message:
                                  'It is published and the current public copy becomes a duplicate.',
                                confirmLabel: 'Swap',
                              },
                              success: 'Swapped',
                            })
                          }
                        >
                          Make canonical
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<Unlink className="h-3.5 w-3.5" />}
                        isLoading={busy === `nd-${m.id}`}
                        onClick={() => notDuplicate(m.id, m.title)}
                      >
                        Not a duplicate
                      </Button>
                    </div>
                  ),
              },
            ]}
          />
        </div>
      </Section>
    </XjPage>
  );
}
