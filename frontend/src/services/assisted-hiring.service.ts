import api from '@/lib/api';
import { payloadForm } from '@/services/ticket.service';
import type { SuperAdminCompanyOption } from '@/services/super-admin-jobs.service';
import type {
  AssistedHiringLevel,
  CtcBandKey,
  EmploymentType,
  HiringTimeline,
  ProfileRule,
  WorkMode,
} from '@/constants/assisted-hiring-roles';

/**
 * Assisted Hiring: the employer's side (/api/v1/assisted-hiring) and Hire
 * Adda's team (/api/v1/super-admin/assisted-hiring). Bodies with free text
 * go as one multipart `payload` field (backend middleware/multipart-json);
 * CVs and the call's calendar file come back as files.
 */

export type AssistedHiringStatus =
  | 'PENDING'
  | 'CALL_SCHEDULED'
  | 'IN_PROGRESS'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'CANCELLED';

export type AssistedProfileFeedback = 'INTERESTED' | 'NOT_A_FIT' | 'HIRED';
export type AssistedCallOutcome = 'HELD' | 'NO_SHOW';
export type AssistedActor = 'EMPLOYER' | 'STAFF' | 'SYSTEM';
export type AssistedSource = 'ORDER' | 'MANUAL';
export type AssistedCvSource = 'UPLOAD' | 'LIBRARY' | 'CANDIDATE' | 'LINK' | null;

interface BackendEnvelope<T> {
  status?: string;
  data: T;
}

const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' } };
const enc = encodeURIComponent;

// ── Roles (27 Nov 2026: a request hires for one or more) ──────────────

/** A role as both sides read it: what was sold, its brief, how far it is */
export interface AssistedRole {
  id: string;
  position: number;
  title: string;
  vacancies: number;
  level: AssistedHiringLevel | null;
  levelLabel: string | null;
  ctcBand: CtcBandKey | null;
  ctcBandLabel: string | null;
  /** The candidates the offer promised for it */
  profilesCommitted: number;
  brief: {
    requirementText: string;
    mustHaveSkills: string[];
    niceToHaveSkills: string[];
    education: string | null;
    experienceMin: number | null;
    experienceMax: number | null;
    locations: string[];
    workMode: WorkMode | null;
    employmentType: EmploymentType | null;
    noticePeriod: string | null;
    /** Lakh a year */
    ctcMin: number | null;
    ctcMax: number | null;
    joinBy: string | null;
    notes: string | null;
    submittedAt: string | null;
  };
  more: { requestedAt: string | null; note: string | null; fulfilledAt: string | null };
  progress: {
    delivered: number;
    /** On the shortlist, not delivered yet */
    waiting: number;
    committed: number;
    /** The most it may hold, delivered or not */
    cap: number;
    /** Its promised candidates are delivered and no ask for more is open */
    fulfilled: boolean;
    moreOpen: boolean;
    /** Delivered candidates the employer marked hired */
    hired: number;
  };
  jobPost: { id: string; title: string; status: string; slug: string | null } | null;
}

/** What the employer (or the team) writes about a role */
export interface RoleBriefInput {
  title?: string | null;
  requirementText?: string | null;
  mustHaveSkills?: string[];
  niceToHaveSkills?: string[];
  education?: string | null;
  experienceMin?: number | null;
  experienceMax?: number | null;
  locations?: string[];
  workMode?: WorkMode | null;
  employmentType?: EmploymentType | null;
  noticePeriod?: string | null;
  ctcMin?: number | null;
  ctcMax?: number | null;
  /** A calendar day, "2026-12-15" */
  joinBy?: string | null;
  notes?: string | null;
}

/** What only the team sets on a role (what was sold) */
export interface RoleTermsInput {
  vacancies?: number;
  level?: AssistedHiringLevel | null;
  ctcBand?: CtcBandKey | null;
  profilesCommitted?: number;
}

/** A new role (the team adds one, or opens a request with its roles) */
export type NewRoleInput = RoleBriefInput & RoleTermsInput & { title: string; vacancies: number };

// ── The employer ──────────────────────────────────────────────────────

/** A request as a card (lists, the dashboard, the sidebar). */
export interface AssistedSummary {
  id: string;
  reference: string | null;
  status: AssistedHiringStatus;
  roleTitle: string | null;
  source: AssistedSource;
  createdAt: string;
  expiresAt: string | null;
  expired: boolean;
  callScheduledAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  deliveredCount: number;
  briefSubmitted: boolean;
  specialist: { name: string } | null;
  /** Its roles (27 Nov 2026; a request from before roles reads as one) */
  roles?: Array<{ title: string | null; vacancies: number }>;
  rolesCount?: number;
  vacancies?: number;
  profilesCommitted?: number;
}

export interface AssistedEmployerSummary {
  hasAny: boolean;
  total: number;
  active: AssistedSummary | null;
}

export interface AssistedCall {
  at: string;
  durationMinutes: number | null;
  meetingLink: string | null;
  outcome: AssistedCallOutcome | null;
  heldAt: string | null;
}

export interface AssistedEvent {
  id: string;
  action: string;
  actor: AssistedActor;
  actorName: string;
  /** Written by the signed-in employer (their own messages) */
  mine?: boolean;
  /** Staff view: the employer sees it */
  visibleToEmployer?: boolean;
  body: string | null;
  data: Record<string, unknown> | null;
  createdAt: string;
}

export interface AssistedEmployerProfile {
  id: string;
  /** The role it was delivered for (27 Nov 2026) */
  roleId: string | null;
  candidateName: string;
  candidateHeadline: string | null;
  candidateExperience: string | null;
  candidateLocation: string | null;
  candidateSkills: string[];
  /** Highest qualification */
  qualification: string | null;
  currentCompany: string | null;
  currentCtc: string | null;
  expectedCtc: string | null;
  noticePeriod: string | null;
  candidateEmail: string | null;
  candidatePhone: string | null;
  notes: string | null;
  /** A Hire Adda candidate: the profile opens in the CV database, contacts unlocked */
  candidateUserId: string | null;
  /** Hire Adda's own candidate, or one sourced outside it */
  origin: 'HIRE_ADDA' | 'EXTERNAL';
  /** What Hire Adda did with them before putting them forward, in words */
  screening: string[];
  cvAvailable: boolean;
  /** An https link to a CV held elsewhere (older profiles) */
  cvLink: string | null;
  deliveredAt: string;
  deliveryBatch: number | null;
  employerStatus: AssistedProfileFeedback | null;
  employerNote: string | null;
  employerStatusAt: string | null;
}

export interface AssistedEmployerRequest {
  id: string;
  reference: string | null;
  status: AssistedHiringStatus;
  source: AssistedSource;
  company: { id: string; name: string } | null;
  roleTitle: string;
  requirementText: string;
  preferredSkills: string[];
  preferredLocation: string | null;
  budgetRange: string | null;
  noticePeriod: string | null;
  contactEmail: string;
  contactPhone: string | null;
  requirementSubmittedAt: string | null;
  preferredCallTimes: string[];
  callPreferenceNote: string | null;
  call: AssistedCall | null;
  createdAt: string;
  startedAt: string;
  expiresAt: string | null;
  expired: boolean;
  claimedAt: string | null;
  sourcingStartedAt: string | null;
  deliveredAt: string | null;
  deliveryCount: number;
  moreRequestedAt: string | null;
  moreRequestNote: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  hireConfirmedAt: string | null;
  employerRating: number | null;
  employerFeedback: string | null;
  ratedAt: string | null;
  specialist: { name: string; email: string } | null;
  order: { id: string; receiptNumber: string; paidAt: string | null } | null;
  jobPost: { id: string; title: string; status: string; slug: string | null } | null;
  /** The quote it was bought on (27 Nov 2026) */
  quoteRequestId: string | null;
  /**
   * What they told us on that quote besides the roles (30 Nov 2026); the
   * note only for whoever could open the quote
   */
  fromQuote?: { hiringTimeline: HiringTimeline | null; note: string | null } | null;
  roles: AssistedRole[];
  totals: {
    roles: number;
    vacancies: number;
    profilesCommitted: number;
    delivered: number;
    /** Every role has its promised candidates */
    fulfilled: boolean;
  };
  profiles: AssistedEmployerProfile[];
  events: AssistedEvent[];
  can: {
    editBrief: boolean;
    callPreferences: boolean;
    message: boolean;
    requestMore: boolean;
    close: boolean;
    rate: boolean;
    feedback: boolean;
    /** Something is delivered: the CSV and the CVs' ZIP */
    export: boolean;
    /** Per role: its brief, and an ask for more */
    roles: Record<
      string,
      {
        editBrief: boolean;
        requestMore: boolean;
        /** Its name too (an unnamed role, or one bought on the old plan) */
        rename?: boolean;
      }
    >;
  };
}

export interface RequirementInput {
  roleTitle?: string | null;
  requirementText?: string | null;
  preferredSkills?: string[];
  preferredLocation?: string | null;
  budgetRange?: string | null;
  noticePeriod?: string | null;
  contactPhone?: string | null;
}

// ── Hire Adda's team ──────────────────────────────────────────────────

export interface AssistedSla {
  open: boolean;
  overdue: boolean;
  dueSoon: boolean;
  unclaimedTooLong: boolean;
  callNotBooked: boolean;
  hoursLeft: number | null;
}

export type AssistedQueueView =
  | 'open'
  | 'mine'
  | 'unclaimed'
  | 'overdue'
  | 'due_soon'
  | 'closed'
  | 'all';
export type AssistedQueueSort = 'priority' | 'newest' | 'oldest' | 'expiry';

export interface AssistedQueueItem {
  id: string;
  reference: string | null;
  status: AssistedHiringStatus;
  source: AssistedSource;
  roleTitle: string | null;
  requirementSnippet: string | null;
  briefSubmitted: boolean;
  preferredLocation: string | null;
  budgetRange: string | null;
  company: { id: string; name: string; logo: string | null; verified: boolean } | null;
  employer: { id: string; name: string; email: string };
  assignee: { id: string; name: string } | null;
  createdAt: string;
  expiresAt: string | null;
  callScheduledAt: string | null;
  deliveredAt: string | null;
  moreRequestedAt: string | null;
  matchedCount: number;
  deliveredCount: number;
  /** Its roles (27 Nov 2026) */
  rolesCount?: number;
  vacancies?: number;
  profilesCommitted?: number;
  roleTitles?: string[];
  sla: AssistedSla;
}

export interface AssistedQueuePage {
  items: AssistedQueueItem[];
  pagination: { total: number; page: number; limit: number; pages: number };
}

export interface AssistedQueueStats {
  open: number;
  unclaimed: number;
  mine: number;
  overdue: number;
  dueSoon: number;
  callsToday: number;
  awaitingBrief: number;
  last30Days: {
    delivered: number;
    completed: number;
    cancelled: number;
    avgHoursToClaim: number | null;
    avgHoursToFirstDelivery: number | null;
    avgRating: number | null;
    ratings: number;
  };
  sla: { claimWithinHours: number; callWithinHours: number; dueSoonHours: number };
}

export interface AssistedSpecialist {
  id: string;
  name: string;
  email: string;
  openRequests: number;
}

export interface AssistedStaffProfile {
  id: string;
  /** The role it is put forward for (27 Nov 2026) */
  roleId: string | null;
  position: number;
  candidateUserId: string | null;
  candidate: { id: string; name: string; email: string; avatar: string | null } | null;
  blocksCompany: boolean;
  /** Made their profile private, or turned off resume search, since: can't be sent */
  hiddenFromEmployers?: boolean;
  offPlatformCandidateId: string | null;
  offPlatformResumeId: string | null;
  candidateName: string;
  candidateHeadline: string | null;
  candidateExperience: string | null;
  candidateLocation: string | null;
  candidateSkills: string[];
  qualification: string | null;
  currentCompany: string | null;
  currentCtc: string | null;
  expectedCtc: string | null;
  noticePeriod: string | null;
  candidateEmail: string | null;
  candidatePhone: string | null;
  notes: string | null;
  /** What the team did with them (SCREENING_STEPS keys) */
  screeningSteps: string[];
  resumeUrl: string | null;
  resumeFileName: string | null;
  cvSource: AssistedCvSource;
  /** What a candidate from outside Hire Adda still needs before delivery */
  missing: string[];
  deliveredAt: string | null;
  deliveryBatch: number | null;
  employerStatus: AssistedProfileFeedback | null;
  employerNote: string | null;
  employerStatusAt: string | null;
  createdAt: string;
}

export interface AssistedStaffRequest {
  id: string;
  reference: string | null;
  status: AssistedHiringStatus;
  source: AssistedSource;
  sourceNote: string | null;
  /** The quote and offer it was bought on (27 Nov 2026) */
  quoteRequestId: string | null;
  offerId: string | null;
  /**
   * What the company told us on that quote besides the roles (30 Nov 2026):
   * a specialist can't open the quote itself
   */
  fromQuote?: {
    sentAt: string;
    hiringTimeline: HiringTimeline | null;
    note: string | null;
    contact: { name: string; designation: string | null; email: string; phone: string };
    company: {
      size: string | null;
      industry: string | null;
      city: string | null;
      website: string | null;
    };
  } | null;
  /** Bought on the old fixed plan (one role, the settings' most profiles) */
  legacy: boolean;
  roles: AssistedRole[];
  totals: { roles: number; vacancies: number; profilesCommitted: number; fulfilled: boolean };
  createdBy: string | null;
  company: {
    id: string;
    name: string;
    slug: string | null;
    logo: string | null;
    verified: boolean;
    owner: { id: string; name: string; email: string; phone: string | null } | null;
  } | null;
  employer: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    whatsapp: string | null;
  };
  brief: {
    roleTitle: string;
    requirementText: string;
    preferredSkills: string[];
    preferredLocation: string | null;
    budgetRange: string | null;
    noticePeriod: string | null;
    contactEmail: string;
    contactPhone: string | null;
    submittedAt: string | null;
  };
  preferredCallTimes: string[];
  callPreferenceNote: string | null;
  call: (AssistedCall & { summary: string | null; reminderSentAt: string | null }) | null;
  legacyNotes: string | null;
  assignee: { id: string; name: string; email: string } | null;
  jobPost: {
    id: string;
    title: string;
    status: string;
    slug: string | null;
    applications: number;
  } | null;
  order: {
    id: string;
    receiptNumber: string;
    status: string;
    totalPaise: number;
    currency: string;
    paidAt: string | null;
    refundedAt: string | null;
    planName: string;
    pendingRefundRequests: number;
  } | null;
  createdAt: string;
  expiresAt: string | null;
  expired: boolean;
  claimedAt: string | null;
  sourcingStartedAt: string | null;
  deliveredAt: string | null;
  deliveryCount: number;
  moreRequestedAt: string | null;
  moreRequestNote: string | null;
  completedAt: string | null;
  completedBy: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  hireConfirmedAt: string | null;
  rating: { value: number; feedback: string | null; at: string | null } | null;
  profiles: AssistedStaffProfile[];
  counts: { total: number; delivered: number; undelivered: number };
  events: AssistedEvent[];
  sla: AssistedSla;
  limits: {
    maxProfiles: number;
    maxExtensionDays: number;
    maxProfilesPerRole: number;
    /** The candidates suggested for a new role, by its level (30 Nov 2026) */
    profileRule?: ProfileRule;
    profilesPerVacancy: number;
    minProfilesPerRole: number;
  };
  state: {
    canClaim: boolean;
    canSchedule: boolean;
    canRecordOutcome: boolean;
    canStart: boolean;
    canAddProfiles: boolean;
    canDeliver: boolean;
    canComplete: boolean;
    canCancel: boolean;
    canExtend: boolean;
    canEditBrief: boolean;
    canEditRoles: boolean;
    canMessage: boolean;
  };
}

export interface AssistedCandidateHit {
  userId: string;
  name: string;
  email: string;
  avatar: string | null;
  headline: string | null;
  currentCompany: string | null;
  location: string | null;
  experience: string | null;
  skills: string[];
  matchingSkills: number;
  noticePeriod: string | null;
  hasCv: boolean;
  blocksCompany: boolean;
  /** Private profile, or resume search off (Settings → Privacy): can't be added */
  hiddenFromEmployers?: boolean;
  alreadyAdded: boolean;
  /** The role they are on the shortlist for */
  addedForRoleId?: string | null;
}

export interface AssistedLibraryHit {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  headline: string | null;
  tags: string[];
  source: string | null;
  resumes: Array<{
    id: string;
    originalName: string;
    isPrimary: boolean;
    mimeType: string;
    createdAt: string;
  }>;
}

export interface AssistedProfileInput {
  /** The role it is for (needed when the request has more than one) */
  roleId?: string | null;
  qualification?: string | null;
  currentCtc?: string | null;
  /** What the team did with them (SCREENING_STEPS keys) */
  screeningSteps?: string[];
  candidateUserId?: string | null;
  offPlatformCandidateId?: string | null;
  offPlatformResumeId?: string | null;
  candidateName?: string | null;
  candidateHeadline?: string | null;
  candidateExperience?: string | null;
  candidateLocation?: string | null;
  candidateSkills?: string[];
  currentCompany?: string | null;
  expectedCtc?: string | null;
  noticePeriod?: string | null;
  candidateEmail?: string | null;
  candidatePhone?: string | null;
  resumeUrl?: string | null;
  notes?: string | null;
}

export interface AssistedSettings {
  sla: { claimWithinHours: number; callWithinHours: number; dueSoonHours: number };
  automation: {
    enabled: boolean;
    callReminderHours: number;
    briefNudgeHours: number;
    autoCompleteAfterDays: number;
  };
  delivery: {
    maxProfiles: number;
    /** The candidates an offer suggests for a role, by its level (30 Nov 2026) */
    byLevel?: Record<AssistedHiringLevel, { perVacancy: number; min: number }>;
    /** …for a role with no level, nor a band that suggests one: per vacancy */
    profilesPerVacancy: number;
    /** …and at least this many */
    minProfilesPerRole: number;
    /** The most for any role */
    maxProfilesPerRole: number;
    watermarkCvs: boolean;
    allowMoreRequest: boolean;
  };
  extension: { maxDays: number };
  /** Days a request runs: an offer's suggestion, and a request the team opens */
  defaults: { validityDays: number };
}

export interface AssistedCompanyJob {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  applications: number;
  linked: boolean;
  /** The roles it is linked to (27 Nov 2026) */
  linkedRoleIds?: string[];
}

// ── Calls ─────────────────────────────────────────────────────────────

async function getData<T>(url: string, params?: Record<string, unknown>): Promise<T> {
  const { data } = await api.get<BackendEnvelope<T>>(url, params ? { params } : undefined);
  return data.data;
}

async function sendForm<T>(
  method: 'post' | 'patch' | 'put',
  url: string,
  payload: unknown,
): Promise<T> {
  const { data } = await api[method]<BackendEnvelope<T>>(url, payloadForm(payload), MULTIPART);
  return data.data;
}

async function getFile(url: string): Promise<Blob> {
  const res = await api.get(url, { responseType: 'blob' });
  return res.data as Blob;
}

const E = '/assisted-hiring';
const SA = '/super-admin/assisted-hiring';

export const assistedHiringService = {
  // ── The employer ──
  list: () => getData<AssistedSummary[]>(E),
  summary: () => getData<AssistedEmployerSummary>(`${E}/summary`),
  /** Older pages: the latest request (or null) */
  getMine: () => getData<AssistedEmployerRequest | null>(`${E}/me`),
  get: (id: string) => getData<AssistedEmployerRequest>(`${E}/${enc(id)}`),
  updateRequirement: (id: string, input: RequirementInput) =>
    sendForm<AssistedEmployerRequest>('patch', `${E}/${enc(id)}/requirement`, input),
  /** One role's brief (27 Nov 2026) */
  updateRoleBrief: (id: string, roleId: string, input: RoleBriefInput) =>
    sendForm<AssistedEmployerRequest>('patch', `${E}/${enc(id)}/roles/${enc(roleId)}/brief`, input),
  setCallPreferences: (id: string, times: string[], note: string | null) =>
    sendForm<AssistedEmployerRequest>('put', `${E}/${enc(id)}/call-preferences`, {
      times,
      note,
    }),
  sendMessage: (id: string, body: string) =>
    sendForm<AssistedEmployerRequest>('post', `${E}/${enc(id)}/messages`, { body }),
  setFeedback: (
    id: string,
    profileId: string,
    status: AssistedProfileFeedback | null,
    note: string | null,
  ) =>
    sendForm<AssistedEmployerRequest>(
      'patch',
      `${E}/${enc(id)}/profiles/${enc(profileId)}/feedback`,
      { status, note },
    ),
  /** More candidates for one role (27 Nov 2026: once per role) */
  requestMore: (id: string, note: string | null, roleId?: string) =>
    sendForm<AssistedEmployerRequest>('post', `${E}/${enc(id)}/more`, {
      note,
      ...(roleId ? { roleId } : {}),
    }),
  close: (id: string, rating: number | null, feedback: string | null) =>
    sendForm<AssistedEmployerRequest>('post', `${E}/${enc(id)}/close`, { rating, feedback }),
  rate: (id: string, rating: number, feedback: string | null) =>
    sendForm<AssistedEmployerRequest>('post', `${E}/${enc(id)}/rating`, { rating, feedback }),
  downloadCv: (id: string, profileId: string) =>
    getFile(`${E}/${enc(id)}/profiles/${enc(profileId)}/cv`),
  downloadCalendar: (id: string) => getFile(`${E}/${enc(id)}/calendar.ics`),
  /** The delivered candidates as CSV (27 Nov 2026; one role's when given) */
  exportCandidates: (id: string, roleId?: string) =>
    getFile(`${E}/${enc(id)}/export/candidates.csv${roleId ? `?roleId=${enc(roleId)}` : ''}`),
  /** Their CVs as one ZIP, stamped (27 Nov 2026; one role's when given; past 100, a part) */
  exportCvs: (id: string, roleId?: string, part?: number) => {
    const q = new URLSearchParams();
    if (roleId) q.set('roleId', roleId);
    if (part) q.set('part', String(part));
    const qs = q.toString();
    return getFile(`${E}/${enc(id)}/export/cvs.zip${qs ? `?${qs}` : ''}`);
  },

  // ── Hire Adda's team ──
  superAdmin: {
    list: (
      args: {
        status?: AssistedHiringStatus;
        view?: AssistedQueueView;
        assignee?: string;
        q?: string;
        sort?: AssistedQueueSort;
        /** A column sorted from the table header; wins over `sort` */
        sortBy?: string;
        sortOrder?: 'asc' | 'desc';
        page?: number;
        limit?: number;
      } = {},
    ) => getData<AssistedQueuePage>(SA, args),
    stats: () => getData<AssistedQueueStats>(`${SA}/stats`),
    specialists: () => getData<AssistedSpecialist[]>(`${SA}/specialists`),
    settings: () => getData<AssistedSettings>(`${SA}/settings`),
    async saveSettings(patch: Partial<AssistedSettings>): Promise<AssistedSettings> {
      const { data } = await api.put<BackendEnvelope<AssistedSettings>>(`${SA}/settings`, patch);
      return data.data;
    },
    create: (input: {
      companyId: string;
      reason: string;
      roleTitle?: string | null;
      requirementText?: string | null;
      /** The roles (27 Nov 2026) */
      roles?: NewRoleInput[];
      /** Left out: the settings' default */
      validityDays?: number;
      assignToMe: boolean;
    }) => sendForm<{ id: string; reference: string | null }>('post', SA, input),
    /** Companies to open a request for */
    companies: (q?: string) =>
      getData<{ items: SuperAdminCompanyOption[] }>(`${SA}/companies`, { q: q || undefined }).then(
        (page) => page.items,
      ),
    detail: (id: string) => getData<AssistedStaffRequest>(`${SA}/${enc(id)}`),
    async claim(id: string): Promise<AssistedStaffRequest> {
      const { data } = await api.patch<BackendEnvelope<AssistedStaffRequest>>(
        `${SA}/${enc(id)}/claim`,
      );
      return data.data;
    },
    assign: (id: string, assigneeId: string | null, note: string | null) =>
      sendForm<AssistedStaffRequest>('patch', `${SA}/${enc(id)}/assign`, { assigneeId, note }),
    updateBrief: (id: string, input: RequirementInput) =>
      sendForm<AssistedStaffRequest>('patch', `${SA}/${enc(id)}/requirement`, input),
    // Roles (27 Nov 2026)
    addRole: (id: string, input: NewRoleInput) =>
      sendForm<AssistedStaffRequest>('post', `${SA}/${enc(id)}/roles`, input),
    updateRole: (id: string, roleId: string, input: RoleBriefInput & RoleTermsInput) =>
      sendForm<AssistedStaffRequest>('patch', `${SA}/${enc(id)}/roles/${enc(roleId)}`, input),
    async removeRole(id: string, roleId: string): Promise<AssistedStaffRequest> {
      const { data } = await api.delete<BackendEnvelope<AssistedStaffRequest>>(
        `${SA}/${enc(id)}/roles/${enc(roleId)}`,
      );
      return data.data;
    },
    scheduleCall: (
      id: string,
      input: {
        callAt: string;
        durationMinutes: number;
        meetingLink?: string | null;
        note?: string | null;
      },
    ) => sendForm<AssistedStaffRequest>('patch', `${SA}/${enc(id)}/schedule-call`, input),
    callOutcome: (id: string, outcome: AssistedCallOutcome, summary: string | null) =>
      sendForm<AssistedStaffRequest>('post', `${SA}/${enc(id)}/call-outcome`, {
        outcome,
        summary,
      }),
    async start(id: string): Promise<AssistedStaffRequest> {
      const { data } = await api.patch<BackendEnvelope<AssistedStaffRequest>>(
        `${SA}/${enc(id)}/start`,
      );
      return data.data;
    },
    candidates: (id: string, q?: string, suggest?: boolean, roleId?: string) =>
      getData<AssistedCandidateHit[]>(`${SA}/${enc(id)}/candidates`, {
        q: q || undefined,
        suggest: suggest ? 'true' : undefined,
        roleId: roleId || undefined,
      }),
    library: (q?: string) => getData<AssistedLibraryHit[]>(`${SA}/library`, { q: q || undefined }),
    addProfile: (id: string, input: AssistedProfileInput) =>
      sendForm<{ id: string }>('post', `${SA}/${enc(id)}/profiles`, input),
    updateProfile: (profileId: string, input: AssistedProfileInput) =>
      sendForm<{ id: string }>('patch', `${SA}/profiles/${enc(profileId)}`, input),
    async reorder(id: string, ids: string[]): Promise<AssistedStaffRequest> {
      const { data } = await api.patch<BackendEnvelope<AssistedStaffRequest>>(
        `${SA}/${enc(id)}/profiles/order`,
        { ids },
      );
      return data.data;
    },
    async uploadCv(profileId: string, file: File): Promise<{ fileName: string; size: number }> {
      const fd = new FormData();
      fd.append('file', file, file.name);
      const { data } = await api.post<BackendEnvelope<{ fileName: string; size: number }>>(
        `${SA}/profiles/${enc(profileId)}/cv`,
        fd,
        MULTIPART,
      );
      return data.data;
    },
    async removeProfile(profileId: string): Promise<void> {
      await api.delete(`${SA}/profiles/${enc(profileId)}`);
    },
    downloadCv: (profileId: string) => getFile(`${SA}/profiles/${enc(profileId)}/cv`),
    previewDelivery: (id: string, profileIds: string[] | undefined, message: string | null) =>
      sendForm<{
        subject: string;
        html: string;
        count: number;
        roles?: Array<{ id: string; title: string; count: number }>;
      }>('post', `${SA}/${enc(id)}/deliver/preview`, { profileIds, message }),
    deliver: (id: string, profileIds: string[] | undefined, message: string | null) =>
      sendForm<AssistedStaffRequest>('post', `${SA}/${enc(id)}/deliver`, { profileIds, message }),
    complete: (id: string, note: string | null) =>
      sendForm<AssistedStaffRequest>('patch', `${SA}/${enc(id)}/complete`, { note }),
    cancel: (id: string, reason: string) =>
      sendForm<AssistedStaffRequest>('patch', `${SA}/${enc(id)}/cancel`, { reason }),
    extend: (id: string, days: number, reason: string) =>
      sendForm<AssistedStaffRequest>('patch', `${SA}/${enc(id)}/extend`, { days, reason }),
    addNote: (id: string, body: string) =>
      sendForm<AssistedStaffRequest>('post', `${SA}/${enc(id)}/notes`, { body }),
    sendMessage: (id: string, body: string) =>
      sendForm<AssistedStaffRequest>('post', `${SA}/${enc(id)}/messages`, { body }),
    jobs: (id: string) => getData<AssistedCompanyJob[]>(`${SA}/${enc(id)}/jobs`),
    async linkJob(
      id: string,
      jobPostId: string | null,
      roleId?: string | null,
    ): Promise<AssistedStaffRequest> {
      const { data } = await api.patch<BackendEnvelope<AssistedStaffRequest>>(
        `${SA}/${enc(id)}/job-post`,
        { jobPostId, ...(roleId ? { roleId } : {}) },
      );
      return data.data;
    },
  },
};

/** Open a downloaded file in a new tab (PDFs show; other types download). */
export function openBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  if (!blob.type.includes('pdf')) a.download = fileName;
  a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default assistedHiringService;
