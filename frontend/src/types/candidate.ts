import type { CareerStageView } from '@/lib/career-stage';
import type { AnonymousMark, ConnectStatus } from './anonymous-profile';
import type {
  WorkMode,
  ShiftType,
  JobType,
  ExperienceLevel,
  EducationLevel,
  SpecificDegree,
  DrivingLicenseType,
} from './job';
import type { ImageVariants } from './admin';
import type { LastWeek } from './analytics-page';
import type { MatchSummary } from './match';

export type Gender = 'MALE' | 'FEMALE' | 'NON_BINARY' | 'PREFER_NOT_TO_SAY' | 'OTHER';
export type WorkStatus = 'EMPLOYED' | 'UNEMPLOYED' | 'STUDENT' | 'FREELANCER' | 'ACTIVELY_LOOKING';
export type NoticePeriod =
  | 'IMMEDIATE'
  | 'FIFTEEN_DAYS'
  | 'THIRTY_DAYS'
  | 'SIXTY_DAYS'
  | 'NINETY_DAYS'
  | 'MORE_THAN_NINETY_DAYS';
export type MaritalStatus = 'SINGLE' | 'MARRIED' | 'DIVORCED' | 'WIDOWED' | 'PREFER_NOT_TO_SAY';
export type DisabilityType =
  | 'NONE'
  | 'VISUAL'
  | 'HEARING'
  | 'LOCOMOTOR'
  | 'INTELLECTUAL'
  | 'MULTIPLE'
  | 'OTHER';
export type CareerBreakType =
  | 'HEALTH'
  | 'FAMILY'
  | 'HIGHER_EDUCATION'
  | 'TRAVEL'
  | 'LAYOFF'
  | 'PERSONAL'
  | 'CAREGIVING'
  | 'CAREER_TRANSITION'
  | 'OTHER';
export type ReservationCategory = 'GENERAL' | 'SC' | 'ST' | 'OBC' | 'EWS' | 'PREFER_NOT_TO_SAY';
export type CourseType = 'FULL_TIME' | 'PART_TIME' | 'DISTANCE' | 'CORRESPONDENCE';
export type LanguageReadWrite = 'READ' | 'WRITE' | 'SPEAK' | 'READ_WRITE' | 'READ_WRITE_SPEAK';
export type OpenToWorkStatus = 'ACTIVELY_LOOKING' | 'OPEN_TO_OFFERS' | 'NOT_LOOKING';
export type VehicleType = 'BIKE' | 'CAR' | 'SCOOTER';

/** A past job whose employment was verified (backend candidate-trust.ts). */
export interface VerifiedEmployment {
  companyName: string | null;
  designation: string | null;
  /** As the candidate gave them ("Jan 2022") */
  from: string | null;
  to: string | null;
  /** The company's HR confirmed it through our link (else our team checked the documents) */
  confirmedByEmployer: boolean;
  verifiedAt: string | null;
}

/**
 * The candidate's own profile as an employer's page shows it (Profile →
 * Preview as employer; backend candidate.service getEmployerViewPreview),
 * plus who can open it at all.
 */
export type CandidateEmployerViewPreview = CandidateProfile & {
  preview: {
    profileVisibility: 'EMPLOYERS' | 'PRIVATE';
    resumeSearchable: boolean;
    /** Their anonymous profile is on (Candidate Premium; STAGE-FEATURES EP4) */
    anonymousToEmployers?: boolean;
  };
};

/** A resume a candidate sent a company with an application (backend services/sent-resume.ts) */
export interface SentResume {
  applicationId: string;
  jobTitle: string;
  sentAt: string;
}

export interface CandidateProfile {
  /**
   * From the candidate index (27 Nov 2026; search cards only): the career
   * stage, the year they graduate, still studying, and their counts
   */
  careerStage?: 'FRESHER' | 'EXPERIENCED';
  graduationYear?: number | null;
  studying?: boolean;
  internshipCount?: number;
  projectCount?: number;
  id: string;
  userId: string;
  /**
   * The onboarding wizard finished (22 Nov 2026): every browser and device
   * sends the candidate to the dashboard, not the wizard.
   */
  onboardingCompletedAt?: string | null;
  /** The wizard's "Skip for now": never forced again, but it may be resumed. */
  onboardingSkippedAt?: string | null;
  /**
   * Whether the requesting employer may see this candidate's contact
   * details (unlocked / applicant / unlimited plan). When false the
   * backend strips email + phone from the payload. Absent on
   * candidate-own and legacy responses.
   */
  contactUnlocked?: boolean;
  /**
   * Employer views: the candidate is anonymous to this employer (Candidate
   * Premium's anonymous profile, STAGE-FEATURES EP4). The name is then a
   * stand-in (`anonymous.label`), and there's no photo, current company,
   * contact or CV. Staff never get it.
   */
  anonymous?: AnonymousMark | null;
  /** Employer views of an anonymous candidate: the company's request to connect */
  connect?: ConnectStatus | null;
  /** The candidate's own profile: anonymous to employers (and since when) */
  anonymousToEmployers?: boolean;
  anonymousSince?: string | null;
  /**
   * Employer views (search cards, detail): Candidate Premium's Verified
   * badge, shown only on an ID check that stands
   */
  hasVerifiedBadge?: boolean;
  hasProfileBoost?: boolean;
  /** Employer views: an identity check that stands ("ID verified"), Premium or not */
  idVerified?: boolean;
  /** Employer views: the past jobs whose employment was verified */
  verifiedEmployments?: VerifiedEmployment[];
  /**
   * Employer views (12 Nov 2026): the candidate's age in whole years. An
   * employer gets this instead of the date of birth, which comes back null
   * for them, as do the marital status and reservation category.
   */
  age?: number | null;
  /**
   * A CV search result's matches: each field's text with <mark> around the
   * matched words, and passages of the history (experienceText,
   * educationText, certificationText). Only on search results.
   */
  _highlight?: Record<string, string[] | undefined>;
  headline: string | null;
  pronouns: string | null;
  gender: Gender | null;
  dob: string | null;
  dateOfBirth?: string | null;
  maritalStatus: MaritalStatus | null;
  nationality: string | null;
  hometown: string | null;
  category: ReservationCategory | null;
  bio: string | null;
  resume: string | null;
  /**
   * An employer's page of the candidate (22 Dec 2026): the resumes they sent
   * this company with their applications, the newest first
   */
  sentResumes?: SentResume[];
  /**
   * With `sentResumes`: their profile's resume now. SAME: the newest one they
   * sent; OPEN: another, which this company may open too; NOT_SHARED:
   * another, which it may not (applying shares the one sent); null: none
   */
  currentResume?: 'SAME' | 'OPEN' | 'NOT_SHARED' | null;
  /**
   * Candidate cards (search, saved list): when the resume the card's button
   * opens was sent to this company. Absent: it's their profile's
   */
  resumeSentAt?: string | null;
  resumeOriginalName: string | null;
  resumeSize: number | null;
  resumeMimeType: string | null;
  resumeUploadedAt: string | null;
  additionalResumes: ResumeEntry[] | null;
  generatedResumeUrl: string | null;
  generatedResumeAt: string | null;
  videoResumeUrl: string | null;
  profileImage: string | null;
  imageVariants?: ImageVariants | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  country: string | null;
  currentLocation: string | null;
  preferredLocations: string[];
  phone: string | null;
  alternatePhone: string | null;
  alternateEmail: string | null;
  latitude: number | null;
  longitude: number | null;
  experienceYears: number;
  totalExperienceMonths: number | null;
  experienceLevel: ExperienceLevel | null;
  currentCompany: string | null;
  currentRole: string | null;
  currentIndustry: string | null;
  currentDepartment: string | null;
  functionalArea: string | null;
  currSalary: number | null;
  expectedSalary?: number | null;
  expectedSalaryMin: number | null;
  expectedSalaryMax: number | null;
  salaryCurrency: string;
  noticePeriod: NoticePeriod | null;
  servingNoticePeriod: boolean;
  /** Serving notice: their last day at their current job (STAGE-FEATURES E4) */
  lastWorkingDay?: string | null;
  workStatus: WorkStatus | null;
  hasCareerBreak: boolean;
  careerBreakType: CareerBreakType | null;
  careerBreakReason: string | null;
  openToWork: OpenToWorkStatus | null;
  preferredJobType: JobType[];
  preferredJobTypes?: JobType[];
  preferredWorkMode: WorkMode[];
  preferredWorkModes?: WorkMode[];
  preferredShift: ShiftType | null;
  preferredIndustries: string[];
  preferredRoleCategories: string[];
  /** The benefits that matter to them (28 Nov 2026, D12): catalogue keys, at most 10 */
  preferredBenefits?: string[];
  dateOfAvailability: string | null;
  willingToRelocate: boolean;
  travelWillingnessPercent: number | null;
  highestEducationLevel: EducationLevel | null;
  highestDegree: SpecificDegree | null;
  visaStatus: string | null;
  workPermitStatus: string | null;
  passportNumber: string | null;
  passportExpiryDate: string | null;
  hasDrivingLicense: boolean;
  drivingLicenseType: DrivingLicenseType | null;
  ownVehicle: boolean;
  vehicleTypes: VehicleType[];
  isVeteran: boolean;
  blockedCompanies: string[];
  skills: string[];
  languages: string[];
  itSkills: ITSkillEntry[] | null;
  education: EducationEntry[] | null;
  experience: ExperienceEntry[] | null;
  certifications: CertificationEntry[] | null;
  projects: ProjectEntry[] | null;
  publications: PublicationEntry[] | null;
  patents: PatentEntry[] | null;
  awards: AwardEntry[] | null;
  volunteerExperience: VolunteerEntry[] | null;
  professionalMemberships: MembershipEntry[] | null;
  courses: CourseCompletionEntry[] | null;
  testScores: TestScoreEntry[] | null;
  references: ReferenceEntry[] | null;
  languageProficiency: LanguageEntry[] | null;
  skillsWithProficiency: SkillWithProficiency[] | null;
  interests: string[];
  hobbies: string[];
  isPwD?: boolean;
  veteranStatus?: string | null;
  isPhysicallyChallenged: boolean;
  disabilityType: DisabilityType | null;
  disabilityPercentage: number | null;
  profileCompleteness: number;
  /** A bought profile boost: shown higher to employers until then. */
  profileBoostActiveUntil?: string | null;
  githubProfile: string | null;
  githubUrl?: string | null;
  linkedinProfile: string | null;
  linkedinUrl?: string | null;
  portfolioUrl: string | null;
  stackOverflowProfile: string | null;
  twitterProfile: string | null;
  personalBlogUrl: string | null;
  dribbbleProfile: string | null;
  behanceProfile: string | null;
  mediumProfile: string | null;
  youtubeChannel: string | null;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    avatar: string | null;
    isEmailVerified: boolean;
    isMobileVerified: boolean;
    isWhatsappVerified?: boolean;
    mobileNumber?: string | null;
    whatsappNumber?: string | null;
    lastActiveAt?: string | null;
  };
  /**
   * Find Candidates: their best match among the company's live jobs (the
   * match engine, 19 Nov 2026), and which job
   */
  match?: MatchSummary;
  matchedJob?: { id: string; title: string };
  /**
   * The CV search's close fits (20 Nov 2026): the one change to the job that
   * would make them a good match, and the score they'd reach
   */
  closeFit?: { title: string; projected: number };
}

export interface EducationEntry {
  educationLevel?: string;
  institution: string;
  degree: string;
  boardState?: string;
  field: string;
  fieldOfStudy?: string;
  startDate: string;
  endDate?: string;
  grade?: string;
  gradeType?: 'PERCENTAGE' | 'CGPA' | 'GPA';
  courseType?: CourseType;
  specialization?: string;
  description?: string;
  activities?: string;
}

export interface ExperienceEntry {
  company: string;
  role: string;
  location?: string;
  industry?: string;
  department?: string;
  employmentType?: string;
  startDate: string;
  endDate?: string;
  isCurrent?: boolean;
  description?: string;
  keyAchievements?: string[];
  teamSize?: number;
  reportingTo?: string;
  annualCtc?: number;
}

export interface CertificationEntry {
  name: string;
  issuer: string;
  issueDate?: string;
  expiryDate?: string;
  credentialId?: string;
  url?: string;
  doesNotExpire?: boolean;
}

export interface ProjectEntry {
  name: string;
  description?: string;
  url?: string;
  startDate?: string;
  endDate?: string;
  technologies?: string[];
  role?: string;
  teamSize?: number;
  client?: string;
  isCurrent?: boolean;
}

export interface AwardEntry {
  title: string;
  issuer?: string;
  date?: string;
  description?: string;
}

export interface LanguageEntry {
  language: string;
  proficiency: 'BASIC' | 'INTERMEDIATE' | 'FLUENT' | 'NATIVE';
  readWrite?: LanguageReadWrite;
  read?: boolean;
  write?: boolean;
  speak?: boolean;
}

export interface SkillWithProficiency {
  skill: string;
  proficiency: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'EXPERT';
  yearsOfExperience?: number;
  years?: number;
}

export interface ITSkillEntry {
  technology: string;
  version?: string;
  lastUsed?: string;
  experienceYears?: number;
  proficiency?: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'EXPERT';
}

export interface PublicationEntry {
  title: string;
  publisher?: string;
  publicationDate?: string;
  url?: string;
  description?: string;
  authors?: string;
}

export interface PatentEntry {
  title: string;
  patentOffice?: string;
  patentNumber?: string;
  status?: 'FILED' | 'PUBLISHED' | 'GRANTED';
  filingDate?: string;
  issueDate?: string;
  url?: string;
  description?: string;
  inventors?: string;
}

export interface VolunteerEntry {
  organization: string;
  role: string;
  cause?: string;
  startDate?: string;
  endDate?: string;
  isCurrent?: boolean;
  description?: string;
}

export interface MembershipEntry {
  organization: string;
  role?: string;
  startDate?: string;
  endDate?: string;
  membershipId?: string;
  description?: string;
}

export interface CourseCompletionEntry {
  name: string;
  provider?: string;
  completionDate?: string;
  url?: string;
  associatedWith?: string;
}

export interface TestScoreEntry {
  testName: string;
  score: string;
  dateOfExam?: string;
  associatedWith?: string;
  description?: string;
}

export interface ReferenceEntry {
  name: string;
  designation?: string;
  organization?: string;
  email?: string;
  phone?: string;
  relationship?: string;
}

export interface ResumeEntry {
  name: string;
  url: string;
  originalName?: string;
  isDefault?: boolean;
  uploadedAt?: string;
}

export interface UpdateCandidateRequest {
  /** The onboarding wizard's last save: its Finish, or "Skip for now" (kept on the profile) */
  onboarding?: 'completed' | 'skipped';
  firstName?: string;
  lastName?: string;
  headline?: string;
  pronouns?: string;
  gender?: Gender;
  dob?: string;
  maritalStatus?: MaritalStatus;
  nationality?: string;
  hometown?: string;
  category?: ReservationCategory;
  bio?: string;
  videoResumeUrl?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
  currentLocation?: string;
  preferredLocations?: string[];
  phone?: string;
  alternatePhone?: string;
  alternateEmail?: string;
  experienceYears?: number;
  totalExperienceMonths?: number;
  experienceLevel?: ExperienceLevel;
  currentCompany?: string;
  currentRole?: string;
  currentIndustry?: string;
  currentDepartment?: string;
  functionalArea?: string;
  currSalary?: number;
  expectedSalaryMin?: number;
  expectedSalaryMax?: number;
  salaryCurrency?: string;
  noticePeriod?: NoticePeriod;
  servingNoticePeriod?: boolean;
  lastWorkingDay?: string | null;
  workStatus?: WorkStatus;
  hasCareerBreak?: boolean;
  careerBreakType?: CareerBreakType;
  careerBreakReason?: string;
  openToWork?: OpenToWorkStatus;
  preferredJobType?: JobType[];
  preferredWorkMode?: WorkMode[];
  preferredShift?: ShiftType;
  preferredIndustries?: string[];
  preferredRoleCategories?: string[];
  preferredBenefits?: string[];
  dateOfAvailability?: string;
  willingToRelocate?: boolean;
  travelWillingnessPercent?: number;
  highestEducationLevel?: EducationLevel;
  highestDegree?: SpecificDegree;
  visaStatus?: string;
  workPermitStatus?: string;
  passportNumber?: string;
  passportExpiryDate?: string;
  hasDrivingLicense?: boolean;
  drivingLicenseType?: DrivingLicenseType;
  ownVehicle?: boolean;
  vehicleTypes?: VehicleType[];
  isVeteran?: boolean;
  blockedCompanies?: string[];
  skills?: string[];
  languages?: string[];
  itSkills?: ITSkillEntry[];
  education?: EducationEntry[];
  experience?: ExperienceEntry[];
  certifications?: CertificationEntry[];
  projects?: ProjectEntry[];
  publications?: PublicationEntry[];
  patents?: PatentEntry[];
  awards?: AwardEntry[];
  volunteerExperience?: VolunteerEntry[];
  professionalMemberships?: MembershipEntry[];
  courses?: CourseCompletionEntry[];
  testScores?: TestScoreEntry[];
  references?: ReferenceEntry[];
  languageProficiency?: LanguageEntry[];
  skillsWithProficiency?: SkillWithProficiency[];
  interests?: string[];
  hobbies?: string[];
  isPhysicallyChallenged?: boolean;
  disabilityType?: DisabilityType;
  disabilityPercentage?: number;
  githubProfile?: string;
  linkedinProfile?: string;
  portfolioUrl?: string;
  stackOverflowProfile?: string;
  twitterProfile?: string;
  personalBlogUrl?: string;
  dribbbleProfile?: string;
  behanceProfile?: string;
  mediumProfile?: string;
  youtubeChannel?: string;
  notificationPreferences?: {
    emailNotifications?: boolean;
    smsNotifications?: boolean;
    whatsappNotifications?: boolean;
    inAppNotifications?: boolean;
    fcmNotifications?: boolean;
    webPushNotifications?: boolean;
  };
  /** Settings → Privacy: every employer with the CV database, or only those applied to */
  profileVisibility?: 'EMPLOYERS' | 'PRIVATE';
  /** "Allow employers to search your resume" */
  resumeSearchable?: boolean;
}

/** The profile page's sections (its ?section=) */
export type ProfileSectionKey =
  | 'personal'
  | 'experience'
  | 'education'
  | 'skills'
  | 'certifications'
  | 'projects'
  | 'publications'
  | 'awards'
  | 'courses'
  | 'memberships'
  | 'volunteering'
  | 'interests'
  | 'languages'
  | 'resume'
  | 'preferences'
  | 'social';

/** One thing the score counts (backend services/profile-completeness.ts) */
export interface CompletenessItem {
  key: string;
  label: string;
  done: boolean;
  section: ProfileSectionKey;
  /** The field to bring into view (?focus=) */
  focus?: string;
  action: string;
  why: string;
  /** Its share of 100 (essentials) */
  weight?: number;
}

export interface CompletenessNextStep {
  key: string;
  /** A stage to choose or a contradiction, an essential, or an extra */
  kind: 'stage' | 'essential' | 'extra';
  label: string;
  action: string;
  why: string;
  section: ProfileSectionKey;
  focus?: string;
}

export interface ProfileCompleteness {
  score: number;
  sections: {
    name: string;
    completed: boolean;
    weight: number;
  }[];
  /**
   * Version 2 (27 Nov 2026): the essentials for the candidate's career stage
   * make `score`; the extras are counted apart. An older API leaves these out.
   */
  version?: 2;
  stage?: CareerStageView;
  /** The level they chose (FRESHER, ENTRY…) */
  level?: string | null;
  essentials?: CompletenessItem[];
  extras?: { done: number; total: number; items: CompletenessItem[] };
  nextSteps?: CompletenessNextStep[];
}

/** The resume checkup (types/resume-checkup.ts), under its older names */
export type { ResumeCheckup as ResumeReadiness, ResumeReadinessItem } from './resume-checkup';

export interface CandidateDashboard {
  applicationsCount: number;
  savedJobsCount: number;
  profileViews: number;
  profileCompleteness: number;
  recentApplications: Array<{
    id: string;
    jobTitle: string;
    companyName: string;
    status: string;
    appliedAt: string;
  }>;
}

/** The dashboard's charts, the last 12 weeks (backend analytics/candidate/dashboard.ts) */
export interface CandidateDashboardAnalytics {
  summary: { offerRate: number; avgResponseDays: number | null };
  funnel: Record<string, number>;
  /** Each week; none when nothing happened in all of them */
  trends: Array<{ period: string; applications: number; profileViews: number }>;
  /** Absent while a release is on its way and the server is still the one before */
  lastWeek?: { applications: LastWeek; profileViews: LastWeek };
  statusDistribution: Array<{ status: string; count: number }>;
  topSkillsInDemand: Array<{ skill: string; count: number; youHave: boolean }>;
  salaryInsights: {
    yourExpected: { min: number; max: number };
    appliedJobsAvg: { min: number; max: number };
    offeredAvg: number | null;
  };
  recentActivity: Array<{
    jobTitle: string;
    companyName: string;
    status: string;
    date: string;
  }>;
}

export type AlertFrequency = 'INSTANT' | 'DAILY' | 'WEEKLY' | 'OFF';

export interface JobAlert {
  id: string;
  name: string;
  filters: Record<string, unknown>;
  frequency: AlertFrequency;
  isActive: boolean;
  lastNotifiedAt: string | null;
  newMatchCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateJobAlertRequest {
  name: string;
  filters: Record<string, unknown>;
  frequency: AlertFrequency;
}

export interface UpdateJobAlertRequest {
  name?: string;
  filters?: Record<string, unknown>;
  frequency?: AlertFrequency;
  isActive?: boolean;
}

export interface CandidateSearchFilters {
  keyword?: string;
  keywordScope?: 'all' | 'title' | 'skills' | 'designation' | 'company';
  excludeKeywords?: string;
  /** The location box's entries, "|"-separated (lib/places.ts) */
  location?: string;
  /** The picked entries' place ids, aligned with `location`'s */
  place?: string;
  /** "true": a city's or state's search with those open to anywhere in India too */
  panIndia?: string;
  excludeLocation?: string;
  skills?: string;
  experienceMin?: string;
  experienceMax?: string;
  salaryMin?: string;
  salaryMax?: string;
  salaryCurrency?: string;
  includeSalaryNotDisclosed?: string;
  workStatus?: WorkStatus;
  noticePeriod?: NoticePeriod;
  servingNoticePeriod?: string;
  gender?: Gender;
  disabilityType?: DisabilityType;
  ageMin?: string;
  ageMax?: string;
  willingToRelocate?: string;
  preferredWorkMode?: WorkMode;
  preferredJobType?: string;
  lastActiveWithin?: string;
  currentCompany?: string;
  excludeCompany?: string;
  designation?: string;
  department?: string;
  currentIndustry?: string;
  hasCareerBreak?: string;
  careerBreakType?: CareerBreakType;
  /** Freshers or experienced (27 Nov 2026) */
  careerStage?: 'FRESHER' | 'EXPERIENCED';
  /** "true": still studying */
  studying?: string;
  /** The year their latest qualification ends, from and to */
  graduationYearMin?: string;
  graduationYearMax?: string;
  openToWork?: OpenToWorkStatus;
  category?: ReservationCategory;
  isVeteran?: string;
  hasResume?: string;
  verifiedMobile?: string;
  verifiedEmail?: string;
  /** "true": only candidates whose ID check stands */
  idVerified?: string;
  registeredAfter?: string;
  modifiedAfter?: string;
  education?: string;
  educationLevel?: 'UG' | 'PG' | 'DOCTORATE';
  certifications?: string;
  keywordOperator?: 'and' | 'or';
  itSkill?: string;
  workPermit?: string;
  latitude?: string;
  longitude?: string;
  radiusKm?: string;
  experienceLevel?: string;
  highestEducationLevel?: string;
  drivingLicenseType?: string;
  functionalArea?: string;
  experienceBucket?: string;
  salaryBucket?: string;
  sortBy?: 'relevance' | 'distance';
  /** "Best fit for <job>": one of the company's jobs; the best-match order follows it */
  rankForJob?: string;
  /** The match tools (20 Nov 2026): the lowest match to keep, every CV plan */
  minMatch?: string;
  /** Only people who list every must-have skill of the picked job (CV Pro, Enterprise) */
  mustHaves?: string;
  /** Only close fits for the picked job: one change from a good match */
  closeFits?: string;
  page?: string;
  limit?: string;
}

export interface ResumeUploadResponse {
  resume: string;
  resumeOriginalName: string;
  resumeSize: number;
  resumeMimeType: string;
  resumeUploadedAt: string;
}

/**
 * Candidate profile-boost status. Mirrors the backend payload from
 * GET /candidates/me/boost. The Candidate Premium plan grants a 7-day
 * BOOST_DAYS pool that the user activates one day at a time via
 * POST /candidates/me/boost/activate — see ProfileBoostCard for the
 * UI that consumes this shape.
 */
export interface ProfileBoostStatus {
  /** True iff the user's active entitlements include feature.candidate_profile_boost. */
  eligible: boolean;
  /** Remaining BOOST_DAYS across all active entitlements (typically 0..7). */
  daysRemaining: number;
  /** Total BOOST_DAYS originally allocated by the active plan (typically 7). */
  daysTotal: number;
  /** True iff profileBoostActiveUntil > now() — boost window currently in effect. */
  isActive: boolean;
  /** ISO timestamp when the active boost expires (null if not active). */
  activeUntil: string | null;
  /** Hours until activeUntil, rounded up. 0 when isActive is false. */
  hoursUntilExpiry: number;
}

/**
 * Returned by POST /candidates/me/boost/activate after a successful
 * activation. activeUntil reflects the new (possibly extended) window.
 * daysSpent echoes how many days were consumed in this call (default 1).
 */
export interface ActivateProfileBoostResponse {
  activeUntil: string;
  hoursUntilExpiry: number;
  daysSpent: number;
  daysRemaining: number;
}
