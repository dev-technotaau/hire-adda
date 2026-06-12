'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import {
  Briefcase,
  Building2,
  Crown,
  ExternalLink,
  Mail,
  MapPin,
  Phone,
  Search,
  UserRound,
  Wallet,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Spinner from '@/components/ui/Spinner';
import Input from '@/components/ui/Input';
import Pagination from '@/components/ui/Pagination';
import BrandIcon from '@/components/common/BrandIcon';
import { vendorService, type VendorBoardJob } from '@/services/vendor.service';
import { useEntitlements } from '@/hooks/use-entitlements';
import { ROUTES } from '@/constants/routes';

/**
 * Vendor job board — hiring requirements from OTHER employers, shown
 * with the poster's direct contact panel (contact person, designation,
 * email, phone). This is the core "Receive Hiring Requirements from
 * Companies" promise of the VENDOR_CONNECT plan; the backend gates the
 * endpoint on `feature.vendor_leads` and this page mirrors that gate
 * with an upsell card.
 */

const INR = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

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

function ContactPanel({ company }: { company: VendorBoardJob['company'] }) {
  const hasAny =
    company.contactEmail ||
    company.contactPhone ||
    company.contactPersonName ||
    company.contactPersonDesignation;
  if (!hasAny) {
    return (
      <p className="text-xs text-[var(--text-muted)]">
        This employer hasn&apos;t added contact details yet — reach them via their company page.
      </p>
    );
  }
  return (
    <div className="space-y-1.5">
      {company.contactPersonName && (
        <p className="flex items-center gap-2 text-sm text-[var(--text)]">
          <UserRound className="h-3.5 w-3.5 flex-none text-[var(--text-muted)]" />
          <span className="font-medium">{company.contactPersonName}</span>
          {company.contactPersonDesignation && (
            <span className="text-xs text-[var(--text-muted)]">
              · {company.contactPersonDesignation}
            </span>
          )}
        </p>
      )}
      {company.contactEmail && (
        <p className="flex items-center gap-2 text-sm">
          <Mail className="h-3.5 w-3.5 flex-none text-[var(--text-muted)]" />
          <a href={`mailto:${company.contactEmail}`} className="text-primary hover:underline">
            {company.contactEmail}
          </a>
        </p>
      )}
      {company.contactPhone && (
        <p className="flex items-center gap-2 text-sm">
          <Phone className="h-3.5 w-3.5 flex-none text-[var(--text-muted)]" />
          <a href={`tel:${company.contactPhone}`} className="text-primary hover:underline">
            {company.contactPhone}
          </a>
          <a
            href={`https://wa.me/${company.contactPhone.replace(/\D/g, '')}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-emerald-700 hover:underline"
          >
            <BrandIcon name="whatsapp" className="h-3.5 w-3.5" /> WhatsApp
          </a>
        </p>
      )}
    </div>
  );
}

export default function VendorJobBoardPage() {
  const { hasFeature, isLoading: entLoading } = useEntitlements();
  const hasAccess = hasFeature('feature.vendor_leads');

  const [keyword, setKeyword] = useState('');
  const [location, setLocation] = useState('');
  const [applied, setApplied] = useState({ keyword: '', location: '' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(20);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['vendor', 'job-board', applied, page, pageSize],
    queryFn: () =>
      vendorService.listJobBoard({
        keyword: applied.keyword || undefined,
        location: applied.location || undefined,
        page,
        limit: pageSize,
      }),
    enabled: hasAccess,
    placeholderData: keepPreviousData,
  });

  function applyFilters(e?: React.FormEvent) {
    e?.preventDefault();
    setApplied({ keyword: keyword.trim(), location: location.trim() });
    setPage(1);
  }

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Hiring job board</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Open hiring requirements from other companies — with direct employer contact details so
            you can pitch your candidates.
          </p>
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
                    Subscribe to Hire Adda Vendor Connect (₹199/month) to browse hiring requirements
                    from other employers with their direct contact details.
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
          <>
            <form
              onSubmit={applyFilters}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
              role="search"
            >
              <div className="flex-1">
                <Input
                  label="Keyword"
                  placeholder="Job title, skill or company"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  leftIcon={<Search className="h-4 w-4" />}
                />
              </div>
              <div className="flex-1">
                <Input
                  label="Location"
                  placeholder="City or region"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  leftIcon={<MapPin className="h-4 w-4" />}
                />
              </div>
              <Button type="submit" variant="primary" isLoading={isFetching && !isLoading}>
                Search
              </Button>
            </form>

            {isLoading ? (
              <div className="flex min-h-[30vh] items-center justify-center">
                <Spinner size="lg" />
              </div>
            ) : (data?.items.length ?? 0) === 0 ? (
              <Card padding="lg" className="text-center">
                <Briefcase className="mx-auto h-10 w-10 text-[var(--text-muted)]" />
                <p className="mt-3 font-medium text-[var(--text)]">No open postings found</p>
                <p className="mt-1 text-sm text-[var(--text-muted)]">
                  Try clearing your filters — new hiring requirements appear here as soon as other
                  employers post jobs.
                </p>
              </Card>
            ) : (
              <div className="space-y-4">
                {data?.items.map((job) => {
                  const salary = formatSalary(job);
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
                              <Badge key={skill} variant="neutral">
                                {skill}
                              </Badge>
                            ))}
                          </div>
                          <p className="mt-2 text-xs text-[var(--text-muted)]">
                            Posted {new Date(job.createdAt).toLocaleDateString('en-IN')}
                            {job.applicationDeadline &&
                              ` · Apply by ${new Date(job.applicationDeadline).toLocaleDateString('en-IN')}`}
                          </p>
                        </div>

                        {/* Employer contact panel — the vendor-plan value-add */}
                        <div className="w-full flex-none rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4 lg:w-80">
                          <h3 className="mb-2 text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                            Employer contact
                          </h3>
                          <ContactPanel company={job.company} />
                          <div className="mt-3 flex items-center gap-3 border-t border-[var(--border)] pt-3">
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
