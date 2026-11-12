'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Search, User } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Badge from '@/components/ui/Badge';
import { useUrlList, useUrlNumber, useUrlParam, useUrlSearch } from '@/hooks/use-url-state';
import { auditService } from '@/services/audit.service';
import AuditEntriesTable from '@/components/audit/AuditEntriesTable';
import AuditEntryModal from '@/components/audit/AuditEntryModal';
import { CATEGORY_LABEL, OUTCOME } from '@/components/audit/audit-labels';

/**
 * What one person did, and what was done to their account: their entries
 * (kept after the account is deleted), entries about the account, and
 * sign-ins tried with its email address.
 */
export default function AuditPersonActivityPage() {
  const params = useParams();
  const userId = decodeURIComponent(String(params.userId ?? ''));
  const [page, setPage] = useUrlNumber('page', 1);
  const [qInput, setQ, q] = useUrlSearch('q', { resetKeys: ['page'] });
  const [outcomes, setOutcomes] = useUrlList<string>('outcome');
  const [categories, setCategories] = useUrlList<string>('category');
  const [openEntry, setOpenEntry] = useUrlParam('entry', '');

  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'audit', 'person', userId, page, q, outcomes, categories],
    queryFn: () =>
      auditService.person(userId, {
        page,
        limit: 50,
        ...(q && { q }),
        ...(outcomes.length && { outcomes }),
        ...(categories.length && { categories }),
      }),
    enabled: Boolean(userId),
  });
  const person = data?.person;
  const name = person
    ? [person.firstName, person.lastName].filter(Boolean).join(' ') || person.email
    : null;

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[
        'platform.audit_logs.view',
        'users.candidates.activity.audit',
        'users.employers.activity.audit',
      ]}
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
            <User className="h-6 w-6" /> Activity of {name ?? 'this person'}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {person ? `${person.email} · ${person.role}` : `A deleted account (${userId})`}: what
            they did, what was done to their account, and sign-ins tried with their address.
          </p>
          {data && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Badge variant="neutral" size="sm">
                {data.total.toLocaleString('en-IN')} entries
              </Badge>
              {data.failed > 0 && (
                <Badge variant="error" size="sm">
                  {data.failed.toLocaleString('en-IN')} failed
                </Badge>
              )}
            </div>
          )}
        </div>
        <Card>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              type="search"
              placeholder="Search their activity…"
              value={qInput}
              onChange={(e) => setQ(e.target.value)}
              leftIcon={<Search className="h-4 w-4" />}
            />
            <Select
              multiple
              options={Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label }))}
              value={categories}
              onChange={(v) => {
                setCategories(v);
                setPage(1);
              }}
              placeholder="Any kind"
            />
            <Select
              multiple
              options={Object.entries(OUTCOME).map(([value, o]) => ({ value, label: o.label }))}
              value={outcomes}
              onChange={(v) => {
                setOutcomes(v);
                setPage(1);
              }}
              placeholder="Any outcome"
            />
          </div>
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
              id="audit-person-activity"
              entries={data.items}
              onOpen={(id) => setOpenEntry(id)}
            />
          ) : (
            <EmptyState
              icon={User}
              title="No activity"
              description="Nothing in the audit trail for this person (or none you can see)."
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
