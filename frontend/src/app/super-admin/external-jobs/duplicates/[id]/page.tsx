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
} from '@/components/super-admin/external-jobs/ui';
import {
  CATEGORY_LABEL,
  CLUSTER_STATUS_LABEL,
  LEGAL_BASIS_LABEL,
  MATCH_TYPE_LABEL,
} from '@/components/super-admin/external-jobs/labels';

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
    await act(`nd-${linkId}`, () => xjService.notDuplicate(id, linkId, note || undefined), {
      success: 'Split off and remembered',
    });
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
        <div className="overflow-x-auto">
          <table className={`${T.table} min-w-[1100px]`}>
            <thead className={T.head}>
              <tr>
                <th className="w-10 px-3 py-2.5" />
                <th className={T.th}>Copy</th>
                <th className={T.th}>Source</th>
                <th className={T.th}>Precedence</th>
                <th className={T.th}>Description</th>
                <th className={T.th}>Quality</th>
                <th className={T.th}>First seen</th>
                <th className={T.th}>State</th>
                <th className={T.th} />
              </tr>
            </thead>
            <tbody>
              {[...c.members]
                .sort(
                  (a, b) =>
                    Number(b.canonical) - Number(a.canonical) || b.precedence - a.precedence,
                )
                .map((m) => (
                  <tr key={m.id} className={T.row}>
                    <td className="px-3 py-2.5 align-top">
                      <CheckBox
                        label={`Select ${m.title}`}
                        checked={selected.includes(m.id)}
                        onChange={(on) =>
                          setSelected((s) => (on ? [...s, m.id] : s.filter((x) => x !== m.id)))
                        }
                      />
                    </td>
                    <td className={`${T.td} max-w-sm`}>
                      <div className="flex items-center gap-1.5">
                        {m.canonical && (
                          <Crown
                            className="h-4 w-4 shrink-0 text-amber-500"
                            aria-label="Canonical"
                          />
                        )}
                        <Link href={R.XJ_RECORD(m.id)} className={T.link}>
                          {m.title}
                        </Link>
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
                    </td>
                    <td className={T.td}>
                      {m.source.displayName}
                      <div className="text-xs text-[var(--text-muted)]">
                        {CATEGORY_LABEL[m.source.category]} ·{' '}
                        {LEGAL_BASIS_LABEL[m.source.legalBasis]}
                      </div>
                    </td>
                    <td className={T.td}>{m.precedence}</td>
                    <td className={T.td}>{fmtNum(m.descriptionLength)} chars</td>
                    <td className={T.td}>{m.qualityScore}</td>
                    <td className={T.td}>{fmtDateTime(m.firstSeenAt)}</td>
                    <td className={T.td}>
                      <StatusBadge value={m.state} />
                    </td>
                    <td className={`${T.td} text-right whitespace-nowrap`}>
                      {canDecide && (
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
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Section>
    </XjPage>
  );
}
