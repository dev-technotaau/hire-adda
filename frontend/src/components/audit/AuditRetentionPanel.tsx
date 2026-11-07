'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Gavel, Hourglass } from 'lucide-react';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import DatePicker from '@/components/ui/DatePicker';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { formatDate } from '@/lib/utils';
import { auditService } from '@/services/audit.service';

const CLASS_LABEL = {
  LONG: 'Security, admin and finance',
  STANDARD: 'User actions',
  SHORT: 'Data access',
} as const;

const errorText = (err: unknown) =>
  (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error
    ?.message ?? 'That did not work.';

/** How long entries are kept, legal holds that keep them longer, and the monthly archives. */
export default function AuditRetentionPanel({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const retention = useQuery({
    queryKey: ['admin', 'audit', 'retention'],
    queryFn: () => auditService.retention(),
  });
  const holds = useQuery({
    queryKey: ['admin', 'audit', 'holds'],
    queryFn: () => auditService.holds(),
  });
  const archives = useQuery({
    queryKey: ['admin', 'audit', 'archives'],
    queryFn: () => auditService.archives(),
  });

  const [hold, setHold] = useState({
    name: '',
    reason: '',
    entity: '',
    entityId: '',
    actorId: '',
    from: '',
    to: '',
  });
  const createHold = useMutation({
    mutationFn: () =>
      auditService.createHold({
        name: hold.name,
        reason: hold.reason,
        entity: hold.entity || null,
        entityId: hold.entityId || null,
        actorId: hold.actorId || null,
        from: hold.from ? `${hold.from}T00:00:00+05:30` : null,
        to: hold.to ? `${hold.to}T23:59:59.999+05:30` : null,
      }),
    onSuccess: (h) => {
      showToast.success(
        `Hold placed: it keeps ${h.matched?.toLocaleString('en-IN') ?? 'the'} entries it matches today, and any to come.`,
      );
      setHold({ name: '', reason: '', entity: '', entityId: '', actorId: '', from: '', to: '' });
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit', 'holds'] });
    },
    onError: (err) => showToast.error(errorText(err)),
  });
  const release = useMutation({
    mutationFn: (id: string) => auditService.releaseHold(id),
    onSuccess: () => {
      showToast.success('Hold released: its entries follow their retention again.');
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit', 'holds'] });
    },
    onError: (err) => showToast.error(errorText(err)),
  });
  const restore = useMutation({
    mutationFn: (id: string) => auditService.restoreArchive(id),
    onSuccess: (r) => {
      showToast.success(
        `${r.restored.toLocaleString('en-IN')} entries restored for 30 days (${r.alreadyThere.toLocaleString('en-IN')} were still here).`,
      );
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
    onError: (err) => showToast.error(errorText(err)),
  });

  return (
    <div className="space-y-6">
      {retention.data ? (
        <RetentionCard
          key={JSON.stringify(retention.data)}
          initial={retention.data}
          canManage={canManage}
        />
      ) : (
        <Skeleton variant="rect" height={160} />
      )}

      <Card>
        <p className="mb-1 flex items-center gap-2 text-sm font-medium text-[var(--text)]">
          <Gavel className="h-4 w-4" /> Legal holds
        </p>
        <p className="mb-4 text-xs text-[var(--text-secondary)]">
          A hold keeps entries past their retention: about a record, by a person, in a period, or
          any mix. Nothing it matches is deleted, nor any archive of a month it reaches, until it is
          released.
        </p>
        {canManage && (
          <div className="mb-5 grid gap-3 rounded-lg border border-[var(--border)] p-3 sm:grid-cols-2 lg:grid-cols-3">
            <Input
              label="Name"
              value={hold.name}
              onChange={(e) => setHold({ ...hold, name: e.target.value })}
              placeholder="e.g. Dispute with ACME, Nov 2026"
            />
            <Input
              label="Record type (optional)"
              value={hold.entity}
              onChange={(e) => setHold({ ...hold, entity: e.target.value })}
              placeholder="e.g. User, Order"
            />
            <Input
              label="Record id (optional)"
              value={hold.entityId}
              onChange={(e) => setHold({ ...hold, entityId: e.target.value })}
            />
            <Input
              label="Person's id (optional)"
              value={hold.actorId}
              onChange={(e) => setHold({ ...hold, actorId: e.target.value })}
            />
            <DatePicker
              label="From (optional)"
              value={hold.from}
              onChange={(v) => setHold({ ...hold, from: v })}
            />
            <DatePicker
              label="To (optional)"
              value={hold.to}
              onChange={(v) => setHold({ ...hold, to: v })}
            />
            <div className="sm:col-span-2 lg:col-span-3">
              <Textarea
                label="Reason"
                rows={2}
                value={hold.reason}
                onChange={(e) => setHold({ ...hold, reason: e.target.value })}
                placeholder="Why these entries must be kept, and for whom"
              />
            </div>
            <div>
              <Button
                size="sm"
                isLoading={createHold.isPending}
                disabled={!hold.name.trim() || hold.reason.trim().length < 5}
                onClick={() => createHold.mutate()}
              >
                Place hold
              </Button>
            </div>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="px-3 py-2">Hold</th>
                <th className="px-3 py-2">Keeps</th>
                <th className="px-3 py-2">Placed</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {(holds.data ?? []).map((h) => (
                <tr key={h.id}>
                  <td className="px-3 py-1.5">
                    <div className="font-medium text-[var(--text)]">{h.name}</div>
                    <div className="text-xs text-[var(--text-muted)]">{h.reason}</div>
                  </td>
                  <td className="px-3 py-1.5 text-xs text-[var(--text-secondary)]">
                    {[
                      h.entity && `${h.entity}${h.entityId ? ` ${h.entityId}` : ''}`,
                      !h.entity && h.entityId && `record ${h.entityId}`,
                      h.actorId && `by ${h.actorId}`,
                      (h.from || h.to) &&
                        `${h.from ? formatDate(h.from, 'MMM dd, yyyy') : 'the start'} to ${h.to ? formatDate(h.to, 'MMM dd, yyyy') : 'now'}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </td>
                  <td className="px-3 py-1.5 text-xs whitespace-nowrap">
                    {formatDate(h.createdAt, 'MMM dd, yyyy')}
                  </td>
                  <td className="px-3 py-1.5">
                    {h.releasedAt ? (
                      <Badge variant="neutral" size="sm">
                        Released {formatDate(h.releasedAt, 'MMM dd, yyyy')}
                      </Badge>
                    ) : (
                      <Badge variant="warning" size="sm">
                        Active
                      </Badge>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    {canManage && !h.releasedAt && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          if (
                            await confirmDialog({
                              title: 'Release this hold?',
                              message:
                                'Its entries follow their retention again: any past it are deleted at the next nightly run.',
                              confirmLabel: 'Release',
                              variant: 'danger',
                            })
                          ) {
                            release.mutate(h.id);
                          }
                        }}
                      >
                        Release
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {(holds.data ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-[var(--text-muted)]">
                    No legal holds.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <p className="mb-1 flex items-center gap-2 text-sm font-medium text-[var(--text)]">
          <Archive className="h-4 w-4" /> Monthly archives
        </p>
        <p className="mb-4 text-xs text-[var(--text-secondary)]">
          {archives.data?.configured === false
            ? 'The private archive bucket is not set up yet, so nothing is archived or taken out of the database.'
            : 'Each closed month is written to the private audit bucket, signed with the seal key. Restoring one brings its entries back for searching for 30 days.'}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="px-3 py-2">Month</th>
                <th className="px-3 py-2">Kind</th>
                <th className="px-3 py-2 text-right">Entries</th>
                <th className="px-3 py-2">Kept until</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {(archives.data?.items ?? []).map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-1.5 font-mono text-xs">{a.month}</td>
                  <td className="px-3 py-1.5 text-xs">
                    {CLASS_LABEL[a.retention as keyof typeof CLASS_LABEL] ?? a.retention}
                  </td>
                  <td className="px-3 py-1.5 text-right">{a.rowCount.toLocaleString('en-IN')}</td>
                  <td className="px-3 py-1.5 text-xs whitespace-nowrap">
                    {formatDate(a.expiresAt, 'MMM dd, yyyy')}
                  </td>
                  <td className="px-3 py-1.5">
                    {a.deletedAt ? (
                      <Badge variant="neutral" size="sm">
                        Deleted at its retention end
                      </Badge>
                    ) : a.restoredAt ? (
                      <Badge variant="accent" size="sm">
                        Restored {formatDate(a.restoredAt, 'MMM dd')}
                      </Badge>
                    ) : (
                      <Badge variant="success" size="sm">
                        Archived
                      </Badge>
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    {canManage && !a.deletedAt && (
                      <Button
                        size="sm"
                        variant="outline"
                        isLoading={restore.isPending && restore.variables === a.id}
                        onClick={() => restore.mutate(a.id)}
                      >
                        Restore
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {(archives.data?.items ?? []).length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-[var(--text-muted)]">
                    No archives yet: a month is archived from the 4th of the next.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function RetentionCard({
  initial,
  canManage,
}: {
  initial: {
    retentionMonths: { LONG: number; STANDARD: number; SHORT: number };
    hotMonths: number;
  };
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const [months, setMonths] = useState(initial.retentionMonths);
  const [hot, setHot] = useState(initial.hotMonths);

  const saveRetention = useMutation({
    mutationFn: () => auditService.updateRetention({ retentionMonths: months, hotMonths: hot }),
    onSuccess: () => {
      showToast.success('Retention saved.');
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit', 'retention'] });
    },
    onError: (err) => showToast.error(errorText(err)),
  });

  return (
    <Card>
      <p className="mb-1 flex items-center gap-2 text-sm font-medium text-[var(--text)]">
        <Hourglass className="h-4 w-4" /> How long entries are kept
      </p>
      <p className="mb-4 text-xs text-[var(--text-secondary)]">
        Each kind is kept this long, then deleted, unless a legal hold keeps it. Entries stay
        searchable here for the months below, then live in the monthly archives (which can be
        restored) until their time is up.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(Object.keys(CLASS_LABEL) as Array<keyof typeof CLASS_LABEL>).map((cls) => (
          <Input
            key={cls}
            type="number"
            min={1}
            max={240}
            label={`${CLASS_LABEL[cls]} (months)`}
            value={String(months[cls])}
            disabled={!canManage}
            onChange={(e) => setMonths({ ...months, [cls]: Number(e.target.value) || 1 })}
            helperText={`${(months[cls] / 12).toFixed(months[cls] % 12 ? 1 : 0)} years`}
          />
        ))}
        <Input
          type="number"
          min={3}
          max={240}
          label="Searchable here (months)"
          value={String(hot)}
          disabled={!canManage}
          onChange={(e) => setHot(Number(e.target.value) || 3)}
        />
      </div>
      {canManage && (
        <div className="mt-4">
          <Button
            size="sm"
            isLoading={saveRetention.isPending}
            onClick={async () => {
              if (
                await confirmDialog({
                  title: 'Change retention?',
                  message:
                    'Shorter retention deletes entries sooner, for good. This change is itself audited and alerts the super admins.',
                  confirmLabel: 'Save',
                  variant: 'warning',
                })
              ) {
                saveRetention.mutate();
              }
            }}
          >
            Save retention
          </Button>
        </div>
      )}
    </Card>
  );
}
