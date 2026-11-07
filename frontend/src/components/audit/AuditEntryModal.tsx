'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, History, Link2, User } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Badge from '@/components/ui/Badge';
import Skeleton from '@/components/ui/Skeleton';
import { formatDate } from '@/lib/utils';
import { auditService } from '@/services/audit.service';
import type { AuditEntry } from '@/types/audit';
import {
  ACTOR_TYPE_LABEL,
  CategoryDot,
  INTEGRITY,
  IntegrityBadge,
  OutcomeBadge,
  SEVERITY,
  actorFallback,
  entityLabel,
  personName,
} from './audit-labels';

const IST = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'medium',
  timeStyle: 'medium',
});

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
      <div className="text-sm font-medium break-all text-[var(--text)]">{children}</div>
    </div>
  );
}

const show = (value: unknown) => {
  if (value === null || value === undefined || value === '')
    return <span className="text-[var(--text-muted)]">empty</span>;
  if (typeof value === 'object') return <code className="text-xs">{JSON.stringify(value)}</code>;
  return String(value);
};

/** One entry, opened: everything it holds, the other entries of its request, and where to go next. */
export default function AuditEntryModal({
  entryId,
  onClose,
  onOpen,
}: {
  entryId: string | null;
  onClose: () => void;
  /** Open another entry (one of the same request) in its place */
  onOpen: (id: string) => void;
}) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['admin', 'audit', 'entry', entryId],
    queryFn: () => auditService.entry(entryId!),
    enabled: Boolean(entryId),
  });
  const entry = data?.entry;

  return (
    <Modal isOpen={Boolean(entryId)} onClose={onClose} title="Audit entry" size="xl">
      {isLoading || !entryId ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} variant="rect" height={32} />
          ))}
        </div>
      ) : isError || !entry ? (
        <p className="text-sm text-[var(--text-muted)]">
          This entry could not be opened: it may be one you can&apos;t see.
        </p>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-semibold text-[var(--text)]">{entry.label}</h3>
            <code className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
              {entry.action}
            </code>
            <OutcomeBadge outcome={entry.outcome} status={entry.details?.status} />
            <Badge variant={SEVERITY[entry.severity]?.variant ?? 'neutral'} size="sm">
              {SEVERITY[entry.severity]?.label ?? entry.severity}
            </Badge>
            <CategoryDot category={entry.category} />
          </div>
          {entry.reason && (
            <p className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text-secondary)]">
              <span className="font-medium text-[var(--text)]">Why: </span>
              {entry.reason}
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="When (IST)">{IST.format(new Date(entry.createdAt))}</Field>
            <Field label="When (UTC)">{entry.createdAt}</Field>
            <Field label="Who">
              {entry.user ? (
                <span>
                  {personName(entry)}{' '}
                  <span className="text-[var(--text-muted)]">{entry.user.email}</span>
                </span>
              ) : (
                actorFallback(entry)
              )}
            </Field>
            <Field label="As">
              {ACTOR_TYPE_LABEL[entry.actorType ?? 'UNKNOWN'] ?? entry.actorType}
              {entry.actorRole
                ? ` · ${entry.actorRole}`
                : entry.user
                  ? ` · ${entry.user.role} (now)`
                  : ''}
            </Field>
            <Field label="From">{entry.source ?? '-'}</Field>
            <Field label="Record">
              {entityLabel(entry.entity)}
              {entry.entityId ? (
                <span className="ml-1 font-mono text-xs text-[var(--text-muted)]">
                  {entry.entityId}
                </span>
              ) : (
                ''
              )}
            </Field>
            <Field label="IP address">{entry.ipAddress ?? '-'}</Field>
            <Field label="Location">
              {[entry.city, entry.country].filter(Boolean).join(', ') || '-'}
            </Field>
            <Field label="Device">{entry.userAgent ?? '-'}</Field>
            <Field label="Request">
              {entry.requestId ? <span className="font-mono text-xs">{entry.requestId}</span> : '-'}
            </Field>
            <Field label="Session">
              {entry.sessionId ? <span className="font-mono text-xs">{entry.sessionId}</span> : '-'}
            </Field>
            <Field label="Kept">
              {entry.retention === 'LONG'
                ? '8 years'
                : entry.retention === 'STANDARD'
                  ? '3 years'
                  : '1 year'}{' '}
              ({entry.categoryLabel})
            </Field>
          </div>

          <div className="rounded-lg border border-[var(--border)] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[var(--text-muted)]">Integrity</span>
              <IntegrityBadge status={entry.integrity?.status} />
              {entry.pseudonymisedAt && (
                <Badge variant="secondary" size="sm">
                  Pseudonymised {formatDate(entry.pseudonymisedAt, 'MMM dd, yyyy')}
                </Badge>
              )}
              {entry.restoredFrom && (
                <Badge variant="accent" size="sm">
                  Restored from an archive
                </Badge>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {entry.integrity ? INTEGRITY[entry.integrity.status].note : ''}
              {entry.integrity?.sealedAt && entry.integrity.status !== 'VERIFIED'
                ? ` Sealed ${formatDate(entry.integrity.sealedAt, 'MMM dd, yyyy HH:mm')}.`
                : ''}
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {data.chain.seq
                ? `Entry ${data.chain.seq} in the chain, link ${data.chain.hash?.slice(0, 24)}…`
                : 'Not in the chain yet (it is added within 5 minutes of sealing with the key).'}
              {entry.storedIntegrity && entry.integrityCheckedAt
                ? ` Last checked ${formatDate(entry.integrityCheckedAt, 'MMM dd, yyyy HH:mm')}: ${INTEGRITY[entry.storedIntegrity as keyof typeof INTEGRITY]?.label ?? entry.storedIntegrity}.`
                : ''}
            </p>
          </div>

          {entry.changes && Object.keys(entry.changes).length > 0 && (
            <div>
              <p className="mb-2 text-sm font-medium text-[var(--text)]">What changed</p>
              <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                <table className="w-full text-sm">
                  <thead className="bg-[var(--bg-secondary)] text-left text-xs text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2 font-medium">Field</th>
                      <th className="px-3 py-2 font-medium">Before</th>
                      <th className="px-3 py-2 font-medium">After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {Object.entries(entry.changes).map(([field, change]) => (
                      <tr key={field}>
                        <td className="px-3 py-2 font-mono text-xs text-[var(--text)]">{field}</td>
                        <td className="px-3 py-2 text-xs text-red-700 dark:text-red-300">
                          {show(change.before)}
                        </td>
                        <td className="px-3 py-2 text-xs text-green-700 dark:text-green-300">
                          {show(change.after)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {entry.details && (
            <div>
              <p className="mb-2 text-sm font-medium text-[var(--text)]">Details</p>
              <pre className="max-h-80 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 font-mono text-xs text-[var(--text-secondary)]">
                {JSON.stringify(entry.details, null, 2)}
              </pre>
            </div>
          )}

          {data.related.length > 0 && (
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-sm font-medium text-[var(--text)]">
                <Link2 className="h-4 w-4" /> Same request ({data.related.length})
              </p>
              <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                {data.related.map((r: AuditEntry) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => onOpen(r.id)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-[var(--bg-secondary)]"
                    >
                      <span className="flex items-center gap-2">
                        <span className="text-[var(--text)]">{r.label}</span>
                        <OutcomeBadge outcome={r.outcome} />
                      </span>
                      <span className="text-xs text-[var(--text-muted)]">
                        {formatDate(r.createdAt, 'HH:mm:ss')}{' '}
                        <ArrowRight className="inline h-3 w-3" />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap gap-3 border-t border-[var(--border)] pt-4 text-sm">
            {entry.entityId && (
              <Link
                href={`/admin/audit-logs/record/${encodeURIComponent(entry.entityId)}?entity=${encodeURIComponent(entry.entity)}`}
                className="text-primary inline-flex items-center gap-1.5 font-medium hover:underline"
              >
                <History className="h-4 w-4" /> History of this record
              </Link>
            )}
            {(entry.actorId ?? entry.performedBy) && (
              <Link
                href={`/admin/audit-logs/person/${encodeURIComponent((entry.actorId ?? entry.performedBy)!)}`}
                className="text-primary inline-flex items-center gap-1.5 font-medium hover:underline"
              >
                <User className="h-4 w-4" /> Activity of this person
              </Link>
            )}
            {entry.subjectId && entry.subjectId !== (entry.actorId ?? entry.performedBy) && (
              <Link
                href={`/admin/audit-logs/person/${encodeURIComponent(entry.subjectId)}`}
                className="text-primary inline-flex items-center gap-1.5 font-medium hover:underline"
              >
                <User className="h-4 w-4" /> Activity of the record owner
              </Link>
            )}
            {entry.requestId && (
              <Link
                href={`/admin/audit-logs?requestId=${encodeURIComponent(entry.requestId)}`}
                className="text-primary inline-flex items-center gap-1.5 font-medium hover:underline"
              >
                <Link2 className="h-4 w-4" /> Everything in this request
              </Link>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
