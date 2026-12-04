import type { BenefitItem } from '@/lib/benefits-catalog';
import type { CompanyType } from './job';
import type { ImageVariants } from './admin';

export type AccountType = 'COMPANY' | 'INDIVIDUAL';
export type HiringType = 'DIRECT' | 'CONSULTANCY';

export type FundingStage =
  | 'BOOTSTRAPPED'
  | 'SEED'
  | 'SERIES_A'
  | 'SERIES_B'
  | 'SERIES_C'
  | 'SERIES_D_PLUS'
  | 'PRE_IPO'
  | 'PUBLIC'
  | 'ACQUIRED'
  | 'NOT_APPLICABLE';

export interface LeadershipEntry {
  name: string;
  designation: string;
  linkedinUrl?: string;
  imageUrl?: string;
  photo?: string;
  bio?: string;
}

export interface EmployeeTestimonialEntry {
  name: string;
  designation?: string;
  department?: string;
  quote: string;
  imageUrl?: string;
  photo?: string;
  authorName?: string;
  authorDesignation?: string;
  authorDepartment?: string;
}

export interface OfficePhotoEntry {
  /** Set on every photo uploaded since 12 Nov 2026 (the API gives older ones one) */
  id?: string;
  url: string;
  caption?: string;
  location?: string;
  uploadedAt?: string;
}

/** An office photo as GET/POST/PATCH/DELETE …/office-photos return it */
export interface OfficePhoto extends OfficePhotoEntry {
  id: string;
}

/** What an office photo upload may be (backend company-office-photos.service) */
export interface OfficePhotoLimits {
  maxPhotos: number;
  maxBytes: number;
  mimeTypes: readonly string[];
  minDimension: number;
  maxDimension: number;
  captionMax: number;
  locationMax: number;
}

/** The company's office photos, in page order, and the upload limits */
export interface OfficePhotoList {
  photos: OfficePhoto[];
  limits: OfficePhotoLimits;
}

/** A photo's caption and place; an empty one clears it */
export interface OfficePhotoText {
  caption?: string;
  location?: string;
}

export interface CompanyProfile {
  id: string;
  /** Null for an unclaimed company behind external jobs: it has no owner. */
  userId: string | null;
  /**
   * The onboarding wizard finished (22 Nov 2026): every browser and device
   * sends the employer to the dashboard, not the wizard.
   */
  onboardingCompletedAt?: string | null;
  /** The wizard's "Skip for now": never forced again, but it may be resumed. */
  onboardingSkippedAt?: string | null;
  /** NATIVE for a registered employer; EXTERNAL for one the external jobs engine created. */
  origin?: 'NATIVE' | 'EXTERNAL';
  claimStatus?: 'OWNED' | 'UNCLAIMED' | 'CLAIM_PENDING';
  /** Public SEO slug; null on companies that haven't been backfilled yet. */
  slug?: string | null;
  /** The company's own web domain, as verified or matched (staff views). */
  primaryDomain?: string | null;
  /** Listed in the public company search and directory. */
  publicSearchable?: boolean;
  /** Search engines may index the company's page. */
  seoIndexable?: boolean;
  /** Set when this company was merged into another (that one's id). */
  mergedIntoId?: string | null;
  accountType: AccountType | null;
  hiringType: HiringType | null;
  companyName: string;
  companyType: CompanyType | null;
  tagline: string | null;
  logo: string | null;
  logoVariants?: ImageVariants | null;
  coverImage: string | null;
  coverVariants?: ImageVariants | null;
  companyVideoUrl: string | null;
  industry: string | null;
  subIndustry: string | null;
  specialties: string[];
  companySize: string | null;
  employeeCount: number | null;
  numberOfOffices: number | null;
  description: string | null;
  whyWorkForUs: string | null;
  website: string | null;
  careersPageUrl: string | null;
  blogUrl: string | null;
  foundedYear: number | null;
  parentCompany: string | null;
  stockTicker: string | null;
  gstNumber: string | null;
  cinNumber: string | null;
  panNumber: string | null;
  llpinNumber: string | null;
  tanNumber: string | null;
  isVerified: boolean;
  /** Company integrity: CLEAR, UNDER_REVIEW (held: jobs paused, page hidden) or RESTRICTED */
  integrityStatus?: 'CLEAR' | 'UNDER_REVIEW' | 'RESTRICTED';
  /** While a hold or restriction hides the company: whether its page comes back when it ends */
  integrityPrevPublic?: boolean | null;
  integrityReason?: string | null;
  /** When the integrity status last changed, and the staff member who changed it */
  integrityUpdatedAt?: string | null;
  integrityUpdatedBy?: string | null;
  annualRevenueRange: string | null;
  fundingStage: FundingStage | null;
  totalFundingRaised: string | null;
  totalFundingRaisedAmount: number | string | null;
  fundingCurrency: string | null;
  investors: string[];
  productsServices: string[];
  techStack: string[];
  companyCulture: string | null;
  missionStatement: string | null;
  mission?: string | null;
  visionStatement: string | null;
  vision?: string | null;
  coreValues: string[];
  diversityStatement: string | null;
  employeeResourceGroups: string[];
  csrInitiatives: string | null;
  benefits: string[];
  structuredPerks: Array<{ category: string; perks: string[] }> | null;
  /**
   * What the company offers, from the catalogue (28 Nov 2026,
   * lib/benefits-catalog.ts); null until the picker saves one: the old chips
   * and perks by category are read until then (companyBenefitItems)
   */
  benefitItems?: BenefitItem[] | null;
  /**
   * Saved as a list of { title, description }; rows from before that may be
   * a { title: text } object. Read it through lib/company-profile's
   * workplacePolicyList, which handles both.
   */
  workplacePolicies: Array<{ title: string; description?: string }> | Record<string, string> | null;
  interviewProcess: string | null;
  awardsRecognitions: Array<{
    title: string;
    year?: number;
    issuer?: string;
    issuingOrg?: string;
    description?: string;
  }> | null;
  leadershipTeam: LeadershipEntry[] | null;
  employeeTestimonials: EmployeeTestimonialEntry[] | null;
  officePhotos: OfficePhotoEntry[] | null;
  socialLinks: {
    linkedin?: string;
    twitter?: string;
    facebook?: string;
    instagram?: string;
    youtube?: string;
    glassdoor?: string;
  } | null;
  contactEmail: string | null;
  contactPhone: string | null;
  contactPersonName: string | null;
  contactPersonDesignation: string | null;
  /** Show the contact person's name + designation as "Hiring team" on job pages. */
  showHiringTeam?: boolean;
  /** Share the full contact with candidates once shortlisted, in their application. */
  shareContactWithShortlisted?: boolean;
  /**
   * In Vendor Connect's employer marketplace (22 Nov 2026): recruitment vendors
   * find the company and can unlock the contact above. Defaults on.
   */
  openToVendors?: boolean;
  /**
   * Set by the admin user-detail endpoint when the four fields above were
   * blanked because the caller lacks `users.employers.company.contact` —
   * the private line the employer gave us, deliberately absent from every
   * public payload.
   */
  contactRedacted?: boolean;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  country: string | null;
  headquarters: string | null;
  locations: string[];
  additionalLocations?: string[] | null;
  latitude: number | null;
  longitude: number | null;
  verificationStatus?: string | null;
  linkedinUrl?: string | null;
  twitterUrl?: string | null;
  facebookUrl?: string | null;
  awards?: Array<{
    title: string;
    year?: number;
    issuingOrg?: string;
    description?: string;
  }> | null;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    avatar: string | null;
  };
}

export interface UpdateCompanyRequest {
  /** Company integrity: the matches confirmed as a different business (409 COMPANY_IDENTITY_CONFLICT) */
  identityAcknowledged?: string[];
  /** The onboarding wizard's last save: its Finish, or "Skip for now" (kept on the company) */
  onboarding?: 'completed' | 'skipped';
  accountType?: AccountType;
  hiringType?: HiringType;
  companyName?: string;
  companyType?: CompanyType;
  tagline?: string;
  industry?: string;
  subIndustry?: string;
  specialties?: string[];
  companySize?: string;
  employeeCount?: number;
  numberOfOffices?: number;
  description?: string;
  whyWorkForUs?: string;
  website?: string;
  careersPageUrl?: string;
  blogUrl?: string;
  companyVideoUrl?: string;
  foundedYear?: number;
  parentCompany?: string;
  stockTicker?: string;
  gstNumber?: string;
  cinNumber?: string;
  panNumber?: string;
  llpinNumber?: string;
  tanNumber?: string;
  annualRevenueRange?: string;
  fundingStage?: FundingStage;
  totalFundingRaised?: string;
  totalFundingRaisedAmount?: number;
  fundingCurrency?: string;
  investors?: string[];
  productsServices?: string[];
  techStack?: string[];
  companyCulture?: string;
  missionStatement?: string;
  visionStatement?: string;
  coreValues?: string[];
  diversityStatement?: string;
  employeeResourceGroups?: string[];
  csrInitiatives?: string;
  benefits?: string[];
  structuredPerks?: Array<{ category: string; perks: string[] }>;
  benefitItems?: BenefitItem[];
  workplacePolicies?: Record<string, string>;
  interviewProcess?: string;
  awardsRecognitions?: Array<{ title: string; year?: number; issuer?: string }>;
  leadershipTeam?: LeadershipEntry[];
  employeeTestimonials?: EmployeeTestimonialEntry[];
  officePhotos?: OfficePhotoEntry[];
  socialLinks?: {
    linkedin?: string;
    twitter?: string;
    facebook?: string;
    instagram?: string;
    youtube?: string;
    glassdoor?: string;
  };
  contactEmail?: string;
  contactPhone?: string;
  contactPersonName?: string;
  contactPersonDesignation?: string;
  showHiringTeam?: boolean;
  shareContactWithShortlisted?: boolean;
  openToVendors?: boolean;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
  headquarters?: string;
  locations?: string[];
  notificationPreferences?: {
    emailApplications?: boolean;
    emailMessages?: boolean;
    emailMarketing?: boolean;
    smsAlerts?: boolean;
    whatsappNotifications?: boolean;
    inAppNotifications?: boolean;
    fcmNotifications?: boolean;
    webPushNotifications?: boolean;
    weeklyDigest?: boolean;
  };
  /**
   * Settings → Privacy, "Show company profile": the company's page, its place
   * in the directory and company search (saved as `publicSearchable`; while a
   * review hides the company, kept for when it ends)
   */
  showCompanyProfile?: boolean;
}

export interface EmployerDashboard {
  activeJobsCount: number;
  totalApplications: number;
  shortlistedCount: number;
  profileViews: number;
  recentApplications: Array<{
    id: string;
    candidateName: string;
    jobTitle: string;
    status: string;
    appliedAt: string;
  }>;
  jobPerformance: Array<{
    jobId: string;
    jobTitle: string;
    views: number;
    /** Times shared (job shares) */
    shares?: number;
    applications: number;
  }>;
}

export interface EngagementMetrics {
  avgTimeToHireDays: number | null;
  funnel: {
    applied: number;
    viewed: number;
    shortlisted: number;
    interviewScheduled: number;
    offered: number;
    hired: number;
    rejected: number;
    withdrawn: number;
  };
  conversions: {
    appliedToViewed: number;
    viewedToShortlisted: number;
    shortlistedToInterview: number;
    interviewToOffered: number;
    offeredToHired: number;
    overallHireRate: number;
  };
  hiringVelocity: number;
  totalHires: number;
}

export interface EmployerAnalytics {
  summary: {
    totalJobsPosted: number;
    activeJobs: number;
    totalApplications: number;
    avgTimeToHireDays: number | null;
    overallHireRate: number;
    profileViews: number;
    savedCandidates: number;
    hiringVelocity: number;
  };
  previousPeriodSummary?: {
    totalJobsPosted: number;
    totalApplications: number;
    profileViews: number;
  } | null;
  funnel: Record<string, number>;
  trends: Array<{
    period: string;
    applications: number;
    profileViews: number;
    jobsPosted: number;
  }>;
  statusDistribution: Array<{ status: string; count: number }>;
  sourceDistribution: Array<{ source: string; count: number }>;
  topSkillsInDemand: Array<{ skill: string; count: number }>;
  salaryCompetitiveness: {
    yourAvg: { min: number; max: number };
    platformAvg: { min: number; max: number };
  };
  jobPerformance: Array<{
    jobId: string;
    title: string;
    views: number;
    /** Times shared (job shares); missing from a result cached before shares were counted */
    shares?: number;
    applications: number;
    hiredCount: number;
    conversionRate: number;
  }>;
  recentActivity: Array<{
    candidateName: string;
    jobTitle: string;
    status: string;
    date: string;
  }>;
  dayOfWeekDistribution?: Array<{ day: string; count: number }>;
  responseTimeDistribution?: Array<{ bucket: string; count: number }>;
  sourceEffectiveness?: Array<{
    source: string;
    total: number;
    interviews: number;
    offers: number;
    hires: number;
    interviewRate: number;
  }>;
  locationDistribution?: Array<{ location: string; count: number }>;
  timeToHireDistribution?: Array<{ bucket: string; count: number }>;
}

export interface CompanyProfileCompleteness {
  score: number;
  sections: {
    name: string;
    completed: boolean;
    weight: number;
  }[];
}
