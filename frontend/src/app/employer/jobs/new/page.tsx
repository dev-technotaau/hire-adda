'use client';

import BatchYearsInput from '@/components/jobs/BatchYearsInput';
import { useState, useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Briefcase,
  FileText,
  MapPin,
  Tags,
  Eye,
  Pencil,
  Gauge,
  ChevronLeft,
  ChevronRight,
  Check,
  Plus,
  X,
  Save,
  Download,
  Upload,
  Users,
  Clock,
} from 'lucide-react';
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
import Badge from '@/components/ui/Badge';
import Modal from '@/components/ui/Modal';
import RichTextEditor from '@/components/ui/RichTextEditor';
import ScreeningQuestionBuilder from '@/components/ui/ScreeningQuestionBuilder';
import { showToast } from '@/components/ui/Toast';
import Tooltip from '@/components/ui/Tooltip';
import DirectHrContactField from '@/components/jobs/DirectHrContactField';
import AdditionalLocationsField from '@/components/jobs/AdditionalLocationsField';
import { directHrBlocker } from '@/lib/hr-contact';
import { listEntryProps, splitListEntry, withListItems } from '@/lib/list-entry';
import DOMPurify from 'isomorphic-dompurify';
import { jobService } from '@/services/job.service';
import PlanGate from '@/components/billing/PlanGate';
import PremiumLockBadge from '@/components/billing/PremiumLockBadge';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { jobTemplateService } from '@/services/job-template.service';
import { draftService } from '@/services/draft.service';
import { employerService } from '@/services/employer.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import {
  JOB_TYPE_LABELS,
  WORK_MODE_LABELS,
  SHIFT_TYPE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  EDUCATION_LEVEL_LABELS,
  SALARY_TYPE_LABELS,
  URGENCY_LEVEL_LABELS,
  FUNCTIONAL_AREA_LABELS,
  SPECIFIC_DEGREE_LABELS,
  NOTICE_PERIOD_PREFERENCE_LABELS,
  GENDER_PREFERENCE_LABELS,
  DRIVING_LICENSE_TYPE_LABELS,
  POSTING_VISIBILITY_LABELS,
  APPLY_METHOD_LABELS,
  DIVERSITY_TAG_OPTIONS,
  SALARY_CURRENCY_LABELS,
  getDegreesForLevel,
  getPgLevelOptions,
  getUgLevelOptions,
} from '@/constants/enums';
import { hrDesignationSuggestions } from '@/constants/company-suggestions';
import { useJobFieldSuggestions } from '@/hooks/use-job-field-suggestions';
import { formatSalaryAsLPA } from '@/utils/format';
import { firstInvalidField, saveErrorMessage } from '@/lib/form-fields';
import IntegrityBanner, {
  INTEGRITY_STATUS_KEY,
} from '@/components/company-integrity/IntegrityBanner';
import JobReviewBanner from '@/components/jobs/JobReviewBanner';
import { DeadlineDaysSelect, LiveDaysSelect } from '@/components/jobs/ReviewDaysFields';
import { useJobReviewMode } from '@/hooks/use-job-review-mode';
import {
  buildJobPayload,
  daysLabel,
  defaultLiveDays,
  experienceLevelHint,
  experienceLevelOptionsFor,
  experienceRangeFor,
  extraLocationsProblem,
  findJobFormProblem,
  forReview,
  jobFieldSection,
  listingWindow,
  planLocationsCapOf,
  planValidityDaysOf,
  scheduleProblems,
  withoutDays,
  JOB_SUMMARY_MAX,
  type ExperienceRange,
  type JobFormSection,
} from '@/lib/job-form';
import type { CreateJobRequest, SpecificDegree, NoticePeriodPreference } from '@/types/job';
import type { ApiError } from '@/types/api';
import type { FormDraft } from '@/types/draft';
import { analytics } from '@/lib/analytics/track';
import { DraftJobCoach } from '@/components/matching/employer/JobCoachCard';
import { coachFieldsFromForm } from '@/lib/job-coach-fields';
import {
  errorCodeOf,
  formFailed,
  formSucceeded,
  trackFunnelStep,
  useFunnelStep,
} from '@/lib/analytics/funnel';
import BenefitPicker from '@/components/benefits/BenefitPicker';
import JobBenefitsSection from '@/components/benefits/JobBenefitsSection';
import {
  alsoAtCompany,
  companyBenefitItems,
  jobOwnBenefitItems,
  type BenefitItem,
} from '@/lib/benefits-catalog';

function toSelectOptions(labels: Record<string, string>): SelectOption[] {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

type Step = 0 | 1 | 2 | 3 | 4 | 5;

// 6-step wizard: 5 input steps + final Preview.
//
// We deliberately consolidated what used to be 8 steps into 6 by
// folding two pairs that asked closely-related questions:
//   - "Compensation" + "Location & Work Mode" → one step
//     (logistics: pay + where the job sits)
//   - "Requirements & Inclusion" + "Screening & Posting" → one step
//     (eligibility + how candidates apply)
//
// No fields were removed — both halves keep their original headings
// inside the merged step so the form still reads as two clear
// sub-sections per step.
const steps = [
  { icon: Briefcase, label: 'Basics' },
  { icon: FileText, label: 'Description' },
  { icon: MapPin, label: 'Compensation & Location' },
  { icon: Tags, label: 'Skills & Tags' },
  { icon: Check, label: 'Requirements & Screening' },
  { icon: Eye, label: 'Preview' },
];

/** The lib/job-form section each input step shows, by step index. */
const STEP_SECTIONS: readonly JobFormSection[] = [
  'basics',
  'description',
  'compensation',
  'skills',
  'screening',
];

/** What stops the job posting, and where: its step and the part of it (an id below). */
interface WizardProblem {
  step: Step;
  message: string;
  anchor?: string;
}

/**
 * Where a field sits on its step (an element id below), so a problem the form
 * opens a step for scrolls to it. Fields at the top of a step need none.
 */
const FIELD_ANCHORS: Partial<Record<string, string>> = {
  location: 'job-location',
  workMode: 'job-location',
  shiftType: 'job-location',
  additionalLocations: 'job-locations',
  walkInStartDate: 'job-walk-in',
  walkInEndDate: 'job-walk-in',
  walkInVenue: 'job-walk-in',
  contactPerson: 'job-contact',
  contactEmail: 'job-contact',
  contactPhone: 'job-contact',
  contactPersonDesignation: 'job-contact',
  urgencyLevel: 'job-deadline',
  applicationDeadline: 'job-deadline',
  screeningQuestions: 'job-screening',
  postingVisibility: 'job-apply',
  applyMethod: 'job-apply',
  externalApplyUrl: 'job-apply',
  scheduledPublishAt: 'job-listing-dates',
  expiresAt: 'job-listing-dates',
};

const initialForm: CreateJobRequest = {
  title: '',
  description: '',
  location: '',
  skillsRequired: [],
  type: 'FULL_TIME',
  currency: 'INR',
  benefitItems: [],
};

/**
 * A draft or template from before 28 Nov 2026 kept its perks and the two
 * tick boxes: its offer is those, folded into the catalogue's items.
 */
function withOffer(form: CreateJobRequest): CreateJobRequest {
  return Array.isArray(form.benefitItems)
    ? form
    : { ...form, benefitItems: jobOwnBenefitItems(form) };
}

/**
 * Posting-strength signals. Mirrors the profile-completeness meter used
 * elsewhere in the app: a weighted score plus the list of what is still
 * missing. Purely a NUDGE — nothing here blocks publishing, and none of these
 * fields are required by the API.
 *
 * Weights reflect real impact on discovery, not form length:
 *  · salary + perks drive click-through on the listing,
 *  · niceToHave / certifications / languages sharpen AI matching,
 *  · responsibilities / requirements / benefits are what candidates actually
 *    read before applying,
 *  · openings and deadline set expectations.
 * The four hard-gated fields (title, description, location, skills) are
 * excluded — they are always present by the time this renders, so including
 * them would inflate every score by a constant.
 */
interface StrengthSignal {
  label: string;
  weight: number;
  done: boolean;
}

function getPostingStrength(form: CreateJobRequest): {
  score: number;
  signals: StrengthSignal[];
  missing: StrengthSignal[];
  tone: 'error' | 'warning' | 'info' | 'success';
  verdict: string;
} {
  const has = (v: unknown) =>
    Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.trim().length > 0 : v != null;

  const signals: StrengthSignal[] = [
    { label: 'Salary range', weight: 18, done: has(form.salaryMin) && has(form.salaryMax) },
    { label: 'Key responsibilities', weight: 14, done: has(form.keyResponsibilities) },
    { label: 'Requirements', weight: 12, done: has(form.requirements) },
    // The job fields of 28 Nov 2026 (D10: optional, counted here)
    { label: 'Job summary', weight: 8, done: has(form.summary) },
    { label: 'Role', weight: 4, done: has(form.role) },
    { label: 'Key technical skills', weight: 6, done: has(form.keyTechnicalSkills) },
    { label: 'Preferred skills (in words)', weight: 4, done: has(form.preferredSkillsText) },
    { label: 'What this job offers', weight: 10, done: has(form.benefitItems) },
    { label: 'Anything else about benefits', weight: 4, done: has(form.benefits) },
    { label: 'Preferred skills', weight: 8, done: has(form.niceToHaveSkills) },
    { label: 'Education requirement', weight: 6, done: has(form.educationRequired) },
    { label: 'Number of openings', weight: 6, done: has(form.numberOfOpenings) },
    {
      label: 'Application deadline',
      weight: 6,
      // Or, for a company that isn't verified, days after going live
      done: has(form.applicationDeadline) || has(form.deadlineDays),
    },
    { label: 'Languages required', weight: 4, done: has(form.languagesRequired) },
    { label: 'Certifications', weight: 4, done: has(form.certificationsRequired) },
    { label: 'Keywords', weight: 4, done: has(form.tags) },
  ];

  const total = signals.reduce((sum, x) => sum + x.weight, 0);
  const earned = signals.reduce((sum, x) => sum + (x.done ? x.weight : 0), 0);
  const score = Math.round((earned / total) * 100);

  const tone = score >= 80 ? 'success' : score >= 55 ? 'info' : score >= 30 ? 'warning' : 'error';
  const verdict =
    score >= 80
      ? 'Excellent — this listing gives candidates everything they need.'
      : score >= 55
        ? 'Good. A couple more details would lift it further.'
        : score >= 30
          ? 'Fair. Listings with more detail get noticeably more applicants.'
          : 'Sparse. Adding a few details below will meaningfully improve reach.';

  return { score, signals, missing: signals.filter((x) => !x.done), tone, verdict };
}

export default function PostJobPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { hasFeature, snapshot: entSnapshot } = useEntitlements();
  // A company that isn't verified sends the job to our team, who put it live
  // (backend job-review.service.ts): no scheduling, and days, not dates
  const { needsReview: reviewMode } = useJobReviewMode();
  const upgrade = useUpgradeModal();
  const [step, setStep] = useState<Step>(0);
  // Conversion tracking: each step shown, and where employers leave (src/tracking)
  useFunnelStep('job_post', step < STEP_SECTIONS.length ? STEP_SECTIONS[step] : 'preview', {
    index: step,
  });
  /** Scroll anchor for step changes — see goToStep below. */
  const formTopRef = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState<CreateJobRequest>(initialForm);
  // "Schedule for later": on once turned on or while a publish time is set;
  // turning it off clears the time, so the job goes live when posted
  const [scheduleOn, setScheduleOn] = useState(false);
  const scheduling = scheduleOn || Boolean(form.scheduledPublishAt);
  const [tagInput, setTagInput] = useState('');

  // Assisted Hiring promo — shown only on the very first step so it's not
  // intrusive while the employer is filling later steps. Hidden if the
  // employer has the assisted-hiring entitlement already (they bought it).
  const showAssistedHiringPromo = step === 0 && !hasFeature('feature.assisted_hiring');

  // Template state
  const [showSaveTemplateModal, setShowSaveTemplateModal] = useState(false);
  const [showLoadTemplateModal, setShowLoadTemplateModal] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateDesc, setTemplateDesc] = useState('');

  const { data: companyData } = useQuery({
    queryKey: QUERY_KEYS.EMPLOYERS.COMPANY,
    queryFn: () => employerService.getCompany(),
  });
  const isConsultancy = companyData?.data?.hiringType === 'CONSULTANCY';
  // The company's own benefits: marked on the job's picker, and shown on the
  // job (never on a confidential job or one for a client)
  const companyOffer = companyData?.data ? companyBenefitItems(companyData.data) : [];
  const inheritedOffer = alsoAtCompany(form, [], companyOffer);

  /* Plan-derived listing validity. The backend sets (and clamps) `expiresAt`
     from `feature.job_validity` — Free 7d / Standard 15d / Premium 30d — so the
     picker must not offer a date the server will silently pull back. Null means
     the plan declares no cap, in which case there is nothing to clamp to. */
  const planValidityDays = planValidityDaysOf(entSnapshot);
  // The validity counts from going live: now, or the scheduled publish time,
  // so a later schedule moves the latest expiry (and deadline) with it
  const {
    scheduledFor,
    liveFrom,
    latestExpiry: planMaxExpiry,
  } = listingWindow(form.scheduledPublishAt, planValidityDays);
  // Waiting for review: the days it stays live once approved (the plan's
  // longest unless the employer picks fewer)
  const reviewLiveDays = form.liveDays ?? defaultLiveDays(planValidityDays);
  // The locations the plan lets a job list (the Free plan: the main one only);
  // the API refuses more (402)
  const locationsCap = planLocationsCapOf(entSnapshot);
  const maxExtraLocations = locationsCap == null ? null : Math.max(0, locationsCap - 1);

  /**
   * Pre-fill the recruiter contact block from the company profile, so an
   * employer who already stored these on their profile doesn't retype them on
   * every posting. Fills whatever exists — partial profiles are fine.
   *
   * Three deliberate constraints:
   *  · Runs ONCE (`contactPrefilled` ref). The query can refetch on window
   *    focus; without the guard a refetch would stomp on edits made since.
   *  · Only fills fields that are currently EMPTY, via the functional setter
   *    so it reads live state. That is what makes it safe alongside the
   *    restore-draft flow above — a draft that already carries a contact
   *    person keeps it.
   *  · Deliberately NOT applied on the edit form: an existing job's saved
   *    contact block is the source of truth there, and silently backfilling a
   *    field the employer had cleared would be wrong.
   */
  const contactPrefilled = useRef(false);
  useEffect(() => {
    const company = companyData?.data;
    if (!company || contactPrefilled.current) return;
    contactPrefilled.current = true;
    // Functional setter, not a derived value: deriving these at render would
    // make the fields impossible to clear, because an emptied input would
    // immediately fall back to the profile value again.
    setForm((prev) => ({
      ...prev,
      contactPerson: prev.contactPerson?.trim()
        ? prev.contactPerson
        : (company.contactPersonName ?? ''),
      // The designation belongs to the person: take the profile's only when
      // the person also came from the profile, so a draft's own contact never
      // gets someone else's title.
      contactPersonDesignation:
        prev.contactPersonDesignation?.trim() || prev.contactPerson?.trim()
          ? prev.contactPersonDesignation
          : (company.contactPersonDesignation ?? ''),
      contactEmail: prev.contactEmail?.trim() ? prev.contactEmail : (company.contactEmail ?? ''),
      contactPhone: prev.contactPhone?.trim() ? prev.contactPhone : (company.contactPhone ?? ''),
      // Most jobs are in the company's own industry (a consultancy's client's
      // may not be: it stays editable)
      industry: prev.industry?.trim() ? prev.industry : (company.industry ?? ''),
    }));
  }, [companyData]);

  const { data: templatesData, refetch: refetchTemplates } = useQuery({
    queryKey: ['job-templates'],
    queryFn: () => jobTemplateService.getTemplates(),
    enabled: false,
  });

  const saveTemplateMutation = useMutation({
    mutationFn: (data: {
      name: string;
      description?: string;
      templateData: Record<string, unknown>;
    }) => jobTemplateService.createTemplate(data),
    onSuccess: () => {
      showToast.success('Template saved');
      setShowSaveTemplateModal(false);
      setTemplateName('');
      setTemplateDesc('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to save template');
    },
  });

  const handleSaveAsTemplate = () => {
    if (!templateName.trim()) return;
    saveTemplateMutation.mutate({
      name: templateName.trim(),
      description: templateDesc.trim() || undefined,
      templateData: form as unknown as Record<string, unknown>,
    });
  };

  const handleLoadTemplate = (templateData: Record<string, unknown>) => {
    const tplData = templateData as unknown as CreateJobRequest;
    editedRef.current = true;
    setForm(
      withOffer({
        ...initialForm,
        ...tplData,
        benefitItems: tplData.benefitItems,
        skillsRequired: tplData.skillsRequired || [],
      }),
    );
    setShowLoadTemplateModal(false);
    showToast.success('Template loaded');
  };

  const openLoadTemplateModal = () => {
    refetchTemplates();
    setShowLoadTemplateModal(true);
  };

  // Draft restore state
  const [draftBanner, setDraftBanner] = useState<FormDraft | null>(null);
  const [isDraftLoading, setIsDraftLoading] = useState(true);
  /**
   * The employer changed the form (typed, loaded a template, restored a
   * draft): only then is it autosaved. The contact details filled in from the
   * company profile alone aren't a draft.
   */
  const editedRef = useRef(false);
  /** The form as last saved as its draft (JSON): an unchanged form isn't sent again */
  const savedFormRef = useRef(JSON.stringify(initialForm));
  /** This form's saved draft: removed once the job is posted */
  const draftIdRef = useRef<string | null>(null);

  // Check for existing drafts on page load
  useEffect(() => {
    const checkDrafts = async () => {
      try {
        const res = await draftService.getDrafts('JOB_POSTING');
        const drafts = res.data?.items ?? [];
        if (drafts.length > 0) {
          setDraftBanner(drafts[0]);
        }
      } catch {
        // silent fail
      } finally {
        setIsDraftLoading(false);
      }
    };
    checkDrafts();
  }, []);

  const handleRestoreDraft = () => {
    if (!draftBanner) return;
    const draftData = draftBanner.data as unknown as CreateJobRequest;
    const restored = withOffer({
      ...initialForm,
      ...draftData,
      benefitItems: draftData.benefitItems,
      skillsRequired: draftData.skillsRequired || [],
    });
    setForm(restored);
    // The restored draft is this form's draft: saved as it is, and removed once posted
    editedRef.current = true;
    savedFormRef.current = JSON.stringify(restored);
    draftIdRef.current = draftBanner.id;
    setDraftBanner(null);
    showToast.success('Draft restored successfully');
  };

  const handleDismissDraft = async () => {
    if (!draftBanner) return;
    try {
      await draftService.deleteDraft(draftBanner.id);
    } catch {
      // silent fail
    }
    setDraftBanner(null);
  };

  // What this job offers: the list, and the two switches search reads kept in step
  const setOffer = (items: BenefitItem[]) => {
    editedRef.current = true;
    setForm((prev) => ({
      ...prev,
      benefitItems: items,
      accommodationProvided: items.some((i) => i.key === 'accommodation'),
      relocationAssistance: items.some((i) => i.key === 'relocation_assistance'),
    }));
  };

  const updateField = <K extends keyof CreateJobRequest>(key: K, value: CreateJobRequest[K]) => {
    editedRef.current = true;
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  // What the earlier answers suggest for later fields (skills for the title…)
  const hints = useJobFieldSuggestions(form);

  // A level fills in its usual years, unless the years were typed
  const filledRange = useRef<ExperienceRange | null>(null);
  const chooseExperienceLevel = (level: string) => {
    updateField('experienceLevel', (level || undefined) as CreateJobRequest['experienceLevel']);
    const range = experienceRangeFor(
      level,
      { min: form.experienceMin, max: form.experienceMax },
      filledRange.current,
    );
    if (range) {
      updateField('experienceMin', range.min);
      updateField('experienceMax', range.max);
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
    | 'diversityTags';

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
    const current = form[key] || [];
    const next = withListItems(current, items);
    if (next.length !== current.length) updateField(key, next);
    clearFn('');
  };

  // Keywords: a comma, Enter or a pasted list adds each one (lib/list-entry.ts)
  const tagEntry = listEntryProps({
    value: tagInput,
    setValue: setTagInput,
    add: (items) => addToArray('tags', items, setTagInput),
  });

  const removeFromArray = (key: ArrayFieldKey, value: string) => {
    updateField(
      key,
      (form[key] || []).filter((v) => v !== value),
    );
  };

  // Auto-save draft every 30 seconds (ref avoids interval churn on every keystroke)
  const formRef = useRef(form);
  formRef.current = form;

  /**
   * Saves the form as its draft: every 30 seconds once the employer has
   * changed it and only when it changed since the last save, or on the Save
   * Draft button, which says how it went. Saving replaces the draft offered on
   * arrival, so that offer goes.
   */
  const saveDraft = useCallback(async (manual = false) => {
    const snapshot = JSON.stringify(formRef.current);
    if (!manual && (!editedRef.current || snapshot === savedFormRef.current)) return;
    try {
      const res = await draftService.saveDraft({
        formType: 'JOB_POSTING',
        data: formRef.current as unknown as Record<string, unknown>,
      });
      savedFormRef.current = snapshot;
      draftIdRef.current = res.data?.draft?.id ?? draftIdRef.current;
      setDraftBanner(null);
      if (manual) showToast.success('Draft saved');
    } catch (err) {
      // An autosave that fails tries again with the next change
      if (manual) showToast.error(saveErrorMessage(err, 'Could not save the draft'));
    }
  }, []);

  useEffect(() => {
    const interval = setInterval(() => void saveDraft(), 30000);
    return () => clearInterval(interval);
  }, [saveDraft]);

  const createMutation = useMutation({
    mutationFn: (data: CreateJobRequest) => jobService.createJob(data),
    onSuccess: (response) => {
      // Posted: its draft isn't one to come back to, and nothing saves it again
      savedFormRef.current = JSON.stringify(formRef.current);
      const draftId = draftIdRef.current;
      draftIdRef.current = null;
      if (draftId) void draftService.deleteDraft(draftId).catch(() => undefined);

      // Extract suggested filters from response
      const responseData = response.data as
        | {
            suggestedFilters?: Record<string, string | string[] | number | null>;
            /** It went to our team, not live (the company isn't verified) */
            inReview?: boolean;
            job?: { id: string };
            id?: string;
          }
        | undefined;

      // Conversion: a job posted (the API records it too, same key)
      const postedId = responseData?.job?.id ?? responseData?.id;
      trackFunnelStep('job_post', 'submitted');
      formSucceeded('job_post', { inReview: Boolean(responseData?.inReview) });
      analytics.track(
        {
          name: 'job_posted',
          props: {
            inReview: Boolean(responseData?.inReview),
            ...(form.type ? { jobType: String(form.type) } : {}),
            scheduled: scheduling,
          },
        },
        {
          ...(postedId ? { dedupeKey: `job_posted:${postedId}` } : {}),
          ...(form.type ? { subject: String(form.type) } : {}),
        },
      );

      // Sent for review: its page says where it stands
      if (responseData?.inReview) {
        showToast.success("Sent to our team for review. It goes live as soon as it's approved.");
        queryClient.invalidateQueries({ queryKey: INTEGRITY_STATUS_KEY });
        router.push(
          responseData.job?.id
            ? ROUTES.EMPLOYER.JOB_DETAIL(responseData.job.id)
            : ROUTES.EMPLOYER.MY_JOBS,
        );
        return;
      }

      showToast.success('Job posted successfully!');
      const suggestedFilters = responseData?.suggestedFilters;

      if (suggestedFilters) {
        // Build query params for candidate search
        const params = new URLSearchParams();

        const skills = suggestedFilters.skills;
        if (Array.isArray(skills) && skills.length) {
          params.set('skills', skills.join(','));
        }
        if (suggestedFilters.location) {
          params.set('location', String(suggestedFilters.location));
        }
        if (suggestedFilters.experienceMin != null) {
          params.set('experienceMin', String(suggestedFilters.experienceMin));
        }
        if (suggestedFilters.experienceMax != null) {
          params.set('experienceMax', String(suggestedFilters.experienceMax));
        }
        if (suggestedFilters.experienceLevel) {
          params.set('experienceLevel', String(suggestedFilters.experienceLevel));
        }
        if (suggestedFilters.educationRequired) {
          params.set('highestEducationLevel', String(suggestedFilters.educationRequired));
        }
        if (suggestedFilters.preferredWorkMode) {
          params.set('preferredWorkMode', String(suggestedFilters.preferredWorkMode));
        }
        if (suggestedFilters.preferredJobType) {
          params.set('preferredJobType', String(suggestedFilters.preferredJobType));
        }
        if (suggestedFilters.industry) {
          params.set('industry', String(suggestedFilters.industry));
        }
        if (suggestedFilters.department) {
          params.set('department', String(suggestedFilters.department));
        }
        if (suggestedFilters.expectedSalaryMax != null) {
          params.set('expectedSalaryMax', String(suggestedFilters.expectedSalaryMax));
        }

        // Redirect to candidate search with pre-filled filters
        router.push(`${ROUTES.EMPLOYER.CANDIDATES}?${params.toString()}`);
      } else {
        // Fallback to MY_JOBS if no filters
        router.push(ROUTES.EMPLOYER.MY_JOBS);
      }
    },
    onError: (err) => {
      formFailed('job_post', errorCodeOf(err), { step: 'preview' });
      // Names the field the API refused instead of a bare "Validation failed".
      showToast.error(saveErrorMessage(err, 'Failed to post job'));
    },
  });

  /* Applications must close while the listing is still live, so the expiry
     can't be earlier than the application deadline. Worked out once because
     it both gates Next on the Requirements & Screening step and explains
     itself under the expiry field; it used to only disable Next, with nothing
     on screen saying why. */
  const deadlineDate = form.applicationDeadline ? new Date(form.applicationDeadline) : null;
  const expiryBeforeDeadline =
    !!form.expiresAt && !!deadlineDate && new Date(form.expiresAt) < deadlineDate;
  // A deadline on a later day than the plan lets the listing live leaves no
  // expiry to pick. The deadline picker is capped to prevent it, so only a
  // deadline restored from a draft or template can get here.
  const deadlineBeyondPlan =
    !!deadlineDate &&
    !!planMaxExpiry &&
    deadlineDate > new Date(new Date(planMaxExpiry).setHours(23, 59, 59, 999));
  const timeProblems = scheduleProblems(form, {
    scheduleOn: scheduling,
    scheduledFor,
    latestExpiry: planMaxExpiry,
    limit: planValidityDays != null ? { kind: 'plan', days: planValidityDays } : null,
  });
  const formatDay = (d: Date) => d.toLocaleDateString('en-IN', { dateStyle: 'medium' });
  const formatDayTime = (d: Date) =>
    d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  // What's wrong with the expiry: shown under it, and it stops the step
  const expiryError =
    timeProblems.expiry ??
    (deadlineDate && planMaxExpiry && deadlineBeyondPlan
      ? `Your application deadline (${formatDayTime(deadlineDate)}) is after ${formatDay(planMaxExpiry)}, the last day your plan keeps a listing live. Move it earlier on the Skills & Tags step.`
      : deadlineDate && expiryBeforeDeadline
        ? `Must be on or after the application deadline (${formatDayTime(deadlineDate)}) set on the Skills & Tags step.`
        : undefined);
  /** A picker's "yyyy-MM-ddTHH:mm" as the preview shows it ("20 Nov 2026, 6:00 pm"). */
  const previewDateTime = (value?: string | null) => {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? formatDayTime(date) : (value ?? '');
  };
  // The deadline as the preview shows it: days after going live for a company
  // that isn't verified (only fewer than it stays live count)
  const previewDeadline = reviewMode
    ? form.deadlineDays && form.deadlineDays < reviewLiveDays
      ? `${daysLabel(form.deadlineDays)} after it goes live`
      : null
    : form.applicationDeadline
      ? previewDateTime(form.applicationDeadline)
      : null;

  /**
   * Why an input step isn't done yet (null: it is), and where on it to look.
   * These are the form's own rules, the required fields and the publish
   * dates (the API takes a job without them); `findJobFormProblem` adds the
   * API's. Next and "Back to preview" stay off while the step shown has one,
   * and going to the preview or posting checks every step (see formProblem),
   * so an edit made from the preview can't skip a rule another step owns: the
   * deadline is on Skills & Tags, the expiry it must not pass on Requirements
   * & Screening.
   */
  const stepGate = (s: Step): { message: string; anchor?: string } | null => {
    switch (s) {
      case 0:
        /* Title has always been required. Department and experience are now
           gated HERE ONLY — the API keeps accepting them as optional so
           existing integrations and the clone path don't break.
           Why these two: a job with no `department` is silently excluded from
           the homepage category counts (that query filters `department: { not:
           null }`), so the employer would never know it was invisible; and
           experience is one of the public search filters, so an empty range
           drops the job out of most candidate searches. `experienceMin` may
           legitimately be 0, so this checks for null/undefined, NOT falsiness. */
        if (!form.title.trim()) return { message: 'Enter the job title' };
        if (!form.department?.trim()) return { message: 'Enter the department' };
        // Openings is required server-side on create; the column defaults to
        // 1, so a blank field used to silently advertise a single seat.
        if (!form.numberOfOpenings || form.numberOfOpenings < 1)
          return { message: 'Enter the number of openings' };
        if (form.experienceMin == null || form.experienceMax == null)
          return { message: 'Enter the min and max experience' };
        return null;
      case 1:
        return form.description.trim() ? null : { message: 'Write the job description' };
      case 2: {
        // Combined Compensation + Location step. Compensation fields stay
        // optional on purpose — `salaryDisclosed` exists precisely because
        // many employers won't publish a range, and forcing it would just
        // produce junk numbers. Location was already required; `workMode` is
        // added here because it is a public search filter and remote/hybrid is
        // one of the highest-intent filters candidates use. Form-only, like
        // step 0 — the API still accepts it as optional.
        if (!form.location.trim()) return { message: 'Enter the location', anchor: 'job-location' };
        if (!form.workMode) return { message: 'Choose the work mode', anchor: 'job-location' };
        // More locations than the plan allows (a restored draft or template):
        // the API refuses the job
        const locations = extraLocationsProblem(
          form.additionalLocations?.length ?? 0,
          maxExtraLocations,
        );
        return locations ? { message: locations, anchor: 'job-locations' } : null;
      }
      case 3:
        return form.skillsRequired.length > 0
          ? null
          : { message: 'Add at least one required skill' };
      case 4:
        // A company that isn't verified picks days, counted from our team's
        // approval, instead of the dates checked below (it always has a
        // value: the plan's longest by default)
        if (reviewMode) return null;
        // Expiry is now required — it drives the plan-quota-backed listing
        // life, and leaving it blank previously meant the employer never knew
        // when the job would vanish.
        if (!form.expiresAt)
          return { message: 'Choose when the job expires', anchor: 'job-listing-dates' };
        // A publish time in the past, or the deadline before it
        if (timeProblems.schedule)
          return {
            message: `Publish date: ${timeProblems.schedule}`,
            anchor: 'job-listing-dates',
          };
        // An expiry before the publish time, past the plan's limit, or before
        // the application deadline (applications close while it's live)
        if (expiryError)
          return { message: `Expiry date: ${expiryError}`, anchor: 'job-listing-dates' };
        return null;
      default:
        return null;
    }
  };

  const canGoNext = (): boolean => stepGate(step) === null;

  /**
   * Change step AND return the user to the top of the form.
   *
   * Without this, moving between steps left the scroll position where it was —
   * so after filling a long step you'd land part-way down (often at the very
   * bottom of) the next one, with its heading and first fields off screen. The
   * page scrolls the window (DashboardLayout is `min-h-dvh`, not an
   * overflow container), so scrolling the anchor into view is enough.
   *
   * The scroll is deferred to the next frame on purpose: React has not
   * committed the new step yet when this runs, so scrolling immediately would
   * measure against the OUTGOING step's layout — usually a much taller one —
   * and land in the wrong place.
   *
   * Every step transition routes through here: Next, Back, and the step
   * indicator's own buttons.
   */
  const goToStep = (next: Step) => {
    setEditFromReview(false);
    setStep(next);
    scrollToSection();
  };

  /** Scroll to a part of the step (an element id), or to the top of the form. */
  const scrollToSection = (sectionId?: string) => {
    requestAnimationFrame(() => {
      const anchor = sectionId ? document.getElementById(sectionId) : null;
      (anchor ?? formTopRef.current)?.scrollIntoView({
        // Honour reduced-motion: a long smooth scroll is exactly the kind of
        // movement users disable it for.
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: anchor ? 'center' : 'start',
      });
    });
  };

  /**
   * What stops step `s`: its own rules (stepGate), then the API's format and
   * range rules (lib/job-form), so a bad value is named on the step that shows
   * it instead of failing the post.
   */
  const problemOn = (s: Step): WizardProblem | null => {
    const gate = stepGate(s);
    if (gate) return { step: s, ...gate };
    const problem = findJobFormProblem(form, {
      sections: [STEP_SECTIONS[s]],
      requireOpenings: true,
    });
    if (!problem) return null;
    return {
      step: s,
      message: problem.message,
      anchor: problem.field ? FIELD_ANCHORS[problem.field] : undefined,
    };
  };

  /** The first thing on any step that stops the job posting, in step order. */
  const formProblem = (): WizardProblem | null => {
    for (let s = 0; s < STEP_SECTIONS.length; s++) {
      const problem = problemOn(s as Step);
      if (problem) return problem;
    }
    return null;
  };

  /**
   * Say what's wrong and show it: scrolled to on this step, or its own step
   * opened, with "Back to preview" to return (which checks everything again).
   */
  const openProblem = (problem: WizardProblem) => {
    showToast.error(problem.message);
    if (problem.step !== step) goToStepFromReview(problem.step, problem.anchor);
    else if (problem.anchor) scrollToSection(problem.anchor);
  };

  const handleNext = () => {
    if (step >= 5 || !canGoNext()) return;
    // Into the preview, every step: the apply method picked on this one needs
    // the contact email or walk-in venue on Compensation & Location, and a
    // draft or template may have brought values no step has checked
    const problem = step === 4 ? formProblem() : problemOn(step);
    if (problem) {
      openProblem(problem);
      return;
    }
    goToStep((step + 1) as Step);
  };

  const handleBack = () => {
    if (step > 0) goToStep((step - 1) as Step);
  };

  /**
   * Edit-from-preview, mirroring the onboarding wizard's
   * `goToStepFromReview` / `returnToReview` pair in use-onboarding.ts.
   *
   * Clicking a heading in the Preview step jumps to the step that actually owns
   * that field and, when a section anchor is given, scrolls it into view. While
   * in this mode the footer swaps "Next" for "Back to preview", so the user
   * returns to where they were instead of walking forward through every
   * remaining step.
   *
   * `editFromReview` is intentionally cleared by ANY normal navigation
   * (Next / Back / step indicator) — see goToStep — so the flag can't get
   * stranded and leave the footer stuck showing "Back to preview".
   */
  const [editFromReview, setEditFromReview] = useState(false);

  const goToStepFromReview = (target: Step, sectionId?: string) => {
    setEditFromReview(true);
    setStep(target);
    scrollToSection(sectionId);
  };

  const returnToReview = () => {
    // Every step, not only this one: an edit here can break a rule another
    // step owns (a deadline moved past the expiry set on Requirements &
    // Screening, an apply method that needs the contact email)
    const problem = formProblem();
    if (problem) {
      openProblem(problem);
      return;
    }
    goToStep(5 as Step);
  };

  const handleSubmit = () => {
    // Every step again: a template or draft loaded part-way through can bring
    // values no step has checked.
    const problem = formProblem();
    if (problem) {
      openProblem(problem);
      return;
    }
    // buildJobPayload sends the picker dates as ISO timestamps (schedule-publish
    // and walk-in dates went out as zoneless local time, which the API refused),
    // leaves out cleared dropdowns and blank screening questions, and adds
    // https:// to the external apply URL. A company that isn't verified sends
    // the days instead of the dates and no schedule (a draft or template may
    // still hold them); one that is sends its dates.
    const toSend = reviewMode ? forReview(form, planValidityDays) : withoutDays(form);
    createMutation.mutate(buildJobPayload(toSend, 'create'), {
      // If the API still refuses a field, open the step that shows it.
      onError: (err) => {
        const field = firstInvalidField(err)?.field;
        const section = field ? jobFieldSection(field) : null;
        if (field && section) {
          goToStepFromReview(
            STEP_SECTIONS.indexOf(section) as Step,
            FIELD_ANCHORS[field.split('.')[0]],
          );
        } else if ((err as unknown as ApiError)?.code === 'LOCATIONS_LIMIT_EXCEEDED') {
          // More locations than the plan allows (it changed while posting)
          goToStepFromReview(2 as Step, 'job-locations');
        }
      },
    });
  };

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <PlanGate
        require={['feature.job_post']}
        minResource={{ unit: 'JOB_POST', amount: 1 }}
        feature="job posting"
      >
        {/* data-track-form: the auto-tracker counts the wizard as one form */}
        <div className="space-y-6" data-track-form="job_post">
          {/* Company integrity: a held or restricted company can't put jobs live */}
          <IntegrityBanner show={['status']} />
          {/* Not verified: the job goes to our team before it goes live */}
          <JobReviewBanner />
          {/* Assisted Hiring promo — first step only, hidden once purchased */}
          {showAssistedHiringPromo && (
            <button
              type="button"
              onClick={() => upgrade.open({ feature: 'feature.assisted_hiring' })}
              // White-on-saturated-emerald treatment. The previous light
              // emerald→teal gradient with dark emerald text read as
              // washed-out green-on-green (low contrast). Pure white text
              // on a vibrant emerald→teal gradient pops and clears WCAG-AA
              // for the small body copy — mirroring the candidate-premium
              // upsell banner.
              className="group flex w-full items-start gap-3 rounded-xl bg-gradient-to-r from-emerald-700 to-teal-700 p-4 text-left shadow-sm transition-all hover:from-emerald-800 hover:to-teal-800 hover:shadow-md dark:from-emerald-800 dark:to-teal-800"
            >
              <div className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-white/20 text-white shadow-inner ring-1 ring-white/30 backdrop-blur-sm">
                <Users className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <p className="font-semibold text-white">
                  Don&apos;t have time to source candidates?
                </p>
                <p className="mt-0.5 text-sm text-white/90">
                  Try Assisted Hiring: tell us the roles you are hiring for and we price it to your
                  need. Our team sources screened candidates for every role, no job post needed.
                </p>
              </div>
              <span className="hidden items-center gap-1 self-center rounded-lg bg-white px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-emerald-700 shadow-sm transition-colors group-hover:bg-emerald-50 sm:inline-flex">
                Learn more
              </span>
            </button>
          )}
          {upgrade.modal}

          {/* Draft Restore Banner */}
          {draftBanner && (
            <div className="border-primary/30 bg-primary-light flex items-center justify-between rounded-lg border px-4 py-3">
              <div className="flex items-center gap-3">
                <FileText className="text-primary h-5 w-5" />
                <div>
                  <p className="text-sm font-medium text-[var(--text)]">
                    You have a saved draft from{' '}
                    {new Date(draftBanner.updatedAt).toLocaleDateString(undefined, {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">Would you like to restore it?</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDismissDraft}
                  tooltip="Discard saved draft"
                >
                  Dismiss
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleRestoreDraft}
                  tooltip="Restore your previously saved draft"
                >
                  Restore Draft
                </Button>
              </div>
            </div>
          )}

          <div ref={formTopRef} className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-[var(--text)]">Post a New Job</h1>
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                Fill in the details to create a job posting
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={openLoadTemplateModal}
                tooltip="Load a saved job template"
              >
                <Download className="mr-1.5 h-4 w-4" /> Load Template
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowSaveTemplateModal(true)}
                tooltip="Save current form as a reusable template"
              >
                <Upload className="mr-1.5 h-4 w-4" /> Save as Template
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void saveDraft(true)}
                tooltip="Save current progress as draft"
              >
                <Save className="mr-1.5 h-4 w-4" /> Save Draft
              </Button>
            </div>
          </div>

          {/* Step Indicator */}
          <div className="flex items-center justify-between">
            {steps.map((s, i) => (
              <div key={i} className="flex flex-1 items-center">
                <Tooltip content={`Go to ${s.label} step`}>
                  <button
                    type="button"
                    onClick={() => {
                      if (i <= step) goToStep(i as Step);
                    }}
                    className={`flex flex-col items-center gap-1.5 ${i <= step ? 'cursor-pointer' : 'cursor-default'}`}
                  >
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-medium transition-colors ${
                        i < step
                          ? 'bg-[var(--success)] text-white'
                          : i === step
                            ? 'bg-primary text-white'
                            : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]'
                      }`}
                    >
                      {i < step ? <Check className="h-4 w-4" /> : <s.icon className="h-4 w-4" />}
                    </div>
                    <span
                      className={`hidden text-xs sm:block ${
                        i === step ? 'text-primary font-medium' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {s.label}
                    </span>
                  </button>
                </Tooltip>
                {i < steps.length - 1 && (
                  <div
                    className={`mx-2 h-0.5 flex-1 ${
                      i < step ? 'bg-[var(--success)]' : 'bg-[var(--border)]'
                    }`}
                  />
                )}
              </div>
            ))}
          </div>

          {/* Step Content */}
          <Card>
            {step === 0 && (
              <div className="space-y-4">
                <h2 className="text-lg font-semibold text-[var(--text)]">Basic Information</h2>
                <ServerSuggestionInput
                  category="job_title"
                  label="Job Title"
                  placeholder="e.g. Senior Software Engineer"
                  value={form.title}
                  onChange={(val) => updateField('title', val)}
                  required
                />
                {/* The role in plain words (28 Nov 2026): the job page's facts,
                    and matching reads it as another name for the title */}
                <ServerSuggestionInput
                  category="job_title"
                  label="Role"
                  placeholder="e.g. Back End Developer"
                  value={form.role || ''}
                  onChange={(val) => updateField('role', val)}
                  helperText="Optional: the role as people search for it, if the title says more"
                />
                {isConsultancy && (
                  <Input
                    label="Client Company"
                    placeholder="Company this role is for (visible to candidates)"
                    value={form.clientCompanyName || ''}
                    onChange={(e) => updateField('clientCompanyName', e.target.value)}
                    helperText="The actual company the candidate will work for"
                  />
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Select
                    label="Job Type"
                    required
                    options={toSelectOptions(JOB_TYPE_LABELS)}
                    value={form.type || ''}
                    onChange={(v) => {
                      updateField('type', v as CreateJobRequest['type']);
                      // An internship is for freshers and entry level
                      if (v === 'INTERNSHIP' && form.experienceLevel !== 'ENTRY') {
                        chooseExperienceLevel('FRESHER');
                      }
                    }}
                    placeholder="Select type"
                    // Always set (the API refuses an empty value).
                    clearable={false}
                  />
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
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Input
                    label="Min Experience (years)"
                    required
                    type="number"
                    placeholder="0"
                    value={form.experienceMin?.toString() || ''}
                    onChange={(e) => updateField('experienceMin', parseInt(e.target.value) || 0)}
                  />
                  <Input
                    label="Max Experience (years)"
                    required
                    type="number"
                    placeholder="10"
                    value={form.experienceMax?.toString() || ''}
                    onChange={(e) =>
                      updateField('experienceMax', parseInt(e.target.value) || undefined)
                    }
                  />
                  <Input
                    label="Number of Openings"
                    required
                    type="number"
                    placeholder="1"
                    value={form.numberOfOpenings?.toString() || ''}
                    onChange={(e) =>
                      updateField('numberOfOpenings', parseInt(e.target.value) || undefined)
                    }
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <ServerAutoSuggest
                    category="industry"
                    label="Industry"
                    placeholder="e.g. Information Technology"
                    value={form.industry || ''}
                    onChange={(v) => updateField('industry', v as string)}
                    allowCreate
                  />
                  <ServerAutoSuggest
                    category="department"
                    label="Department"
                    required
                    placeholder="e.g. Engineering"
                    value={form.department || ''}
                    onChange={(v) => updateField('department', v as string)}
                    allowCreate
                  />
                </div>
                <Select
                  label="Education Required"
                  options={toSelectOptions(EDUCATION_LEVEL_LABELS)}
                  value={form.educationRequired || ''}
                  onChange={(v) => {
                    updateField('educationRequired', v as CreateJobRequest['educationRequired']);
                    // Clear incompatible specific degrees when education level changes
                    const allowed = getDegreesForLevel(v as string).map((d) => d.value);
                    if (allowed.length === 0) {
                      updateField('specificDegrees', []);
                    } else {
                      updateField(
                        'specificDegrees',
                        (form.specificDegrees || []).filter((d) => allowed.includes(d)),
                      );
                    }
                  }}
                  placeholder="Select level"
                />
                <ServerAutoSuggest
                  category="field_of_study"
                  label="Preferred Education Field"
                  placeholder={`e.g. ${hints.educationFields[0] ?? 'Computer Science'}`}
                  contextual={hints.educationFields}
                  contextualLabel="For the education asked for"
                  value={form.preferredEducationField || ''}
                  onChange={(v) => updateField('preferredEducationField', v as string)}
                  allowCreate
                />
                <ServerAutoSuggest
                  category="role_category"
                  label="Role Category"
                  placeholder="e.g. Data Analyst, Backend Developer"
                  helperText="The standard role, without seniority: it matches candidates who want this role"
                  contextual={hints.roles}
                  contextualLabel="From the job title"
                  value={form.roleCategory || ''}
                  onChange={(v) => updateField('roleCategory', v as string)}
                  allowCreate
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Select
                    label="Functional Area"
                    options={toSelectOptions(FUNCTIONAL_AREA_LABELS)}
                    value={form.functionalArea || ''}
                    onChange={(v) =>
                      updateField('functionalArea', v as CreateJobRequest['functionalArea'])
                    }
                    placeholder="Select area"
                  />
                  <Input
                    label="Job Reference Code"
                    placeholder="e.g. ENG-2026-001"
                    value={form.referenceCode || ''}
                    onChange={(e) => updateField('referenceCode', e.target.value)}
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Select
                    label="UG Required"
                    options={getUgLevelOptions(form.ugRequired)}
                    value={form.ugRequired || ''}
                    onChange={(v) => updateField('ugRequired', v as CreateJobRequest['ugRequired'])}
                    placeholder="Select UG level"
                  />
                  <Select
                    label="PG Required"
                    options={getPgLevelOptions(form.pgRequired)}
                    value={form.pgRequired || ''}
                    onChange={(v) => updateField('pgRequired', v as CreateJobRequest['pgRequired'])}
                    placeholder="Select PG level"
                  />
                </div>
                {/* Specific Degrees */}
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                    Specific Degrees Accepted
                    {(!form.educationRequired ||
                      getDegreesForLevel(form.educationRequired).length === 0) && (
                      <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">
                        {!form.educationRequired
                          ? '(select education level first)'
                          : '(not applicable for this level)'}
                      </span>
                    )}
                  </label>
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {(form.educationRequired &&
                    getDegreesForLevel(form.educationRequired).length > 0
                      ? getDegreesForLevel(form.educationRequired).map(
                          ({ value: val, label: lbl }) => [val, lbl] as [string, string],
                        )
                      : Object.entries(SPECIFIC_DEGREE_LABELS)
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => {
                          const existing = form.specificDegrees || [];
                          updateField(
                            'specificDegrees',
                            existing.includes(val as SpecificDegree)
                              ? existing.filter((d) => d !== val)
                              : [...existing, val as SpecificDegree],
                          );
                        }}
                        className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                          (form.specificDegrees || []).includes(val as SpecificDegree)
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'hover:border-primary/50 border-[var(--border)] text-[var(--text-muted)]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <ServerAutoSuggest
                  category="field_of_study"
                  label="Degree Specializations"
                  placeholder={`e.g. ${hints.educationFields.slice(0, 2).join(', ') || 'Computer Science, Electronics'}`}
                  contextual={hints.educationFields}
                  contextualLabel="For the degrees accepted"
                  multiple
                  allowCreate
                  value={form.degreeSpecializations || []}
                  onChange={(v) => updateField('degreeSpecializations', v as string[])}
                />
                <BatchYearsInput
                  value={form.eligibleBatches || []}
                  onChange={(v) => updateField('eligibleBatches', v)}
                />
              </div>
            )}

            {step === 1 && (
              <div className="space-y-4">
                <h2 className="text-lg font-semibold text-[var(--text)]">Job Description</h2>
                <Textarea
                  label="Job Summary"
                  rows={3}
                  placeholder="Two or three lines on the role: what it is, who it's for, why it matters"
                  value={form.summary || ''}
                  onChange={(e) => updateField('summary', e.target.value)}
                  maxLength={JOB_SUMMARY_MAX}
                  showCount
                  helperText="Optional. Shown first on the job page, and in search results and shared links"
                />
                <RichTextEditor
                  label="Description"
                  placeholder="Describe the role, what the candidate will work on, and the team they'll join..."
                  value={form.description}
                  onChange={(v) => updateField('description', v)}
                  required
                />
                <RichTextEditor
                  label="Key Responsibilities"
                  placeholder="List the primary responsibilities of this role..."
                  value={form.keyResponsibilities || ''}
                  onChange={(v) => updateField('keyResponsibilities', v)}
                />
                <RichTextEditor
                  label="Key Technical Skills"
                  placeholder="The technical skills the role needs, and how they're used..."
                  value={form.keyTechnicalSkills || ''}
                  onChange={(v) => updateField('keyTechnicalSkills', v)}
                />
                <RichTextEditor
                  label="Preferred Skills (in words)"
                  placeholder="Skills that would be a plus, in a few words or a list..."
                  value={form.preferredSkillsText || ''}
                  onChange={(v) => updateField('preferredSkillsText', v)}
                />
                <RichTextEditor
                  label="Requirements"
                  placeholder="List the qualifications and skills required..."
                  value={form.requirements || ''}
                  onChange={(v) => updateField('requirements', v)}
                />
                <Textarea
                  label="Interview Process"
                  rows={3}
                  placeholder="Describe the interview process (e.g. Phone screen → Technical → Onsite)"
                  value={form.interviewProcess || ''}
                  onChange={(e) => updateField('interviewProcess', e.target.value)}
                />
              </div>
            )}

            {step === 2 && (
              <div className="space-y-6">
                {/* Step 2 = the old "Compensation" + "Location & Work Mode"
                    steps merged. Two clearly-headed sub-sections inside
                    one parent div so the form reads as one logical
                    "logistics" step. `space-y-6` separates the two
                    sub-sections; each sub-section keeps `space-y-4`
                    internally via its own wrapper. */}
                <div className="space-y-4">
                  <h2 className="text-lg font-semibold text-[var(--text)]">Compensation</h2>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Input
                      label="Min Salary"
                      type="number"
                      placeholder="e.g. 500000"
                      value={form.salaryMin?.toString() || ''}
                      onChange={(e) =>
                        updateField('salaryMin', parseInt(e.target.value) || undefined)
                      }
                    />
                    <Input
                      label="Max Salary"
                      type="number"
                      placeholder="e.g. 1500000"
                      value={form.salaryMax?.toString() || ''}
                      onChange={(e) =>
                        updateField('salaryMax', parseInt(e.target.value) || undefined)
                      }
                    />
                    <Select
                      label="Salary Type"
                      options={toSelectOptions(SALARY_TYPE_LABELS)}
                      value={form.salaryType || ''}
                      onChange={(v) =>
                        updateField('salaryType', v as CreateJobRequest['salaryType'])
                      }
                      placeholder="Select type"
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <CurrencySelect
                      label="Currency"
                      value={form.currency || ''}
                      onChange={(v) => updateField('currency', v)}
                      placeholder="Select currency"
                    />
                    <div className="flex items-end pb-1">
                      <Switch
                        label="Disclose salary on listing"
                        checked={form.salaryDisclosed !== false}
                        onChange={() =>
                          updateField('salaryDisclosed', form.salaryDisclosed === false)
                        }
                      />
                    </div>
                  </div>
                  <Switch
                    label="Salary is negotiable"
                    checked={form.salaryNegotiable || false}
                    onChange={() => updateField('salaryNegotiable', !form.salaryNegotiable)}
                  />
                  {(form.currency || 'INR') === 'INR' &&
                    form.salaryType === 'ANNUAL' &&
                    (form.salaryMin || form.salaryMax) && (
                      <p className="text-primary text-sm font-medium">
                        CTC: {formatSalaryAsLPA(form.salaryMin, form.salaryMax)}
                      </p>
                    )}
                </div>
                {/* Location sub-section — was step 3 in the
                    pre-merge wizard. Same fields, same order,
                    just no longer hidden behind its own
                    `{step === 3 && ...}` guard. */}
                <div id="job-location" className="space-y-4">
                  <h2 className="text-lg font-semibold text-[var(--text)]">Location & Work Mode</h2>
                  <ServerAutoSuggest
                    category="location"
                    label="Location"
                    placeholder="e.g. Bangalore, Karnataka"
                    value={form.location}
                    onChange={(v) => updateField('location', v as string)}
                    allowCreate
                    required
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Select
                      label="Work Mode"
                      required
                      options={toSelectOptions(WORK_MODE_LABELS)}
                      value={form.workMode || ''}
                      onChange={(v) => {
                        updateField('workMode', v as CreateJobRequest['workMode']);
                        // "Remote" is the work mode: the job search's Remote filter
                        updateField('isRemote', v === 'REMOTE');
                      }}
                      placeholder="Select mode"
                    />
                    <Select
                      label="Shift Type"
                      options={toSelectOptions(SHIFT_TYPE_LABELS)}
                      value={form.shiftType || ''}
                      onChange={(v) => updateField('shiftType', v as CreateJobRequest['shiftType'])}
                      placeholder="Select shift"
                    />
                  </div>
                  {/* Relocation assistance and accommodation are items of "What this
                      job offers" (Skills & Tags) since 28 Nov 2026 */}
                  <Switch
                    label="Travel required"
                    checked={form.travelRequired || false}
                    onChange={() => updateField('travelRequired', !form.travelRequired)}
                  />
                  {/* Within the plan's locations (the Free plan: the main one) */}
                  <AdditionalLocationsField
                    id="job-locations"
                    value={form.additionalLocations || []}
                    onChange={(v) => updateField('additionalLocations', v)}
                    maxExtra={maxExtraLocations}
                    onUpgrade={() => upgrade.open({ feature: 'feature.job_locations' })}
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Switch
                      label="Walk-in interview"
                      // Candidates who apply by walking in need these details
                      description={
                        form.applyMethod === 'WALK_IN'
                          ? 'On: candidates apply by walking in'
                          : undefined
                      }
                      checked={form.isWalkIn || form.applyMethod === 'WALK_IN'}
                      disabled={form.applyMethod === 'WALK_IN'}
                      onChange={() => updateField('isWalkIn', !form.isWalkIn)}
                    />
                  </div>
                  {(form.isWalkIn || form.applyMethod === 'WALK_IN') && (
                    <div
                      id="job-walk-in"
                      className="space-y-4 rounded-lg border border-[var(--border)] p-4"
                    >
                      <h3 className="text-sm font-medium text-[var(--text)]">Walk-in Details</h3>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <DatePicker
                          label="Start Date & Time"
                          value={form.walkInStartDate || ''}
                          onChange={(v) => updateField('walkInStartDate', v)}
                          mode="datetime"
                        />
                        <DatePicker
                          label="End Date & Time"
                          value={form.walkInEndDate || ''}
                          onChange={(v) => updateField('walkInEndDate', v)}
                          mode="datetime"
                        />
                      </div>
                      <Input
                        label="Time"
                        placeholder="e.g. 10:00 AM - 4:00 PM"
                        value={form.walkInTime || ''}
                        onChange={(e) => updateField('walkInTime', e.target.value)}
                      />
                      <Input
                        label="Venue"
                        placeholder="Full address of walk-in venue"
                        value={form.walkInVenue || ''}
                        onChange={(e) => updateField('walkInVenue', e.target.value)}
                      />
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Input
                          label="Contact Person"
                          placeholder="Name"
                          value={form.walkInContactPerson || ''}
                          onChange={(e) => updateField('walkInContactPerson', e.target.value)}
                        />
                        <Input
                          label="Contact Phone"
                          placeholder="Phone number"
                          value={form.walkInContactPhone || ''}
                          onChange={(e) => updateField('walkInContactPhone', e.target.value)}
                        />
                      </div>
                      <Textarea
                        label="Instructions"
                        rows={2}
                        placeholder="Any special instructions for walk-in candidates"
                        value={form.walkInInstructions || ''}
                        onChange={(e) => updateField('walkInInstructions', e.target.value)}
                      />
                    </div>
                  )}
                  <div id="job-contact" className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Contact Person"
                      placeholder="HR Manager Name"
                      value={form.contactPerson || ''}
                      onChange={(e) => updateField('contactPerson', e.target.value)}
                    />
                    {/* HR and hiring designations first */}
                    <ServerSuggestionInput
                      category="role_category"
                      label="Contact Person Designation"
                      placeholder="e.g. HR Manager"
                      contextual={hrDesignationSuggestions()}
                      value={form.contactPersonDesignation || ''}
                      onChange={(v) => updateField('contactPersonDesignation', v)}
                    />
                    <Input
                      label="Contact Email"
                      type="email"
                      placeholder="hr@company.com"
                      value={form.contactEmail || ''}
                      onChange={(e) => updateField('contactEmail', e.target.value)}
                    />
                    <PhoneInput
                      label="Contact Mobile Number"
                      placeholder="9876xxxxxx"
                      value={form.contactPhone || ''}
                      onValueChange={(val) => updateField('contactPhone', val)}
                    />
                  </div>
                  <DirectHrContactField
                    form={form}
                    checked={form.allowDirectHrContact || false}
                    onChange={(checked) => updateField('allowDirectHrContact', checked)}
                  />
                </div>
                {/* /Location sub-section */}
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <h2 className="text-lg font-semibold text-[var(--text)]">Skills, Tags & More</h2>

                {/* The skills jobs with this title ask for most come first */}
                <ServerAutoSuggest
                  category="skill"
                  label="Required Skills"
                  placeholder="e.g. React, TypeScript"
                  contextual={hints.requiredSkills}
                  contextualLabel={hints.skillsLabel}
                  contextualLoading={hints.skillsLoading}
                  multiple
                  allowCreate
                  required
                  value={form.skillsRequired}
                  onChange={(v) => updateField('skillsRequired', v as string[])}
                />

                <ServerAutoSuggest
                  category="skill"
                  label="Preferred Skills"
                  placeholder="e.g. GraphQL, Docker"
                  contextual={hints.niceToHaveSkills}
                  contextualLabel={hints.skillsLabel}
                  contextualLoading={hints.skillsLoading}
                  multiple
                  allowCreate
                  value={form.niceToHaveSkills || []}
                  onChange={(v) => updateField('niceToHaveSkills', v as string[])}
                />

                <ServerAutoSuggest
                  category="certification"
                  label="Certifications Required"
                  placeholder="e.g. AWS Solutions Architect"
                  multiple
                  allowCreate
                  value={form.certificationsRequired || []}
                  onChange={(v) => updateField('certificationsRequired', v as string[])}
                />

                <ServerAutoSuggest
                  category="language"
                  label="Languages Required"
                  placeholder="e.g. English, Hindi"
                  multiple
                  allowCreate
                  value={form.languagesRequired || []}
                  onChange={(v) => updateField('languagesRequired', v as string[])}
                />

                {/* Tags */}
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                    Keywords
                  </label>
                  <div className="mb-2 flex gap-2">
                    <Input
                      placeholder="e.g. startup, fintech"
                      value={tagInput}
                      onChange={tagEntry.onChange}
                      onPaste={tagEntry.onPaste}
                      onKeyDown={tagEntry.onKeyDown}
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
                  <div className="flex flex-wrap gap-1.5">
                    {(form.tags || []).map((t) => (
                      <Tag key={t} label={t} onRemove={() => removeFromArray('tags', t)} />
                    ))}
                  </div>
                </div>

                {/* What this job offers (28 Nov 2026): the catalogue's items, the
                    company's own marked, the two old tick boxes among them */}
                <div id="job-offer" className="space-y-3 border-t border-[var(--border)] pt-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      What this job offers
                    </h3>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      Add what is special to this role: a night-shift allowance, accommodation at
                      the site, a joining bonus. Work from home and hybrid are the job&apos;s Work
                      Mode.
                    </p>
                  </div>
                  <BenefitPicker
                    forJob
                    value={form.benefitItems ?? []}
                    onChange={setOffer}
                    inherited={inheritedOffer}
                  />
                  {companyOffer.length > 0 && inheritedOffer.length === 0 && (
                    <p className="text-xs text-[var(--text-muted)]">
                      {form.isConfidential
                        ? 'Your company’s benefits don’t show on a confidential job: they would name the company.'
                        : form.clientCompanyName?.trim()
                          ? 'Your company’s benefits don’t show on a job for a client: they are yours, not the client’s.'
                          : null}
                    </p>
                  )}
                  <RichTextEditor
                    label="Anything else about benefits"
                    placeholder="What a list can't say: how the bonus works, when the cover starts..."
                    value={form.benefits || ''}
                    onChange={(v) => updateField('benefits', v)}
                  />
                </div>

                <div id="job-deadline" className="grid gap-4 sm:grid-cols-2">
                  <Select
                    label="Urgency Level"
                    options={toSelectOptions(URGENCY_LEVEL_LABELS)}
                    value={form.urgencyLevel || ''}
                    onChange={(v) =>
                      updateField('urgencyLevel', v as CreateJobRequest['urgencyLevel'])
                    }
                    placeholder="Select urgency"
                  />
                  {reviewMode ? (
                    // Not verified: nobody knows when our team approves it, so
                    // the deadline is days after it goes live
                    <DeadlineDaysSelect
                      value={form.deadlineDays}
                      onChange={(days) => updateField('deadlineDays', days)}
                      liveDays={reviewLiveDays}
                    />
                  ) : (
                    <DatePicker
                      label="Application Deadline (Date & Time)"
                      value={form.applicationDeadline || ''}
                      onChange={(val) => updateField('applicationDeadline', val)}
                      mode="datetime"
                      // Not before the job goes live (now, or its scheduled time)
                      minDate={liveFrom}
                      // Capped like the expiry: the listing must still be live
                      // when applications close, so a later deadline would leave
                      // no expiry the Requirements & Screening step accepts.
                      maxDate={planMaxExpiry ?? undefined}
                      helperText={
                        planMaxExpiry
                          ? `Your plan keeps a listing live until ${formatDay(planMaxExpiry)}, so the deadline can't be later.`
                          : undefined
                      }
                      // Applications close while the job is live: once an
                      // expiry is set (on Requirements & Screening), a later
                      // deadline is named here, where it's being changed
                      error={
                        expiryBeforeDeadline
                          ? `The job expires before this (${previewDateTime(form.expiresAt)}). Pick an earlier deadline, or move the expiry later on Requirements & Screening.`
                          : undefined
                      }
                    />
                  )}
                </div>

                {/* The plan decides the boost (9 Nov 2026, backend job-credit.ts):
                    with Top Listing Boost every job is featured */}
                <PremiumLockBadge feature="feature.top_listing_boost" variant="corner">
                  <div className="rounded-lg border border-[var(--border)] p-3">
                    <Switch
                      label="Feature this job"
                      description={
                        hasFeature('feature.top_listing_boost')
                          ? 'Top Listing Boost is in your plan: every job you post appears above standard listings'
                          : 'Top Listing Boost — your job appears above standard listings'
                      }
                      checked={hasFeature('feature.top_listing_boost')}
                      disabled={hasFeature('feature.top_listing_boost')}
                      onChange={() => undefined}
                    />
                  </div>
                </PremiumLockBadge>

                {/* The Urgent badge is the job's urgency (Urgent), kept only with
                    the plan's badge. This switch used to set Premium instead. */}
                <PremiumLockBadge feature="feature.urgent_hiring_badge" variant="corner">
                  <div className="rounded-lg border border-[var(--border)] p-3">
                    <Switch
                      label="Urgent Hiring Badge"
                      description="Add a red Urgent badge — fills roles up to 5× faster"
                      checked={form.urgencyLevel === 'URGENT' || form.urgencyLevel === 'IMMEDIATE'}
                      onChange={() =>
                        updateField(
                          'urgencyLevel',
                          form.urgencyLevel === 'URGENT' || form.urgencyLevel === 'IMMEDIATE'
                            ? 'NORMAL'
                            : 'URGENT',
                        )
                      }
                    />
                  </div>
                </PremiumLockBadge>

                {/* Notice Period Preference */}
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                    Preferred Notice Period
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(NOTICE_PERIOD_PREFERENCE_LABELS).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => {
                          const existing = form.noticePeriodPreference || [];
                          updateField(
                            'noticePeriodPreference',
                            existing.includes(val as NoticePeriodPreference)
                              ? existing.filter((n) => n !== val)
                              : [...existing, val as NoticePeriodPreference],
                          );
                        }}
                        className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                          (form.noticePeriodPreference || []).includes(
                            val as NoticePeriodPreference,
                          )
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'hover:border-primary/50 border-[var(--border)] text-[var(--text-muted)]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-6">
                {/* Step 4 = the old "Requirements & Inclusion" +
                    "Screening & Posting" steps merged. Two
                    clearly-headed sub-sections — eligibility on
                    top, screening/posting on bottom. Same
                    structure as merged step 2 above. */}
                <div className="space-y-4">
                  <h2 className="text-lg font-semibold text-[var(--text)]">
                    Requirements & Inclusion
                  </h2>

                  {/* Diversity Tags */}
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                      Diversity & Inclusion Tags
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {DIVERSITY_TAG_OPTIONS.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            const existing = form.diversityTags || [];
                            updateField(
                              'diversityTags',
                              existing.includes(tag)
                                ? existing.filter((t) => t !== tag)
                                : [...existing, tag],
                            );
                          }}
                          className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                            (form.diversityTags || []).includes(tag)
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'hover:border-primary/50 border-[var(--border)] text-[var(--text-muted)]'
                          }`}
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Switch
                      label="PwD (Differently Abled) Friendly"
                      checked={form.isPwdFriendly || false}
                      onChange={() => updateField('isPwdFriendly', !form.isPwdFriendly)}
                    />
                    <Switch
                      label="Visa Sponsorship Available"
                      checked={form.visaSponsorshipAvailable || false}
                      onChange={() =>
                        updateField('visaSponsorshipAvailable', !form.visaSponsorshipAvailable)
                      }
                    />
                    <Switch
                      label="Background Check Required"
                      checked={form.backgroundCheckRequired || false}
                      onChange={() =>
                        updateField('backgroundCheckRequired', !form.backgroundCheckRequired)
                      }
                    />
                    <Switch
                      label="Passport Required"
                      checked={form.passportRequired || false}
                      onChange={() => updateField('passportRequired', !form.passportRequired)}
                    />
                    <Switch
                      label="Confidential Posting"
                      checked={form.isConfidential || false}
                      onChange={() => updateField('isConfidential', !form.isConfidential)}
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Select
                      label="Gender Preference"
                      options={toSelectOptions(GENDER_PREFERENCE_LABELS)}
                      value={form.genderPreference || ''}
                      onChange={(v) =>
                        updateField('genderPreference', v as CreateJobRequest['genderPreference'])
                      }
                      placeholder="Select"
                    />
                    <Select
                      label="Driving License Required"
                      options={toSelectOptions(DRIVING_LICENSE_TYPE_LABELS)}
                      value={form.drivingLicenseRequired || ''}
                      onChange={(v) =>
                        updateField(
                          'drivingLicenseRequired',
                          v as CreateJobRequest['drivingLicenseRequired'],
                        )
                      }
                      placeholder="Select"
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Minimum Age"
                      type="number"
                      placeholder="18"
                      value={form.ageMin?.toString() || ''}
                      onChange={(e) => updateField('ageMin', parseInt(e.target.value) || undefined)}
                    />
                    <Input
                      label="Maximum Age"
                      type="number"
                      placeholder="65"
                      value={form.ageMax?.toString() || ''}
                      onChange={(e) => updateField('ageMax', parseInt(e.target.value) || undefined)}
                    />
                  </div>

                  <Textarea
                    label="Bond / Service Agreement Details"
                    rows={2}
                    placeholder="e.g. 2-year service bond with ₹2L penalty clause"
                    value={form.bondDetails || ''}
                    onChange={(e) => updateField('bondDetails', e.target.value)}
                  />
                </div>
                {/* Screening & Posting sub-section — was step 6
                    in the pre-merge wizard. */}
                <div id="job-screening" className="space-y-4">
                  <h2 className="text-lg font-semibold text-[var(--text)]">Screening & Posting</h2>

                  <ScreeningQuestionBuilder
                    questions={form.screeningQuestions || []}
                    onChange={(q) => updateField('screeningQuestions', q)}
                  />

                  <div id="job-apply" className="grid gap-4 sm:grid-cols-2">
                    <Select
                      label="Posting Visibility"
                      options={toSelectOptions(POSTING_VISIBILITY_LABELS)}
                      value={form.postingVisibility || ''}
                      onChange={(v) =>
                        updateField('postingVisibility', v as CreateJobRequest['postingVisibility'])
                      }
                      placeholder="Select visibility"
                      clearable={false}
                    />
                    <Select
                      label="Apply Method"
                      options={toSelectOptions(APPLY_METHOD_LABELS)}
                      value={form.applyMethod || ''}
                      onChange={(v) => {
                        updateField('applyMethod', v as CreateJobRequest['applyMethod']);
                        // Walking in needs the walk-in details (date, venue…)
                        if (v === 'WALK_IN') updateField('isWalkIn', true);
                      }}
                      placeholder="Select method"
                      clearable={false}
                      helperText={
                        form.applyMethod === 'EMAIL'
                          ? form.contactEmail?.trim()
                            ? `Applications are emailed to ${form.contactEmail.trim()} (the contact email)`
                            : 'Add a contact email under Location & Work Mode: applications are emailed to it'
                          : form.applyMethod === 'WALK_IN'
                            ? form.walkInVenue?.trim()
                              ? `Candidates walk in at ${form.walkInVenue.trim()}`
                              : 'Add the walk-in venue under Location & Work Mode'
                            : undefined
                      }
                    />
                  </div>

                  {form.applyMethod === 'EXTERNAL_URL' && (
                    <Input
                      label="External Apply URL"
                      placeholder="https://careers.company.com/apply/123"
                      value={form.externalApplyUrl || ''}
                      onChange={(e) => updateField('externalApplyUrl', e.target.value)}
                      required
                    />
                  )}

                  {reviewMode ? (
                    // Not verified: our team checks the job first and puts it
                    // live, so it can't be scheduled, and its live time is
                    // days from the approval instead of a date
                    <div
                      id="job-listing-dates"
                      className="space-y-4 rounded-lg border border-[var(--border)] p-3"
                    >
                      <div className="flex gap-2 text-sm text-[var(--text-secondary)]">
                        <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                        <p>
                          This job goes to our team before it goes live, so it can&apos;t be
                          scheduled: it goes live as soon as it&apos;s approved. Verified companies
                          post without review and can schedule jobs.
                        </p>
                      </div>
                      <LiveDaysSelect
                        value={reviewLiveDays}
                        onChange={(days) => {
                          updateField('liveDays', days);
                          // Applications close before the job expires
                          if (form.deadlineDays && form.deadlineDays >= days) {
                            updateField('deadlineDays', undefined);
                          }
                        }}
                        validityDays={planValidityDays}
                      />
                    </div>
                  ) : (
                    <div id="job-listing-dates" className="space-y-4">
                      {/* Scheduling can be turned off again: that clears the
                      time and the job goes live when it's posted */}
                      <div className="space-y-3 rounded-lg border border-[var(--border)] p-3">
                        <Switch
                          label="Schedule for later"
                          description={
                            scheduling
                              ? 'It goes live at the time you pick. Turn this off to publish it as soon as you post it.'
                              : 'Off: it goes live as soon as you post it.'
                          }
                          checked={scheduling}
                          onChange={() => {
                            if (scheduling) {
                              setScheduleOn(false);
                              updateField('scheduledPublishAt', '');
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
                            onChange={(v) => updateField('scheduledPublishAt', v)}
                            mode="datetime"
                            minDate={new Date()}
                            helperText="Your plan's listing time counts from this moment."
                            error={timeProblems.schedule}
                          />
                        )}
                      </div>

                      <DatePicker
                        label="Job Expiration Date & Time"
                        required
                        helperText={
                          planValidityDays != null
                            ? scheduledFor && scheduledFor > new Date()
                              ? `Your plan keeps a listing live for up to ${planValidityDays} days from when it goes live (${formatDayTime(liveFrom)}), so the latest you can pick is ${planMaxExpiry ? formatDay(planMaxExpiry) : ''}. Choosing an earlier date is fine.`
                              : `Your plan keeps a listing live for up to ${planValidityDays} days, so the latest you can pick is ${planMaxExpiry?.toLocaleDateString()}. Choosing an earlier date is fine.`
                            : 'Date and time when this job will automatically expire and close'
                        }
                        error={expiryError}
                        value={form.expiresAt || ''}
                        onChange={(v) => updateField('expiresAt', v)}
                        mode="datetime"
                        // After it goes live: now, or the scheduled publish time
                        minDate={liveFrom}
                        // Hard-capped to the plan window. The server clamps too, so
                        // this is a UI convenience rather than the enforcement.
                        maxDate={planMaxExpiry ?? undefined}
                      />
                    </div>
                  )}
                </div>
                {/* /Screening sub-section */}
              </div>
            )}

            {step === 5 && (
              <div className="space-y-6">
                <h2 className="text-lg font-semibold text-[var(--text)]">
                  Preview Your Job Posting
                </h2>
                {/* Posting strength — a nudge, never a gate. Nothing here can
                    stop the employer publishing; it just shows what would make
                    the listing perform better, using the same weighted-score +
                    what's-missing shape as the profile completeness meter. */}
                {(() => {
                  const strength = getPostingStrength(form);
                  const barTone =
                    strength.tone === 'success'
                      ? 'bg-[var(--success)]'
                      : strength.tone === 'info'
                        ? 'bg-[var(--primary)]'
                        : strength.tone === 'warning'
                          ? 'bg-[var(--warning)]'
                          : 'bg-[var(--error)]';
                  return (
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                          <Gauge className="h-4 w-4" aria-hidden="true" /> Posting strength
                        </p>
                        <span className="text-sm font-bold text-[var(--text)] tabular-nums">
                          {strength.score}%
                        </span>
                      </div>
                      <div
                        className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--bg-tertiary)]"
                        role="progressbar"
                        aria-valuenow={strength.score}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label="Posting strength"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${barTone}`}
                          style={{ width: `${strength.score}%` }}
                        />
                      </div>
                      <p className="mt-2 text-xs text-[var(--text-secondary)]">
                        {strength.verdict}
                      </p>
                      {strength.missing.length > 0 && (
                        <div className="mt-3">
                          <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                            Optional — add to strengthen
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {strength.missing.map((m) => (
                              <span
                                key={m.label}
                                className="inline-flex items-center rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] ring-1 ring-[var(--border)]"
                              >
                                {m.label}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* The job coach (the job plans, 20 Nov 2026): who the job as
                    written reaches, what limits it, and the changes that would
                    reach more; read again as the fields change */}
                <DraftJobCoach fields={coachFieldsFromForm(form)} />

                {/* Affordance hint — mirrors the onboarding review step, so the
                    clickable headings are discoverable rather than a surprise. */}
                <p className="-mt-2 text-sm text-[var(--text-muted)]">
                  Click any section heading with a <Pencil className="mx-0.5 inline h-3 w-3" /> to
                  jump back and edit it.
                </p>

                {/* Badges row */}
                <div className="flex flex-wrap gap-1.5">
                  {form.isConfidential && <Badge variant="warning">Confidential</Badge>}
                  {hasFeature('feature.top_listing_boost') && (
                    <Badge variant="success">Featured</Badge>
                  )}
                  {hasFeature('feature.top_search_visibility') && (
                    <Badge variant="info">Premium</Badge>
                  )}
                  {form.postingVisibility && form.postingVisibility !== 'PUBLIC' && (
                    <Badge variant="info">
                      {POSTING_VISIBILITY_LABELS[form.postingVisibility]}
                    </Badge>
                  )}
                  {form.applyMethod && form.applyMethod !== 'IN_PLATFORM' && (
                    <Badge variant="neutral">{APPLY_METHOD_LABELS[form.applyMethod]}</Badge>
                  )}
                  {reviewMode ? (
                    <>
                      <Badge variant="info">Goes live after our team&apos;s review</Badge>
                      <Badge variant="warning">
                        Live for {daysLabel(reviewLiveDays)} once approved
                      </Badge>
                      {form.deadlineDays && form.deadlineDays < reviewLiveDays && (
                        <Badge variant="neutral">
                          Applications close after {daysLabel(form.deadlineDays)}
                        </Badge>
                      )}
                    </>
                  ) : (
                    <>
                      {form.scheduledPublishAt && (
                        <Badge variant="info">
                          Scheduled: {previewDateTime(form.scheduledPublishAt)}
                        </Badge>
                      )}
                      {form.expiresAt && (
                        <Badge variant="warning">Expires: {previewDateTime(form.expiresAt)}</Badge>
                      )}
                    </>
                  )}
                </div>

                {/* Basic Info */}
                <div className="space-y-2">
                  <PreviewEditHeading
                    label="Basics"
                    tooltip="Edit Basics — jumps to the Basics step"
                    onClick={() => goToStepFromReview(0 as Step)}
                  />
                  <PreviewSection label="Job Title" value={form.title} />
                  {form.role?.trim() && <PreviewSection label="Role" value={form.role} />}
                  <PreviewSection
                    label="Employment Type"
                    value={form.type ? JOB_TYPE_LABELS[form.type] : '—'}
                  />
                  <PreviewSection
                    label="Experience"
                    value={`${form.experienceMin || 0} - ${form.experienceMax || 'Any'} years`}
                  />
                  <PreviewSection
                    label="Experience Level"
                    value={
                      form.experienceLevel ? EXPERIENCE_LEVEL_LABELS[form.experienceLevel] : '—'
                    }
                  />
                  <PreviewSection
                    label="Education"
                    value={
                      form.educationRequired ? EDUCATION_LEVEL_LABELS[form.educationRequired] : '—'
                    }
                  />
                  {form.preferredEducationField && (
                    <PreviewSection label="Education Field" value={form.preferredEducationField} />
                  )}
                  {form.roleCategory && (
                    <PreviewSection label="Role Category" value={form.roleCategory} />
                  )}
                  {form.industry && <PreviewSection label="Industry Type" value={form.industry} />}
                  {form.department && <PreviewSection label="Department" value={form.department} />}
                  <PreviewSection
                    label="Openings"
                    value={form.numberOfOpenings?.toString() || '—'}
                  />
                  {form.functionalArea && (
                    <PreviewSection
                      label="Functional Area"
                      value={FUNCTIONAL_AREA_LABELS[form.functionalArea]}
                    />
                  )}
                  {form.referenceCode && (
                    <PreviewSection label="Reference Code" value={form.referenceCode} />
                  )}
                  {form.ugRequired && (
                    <PreviewSection
                      label="UG Required"
                      value={EDUCATION_LEVEL_LABELS[form.ugRequired]}
                    />
                  )}
                  {form.pgRequired && (
                    <PreviewSection
                      label="PG Required"
                      value={EDUCATION_LEVEL_LABELS[form.pgRequired]}
                    />
                  )}
                </div>

                {(form.specificDegrees || []).length > 0 && (
                  <div>
                    <Tooltip content="Edit Specific Degrees — jumps to the Specific Degrees step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(0 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Specific Degrees <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div className="flex flex-wrap gap-1.5">
                      {(form.specificDegrees || []).map((d) => (
                        <Tag key={d} label={SPECIFIC_DEGREE_LABELS[d] || d} />
                      ))}
                    </div>
                  </div>
                )}

                {(form.eligibleBatches || []).length > 0 && (
                  <div>
                    <Tooltip content="Edit Eligible Batches — jumps to the Degree Specializations step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(0 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Eligible Batches <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div className="flex flex-wrap gap-1.5">
                      {(form.eligibleBatches || []).map((y) => (
                        <Tag key={y} label={String(y)} />
                      ))}
                    </div>
                  </div>
                )}

                {(form.degreeSpecializations || []).length > 0 && (
                  <div>
                    <Tooltip content="Edit Degree Specializations — jumps to the Degree Specializations step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(0 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Degree Specializations <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div className="flex flex-wrap gap-1.5">
                      {(form.degreeSpecializations || []).map((d) => (
                        <Tag key={d} label={d} />
                      ))}
                    </div>
                  </div>
                )}

                {form.summary?.trim() && (
                  <div className="border-t border-[var(--border)] pt-4">
                    <Tooltip content="Edit Job Summary — jumps to the Description step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(1 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Job Summary <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <p className="text-sm whitespace-pre-line text-[var(--text-secondary)]">
                      {form.summary}
                    </p>
                  </div>
                )}

                {/* Description (rich text) */}
                <div className="border-t border-[var(--border)] pt-4">
                  <Tooltip content="Edit Description — jumps to the Description step">
                    <button
                      type="button"
                      onClick={() => goToStepFromReview(1 as Step)}
                      className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                    >
                      Description <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                  <div
                    className="prose prose-sm max-w-none text-sm text-[var(--text-secondary)]"
                    dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(form.description || '') }}
                  />
                </div>

                {form.keyResponsibilities && (
                  <div>
                    <Tooltip content="Edit Key Responsibilities — jumps to the Key Responsibilities step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(1 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Key Responsibilities <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div
                      className="prose prose-sm max-w-none text-sm text-[var(--text-secondary)]"
                      dangerouslySetInnerHTML={{
                        __html: DOMPurify.sanitize(form.keyResponsibilities),
                      }}
                    />
                  </div>
                )}

                {[
                  ['Key Technical Skills', form.keyTechnicalSkills],
                  ['Preferred Skills', form.preferredSkillsText],
                ].map(([label, html]) =>
                  html && html.replace(/<[^>]*>|&nbsp;|\s/g, '') ? (
                    <div key={label}>
                      <Tooltip content={`Edit ${label} — jumps to the Description step`}>
                        <button
                          type="button"
                          onClick={() => goToStepFromReview(1 as Step)}
                          className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                        >
                          {label} <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </Tooltip>
                      <div
                        className="prose prose-sm max-w-none text-sm text-[var(--text-secondary)]"
                        dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }}
                      />
                    </div>
                  ) : null,
                )}

                {form.requirements && (
                  <div>
                    <Tooltip content="Edit Requirements — jumps to the Requirements step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(1 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Requirements <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div
                      className="prose prose-sm max-w-none text-sm text-[var(--text-secondary)]"
                      dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(form.requirements) }}
                    />
                  </div>
                )}

                {form.interviewProcess && (
                  <div>
                    <Tooltip content="Edit Interview Process — jumps to the Interview Process step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(1 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Interview Process <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <p className="text-sm whitespace-pre-wrap text-[var(--text-secondary)]">
                      {form.interviewProcess}
                    </p>
                  </div>
                )}

                {/* Compensation */}
                <div className="space-y-2 border-t border-[var(--border)] pt-4">
                  <Tooltip content="Edit Compensation — jumps to the Compensation step">
                    <button
                      type="button"
                      onClick={() => goToStepFromReview(2 as Step)}
                      className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                    >
                      Compensation <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                  <div className="grid gap-2 text-sm sm:grid-cols-2">
                    <p>
                      <span className="text-[var(--text-muted)]">Salary: </span>
                      <span className="text-[var(--text)]">
                        {form.salaryMin || '—'} - {form.salaryMax || '—'} {form.currency || 'INR'}
                      </span>
                    </p>
                    <p>
                      <span className="text-[var(--text-muted)]">Type: </span>
                      <span className="text-[var(--text)]">
                        {form.salaryType ? SALARY_TYPE_LABELS[form.salaryType] : '—'}
                      </span>
                    </p>
                  </div>
                  {form.salaryNegotiable && (
                    <p className="text-success text-sm">Salary is negotiable</p>
                  )}
                  {(form.currency || 'INR') === 'INR' &&
                    form.salaryType === 'ANNUAL' &&
                    (form.salaryMin || form.salaryMax) && (
                      <p className="text-primary text-sm font-medium">
                        CTC: {formatSalaryAsLPA(form.salaryMin, form.salaryMax)}
                      </p>
                    )}
                </div>

                {/* Location & Work */}
                <div className="space-y-2 border-t border-[var(--border)] pt-4">
                  <Tooltip content="Edit Location & Work — jumps to the Location & Work step">
                    <button
                      type="button"
                      onClick={() => goToStepFromReview(2 as Step)}
                      className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                    >
                      Location & Work <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                  <div className="grid gap-2 text-sm sm:grid-cols-2">
                    <p>
                      <span className="text-[var(--text-muted)]">Location: </span>
                      <span className="text-[var(--text)]">{form.location || '—'}</span>
                    </p>
                    <p>
                      <span className="text-[var(--text-muted)]">Work Mode: </span>
                      <span className="text-[var(--text)]">
                        {form.workMode ? WORK_MODE_LABELS[form.workMode] : '—'}
                      </span>
                    </p>
                    <p>
                      <span className="text-[var(--text-muted)]">Shift: </span>
                      <span className="text-[var(--text)]">
                        {form.shiftType ? SHIFT_TYPE_LABELS[form.shiftType] : '—'}
                      </span>
                    </p>
                    <p>
                      <span className="text-[var(--text-muted)]">Remote: </span>
                      <span className="text-[var(--text)]">
                        {form.workMode === 'REMOTE' ? 'Yes' : 'No'}
                      </span>
                    </p>
                    {form.travelRequired && <p>Travel required</p>}
                  </div>
                  {(form.additionalLocations || []).length > 0 && (
                    <div>
                      <span className="text-sm text-[var(--text-muted)]">
                        Additional Locations:{' '}
                      </span>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {(form.additionalLocations || []).map((l) => (
                          <Tag key={l} label={l} />
                        ))}
                      </div>
                    </div>
                  )}
                  {(form.contactPerson || form.contactEmail) && (
                    <div className="text-sm">
                      {form.contactPerson && (
                        <p>
                          <span className="text-[var(--text-muted)]">Contact: </span>
                          {form.contactPerson}
                          {form.contactPersonDesignation
                            ? ` · ${form.contactPersonDesignation}`
                            : ''}
                        </p>
                      )}
                      {form.contactEmail && (
                        <p>
                          <span className="text-[var(--text-muted)]">Email: </span>
                          {form.contactEmail}
                        </p>
                      )}
                    </div>
                  )}
                  <p className="text-sm">
                    <span className="text-[var(--text-muted)]">Call / WhatsApp HR: </span>
                    {!form.allowDirectHrContact
                      ? 'Off'
                      : directHrBlocker(form)
                        ? `On, but not showing: ${directHrBlocker(form)}`
                        : 'On'}
                  </p>
                </div>

                {/* Walk-in Details */}
                {(form.isWalkIn || form.applyMethod === 'WALK_IN') && (
                  <div className="space-y-2 border-t border-[var(--border)] pt-4">
                    <Tooltip content="Edit Walk-in Details — jumps to the Walk-in Details step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(2 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Walk-in Details <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div className="space-y-1 text-sm">
                      {form.walkInStartDate && (
                        <p>
                          <span className="text-[var(--text-muted)]">Date: </span>
                          {form.walkInStartDate}
                          {form.walkInEndDate ? ` – ${form.walkInEndDate}` : ''}
                        </p>
                      )}
                      {form.walkInTime && (
                        <p>
                          <span className="text-[var(--text-muted)]">Time: </span>
                          {form.walkInTime}
                        </p>
                      )}
                      {form.walkInVenue && (
                        <p>
                          <span className="text-[var(--text-muted)]">Venue: </span>
                          {form.walkInVenue}
                        </p>
                      )}
                      {form.walkInContactPerson && (
                        <p>
                          <span className="text-[var(--text-muted)]">Contact: </span>
                          {form.walkInContactPerson}
                          {form.walkInContactPhone ? ` (${form.walkInContactPhone})` : ''}
                        </p>
                      )}
                      {form.walkInInstructions && (
                        <p>
                          <span className="text-[var(--text-muted)]">Instructions: </span>
                          {form.walkInInstructions}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Skills & Tags */}
                {form.skillsRequired.length > 0 && (
                  <div className="border-t border-[var(--border)] pt-4">
                    <Tooltip content="Edit Required Skills — jumps to the Required Skills step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(3 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Required Skills <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div className="flex flex-wrap gap-1.5">
                      {form.skillsRequired.map((s) => (
                        <Tag key={s} label={s} variant="primary" />
                      ))}
                    </div>
                  </div>
                )}

                {(form.niceToHaveSkills || []).length > 0 && (
                  <div>
                    <Tooltip content="Edit Preferred Skills — jumps to the Skills & Tags step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(3 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Preferred Skills <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div className="flex flex-wrap gap-1.5">
                      {(form.niceToHaveSkills || []).map((s) => (
                        <Tag key={s} label={s} />
                      ))}
                    </div>
                  </div>
                )}

                {(form.certificationsRequired || []).length > 0 && (
                  <div>
                    <Tooltip content="Edit Certifications Required — jumps to the Certifications Required step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(3 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Certifications Required <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div className="flex flex-wrap gap-1.5">
                      {(form.certificationsRequired || []).map((c) => (
                        <Tag key={c} label={c} />
                      ))}
                    </div>
                  </div>
                )}

                {(form.languagesRequired || []).length > 0 && (
                  <div>
                    <Tooltip content="Edit Languages Required — jumps to the Languages Required step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(3 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Languages Required <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div className="flex flex-wrap gap-1.5">
                      {(form.languagesRequired || []).map((l) => (
                        <Tag key={l} label={l} />
                      ))}
                    </div>
                  </div>
                )}

                {(form.tags || []).length > 0 && (
                  <div>
                    <Tooltip content="Edit Keywords — jumps to the Keywords step">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(3 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Keywords <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div className="flex flex-wrap gap-1.5">
                      {(form.tags || []).map((t) => (
                        <Tag key={t} label={t} />
                      ))}
                    </div>
                  </div>
                )}

                {/* What this job offers, as candidates will see it */}
                <div className="border-t border-[var(--border)] pt-4">
                  <Tooltip content="Edit Benefits & perks — jumps to the Skills & Tags step">
                    <button
                      type="button"
                      onClick={() => goToStepFromReview(3 as Step, 'job-offer')}
                      className="mb-3 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                    >
                      Benefits & perks <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                  <JobBenefitsSection
                    title={null}
                    job={{ ...form, companyBenefitItems: inheritedOffer }}
                    extraHtml={form.benefits ? DOMPurify.sanitize(form.benefits) : null}
                    companyName={form.isConfidential ? null : companyData?.data?.companyName}
                    empty={
                      <p className="text-sm text-[var(--text-muted)]">No benefits listed yet.</p>
                    }
                  />
                </div>

                {/* Urgency & Deadline */}
                {(form.urgencyLevel || previewDeadline) && (
                  <div className="border-t border-[var(--border)] pt-4">
                    <PreviewEditHeading
                      label="Urgency & Deadline"
                      tooltip="Edit Urgency & Deadline — jumps to the Skills & Tags step"
                      onClick={() => goToStepFromReview(3 as Step, 'job-deadline')}
                    />
                    <div className="flex flex-wrap gap-4 text-sm">
                      {form.urgencyLevel && (
                        <div>
                          <span className="text-[var(--text-muted)]">Urgency: </span>
                          <Badge
                            variant={
                              form.urgencyLevel === 'IMMEDIATE'
                                ? 'error'
                                : form.urgencyLevel === 'URGENT'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          >
                            {URGENCY_LEVEL_LABELS[form.urgencyLevel]}
                          </Badge>
                        </div>
                      )}
                      {previewDeadline && (
                        <div>
                          <span className="text-[var(--text-muted)]">Applications close: </span>
                          <span className="text-[var(--text)]">{previewDeadline}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Notice Period */}
                {(form.noticePeriodPreference || []).length > 0 && (
                  <div>
                    <Tooltip content="Edit Notice Period Preference">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(3 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Notice Period Preference <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div className="flex flex-wrap gap-1.5">
                      {(form.noticePeriodPreference || []).map((np) => (
                        <Tag key={np} label={NOTICE_PERIOD_PREFERENCE_LABELS[np] || np} />
                      ))}
                    </div>
                  </div>
                )}

                {/* Requirements & Inclusion */}
                {(form.diversityTags?.length ||
                  form.isPwdFriendly ||
                  form.visaSponsorshipAvailable ||
                  form.backgroundCheckRequired ||
                  form.passportRequired ||
                  form.genderPreference ||
                  form.drivingLicenseRequired ||
                  form.ageMin ||
                  form.ageMax ||
                  form.bondDetails) && (
                  <div className="border-t border-[var(--border)] pt-4">
                    <PreviewEditHeading
                      label="Requirements & Inclusion"
                      tooltip="Edit Requirements & Inclusion — jumps to the Requirements & Screening step"
                      onClick={() => goToStepFromReview(4 as Step)}
                    />
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {form.isPwdFriendly && <Badge variant="success">PwD Friendly</Badge>}
                        {form.visaSponsorshipAvailable && (
                          <Badge variant="info">Visa Sponsorship</Badge>
                        )}
                        {form.backgroundCheckRequired && (
                          <Badge variant="warning">Background Check</Badge>
                        )}
                        {form.passportRequired && (
                          <Badge variant="warning">Passport Required</Badge>
                        )}
                        {(form.diversityTags || []).map((tag) => (
                          <Badge key={tag} variant="neutral">
                            {tag}
                          </Badge>
                        ))}
                      </div>
                      <div className="space-y-1 text-sm">
                        {form.genderPreference && form.genderPreference !== 'ANY' && (
                          <p>
                            <span className="text-[var(--text-muted)]">Gender Pref.: </span>
                            {GENDER_PREFERENCE_LABELS[form.genderPreference]}
                          </p>
                        )}
                        {form.drivingLicenseRequired && form.drivingLicenseRequired !== 'NONE' && (
                          <p>
                            <span className="text-[var(--text-muted)]">Driving License: </span>
                            {DRIVING_LICENSE_TYPE_LABELS[form.drivingLicenseRequired]}
                          </p>
                        )}
                        {(form.ageMin || form.ageMax) && (
                          <p>
                            <span className="text-[var(--text-muted)]">Age: </span>
                            {form.ageMin || '—'} – {form.ageMax || '—'} years
                          </p>
                        )}
                      </div>
                      {form.bondDetails && (
                        <div>
                          <p className="text-sm text-[var(--text-muted)]">
                            Bond / Service Agreement:
                          </p>
                          <p className="text-sm text-[var(--text)]">{form.bondDetails}</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Screening Questions */}
                {(form.screeningQuestions || []).length > 0 && (
                  <div className="border-t border-[var(--border)] pt-4">
                    <Tooltip content="Edit Screening Questions">
                      <button
                        type="button"
                        onClick={() => goToStepFromReview(4 as Step)}
                        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                      >
                        Screening Questions ({(form.screeningQuestions || []).length}){' '}
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </Tooltip>
                    <div className="space-y-2">
                      {(form.screeningQuestions || []).map((q, idx) => (
                        <div key={idx} className="rounded-lg border border-[var(--border)] p-3">
                          <p className="text-sm font-medium text-[var(--text)]">
                            {idx + 1}. {q.question}
                          </p>
                          <div className="mt-1 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                            <span>{q.questionType}</span>
                            {q.isRequired && (
                              <Badge variant="warning" size="sm">
                                Required
                              </Badge>
                            )}
                            {q.isDealBreaker && (
                              <Badge variant="error" size="sm">
                                Deal Breaker
                              </Badge>
                            )}
                            {q.idealAnswer && <span>Ideal: {q.idealAnswer}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Posting & applying: who sees it, how candidates apply, when
                    it goes live and expires */}
                <div className="border-t border-[var(--border)] pt-4">
                  <PreviewEditHeading
                    label="Posting & Applying"
                    tooltip="Edit Posting & Applying — jumps to the Requirements & Screening step"
                    onClick={() => goToStepFromReview(4 as Step, 'job-apply')}
                  />
                  <div className="grid gap-2 text-sm sm:grid-cols-2">
                    <p>
                      <span className="text-[var(--text-muted)]">Visibility: </span>
                      <span className="text-[var(--text)]">
                        {POSTING_VISIBILITY_LABELS[form.postingVisibility || 'PUBLIC']}
                      </span>
                    </p>
                    <p>
                      <span className="text-[var(--text-muted)]">Apply method: </span>
                      <span className="text-[var(--text)]">
                        {APPLY_METHOD_LABELS[form.applyMethod || 'IN_PLATFORM']}
                      </span>
                    </p>
                    <p>
                      <span className="text-[var(--text-muted)]">Goes live: </span>
                      <span className="text-[var(--text)]">
                        {reviewMode
                          ? `After our team's review, for ${daysLabel(reviewLiveDays)}`
                          : form.scheduledPublishAt
                            ? previewDateTime(form.scheduledPublishAt)
                            : 'As soon as you post it'}
                      </span>
                    </p>
                    {!reviewMode && form.expiresAt && (
                      <p>
                        <span className="text-[var(--text-muted)]">Expires: </span>
                        <span className="text-[var(--text)]">
                          {previewDateTime(form.expiresAt)}
                        </span>
                      </p>
                    )}
                  </div>
                  {form.applyMethod === 'EMAIL' && form.contactEmail?.trim() && (
                    <p className="mt-2 text-sm">
                      <span className="text-[var(--text-muted)]">Applications go to: </span>
                      <span className="break-all text-[var(--text)]">
                        {form.contactEmail.trim()}
                      </span>
                    </p>
                  )}
                  {form.applyMethod === 'EXTERNAL_URL' && form.externalApplyUrl && (
                    <p className="mt-2 text-sm">
                      <span className="text-[var(--text-muted)]">External Apply URL: </span>
                      <span className="text-primary break-all">{form.externalApplyUrl}</span>
                    </p>
                  )}
                </div>
              </div>
            )}
          </Card>

          {/* Navigation Buttons. On a phone the step count sits on its own
              line above them, so Back and the next action keep their room */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="outline"
              onClick={handleBack}
              disabled={step === 0}
              tooltip="Go to previous step"
            >
              <ChevronLeft className="mr-1 h-4 w-4" /> Back
            </Button>
            <span className="text-sm text-[var(--text-muted)] max-sm:order-first max-sm:basis-full max-sm:text-center">
              Step {step + 1} of {steps.length}
            </span>
            {step < 5 && editFromReview ? (
              <Button
                onClick={returnToReview}
                disabled={!canGoNext()}
                tooltip="Return to the preview"
              >
                <Eye className="mr-1.5 h-4 w-4" /> Back to preview
              </Button>
            ) : step < 5 ? (
              <Button onClick={handleNext} disabled={!canGoNext()} tooltip="Continue to next step">
                Next <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            ) : (
              <Button
                onClick={handleSubmit}
                isLoading={createMutation.isPending}
                tooltip={
                  reviewMode
                    ? "Our team checks it, then it goes live: your company isn't verified yet"
                    : 'Publish your job listing'
                }
              >
                <Briefcase className="mr-1.5 h-4 w-4" />{' '}
                {reviewMode ? 'Send for review' : 'Post Job'}
              </Button>
            )}
          </div>
          {/* Save Template Modal */}
          <Modal
            isOpen={showSaveTemplateModal}
            onClose={() => setShowSaveTemplateModal(false)}
            title="Save as Template"
          >
            <div className="space-y-4">
              <Input
                label="Template Name"
                placeholder="e.g. Senior Engineer Template"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                required
              />
              <Textarea
                label="Description (optional)"
                rows={2}
                placeholder="Brief description of this template"
                value={templateDesc}
                onChange={(e) => setTemplateDesc(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setShowSaveTemplateModal(false)}
                  tooltip="Cancel saving template"
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleSaveAsTemplate}
                  isLoading={saveTemplateMutation.isPending}
                  disabled={!templateName.trim()}
                  tooltip="Save this template for future use"
                >
                  Save Template
                </Button>
              </div>
            </div>
          </Modal>

          {/* Load Template Modal */}
          <Modal
            isOpen={showLoadTemplateModal}
            onClose={() => setShowLoadTemplateModal(false)}
            title="Load Template"
          >
            <div className="space-y-3">
              {!templatesData?.data || templatesData.data.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--text-muted)]">
                  No templates saved yet.
                </p>
              ) : (
                templatesData.data.map((tpl) => (
                  <Tooltip key={tpl.id} content={`Load the "${tpl.name}" template`}>
                    <button
                      type="button"
                      onClick={() => handleLoadTemplate(tpl.templateData)}
                      className="hover:border-primary/50 w-full cursor-pointer rounded-lg border border-[var(--border)] p-3 text-left transition-colors hover:bg-[var(--bg-secondary)]"
                    >
                      <p className="text-sm font-medium text-[var(--text)]">{tpl.name}</p>
                      {tpl.description && (
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">{tpl.description}</p>
                      )}
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        Saved {new Date(tpl.updatedAt).toLocaleDateString()}
                      </p>
                    </button>
                  </Tooltip>
                ))
              )}
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  onClick={() => setShowLoadTemplateModal(false)}
                  tooltip="Close template selector"
                >
                  Close
                </Button>
              </div>
            </div>
          </Modal>
        </div>
      </PlanGate>
    </DashboardLayout>
  );
}

/** A preview section's heading, which opens the step its fields are edited on. */
function PreviewEditHeading({
  label,
  tooltip,
  onClick,
}: {
  label: string;
  tooltip: string;
  onClick: () => void;
}) {
  return (
    <Tooltip content={tooltip}>
      <button
        type="button"
        onClick={onClick}
        className="mb-2 inline-flex items-center gap-1.5 font-medium text-[var(--text)] transition-colors hover:text-[var(--primary)]"
      >
        {label} <Pencil className="h-3.5 w-3.5" />
      </button>
    </Tooltip>
  );
}

function PreviewSection({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="min-w-[140px] text-sm text-[var(--text-muted)]">{label}:</span>
      <span className="text-sm font-medium text-[var(--text)]">{value}</span>
    </div>
  );
}
