'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import {
  Bookmark,
  BookmarkCheck,
  Briefcase,
  Building2,
  CheckCircle2,
  Crown,
  ExternalLink,
  Lock,
  MapPin,
  Search,
  Wallet,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tag from '@/components/ui/Tag';
import Spinner from '@/components/ui/Spinner';
import Input from '@/components/ui/Input';
import PlacePicker from '@/components/search/PlacePicker';
import PlaceSearchSummary from '@/components/search/PlaceSearchSummary';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import Tooltip from '@/components/ui/Tooltip';
import EmployerContactPanel from '@/components/vendor/EmployerContactPanel';
import VendorConnectsBadge from '@/components/vendor/VendorConnectsBadge';
import VendorConnectGateCards from '@/components/vendor/VendorConnectGateCards';
import { showToast } from '@/components/ui/Toast';
import {
  vendorService,
  type VendorBoardJob,
  type VendorJobContact,
} from '@/services/vendor.service';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useVendorConnectGate } from '@/hooks/use-vendor-connect-gate';
import { VENDOR_CONNECT_PRICE_LABEL } from '@/constants/billing';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlState,
  type UrlPatch,
} from '@/hooks/use-url-state';
import { ROUTES } from '@/constants/routes';
import type { ApiError } from '@/types/api';
import { jobPostedAt } from '@/lib/utils';
import JobShareButton from '@/components/jobs/JobShareButton';

/**
 * Vendor job board — hiring requirements from OTHER employers. Each
 * posting's contact panel is hidden until the vendor company connects with
 * its employer (one employer connect, 22 Nov 2026: per employer, so it then
 * shows on all that employer's postings and in the employer marketplace);
 * connects are deduped + audited server-side. Vendors can also bookmark
 * postings and filter by engagement (new / connected / saved). The backend
 * gates everything on `feature.vendor_leads`; this page mirrors that gate
 * with an upsell card, and says what connecting still needs (a vendor
 * profile, a verified company).
 */

const INR = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

const TYPE_OPTIONS = [
  { value: '', label: 'Any type' },
  { value: 'FULL_TIME', label: 'Full time' },
  { value: 'PART_TIME', label: 'Part time' },
  { value: 'CONTRACT', label: 'Contract' },
  { value: 'INTERNSHIP', label: 'Internship' },
  { value: 'FREELANCE', label: 'Freelance' },
];

const WORK_MODE_OPTIONS = [
  { value: '', label: 'Any mode' },
  { value: 'ON_SITE', label: 'On-site' },
  { value: 'REMOTE', label: 'Remote' },
  { value: 'HYBRID', label: 'Hybrid' },
];

const EXPERIENCE_OPTIONS = [
  { value: '', label: 'Any experience' },
  { value: 'FRESHER', label: 'Fresher' },
  { value: 'ENTRY', label: 'Entry' },
  { value: 'MID', label: 'Mid' },
  { value: 'SENIOR', label: 'Senior' },
  { value: 'LEAD', label: 'Lead' },
  { value: 'EXECUTIVE', label: 'Executive' },
];

const SORT_OPTIONS = [
  { value: 'relevance', label: 'Featured first' },
  { value: 'newest', label: 'Newest' },
  { value: 'salary', label: 'Highest salary' },
];

const ENGAGEMENT_TABS: { value: 'all' | 'new' | 'contacted' | 'saved'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Connected' },
  { value: 'saved', label: 'Saved' },
];

const valuesOf = <T extends string>(options: Array<{ value: T }>) => options.map((o) => o.value);
const BOARD_SORTS = ['relevance', 'newest', 'salary'] as const;
type BoardSort = (typeof BOARD_SORTS)[number];
type Engagement = (typeof ENGAGEMENT_TABS)[number]['value'];

/** The submitted keyword and location in the address (?keyword=, ?location=). */
const appliedToUrl = (applied: { keyword: string; location: string }): UrlPatch => ({
  keyword: applied.keyword || null,
  location: applied.location || null,
});

function formatSalary(job: VendorBoardJob): string | null {
  if (!job.salaryDisclosed) return null;
  const min = job.salaryMin != null ? Number(job.salaryMin) : null;
  const max = job.salaryMax != null ? Number(job.salaryMax) : null;
  if (min == null && max == null) return null;
  const fmt = (n: number) => `₹${INR.format(n)}`;
  const range =
    min != null && max != null ? `${fmt(min)} – ${fmt(max)}` : fmt((min ?? max) as number);
  const cycle =
    job.salaryType === 'MONTHLY' ? '/month' : job.salaryType === 'HOURLY' ? '/hour' : '/year';
  return `${range}${cycle}`;
}

function formatExperience(job: VendorBoardJob): string {
  if (job.experienceMax != null) return `${job.experienceMin}–${job.experienceMax} yrs`;
  if (job.experienceMin > 0) return `${job.experienceMin}+ yrs`;
  return 'Fresher friendly';
}

export default function VendorJobBoardPage() {
  const {
    hasFeature,
    remaining,
    refetch: refetchEntitlements,
    isLoading: entLoading,
  } = useEntitlements();
  const hasAccess = hasFeature('feature.vendor_leads');
  // What connecting needs beyond the plan: a vendor profile and a verified company
  const gate = useVendorConnectGate(hasAccess);
  const connectsLeft = remaining('VENDOR_LEAD');

  // Filters that apply on submit (text) vs immediately (dropdowns/tabs). The
  // applied ones and the page live in the address, so coming back keeps them.
  const [applied, setApplied] = useUrlState({
    read: (params) => ({
      keyword: params.get('keyword') ?? '',
      location: params.get('location') ?? '',
    }),
    write: appliedToUrl,
  });
  const [keyword, setKeyword] = useState(applied.keyword);
  const [location, setLocation] = useState(applied.location);
  const [shownApplied, setShownApplied] = useState(applied);
  if (applied !== shownApplied) {
    // The address changed the search (Back, or the sidebar link): show it
    setShownApplied(applied);
    setKeyword(applied.keyword);
    setLocation(applied.location);
  }
  const [type, setType] = useUrlParam('type', '', valuesOf(TYPE_OPTIONS));
  const [workMode, setWorkMode] = useUrlParam('workMode', '', valuesOf(WORK_MODE_OPTIONS));
  const [experienceLevel, setExperienceLevel] = useUrlParam(
    'experience',
    '',
    valuesOf(EXPERIENCE_OPTIONS),
  );
  const [sortBy, setSortBy] = useUrlParam<BoardSort>('sort', 'relevance', BOARD_SORTS);
  const [engagement, setEngagement] = useUrlParam<Engagement>(
    'engagement',
    'all',
    valuesOf(ENGAGEMENT_TABS),
  );
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', 20);

  // Local overrides so a connect/save reflects instantly without refetch. A
  // connect is per employer (company id): it shows on all its postings.
  const [revealMap, setRevealMap] = useState<Record<string, VendorJobContact>>({});
  const [savedMap, setSavedMap] = useState<Record<string, boolean>>({});
  const [revealing, setRevealing] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const queryKey = [
    'vendor',
    'job-board',
    applied,
    type,
    workMode,
    experienceLevel,
    sortBy,
    engagement,
    page,
    pageSize,
  ];

  const { data, isLoading, isFetching } = useQuery({
    queryKey,
    queryFn: () =>
      vendorService.listJobBoard({
        keyword: applied.keyword || undefined,
        location: applied.location || undefined,
        type: type || undefined,
        workMode: workMode || undefined,
        experienceLevel: experienceLevel || undefined,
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
    const next = { keyword: keyword.trim(), location: location.trim() };
    setApplied(next);
    // Our own search: the boxes keep what was typed
    setShownApplied(next);
    setPage(1);
  }

  function changeFilter(setter: (v: string) => void, value: string) {
    setter(value);
    setPage(1);
  }

  async function handleReveal(job: VendorBoardJob) {
    setRevealing((m) => ({ ...m, [job.id]: true }));
    try {
      const res = await vendorService.revealJobContact(job.id);
      setRevealMap((m) => ({
        ...m,
        [job.company.id]: {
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
      setRevealing((m) => ({ ...m, [job.id]: false }));
    }
  }

  async function handleToggleSave(job: VendorBoardJob, currentlySaved: boolean) {
    setSavingId(job.id);
    try {
      if (currentlySaved) {
        await vendorService.unsaveBoardJob(job.id);
        setSavedMap((m) => ({ ...m, [job.id]: false }));
        showToast.success('Removed from saved');
      } else {
        await vendorService.saveBoardJob(job.id);
        setSavedMap((m) => ({ ...m, [job.id]: true }));
        showToast.success('Saved to pitch later');
      }
    } catch (err) {
      showToast.error((err as unknown as ApiError)?.message ?? 'Failed to update saved');
    } finally {
      setSavingId(null);
    }
  }

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Hiring job board</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Open hiring requirements from other companies. Connect with an employer to see its
              contact and pitch your candidates directly: 1 employer connect unlocks all its jobs.
            </p>
          </div>
          {hasAccess && <VendorConnectsBadge className="shrink-0" />}
        </div>

        {!entLoading && !hasAccess && (
          <Card padding="lg" className="border-blue-200 bg-blue-50/50">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-blue-600 text-white">
                  <Crown className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-semibold text-blue-900">
                    Vendor Connect subscription required
                  </h2>
                  <p className="mt-1 text-sm text-blue-800">
                    Subscribe to Hire Adda Vendor Connect ({VENDOR_CONNECT_PRICE_LABEL}) to browse
                    hiring requirements from other employers and connect with them.
                  </p>
                </div>
              </div>
              <Link href="/billing/checkout/VENDOR_CONNECT">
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
            {/* Engagement tabs */}
            <div className="flex flex-wrap gap-1.5">
              {ENGAGEMENT_TABS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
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

            {/* Filters */}
            <form onSubmit={applyTextFilters} className="space-y-3" role="search">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Input
                    type="search"
                    label="Keyword"
                    placeholder="Job title, skill or company"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    // The search applies on Search: clearing applies at once
                    onClear={() => {
                      const next = { keyword: '', location: location.trim() };
                      setApplied(next);
                      setShownApplied(next);
                      setPage(1);
                    }}
                    leftIcon={<Search className="h-4 w-4" />}
                  />
                </div>
                <div className="flex-1">
                  {/* The place search's box: a state or district finds jobs in any of its towns */}
                  <PlacePicker
                    scope="vendors"
                    namesOnly
                    label="Location"
                    placeholder="City, state or region"
                    location={location}
                    onChange={(next) => setLocation(next.location ?? '')}
                  />
                </div>
                <Button type="submit" variant="primary" isLoading={isFetching && !isLoading}>
                  Search
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Select
                  size="sm"
                  clearable={false}
                  options={TYPE_OPTIONS}
                  value={type}
                  onChange={(v) => changeFilter(setType, v)}
                />
                <Select
                  size="sm"
                  clearable={false}
                  options={WORK_MODE_OPTIONS}
                  value={workMode}
                  onChange={(v) => changeFilter(setWorkMode, v)}
                />
                <Select
                  size="sm"
                  clearable={false}
                  options={EXPERIENCE_OPTIONS}
                  value={experienceLevel}
                  onChange={(v) => changeFilter(setExperienceLevel, v)}
                />
                <Select
                  size="sm"
                  clearable={false}
                  options={SORT_OPTIONS}
                  value={sortBy}
                  onChange={(v) => {
                    setSortBy(v as 'relevance' | 'newest' | 'salary');
                    setPage(1);
                  }}
                />
              </div>
            </form>

            {/* Where was searched: "Jobs in Maharashtra: every city and town in it" */}
            {!isLoading && (
              <PlaceSearchSummary
                summary={data?.places}
                total={data?.pagination.total}
                noun="jobs"
              />
            )}

            {isLoading ? (
              <div className="flex min-h-[30dvh] items-center justify-center">
                <Spinner size="lg" />
              </div>
            ) : (data?.items.length ?? 0) === 0 ? (
              <Card padding="lg" className="text-center">
                <Briefcase className="mx-auto h-10 w-10 text-[var(--text-muted)]" />
                <p className="mt-3 font-medium text-[var(--text)]">No postings found</p>
                <p className="mt-1 text-sm text-[var(--text-muted)]">
                  {engagement === 'saved'
                    ? "You haven't saved any postings yet."
                    : engagement === 'contacted'
                      ? "You haven't connected with any employers yet."
                      : 'Try clearing your filters — new hiring requirements appear here as other employers post jobs.'}
                </p>
              </Card>
            ) : (
              <div className="space-y-4">
                {data?.items.map((job) => {
                  const salary = formatSalary(job);
                  const revealedContact = revealMap[job.company.id] ?? job.contact;
                  const isRevealed = Boolean(revealedContact) || job.contactRevealed;
                  const isSaved = savedMap[job.id] ?? job.saved;
                  return (
                    <Card key={job.id} padding="lg">
                      <div className="flex flex-col gap-4 lg:flex-row">
                        {/* Job details */}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-lg font-semibold text-[var(--text)]">
                              {job.title}
                            </h2>
                            {job.isFeatured && <Badge variant="info">Featured</Badge>}
                            {job.urgencyLevel === 'URGENT' && (
                              <Badge variant="error">Urgent hiring</Badge>
                            )}
                            {job.isWalkIn && <Badge variant="warning">Walk-in</Badge>}
                            {isRevealed && (
                              <Badge variant="success" className="inline-flex items-center gap-1">
                                <CheckCircle2 className="h-3 w-3" /> Connected
                              </Badge>
                            )}
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--text-muted)]">
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="h-3.5 w-3.5" />
                              {job.company.companyName}
                              {job.company.isVerified && (
                                <Badge variant="success" className="ml-1">
                                  Verified
                                </Badge>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5" />
                              {job.location}
                              {job.isRemote ? ' · Remote' : ''}
                            </span>
                            {salary && (
                              <span className="inline-flex items-center gap-1">
                                <Wallet className="h-3.5 w-3.5" />
                                {salary}
                              </span>
                            )}
                          </p>
                          <p className="mt-2 line-clamp-2 text-sm text-[var(--text-secondary)]">
                            {job.description}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            <Badge variant="neutral">{job.type.replace(/_/g, ' ')}</Badge>
                            {job.workMode && (
                              <Badge variant="neutral">{job.workMode.replace(/_/g, ' ')}</Badge>
                            )}
                            <Badge variant="neutral">{formatExperience(job)}</Badge>
                            {job.numberOfOpenings != null && job.numberOfOpenings > 1 && (
                              <Badge variant="neutral">{job.numberOfOpenings} openings</Badge>
                            )}
                            {job.skillsRequired.slice(0, 5).map((skill) => (
                              <Tag key={skill} label={skill} />
                            ))}
                          </div>
                          <p className="mt-2 text-xs text-[var(--text-muted)]">
                            Posted {new Date(jobPostedAt(job)).toLocaleDateString('en-IN')}
                            {job.applicationDeadline &&
                              ` · Apply by ${new Date(job.applicationDeadline).toLocaleDateString('en-IN')}`}
                          </p>
                        </div>

                        {/* Employer contact panel — revealed on demand */}
                        <div className="w-full flex-none rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4 lg:w-80">
                          <div className="mb-2 flex items-center justify-between">
                            <h3 className="text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                              Employer contact
                            </h3>
                            <Tooltip
                              content={isSaved ? 'Remove from saved' : 'Save to pitch later'}
                            >
                              <button
                                type="button"
                                onClick={() => void handleToggleSave(job, isSaved)}
                                disabled={savingId === job.id}
                                aria-label={isSaved ? 'Remove from saved' : 'Save to pitch later'}
                                className="hover:text-primary text-[var(--text-muted)] disabled:opacity-50"
                              >
                                {isSaved ? (
                                  <BookmarkCheck className="text-primary h-4 w-4" />
                                ) : (
                                  <Bookmark className="h-4 w-4" />
                                )}
                              </button>
                            </Tooltip>
                          </div>

                          {isRevealed && revealedContact ? (
                            <EmployerContactPanel
                              contact={revealedContact}
                              companyName={job.company.companyName}
                            />
                          ) : job.hasContact === false ? (
                            // Nothing to unlock: said up front, as Find Employers does,
                            // rather than only when Connect is clicked (22 Nov 2026)
                            <p className="text-xs text-[var(--text-muted)]">
                              {job.company.companyName} hasn&apos;t added an email or phone yet, so
                              there&apos;s nothing to unlock. Reach them through their company page
                              or website.
                            </p>
                          ) : (
                            <div className="space-y-2">
                              <p className="text-xs text-[var(--text-muted)]">
                                Connect with this employer to see its contact person, email and
                                phone, on all its jobs.
                              </p>
                              <Button
                                variant="primary"
                                size="sm"
                                className="w-full"
                                onClick={() => void handleReveal(job)}
                                isLoading={Boolean(revealing[job.id])}
                                disabled={
                                  Boolean(revealing[job.id]) || gate.blocked || connectsLeft <= 0
                                }
                                tooltip={
                                  gate.reason ??
                                  (connectsLeft <= 0
                                    ? 'No connects left this cycle: new ones come with your next renewal'
                                    : `Uses 1 of your ${connectsLeft} connects`)
                                }
                              >
                                <Lock className="mr-1.5 h-3.5 w-3.5 flex-none" /> Connect (1
                                connect)
                              </Button>
                            </div>
                          )}

                          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[var(--border)] pt-3">
                            <Link
                              href={ROUTES.PUBLIC.JOB_DETAIL(job.slug)}
                              target="_blank"
                              className="text-primary inline-flex items-center gap-1 text-sm hover:underline"
                            >
                              View posting <ExternalLink className="h-3 w-3" />
                            </Link>
                            {job.company.slug && (
                              <Link
                                href={ROUTES.PUBLIC.COMPANY_PUBLIC(job.company.slug)}
                                target="_blank"
                                className="text-primary inline-flex items-center gap-1 text-sm hover:underline"
                              >
                                Company page <ExternalLink className="h-3 w-3" />
                              </Link>
                            )}
                            {/* Pass the posting on to candidates (lib/job-share.ts) */}
                            <JobShareButton job={job} surface="VENDOR_JOBS" variant="text" />
                          </div>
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
