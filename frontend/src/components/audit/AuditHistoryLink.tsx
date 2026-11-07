'use client';

import Link from 'next/link';
import { History } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { usePermissions } from '@/hooks/use-permissions';

/**
 * "History of this record" / "Activity of this person": the audit trail for
 * what a staff page shows. Shown only to staff who can read the trail (a
 * candidate's or employer's own activity key opens their Activity).
 */
export default function AuditHistoryLink({
  kind,
  id,
  entity,
  className,
}: {
  kind: 'record' | 'person';
  id: string | null | undefined;
  /** The record's type, e.g. JobPost (record history only) */
  entity?: string;
  className?: string;
}) {
  const role = useAuthStore((s) => s.user?.role);
  const { can } = usePermissions();
  if (!id) return null;
  const allowed =
    role === 'SUPER_ADMIN' ||
    (role === 'ADMIN' &&
      (can('platform.audit_logs.view') ||
        (kind === 'person' &&
          (can('users.candidates.activity.audit') || can('users.employers.activity.audit')))));
  if (!allowed) return null;
  const href =
    kind === 'person'
      ? `/admin/audit-logs/person/${encodeURIComponent(id)}`
      : `/admin/audit-logs/record/${encodeURIComponent(id)}${entity ? `?entity=${encodeURIComponent(entity)}` : ''}`;
  return (
    <Link
      href={href}
      className={
        className ??
        'text-primary inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap hover:underline'
      }
    >
      <History className="h-4 w-4" />
      {kind === 'person' ? 'Audit activity' : 'Audit history'}
    </Link>
  );
}
