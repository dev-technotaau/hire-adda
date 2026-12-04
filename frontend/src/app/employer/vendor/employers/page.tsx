'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import {
  BadgeCheck,
  Briefcase,
  Building,
  CheckCircle2,
  Crown,
  ExternalLink,
  Globe,
  Lock,
  MapPin,
  Search,
  Users,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Spinner from '@/components/ui/Spinner';
import Input from '@/components/ui/Input';
import PlacePicker from '@/components/search/PlacePicker';
import PlaceSearchSummary from '@/components/search/PlaceSearchSummary';
import Select from '@/components/ui/Select';
import Checkbox from '@/components/ui/Checkbox';
import Pagination from '@/components/ui/Pagination';
import { showToast } from '@/components/ui/Toast';
import EmployerContactPanel from '@/components/vendor/EmployerContactPanel';
import VendorConnectsBadge from '@/components/vendor/VendorConnectsBadge';
import VendorConnectGateCards from '@/components/vendor/VendorConnectGateCards';
import {
  vendorService,
  type MarketplaceEmployer,
  type MarketplaceEngagement,
  type MarketplaceSort,
  type VendorJobContact,
} from '@/services/vendor.service';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useVendorConnectGate } from '@/hooks/use-vendor-connect-gate';
import {
  useUrlFlag,
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlState,
  type UrlPatch,
} from '@/hooks/use-url-state';
import { ROUTES } from '@/constants/routes';
import { VENDOR_CONNECT_PRICE_LABEL, VENDOR_CONNECTS_PER_CYCLE } from '@/constants/billing';
import type { ApiError } from '@/types/api';

/**
 * The employer marketplace (Vendor Connect, 22 Nov 2026): every employer on
 * Hire Adda, hiring now or not, for a recruitment partner to reach. An
 * employer's contact person, email and phone unlock for one employer connect
 * (30 a cycle, renewed with the plan, never carried over), and stay unlocked
 * for the vendor's company, here and on all its jobs on the job board.
 *
 * The backend decides who is listed (vendor.service marketplaceEmployerWhere:
 * registered employers still in the marketplace) and holds the paywall: a
 * row carries `contact` only once connected. Connecting needs the plan, a
 * vendor profile (employers are told who connected) and a verified company;
 * this page says which is missing instead of offering a button that fails.
 */

const ENGAGEMENT_TABS: { value: MarketplaceEngagement; label: string }[] = [
  { value: 'all', label: 'All employers' },
  { value: 'new', label: 'Not connected' },
  { value: 'connected', label: 'Connected' },
];

const SORT_OPTIONS: { value: MarketplaceSort; label: string }[] = [
  { value: 'relevance', label: 'Verified first' },
  { value: 'newest', label: 'Newest on Hire Adda' },
  { value: 'name', label: 'Name (A–Z)' },
];

const SIZE_OPTIONS = [
  { value: '', label: 'Any size' },
  { value: '1-10', label: '1-10 employees' },
  { value: '11-50', label: '11-50 employees' },
  { value: '51-200', label: '51-200 employees' },
  { value: '201-500', label: '201-500 employees' },
  { value: '501-1000', label: '501-1000 employees' },
  { value: '1001-5000', label: '1001-5000 employees' },
  { value: '5001-10000', label: '5001-10000 employees' },
  { value: '10000+', label: '10000+ employees' },
];

const valuesOf = <T extends string>(options: Array<{ value: T }>) => options.map((o) => o.value);

/** The searched name, place and industry in the address (?q=, ?location=, ?industry=) */
const appliedToUrl = (applied: { q: string; location: string; industry: string }): UrlPatch => ({
  q: applied.q || null,
  location: applied.location || null,
  industry: applied.industry || null,
});

function placeOf(e: MarketplaceEmployer): string | null {
  return [e.city, e.state].filter(Boolean).join(', ') || null;
}

/** "https://example.com/" → "example.com" */
function siteHost(url: string): string {
  try {
    return new URL(url.startsWith('http') ? url : `https://${url}`).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export default function VendorEmployerMarketplacePage() {
  const {
    hasFeature,
    remaining,
    refetch: refetchEntitlements,
    isLoading: entLoading,
  } = useEntitlements();
  const hasAccess = hasFeature('feature.vendor_leads');

  const [applied, setApplied] = useUrlState({
    read: (params) => ({
      q: params.get('q') ?? '',
      location: params.get('location') ?? '',
      industry: params.get('industry') ?? '',
    }),
    write: appliedToUrl,
  });
  const [q, setQ] = useState(applied.q);
  const [location, setLocation] = useState(applied.location);
  const [industry, setIndustry] = useState(applied.industry);
  const [shownApplied, setShownApplied] = useState(applied);
  if (applied !== shownApplied) {
    // The address changed the search (Back, or the sidebar link): show it
    setShownApplied(applied);
    setQ(applied.q);
    setLocation(applied.location);
    setIndustry(applied.industry);
  }
  const [companySize, setCompanySize] = useUrlParam('size', '', valuesOf(SIZE_OPTIONS));
  const [verifiedOnly, setVerifiedOnly] = useUrlFlag('verified');
  const [hiringOnly, setHiringOnly] = useUrlFlag('hiring');
  const [engagement, setEngagement] = useUrlParam<MarketplaceEngagement>(
    'engagement',
    'all',
    valuesOf(ENGAGEMENT_TABS),
  );
  const [sortBy, setSortBy] = useUrlParam<MarketplaceSort>(
    'sort',
    'relevance',
    valuesOf(SORT_OPTIONS),
  );
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('per', 20);

  // A connect shows at once, without a refetch
  const [unlocked, setUnlocked] = useState<Record<string, VendorJobContact>>({});
  const [connecting, setConnecting] = useState<string | null>(null);

  // What connecting needs beyond the plan: a vendor profile and a verified company
  const gate = useVendorConnectGate(hasAccess);
  const connectsLeft = remaining('VENDOR_LEAD');

  const { data, isLoading, isFetching } = useQuery({
    queryKey: [
      'vendor',
      'employers',
      applied,
      companySize,
      verifiedOnly,
      hiringOnly,
      engagement,
      sortBy,
      page,
      pageSize,
    ],
    queryFn: () =>
      vendorService.listEmployers({
        q: applied.q || undefined,
        location: applied.location || undefined,
        industry: applied.industry || undefined,
        companySize: companySize || undefined,
        verifiedOnly,
        hiringOnly,
        engagement,
        sortBy,
        page,
        limit: pageSize,
      }),
    enabled: hasAccess,
    placeholderData: keepPreviousData,
  });

  function applyTextFilters(e?: React.FormEvent) {
    e?.preventDefault();
    const next = { q: q.trim(), location: location.trim(), industry: industry.trim() };
    setApplied(next);
    // Our own search: the boxes keep what was typed
    setShownApplied(next);
    setPage(1);
  }

  async function handleConnect(employer: MarketplaceEmployer) {
    setConnecting(employer.id);
    try {
      const res = await vendorService.connectEmployer(employer.id);
      setUnlocked((m) => ({
        ...m,
        [employer.id]: {
          contactEmail: res.contactEmail,
          contactPhone: res.contactPhone,
          contactPersonName: res.contactPersonName,
          contactPersonDesignation: res.contactPersonDesignation,
        },
      }));
      showToast.success(
        res.cached ? 'Already connected: no connect used' : `Connected with ${res.companyName}`,
        res.cached || res.remaining === null
          ? undefined
          : `${res.remaining} ${res.remaining === 1 ? 'connect' : 'connects'} left this cycle`,
      );
      if (!res.cached) void refetchEntitlements();
    } catch (err) {
      showToast.error(
        (err as unknown as ApiError)?.message ?? 'Couldn’t connect with this employer',
      );
    } finally {
      setConnecting(null);
    }
  }

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Find employers</h1>
            <p className="mt-1 max-w-2xl text-sm text-[var(--text-muted)]">
              Every employer on Hire Adda, hiring now or not. Connect with one to see its contact
              person, email and phone: it uses 1 employer connect, and stays unlocked for your team,
              here and on all its jobs on the job board.
            </p>
          </div>
          {hasAccess && <VendorConnectsBadge className="shrink-0" />}
        </div>

        {!entLoading && !hasAccess && (
          <Card padding="lg" className="border-blue-200 bg-blue-50/50">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-blue-600 text-white">
                  <Crown className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-semibold text-blue-900">
                    Vendor Connect subscription required
                  </h2>
                  <p className="mt-1 text-sm text-blue-800">
                    Subscribe to Hire Adda Vendor Connect ({VENDOR_CONNECT_PRICE_LABEL}) to browse
                    every employer on Hire Adda and connect with {VENDOR_CONNECTS_PER_CYCLE} of them
                    each cycle.
                  </p>
                </div>
              </div>
              <Link href="/billing/checkout/VENDOR_CONNECT" className="flex-none">
                <Button variant="primary">Subscribe</Button>
              </Link>
            </div>
          </Card>
        )}

        {hasAccess && (
          <VendorConnectGateCards
            companyUnverified={gate.companyUnverified}
            needsProfile={gate.needsProfile}
            hasCompany={gate.hasCompany}
            hasProfile={Boolean(gate.profile)}
          />
        )}

        {hasAccess && (
          <>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Employers">
              {ENGAGEMENT_TABS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={engagement === tab.value}
                  onClick={() => {
                    setEngagement(tab.value);
                    setPage(1);
                  }}
                  className={
                    engagement === tab.value
                      ? 'bg-primary rounded-full px-4 py-1.5 text-sm font-medium text-white'
                      : 'rounded-full border border-[var(--border)] px-4 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'
                  }
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <form onSubmit={applyTextFilters} className="space-y-3" role="search">
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
                <Input
                  type="search"
                  label="Company"
                  placeholder="Company name"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  // The search applies on Search: clearing applies at once
                  onClear={() => {
                    const next = { q: '', location: location.trim(), industry: industry.trim() };
                    setApplied(next);
                    setShownApplied(next);
                    setPage(1);
                  }}
                  leftIcon={<Search className="h-4 w-4" />}
                />
                {/* The place search's box: a state or district finds companies in any of its towns */}
                <PlacePicker
                  scope="vendors"
                  namesOnly
                  label="Location"
                  placeholder="City or state"
                  location={location}
                  onChange={(next) => setLocation(next.location ?? '')}
                />
                <Input
                  label="Industry"
                  placeholder="e.g. IT, Manufacturing"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  leftIcon={<Briefcase className="h-4 w-4" />}
                />
                <Button type="submit" variant="primary" isLoading={isFetching && !isLoading}>
                  Search
                </Button>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <div className="w-full sm:w-56">
                  <Select
                    size="sm"
                    clearable={false}
                    options={SIZE_OPTIONS}
                    value={companySize}
                    onChange={(v) => {
                      setCompanySize(v);
                      setPage(1);
                    }}
                  />
                </div>
                <div className="w-full sm:w-56">
                  <Select
                    size="sm"
                    clearable={false}
                    options={SORT_OPTIONS}
                    value={sortBy}
                    onChange={(v) => {
                      setSortBy(v as MarketplaceSort);
                      setPage(1);
                    }}
                  />
                </div>
                <Checkbox
                  label="Verified companies only"
                  checked={verifiedOnly}
                  onChange={(e) => {
                    setVerifiedOnly(e.target.checked);
                    setPage(1);
                  }}
                />
                <Checkbox
                  label="Hiring now (open jobs)"
                  checked={hiringOnly}
                  onChange={(e) => {
                    setHiringOnly(e.target.checked);
                    setPage(1);
                  }}
                />
              </div>
            </form>

            {/* Where was searched: "Companies in Maharashtra: every city and town in it" */}
            {!isLoading && !gate.isLoading && (
              <PlaceSearchSummary
                summary={data?.places}
                total={data?.pagination.total}
                noun="companies"
              />
            )}

            {isLoading || gate.isLoading ? (
              <div className="flex min-h-[30dvh] items-center justify-center">
                <Spinner size="lg" />
              </div>
            ) : (data?.items.length ?? 0) === 0 ? (
              <Card padding="lg" className="text-center">
                <Building className="mx-auto h-10 w-10 text-[var(--text-muted)]" />
                <p className="mt-3 font-medium text-[var(--text)]">No employers found</p>
                <p className="mt-1 text-sm text-[var(--text-muted)]">
                  {engagement === 'connected'
                    ? "You haven't connected with any employers yet."
                    : 'Try clearing your filters: employers appear here as they join Hire Adda.'}
                </p>
              </Card>
            ) : (
              <div className="space-y-4">
                {data?.items.map((employer) => {
                  const contact = unlocked[employer.id] ?? employer.contact;
                  const isConnected = Boolean(contact) || employer.connected;
                  const place = placeOf(employer);
                  return (
                    <Card key={employer.id} padding="lg">
                      <div className="flex flex-col gap-4 lg:flex-row">
                        {/* The employer */}
                        <div className="flex min-w-0 flex-1 gap-4">
                          <div className="flex h-14 w-14 flex-none items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-white">
                            {employer.logo ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={employer.logo}
                                alt={`${employer.companyName} logo`}
                                className="h-full w-full object-contain"
                              />
                            ) : (
                              <Building
                                className="h-6 w-6 text-[var(--text-muted)]"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="text-lg font-semibold text-[var(--text)]">
                                {employer.companyName}
                              </h2>
                              {employer.isVerified && (
                                <Badge variant="success" className="inline-flex items-center gap-1">
                                  <BadgeCheck className="h-3 w-3" aria-hidden="true" /> Verified
                                </Badge>
                              )}
                              {isConnected && (
                                <Badge variant="info" className="inline-flex items-center gap-1">
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Connected
                                </Badge>
                              )}
                            </div>
                            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--text-muted)]">
                              {employer.industry && (
                                <span className="inline-flex items-center gap-1">
                                  <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
                                  {employer.industry}
                                </span>
                              )}
                              {place && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                                  {place}
                                </span>
                              )}
                              {employer.companySize && (
                                <span className="inline-flex items-center gap-1">
                                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                  {employer.companySize} employees
                                </span>
                              )}
                            </p>
                            {employer.about && (
                              <p className="mt-2 line-clamp-2 text-sm text-[var(--text-secondary)]">
                                {employer.about}
                              </p>
                            )}
                            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                              {employer.openJobs > 0 ? (
                                <Link
                                  href={`${ROUTES.EMPLOYER.VENDOR_JOBS}?keyword=${encodeURIComponent(employer.companyName)}`}
                                  className="text-primary inline-flex items-center gap-1 font-medium hover:underline"
                                >
                                  <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
                                  Hiring now: {employer.openJobs} open{' '}
                                  {employer.openJobs === 1 ? 'job' : 'jobs'}
                                </Link>
                              ) : (
                                <span className="text-xs text-[var(--text-muted)]">
                                  No open jobs right now
                                </span>
                              )}
                              {employer.publicPage && employer.slug && (
                                <Link
                                  href={ROUTES.PUBLIC.COMPANY_PUBLIC(employer.slug)}
                                  target="_blank"
                                  className="text-primary inline-flex items-center gap-1 hover:underline"
                                >
                                  Company page{' '}
                                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                </Link>
                              )}
                              {employer.website && (
                                <a
                                  href={
                                    employer.website.startsWith('http')
                                      ? employer.website
                                      : `https://${employer.website}`
                                  }
                                  target="_blank"
                                  rel="noopener noreferrer nofollow"
                                  className="text-primary inline-flex items-center gap-1 hover:underline"
                                >
                                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                                  {siteHost(employer.website)}
                                </a>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Its contact: unlocked with a connect */}
                        <div className="w-full flex-none rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4 lg:w-80">
                          <h3 className="mb-2 text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                            Employer contact
                          </h3>
                          {isConnected && contact ? (
                            <EmployerContactPanel
                              contact={contact}
                              companyName={employer.companyName}
                            />
                          ) : !employer.hasContact ? (
                            <p className="text-xs text-[var(--text-muted)]">
                              {employer.companyName} hasn&apos;t added an email or phone yet, so
                              there&apos;s nothing to unlock. Reach them through their company page
                              or website.
                            </p>
                          ) : (
                            <div className="space-y-2">
                              <p className="text-xs text-[var(--text-muted)]">
                                Unlock their contact person, email and phone. It stays unlocked for
                                your team.
                              </p>
                              <Button
                                variant="primary"
                                size="sm"
                                className="w-full"
                                onClick={() => void handleConnect(employer)}
                                isLoading={connecting === employer.id}
                                disabled={connecting !== null || gate.blocked || connectsLeft <= 0}
                                tooltip={
                                  gate.reason ??
                                  (connectsLeft <= 0
                                    ? 'No connects left this cycle: new ones come with your next renewal'
                                    : `Uses 1 of your ${connectsLeft} connects`)
                                }
                              >
                                <Lock className="mr-1.5 h-3.5 w-3.5 flex-none" aria-hidden="true" />
                                Connect (1 connect)
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}

                <Pagination
                  currentPage={page}
                  totalPages={data?.pagination.pages ?? 1}
                  onPageChange={setPage}
                  totalItems={data?.pagination.total}
                  pageSize={pageSize}
                  onPageSizeChange={(s) => {
                    setPageSize(s);
                    setPage(1);
                  }}
                />
              </div>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

export const dynamic = 'force-dynamic';
