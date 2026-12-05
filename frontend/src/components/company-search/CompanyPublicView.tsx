import Link from 'next/link';
import Image from 'next/image';
import { coverAlt, logoAlt, officePhotoAlt, personAlt } from '@/lib/image-alt';
import { isOptimisableImageHost } from '@/lib/image-host';
import PublicJobCard from '@/components/job-search/PublicJobCard';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import LinkGroupsNav from '@/components/seo/LinkGroupsNav';
import type { CompanyPageLinks } from '@/lib/site-lists';
import {
  Building2,
  MapPin,
  Briefcase,
  BriefcaseBusiness,
  ShieldCheck,
  Users,
  Globe,
  Calendar,
  Info,
  Trophy,
  Newspaper,
  CirclePlay,
  ExternalLink,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import CompanyDetailTabs from '@/components/company-search/CompanyDetailTabs';
import type { CompanyTabKey } from '@/components/company-search/company-tabs-helpers';
import type { ComponentProps } from 'react';
import CompanyJobsTab from '@/components/company-search/CompanyJobsTab';
import OfficeMediaStrip, { officePhotosOf } from '@/components/company-search/OfficeMediaStrip';
import CompanyFollowButton from '@/components/company-search/CompanyFollowButton';
import SocialLinksBento from '@/components/common/SocialLinksBento';
// Helper lives in a non-'use client' module so the server page can call it
// during SSR without raising "client function from server".
import { companySocialLinks } from '@/components/common/social-links-helpers';
import ReviewsByJobProfilesPreview from '@/components/reviews/ReviewsByJobProfilesPreview';
import WriteReviewBox from '@/components/reviews/WriteReviewBox';
import ClaimCompanyCta from '@/components/company-claim/ClaimCompanyCta';
import CompanyPageIntegrityActions from '@/components/company-integrity/CompanyPageIntegrityActions';
import RatingBadge from '@/components/reviews/RatingBadge';
import type { PublicCompanyDetailResult } from '@/services/public-companies.service';
import { COMPANY_TYPE_LABELS, FUNDING_STAGE_LABELS } from '@/constants/enums';
import { policyTitle, workplacePolicyList } from '@/lib/company-profile';
import { safeHttpUrl } from '@/lib/job-apply';
import { videoEmbedOf } from '@/lib/video-embed';
import ExpandableText from '@/components/common/ExpandableText';
import BenefitSections from '@/components/benefits/BenefitSections';
import BenefitChips from '@/components/benefits/BenefitChips';
import { companyBenefitItems, itemsByPriority } from '@/lib/benefits-catalog';

/**
 * CompanyPublicView — the company page itself (`/companies/{slug}`): the
 * cover, the header card with the logo over the cover, the tabs and their
 * panels, the right rail (quick facts, reviews, write a review) and the
 * breadcrumbs. 11 Nov 2026: moved out of the page so the employer's own
 * "Preview as candidate" (/employer/profile/preview) renders this very
 * component with the very data the page gets (backend
 * public-companies.service buildPublicCompanyDetail), instead of a copy that
 * had drifted (another cover, header and fields).
 *
 * No 'use client': the public page renders it on the server, the preview in
 * the browser. `preview` shows the actions as a candidate sees them (the
 * Follow button rather than the owner's follower badge, "Report this
 * company") and takes the Jobs tab from the employer's own feed (the public
 * one needs a public page); the preview page wraps it in PreviewSurface so
 * the actions don't act.
 */

/**
 * "About" is HTML when it came from a careers site, but plain text when the
 * employer typed it (onboarding and the profile have a plain text box). Plain
 * text keeps its line breaks; rendered as HTML alone, its paragraphs ran
 * together.
 */
const HAS_HTML_TAGS = /<[a-z][^>]*>/i;

/** Awards as saved ({ title, issuingOrg or, on older rows, issuer, year, description }) that have a title. */
function awardList(
  value: unknown,
): Array<{ title: string; issuer: string; year: string; description: string }> {
  if (!Array.isArray(value)) return [];
  const text = (v: unknown) =>
    typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
  return value
    .map((a) => {
      const r = a && typeof a === 'object' ? (a as Record<string, unknown>) : {};
      return {
        title: text(r.title),
        issuer: text(r.issuingOrg) || text(r.issuer),
        year: text(r.year),
        description: text(r.description),
      };
    })
    .filter((a) => a.title);
}

export interface CompanyPublicViewProps {
  data: PublicCompanyDetailResult;
  slug: string;
  activeTab: CompanyTabKey;
  availableTabs: Set<CompanyTabKey>;
  /** The employer's own preview (see above) */
  preview?: boolean;
  /**
   * Its industry's and place's company pages, its jobs page and more
   * companies of its industry, read on the server (5 Dec 2026,
   * lib/site-lists companyPageLinks). None on the employer's preview.
   */
  links?: CompanyPageLinks;
  /** The Jobs tab's view as the server read it (5 Dec 2026, CompanyJobsTab `initial`) */
  initialJobs?: ComponentProps<typeof CompanyJobsTab>['initial'];
}

export default function CompanyPublicView({
  data,
  slug,
  activeTab,
  availableTabs,
  preview = false,
  links,
  initialJobs,
}: CompanyPublicViewProps) {
  const { company, jobs, openJobsCount } = data;
  const unclaimed = Boolean(data.unclaimed);
  // Reviews of an unclaimed profile are open unless the setting turns them off.
  const reviewsOpen = data.reviewsOpen !== false;
  const averageRating = data.averageRating ?? 0;
  const totalReviews = data.totalReviews ?? 0;
  const topJobProfiles = data.topJobProfiles ?? [];
  const socialLinks = companySocialLinks(
    (company as { socialLinks?: Record<string, unknown> | null }).socialLinks,
  );
  // What the profile says beyond the basics (11 Nov 2026: the page used to
  // receive these and show none of them): awards, funding, office locations,
  // what it offers, and every saved shape of the workplace policies
  const awards = awardList(company.awardsRecognitions);
  // Its list from the catalogue, else its old chips and perks folded in (28 Nov 2026)
  const offer = companyBenefitItems(company);
  const policies = workplacePolicyList(company.workplacePolicies);
  // An individual recruiter has no funding or revenue to show
  const isIndividual = company.accountType === 'INDIVIDUAL';
  const fundingStage =
    !isIndividual && company.fundingStage && company.fundingStage !== 'NOT_APPLICABLE'
      ? (FUNDING_STAGE_LABELS[company.fundingStage] ?? company.fundingStage)
      : null;
  const totalRaised = !isIndividual ? company.totalFundingRaised?.trim() || null : null;
  const revenue = !isIndividual ? company.annualRevenueRange?.trim() || null : null;
  const investors = !isIndividual
    ? [...new Set((company.investors ?? []).map((i) => i.trim()).filter(Boolean))]
    : [];
  const officeLocations = [
    ...new Set((company.locations ?? []).map((l) => l.trim()).filter(Boolean)),
  ];
  const fundingFacts = [
    fundingStage ? { label: 'Stage', value: fundingStage } : null,
    totalRaised ? { label: 'Total raised', value: totalRaised } : null,
    revenue ? { label: 'Annual revenue', value: revenue } : null,
  ].filter((f): f is { label: string; value: string } => f !== null);
  // 12 Nov 2026: what else the profile holds, which the page received and
  // didn't show. Where it is: the city and state (the headquarters when
  // there's no city), and the headquarters on its own when it says more.
  const trimmed = (v: string | null | undefined) => v?.trim() || null;
  const subIndustry = trimmed(company.subIndustry);
  const place = [trimmed(company.city), trimmed(company.state)].filter(Boolean).join(', ') || null;
  const headquarters = trimmed(company.headquarters);
  const headquartersFact =
    headquarters && headquarters.toLowerCase() !== (place ?? '').toLowerCase()
      ? headquarters
      : null;
  const location = place ?? headquarters;
  const companyTypeLabel = company.companyType
    ? (COMPANY_TYPE_LABELS[company.companyType] ?? company.companyType)
    : null;
  // Who it hires for: itself, or (a staffing agency) its clients; an
  // individual recruiter's account says so too
  const hiringTypeLabel = isIndividual
    ? 'Independent recruiter'
    : company.hiringType === 'CONSULTANCY'
      ? 'Staffing agency'
      : null;
  const employees =
    company.employeeCount && company.employeeCount > 0
      ? `~${company.employeeCount.toLocaleString('en-IN')}`
      : null;
  // Its own count first; the office list's length when it gave none
  const offices =
    company.numberOfOffices && company.numberOfOffices > 0
      ? company.numberOfOffices
      : officeLocations.length > 1
        ? officeLocations.length
        : null;
  const parentCompany = !isIndividual ? trimmed(company.parentCompany) : null;
  const stockTicker = !isIndividual ? trimmed(company.stockTicker) : null;
  // Only http(s) links, never a script URL saved as a link
  const websiteUrl = safeHttpUrl(company.website);
  const careersUrl = safeHttpUrl(company.careersPageUrl);
  const blogUrl = safeHttpUrl(company.blogUrl);
  const resourceGroups = [
    ...new Set((company.employeeResourceGroups ?? []).map((g) => g.trim()).filter(Boolean)),
  ];
  const video = videoEmbedOf(company.companyVideoUrl);
  const officePhotos = officePhotosOf(company.officePhotos);

  return (
    <div className="under-public-header bg-[var(--bg)]">
      {/* ━━━━━━━━━━━━━━━━━━━━ FULL-WIDTH HERO ━━━━━━━━━━━━━━━━━━━━
        Cover band stretches edge-to-edge (breaks out of the
        max-w-7xl content rail) and ALWAYS renders — when a company
        hasn't uploaded a cover, we fall back to a soft branded
        gradient + Building2 silhouette + helper text so the hero
        never collapses. The header card sits below the cover
        inside the constrained content rail with the logo pulled
        up via negative margin to overlap the cover edge — same
        pattern Naukri / LinkedIn / Glassdoor use for company /
        profile hero shells. */}
      <div className="relative h-44 w-full overflow-hidden sm:h-56 lg:h-72">
        {company.coverImage ? (
          <Image
            src={company.coverImage}
            alt={coverAlt(company.companyName, company.coverDrawn)}
            fill
            priority
            sizes="100vw"
            unoptimized={!isOptimisableImageHost(company.coverImage)}
            className="object-cover"
          />
        ) : (
          <div
            aria-label="No cover image"
            className="from-primary/15 via-accent/5 flex h-full w-full flex-col items-center justify-center bg-gradient-to-br to-[var(--bg-tertiary)]"
          >
            <Building2 className="h-12 w-12 text-[var(--text-muted)] opacity-30 sm:h-16 sm:w-16" />
            <p className="mt-2 text-xs font-medium tracking-wider text-[var(--text-muted)] uppercase">
              No cover image
            </p>
          </div>
        )}
      </div>

      {/* Header card — full-width container, content constrained.
        The negative top margin pulls the card up over the cover
        band so the logo (which has a further negative margin)
        can overlap the cover bottom edge. */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Card padding="lg" className="relative -mt-12 sm:-mt-14 lg:-mt-16">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-6">
            {/* Logo tile — large, white-ring "cutout" effect over the
              cover. Falls back to a Building2 icon when the company
              hasn't uploaded a logo. */}
            <div className="-mt-16 shrink-0 sm:-mt-20 lg:-mt-24">
              <div className="flex h-28 w-28 items-center justify-center rounded-2xl bg-white shadow-md ring-4 ring-white sm:h-32 sm:w-32 lg:h-36 lg:w-36">
                {company.logo ? (
                  <Image
                    src={company.logo}
                    alt={logoAlt(company.companyName)}
                    width={128}
                    height={128}
                    sizes="(max-width: 640px) 96px, (max-width: 1024px) 112px, 128px"
                    priority
                    unoptimized={!isOptimisableImageHost(company.logo)}
                    className="h-24 w-24 rounded-xl object-contain sm:h-28 sm:w-28 lg:h-32 lg:w-32"
                  />
                ) : (
                  <Building2 className="h-12 w-12 text-[var(--text-muted)] sm:h-14 sm:w-14 lg:h-16 lg:w-16" />
                )}
              </div>
            </div>

            {/* Middle column — name, badges, tagline, speakable AEO
              paragraph, meta row, type badges. */}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h1 className="text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl lg:text-4xl">
                  {company.companyName}
                </h1>
                {company.isVerified && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--success-light)] px-2 py-0.5 text-[11px] font-semibold text-[var(--success-dark)]">
                    <ShieldCheck className="h-3 w-3" />
                    Verified
                  </span>
                )}
                {unclaimed && (
                  <span className="inline-flex items-center rounded-full bg-[var(--bg-tertiary)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                    Not on Hire Adda yet
                  </span>
                )}
                {reviewsOpen && (
                  <RatingBadge
                    rating={averageRating}
                    count={totalReviews}
                    size="sm"
                    href={`/companies/${encodeURIComponent(company.slug ?? company.id)}/reviews`}
                  />
                )}
              </div>
              {company.tagline && (
                <p className="mt-2 text-sm text-[var(--text-secondary)] sm:text-base">
                  {company.tagline}
                </p>
              )}
              {/* AEO + Speakable: deterministic one-line answer to
                "tell me about <company name>". Voice/AI engines
                read this region (the `[data-speakable]` selector
                is wired into the WebPage JSON-LD's
                `speakableCssSelectors`), so we keep the paragraph
                in the DOM for SEO + crawlers + AI answer engines.
                Visually hidden with `sr-only` because the same
                facts (verified, open-jobs count, industry, size,
                city, founded year, website) are already visible
                in the badge row + meta row above — leaving it
                on-screen reads as duplication. */}
              <p data-speakable="true" className="sr-only">
                {company.companyName}
                {company.industry ? ` is a ${company.industry} company` : ' is a company'}
                {company.companySize ? ` with ${company.companySize} employees` : ''}
                {location ? ` based in ${location}` : ''}
                {company.foundedYear ? `, founded in ${company.foundedYear}` : ''}
                {`. ${openJobsCount > 0 ? `${openJobsCount} open jobs` : 'No open jobs right now'} on Hire Adda`}
                {company.isVerified
                  ? ' — GST-verified employer.'
                  : unclaimed
                    ? ', listed from other sites.'
                    : '.'}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                {company.industry && (
                  <span className="flex items-center gap-1">
                    <Briefcase className="h-3.5 w-3.5" />{' '}
                    {links?.industryHref ? (
                      // Its industry's companies (5 Dec 2026)
                      <Link
                        href={links.industryHref}
                        className="hover:text-primary hover:underline"
                      >
                        {company.industry}
                      </Link>
                    ) : (
                      company.industry
                    )}
                    {subIndustry ? ` · ${subIndustry}` : ''}
                  </span>
                )}
                {company.companySize && (
                  <span className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" /> {company.companySize}
                  </span>
                )}
                {location && (
                  <span className="flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {links?.placeHref ? (
                      // Its place's companies (5 Dec 2026)
                      <Link href={links.placeHref} className="hover:text-primary hover:underline">
                        {location}
                      </Link>
                    ) : (
                      location
                    )}
                  </span>
                )}
                {company.foundedYear && (
                  <span className="flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" /> Founded {company.foundedYear}
                  </span>
                )}
                {websiteUrl && (
                  <a
                    href={websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary flex items-center gap-1 hover:underline"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    Website
                  </a>
                )}
                {careersUrl && (
                  <a
                    href={careersUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary flex items-center gap-1 hover:underline"
                  >
                    <BriefcaseBusiness className="h-3.5 w-3.5" />
                    Careers
                  </a>
                )}
                {blogUrl && (
                  <a
                    href={blogUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary flex items-center gap-1 hover:underline"
                  >
                    <Newspaper className="h-3.5 w-3.5" />
                    Blog
                  </a>
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {companyTypeLabel && (
                  <Badge variant="info" size="sm">
                    {companyTypeLabel}
                  </Badge>
                )}
                {hiringTypeLabel && (
                  <Badge variant="secondary" size="sm">
                    {hiringTypeLabel}
                  </Badge>
                )}
                {openJobsCount > 0 && (
                  <Badge variant="success" size="sm">
                    {openJobsCount} open jobs
                  </Badge>
                )}
              </div>
            </div>

            {/* Right column — Follow / Following toggle + follower
              count. `isFollowing` is intentionally omitted from
              initialStatus — the public endpoint response is
              shared across users (auth-fragmented but not per-
              user) so per-user follow state must come from the
              dedicated /follow-status endpoint that the button
              calls on mount (~50ms). followersCount is shared/
              public, safe to seed from the SSR fetch. On mobile
              the flex parent stacks, so this lands below the
              middle column naturally — full-width inside the
              card. */}
            <div className="shrink-0 sm:self-start">
              <CompanyFollowButton
                idOrSlug={company.slug ?? company.id}
                viewAs={preview ? 'candidate' : undefined}
                companyOwnerUserId={(company as { userId?: string | null }).userId ?? null}
                initialStatus={{
                  isFollowing: false,
                  followersCount: Number((data as { followersCount?: number }).followersCount ?? 0),
                }}
              />
              {data.claimable && company.slug && (
                <div className="text-center sm:text-right">
                  <ClaimCompanyCta slug={company.slug} />
                </div>
              )}
              {/* Company integrity: report it; an employer without a
                company of their own can ask to join its team */}
              <CompanyPageIntegrityActions
                companyId={company.id}
                viewAs={preview ? 'candidate' : undefined}
                companyName={company.companyName}
                companyOwnerUserId={(company as { userId?: string | null }).userId ?? null}
              />
            </div>
          </div>
        </Card>
        {unclaimed && (
          <div
            role="note"
            className="mt-4 flex items-start gap-3 rounded-xl border border-[var(--border)] bg-white p-4 text-sm text-[var(--text-secondary)]"
          >
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-muted)]" />
            <p>
              <span className="font-semibold text-[var(--text)]">
                {company.companyName} hasn&apos;t joined Hire Adda.
              </span>{' '}
              We list its open jobs from its own careers site and other public sources, and you
              apply on the company&apos;s own site. This page isn&apos;t managed by the company.{' '}
              Represent this company?{' '}
              {data.claimable && company.slug && (
                <ClaimCompanyCta slug={company.slug} variant="link" />
              )}
              <Link href="/bot#opt-out" className="text-primary hover:underline">
                Ask us to stop listing it
              </Link>
            </p>
          </div>
        )}
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━ MAIN CONTENT GRID ━━━━━━━━━━━━━━━━━━━━
        Tabs + tab panels (left) + persistent sidebar (right).
        Starts BELOW the full-width hero card, so the aside no
        longer runs alongside the company header — it docks below
        it like the user-requested Naukri-style hero pattern. */}
      <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="min-w-0 space-y-6">
            <CompanyDetailTabs openJobsCount={openJobsCount} available={availableTabs} />

            {/* ════════════════ Overview tab ════════════════ */}
            {activeTab === 'overview' && (
              <>
                {company.description && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">About</h2>
                    <div
                      className={`prose prose-sm max-w-none text-[var(--text-secondary)]${
                        HAS_HTML_TAGS.test(company.description) ? '' : 'whitespace-pre-line'
                      }`}
                      dangerouslySetInnerHTML={{ __html: company.description }}
                    />
                  </Card>
                )}
                {/* The video and the first office photos, where search engines see them */}
                <OfficeMediaStrip
                  companyName={company.companyName}
                  city={company.city}
                  video={video}
                  photos={officePhotos}
                  galleryHref={availableTabs.has('gallery') ? '?tab=gallery' : undefined}
                />
                {/* "What they offer": up to 8, what candidates look for first leading */}
                {offer.length > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">What they offer</h2>
                    <BenefitChips items={itemsByPriority(offer)} max={8} showMore={false} />
                    {availableTabs.has('benefits') && (
                      <Link
                        // This page's own Benefits tab (also in the employer's preview)
                        href="?tab=benefits"
                        scroll={false}
                        className="text-primary mt-3 inline-block text-sm font-medium hover:underline"
                      >
                        See all benefits{offer.length > 8 ? ` (${offer.length})` : ''}
                      </Link>
                    )}
                  </Card>
                )}
                {(company.techStack?.length ?? 0) > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Tech stack</h2>
                    <div className="flex flex-wrap gap-1.5">
                      {company.techStack!.map((t) => (
                        <Badge key={t} variant="neutral" size="sm">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  </Card>
                )}
                {(company.specialties?.length ?? 0) > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Specialties</h2>
                    <div className="flex flex-wrap gap-1.5">
                      {company.specialties!.map((s) => (
                        <Badge key={s} variant="neutral" size="sm">
                          {s}
                        </Badge>
                      ))}
                    </div>
                  </Card>
                )}
                {(company.productsServices?.length ?? 0) > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">
                      Products & services
                    </h2>
                    <ul className="grid gap-2 sm:grid-cols-2">
                      {company.productsServices!.map((p) => (
                        <li
                          key={p}
                          className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text)]"
                        >
                          {p}
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
                {awards.length > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">
                      Awards & recognition
                    </h2>
                    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {awards.map((a, i) => (
                        <li
                          key={`${a.title}-${i}`}
                          className="flex gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3"
                        >
                          <Trophy
                            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning-dark)]"
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[var(--text)]">{a.title}</p>
                            {(a.issuer || a.year) && (
                              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                                {[a.issuer, a.year].filter(Boolean).join(' · ')}
                              </p>
                            )}
                            {a.description && (
                              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                                {a.description}
                              </p>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
                {(fundingFacts.length > 0 || investors.length > 0) && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">
                      {investors.length > 0 ? 'Funding & investors' : 'Funding'}
                    </h2>
                    {fundingFacts.length > 0 && (
                      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {fundingFacts.map((f) => (
                          <div
                            key={f.label}
                            className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2"
                          >
                            <dt className="text-xs text-[var(--text-muted)]">{f.label}</dt>
                            <dd className="text-sm font-semibold text-[var(--text)]">{f.value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {investors.length > 0 && (
                      <div className={fundingFacts.length > 0 ? 'mt-4' : undefined}>
                        <h3 className="mb-2 text-sm font-semibold text-[var(--text)]">Investors</h3>
                        <div className="flex flex-wrap gap-1.5">
                          {investors.map((investor) => (
                            <Badge key={investor} variant="neutral" size="sm">
                              {investor}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                  </Card>
                )}
                {officeLocations.length > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Office locations</h2>
                    <ul className="flex flex-wrap gap-2">
                      {officeLocations.map((loc) => (
                        <li
                          key={loc}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1.5 text-sm text-[var(--text)]"
                        >
                          <MapPin
                            className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                            aria-hidden="true"
                          />
                          <span className="min-w-0">{loc}</span>
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
                {socialLinks.length > 0 && (
                  <SocialLinksBento heading="Connect with us" links={socialLinks} />
                )}

                {/* ReviewsByJobProfilesPreview + WriteReviewBox moved
                  into the right-rail <aside> below "Quick facts"
                  so the review CTAs are persistently visible across
                  every tab, not just Overview. */}

                {jobs.length > 0 && (
                  <Card padding="lg">
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-lg font-bold text-[var(--text)]">Open jobs</h2>
                      {/* The company's own jobs page (/companies/{slug}/jobs),
                        which search engines can index; the tab shows the same jobs. */}
                      <Link
                        href={`/companies/${slug}/jobs`}
                        className="text-primary text-xs font-semibold hover:underline"
                      >
                        View all {openJobsCount} jobs →
                      </Link>
                    </div>
                    <ul className="space-y-3">
                      {jobs.slice(0, 3).map((j) => (
                        <li key={j.id}>
                          <PublicJobCard
                            // On the company's own page its name would lead back here
                            linkCompany={false}
                            job={{
                              ...j,
                              experienceMin: j.experienceMin ?? 0,
                              company: {
                                id: company.id,
                                slug: company.slug,
                                companyName: company.companyName,
                                logo: company.logo,
                                isVerified: company.isVerified,
                              },
                            }}
                            applySurface="company_page"
                          />
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
              </>
            )}

            {/* ════════════════ Why work with us ════════════════ */}
            {activeTab === 'why-work-with-us' && company.whyWorkForUs && (
              <Card padding="lg">
                <h2 className="mb-3 text-lg font-bold text-[var(--text)]">
                  Why work with {company.companyName}
                </h2>
                <div className="prose prose-sm max-w-none whitespace-pre-line text-[var(--text-secondary)]">
                  {company.whyWorkForUs}
                </div>
              </Card>
            )}

            {/* ════════════════ Culture ════════════════ */}
            {activeTab === 'culture' && (
              <>
                {company.missionStatement && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Our mission</h2>
                    <p className="text-sm leading-relaxed whitespace-pre-line text-[var(--text-secondary)]">
                      {company.missionStatement}
                    </p>
                  </Card>
                )}
                {company.visionStatement && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Our vision</h2>
                    <p className="text-sm leading-relaxed whitespace-pre-line text-[var(--text-secondary)]">
                      {company.visionStatement}
                    </p>
                  </Card>
                )}
                {(company.coreValues?.length ?? 0) > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Core values</h2>
                    <ul className="grid gap-2 sm:grid-cols-2">
                      {company.coreValues!.map((v) => (
                        <li
                          key={v}
                          className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-sm text-[var(--text)]"
                        >
                          {v}
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
                {company.companyCulture && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">
                      Working at {company.companyName}
                    </h2>
                    <p className="text-sm leading-relaxed whitespace-pre-line text-[var(--text-secondary)]">
                      {company.companyCulture}
                    </p>
                  </Card>
                )}
                {company.diversityStatement && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">
                      Diversity & inclusion
                    </h2>
                    <p className="text-sm leading-relaxed whitespace-pre-line text-[var(--text-secondary)]">
                      {company.diversityStatement}
                    </p>
                  </Card>
                )}
                {company.csrInitiatives && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Social impact</h2>
                    <p className="text-sm leading-relaxed whitespace-pre-line text-[var(--text-secondary)]">
                      {company.csrInitiatives}
                    </p>
                  </Card>
                )}
                {resourceGroups.length > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">
                      Employee resource groups
                    </h2>
                    <ul className="flex flex-wrap gap-2">
                      {resourceGroups.map((group) => (
                        <li
                          key={group}
                          className="inline-flex max-w-full items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1.5 text-sm text-[var(--text)]"
                        >
                          <Users
                            className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                            aria-hidden="true"
                          />
                          <span className="min-w-0">{group}</span>
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
              </>
            )}

            {/* ════════════════ Benefits ════════════════ */}
            {activeTab === 'benefits' && (
              <>
                {/* A card per group with its icon (lib/benefits-catalog.ts, 28 Nov 2026) */}
                {offer.length > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-1 text-lg font-bold text-[var(--text)]">Benefits & perks</h2>
                    <p className="mb-4 text-sm text-[var(--text-muted)]">
                      What {company.companyName} offers everyone who works there
                    </p>
                    <BenefitSections items={offer} />
                  </Card>
                )}
                {/* Every saved shape: a list of { title, description }, or older
                    rows' { policyName: text } (lib/company-profile.ts) */}
                {policies.length > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">
                      Workplace policies
                    </h2>
                    <ul className="space-y-3">
                      {policies.map((p, i) => (
                        <li
                          key={`${p.title || 'policy'}-${i}`}
                          className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3"
                        >
                          {p.title && (
                            <p className="text-sm font-semibold text-[var(--text)]">
                              {policyTitle(p.title)}
                            </p>
                          )}
                          {p.description && (
                            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                              {p.description}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
              </>
            )}

            {/* ════════════════ People ════════════════ */}
            {activeTab === 'people' && (
              <>
                {Array.isArray(company.leadershipTeam) && company.leadershipTeam.length > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Leadership</h2>
                    <ul className="grid gap-3 sm:grid-cols-2">
                      {(
                        company.leadershipTeam as Array<{
                          name?: string;
                          designation?: string;
                          imageUrl?: string;
                          bio?: string;
                          linkedinUrl?: string;
                        }>
                      ).map((p, i) => (
                        <li
                          key={`${p.name ?? 'leader'}-${i}`}
                          className="flex gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3"
                        >
                          {p.imageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={p.imageUrl}
                              alt={personAlt({
                                name: p.name,
                                role: p.designation,
                                company: company.companyName,
                              })}
                              className="h-14 w-14 shrink-0 rounded-full object-cover"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-[var(--text)]">{p.name}</p>
                            {p.designation && (
                              <p className="text-xs text-[var(--text-muted)]">{p.designation}</p>
                            )}
                            {p.bio && (
                              <ExpandableText
                                text={p.bio}
                                lines={3}
                                className="mt-1 text-xs text-[var(--text-secondary)]"
                              />
                            )}
                            {p.linkedinUrl && (
                              <a
                                href={p.linkedinUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary mt-1 inline-block text-xs font-semibold hover:underline"
                              >
                                LinkedIn ↗
                              </a>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
                {Array.isArray(company.employeeTestimonials) &&
                  company.employeeTestimonials.length > 0 && (
                    <Card padding="lg">
                      <h2 className="mb-3 text-lg font-bold text-[var(--text)]">
                        What our team says
                      </h2>
                      <ul className="space-y-3">
                        {(
                          company.employeeTestimonials as Array<{
                            name?: string;
                            designation?: string;
                            department?: string;
                            quote?: string;
                            imageUrl?: string;
                          }>
                        ).map((t, i) => (
                          <li
                            key={`${t.name ?? 'testimonial'}-${i}`}
                            className="rounded-lg border-l-2 border-[var(--primary)] bg-[var(--bg-secondary)] p-3"
                          >
                            {t.quote && (
                              <p className="text-sm text-[var(--text-secondary)] italic">
                                &ldquo;{t.quote}&rdquo;
                              </p>
                            )}
                            <p className="mt-2 text-xs font-semibold text-[var(--text)]">
                              — {t.name}
                              {t.designation ? `, ${t.designation}` : ''}
                              {t.department?.trim() && (
                                <span className="font-normal text-[var(--text-muted)]">
                                  {' '}
                                  · {t.department.trim()}
                                </span>
                              )}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </Card>
                  )}
              </>
            )}

            {/* ════════════════ Gallery ════════════════ */}
            {activeTab === 'gallery' && (
              <>
                {video && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Company video</h2>
                    {video.kind === 'link' ? (
                      // Not a YouTube or Vimeo link: no player to embed, so
                      // it opens where it lives
                      <a
                        href={video.watchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--border-hover)]"
                      >
                        <CirclePlay className="text-primary h-8 w-8 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          Watch {company.companyName}&apos;s video
                        </span>
                        <ExternalLink
                          className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                          aria-hidden="true"
                        />
                      </a>
                    ) : (
                      // YouTube's no-cookie player or Vimeo's (lib/video-embed.ts;
                      // both allowed by the CSP frame-src)
                      <div className="aspect-video overflow-hidden rounded-xl bg-black">
                        <iframe
                          src={video.embedUrl}
                          title={`${company.companyName} video`}
                          loading="lazy"
                          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                          allowFullScreen
                          referrerPolicy="strict-origin-when-cross-origin"
                          className="h-full w-full"
                        />
                      </div>
                    )}
                  </Card>
                )}
                {Array.isArray(company.officePhotos) && company.officePhotos.length > 0 && (
                  <Card padding="lg">
                    <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Office photos</h2>
                    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {(
                        company.officePhotos as Array<{
                          url?: string;
                          caption?: string;
                          location?: string;
                        }>
                      ).map((p, i, all) => (
                        <li key={`photo-${i}`} className="overflow-hidden rounded-xl">
                          {p.url && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={p.url}
                              alt={officePhotoAlt({
                                company: company.companyName,
                                caption: p.caption,
                                location: p.location,
                                city: company.city,
                                index: i,
                                count: all.length,
                              })}
                              className="aspect-video w-full object-cover"
                            />
                          )}
                          {(p.caption || p.location) && (
                            <p className="mt-1 px-1 text-xs text-[var(--text-muted)]">
                              {p.caption}
                              {p.location ? ` · ${p.location}` : ''}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
              </>
            )}

            {/* ════════════════ Hiring process ════════════════ */}
            {activeTab === 'hiring' && company.interviewProcess && (
              <Card padding="lg">
                <h2 className="mb-3 text-lg font-bold text-[var(--text)]">Hiring process</h2>
                <p className="text-sm leading-relaxed whitespace-pre-line text-[var(--text-secondary)]">
                  {company.interviewProcess}
                </p>
              </Card>
            )}

            {/* ════════════════ Jobs ════════════════
              Filterable + paginated. Filter pills auto-populate
              from this company's actual job-set so visitors only
              see options that exist (per Phase 19 + the "dynamic
              filter options" brief). */}
            {activeTab === 'jobs' && (
              <CompanyJobsTab
                slug={slug}
                source={preview ? 'preview' : 'public'}
                initial={preview ? undefined : initialJobs}
                company={{
                  id: company.id,
                  slug: company.slug,
                  companyName: company.companyName,
                  logo: company.logo,
                  isVerified: company.isVerified,
                }}
              />
            )}
          </div>

          <aside className="space-y-6">
            <Card padding="lg">
              <h3 className="mb-2 text-xs font-bold tracking-wider text-[var(--text-muted)] uppercase">
                Quick facts
              </h3>
              <dl className="space-y-2 text-sm">
                {company.foundedYear && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Founded</dt>
                    <dd className="text-right font-medium text-[var(--text)]">
                      {company.foundedYear}
                    </dd>
                  </div>
                )}
                {company.companySize && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Size</dt>
                    <dd className="text-right font-medium text-[var(--text)]">
                      {company.companySize}
                    </dd>
                  </div>
                )}
                {employees && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Employees</dt>
                    <dd className="text-right font-medium text-[var(--text)]">{employees}</dd>
                  </div>
                )}
                {company.industry && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Industry</dt>
                    <dd className="text-right font-medium text-[var(--text)]">
                      {company.industry}
                    </dd>
                  </div>
                )}
                {subIndustry && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Sub-industry</dt>
                    <dd className="text-right font-medium text-[var(--text)]">{subIndustry}</dd>
                  </div>
                )}
                {headquartersFact && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Headquarters</dt>
                    <dd className="min-w-0 text-right font-medium break-words text-[var(--text)]">
                      {headquartersFact}
                    </dd>
                  </div>
                )}
                {location && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Location</dt>
                    <dd className="min-w-0 text-right font-medium break-words text-[var(--text)]">
                      {location}
                    </dd>
                  </div>
                )}
                {offices && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Offices</dt>
                    <dd className="text-right font-medium text-[var(--text)]">
                      {offices} {offices === 1 ? 'location' : 'locations'}
                    </dd>
                  </div>
                )}
                {parentCompany && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Parent company</dt>
                    <dd className="min-w-0 text-right font-medium break-words text-[var(--text)]">
                      {parentCompany}
                    </dd>
                  </div>
                )}
                {stockTicker && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Stock ticker</dt>
                    <dd className="text-right font-medium text-[var(--text)]">{stockTicker}</dd>
                  </div>
                )}
                {fundingStage && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Funding</dt>
                    <dd className="text-right font-medium text-[var(--text)]">{fundingStage}</dd>
                  </div>
                )}
                {revenue && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">Revenue</dt>
                    <dd className="text-right font-medium text-[var(--text)]">{revenue}</dd>
                  </div>
                )}
              </dl>
            </Card>

            {/* Reviews-by-job-profiles preview + write-a-review CTA
              live here (sidebar) instead of in the Overview tab body
              so they stay visible across every tab. The right rail
              is the natural home for review-driven CTAs since it's
              also where Quick facts surface the rating context. */}
            {reviewsOpen && (
              <>
                <ReviewsByJobProfilesPreview
                  companySlug={company.slug ?? company.id}
                  topJobProfiles={topJobProfiles}
                  totalReviews={totalReviews}
                />
                <WriteReviewBox
                  companySlug={company.slug ?? company.id}
                  companyName={company.companyName}
                />
              </>
            )}
          </aside>
        </div>
      </section>

      {/* More companies of its industry, its jobs page, its industry's and
          place's company pages (5 Dec 2026) */}
      {links && <LinkGroupsNav label="More companies" groups={links.groups} />}

      {/* Breadcrumbs — sit at the bottom of the page (above the
        site footer) instead of the traditional top placement, for
        visual consistency with Contact / Job-detail / etc. The
        JSON-LD BreadcrumbList is already emitted via
        `breadcrumbSchema()` inside the `jsonLd` graph above, so
        we pass `withSchema={false}` to avoid duplicate schema. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[{ name: 'Companies', href: '/companies' }, { name: company.companyName }]}
            withSchema={false}
          />
        </div>
      </div>
    </div>
  );
}
