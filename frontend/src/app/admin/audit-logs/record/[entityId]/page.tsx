'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, History, Search } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Badge from '@/components/ui/Badge';
import { useUrlNumber, useUrlParam, useUrlSearch } from '@/hooks/use-url-state';
import { auditService } from '@/services/audit.service';
import AuditEntriesTable from '@/components/audit/AuditEntriesTable';
import AuditEntryModal from '@/components/audit/AuditEntryModal';
import { entityLabel } from '@/components/audit/audit-labels';

/** Everything that happened to one record, under any record type that names it (its id). */
export default function AuditRecordHistoryPage() {
  const params = useParams();
  const entityId = decodeURIComponent(String(params.entityId ?? ''));
  const [entity] = useUrlParam('entity', '');
  const [page, setPage] = useUrlNumber('page', 1);
  const [qInput, setQ, q] = useUrlSearch('q', { resetKeys: ['page'] });
  const [openEntry, setOpenEntry] = useUrlParam('entry', '');

  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'audit', 'history', entityId, entity, page, q],
    queryFn: () =>
      auditService.history(entityId, {
        entity: entity || undefined,
        page,
        limit: 50,
        q: q || undefined,
      }),
    enabled: Boolean(entityId),
  });

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="platform.audit_logs.view"
    >
      <div className="space-y-6">
        <Link
          href="/admin/audit-logs"
          className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-4 w-4" /> Audit logs
        </Link>
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <History className="h-6 w-6" /> History of this record
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {entity ? `${entityLabel(entity)} ` : ''}
            <span className="font-mono">{entityId}</span>: every audit entry that names it, newest
            first.
          </p>
          {data && data.entities.length > 1 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {data.entities.map((e) => (
                <Badge key={e.entity} variant="neutral" size="sm">
                  {entityLabel(e.entity)}: {e.count}
                </Badge>
              ))}
            </div>
          )}
        </div>
        <Card>
          <Input
            type="search"
            placeholder="Search this record's history…"
            value={qInput}
            onChange={(e) => setQ(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
          />
        </Card>
        <Card padding="sm">
          {isLoading ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} variant="rect" height={40} />
              ))}
            </div>
          ) : data && data.items.length > 0 ? (
            <AuditEntriesTable
              id="audit-record-history"
              entries={data.items}
              onOpen={(id) => setOpenEntry(id)}
            />
          ) : (
            <EmptyState
              icon={History}
              title="No entries for this record"
              description="Nothing in the audit trail names it (or none you can see)."
            />
          )}
        </Card>
        {data && (
          <Pagination
            currentPage={page}
            totalPages={data.totalPages}
            onPageChange={setPage}
            totalItems={data.total}
            pageSize={data.limit}
          />
        )}
        <AuditEntryModal
          entryId={openEntry || null}
          onClose={() => setOpenEntry('')}
          onOpen={(id) => setOpenEntry(id)}
        />
      </div>
    </DashboardLayout>
  );
}
