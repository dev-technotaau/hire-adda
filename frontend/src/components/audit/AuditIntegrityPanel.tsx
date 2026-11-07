'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Link2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/utils';
import { auditService } from '@/services/audit.service';

function Row({
  ok,
  title,
  children,
}: {
  ok: boolean | null;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 py-2">
      {ok === null ? (
        <ShieldAlert className="mt-0.5 h-4 w-4 text-[var(--text-muted)]" />
      ) : ok ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 text-green-600" />
      ) : (
        <ShieldAlert className="mt-0.5 h-4 w-4 text-amber-600" />
      )}
      <div>
        <p className="text-sm font-medium text-[var(--text)]">{title}</p>
        <p className="text-xs text-[var(--text-secondary)]">{children}</p>
      </div>
    </div>
  );
}

/** Seals, the chain and its off-site anchors, the database lock, and the daily checks. */
export default function AuditIntegrityPanel({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'audit', 'integrity'],
    queryFn: () => auditService.integrity(),
  });
  const run = useMutation({
    mutationFn: () => auditService.runIntegrity(),
    onSuccess: () => {
      showToast.success('Integrity check started: its result shows here in a few minutes.');
      setTimeout(
        () => queryClient.invalidateQueries({ queryKey: ['admin', 'audit', 'integrity'] }),
        60_000,
      );
    },
    onError: () => showToast.error('The check could not be started.'),
  });

  if (isLoading || !data) return <Skeleton variant="rect" height={240} />;
  const last = data.runs[0];
  const changed = last?.counts?.CHANGED ?? 0;
  const gaps = (last?.gaps?.chain?.length ?? 0) + (last?.gaps?.hours?.length ?? 0);

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm font-medium text-[var(--text)]">
            <ShieldCheck className="h-4 w-4" /> How the trail stands
          </p>
          {canManage && (
            <Button
              size="sm"
              variant="outline"
              isLoading={run.isPending}
              onClick={() => run.mutate()}
            >
              Check now
            </Button>
          )}
        </div>
        <div className="mt-2 divide-y divide-[var(--border)]">
          <Row ok={data.sealKey} title="Seals">
            {data.sealKey
              ? 'Every entry is sealed with the key as it is written: an edit in the database shows as Changed.'
              : 'AUDIT_SEAL_KEY is not set: entries are sealed without the key, which an edit could redo.'}
          </Row>
          <Row ok={data.chain.head !== null} title="Chain">
            {data.chain.head
              ? `Entry ${data.chain.head.seq} is the latest link (${data.chain.head.hash.slice(0, 20)}…); ${data.chain.unchained} entries wait to be chained (every 5 minutes); ${data.chain.tombstones} deleted at their retention end.`
              : 'Nothing chained yet: entries sealed with the key are chained every 5 minutes.'}
          </Row>
          <Row ok={data.chain.anchors.length > 0} title="Off-site anchors">
            {data.chain.anchors.length
              ? `The chain's head is kept outside the database every day: last ${data.chain.anchors[0].day} (entry ${data.chain.anchors[0].seq}) in ${data.chain.anchors[0].storedAt ?? 'the anchors table only'}.`
              : 'The first anchor is made the night after the first entries are chained.'}
          </Row>
          <Row ok={data.lock.trigger} title="Database lock">
            {data.lock.trigger
              ? 'In place: the database refuses to change or delete an entry, except the nightly archiving. It stops mistakes; a deliberate change is caught by the seals and the chain.'
              : 'The lock is not in the database yet (it comes with the migration).'}
          </Row>
          <Row
            ok={last ? changed === 0 && last.chainBreaks === 0 && gaps === 0 : null}
            title="Last check"
          >
            {last
              ? `${formatDate(last.finishedAt, 'MMM dd, yyyy HH:mm')}: ${last.checked.toLocaleString('en-IN')} seals and ${last.chainChecked.toLocaleString('en-IN')} links checked; ${changed} changed, ${last.chainBreaks} chain breaks, ${gaps} gaps.`
              : 'Not run yet: it runs every night at 03:45 IST.'}
          </Row>
        </div>
      </Card>

      <Card padding="sm">
        <p className="px-3 pt-3 text-sm font-medium text-[var(--text)]">Checks</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="px-3 py-2">Finished</th>
                <th className="px-3 py-2 text-right">Seals checked</th>
                <th className="px-3 py-2 text-right">Changed</th>
                <th className="px-3 py-2 text-right">Links checked</th>
                <th className="px-3 py-2 text-right">Breaks</th>
                <th className="px-3 py-2 text-right">Gaps</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {data.runs.map((r) => {
                const g = (r.gaps?.chain?.length ?? 0) + (r.gaps?.hours?.length ?? 0);
                return (
                  <tr key={r.id}>
                    <td className="px-3 py-1.5">
                      {formatDate(r.finishedAt, 'MMM dd, yyyy HH:mm')}
                    </td>
                    <td className="px-3 py-1.5 text-right">{r.checked.toLocaleString('en-IN')}</td>
                    <td className="px-3 py-1.5 text-right">
                      {r.counts?.CHANGED ? (
                        <Badge variant="error" size="sm">
                          {r.counts.CHANGED}
                        </Badge>
                      ) : (
                        0
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      {r.chainChecked.toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      {r.chainBreaks ? (
                        <Badge variant="error" size="sm">
                          {r.chainBreaks}
                        </Badge>
                      ) : (
                        0
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      {g ? (
                        <Badge variant="warning" size="sm">
                          {g}
                        </Badge>
                      ) : (
                        0
                      )}
                    </td>
                  </tr>
                );
              })}
              {data.runs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-[var(--text-muted)]">
                    No checks yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card padding="sm">
        <p className="flex items-center gap-2 px-3 pt-3 text-sm font-medium text-[var(--text)]">
          <Link2 className="h-4 w-4" /> Daily anchors
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="px-3 py-2">Day (IST)</th>
                <th className="px-3 py-2 text-right">Entry</th>
                <th className="px-3 py-2">Link</th>
                <th className="px-3 py-2 text-right">Entries that day</th>
                <th className="px-3 py-2">Kept in</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {data.chain.anchors.map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-1.5">{a.day}</td>
                  <td className="px-3 py-1.5 text-right font-mono text-xs">{a.seq}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{a.hash.slice(0, 28)}…</td>
                  <td className="px-3 py-1.5 text-right">{a.entries.toLocaleString('en-IN')}</td>
                  <td className="px-3 py-1.5 text-xs">{a.storedAt ?? 'the database only'}</td>
                </tr>
              ))}
              {data.chain.anchors.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-[var(--text-muted)]">
                    No anchors yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="flex items-center gap-1.5 px-3 pb-3 text-xs text-[var(--text-muted)]">
          <Lock className="h-3 w-3" /> Each anchor is also in the private audit bucket and posted to
          Slack and Discord, where a change in the database can&apos;t reach it.
        </p>
      </Card>
    </div>
  );
}
