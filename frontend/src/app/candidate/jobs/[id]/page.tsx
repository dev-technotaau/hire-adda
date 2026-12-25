'use client';

import StageFitNote from '@/components/jobs/StageFitNote';
import { useStageCandidate } from '@/components/jobs/use-stage-candidate';
import JobEligibilityMarks from '@/components/jobs/JobEligibilityMarks';
import { useState, useMemo, useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import { useActionTrigger } from '@/hooks/use-action-trigger';
import { resolveApplyAction, WALK_IN_DETAILS_ID } from '@/lib/job-apply';
import Link from 'next/link';
import {
  MapPin,
  Briefcase,
  Clock,
  Building2,
  Bookmark,
  Share2,
  ArrowLeft,
  Users,
  UserPlus,
  GraduationCap,
  Globe,
  IndianRupee,
  CheckCircle,
  AlertCircle,
  ExternalLink,
  Mail,
  Shield,
  Calendar,
  ShieldCheck,
  Ban,
  ChevronRight,
  Flag,
  AlertTriangle,
} from 'lucide-react';
import DOMPurify from 'isomorphic-dompurify';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button, { buttonVariants } from '@/components/ui/Button';
import Tag from '@/components/ui/Tag';
import PreferredSkillTag, { PreferredSkillsIcon } from '@/components/jobs/PreferredSkillTag';
import Tabs from '@/components/ui/Tabs';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import Tooltip from '@/components/ui/Tooltip';
import PresenceIndicator from '@/components/ui/PresenceIndicator';
import ScreeningQuestionForm from '@/components/ui/ScreeningQuestionForm';
import RatingBadge from '@/components/reviews/RatingBadge';
import HiringTeamCard from '@/components/jobs/HiringTeamCard';
import JobMatchCard from '@/components/matching/JobMatchCard';
import ReportJobModal from '@/components/jobs/ReportJobModal';
import JobSafetyNotice from '@/components/jobs/JobSafetyNotice';
import { experienceText, jobTypeKnown, sourceLogoOf } from '@/lib/external-jobs';
import SourceLogo from '@/components/jobs/SourceLogo';
import { employmentTypeFor } from '@/lib/json-ld';
import { useJob, useApplyJob, useSaveJob, useAppliedJobIds } from '@/hooks/use-jobs';
import { useListHref, useUrlParam } from '@/hooks/use-url-state';
import { useBottomBar } from '@/hooks/use-bottom-bar';
import { ROUTES } from '@/constants/routes';
import { QUERY_KEYS } from '@/constants/config';
import { useQuery } from '@tanstack/react-query';
import { candidateService } from '@/services/candidate.service';
import {
  JOB_TYPE_LABELS,
  WORK_MODE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  SHIFT_TYPE_LABELS,
  SALARY_TYPE_LABELS,
  EDUCATION_LEVEL_LABELS,
  COMPANY_TYPE_LABELS,
  URGENCY_LEVEL_LABELS,
  NOTICE_PERIOD_PREFERENCE_LABELS,
  FUNCTIONAL_AREA_LABELS,
  SPECIFIC_DEGREE_LABELS,
  GENDER_PREFERENCE_LABELS,
  DRIVING_LICENSE_TYPE_LABELS,
} from '@/constants/enums';
import {
  cn,
  formatSalaryRange,
  formatDate,
  formatRelativeDate,
  getExperienceLabel,
  jobPostedAt,
} from '@/lib/utils';
import { formatSalaryAsLPA, jobLanguageName } from '@/utils/format';
import { applicantsLabel, openingsLabel, salaryHidden } from '@/lib/job-stats';
import { startJobShare } from '@/lib/job-share';
import { analytics } from '@/lib/analytics/track';
import type { ApiError } from '@/types/api';
import type { Job, SalaryType, ScreeningAnswerInput } from '@/types/job';
import ExternalApplyLink from '@/components/jobs/ExternalApplyLink';
import { formFailed } from '@/lib/analytics/funnel';
import JobBenefitsSection from '@/components/benefits/JobBenefitsSection';
import { usePreferredBenefits } from '@/components/benefits/use-preferred-benefits';
import { alsoAtCompany, benefitName, jobOwnBenefitItems } from '@/lib/benefits-catalog';
import { htmlHasWords } from '@/lib/html-words';

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in';

const SALARY_UNIT_MAP: Record<SalaryType, string> = {
  ANNUAL: 'YEAR',
  MONTHLY: 'MONTH',
  HOURLY: 'HOUR',
};

function buildJobPostingJsonLd(job: Job) {
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: job.description,
    datePosted: jobPostedAt(job),
    ...(job.applicationDeadline && { validThrough: job.applicationDeadline }),
    ...(job.expiresAt && !job.applicationDeadline && { validThrough: job.expiresAt }),
    ...(job.external && job.external.jobTypeKnown === false
      ? {}
      : { employmentType: employmentTypeFor(job.type) ?? 'FULL_TIME' }),
    // A job from another source is applied to on the employer's site.
    ...(job.external ? { directApply: false } : {}),
    jobLocation: {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: job.location,
        addressCountry: 'IN',
      },
    },
    ...(job.isRemote && {
      jobLocationType: 'TELECOMMUTE',
    }),
    url: `${APP_URL}/candidate/jobs/${job.id}`,
  };

  // Salary
  if (job.salaryDisclosed && job.salaryMin) {
    jsonLd.baseSalary = {
      '@type': 'MonetaryAmount',
      currency: job.currency || 'INR',
      value: {
        '@type': 'QuantitativeValue',
        ...(job.salaryMax && job.salaryMax !== job.salaryMin
          ? { minValue: job.salaryMin, maxValue: job.salaryMax }
          : { value: job.salaryMin }),
        unitText: SALARY_UNIT_MAP[job.salaryType || 'ANNUAL'],
      },
    };
  }

  // Experience
  if (job.experienceMin > 0 || job.experienceMax) {
    jsonLd.experienceRequirements = {
      '@type': 'OccupationalExperienceRequirements',
      monthsOfExperience: (job.experienceMin || 0) * 12,
    };
  }

  // Education
  if (job.educationRequired) {
    jsonLd.educationRequirements = {
      '@type': 'EducationalOccupationalCredential',
      credentialCategory: job.educationRequired,
    };
  }

  // Skills
  if (job.skillsRequired.length > 0) {
    jsonLd.skills = job.skillsRequired.join(', ');
  }

  // Industry
  if (job.industry) {
    jsonLd.industry = job.industry;
  }

  // What it offers (28 Nov 2026): its own items and its company's it shows
  const offered = [
    ...jobOwnBenefitItems(job),
    ...alsoAtCompany(job, jobOwnBenefitItems(job), job.companyBenefitItems ?? []),
  ];
  if (offered.length > 0) jsonLd.jobBenefits = offered.map(benefitName).join(', ');

  // Number of openings
  if (job.numberOfOpenings) {
    jsonLd.totalJobOpenings = job.numberOfOpenings;
  }

  // Hiring organization
  if (job.company && !job.isConfidential) {
    jsonLd.hiringOrganization = {
      '@type': 'Organization',
      name: job.company.companyName,
      ...(job.company.logo && { logo: job.company.logo }),
      ...(job.company.website && { sameAs: job.company.website }),
    };
  } else {
    jsonLd.hiringOrganization = { '@type': 'Organization', name: 'Confidential' };
  }

  return jsonLd;
}

export default function JobDetailPage() {
  const params = useParams();
  const id = params.id as string;

  const { data, isLoading, error: jobError } = useJob(id);
  const applyMutation = useApplyJob();
  const { isSaved, setSaved, savingId } = useSaveJob();
  const { applied: appliedJobIds, appliedElsewhere } = useAppliedJobIds();
  // Their years, stage and current pay, for the notes on the job's level and pay
  const stageCandidate = useStageCandidate();
  // The benefits that matter to them (D12): marked on the job's offer
  const preferredBenefits = usePreferredBenefits();
  // "Back to Jobs" returns to the search as it was left
  const jobsHref = useListHref(ROUTES.CANDIDATE.JOBS);
  // The phone's sticky Apply bar (either kind; only one shows): the corner's
  // floating buttons move up above it instead of covering the button
  const applyBarRef = useBottomBar();

  const [activeTab, setActiveTab] = useUrlParam<string>('tab', 'description', [
    'description',
    'requirements',
    'benefits',
    'company',
  ]);
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [coverLetter, setCoverLetter] = useState('');
  const [screeningAnswers, setScreeningAnswers] = useState<Record<string, string>>({});
  const [justApplied, setJustApplied] = useState(false);
  const [showHowToApply, setShowHowToApply] = useState(false);

  const job = data?.data;
  // How this job takes applications (lib/job-apply.ts): the apply form only
  // for jobs Hire Adda takes applications for; the API refuses the rest.
  const applyAction = useMemo(() => (job ? resolveApplyAction(job, 'detail') : undefined), [job]);
  const external = job?.external ?? null;
  const [reportOpen, setReportOpen] = useState(false);

  // One job_view per job, with where the job comes from.
  const viewed = useRef<string | null>(null);
  useEffect(() => {
    if (!job || viewed.current === job.id) return;
    viewed.current = job.id;
    analytics.track({
      name: 'job_view',
      props: {
        jobId: job.id,
        title: job.title,
        companyName: job.company?.companyName,
        origin: external ? 'EXTERNAL' : 'NATIVE',
        source: external?.attribution?.sourceName,
      },
    });
  }, [job, external]);
  const openApplyForm = () => {
    analytics.track({
      name: 'job_apply_click',
      props: { jobId: id, origin: 'NATIVE', surface: 'detail' },
    });
    setShowApplyModal(true);
  };

  const isApplied = justApplied || appliedJobIds.has(id);
  // An external job the candidate said they applied to on the employer's site.
  const appliedOnSite = appliedElsewhere.has(id);

  const isFullyFilled = useMemo(
    () => job?.numberOfOpenings != null && (job._hiredCount ?? 0) >= job.numberOfOpenings,
    [job?.numberOfOpenings, job?._hiredCount],
  );

  const handleApply = async () => {
    // Validate required screening questions
    const requiredQs = (job?.screeningQuestions || []).filter((q) => q.isRequired);
    for (const q of requiredQs) {
      if (!screeningAnswers[q.id]?.trim()) {
        formFailed('job_apply', 'VALIDATION', { step: 'screening' });
        showToast.error(`Please answer: "${q.question}"`);
        return;
      }
    }
    try {
      const answers: ScreeningAnswerInput[] = Object.entries(screeningAnswers)
        .filter(([, val]) => val.trim())
        .map(([questionId, answer]) => ({ questionId, answer }));
      await applyMutation.mutateAsync({
        jobId: id,
        coverLetter: coverLetter || undefined,
        screeningAnswers: answers.length > 0 ? answers : undefined,
      });
      closeApplyForm();
      setCoverLetter('');
      setScreeningAnswers({});
      setJustApplied(true);
      showToast.success('Application submitted successfully!');
      analytics.track({
        name: 'job_apply',
        props: { jobId: id, title: job?.title, companyName: job?.company?.companyName },
      });
    } catch (err) {
      const error = err as ApiError;
      showToast.error(error.message || 'Failed to apply');
    }
  };

  // Post-auth action triggers — when a guest bounces through login from
  // a public job CTA (?action=apply / ?action=save), carry on with what they
  // started. The hook strips the param after firing. "Save" only ever saves,
  // so a job saved before stays saved. "Apply" follows the
  // job's method: the apply form, its walk-in details, or how to apply
  // elsewhere. The job may still be loading when it fires, so the request is
  // held until the job is here (the dialogs below derive from it).
  const [applyRequested, setApplyRequested] = useState(false);
  useActionTrigger('apply', () => setApplyRequested(true));
  useActionTrigger('save', () => void setSaved(id, true));
  const walkInDetailsShown = applyAction?.kind === 'walk_in' && applyAction.hasDetails;
  // Not to someone who had applied already: the page says "Applied"
  const applyFormOpen =
    showApplyModal || (applyRequested && applyAction?.kind === 'in_platform' && !isApplied);
  const howToApplyOpen =
    showHowToApply ||
    (applyRequested && !!applyAction && applyAction.kind !== 'in_platform' && !walkInDetailsShown);
  const scrollToWalkIn = () =>
    document
      .getElementById(WALK_IN_DETAILS_ID)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  useEffect(() => {
    if (applyRequested && walkInDetailsShown) scrollToWalkIn();
  }, [applyRequested, walkInDetailsShown]);
  function closeApplyForm() {
    setShowApplyModal(false);
    setApplyRequested(false);
  }
  // An anonymous profile (STAGE-FEATURES EP4): applying shows them to this
  // company, so the apply form says so (read only while it's open)
  const { data: anonymousState } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.ANONYMOUS,
    queryFn: () => candidateService.getAnonymous(),
    enabled: applyFormOpen,
    staleTime: 60_000,
  });
  const closeHowToApply = () => {
    setShowHowToApply(false);
    setApplyRequested(false);
  };

  // The public page, which anyone can open (this page needs a login); a
  // private posting has none, so its own address. A followed link of its own
  // (lib/job-share.ts).
  const handleShare = () => {
    if (job) startJobShare(job, 'CANDIDATE_JOB_PAGE', { allowPageLink: true });
  };

  const tabs = [
    { key: 'description', label: 'Description' },
    { key: 'requirements', label: 'Requirements' },
    { key: 'benefits', label: 'Benefits' },
    { key: 'company', label: 'Company' },
  ];

  if (isLoading) {
    return (
      <DashboardLayout requiredRole={['CANDIDATE']}>
        <div className="space-y-6">
          <Skeleton variant="rect" height={200} />
          <Skeleton variant="text" lines={5} />
        </div>
      </DashboardLayout>
    );
  }

  // A job that has ended (alerts and saved lists link here): say so, and
  // offer similar open jobs.
  const jobApiError = jobError as unknown as ApiError | null;
  const closedJob =
    jobApiError?.code === 'JOB_CLOSED'
      ? ((jobApiError.details ?? {}) as {
          title?: string;
          location?: string;
          companyName?: string | null;
        })
      : null;
  if (!job && closedJob) {
    const similar = new URLSearchParams();
    if (closedJob.title) similar.set('q', closedJob.title);
    if (closedJob.location) similar.set('location', closedJob.location);
    return (
      <DashboardLayout requiredRole={['CANDIDATE']}>
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Ban className="h-12 w-12 text-[var(--text-muted)]" />
          <h2 className="mt-4 text-lg font-semibold text-[var(--text)]">This job has closed</h2>
          <p className="mt-1 max-w-md text-sm text-[var(--text-muted)]">
            {closedJob.title
              ? `${closedJob.title}${closedJob.companyName ? ` at ${closedJob.companyName}` : ''} is no longer accepting applications.`
              : 'This job is no longer accepting applications.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href={`${ROUTES.CANDIDATE.JOBS}?${similar.toString()}`}>
              <Button tooltip="Open jobs like this one">Find similar jobs</Button>
            </Link>
            <Link href={jobsHref}>
              <Button variant="outline" tooltip="Return to job listings">
                Back to Jobs
              </Button>
            </Link>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  if (!job) {
    return (
      <DashboardLayout requiredRole={['CANDIDATE']}>
        <div className="flex flex-col items-center justify-center py-20">
          <AlertCircle className="h-12 w-12 text-[var(--text-muted)]" />
          <h2 className="mt-4 text-lg font-semibold text-[var(--text)]">Job Not Found</h2>
          <Link href={jobsHref}>
            <Button variant="outline" className="mt-4" tooltip="Return to job listings">
              Back to Jobs
            </Button>
          </Link>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      {/* JobPosting structured data for Google for Jobs: a job from another
          source only when its SEO mode is INDEX_MARKUP. */}
      {(!external || (external.seoMode === 'INDEX_MARKUP' && !external.softHidden)) && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(buildJobPostingJsonLd(job)) }}
        />
      )}
      <div className="space-y-6">
        {/* Back */}
        <Tooltip content="Back to job listings">
          <Link
            href={jobsHref}
            className="inline-flex items-center gap-1 text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Jobs
          </Link>
        </Tooltip>

        {external?.softHidden && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-light)] p-4 text-sm text-[var(--text)]"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning-dark)]" />
            <p>
              <span className="font-semibold">Temporarily unavailable.</span> This job is out of
              search while we check it. It may have closed: check the employer&apos;s site before
              you apply.
            </p>
          </div>
        )}

        {/* Header */}
        <Card>
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            {/* Below 360px the logo sits above the title, which then has the
                card's whole width */}
            <div className="flex min-w-0 gap-4 max-[360px]:flex-col max-[360px]:gap-3">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-tertiary)]">
                {job.isConfidential ? (
                  <Shield className="h-8 w-8 text-[var(--text-muted)]" />
                ) : job.company?.logo ? (
                  <img
                    src={job.company.logo}
                    alt={job.company.companyName}
                    className="h-14 w-14 rounded-lg object-contain"
                  />
                ) : (
                  <Building2 className="h-8 w-8 text-[var(--text-muted)]" />
                )}
              </div>
              <div className="min-w-0">
                <h1 className="text-xl font-bold text-[var(--text)] sm:text-2xl">{job.title}</h1>
                <p className="mt-1 text-[var(--text-secondary)]">
                  {job.isConfidential ? (
                    'Confidential Company'
                  ) : (
                    <>
                      {job.clientCompanyName ? (
                        <>
                          {job.clientCompanyName}{' '}
                          <span className="text-xs text-[var(--text-muted)]">
                            via {job.company?.companyName}
                          </span>
                        </>
                      ) : (
                        job.company?.companyName
                      )}
                    </>
                  )}
                  {!job.isConfidential && job.company?.isVerified && (
                    <CheckCircle className="text-success ml-1.5 inline h-4 w-4" />
                  )}
                </p>
                {external?.attribution && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    {external.attribution.linkUrl ? (
                      <a
                        href={external.attribution.linkUrl}
                        target="_blank"
                        rel={`${external.attribution.rel} noopener`}
                        className="hover:text-primary hover:underline"
                      >
                        {external.attribution.detailLine}
                      </a>
                    ) : (
                      external.attribution.detailLine
                    )}
                    {/* The logo the source's licence requires, at its minimum size. */}
                    <SourceLogo logo={sourceLogoOf({ external })} />
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-[var(--text-muted)]">
                  <span className="flex items-center gap-1">
                    <MapPin className="h-4 w-4" /> {job.location}
                  </span>
                  {job.additionalLocations.length > 0 && (
                    <span className="text-xs">{job.additionalLocations.join(', ')}</span>
                  )}
                  <span className="flex items-center gap-1">
                    <Briefcase className="h-4 w-4" />{' '}
                    {external && !external.experienceKnown ? (
                      experienceText(job)
                    ) : (
                      <>
                        {getExperienceLabel(job.experienceMin)}
                        {job.experienceMax ? ` - ${getExperienceLabel(job.experienceMax)}` : '+'}
                      </>
                    )}
                  </span>
                  <span className="flex items-center gap-1">
                    <IndianRupee className="h-4 w-4" />
                    {salaryHidden(job)
                      ? 'Not Disclosed'
                      : (job.currency || 'INR').toUpperCase() === 'INR' &&
                          job.salaryType === 'ANNUAL'
                        ? formatSalaryAsLPA(job.salaryMin, job.salaryMax)
                        : formatSalaryRange(job.salaryMin, job.salaryMax, job.currency)}
                    {job.salaryNegotiable && !salaryHidden(job) && (
                      <span className="text-success ml-1">(Negotiable)</span>
                    )}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="h-4 w-4" /> {formatRelativeDate(jobPostedAt(job))}
                  </span>
                  {/* Openings, and applicants as a band (never the exact number) */}
                  {openingsLabel(job.numberOfOpenings) && (
                    <span className="flex items-center gap-1">
                      <UserPlus className="h-4 w-4" /> {openingsLabel(job.numberOfOpenings)}
                    </span>
                  )}
                  {applicantsLabel(job.applicantsBand) && (
                    <Tooltip content="People who applied on Hire Adda, rounded down">
                      <span className="flex items-center gap-1">
                        <Users className="h-4 w-4" /> {applicantsLabel(job.applicantsBand)}
                      </span>
                    </Tooltip>
                  )}
                </div>
                {/* The job against them: its level, its pay against their
                    current CTC, and who may apply (STAGE-FEATURES E1, EP1, H2, H3) */}
                <StageFitNote
                  job={job}
                  candidate={stageCandidate}
                  className="mt-2 text-xs font-medium text-amber-700"
                />
                <JobEligibilityMarks job={job} />
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {job.type && jobTypeKnown(job) && (
                    <Badge variant="info">{JOB_TYPE_LABELS[job.type]}</Badge>
                  )}
                  {job.workMode && (
                    <Badge variant="neutral">{WORK_MODE_LABELS[job.workMode]}</Badge>
                  )}
                  {job.shiftType && (
                    <Badge variant="neutral">{SHIFT_TYPE_LABELS[job.shiftType]}</Badge>
                  )}
                  {job.urgencyLevel && job.urgencyLevel !== 'NORMAL' && (
                    <Badge variant={job.urgencyLevel === 'URGENT' ? 'warning' : 'error'}>
                      {URGENCY_LEVEL_LABELS[job.urgencyLevel]}
                    </Badge>
                  )}
                  {job.isFeatured && <Badge variant="secondary">Featured</Badge>}
                  {job.isPwdFriendly && <Badge variant="success">PwD Friendly</Badge>}
                  {job.visaSponsorshipAvailable && <Badge variant="info">Visa Sponsorship</Badge>}
                  {job.functionalArea && (
                    <Badge variant="neutral">{FUNCTIONAL_AREA_LABELS[job.functionalArea]}</Badge>
                  )}
                </div>
                {job.diversityTags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {job.diversityTags.map((tag) => (
                      <Badge key={tag} variant="neutral">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void setSaved(id, !isSaved(id))}
                disabled={savingId === id}
                aria-pressed={isSaved(id)}
                tooltip={isSaved(id) ? 'Remove from your saved jobs' : 'Save this job for later'}
              >
                <Bookmark className={cn('mr-1.5 h-4 w-4', isSaved(id) && 'fill-current')} />{' '}
                {isSaved(id) ? 'Saved' : 'Save'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleShare}
                tooltip="Share this job listing"
              >
                <Share2 className="mr-1.5 h-4 w-4" /> Share
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setReportOpen(true)}
                tooltip="Report a problem with this job"
              >
                <Flag className="mr-1.5 h-4 w-4" /> Report
              </Button>
              {applyAction?.kind === 'source' ? (
                appliedOnSite ? (
                  <Tooltip content="You told us you applied on the employer's site">
                    <Link href={`${ROUTES.CANDIDATE.APPLICATIONS}?tab=elsewhere`}>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-success border-[var(--success)]/30"
                      >
                        <CheckCircle className="mr-1.5 h-4 w-4" /> Applied on site
                      </Button>
                    </Link>
                  </Tooltip>
                ) : (
                  <ExternalApplyLink
                    jobId={job.id}
                    surface="detail"
                    source={external?.attribution?.sourceName}
                    className={buttonVariants({ size: 'sm' })}
                  >
                    <ExternalLink className="h-4 w-4 shrink-0" /> {applyAction.label}
                  </ExternalApplyLink>
                )
              ) : isApplied ? (
                <Tooltip content="View your application">
                  <Link href={ROUTES.CANDIDATE.APPLICATIONS}>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-success border-[var(--success)]/30"
                    >
                      <CheckCircle className="mr-1.5 h-4 w-4" /> Applied
                    </Button>
                  </Link>
                </Tooltip>
              ) : isFullyFilled ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled
                  className="opacity-60"
                  tooltip="All openings for this position have been filled"
                >
                  <Ban className="mr-1.5 h-4 w-4" /> Positions Filled
                </Button>
              ) : applyAction?.kind === 'external' ? (
                <a href={applyAction.url} target="_blank" rel="noopener noreferrer">
                  <Button size="sm" tooltip={`Apply on ${applyAction.host}`}>
                    <ExternalLink className="mr-1.5 h-4 w-4" /> Apply Externally
                  </Button>
                </a>
              ) : applyAction?.kind === 'email' ? (
                <a href={applyAction.href}>
                  <Button size="sm" tooltip="Send application via email">
                    <Mail className="mr-1.5 h-4 w-4" /> Apply via Email
                  </Button>
                </a>
              ) : applyAction?.kind === 'walk_in' ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    applyAction.hasDetails ? scrollToWalkIn() : setShowHowToApply(true)
                  }
                  tooltip="When and where to walk in"
                >
                  <MapPin className="mr-1.5 h-4 w-4" /> Walk-in Details
                </Button>
              ) : applyAction?.kind === 'unavailable' ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowHowToApply(true)}
                  tooltip={applyAction.reason}
                >
                  <AlertCircle className="mr-1.5 h-4 w-4" /> How to Apply
                </Button>
              ) : (
                <Button size="sm" onClick={openApplyForm} tooltip="Submit your application">
                  Apply Now
                </Button>
              )}
            </div>
          </div>
        </Card>

        {/* Key Details */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              label: 'Openings',
              value: job.numberOfOpenings
                ? `${job._hiredCount ?? 0}/${job.numberOfOpenings} filled`
                : 'N/A',
              icon: Users,
            },
            {
              label: 'Education',
              value: job.educationRequired ? EDUCATION_LEVEL_LABELS[job.educationRequired] : 'Any',
              icon: GraduationCap,
            },
            {
              label: 'Experience Level',
              value: job.experienceLevel ? EXPERIENCE_LEVEL_LABELS[job.experienceLevel] : 'Any',
              icon: Briefcase,
            },
            {
              label: 'Salary Type',
              value: job.salaryType ? SALARY_TYPE_LABELS[job.salaryType] : 'N/A',
              icon: IndianRupee,
            },
          ].map((item) => (
            <Card key={item.label} padding="sm">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]">
                  <item.icon className="h-4 w-4 text-[var(--text-muted)]" />
                </div>
                <div>
                  <p className="text-xs text-[var(--text-muted)]">{item.label}</p>
                  <p className="text-sm font-medium text-[var(--text)]">{item.value}</p>
                </div>
              </div>
            </Card>
          ))}
        </div>

        {/* How the candidate fits the job: score, parts, reasons, gaps (19 Nov 2026) */}
        <JobMatchCard
          jobId={job.id}
          // The coach's application note as the cover letter, where they can apply here
          onUseNote={
            applyAction?.kind === 'in_platform' &&
            !isApplied &&
            !isFullyFilled &&
            job.status === 'OPEN'
              ? (note) => {
                  setCoverLetter(note);
                  openApplyForm();
                }
              : undefined
          }
        />

        {/* Skills: the chips, and under them the job's words on them (28 Nov 2026) */}
        {((job.skillsRequired?.length ?? 0) > 0 ||
          (job.niceToHaveSkills?.length ?? 0) > 0 ||
          htmlHasWords(job.keyTechnicalSkills) ||
          htmlHasWords(job.preferredSkillsText)) && (
          <Card>
            {((job.skillsRequired?.length ?? 0) > 0 || htmlHasWords(job.keyTechnicalSkills)) && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-[var(--text)]">Required Skills</h3>
                {(job.skillsRequired?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {job.skillsRequired.map((skill) => (
                      <Tag key={skill} label={skill} variant="primary" />
                    ))}
                  </div>
                )}
                {htmlHasWords(job.keyTechnicalSkills) && (
                  <div className="mt-3">
                    <h4 className="mb-1 text-sm font-medium text-[var(--text)]">
                      Key Technical Skills
                    </h4>
                    <div
                      className="prose prose-sm max-w-none text-[var(--text-secondary)]"
                      dangerouslySetInnerHTML={{
                        __html: DOMPurify.sanitize(job.keyTechnicalSkills ?? ''),
                      }}
                    />
                  </div>
                )}
              </div>
            )}
            {((job.niceToHaveSkills?.length ?? 0) > 0 || htmlHasWords(job.preferredSkillsText)) && (
              <div
                className={
                  (job.skillsRequired?.length ?? 0) > 0 || htmlHasWords(job.keyTechnicalSkills)
                    ? 'mt-4'
                    : ''
                }
              >
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                  <PreferredSkillsIcon />
                  Preferred Skills
                  <span className="font-normal text-[var(--text-muted)]">(nice to have)</span>
                </h3>
                {(job.niceToHaveSkills?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {job.niceToHaveSkills.map((skill) => (
                      <PreferredSkillTag key={skill} skill={skill} />
                    ))}
                  </div>
                )}
                {htmlHasWords(job.preferredSkillsText) && (
                  <div
                    className="prose prose-sm mt-3 max-w-none text-[var(--text-secondary)]"
                    dangerouslySetInnerHTML={{
                      __html: DOMPurify.sanitize(job.preferredSkillsText ?? ''),
                    }}
                  />
                )}
              </div>
            )}
          </Card>
        )}

        {/* Job Details */}
        <Card>
          <h3 className="mb-3 text-base font-semibold text-[var(--text)]">Job Details</h3>
          <div className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
            {job.role?.trim() && (
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)]">Role</span>
                <span className="text-right text-[var(--text)]">{job.role}</span>
              </div>
            )}
            {job.industry && (
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)]">Industry Type</span>
                <span className="text-right text-[var(--text)]">{job.industry}</span>
              </div>
            )}
            {job.department && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Department</span>
                <span className="text-[var(--text)]">{job.department}</span>
              </div>
            )}
            {!(job.external && job.external.jobTypeKnown === false) && (
              <div className="flex justify-between gap-3">
                <span className="text-[var(--text-muted)]">Employment Type</span>
                <span className="text-right text-[var(--text)]">{JOB_TYPE_LABELS[job.type]}</span>
              </div>
            )}
            {job.roleCategory && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Role Category</span>
                <span className="text-[var(--text)]">{job.roleCategory}</span>
              </div>
            )}
            {job.preferredEducationField && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Education Field</span>
                <span className="text-[var(--text)]">{job.preferredEducationField}</span>
              </div>
            )}
            {job.ugRequired && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">UG Required</span>
                <span className="text-[var(--text)]">{EDUCATION_LEVEL_LABELS[job.ugRequired]}</span>
              </div>
            )}
            {job.pgRequired && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">PG Required</span>
                <span className="text-[var(--text)]">{EDUCATION_LEVEL_LABELS[job.pgRequired]}</span>
              </div>
            )}
            {job.isRemote && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Remote</span>
                <span className="text-success">Yes</span>
              </div>
            )}
            {job.travelRequired && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Travel</span>
                <span className="text-[var(--text)]">Required</span>
              </div>
            )}
            {job.accommodationProvided && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Accommodation</span>
                <span className="text-success">Provided</span>
              </div>
            )}
            {job.genderPreference && job.genderPreference !== 'ANY' && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Gender Pref.</span>
                <span className="text-[var(--text)]">
                  {GENDER_PREFERENCE_LABELS[job.genderPreference]}
                </span>
              </div>
            )}
            {job.drivingLicenseRequired && job.drivingLicenseRequired !== 'NONE' && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Driving License</span>
                <span className="text-[var(--text)]">
                  {DRIVING_LICENSE_TYPE_LABELS[job.drivingLicenseRequired]}
                </span>
              </div>
            )}
            {(job.ageMin || job.ageMax) && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Age</span>
                <span className="text-[var(--text)]">
                  {job.ageMin || '—'} – {job.ageMax || '—'} years
                </span>
              </div>
            )}
            {job.backgroundCheckRequired && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Background Check</span>
                <span className="text-[var(--text)]">Required</span>
              </div>
            )}
            {job.passportRequired && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Passport</span>
                <span className="text-[var(--text)]">Required</span>
              </div>
            )}
            {job.applicationDeadline && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Deadline</span>
                <span className="text-[var(--text)]">{formatDate(job.applicationDeadline)}</span>
              </div>
            )}
            {job.expiresAt && (
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Listing Open Until</span>
                <span className="text-[var(--text)]">{formatDate(job.expiresAt)}</span>
              </div>
            )}
          </div>

          {/* Specific Degrees */}
          {(job.specificDegrees?.length ?? 0) > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-xs text-[var(--text-muted)]">Accepted Degrees</p>
              <div className="flex flex-wrap gap-1.5">
                {job.specificDegrees.map((d) => (
                  <Tag key={d} label={SPECIFIC_DEGREE_LABELS[d] || d} size="sm" />
                ))}
              </div>
            </div>
          )}

          {/* Years of passing it's open to (STAGE-FEATURES H3) */}
          {(job.eligibleBatches?.length ?? 0) > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-xs text-[var(--text-muted)]">Eligible Batches</p>
              <div className="flex flex-wrap gap-1.5">
                {job.eligibleBatches!.map((y) => (
                  <Tag key={y} label={String(y)} size="sm" />
                ))}
              </div>
            </div>
          )}

          {/* Degree Specializations */}
          {(job.degreeSpecializations?.length ?? 0) > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-xs text-[var(--text-muted)]">Degree Specializations</p>
              <div className="flex flex-wrap gap-1.5">
                {job.degreeSpecializations.map((spec) => (
                  <Tag key={spec} label={spec} size="sm" />
                ))}
              </div>
            </div>
          )}

          {/* Languages Required */}
          {(job.languagesRequired?.length ?? 0) > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-xs text-[var(--text-muted)]">Languages Required</p>
              <div className="flex flex-wrap gap-1.5">
                {job.languagesRequired.map((lang) => (
                  <Tag key={jobLanguageName(lang)} label={jobLanguageName(lang)} size="sm" />
                ))}
              </div>
            </div>
          )}

          {/* Tags */}
          {(job.tags?.length ?? 0) > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-xs text-[var(--text-muted)]">Keywords</p>
              <div className="flex flex-wrap gap-1.5">
                {job.tags.map((tag) => (
                  <Tag key={tag} label={tag} size="sm" />
                ))}
              </div>
            </div>
          )}

          {/* Bond Details */}
          {job.bondDetails && (
            <div className="mt-3">
              <p className="mb-1 text-xs text-[var(--text-muted)]">Bond / Service Agreement</p>
              <p className="text-sm text-[var(--text)]">{job.bondDetails}</p>
            </div>
          )}
        </Card>

        {/* Walk-in Details (the "Walk-in Details" button scrolls here) */}
        {job.isWalkIn && job.walkInVenue && (
          <Card id={WALK_IN_DETAILS_ID} className="scroll-mt-24">
            <h3 className="mb-3 text-base font-semibold text-[var(--text)]">Walk-in Details</h3>
            <div className="space-y-2 text-sm text-[var(--text-secondary)]">
              {job.walkInStartDate && (
                <p>
                  <span className="text-[var(--text-muted)]">Date:</span>{' '}
                  {formatDate(job.walkInStartDate)}
                  {job.walkInEndDate ? ` – ${formatDate(job.walkInEndDate)}` : ''}
                </p>
              )}
              {job.walkInTime && (
                <p>
                  <span className="text-[var(--text-muted)]">Time:</span> {job.walkInTime}
                </p>
              )}
              <p>
                <span className="text-[var(--text-muted)]">Venue:</span> {job.walkInVenue}
              </p>
              {job.walkInContactPerson && (
                <p>
                  <span className="text-[var(--text-muted)]">Contact:</span>{' '}
                  {job.walkInContactPerson}
                  {job.walkInContactPhone ? ` (${job.walkInContactPhone})` : ''}
                </p>
              )}
              {job.walkInInstructions && (
                <p>
                  <span className="text-[var(--text-muted)]">Instructions:</span>{' '}
                  {job.walkInInstructions}
                </p>
              )}
            </div>
          </Card>
        )}

        {/* Hiring team + Call / WhatsApp HR (renders nothing when the job offers neither) */}
        <HiringTeamCard
          jobId={job.id}
          jobTitle={job.title}
          hiringTeam={job.hiringTeam}
          directHrContact={job.directHrContact}
        />

        {/* Notice Period */}
        {job.noticePeriodPreference.length > 0 && (
          <Card padding="sm">
            <p className="mb-1.5 text-xs text-[var(--text-muted)]">Notice Period Preference</p>
            <div className="flex flex-wrap gap-1.5">
              {job.noticePeriodPreference.map((np) => (
                <Badge key={np} variant="neutral">
                  {NOTICE_PERIOD_PREFERENCE_LABELS[np]}
                </Badge>
              ))}
            </div>
          </Card>
        )}

        {/* Tabs Content */}
        <Card>
          <Tabs tabs={tabs} activeTab={activeTab} onChange={setActiveTab} />
          <div className="mt-4">
            {activeTab === 'description' && (
              <div className="prose prose-sm max-w-none text-[var(--text-secondary)]">
                {job.summary?.trim() && (
                  <p className="text-base whitespace-pre-line text-[var(--text)]">{job.summary}</p>
                )}
                <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(job.description) }} />
                {job.keyResponsibilities && (
                  <>
                    <h3 className="mt-6 text-base font-semibold text-[var(--text)]">
                      Key Responsibilities
                    </h3>
                    <div
                      dangerouslySetInnerHTML={{
                        __html: DOMPurify.sanitize(job.keyResponsibilities),
                      }}
                    />
                  </>
                )}
                {job.interviewProcess && (
                  <>
                    <h3 className="mt-6 text-base font-semibold text-[var(--text)]">
                      Interview Process
                    </h3>
                    <p className="whitespace-pre-wrap">{job.interviewProcess}</p>
                  </>
                )}
              </div>
            )}
            {activeTab === 'requirements' && (
              <div className="prose prose-sm max-w-none text-[var(--text-secondary)]">
                {job.requirements ? (
                  <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(job.requirements) }} />
                ) : (
                  <p className="text-[var(--text-muted)]">No specific requirements listed.</p>
                )}
                {job.certificationsRequired.length > 0 && (
                  <div className="mt-4">
                    <h3 className="text-base font-semibold text-[var(--text)]">
                      Required Certifications
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {job.certificationsRequired.map((cert) => (
                        <Tag key={cert} label={cert} variant="outline" />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            {activeTab === 'benefits' && (
              // The job's own items, then "Also at {Company}", then its text
              // (components/benefits/JobBenefitsSection.tsx, 28 Nov 2026)
              <JobBenefitsSection
                title={null}
                job={job}
                extraHtml={job.benefits ? DOMPurify.sanitize(job.benefits) : null}
                companyName={job.company?.companyName}
                companyHref={
                  job.company?.slug && job.company.publicSearchable !== false
                    ? `/companies/${job.company.slug}?tab=benefits`
                    : null
                }
                preferred={preferredBenefits}
                empty={
                  <p className="text-sm text-[var(--text-muted)]">
                    No benefits information listed.
                  </p>
                }
              />
            )}
            {activeTab === 'company' && (
              <div>
                {job.isConfidential ? (
                  <div className="flex items-center gap-4 py-6">
                    <Shield className="h-10 w-10 text-[var(--text-muted)]" />
                    <div>
                      <h3 className="font-semibold text-[var(--text)]">Confidential Company</h3>
                      <p className="text-sm text-[var(--text-muted)]">
                        Company details are hidden for this listing. They will be shared after your
                        application is reviewed.
                      </p>
                    </div>
                  </div>
                ) : job.company ? (
                  <div className="space-y-4">
                    {/* Cover Image Banner */}
                    {job.company.coverImage && (
                      <div className="relative -mx-4 -mt-4 mb-4 h-48 w-[calc(100%+2rem)] overflow-hidden rounded-t-lg sm:-mx-6 sm:-mt-6 sm:mb-6 sm:w-[calc(100%+3rem)]">
                        <img
                          src={job.company.coverImage}
                          alt={`${job.company.companyName} cover`}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    )}

                    <div className="flex items-center gap-4">
                      <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-[var(--bg-tertiary)]">
                        {job.company.logo ? (
                          <img
                            src={job.company.logo}
                            alt={job.company?.companyName || 'Company logo'}
                            className="h-12 w-12 rounded-lg object-contain"
                          />
                        ) : (
                          <Building2 className="h-7 w-7 text-[var(--text-muted)]" />
                        )}
                      </div>
                      <div>
                        <h3 className="flex flex-wrap items-center gap-2 font-semibold text-[var(--text)]">
                          {job.company.companyName}
                          {job.company.isVerified ? (
                            <Badge variant="success" size="sm">
                              <ShieldCheck className="mr-0.5 h-3 w-3" /> Verified
                            </Badge>
                          ) : external?.unclaimedCompany ? (
                            <Tooltip content="This company hasn't joined Hire Adda; its jobs come from other sites">
                              <span>
                                <Badge variant="neutral" size="sm">
                                  Not on Hire Adda
                                </Badge>
                              </span>
                            </Tooltip>
                          ) : (
                            <Badge variant="neutral" size="sm">
                              Not Verified
                            </Badge>
                          )}
                          <RatingBadge
                            rating={(job.company as { averageRating?: number }).averageRating ?? 0}
                            count={(job.company as { totalReviews?: number }).totalReviews ?? 0}
                            size="xs"
                            href={
                              job.company.slug && job.company.publicSearchable !== false
                                ? `/companies/${encodeURIComponent(job.company.slug)}/reviews`
                                : undefined
                            }
                          />
                          {job.company.userId && job.origin !== 'EXTERNAL' && (
                            <PresenceIndicator userId={job.company.userId} showLabel size="sm" />
                          )}
                        </h3>
                        {job.company.tagline && (
                          <p className="text-sm text-[var(--text-secondary)]">
                            {job.company.tagline}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--text-muted)]">
                          {job.company.companyType && (
                            <span>{COMPANY_TYPE_LABELS[job.company.companyType]}</span>
                          )}
                          {job.company.companySize && (
                            <span className="flex items-center gap-1">
                              <Users className="h-3.5 w-3.5" /> {job.company.companySize}
                              {job.company.employeeCount
                                ? ` (${job.company.employeeCount.toLocaleString()})`
                                : ''}
                            </span>
                          )}
                          {job.company.industry && (
                            <span>
                              {job.company.industry}
                              {job.company.subIndustry ? ` · ${job.company.subIndustry}` : ''}
                            </span>
                          )}
                          {(job.company.headquarters || job.company.city) && (
                            <span className="flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5" />{' '}
                              {job.company.headquarters ||
                                [job.company.city, job.company.state].filter(Boolean).join(', ')}
                            </span>
                          )}
                          {job.company.foundedYear && (
                            <span className="flex items-center gap-1">
                              <Calendar className="h-3.5 w-3.5" /> Founded {job.company.foundedYear}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    {/* View full company profile — links to the public
                        SEO surface when a slug exists, or the legacy
                        /company/{id} route which 301-redirects to the
                        slug URL when available. Plan §13 risk #25:
                        "Job → Company tab → Profile button entry path".
                        None when the company hid its page (Settings →
                        Privacy) or is under review: there is no page. */}
                    {job.company.publicSearchable !== false && (
                      <div>
                        <Link
                          href={
                            job.company.slug
                              ? `/companies/${job.company.slug}`
                              : `/company/${job.company.id}`
                          }
                          className="bg-primary/10 text-primary hover:bg-primary/20 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
                        >
                          View full company profile
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    )}
                    {job.company.description && (
                      <p className="line-clamp-4 text-sm leading-relaxed text-[var(--text-secondary)]">
                        {job.company.description}
                      </p>
                    )}
                    {job.company.website && (
                      <Tooltip content="Visit company website">
                        <a
                          href={job.company.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary inline-flex items-center gap-1 text-sm hover:underline"
                        >
                          <Globe className="h-3.5 w-3.5" />{' '}
                          {job.company.website.replace(/^https?:\/\//, '')}
                        </a>
                      </Tooltip>
                    )}
                    {job.company.locations && job.company.locations.length > 0 && (
                      <div>
                        <h4 className="mb-1.5 text-sm font-medium text-[var(--text)]">
                          Office Locations
                        </h4>
                        <div className="flex flex-wrap gap-1.5">
                          {job.company.locations.map((loc: string) => (
                            <span
                              key={loc}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-xs text-[var(--text-secondary)]"
                            >
                              <MapPin className="h-3 w-3" /> {loc}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* View Full Profile */}
                    <Tooltip content="View the full company profile">
                      <Link
                        href={ROUTES.PUBLIC.COMPANY(job.company.id)}
                        className="text-primary mt-2 inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
                      >
                        <Building2 className="h-4 w-4" /> View Full Company Profile
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </Tooltip>
                  </div>
                ) : (
                  <p className="text-[var(--text-muted)]">Company information not available.</p>
                )}
              </div>
            )}
          </div>
        </Card>

        {/* Job scams, then the disclaimer: after all of the job's cards (5 Dec 2026) */}
        <JobSafetyNotice onReport={() => setReportOpen(true)} />

        {/* Sticky apply on the employer's site (a job from another source) */}
        {applyAction?.kind === 'source' && !appliedOnSite && (
          <div
            ref={applyBarRef}
            className="fixed right-0 bottom-0 left-0 z-40 border-t border-[var(--border)] bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:hidden"
          >
            <ExternalApplyLink
              jobId={job.id}
              surface="detail"
              source={external?.attribution?.sourceName}
              className={buttonVariants({ fullWidth: true })}
            >
              <ExternalLink className="h-4 w-4 shrink-0" /> {applyAction.label}
            </ExternalApplyLink>
          </div>
        )}

        {/* Sticky Apply */}
        {job.applyMethod === 'IN_PLATFORM' && !external && (
          <div
            ref={applyBarRef}
            className="fixed right-0 bottom-0 left-0 z-40 border-t border-[var(--border)] bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:hidden"
          >
            {isApplied ? (
              <Link href={ROUTES.CANDIDATE.APPLICATIONS}>
                <Button
                  fullWidth
                  variant="outline"
                  className="text-success border-[var(--success)]/30"
                  tooltip="View your applications"
                >
                  <CheckCircle className="mr-1.5 h-4 w-4" /> Applied — View Applications
                </Button>
              </Link>
            ) : isFullyFilled ? (
              <Button
                fullWidth
                variant="outline"
                disabled
                className="opacity-60"
                tooltip="All openings for this position have been filled"
              >
                <Ban className="mr-1.5 h-4 w-4" /> Positions Filled
              </Button>
            ) : (
              <Button fullWidth onClick={openApplyForm} tooltip="Submit your application">
                Apply Now
              </Button>
            )}
          </div>
        )}

        {/* How to apply, for jobs that take applications elsewhere */}
        <Modal isOpen={howToApplyOpen} onClose={closeHowToApply} title="How to apply" size="sm">
          <div className="space-y-4 text-sm text-[var(--text-secondary)]">
            {applyAction?.kind === 'source' && (
              <>
                <p>
                  {job.company?.companyName || 'The employer'} takes applications for this job on
                  its own site.
                </p>
                <ExternalApplyLink
                  jobId={job.id}
                  surface="detail"
                  source={external?.attribution?.sourceName}
                  className={buttonVariants({ fullWidth: true })}
                >
                  <ExternalLink className="h-4 w-4 shrink-0" /> {applyAction.label}
                </ExternalApplyLink>
              </>
            )}
            {applyAction?.kind === 'external' && (
              <>
                <p>
                  {job.isConfidential ? 'The employer' : job.company?.companyName || 'The employer'}{' '}
                  takes applications for this job on its own site.
                </p>
                <a href={applyAction.url} target="_blank" rel="noopener noreferrer">
                  <Button fullWidth tooltip={`Apply on ${applyAction.host}`}>
                    <ExternalLink className="mr-1.5 h-4 w-4" /> Continue to {applyAction.host}
                  </Button>
                </a>
              </>
            )}
            {applyAction?.kind === 'email' && (
              <>
                <p>
                  Email your CV to{' '}
                  <span className="font-medium text-[var(--text)]">{applyAction.email}</span> with
                  the job title in the subject.
                </p>
                <a href={applyAction.href}>
                  <Button fullWidth tooltip="Send application via email">
                    <Mail className="mr-1.5 h-4 w-4" /> Apply via Email
                  </Button>
                </a>
              </>
            )}
            {applyAction?.kind === 'walk_in' && (
              <p>
                This job takes walk-in candidates. The employer hasn&apos;t published the venue and
                dates yet; check back on this page.
              </p>
            )}
            {applyAction?.kind === 'unavailable' && <p>{applyAction.reason}.</p>}
          </div>
        </Modal>

        <ReportJobModal
          jobId={job.id}
          jobTitle={job.title}
          isOpen={reportOpen}
          onClose={() => setReportOpen(false)}
        />

        {/* Apply Modal */}
        <Modal
          isOpen={applyFormOpen}
          onClose={closeApplyForm}
          title="Apply to this Job"
          size="md"
          trackForm="job_apply"
          footer={
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={closeApplyForm} tooltip="Cancel application">
                Cancel
              </Button>
              <Button
                onClick={handleApply}
                isLoading={applyMutation.isPending}
                tooltip="Submit your application"
              >
                Submit Application
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <div>
              <h3 className="font-medium text-[var(--text)]">{job.title}</h3>
              <p className="text-sm text-[var(--text-muted)]">
                {job.isConfidential ? 'Confidential Company' : job.company?.companyName} ·{' '}
                {job.location}
              </p>
            </div>

            {/* Screening Questions */}
            {(job.screeningQuestions?.length ?? 0) > 0 && (
              <ScreeningQuestionForm
                questions={job.screeningQuestions!}
                answers={screeningAnswers}
                onChange={setScreeningAnswers}
              />
            )}

            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                Cover Letter <span className="text-[var(--text-muted)]">(optional)</span>
              </label>
              <textarea
                value={coverLetter}
                onChange={(e) => setCoverLetter(e.target.value)}
                rows={4}
                placeholder="Tell the employer why you're a great fit for this role..."
                className="focus:border-primary focus:ring-primary/20 w-full resize-none rounded-lg border border-[var(--border)] bg-white p-3 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:ring-2 focus:outline-none"
              />
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Your profile and resume will be shared with the employer.
            </p>
            {anonymousState?.on && (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 ring-1 ring-slate-200">
                Your profile is anonymous to employers. Applying shows this company who you are:
                your name, profile, contact details and resume.
              </p>
            )}
          </div>
        </Modal>
      </div>
    </DashboardLayout>
  );
}
