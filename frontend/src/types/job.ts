import type { VerifiedEmployment } from '@/types/candidate';
import type { CoachStep, MatchSummary, OneStepHint } from '@/types/match';

import type { BenefitItem } from '@/lib/benefits-catalog';

export type JobType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERNSHIP' | 'FREELANCE';
/** PAUSED: an external job soft-hidden: its source hidden by staff, every external job hidden, or reported. */
/**
 * PENDING_REVIEW (10 Nov 2026): a job from a company that isn't verified,
 * waiting for our team before it goes live (backend job-review.service.ts).
 */
export type JobStatus = 'OPEN' | 'CLOSED' | 'DRAFT' | 'EXPIRED' | 'PAUSED' | 'PENDING_REVIEW';

/** What staff decided about a job sent for review. */
export type JobReviewDecision = 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

/** A job's latest review before going live (employer and staff views). */
export interface JobReviewSummary {
  id: string;
  submittedAt: string;
  /** Days it stays live from the approval; null: as long as its paid time allows */
  liveDays: number | null;
  /** Days after the approval that applications close; null: when it expires */
  deadlineDays: number | null;
  /** The days its job credit pays for from going live (null: no limit) */
  paidDays: number | null;
  /** A job credit was spent sending it (given back if it isn't approved) */
  creditSpent: boolean;
  /** null: still waiting */
  decision: JobReviewDecision | null;
  decidedAt: string | null;
  /** Why it wasn't approved (shown to the employer), or a note on approval */
  note: string | null;
  /** It went live because the company got verified while it waited */
  autoApproved: boolean;
}
/** EXTERNAL: a job from another source (an employer's ATS, a feed, a partner). */
export type JobOrigin = 'NATIVE' | 'EXTERNAL';
export type JobSeoMode = 'INDEX_MARKUP' | 'INDEX_NO_MARKUP' | 'CANONICAL_SOURCE' | 'NOINDEX';
export type CompanyClaimStatus = 'OWNED' | 'UNCLAIMED' | 'CLAIM_PENDING';

/** How an external job must be attributed (its source's policy, filled in). */
export interface JobAttribution {
  /** The chip on job cards, e.g. "Company site", "via Talent.com" */
  cardLabel: string;
  /** The source line on the job page */
  detailLine: string;
  /** The apply button, e.g. "Apply on acme.com" */
  ctaLabel: string;
  /** The attribution link's rel ("nofollow", "sponsored"…) */
  rel: string;
  sourceName: string;
  linkUrl: string | null;
  logoUrl: string | null;
  /** The licence's minimum logo size [width, height] in px (Adzuna: 116×23) */
  minLogoPx?: [number, number] | null;
  destinationHost: string | null;
}

/**
 * A logo a source's licence requires on every advert ("Jobs by Adzuna", at
 * least 116×23 px, linked). Search results carry it as `sourceLogo`.
 */
export interface SourceLogoInfo {
  logoUrl: string;
  linkUrl: string | null;
  rel: string;
  minLogoPx: [number, number] | null;
  sourceName: string;
}

/**
 * An external job's page block (backend `ingest/job-page.ts`): its
 * attribution and apply route. The employer's apply URL is never sent: every
 * apply goes through `applyPath` (/go/job/{id}), which logs the click.
 */
export interface ExternalJobInfo {
  attribution: JobAttribution | null;
  sourceKey: string | null;
  applyPath: string;
  /** Out of search for now (its source went quiet, or reports hid it) */
  softHidden: boolean;
  seoMode: JobSeoMode;
  /** CANONICAL_SOURCE: the posting at its source */
  canonicalUrl: string | null;
  /** Posted at the source (else when it was listed here) */
  postedAt: string;
  /** False when the source gave no experience, so 0 isn't real */
  experienceKnown: boolean;
  /** False when the source gave no job type, so FULL_TIME isn't real */
  jobTypeKnown: boolean;
  /** The employer hasn't claimed its page */
  unclaimedCompany: boolean;
  /** The posting's id at its source (JobPosting `identifier`) */
  identifier: string | null;
  /** Its real deadline, else the longest its source lets it stay listed */
  validThrough: string | null;
}
export type ApplicationStatus =
  | 'APPLIED'
  | 'VIEWED'
  | 'SHORTLISTED'
  | 'SELECTED'
  | 'INTERVIEW_SCHEDULED'
  | 'REJECTED'
  | 'OFFERED'
  | 'HIRED'
  | 'WITHDRAWN';
export type WorkMode = 'ON_SITE' | 'REMOTE' | 'HYBRID';
export type ShiftType = 'DAY' | 'NIGHT' | 'ROTATIONAL' | 'FLEXIBLE';
export type ExperienceLevel = 'FRESHER' | 'ENTRY' | 'MID' | 'SENIOR' | 'LEAD' | 'EXECUTIVE';
export type SalaryType = 'ANNUAL' | 'MONTHLY' | 'HOURLY';
export type EducationLevel =
  | 'TENTH'
  | 'TWELFTH'
  | 'DIPLOMA'
  | 'BACHELORS'
  | 'MASTERS'
  | 'PHD'
  | 'POST_DOCTORAL';
export type UrgencyLevel = 'NORMAL' | 'URGENT' | 'IMMEDIATE';
export type CompanyType =
  | 'PRIVATE'
  | 'PUBLIC'
  | 'STARTUP'
  | 'MNC'
  | 'GOVERNMENT'
  | 'NGO'
  | 'SEMI_GOVERNMENT';

// Enterprise enums
export type NoticePeriodPreference =
  | 'IMMEDIATE'
  | 'FIFTEEN_DAYS'
  | 'ONE_MONTH'
  | 'TWO_MONTHS'
  | 'THREE_MONTHS'
  | 'NEGOTIABLE';
export type FunctionalArea =
  | 'IT_SOFTWARE'
  | 'IT_HARDWARE'
  | 'SALES'
  | 'MARKETING'
  | 'HR'
  | 'FINANCE'
  | 'ITES_BPO'
  | 'ENGINEERING'
  | 'PRODUCTION'
  | 'PHARMA'
  | 'BANKING'
  | 'LEGAL'
  | 'MEDIA'
  | 'HOSPITALITY'
  | 'RETAIL'
  | 'LOGISTICS'
  | 'EDUCATION'
  | 'HEALTHCARE'
  | 'REAL_ESTATE'
  | 'OTHER';
export type SpecificDegree =
  | 'BTECH_BE'
  | 'BCA'
  | 'BSC'
  | 'BCOM'
  | 'BA'
  | 'BBA'
  | 'MBBS'
  | 'LLB'
  | 'BARCH'
  | 'BDES'
  | 'BPHARM'
  | 'DIPLOMA_ENGINEERING'
  | 'MCA'
  | 'MSC'
  | 'MCOM'
  | 'MA'
  | 'MBA_PGDM'
  | 'MTECH_ME'
  | 'MS'
  | 'LLM'
  | 'MD'
  | 'CA'
  | 'CS'
  | 'ICWA'
  | 'PHD'
  | 'ANY_GRADUATE'
  | 'ANY_POSTGRADUATE';
export type GenderPreference = 'ANY' | 'MALE' | 'FEMALE' | 'OTHER';
export type DrivingLicenseType = 'NONE' | 'TWO_WHEELER' | 'FOUR_WHEELER' | 'BOTH' | 'HEAVY_VEHICLE';
export type PostingVisibility = 'PUBLIC' | 'INTERNAL' | 'BOTH';
export type ApplyMethod = 'IN_PLATFORM' | 'EXTERNAL_URL' | 'EMAIL' | 'WALK_IN';
export type ScreeningQuestionType = 'TEXT' | 'YES_NO' | 'MULTIPLE_CHOICE' | 'NUMERIC';

export interface Job {
  id: string;
  companyId: string;
  /** The account that posted it (staff and employer views). */
  createdById?: string | null;
  /** The public page's address: /jobs/{slug}. */
  slug?: string | null;
  /** Listed in the public job search. */
  publicSearchable?: boolean;
  clientCompanyName: string | null;
  title: string;
  /**
   * The job fields of 28 Nov 2026 (docs/benefits-and-job-fields/PLAN.md §6):
   * another name for the role, a plain-text summary (at most 600 characters)
   * and the two skills texts (rich text)
   */
  role?: string | null;
  summary?: string | null;
  keyTechnicalSkills?: string | null;
  preferredSkillsText?: string | null;
  description: string;
  keyResponsibilities: string | null;
  requirements: string | null;
  benefits: string | null;
  /** What this job offers (lib/benefits-catalog.ts); null until it has a list */
  benefitItems?: BenefitItem[] | null;
  /**
   * Its company's items the job shows after its own ("Also at {Company}"),
   * worked out by the server: none on a confidential or client job
   */
  companyBenefitItems?: BenefitItem[];
  /** The staff edit form: the company's whole offer, for its "From the company profile" marks */
  companyOfferItems?: BenefitItem[];
  /** In search results: its benefit keys and its company's where it shows them */
  benefitKeys?: string[];
  type: JobType;
  status: JobStatus;
  workMode: WorkMode | null;
  shiftType: ShiftType | null;
  industry: string | null;
  department: string | null;
  roleCategory: string | null;
  experienceMin: number;
  experienceMax: number | null;
  experienceLevel: ExperienceLevel | null;
  educationRequired: EducationLevel | null;
  preferredEducationField: string | null;
  location: string;
  latitude: number | null;
  longitude: number | null;
  /**
   * From the job search: the point is its city's centre, not the job's own
   * address (a job posted without coordinates). Distances then read "~8 km".
   */
  locationApproximate?: boolean;
  isRemote: boolean;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string;
  salaryType: SalaryType | null;
  salaryDisclosed: boolean;
  /** The API dropped the pay the employer didn't disclose */
  salaryNotDisclosed?: boolean;
  skillsRequired: string[];
  niceToHaveSkills: string[];
  certificationsRequired: string[];
  languagesRequired: JobLanguage[];
  numberOfOpenings: number | null;
  /** Hires recorded off-platform. Vacancy fill = HIRED applications + this. */
  offlineHiresCount: number;
  urgencyLevel: UrgencyLevel | null;
  isFeatured: boolean;
  isPremium: boolean;
  tags: string[];
  jobPerks: string[];
  travelRequired: boolean;
  relocationAssistance: boolean;
  applicationDeadline: string | null;
  interviewProcess: string | null;
  isWalkIn: boolean;
  walkInDetails: Record<string, unknown> | null;
  contactPerson: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  /** Recruiter's designation, paired with contactPerson. Employer/admin views. */
  contactPersonDesignation?: string | null;
  /** The per-job "Call HR / WhatsApp HR" switch. Employer/admin views. */
  allowDirectHrContact?: boolean;
  /** "Hiring team" on the job page (name + designation); null when hidden. */
  hiringTeam?: HiringTeamMember | null;
  /** Whether "Call HR / WhatsApp HR" is offered; the number needs a reveal. */
  directHrContact?: boolean;
  /** Visits to its page over its whole life (lib/job-visits) */
  views: number;
  /**
   * How many times the job was shared (job shares): the hiring team's and
   * staff's views of it only, never the public payload.
   */
  shareCount?: number;
  expiresAt: string | null;
  /** When the job first went live; null while it's a draft or scheduled. */
  publishedAt?: string | null;
  /** NATIVE (posted here) or EXTERNAL (from another source). */
  origin?: JobOrigin;
  /** An external job's real posting date at its source. */
  sourcePostedAt?: string | null;
  seoMode?: JobSeoMode;
  /** False when the source gave no experience, so experienceMin's 0 isn't real. */
  experienceKnown?: boolean;
  /** False when the source gave no job type, so FULL_TIME isn't real. */
  jobTypeKnown?: boolean;
  /** External jobs: attribution and the apply route (null for native jobs). */
  external?: ExternalJobInfo | null;
  /**
   * A signed-in candidate's fit (the match engine, 19 Nov 2026): on search
   * results, recommendations and job alerts. 0–100.
   */
  matchScore?: number;
  match?: MatchSummary;
  /** Recommendations: why it's here beyond its fit ("Like your search “data analyst”") */
  because?: string;
  /** "One step away" (Candidate Premium): the profile step that lifts it, with the score it reaches */
  step?: CoachStep;
  /** A Premium search's "one step away" filter: the step, briefly */
  oneStep?: OneStepHint;
  /** Admins only: an external job's warehouse record (where it is edited) */
  externalLinkId?: string | null;
  /** Admins only: the posting at its source */
  externalSourceUrl?: string | null;
  /** Search results: the card chip of an external job's source. */
  sourceLabel?: string | null;
  /** Search results: the logo the source's licence requires (Adzuna's label) */
  sourceLogo?: SourceLogoInfo | null;
  /** Search results: posted at the source for an external job, else when it went live. */
  postedAt?: string | null;
  closedReason?: string | null;
  /** Why our team took it down while live (closedReason CLOSED_BY_ADMIN): the employer's and staff views only. */
  closedNote?: string | null;
  /** When it was closed (staff and employer views). */
  closedAt?: string | null;
  /** When the "expires soon" reminder last went to the employer. */
  lastExpirationWarning?: string | null;
  /** An external job's id at its source. */
  sourceId?: string | null;
  /**
   * The job's paid period (employer and staff views): when a job credit paid
   * for its live time, and until when (null: the plan sets no limit). Putting
   * it live outside that uses a new credit; the expiry can't pass it.
   */
  jobCreditAt?: string | null;
  paidUntil?: string | null;
  /** Its latest review before going live (employer and staff views): null when it never had one */
  review?: JobReviewSummary | null;
  /** Applications that paid period allows (null: none recorded) */
  applicationCap?: number | null;
  createdAt: string;
  updatedAt: string;
  company?: JobCompany;
  _applicationCount?: number;
  _hiredCount?: number;
  /** How many have applied, as a band's lower bound (0: fewer than 10); none for an external job */
  applicantsBand?: number | null;
  isSaved?: boolean;
  // Enterprise fields
  functionalArea: FunctionalArea | null;
  ugRequired: EducationLevel | null;
  pgRequired: EducationLevel | null;
  specificDegrees: SpecificDegree[];
  degreeSpecializations: string[];
  /** Years of passing it's open to (27 Nov 2026; read from imported descriptions too) */
  eligibleBatches?: number[];
  salaryNegotiable: boolean;
  noticePeriodPreference: NoticePeriodPreference[];
  isConfidential: boolean;
  referenceCode: string | null;
  additionalLocations: string[];
  accommodationProvided: boolean;
  walkInStartDate: string | null;
  walkInEndDate: string | null;
  walkInTime: string | null;
  walkInVenue: string | null;
  walkInContactPerson: string | null;
  walkInContactPhone: string | null;
  walkInInstructions: string | null;
  diversityTags: string[];
  visaSponsorshipAvailable: boolean;
  backgroundCheckRequired: boolean;
  isPwdFriendly: boolean;
  passportRequired: boolean;
  bondDetails: string | null;
  drivingLicenseRequired: DrivingLicenseType | null;
  ageMin: number | null;
  ageMax: number | null;
  genderPreference: GenderPreference | null;
  postingVisibility: PostingVisibility;
  applyMethod: ApplyMethod;
  externalApplyUrl: string | null;
  scheduledPublishAt: string | null;
  screeningQuestions?: ScreeningQuestion[];
  /**
   * A search result's matches: each field's text with <mark> around the
   * matched words (lib/search-highlight.ts). Only on search results.
   */
  _highlight?: Record<string, string[] | undefined>;
  /**
   * Search results only: other cities where the same company posts the same
   * role (each still its own result).
   */
  otherLocations?: {
    count: number;
    more: boolean;
    items: Array<{ id: string; slug: string | null; location: string }>;
  } | null;
}

export interface JobCompany {
  id: string;
  /** Null for an unclaimed company behind external jobs: it has no owner. */
  userId?: string | null;
  /** UNCLAIMED for a company the external jobs engine created. */
  claimStatus?: CompanyClaimStatus;
  /** Public SEO slug — present when the company has been backfilled. */
  slug?: string | null;
  /**
   * false: the company's page is hidden (its owner's choice in Settings →
   * Privacy, or a review), so job pages name it without linking it. Absent on
   * payloads that don't say: linked as before.
   */
  publicSearchable?: boolean;
  companyName: string;
  logo: string | null;
  coverImage?: string | null;
  tagline: string | null;
  industry: string | null;
  subIndustry: string | null;
  companyType: CompanyType | null;
  companySize: string | null;
  employeeCount: number | null;
  foundedYear: number | null;
  website: string | null;
  headquarters: string | null;
  city: string | null;
  state: string | null;
  locations: string[];
  description: string | null;
  isVerified: boolean;
  /** Optional — present when the backend has a review aggregate row. */
  averageRating?: number;
  /** Optional — present when the backend has a review aggregate row. */
  totalReviews?: number;
  /** Company contact switches — only on the employer's and admins' views. */
  showHiringTeam?: boolean;
  shareContactWithShortlisted?: boolean;
}

/** A job's "Hiring team" member: name and designation only. */
export interface HiringTeamMember {
  name: string;
  designation: string | null;
}

/** The recruiter contact a candidate sees once shortlisted or further. */
export interface RecruiterContact {
  name: string | null;
  designation: string | null;
  email: string | null;
  /** As the employer entered it, for display. */
  phone: string | null;
  /** For tel: links; null when there is no phone or it can't be resolved. */
  phoneE164: string | null;
  /** Digits for wa.me links; null when there is no phone or it can't be resolved. */
  whatsappNumber: string | null;
}

/** Which "Call HR / WhatsApp HR" button revealed the number. */
export type HrContactChannel = 'CALL' | 'WHATSAPP';

/** The HR number a "Call HR / WhatsApp HR" press reveals. */
export interface HrContactReveal {
  name: string | null;
  designation: string | null;
  /** As the employer entered it, for display. */
  phone: string;
  /** For tel: links; null when the number can't be resolved. */
  phoneE164: string | null;
  /** Digits for wa.me links; null when the number can't be resolved. */
  whatsappNumber: string | null;
}

export interface JobApplication {
  id: string;
  jobId: string;
  candidateId: string;
  status: ApplicationStatus;
  coverLetter: string | null;
  resumeSnapshot: string | null;
  matchScore: number | null;
  source: string | null;
  candidateNotes: string | null;
  interviewDate: string | null;
  interviewNotes: string | null;
  interviewFeedback:
    | { stage: string; interviewer?: string; rating?: number; feedback?: string; date?: string }[]
    | null;
  rejectionReason: string | null;
  viewedAt: string | null;
  selectedAt: string | null;
  offerDetails: {
    salary?: string;
    joiningDate?: string;
    designation?: string;
    location?: string;
  } | null;
  offeredAt: string | null;
  hiredAt: string | null;
  appliedAt: string;
  updatedAt: string;
  job?: Job;
  /** Candidate's own application detail: the recruiter, once shortlisted+ (paid plan). */
  recruiterContact?: RecruiterContact | null;
  /** Candidate's own application detail: a contact is there, but the plan doesn't include it. */
  recruiterContactLocked?: boolean;
  /** Candidate's application list: whether the detail page has the contact. */
  recruiterContactAvailable?: boolean;
  screeningAnswers?: ScreeningAnswer[];
  candidate?: {
    id: string;
    userId: string;
    headline: string | null;
    phone: string | null;
    experienceYears: number;
    currentCompany: string | null;
    currentRole: string | null;
    skills: string[];
    /** Employer lists: an identity check that stands ("ID verified") */
    idVerified?: boolean;
    /** Employer lists: the past jobs whose employment was verified */
    verifiedEmployments?: VerifiedEmployment[];
    /**
     * Employer views (22 Nov 2026): whether the company may see this
     * applicant's contact. Their own application to a job still open shows
     * it with no CV unlock; once the job closes, expires or is paused it's
     * locked again unless the company unlocked them. When false the backend
     * leaves out email and phones.
     */
    contactUnlocked?: boolean;
    /** Employer views: whether they have a resume on their profile (never the file's address) */
    resume?: boolean | string | null;
    user: {
      id: string;
      firstName: string | null;
      lastName: string | null;
      /** Null when the contact is locked (contactUnlocked false) */
      email: string | null;
      avatar: string | null;
    };
  };
}

export interface ShortlistCandidateRequest {
  jobId: string;
}

export interface SelectCandidateRequest {
  jobId: string;
}

export interface CreateJobRequest {
  title: string;
  description: string;
  clientCompanyName?: string;
  role?: string;
  summary?: string;
  keyTechnicalSkills?: string;
  preferredSkillsText?: string;
  benefitItems?: BenefitItem[];
  keyResponsibilities?: string;
  requirements?: string;
  benefits?: string;
  type?: JobType;
  workMode?: WorkMode;
  shiftType?: ShiftType;
  industry?: string;
  department?: string;
  roleCategory?: string;
  experienceMin?: number;
  experienceMax?: number;
  experienceLevel?: ExperienceLevel;
  educationRequired?: EducationLevel;
  preferredEducationField?: string;
  location: string;
  isRemote?: boolean;
  salaryMin?: number;
  salaryMax?: number;
  currency?: string;
  salaryType?: SalaryType;
  salaryDisclosed?: boolean;
  skillsRequired: string[];
  niceToHaveSkills?: string[];
  certificationsRequired?: string[];
  languagesRequired?: string[];
  numberOfOpenings?: number;
  urgencyLevel?: UrgencyLevel;
  isFeatured?: boolean;
  isPremium?: boolean;
  tags?: string[];
  jobPerks?: string[];
  travelRequired?: boolean;
  relocationAssistance?: boolean;
  applicationDeadline?: string;
  interviewProcess?: string;
  isWalkIn?: boolean;
  walkInDetails?: Record<string, unknown>;
  contactPerson?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactPersonDesignation?: string;
  allowDirectHrContact?: boolean;
  // Enterprise fields
  functionalArea?: FunctionalArea;
  ugRequired?: EducationLevel;
  pgRequired?: EducationLevel;
  specificDegrees?: SpecificDegree[];
  degreeSpecializations?: string[];
  /** Years of passing it's open to (STAGE-FEATURES H3) */
  eligibleBatches?: number[];
  salaryNegotiable?: boolean;
  noticePeriodPreference?: NoticePeriodPreference[];
  isConfidential?: boolean;
  referenceCode?: string;
  additionalLocations?: string[];
  accommodationProvided?: boolean;
  walkInStartDate?: string;
  walkInEndDate?: string;
  walkInTime?: string;
  walkInVenue?: string;
  walkInContactPerson?: string;
  walkInContactPhone?: string;
  walkInInstructions?: string;
  diversityTags?: string[];
  visaSponsorshipAvailable?: boolean;
  backgroundCheckRequired?: boolean;
  isPwdFriendly?: boolean;
  passportRequired?: boolean;
  bondDetails?: string;
  drivingLicenseRequired?: DrivingLicenseType;
  ageMin?: number;
  ageMax?: number;
  genderPreference?: GenderPreference;
  postingVisibility?: PostingVisibility;
  applyMethod?: ApplyMethod;
  externalApplyUrl?: string;
  scheduledPublishAt?: string;
  expiresAt?: string;
  screeningQuestions?: ScreeningQuestionInput[];
  /**
   * Days instead of dates, for a company that isn't verified (its job goes
   * live when our team approves it): how long it stays live, and when
   * applications close, counted from then.
   */
  liveDays?: number;
  deadlineDays?: number;
  /** On edit: put it live (a company that isn't verified: send it for review) */
  status?: 'OPEN' | 'DRAFT';
}

export type UpdateJobRequest = Partial<CreateJobRequest>;

/** An edit's payload: null clears an optional dropdown, such as the shift type. */
export type UpdateJobPayload = { [K in keyof UpdateJobRequest]?: UpdateJobRequest[K] | null };

/**
 * A required language as the API stores it: `{ language }` (the forms send
 * bare names, which the API wraps). Older rows may hold a bare name.
 */
export type JobLanguage = string | { language: string; proficiency?: string | null };

export interface ScreeningQuestion {
  id: string;
  jobId: string;
  question: string;
  questionType: ScreeningQuestionType;
  isRequired: boolean;
  isDealBreaker: boolean;
  options: string[] | null;
  idealAnswer: string | null;
  displayOrder: number;
  createdAt: string;
  /** Not asked any more: an edit took it out or reworded it after it was answered */
  removedAt?: string | null;
}

export interface ScreeningQuestionInput {
  question: string;
  questionType?: ScreeningQuestionType;
  isRequired?: boolean;
  isDealBreaker?: boolean;
  options?: string[];
  idealAnswer?: string;
  displayOrder?: number;
}

export interface ScreeningAnswerInput {
  questionId: string;
  answer: string;
}

export interface ScreeningAnswer {
  id: string;
  questionId: string;
  answer: string;
  question: ScreeningQuestion;
}

export interface JobTemplate {
  id: string;
  companyId: string;
  name: string;
  description: string | null;
  templateData: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface JobSearchFilters {
  keyword?: string;
  /** The location box's entries, "|"-separated (lib/places.ts) */
  location?: string;
  /** The picked entries' place ids, aligned with `location`'s */
  place?: string;
  /** "true": a city's or state's search with the India-wide jobs too */
  panIndia?: string;
  type?: string;
  isRemote?: string;
  /** This, `type` and the fields so marked below can hold a sidebar's several picks. */
  workMode?: string;
  shiftType?: string;
  industry?: string;
  department?: string;
  experience?: string;
  experienceLevel?: string;
  educationRequired?: string;
  salaryMin?: string;
  salaryMax?: string;
  companyType?: string;
  companySize?: string;
  postedAfter?: string;
  postedBefore?: string;
  tags?: string;
  urgencyLevel?: UrgencyLevel;
  isFeatured?: string;
  isWalkIn?: string;
  /** "true": only jobs that take applications on Hire Adda (no external jobs) */
  easyApply?: string;
  // Career-stage lists (STAGE-FEATURES.md, 27 Nov 2026): "true" each
  /** Known experience from 0–1 year, or an internship */
  fresherFriendly?: string;
  /** At the candidate's own level, a year either side */
  atMyLevel?: string;
  /** Descriptions that welcome a career break */
  returners?: string;
  /** Walk-in drives not yet over */
  walkInUpcoming?: string;
  /** Jobs that accept the candidate's notice period */
  noticeMine?: string;
  /** Jobs open to the candidate's degree, field of study or batch */
  openToMe?: string;
  latitude?: string;
  longitude?: string;
  radiusKm?: string;
  sortBy?: 'relevance' | 'date' | 'salary' | 'salary_asc' | 'distance';
  /** "false": a signed-in candidate's best matches without personal ranking */
  personalized?: string;
  /** Candidate Premium's match filters: the lowest match ("60") */
  minMatch?: string;
  /** "true": only jobs they qualify for */
  qualifyOnly?: string;
  /** "true": only jobs one profile step from a good match */
  oneStep?: string;
  page?: string;
  limit?: string;
  // Enterprise filters
  functionalArea?: string;
  noticePeriodPreference?: string;
  isPwdFriendly?: string;
  visaSponsorshipAvailable?: string;
  genderPreference?: GenderPreference;
  diversityTags?: string;
  postingVisibility?: PostingVisibility;
  /** The Company filter: one company's jobs, by its id */
  employer?: string;
  /** Benefits (28 Nov 2026, D6): catalogue keys, a sidebar's several picks; any of them */
  benefits?: string;
  /** "true": jobs offering any of the candidate's own benefits (D12) */
  benefitsMine?: string;
}
