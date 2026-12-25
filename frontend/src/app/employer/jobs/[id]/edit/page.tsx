'use client';

import BatchYearsInput from '@/components/jobs/BatchYearsInput';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Save, X, Plus } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import PhoneInput from '@/components/ui/PhoneInput';
import ServerAutoSuggest from '@/components/ui/ServerAutoSuggest';
import ServerSuggestionInput from '@/components/ui/ServerSuggestionInput';
import DatePicker from '@/components/ui/DatePicker';
import Textarea from '@/components/ui/Textarea';
import Select, { type SelectOption } from '@/components/ui/Select';
import CurrencySelect from '@/components/ui/CurrencySelect';
import Switch from '@/components/ui/Switch';
import Tag from '@/components/ui/Tag';
import Skeleton from '@/components/ui/Skeleton';
import RichTextEditor from '@/components/ui/RichTextEditor';
import ScreeningQuestionBuilder from '@/components/ui/ScreeningQuestionBuilder';
import { showToast } from '@/components/ui/Toast';
import DirectHrContactField from '@/components/jobs/DirectHrContactField';
import AdditionalLocationsField from '@/components/jobs/AdditionalLocationsField';
import {
  JobCreditNote,
  isOutOfJobCredits,
  jobPaidPeriodRunning,
} from '@/components/billing/JobCreditNote';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { INTEGRITY_STATUS_KEY } from '@/components/company-integrity/IntegrityBanner';
import JobReviewBanner from '@/components/jobs/JobReviewBanner';
import JobReviewStatus from '@/components/jobs/JobReviewStatus';
import { DeadlineDaysSelect, LiveDaysSelect } from '@/components/jobs/ReviewDaysFields';
import { useJobReviewMode } from '@/hooks/use-job-review-mode';
import { useEntitlements } from '@/hooks/use-entitlements';
import { jobService } from '@/services/job.service';
import { employerService } from '@/services/employer.service';
import { ROUTES } from '@/constants/routes';
import { useListHref } from '@/hooks/use-url-state';
import { QUERY_KEYS } from '@/constants/config';
import {
  JOB_TYPE_LABELS,
  WORK_MODE_LABELS,
  SHIFT_TYPE_LABELS,
  EDUCATION_LEVEL_LABELS,
  SALARY_TYPE_LABELS,
  URGENCY_LEVEL_LABELS,
  FUNCTIONAL_AREA_LABELS,
  NOTICE_PERIOD_PREFERENCE_LABELS,
  GENDER_PREFERENCE_LABELS,
  DRIVING_LICENSE_TYPE_LABELS,
  POSTING_VISIBILITY_LABELS,
  APPLY_METHOD_LABELS,
  SPECIFIC_DEGREE_LABELS,
  DIVERSITY_TAG_OPTIONS,
  SALARY_CURRENCY_LABELS,
  getDegreesForLevel,
  getPgLevelOptions,
  getUgLevelOptions,
} from '@/constants/enums';
import { hrDesignationSuggestions } from '@/constants/company-suggestions';
import { useJobFieldSuggestions } from '@/hooks/use-job-field-suggestions';
import { formatSalaryAsLPA, jobLanguageName } from '@/utils/format';
import { saveErrorMessage } from '@/lib/form-fields';
import { listEntryProps, splitListEntry, withListItems } from '@/lib/list-entry';
import {
  buildJobPayload,
  defaultLiveDays,
  experienceLevelHint,
  experienceLevelOptionsFor,
  experienceRangeFor,
  extraLocationsProblem,
  findJobFormProblem,
  forReview,
  listingWindow,
  planLocationsCapOf,
  planValidityDaysOf,
  scheduleProblems,
  toLocalDateTime,
  withoutDays,
  type ExperienceRange,
  JOB_SUMMARY_MAX,
} from '@/lib/job-form';
import { formatDate } from '@/lib/utils';
import type { UpdateJobRequest, UpdateJobPayload, ScreeningQuestionInput } from '@/types/job';
import { DraftJobCoach } from '@/components/matching/employer/JobCoachCard';
import { coachFieldsFromForm } from '@/lib/job-coach-fields';
import BenefitPicker from '@/components/benefits/BenefitPicker';
import {
  alsoAtCompany,
  companyBenefitItems,
  jobOwnBenefitItems,
  jobShowsCompanyBenefits,
  type BenefitItem,
} from '@/lib/benefits-catalog';

function toSelectOptions(labels: Record<string, string>): SelectOption[] {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

const jobTypeOptions = toSelectOptions(JOB_TYPE_LABELS);
const workModeOptions = toSelectOptions(WORK_MODE_LABELS);
const shiftTypeOptions = toSelectOptions(SHIFT_TYPE_LABELS);
const educationLevelOptions = toSelectOptions(EDUCATION_LEVEL_LABELS);
const salaryTypeOptions = toSelectOptions(SALARY_TYPE_LABELS);
const urgencyLevelOptions = toSelectOptions(URGENCY_LEVEL_LABELS);
const functionalAreaOptions = toSelectOptions(FUNCTIONAL_AREA_LABELS);
const genderPreferenceOptions = toSelectOptions(GENDER_PREFERENCE_LABELS);
const drivingLicenseOptions = toSelectOptions(DRIVING_LICENSE_TYPE_LABELS);
const postingVisibilityOptions = toSelectOptions(POSTING_VISIBILITY_LABELS);
const applyMethodOptions = toSelectOptions(APPLY_METHOD_LABELS);
const specificDegreeOptions = toSelectOptions(SPECIFIC_DEGREE_LABELS);

export default function EditJobPage() {
  const params = useParams();
  const id = params.id as string;
  // "Back to My Jobs" returns to the list as it was left
  const myJobsHref = useListHref(ROUTES.EMPLOYER.MY_JOBS);
  const router = useRouter();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<UpdateJobRequest>({});
  const [tagInput, setTagInput] = useState('');
  const [screeningQuestions, setScreeningQuestions] = useState<ScreeningQuestionInput[]>([]);
  const [initialized, setInitialized] = useState(false);
  // What the plan allows the job (backend services/job-credit.ts), and buying
  // a job plan when putting a copy live finds no credit left
  const { hasFeature, snapshot } = useEntitlements();
  // "Schedule for later" on a draft: on once turned on or while a publish time
  // is set; turning it off clears the time
  const [scheduleOn, setScheduleOn] = useState(false);
  const scheduling = scheduleOn || Boolean(form.scheduledPublishAt);
  const upgrade = useUpgradeModal();

  const { data: companyData } = useQuery({
    queryKey: QUERY_KEYS.EMPLOYERS.COMPANY,
    queryFn: () => employerService.getCompany(),
  });
  const isConsultancy = companyData?.data?.hiringType === 'CONSULTANCY';
  // The company's own benefits: marked on the job's picker, and shown on the
  // job (never on a confidential job or one for a client)
  const companyOffer = companyData?.data ? companyBenefitItems(companyData.data) : [];

  const { data: jobData, isLoading } = useQuery({
    queryKey: QUERY_KEYS.JOBS.DETAIL(id),
    queryFn: () => jobService.getJob(id),
    enabled: !!id,
  });

  const updateMutation = useMutation({
    mutationFn: (data: UpdateJobPayload) => jobService.updateJob(id, data),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.DETAIL(id) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.MY_JOBS });
      queryClient.invalidateQueries({ queryKey: INTEGRITY_STATUS_KEY });
      // What became of it: sent to our team, live (the company was verified
      // while it waited), or just saved
      const now = res.data?.status;
      const was = jobData?.data?.status;
      showToast.success(
        now === 'PENDING_REVIEW' && was !== 'PENDING_REVIEW'
          ? "Sent to our team for review. It goes live as soon as it's approved."
          : now === 'OPEN' && was === 'PENDING_REVIEW'
            ? 'Your company is verified, so the job is live now'
            : 'Job updated successfully',
      );
      router.push(ROUTES.EMPLOYER.JOB_DETAIL(id));
    },
    onError: (err) => {
      // Scheduling a copy that hasn't been paid for, with no job credit left
      if (isOutOfJobCredits(err)) {
        upgrade.open({ feature: 'feature.job_post' });
        return;
      }
      // Names the field the API refused instead of a bare "Validation failed".
      showToast.error(saveErrorMessage(err, 'Failed to update job'));
    },
  });

  const job = jobData?.data;
  // A draft not yet paid for (a copy): scheduling it to publish uses a credit
  const unpaidDraft = job?.status === 'DRAFT' && !jobPaidPeriodRunning(job);
  // The expiry can't pass the job's paid period
  const paidUntil = job?.paidUntil ? new Date(job.paidUntil) : undefined;
  // A draft goes live at its scheduled time; the plan's validity counts from
  // then (backend job-credit.ts). If its paid period covers that moment the
  // expiry stays inside the period; otherwise going live starts a new period
  // on the plan, from the publish time.
  const isDraft = job?.status === 'DRAFT';
  const planValidityDays = planValidityDaysOf(snapshot);
  const {
    scheduledFor,
    liveFrom,
    latestExpiry: planLatestExpiry,
  } = listingWindow(isDraft ? form.scheduledPublishAt : null, planValidityDays);
  const periodCoversLive = Boolean(job && jobPaidPeriodRunning(job, liveFrom));
  const newPeriod = isDraft && !periodCoversLive;
  const latestExpiry = newPeriod ? planLatestExpiry : (paidUntil ?? null);
  const timeProblems = scheduleProblems(form, {
    scheduleOn: isDraft && scheduling,
    scheduledFor: isDraft ? scheduledFor : null,
    latestExpiry,
    limit: newPeriod
      ? planValidityDays != null
        ? { kind: 'plan', days: planValidityDays }
        : null
      : paidUntil
        ? { kind: 'paid' }
        : null,
  });
  // Our team's review before a job goes live (backend job-review.service.ts):
  // a company that isn't verified can't schedule, and picks days, counted
  // from the approval, instead of dates, for a job that isn't live yet (a
  // draft, or one waiting for review)
  const { needsReview } = useJobReviewMode();
  const isPending = job?.status === 'PENDING_REVIEW';
  const dayMode = Boolean(job) && (isPending || (needsReview && isDraft));
  // A draft sent to our team when it's saved; one sent back starts on
  const [sendForReview, setSendForReview] = useState<boolean | null>(null);
  const sending = isDraft && needsReview && (sendForReview ?? job?.review?.decision === 'REJECTED');
  // The most days it may stay live: what the credit already spent pays for
  // (waiting), or the plan
  const dayLimit =
    isPending && job?.review?.creditSpent ? (job.review.paidDays ?? null) : planValidityDays;
  const reviewLiveDays = form.liveDays ?? defaultLiveDays(dayLimit);
  // Boosts come with the plan; one the job already has can be turned off
  const canFeature = hasFeature('feature.top_listing_boost') || Boolean(job?.isFeatured);
  const canPremium = hasFeature('feature.top_search_visibility') || Boolean(job?.isPremium);
  // Locations as the plan allows (the Free plan: the main one only); the job
  // keeps the ones it already lists (backend job-credit.ts applyPlanToEdit)
  const locationsCap = planLocationsCapOf(snapshot);
  const maxExtraLocations =
    locationsCap == null ? null : Math.max(locationsCap - 1, job?.additionalLocations?.length ?? 0);

  // Populate form when job data loads
  useEffect(() => {
    if (job && !initialized) {
      setForm({
        title: job.title || '',
        clientCompanyName: job.clientCompanyName || '',
        // The job fields of 28 Nov 2026 (docs/benefits-and-job-fields)
        role: job.role || '',
        summary: job.summary || '',
        keyTechnicalSkills: job.keyTechnicalSkills || '',
        preferredSkillsText: job.preferredSkillsText || '',
        // What it offers: its list, else its old perks and the two tick boxes
        benefitItems: jobOwnBenefitItems(job),
        description: job.description || '',
        keyResponsibilities: job.keyResponsibilities || '',
        requirements: job.requirements || '',
        benefits: job.benefits || '',
        interviewProcess: job.interviewProcess || '',
        location: job.location || '',
        type: job.type || undefined,
        workMode: job.workMode || undefined,
        shiftType: job.shiftType || undefined,
        industry: job.industry || '',
        department: job.department || '',
        experienceMin: job.experienceMin ?? 0,
        experienceMax: job.experienceMax ?? undefined,
        experienceLevel: job.experienceLevel || undefined,
        educationRequired: job.educationRequired || undefined,
        preferredEducationField: job.preferredEducationField || '',
        roleCategory: job.roleCategory || '',
        numberOfOpenings: job.numberOfOpenings ?? undefined,
        salaryMin: job.salaryMin != null ? Number(job.salaryMin) : undefined,
        salaryMax: job.salaryMax != null ? Number(job.salaryMax) : undefined,
        salaryType: job.salaryType || undefined,
        currency: job.currency || '',
        salaryDisclosed: job.salaryDisclosed ?? true,
        isRemote: job.isRemote ?? false,
        relocationAssistance: job.relocationAssistance ?? false,
        travelRequired: job.travelRequired ?? false,
        isWalkIn: job.isWalkIn ?? false,
        contactPerson: job.contactPerson || '',
        contactPersonDesignation: job.contactPersonDesignation || '',
        contactEmail: job.contactEmail || '',
        contactPhone: job.contactPhone || '',
        allowDirectHrContact: job.allowDirectHrContact ?? false,
        skillsRequired: job.skillsRequired || [],
        niceToHaveSkills: job.niceToHaveSkills || [],
        certificationsRequired: job.certificationsRequired || [],
        // Stored as { language } objects; the input edits names.
        languagesRequired: (job.languagesRequired || []).map(jobLanguageName),
        tags: job.tags || [],
        jobPerks: job.jobPerks || [],
        urgencyLevel: job.urgencyLevel || undefined,
        // In local time: slicing the UTC string moved these dates by the
        // timezone offset on every save.
        applicationDeadline: toLocalDateTime(job.applicationDeadline),
        isFeatured: job.isFeatured ?? false,
        isPremium: job.isPremium ?? false,
        expiresAt: job.expiresAt || '',
        // Enterprise fields
        functionalArea: job.functionalArea || undefined,
        referenceCode: job.referenceCode || '',
        ugRequired: job.ugRequired || undefined,
        pgRequired: job.pgRequired || undefined,
        specificDegrees: job.specificDegrees || [],
        degreeSpecializations: job.degreeSpecializations || [],
        eligibleBatches: job.eligibleBatches || [],
        salaryNegotiable: job.salaryNegotiable ?? false,
        noticePeriodPreference: job.noticePeriodPreference || [],
        isConfidential: job.isConfidential ?? false,
        additionalLocations: job.additionalLocations || [],
        accommodationProvided: job.accommodationProvided ?? false,
        walkInStartDate: toLocalDateTime(job.walkInStartDate),
        walkInEndDate: toLocalDateTime(job.walkInEndDate),
        walkInTime: job.walkInTime || '',
        walkInVenue: job.walkInVenue || '',
        walkInContactPerson: job.walkInContactPerson || '',
        walkInContactPhone: job.walkInContactPhone || '',
        walkInInstructions: job.walkInInstructions || '',
        diversityTags: job.diversityTags || [],
        visaSponsorshipAvailable: job.visaSponsorshipAvailable ?? false,
        backgroundCheckRequired: job.backgroundCheckRequired ?? false,
        isPwdFriendly: job.isPwdFriendly ?? false,
        passportRequired: job.passportRequired ?? false,
        bondDetails: job.bondDetails || '',
        drivingLicenseRequired: job.drivingLicenseRequired || undefined,
        ageMin: job.ageMin ?? undefined,
        ageMax: job.ageMax ?? undefined,
        genderPreference: job.genderPreference || undefined,
        postingVisibility: job.postingVisibility || 'PUBLIC',
        applyMethod: job.applyMethod || 'IN_PLATFORM',
        externalApplyUrl: job.externalApplyUrl || '',
        // Date and time (the picker was date-only, so a save reset the time).
        scheduledPublishAt: toLocalDateTime(job.scheduledPublishAt),
        // Waiting for review, or sent back: the days it asked for (sent only
        // while it isn't live, see handleSubmit)
        liveDays: job.review?.liveDays ?? undefined,
        deadlineDays: job.review?.deadlineDays ?? undefined,
      });
      setScreeningQuestions(
        (job.screeningQuestions || []).map((q) => ({
          question: q.question,
          questionType: q.questionType,
          isRequired: q.isRequired,
          isDealBreaker: q.isDealBreaker,
          options: q.options || undefined,
          idealAnswer: q.idealAnswer || undefined,
          displayOrder: q.displayOrder,
        })),
      );
      setInitialized(true);
    }
  }, [job, initialized]);

  // A cleared dropdown keeps '' here; buildJobPayload sends it as null, which
  // clears the saved value (sending undefined left the old value in place).
  // What this job offers: the list, and the two switches search reads kept in step
  const setOffer = (items: BenefitItem[]) =>
    setForm((prev) => ({
      ...prev,
      benefitItems: items,
      accommodationProvided: items.some((i) => i.key === 'accommodation'),
      relocationAssistance: items.some((i) => i.key === 'relocation_assistance'),
    }));

  const handleChange = (field: keyof UpdateJobRequest, value: unknown) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  // What the earlier answers suggest for later fields (skills for the title…)
  const hints = useJobFieldSuggestions(form);

  // A level fills in its usual years only while they're empty (a saved job
  // keeps its own), or still the ones it filled
  const filledRange = useRef<ExperienceRange | null>(null);
  const chooseExperienceLevel = (level: string) => {
    handleChange('experienceLevel', level);
    const range = experienceRangeFor(
      level,
      { min: form.experienceMin, max: form.experienceMax },
      filledRange.current,
    );
    if (range) {
      handleChange('experienceMin', range.min);
      handleChange('experienceMax', range.max);
      filledRange.current = range;
    }
  };

  type ArrayFieldKey =
    | 'skillsRequired'
    | 'niceToHaveSkills'
    | 'certificationsRequired'
    | 'tags'
    | 'jobPerks'
    | 'languagesRequired'
    | 'additionalLocations'
    | 'degreeSpecializations'
    | 'diversityTags'
    | 'specificDegrees'
    | 'noticePeriodPreference';

  // A typed list ("startup, fintech", a pasted column) adds each item (lib/list-entry.ts)
  const addToArray = (
    key: ArrayFieldKey,
    value: string | string[],
    clearFn: (v: string) => void,
  ) => {
    const items =
      typeof value === 'string'
        ? splitListEntry(value, key === 'additionalLocations' ? 'lines' : 'list')
        : value;
    const current = (form[key] || []) as string[];
    const next = withListItems(current, items);
    if (next.length !== current.length) handleChange(key, next);
    clearFn('');
  };

  const removeFromArray = (key: ArrayFieldKey, value: string) => {
    handleChange(
      key,
      ((form[key] || []) as string[]).filter((v) => v !== value),
    );
  };

  // Keywords: a comma, Enter or a pasted list adds each one (lib/list-entry.ts)
  const tagEntry = listEntryProps({
    value: tagInput,
    setValue: setTagInput,
    add: (items) => addToArray('tags', items, setTagInput),
  });

  const handleRemoveTag = (tag: string) => {
    removeFromArray('tags', tag);
  };

  const handleSubmit = () => {
    if (!form.title?.trim()) {
      showToast.error('Job title is required');
      return;
    }
    if (!form.description?.trim()) {
      showToast.error('Job description is required');
      return;
    }
    if (!form.location?.trim()) {
      showToast.error('Location is required');
      return;
    }
    if (!form.skillsRequired || form.skillsRequired.length === 0) {
      showToast.error('At least one required skill is needed');
      return;
    }
    // Required as when posting (the post form's Next button needs them): a
    // job without them drops out of category counts and search filters
    if (!form.type) {
      showToast.error('Job type is required');
      return;
    }
    if (!form.workMode) {
      showToast.error('Work mode is required');
      return;
    }
    if (!form.department?.trim()) {
      showToast.error('Department is required');
      return;
    }
    if (!form.numberOfOpenings || form.numberOfOpenings < 1) {
      showToast.error('Number of openings is required');
      return;
    }
    if (form.experienceMin == null || form.experienceMax == null) {
      showToast.error('Min and max experience are required');
      return;
    }
    // More locations than the plan allows: the API refuses the edit (402)
    const locationsProblem = extraLocationsProblem(
      form.additionalLocations?.length ?? 0,
      maxExtraLocations,
    );
    if (locationsProblem) {
      showToast.error(locationsProblem);
      return;
    }
    // The publish time and the expiry together (days instead, for a job our
    // team reviews before it goes live)
    if (!dayMode) {
      const timeProblem = timeProblems.schedule ?? timeProblems.expiry;
      if (timeProblem) {
        showToast.error(timeProblem);
        return;
      }
      // Validate expiresAt is after applicationDeadline
      if (form.expiresAt && form.applicationDeadline) {
        if (new Date(form.expiresAt) < new Date(form.applicationDeadline)) {
          showToast.error('Job expiration date must be after application deadline');
          return;
        }
      }
    }
    // The API's format and range rules (lib/job-form), named here instead of
    // coming back as "Validation failed".
    const withQuestions = { ...form, screeningQuestions };
    const problem = findJobFormProblem(withQuestions);
    if (problem) {
      showToast.error(problem.message);
      return;
    }
    // Dates as ISO timestamps, cleared dropdowns as null, blank screening
    // questions dropped (an empty list now removes them all), https:// added
    // to the external apply URL.
    if (dayMode) {
      // Waiting for review, or a draft of a company that isn't verified: the
      // days, never dates or a schedule. A draft not being sent keeps just
      // its content; waiting, or being sent, the days go with it (a cleared
      // deadline as null: applications close when it expires).
      const forTeam = forReview({ ...withQuestions, liveDays: reviewLiveDays }, dayLimit);
      const payload = buildJobPayload(
        isPending || sending ? forTeam : withoutDays(forTeam),
        'update',
      );
      if (isPending || sending) payload.deadlineDays = payload.deadlineDays ?? null;
      if (sending) payload.status = 'OPEN';
      updateMutation.mutate(payload);
      return;
    }
    updateMutation.mutate(buildJobPayload(withoutDays(withQuestions), 'update'));
  };

  if (isLoading) {
    return (
      <DashboardLayout requiredRole={['EMPLOYER']}>
        <div className="space-y-6">
          <Skeleton variant="line" width="200px" height="32px" />
          <Skeleton variant="rect" height="400px" />
        </div>
      </DashboardLayout>
    );
  }

  if (!job) {
    return (
      <DashboardLayout requiredRole={['EMPLOYER']}>
        <div className="flex flex-col items-center justify-center py-20">
          <h2 className="text-lg font-semibold text-[var(--text)]">Job not found</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            The job you are trying to edit does not exist.
          </p>
          <Tooltip content="Return to your job listings">
            <Link href={myJobsHref} className="mt-4">
              <Button variant="outline" size="sm">
                Back to My Jobs
              </Button>
            </Link>
          </Tooltip>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        {/* Back Button */}
        <Tooltip content="Return to job details">
          <Link
            href={ROUTES.EMPLOYER.JOB_DETAIL(id)}
            className="inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Job Details
          </Link>
        </Tooltip>

        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Edit Job</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">Update your job listing details</p>
          </div>
          <Button
            leftIcon={<Save className="h-4 w-4" />}
            onClick={handleSubmit}
            isLoading={updateMutation.isPending}
            tooltip={
              sending
                ? 'Save it and send it to our team: it goes live once approved'
                : 'Save all changes to this job'
            }
          >
            {sending ? 'Save and send for review' : 'Save Changes'}
          </Button>
        </div>

        {/* Not verified: jobs wait for our team before going live */}
        <JobReviewBanner />
        {/* This job and our team's review: waiting, or sent back with the reason */}
        <JobReviewStatus job={job} canManage showEditLink={false} />

        {/* Basic Info */}
        <Card>
          <h2 className="mb-4 text-base font-semibold text-[var(--text)]">Basic Information</h2>
          <div className="space-y-4">
            <ServerSuggestionInput
              category="job_title"
              label="Job Title"
              required
              value={form.title || ''}
              onChange={(val) => handleChange('title', val)}
              placeholder="e.g. Senior Software Engineer"
            />
            {/* The role in plain words (28 Nov 2026): the facts block, and matching
                reads it as another name for the title */}
            <ServerSuggestionInput
              category="job_title"
              label="Role"
              value={form.role || ''}
              onChange={(val) => handleChange('role', val)}
              placeholder="e.g. Back End Developer"
              helperText="Optional: the role as people search for it, if the title says more"
            />
            {isConsultancy && (
              <Input
                label="Client Company"
                placeholder="Company this role is for (visible to candidates)"
                value={form.clientCompanyName || ''}
                onChange={(e) => handleChange('clientCompanyName', e.target.value)}
                helperText="The actual company the candidate will work for"
              />
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Experience Level"
                options={experienceLevelOptionsFor(form.type, form.experienceLevel)}
                value={form.experienceLevel || ''}
                onChange={chooseExperienceLevel}
                placeholder="Select level"
                helperText={experienceLevelHint(
                  form.experienceLevel,
                  form.experienceMin,
                  form.experienceMax,
                )}
              />
              <Select
                label="Education Required"
                options={educationLevelOptions}
                value={form.educationRequired || ''}
                onChange={(val) => {
                  handleChange('educationRequired', val);
                  const allowed = getDegreesForLevel(val as string).map((d) => d.value);
                  if (allowed.length === 0) {
                    handleChange('specificDegrees', []);
                  } else {
                    handleChange(
                      'specificDegrees',
                      (form.specificDegrees || []).filter((d) => allowed.includes(d as string)),
                    );
                  }
                }}
                placeholder="Select level"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <ServerAutoSuggest
                label="Preferred Education Field"
                placeholder={`e.g. ${hints.educationFields[0] ?? 'Computer Science'}`}
                contextual={hints.educationFields}
                contextualLabel="For the education asked for"
                value={form.preferredEducationField || ''}
                onChange={(v) => handleChange('preferredEducationField', v as string)}
                category="field_of_study"
                allowCreate
              />
              <ServerAutoSuggest
                label="Role Category"
                placeholder="e.g. Data Analyst, Backend Developer"
                helperText="The standard role, without seniority: it matches candidates who want this role"
                contextual={hints.roles}
                contextualLabel="From the job title"
                value={form.roleCategory || ''}
                onChange={(v) => handleChange('roleCategory', v as string)}
                category="role_category"
                allowCreate
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <ServerAutoSuggest
                label="Industry"
                placeholder="e.g. Information Technology"
                value={form.industry || ''}
                onChange={(v) => handleChange('industry', v as string)}
                category="industry"
                allowCreate
              />
              <ServerAutoSuggest
                label="Department"
                required
                placeholder="e.g. Engineering"
                value={form.department || ''}
                onChange={(v) => handleChange('department', v as string)}
                category="department"
                allowCreate
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Number of Openings"
                required
                type="number"
                placeholder="1"
                value={form.numberOfOpenings?.toString() || ''}
                onChange={(e) =>
                  handleChange(
                    'numberOfOpenings',
                    e.target.value ? Number(e.target.value) : undefined,
                  )
                }
                min={1}
              />
              <Input
                label="Reference Code"
                placeholder="e.g. JOB-2026-001"
                value={form.referenceCode || ''}
                onChange={(e) => handleChange('referenceCode', e.target.value)}
              />
            </div>
            <Select
              label="Functional Area"
              options={functionalAreaOptions}
              value={form.functionalArea || ''}
              onChange={(val) => handleChange('functionalArea', val)}
              placeholder="Select functional area"
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="UG Required"
                options={getUgLevelOptions(form.ugRequired)}
                value={form.ugRequired || ''}
                onChange={(val) => handleChange('ugRequired', val)}
                placeholder="Select UG level"
              />
              <Select
                label="PG Required"
                options={getPgLevelOptions(form.pgRequired)}
                value={form.pgRequired || ''}
                onChange={(val) => handleChange('pgRequired', val)}
                placeholder="Select PG level"
              />
            </div>
            {/* Specific Degrees */}
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                Specific Degrees
                {(!form.educationRequired ||
                  getDegreesForLevel(form.educationRequired).length === 0) && (
                  <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">
                    {!form.educationRequired
                      ? '(select education level first)'
                      : '(not applicable for this level)'}
                  </span>
                )}
              </label>
              <div className="mb-2 flex flex-wrap gap-2">
                {(form.educationRequired && getDegreesForLevel(form.educationRequired).length > 0
                  ? getDegreesForLevel(form.educationRequired)
                  : specificDegreeOptions
                ).map((opt) => (
                  <Tooltip key={opt.value} content={`Toggle ${opt.label}`}>
                    <button
                      type="button"
                      onClick={() => {
                        const arr = form.specificDegrees || [];
                        if (arr.includes(opt.value as never)) {
                          handleChange(
                            'specificDegrees',
                            arr.filter((d) => d !== opt.value),
                          );
                        } else {
                          handleChange('specificDegrees', [...arr, opt.value]);
                        }
                      }}
                      className={`cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors ${(form.specificDegrees || []).includes(opt.value as never) ? 'bg-primary border-primary text-white' : 'hover:border-primary border-[var(--border)] text-[var(--text-muted)]'}`}
                    >
                      {opt.label}
                    </button>
                  </Tooltip>
                ))}
              </div>
            </div>
            <ServerAutoSuggest
              label="Degree Specializations"
              placeholder={`e.g. ${hints.educationFields.slice(0, 2).join(', ') || 'Computer Science, Electronics'}`}
              contextual={hints.educationFields}
              contextualLabel="For the degrees accepted"
              multiple
              allowCreate
              value={form.degreeSpecializations || []}
              onChange={(v) => handleChange('degreeSpecializations', v as string[])}
              category="field_of_study"
            />
            <BatchYearsInput
              value={form.eligibleBatches || []}
              onChange={(v) => handleChange('eligibleBatches', v)}
            />
          </div>
        </Card>

        {/* Description & Details */}
        <Card>
          <h2 className="mb-4 text-base font-semibold text-[var(--text)]">Description & Details</h2>
          <div className="space-y-4">
            <Textarea
              label="Job Summary"
              rows={3}
              value={form.summary || ''}
              onChange={(e) => handleChange('summary', e.target.value)}
              placeholder="Two or three lines on the role: what it is, who it's for, why it matters"
              maxLength={JOB_SUMMARY_MAX}
              showCount
              helperText="Optional. Shown first on the job page, and in search results and shared links"
            />
            <RichTextEditor
              label="Description"
              required
              value={form.description || ''}
              onChange={(v) => handleChange('description', v)}
              placeholder="Describe the role and what the candidate will be doing..."
            />
            <RichTextEditor
              label="Key Responsibilities"
              value={form.keyResponsibilities || ''}
              onChange={(v) => handleChange('keyResponsibilities', v)}
              placeholder="List the key responsibilities for this role..."
            />
            <RichTextEditor
              label="Key Technical Skills"
              value={form.keyTechnicalSkills || ''}
              onChange={(v) => handleChange('keyTechnicalSkills', v)}
              placeholder="The technical skills the role needs, and how they're used..."
            />
            <RichTextEditor
              label="Preferred Skills (in words)"
              value={form.preferredSkillsText || ''}
              onChange={(v) => handleChange('preferredSkillsText', v)}
              placeholder="Skills that would be a plus, in a few words or a list..."
            />
            <RichTextEditor
              label="Requirements"
              value={form.requirements || ''}
              onChange={(v) => handleChange('requirements', v)}
              placeholder="List the qualifications and requirements..."
            />
            <Textarea
              label="Interview Process"
              value={form.interviewProcess || ''}
              onChange={(e) => handleChange('interviewProcess', e.target.value)}
              placeholder="Describe the interview process (e.g. Phone screen -> Technical -> Onsite)"
              rows={3}
            />
          </div>
        </Card>

        {/* Location & Type */}
        <Card>
          <h2 className="mb-4 text-base font-semibold text-[var(--text)]">Location & Work Mode</h2>
          <div className="space-y-4">
            <ServerAutoSuggest
              label="Location"
              required
              value={form.location || ''}
              onChange={(v) => handleChange('location', v as string)}
              category="location"
              allowCreate
              placeholder="e.g. Mumbai, India"
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <Select
                label="Job Type"
                required
                options={jobTypeOptions}
                value={form.type || ''}
                onChange={(val) => {
                  handleChange('type', val || undefined);
                  // An internship is for freshers and entry level
                  if (val === 'INTERNSHIP' && form.experienceLevel !== 'ENTRY') {
                    chooseExperienceLevel('FRESHER');
                  }
                }}
                placeholder="Select job type"
                clearable={false}
              />
              <Select
                label="Work Mode"
                required
                options={workModeOptions}
                value={form.workMode || ''}
                onChange={(val) => {
                  handleChange('workMode', val || undefined);
                  // "Remote" is the work mode: the job search's Remote filter
                  handleChange('isRemote', val === 'REMOTE');
                }}
                placeholder="Select work mode"
                // Required when posting (it's a search filter), so it can't be
                // cleared here either.
                clearable={false}
              />
              <Select
                label="Shift Type"
                options={shiftTypeOptions}
                value={form.shiftType || ''}
                onChange={(val) => handleChange('shiftType', val)}
                placeholder="Select shift"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Switch
                label="Travel required"
                checked={form.travelRequired || false}
                onChange={() => handleChange('travelRequired', !form.travelRequired)}
              />
            </div>
            {/* Within the plan's locations; the job keeps the ones it lists */}
            <AdditionalLocationsField
              value={form.additionalLocations || []}
              onChange={(v) => handleChange('additionalLocations', v)}
              maxExtra={maxExtraLocations}
              onUpgrade={() => upgrade.open({ feature: 'feature.job_locations' })}
              placeholder="e.g. Pune, India"
            />
            <Switch
              label="Walk-in interview"
              // Candidates who apply by walking in need these details
              description={
                form.applyMethod === 'WALK_IN' ? 'On: candidates apply by walking in' : undefined
              }
              checked={form.isWalkIn || form.applyMethod === 'WALK_IN'}
              disabled={form.applyMethod === 'WALK_IN'}
              onChange={() => handleChange('isWalkIn', !form.isWalkIn)}
            />
            {(form.isWalkIn || form.applyMethod === 'WALK_IN') && (
              <div className="space-y-4 rounded-lg border border-[var(--border)] p-4">
                <p className="text-sm font-medium text-[var(--text)]">Walk-in Details</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <DatePicker
                    label="Start Date & Time"
                    value={form.walkInStartDate || ''}
                    onChange={(v) => handleChange('walkInStartDate', v)}
                    mode="datetime"
                  />
                  <DatePicker
                    label="End Date & Time"
                    value={form.walkInEndDate || ''}
                    onChange={(v) => handleChange('walkInEndDate', v)}
                    mode="datetime"
                  />
                </div>
                <Input
                  label="Time"
                  placeholder="e.g. 10:00 AM - 4:00 PM"
                  value={form.walkInTime || ''}
                  onChange={(e) => handleChange('walkInTime', e.target.value)}
                />
                <Input
                  label="Venue"
                  placeholder="Full address of walk-in venue"
                  value={form.walkInVenue || ''}
                  onChange={(e) => handleChange('walkInVenue', e.target.value)}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Contact Person"
                    placeholder="HR Manager Name"
                    value={form.walkInContactPerson || ''}
                    onChange={(e) => handleChange('walkInContactPerson', e.target.value)}
                  />
                  <PhoneInput
                    label="Contact Phone"
                    placeholder="9876xxxxxx"
                    value={form.walkInContactPhone || ''}
                    onValueChange={(val) => handleChange('walkInContactPhone', val)}
                  />
                </div>
                <Textarea
                  label="Walk-in Instructions"
                  placeholder="Any special instructions for candidates..."
                  value={form.walkInInstructions || ''}
                  onChange={(e) => handleChange('walkInInstructions', e.target.value)}
                  rows={3}
                />
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Contact Person"
                placeholder="HR Manager Name"
                value={form.contactPerson || ''}
                onChange={(e) => handleChange('contactPerson', e.target.value)}
              />
              {/* HR and hiring designations first */}
              <ServerSuggestionInput
                category="role_category"
                label="Contact Person Designation"
                placeholder="e.g. HR Manager"
                contextual={hrDesignationSuggestions()}
                value={form.contactPersonDesignation || ''}
                onChange={(v) => handleChange('contactPersonDesignation', v)}
              />
              <Input
                label="Contact Email"
                type="email"
                placeholder="hr@company.com"
                value={form.contactEmail || ''}
                onChange={(e) => handleChange('contactEmail', e.target.value)}
              />
              <PhoneInput
                label="Contact Mobile Number"
                placeholder="9876xxxxxx"
                value={form.contactPhone || ''}
                onValueChange={(val) => handleChange('contactPhone', val)}
              />
            </div>
            <DirectHrContactField
              form={form}
              checked={form.allowDirectHrContact || false}
              onChange={(checked) => handleChange('allowDirectHrContact', checked)}
            />
          </div>
        </Card>

        {/* Experience & Salary */}
        <Card>
          <h2 className="mb-4 text-base font-semibold text-[var(--text)]">
            Experience & Compensation
          </h2>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Min Experience (years)"
                required
                type="number"
                value={form.experienceMin ?? ''}
                onChange={(e) =>
                  handleChange('experienceMin', e.target.value ? Number(e.target.value) : undefined)
                }
                placeholder="0"
                min={0}
              />
              <Input
                label="Max Experience (years)"
                required
                type="number"
                value={form.experienceMax ?? ''}
                onChange={(e) =>
                  handleChange('experienceMax', e.target.value ? Number(e.target.value) : undefined)
                }
                placeholder="10"
                min={0}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Input
                label="Min Salary"
                type="number"
                value={form.salaryMin ?? ''}
                onChange={(e) =>
                  handleChange('salaryMin', e.target.value ? Number(e.target.value) : undefined)
                }
                placeholder="e.g. 500000"
                min={0}
              />
              <Input
                label="Max Salary"
                type="number"
                value={form.salaryMax ?? ''}
                onChange={(e) =>
                  handleChange('salaryMax', e.target.value ? Number(e.target.value) : undefined)
                }
                placeholder="e.g. 1500000"
                min={0}
              />
              <Select
                label="Salary Type"
                options={salaryTypeOptions}
                value={form.salaryType || ''}
                onChange={(val) => handleChange('salaryType', val)}
                placeholder="Select type"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <CurrencySelect
                label="Currency"
                value={form.currency || ''}
                onChange={(v) => handleChange('currency', v)}
                placeholder="Select currency"
              />
              <div className="flex items-end pb-1">
                <Switch
                  label="Disclose salary on listing"
                  checked={form.salaryDisclosed !== false}
                  onChange={() => handleChange('salaryDisclosed', form.salaryDisclosed === false)}
                />
              </div>
            </div>
            <Switch
              label="Salary is negotiable"
              checked={form.salaryNegotiable || false}
              onChange={() => handleChange('salaryNegotiable', !form.salaryNegotiable)}
            />
            {(form.currency || 'INR').toUpperCase() === 'INR' &&
              form.salaryType === 'ANNUAL' &&
              (form.salaryMin || form.salaryMax) && (
                <p className="text-xs text-[var(--text-muted)]">
                  CTC: {formatSalaryAsLPA(form.salaryMin, form.salaryMax)}
                </p>
              )}
          </div>
        </Card>

        {/* Skills & Certifications */}
        <Card>
          <h2 className="mb-4 text-base font-semibold text-[var(--text)]">
            Skills & Certifications
          </h2>
          <div className="space-y-4">
            {/* The skills jobs with this title ask for most come first */}
            <ServerAutoSuggest
              label="Required Skills"
              placeholder="e.g. React, TypeScript"
              contextual={hints.requiredSkills}
              contextualLabel={hints.skillsLabel}
              contextualLoading={hints.skillsLoading}
              multiple
              allowCreate
              required
              value={form.skillsRequired || []}
              onChange={(v) => handleChange('skillsRequired', v as string[])}
              category="skill"
            />

            <ServerAutoSuggest
              label="Preferred Skills"
              placeholder="e.g. GraphQL, Docker"
              contextual={hints.niceToHaveSkills}
              contextualLabel={hints.skillsLabel}
              contextualLoading={hints.skillsLoading}
              multiple
              allowCreate
              value={form.niceToHaveSkills || []}
              onChange={(v) => handleChange('niceToHaveSkills', v as string[])}
              category="skill"
            />

            <ServerAutoSuggest
              label="Certifications Required"
              placeholder="e.g. AWS Solutions Architect"
              multiple
              allowCreate
              value={form.certificationsRequired || []}
              onChange={(v) => handleChange('certificationsRequired', v as string[])}
              category="certification"
            />

            <ServerAutoSuggest
              label="Languages Required"
              placeholder="e.g. English, Hindi"
              multiple
              allowCreate
              value={form.languagesRequired || []}
              onChange={(v) => handleChange('languagesRequired', v as string[])}
              category="language"
            />
          </div>
        </Card>

        {/* Tags, Perks & More */}
        <Card>
          <h2 className="mb-4 text-base font-semibold text-[var(--text)]">Tags, Perks & More</h2>
          <div className="space-y-4">
            {/* Tags */}
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                Keywords
              </label>
              <div className="mb-2 flex gap-2">
                <Input
                  value={tagInput}
                  onChange={tagEntry.onChange}
                  onPaste={tagEntry.onPaste}
                  onKeyDown={tagEntry.onKeyDown}
                  placeholder="e.g. startup, fintech"
                />
                <Button
                  variant="outline"
                  className="shrink-0"
                  onClick={tagEntry.commit}
                  tooltip="Add tag"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {(form.tags || []).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {(form.tags || []).map((tag) => (
                    <Tag key={tag} label={tag} size="md" onRemove={() => handleRemoveTag(tag)} />
                  ))}
                </div>
              )}
            </div>

            {/* What this job offers (28 Nov 2026): the catalogue's items, the
                company's own marked, the two old tick boxes among them */}
            <div className="space-y-3 border-t border-[var(--border)] pt-4">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text)]">What this job offers</h3>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Add what is special to this role: a night-shift allowance, accommodation at the
                  site, a joining bonus. Work from home and hybrid are the job&apos;s Work Mode.
                </p>
              </div>
              <BenefitPicker
                forJob
                value={form.benefitItems ?? []}
                onChange={setOffer}
                inherited={alsoAtCompany(form, [], companyOffer)}
                inheritedLabel="From your company profile"
              />
              {companyOffer.length > 0 && !jobShowsCompanyBenefits(form) && (
                <p className="text-xs text-[var(--text-muted)]">
                  {form.isConfidential
                    ? 'The company’s benefits don’t show on a confidential job: they would name the company.'
                    : 'The company’s benefits don’t show on a job for a client: they are the agency’s, not the client’s.'}
                </p>
              )}
              <RichTextEditor
                label="Anything else about benefits"
                value={form.benefits || ''}
                onChange={(v) => handleChange('benefits', v)}
                placeholder="What a list can't say: how the bonus works, when the cover starts..."
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Urgency Level"
                options={urgencyLevelOptions}
                value={form.urgencyLevel || ''}
                onChange={(val) => handleChange('urgencyLevel', val)}
                placeholder="Select urgency"
              />
              {dayMode ? (
                // Not live yet, and our team puts it live: days from then
                <>
                  <DeadlineDaysSelect
                    value={form.deadlineDays}
                    onChange={(days) => handleChange('deadlineDays', days)}
                    liveDays={reviewLiveDays}
                  />
                  <LiveDaysSelect
                    value={reviewLiveDays}
                    onChange={(days) => {
                      handleChange('liveDays', days);
                      // Applications close before the job expires
                      if (form.deadlineDays && form.deadlineDays >= days) {
                        handleChange('deadlineDays', undefined);
                      }
                    }}
                    validityDays={dayLimit}
                  />
                </>
              ) : (
                <>
                  <DatePicker
                    label="Application Deadline (Date & Time)"
                    value={form.applicationDeadline || ''}
                    onChange={(val) => handleChange('applicationDeadline', val)}
                    mode="datetime"
                  />
                  <DatePicker
                    label="Job Expiration Date & Time"
                    helperText={
                      latestExpiry
                        ? newPeriod && planValidityDays != null
                          ? `When this job expires and closes. Your plan keeps a listing live for up to ${planValidityDays} days from when it goes live, so the latest is ${latestExpiry.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}.`
                          : `When this job expires and closes. Its paid time ends ${latestExpiry.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}, so it can't be later.`
                        : 'Date and time when this job will automatically expire and close'
                    }
                    error={timeProblems.expiry}
                    value={form.expiresAt || ''}
                    onChange={(val) => handleChange('expiresAt', val)}
                    mode="datetime"
                    // After it goes live: now, or a draft's scheduled publish time
                    minDate={isDraft ? liveFrom : new Date()}
                    maxDate={latestExpiry ?? undefined}
                  />
                </>
              )}
            </div>

            <Switch
              label="Feature this job (premium)"
              description={canFeature ? undefined : 'Not included in your current plan.'}
              checked={form.isFeatured || false}
              disabled={!canFeature && !form.isFeatured}
              onChange={() => handleChange('isFeatured', !form.isFeatured)}
            />
            <Switch
              label="Premium Job Posting"
              description={
                canPremium
                  ? 'Highlight this job with premium badge and priority placement'
                  : 'Highlight this job with premium badge and priority placement. Not included in your current plan.'
              }
              checked={form.isPremium || false}
              disabled={!canPremium && !form.isPremium}
              onChange={() => handleChange('isPremium', !form.isPremium)}
            />
            {/* Notice Period Preference */}
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                Notice Period Preference
              </label>
              <div className="flex flex-wrap gap-2">
                {Object.entries(NOTICE_PERIOD_PREFERENCE_LABELS).map(([val, lbl]) => (
                  <Tooltip key={val} content={`Toggle ${lbl} preference`}>
                    <button
                      type="button"
                      onClick={() => {
                        const arr = (form.noticePeriodPreference || []) as string[];
                        if (arr.includes(val)) {
                          handleChange(
                            'noticePeriodPreference',
                            arr.filter((v) => v !== val),
                          );
                        } else {
                          handleChange('noticePeriodPreference', [...arr, val]);
                        }
                      }}
                      className={`cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors ${((form.noticePeriodPreference || []) as string[]).includes(val) ? 'bg-primary border-primary text-white' : 'hover:border-primary border-[var(--border)] text-[var(--text-muted)]'}`}
                    >
                      {lbl}
                    </button>
                  </Tooltip>
                ))}
              </div>
            </div>
          </div>
        </Card>

        {/* Requirements & Inclusion */}
        <Card>
          <h2 className="mb-4 text-base font-semibold text-[var(--text)]">
            Requirements & Inclusion
          </h2>
          <div className="space-y-4">
            {/* Diversity Tags */}
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                Diversity & Inclusion Tags
              </label>
              <div className="flex flex-wrap gap-2">
                {DIVERSITY_TAG_OPTIONS.map((tag) => (
                  <Tooltip key={tag} content={`Toggle ${tag}`}>
                    <button
                      type="button"
                      onClick={() => {
                        const arr = form.diversityTags || [];
                        if (arr.includes(tag)) {
                          handleChange(
                            'diversityTags',
                            arr.filter((t) => t !== tag),
                          );
                        } else {
                          handleChange('diversityTags', [...arr, tag]);
                        }
                      }}
                      className={`cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors ${(form.diversityTags || []).includes(tag) ? 'bg-primary border-primary text-white' : 'hover:border-primary border-[var(--border)] text-[var(--text-muted)]'}`}
                    >
                      {tag}
                    </button>
                  </Tooltip>
                ))}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Switch
                label="PwD Friendly"
                checked={form.isPwdFriendly || false}
                onChange={() => handleChange('isPwdFriendly', !form.isPwdFriendly)}
              />
              <Switch
                label="Visa Sponsorship Available"
                checked={form.visaSponsorshipAvailable || false}
                onChange={() =>
                  handleChange('visaSponsorshipAvailable', !form.visaSponsorshipAvailable)
                }
              />
              <Switch
                label="Background Check Required"
                checked={form.backgroundCheckRequired || false}
                onChange={() =>
                  handleChange('backgroundCheckRequired', !form.backgroundCheckRequired)
                }
              />
              <Switch
                label="Passport Required"
                checked={form.passportRequired || false}
                onChange={() => handleChange('passportRequired', !form.passportRequired)}
              />
              <Switch
                label="Confidential Posting"
                checked={form.isConfidential || false}
                onChange={() => handleChange('isConfidential', !form.isConfidential)}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Gender Preference"
                options={genderPreferenceOptions}
                value={form.genderPreference || ''}
                onChange={(val) => handleChange('genderPreference', val)}
                placeholder="Any"
              />
              <Select
                label="Driving License Required"
                options={drivingLicenseOptions}
                value={form.drivingLicenseRequired || ''}
                onChange={(val) => handleChange('drivingLicenseRequired', val)}
                placeholder="None"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Minimum Age"
                type="number"
                placeholder="18"
                value={form.ageMin?.toString() || ''}
                onChange={(e) =>
                  handleChange('ageMin', e.target.value ? Number(e.target.value) : undefined)
                }
                min={14}
                max={70}
              />
              <Input
                label="Maximum Age"
                type="number"
                placeholder="60"
                value={form.ageMax?.toString() || ''}
                onChange={(e) =>
                  handleChange('ageMax', e.target.value ? Number(e.target.value) : undefined)
                }
                min={14}
                max={70}
              />
            </div>
            <Textarea
              label="Bond / Service Agreement Details"
              placeholder="e.g. 2-year service bond required..."
              value={form.bondDetails || ''}
              onChange={(e) => handleChange('bondDetails', e.target.value)}
              rows={2}
            />
          </div>
        </Card>

        {/* Screening & Posting */}
        <Card>
          <h2 className="mb-4 text-base font-semibold text-[var(--text)]">Screening & Posting</h2>
          <div className="space-y-4">
            <ScreeningQuestionBuilder
              questions={screeningQuestions}
              onChange={setScreeningQuestions}
              posted={Boolean(job?.publishedAt)}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Posting Visibility"
                options={postingVisibilityOptions}
                value={form.postingVisibility || 'PUBLIC'}
                onChange={(val) => handleChange('postingVisibility', val || 'PUBLIC')}
                clearable={false}
              />
              <Select
                label="Apply Method"
                options={applyMethodOptions}
                value={form.applyMethod || 'IN_PLATFORM'}
                onChange={(val) => {
                  handleChange('applyMethod', val || 'IN_PLATFORM');
                  // Walking in needs the walk-in details (date, venue…)
                  if (val === 'WALK_IN') handleChange('isWalkIn', true);
                }}
                clearable={false}
                helperText={
                  form.applyMethod === 'EMAIL'
                    ? form.contactEmail?.trim()
                      ? `Applications are emailed to ${form.contactEmail.trim()} (the contact email)`
                      : 'Add a contact email above: applications are emailed to it'
                    : form.applyMethod === 'WALK_IN'
                      ? form.walkInVenue?.trim()
                        ? `Candidates walk in at ${form.walkInVenue.trim()}`
                        : 'Add the walk-in venue above'
                      : undefined
                }
              />
            </div>
            {form.applyMethod === 'EXTERNAL_URL' && (
              <Input
                label="External Apply URL"
                type="url"
                placeholder="https://careers.company.com/apply"
                value={form.externalApplyUrl || ''}
                onChange={(e) => handleChange('externalApplyUrl', e.target.value)}
              />
            )}
            {/* A company that isn't verified can't schedule: its draft goes to
                our team, who put it live (backend job-review.service.ts) */}
            {isDraft && needsReview && (
              <div className="space-y-3 rounded-lg border border-[var(--border)] p-3">
                <Switch
                  label="Send to our team for review when I save"
                  description={
                    sending
                      ? "Saving sends it to our team; it goes live as soon as it's approved, for the days you picked above."
                      : "Off: it stays a draft. Your company isn't verified yet, so jobs go to our team before going live and can't be scheduled."
                  }
                  checked={sending}
                  onChange={() => setSendForReview(!sending)}
                />
                {job.scheduledPublishAt && (
                  <p className="text-xs text-[var(--text-muted)]">
                    It was scheduled for {formatDate(job.scheduledPublishAt)}. Your company
                    isn&apos;t verified, so at that time it goes to our team instead of going live.
                  </p>
                )}
                {unpaidDraft && sending && (
                  <JobCreditNote
                    action="review"
                    onBuy={() => upgrade.open({ feature: 'feature.job_post' })}
                  />
                )}
              </div>
            )}
            {/* Scheduling is for a draft (a live job is already out), and can
                be turned off again: that clears the time */}
            {isDraft && !needsReview && (
              <div className="space-y-3 rounded-lg border border-[var(--border)] p-3">
                <Switch
                  label="Schedule for later"
                  description={
                    scheduling
                      ? 'It goes live at the time you pick. Turn this off to keep it as a draft.'
                      : 'Off: it stays a draft until you schedule it.'
                  }
                  checked={scheduling}
                  onChange={() => {
                    if (scheduling) {
                      setScheduleOn(false);
                      handleChange('scheduledPublishAt', '');
                    } else {
                      setScheduleOn(true);
                    }
                  }}
                />
                {scheduling && (
                  <DatePicker
                    label="Publish Date & Time"
                    required
                    value={form.scheduledPublishAt || ''}
                    onChange={(v) => handleChange('scheduledPublishAt', v)}
                    mode="datetime"
                    minDate={new Date()}
                    helperText="Your plan's listing time counts from this moment."
                    error={timeProblems.schedule}
                  />
                )}
                {unpaidDraft && (
                  <JobCreditNote onBuy={() => upgrade.open({ feature: 'feature.job_post' })} />
                )}
              </div>
            )}
          </div>
        </Card>
        {/* Buying a job plan (a copy went to publish with no credit left) */}
        {upgrade.modal}

        {/* The job coach as the job now reads (the job plans, 20 Nov 2026):
            who the edit reaches and what limits it, read again as it changes */}
        {form.title && <DraftJobCoach fields={coachFieldsFromForm(form, id)} />}

        {/* Bottom Save */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <Tooltip content="Cancel editing and return to job details">
            <Link href={ROUTES.EMPLOYER.JOB_DETAIL(id)}>
              <Button variant="outline">Cancel</Button>
            </Link>
          </Tooltip>
          <Button
            leftIcon={<Save className="h-4 w-4" />}
            onClick={handleSubmit}
            isLoading={updateMutation.isPending}
            tooltip={
              sending
                ? 'Save it and send it to our team: it goes live once approved'
                : 'Save all changes to this job'
            }
          >
            {sending ? 'Save and send for review' : 'Save Changes'}
          </Button>
        </div>
      </div>
    </DashboardLayout>
  );
}
