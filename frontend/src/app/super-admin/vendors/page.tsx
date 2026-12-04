'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Search,
  Building2,
  ArrowRight,
  BadgeCheck,
  EyeOff,
  Star,
  Mail,
  Activity,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Pagination from '@/components/ui/Pagination';
import Spinner from '@/components/ui/Spinner';
import EmptyState from '@/components/ui/EmptyState';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import { superAdminVendorsService } from '@/services/super-admin-vendors.service';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';

type FilterTrio = 'any' | 'yes' | 'no';
const TRIO: readonly FilterTrio[] = ['any', 'yes', 'no'];

export default function SuperAdminVendorsPage() {
  // Search, filters, sort and page live in the address, so a reload or coming
  // back from a vendor finds the list as it was left
  const [query, setQuery] = useUrlSearch('q');
  const [verified, setVerified] = useUrlParam<FilterTrio>('verified', 'any', TRIO);
  const [pub, setPub] = useUrlParam<FilterTrio>('public', 'any', TRIO);
  const [staffHidden, setStaffHidden] = useUrlParam<FilterTrio>('hidden', 'any', TRIO);
  const [activeSub, setActiveSub] = useUrlParam<FilterTrio>('subscribed', 'any', TRIO);
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', 25);
  const [sort, setSort] = useUrlServerSort();
  // The activity page names employers: the vendor leads permission
  const { can } = usePermissions();
  const canSeeActivity = can(PERM.VENDORS_LEADS) && can(PERM.VENDORS_VIEW);

  const trio = (v: FilterTrio): boolean | undefined =>
    v === 'yes' ? true : v === 'no' ? false : undefined;

  const { data, isLoading } = useQuery({
    queryKey: [
      'super-admin',
      'vendors',
      { query, verified, pub, staffHidden, activeSub, page, pageSize, sort },
    ],
    queryFn: () =>
      superAdminVendorsService.list({
        query: query || undefined,
        isVerified: trio(verified),
        isPublic: trio(pub),
        hiddenByAdmin: trio(staffHidden),
        hasActiveSub: trio(activeSub),
        ...sortParams(sort),
        page,
        limit: pageSize,
      }),
  });

  type VendorRow = NonNullable<typeof data>['items'][number];
  const columns: DataTableColumn<VendorRow>[] = [
    {
      id: 'vendor',
      header: 'Vendor',
      sortKey: 'vendor',
      value: (v) => v.businessName,
      searchText: (v) => v.slug,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (v) => (
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 flex-none items-center justify-center overflow-hidden rounded-md bg-[var(--bg-secondary)]">
            {v.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={v.logo} alt={v.businessName} className="h-full w-full object-contain" />
            ) : (
              <Building2 className="h-4 w-4 text-[var(--text-muted)]" />
            )}
          </div>
          <div>
            <p className="font-medium text-[var(--text)]">
              {v.businessName}
              {v.isVerified && (
                <BadgeCheck className="ml-1 inline h-4 w-4 text-blue-600" aria-label="Verified" />
              )}
            </p>
            <p className="font-mono text-xs text-[var(--text-muted)]">{v.slug}</p>
          </div>
        </div>
      ),
    },
    {
      id: 'email',
      header: 'Email',
      sortKey: 'email',
      value: (v) => v.contactEmail,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4 text-xs text-[var(--text-secondary)]',
      cell: (v) => (
        <p className="inline-flex items-center gap-1">
          <Mail className="h-3 w-3" /> {v.contactEmail}
        </p>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      value: (v) =>
        [
          v.hasActiveSub ? 'Active sub' : 'No sub',
          v.companyVerified ? null : 'Company not verified',
          v.hiddenByAdminAt ? 'Hidden by Hire Adda' : null,
          v.isPublic ? null : 'Hidden by vendor',
        ]
          .filter(Boolean)
          .join(', '),
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (v) => (
        <div className="flex flex-wrap gap-1">
          {v.hasActiveSub ? (
            <Badge variant="success" size="sm">
              Active sub
            </Badge>
          ) : (
            <Badge variant="neutral" size="sm">
              No sub
            </Badge>
          )}
          {/* Not listed until its company is verified (22 Nov 2026) */}
          {!v.companyVerified && (
            <Badge variant="warning" size="sm">
              Company not verified
            </Badge>
          )}
          {v.hiddenByAdminAt && (
            <Badge variant="error" size="sm">
              <EyeOff className="mr-1 h-3 w-3" /> Hidden by Hire Adda
            </Badge>
          )}
          {!v.isPublic && (
            <Badge variant="warning" size="sm">
              <EyeOff className="mr-1 h-3 w-3" /> Hidden by vendor
            </Badge>
          )}
        </div>
      ),
    },
    {
      id: 'placements',
      header: 'Hires',
      type: 'number',
      value: (v) => v.placements,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (v) =>
        v.placements > 0 ? (
          <span className="font-semibold text-emerald-700">{v.placements}</span>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'leads',
      header: 'Leads',
      type: 'number',
      sortKey: 'leads',
      value: (v) => v.leadCount,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (v) => <span className="font-semibold text-[var(--text)]">{v.leadCount}</span>,
    },
    {
      // Employers the vendor company connected with (22 Nov 2026)
      id: 'connects',
      header: 'Connects',
      type: 'number',
      value: (v) => v.connectCount,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (v) =>
        v.connectCount > 0 ? (
          <span className="font-semibold text-[var(--text)]">{v.connectCount}</span>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'rating',
      header: 'Rating',
      type: 'number',
      sortKey: 'reviews',
      value: (v) => (v.reviewCount > 0 ? v.avgRating : null),
      exportValue: (v) =>
        v.reviewCount > 0 && v.avgRating != null
          ? `${v.avgRating.toFixed(1)} (${v.reviewCount})`
          : null,
      headerClassName: 'pr-4 pb-2',
      cellClassName: 'py-3 pr-4',
      cell: (v) =>
        v.reviewCount > 0 && v.avgRating != null ? (
          <span className="inline-flex items-center gap-1 text-amber-700">
            <Star className="h-3.5 w-3.5 fill-current" />
            <strong>{v.avgRating.toFixed(1)}</strong>
            <span className="text-[var(--text-muted)]">({v.reviewCount})</span>
          </span>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'open',
      header: '',
      label: 'Open',
      pin: 'end',
      headerClassName: 'pb-2',
      cellClassName: 'py-3 text-right',
      cell: (v) => (
        <Link
          href={`/super-admin/vendors/${v.id}`}
          className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
        >
          Open <ArrowRight className="h-3 w-3" />
        </Link>
      ),
    },
  ];

  return (
    <DashboardLayout requiredRole={['ADMIN', 'SUPER_ADMIN']} requiredPermission="vendors.view">
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Vendors</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              All vendor profiles. Filter by verification, the vendor&apos;s own visibility, a hide
              by Hire Adda and an active VENDOR_CONNECT subscription.
            </p>
          </div>
          {/* Every request and connect across vendors (22 Nov 2026) */}
          {canSeeActivity && (
            <Link href="/super-admin/vendors/activity">
              <Button variant="outline" size="sm" leftIcon={<Activity className="h-4 w-4" />}>
                Vendor activity
              </Button>
            </Link>
          )}
        </div>

        <Card padding="md">
          <div className="grid gap-3 md:grid-cols-[1fr_140px_140px_140px_140px]">
            <Input
              type="search"
              placeholder="Search by name, email or slug…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              leftIcon={<Search className="h-4 w-4" />}
            />
            <FilterPills
              label="Verified"
              value={verified}
              onChange={(v) => {
                setVerified(v);
                setPage(1);
              }}
            />
            <FilterPills
              label="Public (vendor's switch)"
              value={pub}
              onChange={(v) => {
                setPub(v);
                setPage(1);
              }}
            />
            <FilterPills
              label="Hidden by Hire Adda"
              value={staffHidden}
              onChange={(v) => {
                setStaffHidden(v);
                setPage(1);
              }}
            />
            <FilterPills
              label="Active sub"
              value={activeSub}
              onChange={(v) => {
                setActiveSub(v);
                setPage(1);
              }}
            />
          </div>
        </Card>

        {isLoading && (
          <Card padding="lg" className="flex justify-center">
            <Spinner />
          </Card>
        )}
        {!isLoading && data && data.items.length === 0 && (
          <Card padding="lg">
            <EmptyState
              icon={Building2}
              title="No vendors match"
              description="Try a different filter combination."
            />
          </Card>
        )}
        {!isLoading && data && data.items.length > 0 && (
          <Card padding="md">
            <DataTable
              id="sa-vendors"
              mode="server"
              data={data.items}
              columns={columns}
              rowKey={(v) => v.id}
              serverSort={{
                value: sort,
                onChange: (next) => {
                  setSort(next);
                  setPage(1);
                },
              }}
              exportCsv="vendors"
              headRowClassName="border-b border-[var(--border)] text-left text-xs tracking-wider text-[var(--text-muted)] uppercase"
              rowClassName="border-b border-[var(--border)]"
            />
            {data.pagination.pages > 0 && (
              <div className="mt-4">
                <Pagination
                  currentPage={page}
                  totalPages={data.pagination.pages}
                  onPageChange={setPage}
                  totalItems={data.pagination.total}
                  pageSize={pageSize}
                  onPageSizeChange={(s) => {
                    setPageSize(s);
                    setPage(1);
                  }}
                />
              </div>
            )}
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
}

function FilterPills({
  label,
  value,
  onChange,
}: {
  label: string;
  value: FilterTrio;
  onChange: (v: FilterTrio) => void;
}) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-[var(--text-muted)]">{label}</p>
      <div className="inline-flex rounded-lg border border-[var(--border)] p-0.5">
        {(['any', 'yes', 'no'] as FilterTrio[]).map((v) => (
          <Button
            key={v}
            type="button"
            size="sm"
            variant={value === v ? 'primary' : 'ghost'}
            onClick={() => onChange(v)}
          >
            {v === 'any' ? 'Any' : v === 'yes' ? 'Yes' : 'No'}
          </Button>
        ))}
      </div>
    </div>
  );
}
