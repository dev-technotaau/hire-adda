'use client';

import { useStageCandidate } from '@/components/jobs/use-stage-candidate';
import { Fragment, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Filter,
  Briefcase,
  Star,
  Bell,
  LayoutList,
  LayoutGrid,
  Map as MapIcon,
  X,
  Crown,
  Compass,
  ListOrdered,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMutation, useQuery } from '@tanstack/react-query';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Tooltip from '@/components/ui/Tooltip';
import SearchBar from '@/components/ui/SearchBar';
import SearchCorrectionNotice from '@/components/ui/SearchCorrectionNotice';
import CompanyNoJobsNotice from '@/components/job-search/CompanyNoJobsNotice';
import RelatedSearches from '@/components/ui/RelatedSearches';
import { useSearchReporting } from '@/hooks/use-search-reporting';
import { reportSearchFeedback, type RelevanceRating } from '@/lib/search-analytics';
import JobsRelevancePrompt from '@/components/job-search/JobsRelevancePrompt';
import {
  interstitialsAfter,
  SalaryFilterCta,
  WorkModeFilterCta,
} from '@/components/job-search/ListingInterstitials';
import KeywordSyntaxHelp from '@/components/job-search/KeywordSyntaxHelp';
import { useActionTrigger } from '@/hooks/use-action-trigger';
import PlacePicker from '@/components/search/PlacePicker';
import PlaceSearchSummary from '@/components/search/PlaceSearchSummary';
import { placeFacetBucket, placeFacetSection } from '@/components/search/PlaceFacetField';
import { placeEntriesOf, placesText } from '@/lib/places';
// AdvancedFilters is the heavy filter UI (~600 LoC + multiple chip-input
// + autocomplete dependencies). Dynamic-imported per Phase 18 of the
// master plan to slice the initial bundle on /candidate/jobs. The named
// exports (ActiveFilterTags, FilterSection, FacetBucket) stay statically
// imported — ActiveFilterTags renders above-the-fold inside the sticky
// search header, and the type imports are erased at compile time.
const AdvancedFilters = dynamic(
  () => import('@/components/ui/AdvancedFilters').then((m) => m.default),
  {
    ssr: false,
    loading: () => (
      <div className="space-y-3" aria-label="Loading filters">
        <Skeleton variant="rect" height={32} />
        <Skeleton variant="rect" height={120} />
        <Skeleton variant="rect" height={120} />
      </div>
    ),
  },
);
import {
  ActiveFilterTags,
  withOptions,
  type FilterSection,
  type FacetBucket,
} from '@/components/ui/AdvancedFilters';
import {
  publicJobsService,
  type IndustryOption,
  type JobSearchCompanyRef,
} from '@/services/public-jobs.service';
import { companyFilterSection, useEmployerChoice } from '@/components/jobs/CompanyFilterField';
import { showToast } from '@/components/ui/Toast';
import {
  useJobSearch,
  useToggleSaveJob,
  useSavedJobs,
  useApplyJob,
  useAppliedJobIds,
} from '@/hooks/use-jobs';
import { useDidYouMean } from '@/hooks/use-search';
import { analytics } from '@/lib/analytics/track';
import { useStaticSuggestions } from '@/hooks/use-suggestions';
import {
  useFieldHistory,
  useAddToFieldHistory,
  useClearFieldHistory,
} from '@/hooks/use-field-history';
import { useAuthStore } from '@/store/auth.store';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useRememberAddress } from '@/hooks/use-url-state';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { savedSearchService } from '@/services/saved-search.service';
import { candidateService } from '@/services/candidate.service';
import { confirmDialog } from '@/components/ui/dialog-service';
import { recommendationService } from '@/services/recommendation.service';

import {
  JOB_TYPE_LABELS,
  WORK_MODE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  SHIFT_TYPE_LABELS,
  COMPANY_TYPE_LABELS,
  URGENCY_LEVEL_LABELS,
  EDUCATION_LEVEL_LABELS,
  FUNCTIONAL_AREA_LABELS,
} from '@/constants/enums';

import RadiusSlider from '@/components/jobs/RadiusSlider';
import { nearText, rememberPointLabel, roundCoordinate, useNearLabel } from '@/lib/near-me';
import CompareBar from '@/components/jobs/CompareBar';
import CompareModal from '@/components/jobs/CompareModal';
import SwipeableCard from '@/components/jobs/SwipeableCard';
import CandidateJobCard from '@/components/jobs/CandidateJobCard';
import SuggestedSearchChips from '@/components/jobs/SuggestedSearchChips';
import MatchSearchFilters, { type MatchSearchValues } from '@/components/jobs/MatchSearchFilters';
import { FEATURE_KEYS } from '@/types/entitlement';
import type { SuggestedSearch } from '@/types/match';
import CandidateCompactJobCard from '@/components/jobs/CandidateCompactJobCard';
const MapView = dynamic(() => import('@/components/jobs/MapView'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center rounded-xl bg-[var(--bg-secondary)]">
      <Skeleton className="h-full w-full" />
    </div>
  ),
});
import { cn } from '@/lib/utils';
import Select from '@/components/ui/Select';
import ExperienceSelect, { type ExperienceValue } from '@/components/ui/ExperienceSelect';
import { PAGINATION, QUERY_KEYS, EXPERIENCE_BUCKETS } from '@/constants/config';
import type { JobSearchFilters, Job } from '@/types/job';
import type { ApiError } from '@/types/api';
import type { AutocompleteResult } from '@/types/search';
import type { SearchFacets } from '@/types/search';
import { usePreferredBenefits } from '@/components/benefits/use-preferred-benefits';
import { JOB_FILTER_BENEFIT_OPTIONS } from '@/lib/benefits-catalog';

/* ─────────────────────── constants ─────────────────────── */

const DATE_POSTED_OPTIONS = [
  { value: '', label: 'Any time' },
  { value: '1', label: 'Last 24h' },
  { value: '3', label: 'Last 3 days' },
  { value: '7', label: 'Last 7 days' },
  { value: '14', label: 'Last 14 days' },
  { value: '30', label: 'Last 30 days' },
] as const;

const SORT_OPTIONS = [
  { value: 'relevance', label: 'Best Match' },
  { value: 'date', label: 'Most Recent' },
  { value: 'salary', label: 'Salary: High to Low' },
  { value: 'salary_asc', label: 'Salary: Low to High' },
];

type ViewMode = 'list' | 'compact' | 'map';

/* ─────────────────────── helpers ─────────────────────── */

/** Convert a "days ago" value to an ISO date string for postedAfter. */
function daysToPostedAfter(days: string): string | undefined {
  if (!days) return undefined;
  const d = new Date();
  d.setDate(d.getDate() - Number(days));
  return d.toISOString();
}

/** Salary range bucket key → { salaryMin, salaryMax } filter values. */
const SALARY_BUCKET_MAP: Record<string, { min: string; max?: string }> = {
  '0-3L': { min: '0', max: '300000' },
  '3-6L': { min: '300000', max: '600000' },
  '6-10L': { min: '600000', max: '1000000' },
  '10-15L': { min: '1000000', max: '1500000' },
  '15-25L': { min: '1500000', max: '2500000' },
  '25-50L': { min: '2500000', max: '5000000' },
  '50L+': { min: '5000000' },
};

/** Experience range bucket key → { min, max } filter values (for sidebar). */
const EXPERIENCE_BUCKET_MAP: Record<string, { min: string; max?: string }> = Object.fromEntries(
  EXPERIENCE_BUCKETS.map((b) => [
    b.label,
    { min: String(b.min), max: b.max != null ? String(b.max) : undefined },
  ]),
);

/** Build dynamic options map from facet buckets (e.g. industry, locations). */
function facetToOptions(buckets?: FacetBucket[]): Record<string, string> {
  if (!buckets?.length) return {};
  return Object.fromEntries(buckets.map((b) => [b.key, b.key]));
}

const NOTICE_PERIOD_OPTIONS: Record<string, string> = {
  IMMEDIATE: 'Immediate',
  FIFTEEN_DAYS: '15 Days',
  ONE_MONTH: '1 Month',
  TWO_MONTHS: '2 Months',
  THREE_MONTHS: '3 Months',
  NEGOTIABLE: 'Negotiable',
};

/** Build filter sections from static config + live facets. */
function buildFilterSections(
  facets: SearchFacets,
  industries: IndustryOption[] | undefined,
  /** The candidate marked benefits of their own (D12): "My benefits" is offered */
  myBenefits = false,
): FilterSection[] {
  return [
    {
      key: 'workMode',
      label: 'Work Mode',
      type: 'multiselect' as const,
      options: WORK_MODE_LABELS,
      facets: facets.workMode,
      anyOfOnly: true,
      collapsible: true,
      defaultOpen: true,
    },
    {
      key: 'type',
      label: 'Job Type',
      type: 'multiselect' as const,
      options: JOB_TYPE_LABELS,
      facets: facets.type,
      anyOfOnly: true,
      collapsible: true,
      defaultOpen: true,
    },
    {
      key: 'experienceLevel',
      label: 'Experience Level',
      type: 'multiselect' as const,
      options: EXPERIENCE_LEVEL_LABELS,
      facets: facets.experienceLevel,
      anyOfOnly: true,
      collapsible: true,
      defaultOpen: true,
    },
    // For the candidate's career stage (STAGE-FEATURES.md, 27 Nov 2026):
    // lists from what jobs state, not from a level tag that is often a guess
    {
      key: 'fresherFriendly',
      label: 'Open to freshers',
      type: 'select' as const,
      options: { '': 'All jobs', true: 'Asking 0–1 year, or internships' },
      collapsible: true,
      defaultOpen: true,
    },
    {
      key: 'atMyLevel',
      label: 'Your level',
      type: 'select' as const,
      options: { '': 'All levels', true: 'At my level, a year either side' },
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'returners',
      label: 'Career break',
      type: 'select' as const,
      options: { '': 'All jobs', true: 'Welcome a career break' },
      collapsible: true,
      defaultOpen: false,
    },
    // H1–H3 (STAGE-FEATURES.md): walk-ins not yet over, notice and eligibility
    {
      key: 'walkInUpcoming',
      label: 'Walk-in drives',
      type: 'select' as const,
      options: { '': 'All jobs', true: 'Walk-ins not yet over' },
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'noticeMine',
      label: 'Notice period',
      type: 'select' as const,
      options: { '': 'All jobs', true: 'Takes my notice period' },
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'openToMe',
      label: 'Eligibility',
      type: 'select' as const,
      options: { '': 'All jobs', true: 'Open to my degree or batch' },
      collapsible: true,
      defaultOpen: false,
    },
    // Jobs that take applications here, not on another site (task 2.8).
    {
      key: 'easyApply',
      label: 'How to apply',
      type: 'select' as const,
      options: { '': 'Every job', true: 'Easy apply on Hire Adda' },
      collapsible: true,
      defaultOpen: true,
    },
    // What jobs offer (28 Nov 2026, D6): any of the picks, the job's own or
    // its company's; "My benefits" applies the candidate's own list (D12)
    ...(myBenefits
      ? [
          {
            key: 'benefitsMine',
            label: 'My benefits',
            type: 'select' as const,
            options: { '': 'All jobs', true: 'Offer any of my benefits' },
            collapsible: true,
            defaultOpen: true,
          },
        ]
      : []),
    {
      key: 'benefits',
      label: 'Benefits',
      type: 'multiselect' as const,
      options: JOB_FILTER_BENEFIT_OPTIONS,
      facets: facets.benefitKeys,
      anyOfOnly: true,
      collapsible: true,
      defaultOpen: false,
    },
    // Salary range buckets from ES (clickable) — falls back to manual range input
    ...(facets.salaryRange?.length
      ? [
          {
            key: 'salaryBucket',
            label: 'Salary Range',
            type: 'radio' as const,
            options: Object.fromEntries(facets.salaryRange.map((b) => [b.key, b.key])),
            facets: facets.salaryRange,
            collapsible: true,
            defaultOpen: true,
          },
        ]
      : [
          {
            key: 'salary',
            label: 'Salary Range',
            type: 'range' as const,
            rangePlaceholderMin: 'e.g. 500000',
            rangePlaceholderMax: 'e.g. 2000000',
            rangePrefix: '₹',
            collapsible: true,
            defaultOpen: false,
          },
        ]),
    // Experience range buckets from ES (clickable)
    ...(facets.experienceRange?.length
      ? [
          {
            key: 'experienceBucket',
            label: 'Experience',
            type: 'radio' as const,
            options: Object.fromEntries(facets.experienceRange.map((b) => [b.key, b.key])),
            facets: facets.experienceRange,
            collapsible: true,
            defaultOpen: false,
          },
        ]
      : []),
    {
      key: 'companyType',
      label: 'Company Type',
      type: 'multiselect' as const,
      options: COMPANY_TYPE_LABELS,
      facets: facets.companyType,
      anyOfOnly: true,
      collapsible: true,
      defaultOpen: false,
    },
    // Industry: what open jobs hold, so a second pick stays on offer. This search's
    // facets shrink to the first pick, and stand in only until the list arrives.
    {
      key: 'industry',
      label: 'Industry',
      type: 'multiselect' as const,
      options: industries?.length
        ? Object.fromEntries(industries.map((item) => [item.value, item.label]))
        : facetToOptions(facets.industry),
      facets: facets.industry,
      anyOfOnly: true,
      collapsible: true,
      defaultOpen: false,
    },
    // Location: the cities jobs are in, one per city whatever its spellings
    // (backend services/places), else the addresses as written
    // (states opening to their cities: components/search/PlaceFacetField)
    ...(facets.topPlaces?.length
      ? [placeFacetSection('locationFacet', 'Location', facets.topPlaceStates, facets.topPlaces)]
      : facets.topLocations?.length
        ? [
            {
              key: 'locationFacet',
              label: 'Location',
              type: 'radio' as const,
              options: facetToOptions(facets.topLocations),
              facets: facets.topLocations,
              collapsible: true,
              defaultOpen: false,
            },
          ]
        : []),
    {
      key: 'educationRequired',
      label: 'Education',
      type: 'multiselect' as const,
      options: EDUCATION_LEVEL_LABELS,
      facets: facets.educationRequired,
      anyOfOnly: true,
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'shiftType',
      label: 'Shift Type',
      type: 'multiselect' as const,
      options: SHIFT_TYPE_LABELS,
      facets: facets.shiftType,
      anyOfOnly: true,
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'urgencyLevel',
      label: 'Urgency',
      type: 'select' as const,
      options: URGENCY_LEVEL_LABELS,
      facets: facets.urgencyLevel,
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'functionalArea',
      label: 'Functional Area',
      type: 'multiselect' as const,
      options: FUNCTIONAL_AREA_LABELS,
      facets: facets.functionalArea,
      anyOfOnly: true,
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'isPwdFriendly',
      label: 'PwD Friendly',
      type: 'select' as const,
      options: { '': 'All', true: 'PwD Friendly Only', false: 'Not PwD Friendly' },
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'isWalkIn',
      label: 'Walk-in Interview',
      type: 'select' as const,
      options: { '': 'All', true: 'Walk-in Available', false: 'No Walk-in' },
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'visaSponsorshipAvailable',
      label: 'Visa Sponsorship',
      type: 'select' as const,
      options: { '': 'All', true: 'Visa Sponsored', false: 'No Visa Sponsorship' },
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'genderPreference',
      label: 'Gender Preference',
      type: 'select' as const,
      options: {
        '': 'All',
        ANY: 'Any Gender',
        MALE: 'Male',
        FEMALE: 'Female',
        OTHER: 'Other',
      },
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'diversityTags',
      label: 'Diversity Tags',
      type: 'multiselect' as const,
      options: facetToOptions(facets.diversityTags),
      facets: facets.diversityTags,
      anyOfOnly: true,
      collapsible: true,
      defaultOpen: false,
    },
    {
      key: 'noticePeriodPreference',
      label: 'Notice Period',
      type: 'multiselect' as const,
      options: NOTICE_PERIOD_OPTIONS,
      anyOfOnly: true,
      collapsible: true,
      defaultOpen: false,
    },
  ];
}

/** Flat filter sections (used for ActiveFilterTags). */
const FLAT_FILTER_SECTIONS: FilterSection[] = [
  {
    key: 'workMode',
    label: 'Work Mode',
    type: 'multiselect',
    options: WORK_MODE_LABELS,
    anyOfOnly: true,
  },
  {
    key: 'type',
    label: 'Job Type',
    type: 'multiselect',
    options: JOB_TYPE_LABELS,
    anyOfOnly: true,
  },
  {
    key: 'experienceLevel',
    label: 'Experience Level',
    type: 'multiselect',
    options: EXPERIENCE_LEVEL_LABELS,
    anyOfOnly: true,
  },
  {
    key: 'salaryBucket',
    label: 'Salary Range',
    type: 'radio',
    options: Object.fromEntries(Object.keys(SALARY_BUCKET_MAP).map((k) => [k, k])),
  },
  { key: 'salary', label: 'Salary Range', type: 'range', rangePrefix: '₹' },
  {
    key: 'experienceBucket',
    label: 'Experience',
    type: 'radio',
    options: Object.fromEntries(Object.keys(EXPERIENCE_BUCKET_MAP).map((k) => [k, k])),
  },
  {
    key: 'companyType',
    label: 'Company Type',
    type: 'multiselect',
    options: COMPANY_TYPE_LABELS,
    anyOfOnly: true,
  },
  { key: 'industry', label: 'Industry', type: 'multiselect', anyOfOnly: true },
  {
    key: 'educationRequired',
    label: 'Education',
    type: 'multiselect',
    options: EDUCATION_LEVEL_LABELS,
    anyOfOnly: true,
  },
  {
    key: 'shiftType',
    label: 'Shift Type',
    type: 'multiselect',
    options: SHIFT_TYPE_LABELS,
    anyOfOnly: true,
  },
  { key: 'urgencyLevel', label: 'Urgency', type: 'select', options: URGENCY_LEVEL_LABELS },
  {
    key: 'functionalArea',
    label: 'Functional Area',
    type: 'multiselect',
    options: FUNCTIONAL_AREA_LABELS,
    anyOfOnly: true,
  },
  {
    key: 'easyApply',
    label: 'How to apply',
    type: 'select',
    options: { true: 'Easy apply on Hire Adda' },
  },
  {
    key: 'benefitsMine',
    label: 'My benefits',
    type: 'select',
    options: { true: 'Offer any of my benefits' },
  },
  {
    key: 'benefits',
    label: 'Benefits',
    type: 'multiselect',
    options: JOB_FILTER_BENEFIT_OPTIONS,
    anyOfOnly: true,
  },
  {
    key: 'isPwdFriendly',
    label: 'PwD Friendly',
    type: 'select',
    options: { true: 'PwD Friendly Only', false: 'Not PwD Friendly' },
  },
  {
    key: 'isWalkIn',
    label: 'Walk-in Interview',
    type: 'select',
    options: { true: 'Walk-in Available', false: 'No Walk-in' },
  },
  {
    key: 'visaSponsorshipAvailable',
    label: 'Visa Sponsorship',
    type: 'select',
    options: { true: 'Visa Sponsored', false: 'No Visa Sponsorship' },
  },
  {
    key: 'genderPreference',
    label: 'Gender Preference',
    type: 'select',
    options: { ANY: 'Any Gender', MALE: 'Male', FEMALE: 'Female', OTHER: 'Other' },
  },
  { key: 'diversityTags', label: 'Diversity Tags', type: 'multiselect', anyOfOnly: true },
  {
    key: 'noticePeriodPreference',
    label: 'Notice Period',
    type: 'multiselect',
    options: NOTICE_PERIOD_OPTIONS,
    anyOfOnly: true,
  },
];

/* ───────────────────── URL state sync helpers ─────────────────────── */

const FILTER_URL_KEYS = [
  'keyword',
  'location',
  // The location box's picked places, aligned with `location` (lib/places.ts)
  'place',
  // A city's or state's search with the India-wide jobs too (the chip)
  'panIndia',
  'type',
  'workMode',
  'experience',
  'experienceLevel',
  'shiftType',
  'companyType',
  'urgencyLevel',
  'educationRequired',
  'functionalArea',
  'salaryMin',
  'salaryMax',
  'industry',
  'department',
  'isFeatured',
  'isWalkIn',
  'easyApply',
  // What jobs offer (28 Nov 2026)
  'benefits',
  'benefitsMine',
  // Career-stage lists (STAGE-FEATURES.md, 27 Nov 2026)
  'fresherFriendly',
  'atMyLevel',
  'returners',
  'walkInUpcoming',
  'noticeMine',
  'openToMe',
  'isPwdFriendly',
  'visaSponsorshipAvailable',
  'genderPreference',
  'diversityTags',
  'noticePeriodPreference',
  // The Company filter: a company's id (a job card's logo or name sets it too)
  'employer',
  'latitude',
  'longitude',
  'radiusKm',
  'sortBy',
  // Candidate Premium's match filters (20 Nov 2026)
  'minMatch',
  'qualifyOnly',
  'oneStep',
  'page',
] as const;

function filtersFromSearchParams(params: URLSearchParams): JobSearchFilters {
  const filters: JobSearchFilters = {
    page: '1',
    limit: String(PAGINATION.JOBS_PER_PAGE),
    sortBy: 'relevance',
  };
  for (const key of FILTER_URL_KEYS) {
    const val = params.get(key);
    if (val) (filters as Record<string, string>)[key] = val;
  }
  // Handle postedAfter from "days" shorthand
  const postedDays = params.get('postedAfter');
  if (postedDays && /^\d+$/.test(postedDays)) {
    filters.postedAfter = daysToPostedAfter(postedDays);
  } else if (postedDays) {
    filters.postedAfter = postedDays;
  }
  return filters;
}

function filtersToSearchParams(filters: JobSearchFilters, postedDays: string): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of FILTER_URL_KEYS) {
    const val = (filters as Record<string, string | undefined>)[key];
    if (
      val &&
      val !== '' &&
      !(key === 'page' && val === '1') &&
      !(key === 'sortBy' && val === 'relevance')
    ) {
      params.set(key, val);
    }
  }
  if (postedDays) params.set('postedAfter', postedDays);
  return params;
}

/* ═══════════════════════════════════════════════════════════════════════
   MAIN PAGE COMPONENT
   ═══════════════════════════════════════════════════════════════════════ */

export default function JobSearchPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  // The search lives in the address; remember it for the job page's "Back to Jobs"
  useRememberAddress();
  const { hasFeature } = useEntitlements();
  const upgrade = useUpgradeModal();
  const isPremiumCandidate = hasFeature('feature.candidate_top_visibility');

  // ── State ──
  const [filters, setFilters] = useState<JobSearchFilters>(() =>
    filtersFromSearchParams(searchParams),
  );
  const [keyword, setKeyword] = useState(
    searchParams.get('keyword') || searchParams.get('q') || '',
  );
  const [showSidebar, setShowSidebar] = useState(false);
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());
  const [showSaveSearch, setShowSaveSearch] = useState(false);
  const [saveSearchName, setSaveSearchName] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('job-search-view') as ViewMode) || 'list';
    }
    return 'list';
  });
  const [postedDays, setPostedDays] = useState(searchParams.get('postedAfter') || '');
  const [selectedJobId, setSelectedJobId] = useState<string | undefined>();
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = sessionStorage.getItem('dismissed-jobs');
        return stored ? new Set(JSON.parse(stored) as string[]) : new Set();
      } catch {
        return new Set();
      }
    }
    return new Set();
  });
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const isFirstRender = useRef(true);

  // ── Queries ──
  const { data, isLoading } = useJobSearch(filters);
  const { data: savedJobsData } = useSavedJobs(1, 200);
  const { applied: appliedJobIds, appliedElsewhere, markApplied } = useAppliedJobIds();
  const toggleSave = useToggleSaveJob();
  const applyJob = useApplyJob();
  // An anonymous profile (STAGE-FEATURES EP4): one-click apply asks first,
  // since applying shows them to the company
  const { data: anonymousState } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.ANONYMOUS,
    queryFn: () => candidateService.getAnonymous(),
    staleTime: 60_000,
  });
  const { data: didYouMeanData } = useDidYouMean(keyword, 'jobs');

  const jobs: Job[] = data?.data?.items || [];
  const pagination = data?.data;
  // Search insights: each page of results shown, and each job opened from it
  const openHandlers = useSearchReporting(
    'CANDIDATE_JOBS',
    filters as unknown as Record<string, unknown>,
    {
      ready: Boolean(data) && !isLoading,
      page: Number(filters.page) || 1,
      pageSize: Number(filters.limit) || PAGINATION.JOBS_PER_PAGE,
      total: pagination?.total ?? 0,
      query: filters.keyword,
      location: filters.location,
      correctedQuery: pagination?.search?.correctedQuery,
      relaxed: pagination?.search?.relaxed,
      personalized: pagination?.personalized,
      wordsAlone: pagination?.wordsAlone,
    },
  );
  const facets: SearchFacets = (data?.data as unknown as { facets?: SearchFacets })?.facets || {};
  const { data: industries } = useQuery({
    queryKey: ['public-job-industries'],
    queryFn: () => publicJobsService.industries(),
    staleTime: 10 * 60 * 1000,
  });

  // Candidate skills (for skill match indicators on cards) — 1 cached query, no per-card fetch
  const { data: profileData } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.PROFILE,
    queryFn: () => candidateService.getProfile(),
    staleTime: 5 * 60 * 1000, // 5 min — skills don't change often
  });
  const candidateSkills = useMemo(() => {
    const skills = profileData?.data?.skills;
    return skills?.length ? new Set(skills.map((s: string) => s.toLowerCase())) : new Set<string>();
  }, [profileData]);
  // Their years, stage and current pay, for each card's notes on the job's
  // level and pay (STAGE-FEATURES E1, F1, EP1)
  const stageCandidate = useStageCandidate();

  // Recommendations for sparse results
  const showRecommendations = !isLoading && jobs.length < 5;
  const { data: recommendedData } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.JOBS,
    queryFn: () => recommendationService.getRecommendedJobs(),
    enabled: showRecommendations,
  });
  const recommendedJobs: Job[] = showRecommendations
    ? (recommendedData?.data?.items || [])
        .filter((rj: Job) => !jobs.some((j) => j.id === rj.id))
        .slice(0, 5)
    : [];

  const saveSearchMutation = useMutation({
    mutationFn: (name: string) =>
      savedSearchService.create({
        name,
        searchType: 'JOB_SEARCH',
        filters: filters as Record<string, unknown>,
      }),
    onSuccess: () => {
      showToast.success('Search saved successfully');
      setShowSaveSearch(false);
      setSaveSearchName('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to save search');
    },
  });

  // Post-auth action triggers — when a guest bounces here from a public
  // CTA with `?action=save_search` or `?action=create_alert`, open the
  // save-search modal automatically (it doubles as the alert-create UI
  // since SavedSearch can be marked alert-on by the user). The hook
  // strips the `action` param after firing to prevent re-trigger on
  // back-button / re-render.
  useActionTrigger('save_search', () => setShowSaveSearch(true));
  useActionTrigger('create_alert', () => setShowSaveSearch(true));

  // ── Saved job IDs ──
  useEffect(() => {
    const savedItems = savedJobsData?.data?.items;
    if (savedItems && savedItems.length > 0) {
      queueMicrotask(() => setSavedJobIds(new Set(savedItems.map((j: Job) => j.id))));
    }
  }, [savedJobsData]);

  // ── Sync filters → URL (skip first render) ──
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const params = filtersToSearchParams(filters, postedDays);
    const qs = params.toString();
    const newUrl = qs ? `?${qs}` : window.location.pathname;
    router.replace(newUrl, { scroll: false });
  }, [filters, postedDays, router]);

  // ── Persist view mode ──
  useEffect(() => {
    localStorage.setItem('job-search-view', viewMode);
  }, [viewMode]);

  // ── Touch detection ──
  useEffect(() => {
    queueMicrotask(() =>
      setIsTouchDevice('ontouchstart' in window || navigator.maxTouchPoints > 0),
    );
  }, []);

  // ── Persist dismissed jobs ──
  useEffect(() => {
    if (dismissedIds.size > 0) {
      sessionStorage.setItem('dismissed-jobs', JSON.stringify([...dismissedIds]));
    }
  }, [dismissedIds]);

  // ── Derived ──
  // The Company filter: named by the search's answer, or by the company just picked
  const { company: employerCompany, remember: rememberEmployer } = useEmployerChoice(
    filters.employer,
    (data?.data as unknown as { employer?: JobSearchCompanyRef | null })?.employer,
  );
  const companySection = useMemo(
    () => companyFilterSection(filters.employer, employerCompany, rememberEmployer),
    [filters.employer, employerCompany, rememberEmployer],
  );
  // The benefits that matter to them (D12): "My benefits" in the sidebar
  const preferredBenefits = usePreferredBenefits();
  const hasMyBenefits = preferredBenefits.length > 0;
  const filterSections = useMemo(
    () => [companySection, ...buildFilterSections(facets, industries, hasMyBenefits)],
    [companySection, facets, industries, hasMyBenefits],
  );
  const flatFilterSections = useMemo(
    () => [companySection, ...withOptions(FLAT_FILTER_SECTIONS, 'industry', industries)],
    [companySection, industries],
  );

  const activeFilterCount =
    Object.entries(filters).filter(
      ([key, val]) =>
        val &&
        ![
          'page',
          'limit',
          'sortBy',
          'personalized',
          'keyword',
          'location',
          'postedAfter',
          'postedBefore',
          // The match filters show as their own chips
          'minMatch',
          'qualifyOnly',
          'oneStep',
        ].includes(key),
    ).length + (postedDays ? 1 : 0);

  const filterValues = useMemo(() => {
    // Reverse-map salaryMin/salaryMax → salaryBucket key for sidebar active state
    let salaryBucket: string | undefined;
    if (filters.salaryMin || filters.salaryMax) {
      salaryBucket = Object.entries(SALARY_BUCKET_MAP).find(
        ([, v]) => v.min === filters.salaryMin && v.max === filters.salaryMax,
      )?.[0];
    }
    // Reverse-map experience → experienceBucket key
    let experienceBucket: string | undefined;
    if (filters.experience) {
      experienceBucket = Object.entries(EXPERIENCE_BUCKET_MAP).find(([, v]) => {
        const expected = v.max ? `${v.min}-${v.max}` : `${v.min}+`;
        return expected === filters.experience;
      })?.[0];
    }
    return {
      type: filters.type,
      workMode: filters.workMode,
      experienceLevel: filters.experienceLevel,
      shiftType: filters.shiftType,
      companyType: filters.companyType,
      urgencyLevel: filters.urgencyLevel,
      educationRequired: filters.educationRequired,
      functionalArea: filters.functionalArea,
      industry: filters.industry,
      easyApply: filters.easyApply,
      benefits: filters.benefits,
      benefitsMine: filters.benefitsMine,
      fresherFriendly: filters.fresherFriendly,
      atMyLevel: filters.atMyLevel,
      returners: filters.returners,
      walkInUpcoming: filters.walkInUpcoming,
      noticeMine: filters.noticeMine,
      openToMe: filters.openToMe,
      isPwdFriendly: filters.isPwdFriendly,
      isWalkIn: filters.isWalkIn,
      visaSponsorshipAvailable: filters.visaSponsorshipAvailable,
      genderPreference: filters.genderPreference,
      diversityTags: filters.diversityTags,
      noticePeriodPreference: filters.noticePeriodPreference,
      salaryMin: filters.salaryMin,
      salaryMax: filters.salaryMax,
      salaryBucket,
      experienceBucket,
      // A place facet's pick is its id; the addresses' facet, the text
      locationFacet:
        filters.place && !filters.place.includes('|')
          ? filters.place
          : filters.location?.split('|').join(' · '),
      employer: filters.employer,
    };
  }, [filters]);

  // ── Focus sections: Recent Locations + Popular Locations ──
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { data: locationHistory } = useFieldHistory('location');
  const addLocationHistory = useAddToFieldHistory('location');
  const clearLocationHistory = useClearFieldHistory('location');
  const { suggestions: popularLocations, isLoading: isLoadingPopular } = useStaticSuggestions(
    'location',
    8,
  );

  const locationFocusSections = useMemo(() => {
    const sections: import('@/components/ui/AutoSuggest').AdditionalSuggestSection[] = [];
    const historyItems = locationHistory?.data?.history ?? [];
    if (isAuthenticated && historyItems.length > 0) {
      sections.push({
        label: 'Recent Locations',
        options: historyItems.map((h) => ({ label: h.value, value: h.value })),
        onClear: () => clearLocationHistory.mutate(),
      });
    }
    sections.push({
      label: 'Popular Locations',
      options: popularLocations.map((loc) => ({ label: loc, value: loc })),
      isLoading: isLoadingPopular,
    });
    return sections;
  }, [isAuthenticated, locationHistory, popularLocations, isLoadingPopular, clearLocationHistory]);

  const didYouMean = didYouMeanData?.data?.suggestion;
  const userLat = filters.latitude ? Number(filters.latitude) : undefined;
  const userLng = filters.longitude ? Number(filters.longitude) : undefined;

  // Sort: "Nearest First" when there's a point to measure from ("near me" or
  // the map's area); a place name alone has none
  const hasPoint = Boolean(filters.latitude && filters.longitude);
  const sortOptions = useMemo(() => {
    const base = [...SORT_OPTIONS];
    if (hasPoint) {
      base.push({ value: 'distance', label: 'Nearest First' });
    }
    return base;
  }, [hasPoint]);
  // Where "near me" measures from, for the location box ("Near Koramangala, Bengaluru")
  const nearPlace = useNearLabel(filters.latitude, filters.longitude);

  // Visible jobs (excluding dismissed)
  const visibleJobs = useMemo(
    () => (dismissedIds.size > 0 ? jobs.filter((j) => !dismissedIds.has(j.id)) : jobs),
    [jobs, dismissedIds],
  );
  const dismissedCount = jobs.length - visibleJobs.length;

  // Jobs selected for comparison
  const compareJobs = useMemo(
    () =>
      compareIds
        .map((id) => jobs.find((j) => j.id === id) || recommendedJobs.find((j) => j.id === id))
        .filter(Boolean) as Job[],
    [compareIds, jobs, recommendedJobs],
  );

  // ── Handlers ──
  const handleKeywordSearch = useCallback((query: string) => {
    setKeyword(query);
    setFilters((prev) => ({ ...prev, keyword: query || undefined, page: '1' }));
  }, []);

  const handleKeywordSelect = useCallback((item: AutocompleteResult) => {
    setKeyword(item.text);
    setFilters((prev) => ({ ...prev, keyword: item.text || undefined, page: '1' }));
  }, []);

  // A place picked in the keyword box's suggestions ("pune"): where, not what
  const handleKeywordPlace = useCallback(
    (place: string) => {
      setKeyword('');
      setFilters((prev) => ({
        ...prev,
        keyword: undefined,
        location: place,
        place: undefined,
        panIndia: undefined,
        page: '1',
      }));
      addLocationHistory.mutate(place);
    },
    [addLocationHistory],
  );

  // "Jobs at …" picked in the keyword box's suggestions: that company's jobs,
  // as the Company filter shows them; its name leaves the words
  const handleKeywordCompany = useCallback(
    (company: JobSearchCompanyRef) => {
      rememberEmployer(company);
      setKeyword('');
      setFilters((prev) => ({ ...prev, keyword: undefined, employer: company.id, page: '1' }));
    },
    [rememberEmployer],
  );

  // Candidate Premium's match filters: the set the row picked, the rest left as they are
  const handleMatchFilters = useCallback((next: MatchSearchValues) => {
    setFilters((prev) => {
      const out: JobSearchFilters = { ...prev, page: '1' };
      delete out.minMatch;
      delete out.qualifyOnly;
      delete out.oneStep;
      if (next.minMatch) out.minMatch = next.minMatch;
      if (next.qualifyOnly) out.qualifyOnly = next.qualifyOnly;
      if (next.oneStep) out.oneStep = next.oneStep;
      return out;
    });
  }, []);

  // "Searches for you": its words, and its place (instead of "near me") or Remote
  const handleSuggestedSearch = useCallback(
    (search: SuggestedSearch) => {
      setKeyword(search.q);
      setFilters((prev) => {
        const next: JobSearchFilters = { ...prev, keyword: search.q, page: '1' };
        if (search.location) {
          next.location = search.location;
          delete next.place;
          delete next.panIndia;
          delete next.latitude;
          delete next.longitude;
          delete next.radiusKm;
          if (next.sortBy === 'distance') delete next.sortBy;
        }
        if (search.remote) next.workMode = 'REMOTE';
        return next;
      });
      if (search.location) addLocationHistory.mutate(search.location);
    },
    [addLocationHistory],
  );

  // The location box (backend services/places): its entries and the picked
  // ones' place ids. A place is where to search instead of "near me"; a new
  // place search starts without the pan-India jobs
  const handleLocationChange = useCallback(
    (picked: { location?: string; place?: string }) => {
      const before = new Set(placeEntriesOf(filters.location, filters.place).map((e) => e.label));
      setFilters((prev) => {
        const next: JobSearchFilters = {
          ...prev,
          location: picked.location || undefined,
          place: picked.place || undefined,
          panIndia: undefined,
          page: '1',
        };
        if (picked.location) {
          delete next.latitude;
          delete next.longitude;
          delete next.radiusKm;
          if (next.sortBy === 'distance') delete next.sortBy;
        }
        return next;
      });
      for (const entry of placeEntriesOf(picked.location, picked.place)) {
        if (!before.has(entry.label)) addLocationHistory.mutate(entry.label);
      }
    },
    [filters.location, filters.place, addLocationHistory],
  );

  // "Hybrid" in the location box: the hybrid work mode, beside any other picked
  const handleHybrid = useCallback(() => {
    setFilters((prev) => {
      const modes = (prev.workMode ?? '').split(',').filter(Boolean);
      return modes.includes('HYBRID')
        ? prev
        : { ...prev, workMode: [...modes, 'HYBRID'].join(','), page: '1' };
    });
  }, []);

  // The results' place chips: the India-wide jobs too, or a wider or narrower place instead
  const handlePanIndia = useCallback((include: boolean) => {
    setFilters((prev) => ({ ...prev, panIndia: include ? 'true' : undefined, page: '1' }));
  }, []);
  const handlePlaceChip = useCallback((chosen: { id: string; label: string }) => {
    setFilters((prev) => ({
      ...prev,
      location: chosen.label,
      place: chosen.id,
      panIndia: undefined,
      page: '1',
    }));
  }, []);

  // "Near me": jobs within the radius of the person's point (rounded to about
  // 1 km), by distance alone. The place it's in is the radius control's label
  // (lib/near-me), not a place filter: a place and a radius together found
  // nothing beyond that place's name.
  const handleGeoLocation = useCallback((lat: string, lng: string) => {
    setFilters((prev) => {
      const next = {
        ...prev,
        latitude: lat,
        longitude: lng,
        radiusKm: prev.radiusKm || '25',
        page: '1',
      };
      delete next.location;
      delete next.place;
      delete next.panIndia;
      return next;
    });
  }, []);

  // The map's "Search this area": the same, around the map's centre, named so
  // the radius control doesn't call it the person's location
  const handleSearchArea = useCallback((lat: number, lng: number, radiusKm: number) => {
    const latitude = roundCoordinate(lat);
    const longitude = roundCoordinate(lng);
    rememberPointLabel(latitude, longitude, 'the map area');
    setFilters((prev) => {
      const next = {
        ...prev,
        latitude,
        longitude,
        radiusKm: String(Math.max(1, radiusKm)),
        page: '1',
      };
      delete next.location;
      delete next.place;
      delete next.panIndia;
      return next;
    });
  }, []);

  const handleRadiusChange = useCallback((radiusKm: string) => {
    setFilters((prev) => ({ ...prev, radiusKm, page: '1' }));
  }, []);

  const handleClearGeo = useCallback(() => {
    setFilters((prev) => {
      const next = { ...prev };
      delete next.latitude;
      delete next.longitude;
      delete next.radiusKm;
      // Nearest first needs a point
      if (next.sortBy === 'distance') delete next.sortBy;
      next.page = '1';
      return next;
    });
  }, []);

  const handleToggleCompare = useCallback((jobId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(jobId)) return prev.filter((id) => id !== jobId);
      if (prev.length >= 3) {
        showToast.error('You can compare up to 3 jobs at a time.');
        return prev;
      }
      return [...prev, jobId];
    });
  }, []);

  const handleDismissJob = useCallback((jobId: string) => {
    setDismissedIds((prev) => new Set(prev).add(jobId));
  }, []);

  const handleShowAllDismissed = useCallback(() => {
    setDismissedIds(new Set());
    sessionStorage.removeItem('dismissed-jobs');
  }, []);

  // ── Experience inline select ──
  const experienceValue = useMemo((): ExperienceValue | null => {
    if (!filters.experience) return null;
    const plus = filters.experience.match(/^(\d+)\+$/);
    if (plus) return { min: Number(plus[1]) };
    const range = filters.experience.match(/^(\d+)-(\d+)$/);
    if (range) return { min: Number(range[1]), max: Number(range[2]) };
    return null;
  }, [filters.experience]);

  const handleExperienceChange = useCallback((val: ExperienceValue | null) => {
    setFilters((prev) => ({
      ...prev,
      experience: val ? (val.max != null ? `${val.min}-${val.max}` : `${val.min}+`) : undefined,
      page: '1',
    }));
  }, []);

  const handleFilterChange = useCallback(
    (key: string, value: string | undefined) => {
      // Virtual key: salary bucket → translate to salaryMin/salaryMax
      if (key === 'salaryBucket') {
        const bucket = value ? SALARY_BUCKET_MAP[value] : undefined;
        setFilters((prev) => ({
          ...prev,
          salaryMin: bucket?.min,
          salaryMax: bucket?.max,
          page: '1',
        }));
        return;
      }
      // Virtual key: experience bucket → translate to experience range param
      if (key === 'experienceBucket') {
        const bucket = value ? EXPERIENCE_BUCKET_MAP[value] : undefined;
        setFilters((prev) => ({
          ...prev,
          experience: bucket
            ? bucket.max
              ? `${bucket.min}-${bucket.max}`
              : `${bucket.min}+`
            : undefined,
          page: '1',
        }));
        return;
      }
      // Virtual key: location facet → the location filter (a place facet's
      // pick is a place id, shown by its label)
      if (key === 'locationFacet') {
        const placeBucket = placeFacetBucket(value, facets.topPlaceStates, facets.topPlaces);
        setFilters((prev) => ({
          ...prev,
          location: placeBucket ? ((placeBucket as { label?: string }).label ?? value) : value,
          place: placeBucket ? value : undefined,
          panIndia: undefined,
          page: '1',
        }));
        return;
      }
      setFilters((prev) => ({ ...prev, [key]: value, page: '1' }));
    },
    [facets.topPlaces, facets.topPlaceStates],
  );

  const handlePageChange = (page: number) => {
    setFilters((prev) => ({ ...prev, page: String(page) }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Between the job cards (as on the public listing): a salary or work-mode
  // suggestion, applied as the filter panel would, from the top of the list
  const salaryOpen = !filters.salaryMin && !filters.salaryMax;
  const workModeOpen = !filters.workMode;
  const applyQuickFilter = useCallback((patch: Partial<JobSearchFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch, page: '1' }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // "How relevant do you find these jobs?": rates the search on screen (the
  // filters and surface the page reports it with)
  const handleRelevance = (rating: RelevanceRating) => {
    reportSearchFeedback({
      surface: 'CANDIDATE_JOBS',
      filters: filters as unknown as Record<string, unknown>,
      rating,
      query: filters.keyword,
      location: filters.location,
      resultCount: pagination?.total ?? 0,
      page: Number(filters.page) || 1,
    });
  };

  // A job card's company logo or name: only that company's jobs, as the
  // Company filter shows them, from the top of the list
  const handleCompanyFilter = useCallback(
    (company: JobSearchCompanyRef) => {
      rememberEmployer(company);
      setFilters((prev) => ({ ...prev, employer: company.id, page: '1' }));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [rememberEmployer],
  );

  const handlePageSizeChange = (size: number) => {
    setFilters((prev) => ({ ...prev, limit: String(size), page: '1' }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDatePosted = useCallback((days: string) => {
    setPostedDays(days);
    setFilters((prev) => ({
      ...prev,
      postedAfter: daysToPostedAfter(days),
      page: '1',
    }));
  }, []);

  const handleSaveJob = async (jobId: string) => {
    try {
      const res = await toggleSave.mutateAsync(jobId);
      const saved = (res as { data?: { saved?: boolean } })?.data?.saved;
      setSavedJobIds((prev) => {
        const next = new Set(prev);
        if (saved) next.add(jobId);
        else next.delete(jobId);
        return next;
      });
    } catch {
      showToast.error('Failed to save job');
    }
  };

  const handleQuickApply = async (jobId: string) => {
    if (anonymousState?.on) {
      const ok = await confirmDialog({
        title: 'Show yourself to this company?',
        message:
          'Your profile is anonymous to employers. Applying shows this company who you are: your name, profile, contact details and resume.',
        confirmLabel: 'Apply',
      });
      if (!ok) return;
    }
    analytics.track({
      name: 'job_apply_click',
      props: { jobId, origin: 'NATIVE', surface: 'card' },
    });
    try {
      await applyJob.mutateAsync({ jobId });
      analytics.track({ name: 'job_apply', props: { jobId } });
      markApplied(jobId);
      showToast.success('Application submitted successfully!');
    } catch (err) {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to apply');
    }
  };

  const clearFilters = () => {
    setFilters({
      page: '1',
      limit: String(PAGINATION.JOBS_PER_PAGE),
      sortBy: 'relevance',
    });
    setKeyword('');
    setPostedDays('');
  };

  // ── Result summary text ──
  const resultSummary = useMemo(() => {
    if (!pagination || isLoading) return '';
    const page = pagination.page;
    const limit = pagination.limit;
    const total = pagination.total;
    const from = (page - 1) * limit + 1;
    const to = Math.min(page * limit, total);
    let text = `Showing ${from.toLocaleString()}-${to.toLocaleString()} of ${total.toLocaleString()} jobs`;
    if (keyword) text += ` for "${keyword}"`;
    // The places as words, never the "|" of the address (lib/places)
    if (filters.location) text += ` in ${placesText(filters.location, filters.place)}`;
    return text;
  }, [pagination, isLoading, keyword, filters.location, filters.place]);

  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      <div className="space-y-4">
        {/* ── Header ── */}
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Find Jobs</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Discover opportunities that match your skills and career goals
          </p>
        </div>

        {/* Top-visibility upsell — hidden for Premium candidates. Shown
            here so candidates who're actively job-hunting see it on every
            session. */}
        {!isPremiumCandidate && (
          <button
            type="button"
            onClick={() => upgrade.open({ feature: 'feature.candidate_top_visibility' })}
            className="group flex w-full items-start gap-3 rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 p-4 text-left transition-colors hover:from-blue-100 hover:to-indigo-100 dark:border-blue-900/30 dark:from-blue-900/20 dark:to-indigo-900/20"
          >
            <div className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-blue-600 text-white shadow">
              <Crown className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <p className="font-semibold text-[var(--text)]">
                Get matched first with Candidate Premium
              </p>
              <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                Boosted profiles get 4× more recruiter views. Includes the Match Coach on every job,
                instant alerts for strong matches, search by match, Verified Badge, the Premium
                Resume Builder (all 15 templates), 7-day Profile Boost, recruiter contact when
                shortlisted and Call or WhatsApp HR — ₹199/month.
              </p>
            </div>
            <span className="hidden items-center gap-1 self-center rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-colors group-hover:bg-blue-700 sm:inline-flex">
              <Crown className="h-4 w-4" /> Upgrade
            </span>
          </button>
        )}
        {upgrade.modal}

        {/* ── Search Bar ── */}
        <Card>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="flex-1">
              <SearchBar
                placeholder="Job title, skills, or company..."
                searchType="jobs"
                defaultValue={keyword}
                onSearch={handleKeywordSearch}
                onSelect={handleKeywordSelect}
                onLocationSelect={handleKeywordPlace}
                onCompanySelect={handleKeywordCompany}
                size="lg"
                fullWidth
                // Operator syntax (`+react -php "remote work"`) while the field
                // is empty; the clear (×) button takes its place once there's text
                trailing={<KeywordSyntaxHelp />}
              />
            </div>
            <ExperienceSelect
              value={experienceValue}
              onChange={handleExperienceChange}
              size="lg"
              className="w-full shrink-0 sm:w-40"
            />
            <div className="flex-1 sm:max-w-xs">
              <PlacePicker
                scope="jobs"
                placeholder={hasPoint ? nearText(nearPlace) : 'City, state, pincode or remote'}
                location={filters.location}
                place={filters.place}
                onChange={handleLocationChange}
                onHybrid={handleHybrid}
                inputSize="lg"
                focusSections={locationFocusSections}
              />
            </div>
          </div>

          {/* Boolean search tip + geo radius */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="hidden items-center gap-1.5 text-[10px] text-[var(--text-muted)] sm:flex">
              <span>Pro tip:</span>
              <span className="rounded bg-[var(--bg-secondary)] px-1 py-0.5 font-mono">AND</span>
              <span className="rounded bg-[var(--bg-secondary)] px-1 py-0.5 font-mono">OR</span>
              <span className="rounded bg-[var(--bg-secondary)] px-1 py-0.5 font-mono">NOT</span>
              <span>operators supported</span>
            </div>
            <RadiusSlider
              latitude={filters.latitude}
              longitude={filters.longitude}
              radiusKm={filters.radiusKm}
              onLocationChange={handleGeoLocation}
              onRadiusChange={handleRadiusChange}
              onClear={handleClearGeo}
            />
          </div>

          {/* The words name a company with none open: "… has no open jobs right now" */}
          <CompanyNoJobsNotice company={data?.data?.namedCompany} className="mt-3" />
          {/* "Showing results for…", loosened words, or "Did you mean" */}
          <SearchCorrectionNotice
            correction={data?.data?.search}
            didYouMean={didYouMean}
            query={filters.keyword ?? keyword}
            onSearch={handleKeywordSearch}
            noun="jobs"
            className="mt-3"
          />
          {/* Where was searched, and the pan-India, wider and narrower place chips */}
          <PlaceSearchSummary
            summary={data?.data?.places}
            total={data?.data?.total}
            noun="jobs"
            onPanIndia={handlePanIndia}
            onWiden={handlePlaceChip}
            onNarrow={handlePlaceChip}
            className="mt-3"
          />
          <RelatedSearches
            items={data?.data?.related}
            onSearch={handleKeywordSearch}
            className="mt-3"
          />
          {/* Before any words: searches from their profile and recent searches */}
          {!filters.keyword && (
            <SuggestedSearchChips onPick={handleSuggestedSearch} className="mt-3" />
          )}
        </Card>

        {/* ── Date Posted Pills ── */}
        <div className="flex flex-wrap items-center gap-2">
          {DATE_POSTED_OPTIONS.map((opt) => (
            <Tooltip key={opt.value} content={`Filter jobs posted ${opt.label.toLowerCase()}`}>
              <button
                type="button"
                onClick={() => handleDatePosted(opt.value)}
                className={cn(
                  'cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium transition-colors',
                  postedDays === opt.value
                    ? 'bg-primary text-white shadow-sm'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]',
                )}
              >
                {opt.label}
              </button>
            </Tooltip>
          ))}
        </div>

        {/* ── Match filters (Candidate Premium) ── */}
        <MatchSearchFilters
          premium={hasFeature(FEATURE_KEYS.CANDIDATE_SEARCH_FILTERS)}
          values={{
            minMatch: filters.minMatch,
            qualifyOnly: filters.qualifyOnly,
            oneStep: filters.oneStep,
          }}
          onChange={handleMatchFilters}
          window={
            (data?.data as unknown as { matchFiltered?: { window: number; searched: number } })
              ?.matchFiltered
          }
        />

        {/* ── Active Filter Tags ── */}
        <ActiveFilterTags
          sections={flatFilterSections}
          values={filterValues}
          onChange={handleFilterChange}
          onClear={clearFilters}
        />

        {/* ── Main Layout: Sidebar + Results ── */}
        <div className="flex gap-6">
          {/* Sidebar (desktop) */}
          <aside className="hidden w-[280px] shrink-0 lg:block">
            <AdvancedFilters
              sections={filterSections}
              values={filterValues}
              onChange={handleFilterChange}
              onClear={clearFilters}
              activeCount={activeFilterCount}
              isOpen
              layout="sidebar"
              title="Filters"
            />
          </aside>

          {/* Results Column */}
          <div className="min-w-0 flex-1 space-y-4">
            {/* ── Toolbar: Filters (mobile) + Summary + Sort + View Toggle ── */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                {/* Mobile filter toggle */}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowSidebar(true)}
                  className="relative lg:hidden"
                  tooltip="Open filter panel"
                >
                  <Filter className="mr-1.5 h-4 w-4" />
                  Filters
                  {activeFilterCount > 0 && (
                    <span className="bg-primary ml-1.5 flex h-5 w-5 items-center justify-center rounded-full text-xs text-white">
                      {activeFilterCount}
                    </span>
                  )}
                </Button>

                {/* Save search / Create alert */}
                {activeFilterCount > 0 && (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowSaveSearch(true)}
                      tooltip="Save this search for later"
                    >
                      <Star className="mr-1.5 h-4 w-4" />
                      <span className="hidden sm:inline">Save Search</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        try {
                          const name = keyword || 'Job Alert';
                          await candidateService.createJobAlert({
                            name,
                            filters: filters as Record<string, unknown>,
                            frequency: 'DAILY',
                          });
                          showToast.success(
                            "Job alert created! You'll be notified of new matches.",
                          );
                        } catch (err) {
                          const error = err as unknown as ApiError;
                          showToast.error(error.message || 'Failed to create alert');
                        }
                      }}
                      tooltip="Create a job alert for this search"
                    >
                      <Bell className="mr-1.5 h-4 w-4" />
                      <span className="hidden sm:inline">Create Alert</span>
                    </Button>
                  </>
                )}

                {/* Result summary */}
                {resultSummary && (
                  <span className="hidden text-sm text-[var(--text-muted)] xl:inline">
                    {resultSummary}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* View toggle */}
                <div className="flex rounded-lg border border-[var(--border)] bg-white p-0.5">
                  <Tooltip content="List view">
                    <button
                      type="button"
                      onClick={() => setViewMode('list')}
                      aria-label="List view"
                      className={cn(
                        'cursor-pointer rounded-md p-1.5 transition-colors',
                        viewMode === 'list'
                          ? 'bg-primary text-white'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]',
                      )}
                    >
                      <LayoutList className="h-4 w-4" />
                    </button>
                  </Tooltip>
                  <Tooltip content="Compact view">
                    <button
                      type="button"
                      onClick={() => setViewMode('compact')}
                      aria-label="Compact view"
                      className={cn(
                        'cursor-pointer rounded-md p-1.5 transition-colors',
                        viewMode === 'compact'
                          ? 'bg-primary text-white'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]',
                      )}
                    >
                      <LayoutGrid className="h-4 w-4" />
                    </button>
                  </Tooltip>
                  <Tooltip content="Map view">
                    <button
                      type="button"
                      onClick={() => setViewMode('map')}
                      aria-label="Map view"
                      className={cn(
                        'cursor-pointer rounded-md p-1.5 transition-colors',
                        viewMode === 'map'
                          ? 'bg-primary text-white'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]',
                      )}
                    >
                      <MapIcon className="h-4 w-4" />
                    </button>
                  </Tooltip>
                </div>

                {/* Sort */}
                <Select
                  options={sortOptions}
                  value={filters.sortBy || 'relevance'}
                  onChange={(v) => handleFilterChange('sortBy', v)}
                />
              </div>
            </div>

            {/* Personal ranking: on for the best-match order, and theirs to turn off */}
            {(filters.sortBy || 'relevance') === 'relevance' &&
              (data?.data?.personalized || filters.personalized === 'false') && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
                  <ListOrdered className="text-primary h-3.5 w-3.5" aria-hidden />
                  {data?.data?.personalized ? (
                    <>
                      <span>
                        Best matches ranked for your profile: your skills, places and experience
                        first.
                      </span>
                      <button
                        type="button"
                        onClick={() => handleFilterChange('personalized', 'false')}
                        className="text-primary font-medium hover:underline"
                      >
                        Show without
                      </button>
                    </>
                  ) : (
                    <>
                      <span>Best matches without your profile.</span>
                      <button
                        type="button"
                        onClick={() => handleFilterChange('personalized', '')}
                        className="text-primary font-medium hover:underline"
                      >
                        Rank for my profile
                      </button>
                    </>
                  )}
                </div>
              )}

            {/* Result summary (mobile) */}
            {resultSummary && (
              <p className="text-sm text-[var(--text-muted)] xl:hidden">{resultSummary}</p>
            )}

            {/* ── Save Search Dialog ── */}
            {showSaveSearch && (
              <Card>
                <div className="flex items-end gap-3">
                  <div className="flex-1">
                    <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                      Save this search
                    </label>
                    <input
                      type="text"
                      placeholder="Name your search, e.g. 'React jobs in Mumbai'"
                      value={saveSearchName}
                      onChange={(e) => setSaveSearchName(e.target.value)}
                      className="focus:border-primary focus:ring-primary/20 h-10 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:ring-2 focus:outline-none"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && saveSearchName.trim()) {
                          saveSearchMutation.mutate(saveSearchName.trim());
                        }
                      }}
                    />
                  </div>
                  <Button
                    onClick={() => saveSearchMutation.mutate(saveSearchName.trim())}
                    disabled={!saveSearchName.trim()}
                    isLoading={saveSearchMutation.isPending}
                    size="sm"
                    tooltip="Save this search"
                  >
                    Save
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setShowSaveSearch(false);
                      setSaveSearchName('');
                    }}
                    tooltip="Cancel saving"
                  >
                    Cancel
                  </Button>
                </div>
              </Card>
            )}

            {/* ── Map View ── */}
            {viewMode === 'map' && (
              <div className="space-y-3">
                {/* Desktop: side list + map */}
                <div className="hidden h-[calc(100dvh-320px)] min-h-[400px] gap-4 lg:flex">
                  <div
                    data-lenis-prevent
                    className="w-[340px] shrink-0 space-y-2 overflow-y-auto pr-1"
                  >
                    {jobs.map((job) => (
                      <div
                        key={job.id}
                        onClick={() => setSelectedJobId(job.id)}
                        className={cn(
                          'cursor-pointer rounded-xl transition-all',
                          selectedJobId === job.id && 'ring-primary ring-2',
                        )}
                      >
                        <CandidateCompactJobCard
                          job={job}
                          onCompanyFilter={handleCompanyFilter}
                          candidateSkills={candidateSkills}
                          stageCandidate={stageCandidate}
                          userLat={userLat}
                          userLng={userLng}
                          isSaved={savedJobIds.has(job.id)}
                          isApplied={appliedJobIds.has(job.id)}
                          appliedOnSite={appliedElsewhere.has(job.id)}
                          onSave={() => handleSaveJob(job.id)}
                          isSaving={toggleSave.isPending && toggleSave.variables === job.id}
                        />
                      </div>
                    ))}
                    {jobs.length === 0 && !isLoading && (
                      <p className="py-8 text-center text-sm text-[var(--text-muted)]">
                        No jobs with location data
                      </p>
                    )}
                  </div>
                  <div className="relative flex-1 overflow-hidden rounded-xl">
                    <MapView
                      jobs={jobs}
                      selectedJobId={selectedJobId}
                      savedJobIds={savedJobIds}
                      onSaveJob={handleSaveJob}
                      onSelectJob={setSelectedJobId}
                      onSearchArea={handleSearchArea}
                      userLat={userLat}
                      userLng={userLng}
                      radiusKm={filters.radiusKm ? Number(filters.radiusKm) : undefined}
                    />
                  </div>
                </div>
                {/* Mobile: full map + bottom sheet */}
                <div className="relative h-[calc(100dvh-260px)] min-h-[350px] overflow-hidden rounded-xl lg:hidden">
                  <MapView
                    jobs={jobs}
                    selectedJobId={selectedJobId}
                    savedJobIds={savedJobIds}
                    onSaveJob={handleSaveJob}
                    onSelectJob={setSelectedJobId}
                    onSearchArea={handleSearchArea}
                    userLat={userLat}
                    userLng={userLng}
                    radiusKm={filters.radiusKm ? Number(filters.radiusKm) : undefined}
                  />
                  <div
                    data-lenis-prevent
                    className="absolute right-0 bottom-0 left-0 max-h-[40dvh] space-y-2 overflow-y-auto rounded-t-2xl bg-white p-3 shadow-xl"
                  >
                    {jobs.slice(0, 5).map((job) => (
                      <div
                        key={job.id}
                        onClick={() => setSelectedJobId(job.id)}
                        className="cursor-pointer"
                      >
                        <CandidateCompactJobCard
                          job={job}
                          onCompanyFilter={handleCompanyFilter}
                          candidateSkills={candidateSkills}
                          stageCandidate={stageCandidate}
                          userLat={userLat}
                          userLng={userLng}
                          isSaved={savedJobIds.has(job.id)}
                          isApplied={appliedJobIds.has(job.id)}
                          appliedOnSite={appliedElsewhere.has(job.id)}
                          onSave={() => handleSaveJob(job.id)}
                          isSaving={toggleSave.isPending && toggleSave.variables === job.id}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ── Job Results (list/compact) ── */}
            {viewMode !== 'map' && (
              <>
                <div className="space-y-3">
                  {isLoading ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <Card key={i}>
                        <Skeleton variant="card" />
                      </Card>
                    ))
                  ) : visibleJobs.length > 0 ? (
                    visibleJobs.map((job, index) => {
                      const card =
                        viewMode === 'compact' ? (
                          <CandidateCompactJobCard
                            key={job.id}
                            job={job}
                            onCompanyFilter={handleCompanyFilter}
                            searchKeyword={keyword}
                            candidateSkills={candidateSkills}
                            stageCandidate={stageCandidate}
                            userLat={userLat}
                            userLng={userLng}
                            isSaved={savedJobIds.has(job.id)}
                            isApplied={appliedJobIds.has(job.id)}
                            appliedOnSite={appliedElsewhere.has(job.id)}
                            onSave={() => handleSaveJob(job.id)}
                            isSaving={toggleSave.isPending && toggleSave.variables === job.id}
                            isComparing={compareIds.includes(job.id)}
                            onToggleCompare={() => handleToggleCompare(job.id)}
                          />
                        ) : (
                          <CandidateJobCard
                            key={job.id}
                            job={job}
                            onCompanyFilter={handleCompanyFilter}
                            searchKeyword={keyword}
                            candidateSkills={candidateSkills}
                            stageCandidate={stageCandidate}
                            userLat={userLat}
                            userLng={userLng}
                            isSaved={savedJobIds.has(job.id)}
                            onSave={() => handleSaveJob(job.id)}
                            isSaving={toggleSave.isPending && toggleSave.variables === job.id}
                            isApplied={appliedJobIds.has(job.id)}
                            appliedOnSite={appliedElsewhere.has(job.id)}
                            onQuickApply={() => handleQuickApply(job.id)}
                            isApplying={applyJob.isPending && applyJob.variables?.jobId === job.id}
                            isComparing={compareIds.includes(job.id)}
                            onToggleCompare={() => handleToggleCompare(job.id)}
                          />
                        );
                      const after = interstitialsAfter(index + 1, visibleJobs.length, {
                        salary: salaryOpen,
                        workMode: workModeOpen,
                      });
                      return (
                        <Fragment key={job.id}>
                          {isTouchDevice ? (
                            <div {...openHandlers(job.id, index)}>
                              <SwipeableCard
                                onSave={() => handleSaveJob(job.id)}
                                onDismiss={() => handleDismissJob(job.id)}
                              >
                                {card}
                              </SwipeableCard>
                            </div>
                          ) : (
                            <div {...openHandlers(job.id, index)}>{card}</div>
                          )}
                          {/* The salary or work-mode suggestion, or the relevance
                              question, as on the public listing */}
                          {after.map((slot) => (
                            <div key={slot} className="empty:hidden">
                              {slot === 'salary' ? (
                                <SalaryFilterCta
                                  onPick={(salaryMin) =>
                                    applyQuickFilter({ salaryMin, salaryMax: undefined })
                                  }
                                />
                              ) : slot === 'work-mode' ? (
                                <WorkModeFilterCta
                                  onPick={(workMode) => applyQuickFilter({ workMode })}
                                />
                              ) : (
                                <JobsRelevancePrompt onAnswer={handleRelevance} />
                              )}
                            </div>
                          ))}
                        </Fragment>
                      );
                    })
                  ) : (
                    <EmptyState
                      icon={Briefcase}
                      title="No jobs found"
                      description="Try adjusting your search or filters to find more jobs."
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={clearFilters}
                          tooltip="Reset all filters"
                        >
                          Clear Filters
                        </Button>
                      }
                    />
                  )}

                  {/* Dismissed jobs notice */}
                  {dismissedCount > 0 && (
                    <div className="mt-2 text-center">
                      <Tooltip content="Show all dismissed jobs">
                        <button
                          type="button"
                          onClick={handleShowAllDismissed}
                          className="hover:text-primary cursor-pointer text-xs text-[var(--text-muted)] transition-colors"
                        >
                          {dismissedCount} job{dismissedCount > 1 ? 's' : ''} hidden &mdash; Show
                          all
                        </button>
                      </Tooltip>
                    </div>
                  )}
                </div>

                {/* ── Recommendations for sparse results ── */}
                {recommendedJobs.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 pt-4">
                      <Compass className="text-primary h-4 w-4" />
                      <h3 className="text-sm font-semibold text-[var(--text)]">
                        Recommended for You
                      </h3>
                    </div>
                    {recommendedJobs.map((job) =>
                      viewMode === 'compact' ? (
                        <CandidateCompactJobCard
                          key={job.id}
                          job={job}
                          onCompanyFilter={handleCompanyFilter}
                          candidateSkills={candidateSkills}
                          stageCandidate={stageCandidate}
                          userLat={userLat}
                          userLng={userLng}
                          isSaved={savedJobIds.has(job.id)}
                          isApplied={appliedJobIds.has(job.id)}
                          appliedOnSite={appliedElsewhere.has(job.id)}
                          applySurface="recommendation"
                          onSave={() => handleSaveJob(job.id)}
                          isSaving={toggleSave.isPending && toggleSave.variables === job.id}
                          isComparing={compareIds.includes(job.id)}
                          onToggleCompare={() => handleToggleCompare(job.id)}
                        />
                      ) : (
                        <CandidateJobCard
                          key={job.id}
                          job={job}
                          onCompanyFilter={handleCompanyFilter}
                          candidateSkills={candidateSkills}
                          stageCandidate={stageCandidate}
                          userLat={userLat}
                          userLng={userLng}
                          isSaved={savedJobIds.has(job.id)}
                          isApplied={appliedJobIds.has(job.id)}
                          appliedOnSite={appliedElsewhere.has(job.id)}
                          applySurface="recommendation"
                          onSave={() => handleSaveJob(job.id)}
                          isSaving={toggleSave.isPending && toggleSave.variables === job.id}
                          onQuickApply={() => handleQuickApply(job.id)}
                          isApplying={applyJob.isPending && applyJob.variables?.jobId === job.id}
                          isComparing={compareIds.includes(job.id)}
                          onToggleCompare={() => handleToggleCompare(job.id)}
                        />
                      ),
                    )}
                  </div>
                )}

                {/* ── Pagination ── */}
                {pagination && pagination.total > 0 && (
                  <Pagination
                    currentPage={pagination.page}
                    totalPages={pagination.totalPages}
                    onPageChange={handlePageChange}
                    totalItems={pagination.total}
                    pageSize={pagination.limit}
                    onPageSizeChange={handlePageSizeChange}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* ── Mobile Filter Drawer ── */}
      {showSidebar && (
        <div className="fixed inset-0 z-50 lg:hidden">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setShowSidebar(false)}
            aria-hidden="true"
          />
          {/* Drawer */}
          <div
            data-lenis-prevent
            className="absolute inset-y-0 left-0 w-[320px] max-w-[85vw] overflow-y-auto bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
              <h3 className="text-sm font-semibold text-[var(--text)]">Filters</h3>
              <Tooltip content="Close filters">
                <button
                  type="button"
                  onClick={() => setShowSidebar(false)}
                  className="cursor-pointer rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]"
                >
                  <X className="h-5 w-5" />
                </button>
              </Tooltip>
            </div>
            <AdvancedFilters
              sections={filterSections}
              values={filterValues}
              onChange={handleFilterChange}
              onClear={clearFilters}
              activeCount={activeFilterCount}
              isOpen
              layout="sidebar"
              title="Filters"
              className="rounded-none border-0"
            />
            <div className="sticky bottom-0 border-t border-[var(--border)] bg-white p-4">
              <Button
                className="w-full"
                onClick={() => setShowSidebar(false)}
                tooltip="Apply filters and show results"
              >
                Show Results {pagination ? `(${pagination.total.toLocaleString()})` : ''}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ── Compare Bar (sticky bottom) ── */}
      <CompareBar
        jobs={compareJobs}
        onRemove={(id) => setCompareIds((prev) => prev.filter((x) => x !== id))}
        onClear={() => setCompareIds([])}
        onCompare={() => setShowCompare(true)}
      />

      {/* ── Compare Modal ── */}
      <CompareModal
        isOpen={showCompare}
        onClose={() => setShowCompare(false)}
        jobs={compareJobs}
        onRemove={(id) => {
          setCompareIds((prev) => prev.filter((x) => x !== id));
          if (compareJobs.length <= 1) setShowCompare(false);
        }}
      />
    </DashboardLayout>
  );
}
