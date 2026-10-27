import type { CompanyCard, SupportSubmissionContext, WebCompanyInfo } from './ticket';

export type HiringEnquiryStatus =
  | 'NEW'
  | 'CONTACTED'
  | 'QUALIFIED'
  | 'PROPOSAL_SENT'
  | 'WON'
  | 'LOST'
  | 'SPAM';

export type EnquiryService =
  | 'JOB_POSTING'
  | 'CV_DATABASE'
  | 'ASSISTED_HIRING'
  | 'BULK_HIRING'
  | 'CAMPUS_HIRING'
  | 'EMPLOYER_BRANDING'
  | 'VENDOR_CONNECT'
  | 'OTHER';

export type EnquiryTimeline = 'IMMEDIATE' | 'WITHIN_MONTH' | 'WITHIN_QUARTER' | 'EXPLORING';

export interface CreateHiringEnquiryRequest {
  contactName: string;
  email: string;
  phone: string;
  designation?: string;
  companyName: string;
  companyWebsite?: string;
  companySize?: string;
  industry?: string;
  hiringFor: string;
  positions?: number;
  locations?: string[];
  timeline?: EnquiryTimeline;
  workMode?: 'ONSITE' | 'HYBRID' | 'REMOTE' | 'MIXED';
  experienceLevel?: 'FRESHER' | 'JUNIOR' | 'MID' | 'SENIOR' | 'LEADERSHIP' | 'MIXED';
  budgetRange?: string;
  services?: EnquiryService[];
  message?: string;
  preferredContact?: 'EMAIL' | 'PHONE' | 'WHATSAPP';
  callbackWindow?: 'MORNING' | 'AFTERNOON' | 'EVENING' | 'ANYTIME';
  context?: SupportSubmissionContext;
  website?: string;
  'cf-turnstile-response'?: string;
}

export interface HiringEnquiry {
  id: string;
  enquiryNumber: string;
  status: HiringEnquiryStatus;
  userId: string | null;
  companyProfileId: string | null;
  contactName: string;
  email: string;
  phone: string | null;
  designation: string | null;
  companyName: string;
  companyWebsite: string | null;
  companySize: string | null;
  industry: string | null;
  hiringFor: string;
  positions: number | null;
  locations: string[];
  timeline: EnquiryTimeline | null;
  workMode: string | null;
  experienceLevel: string | null;
  budgetRange: string | null;
  services: EnquiryService[];
  message: string | null;
  preferredContact: string | null;
  callbackWindow: string | null;
  emailDomain: string | null;
  leadScore: number;
  estimatedValue: number | null;
  assignedToId: string | null;
  assignedTo?: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email?: string;
  } | null;
  followUpAt: string | null;
  firstContactDueAt: string | null;
  firstContactedAt: string | null;
  lastContactedAt: string | null;
  closedAt: string | null;
  lostReason: string | null;
  convertedFromTicketId: string | null;
  sourceSurface: string | null;
  sourceContext: string | null;
  sourceUrl: string | null;
  sourcePageTitle: string | null;
  previousUrl: string | null;
  referrer: string | null;
  clientMeta?: Record<string, string> | null;
  createdAt: string;
  updatedAt: string;
  companyProfile?: (Partial<CompanyCard> & { id: string; companyName: string }) | null;
  _count?: { activities: number };
}

export interface HiringEnquiryActivity {
  id: string;
  type: string;
  body: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; firstName: string | null; lastName: string | null } | null;
}

export interface HiringEnquiryDetail extends HiringEnquiry {
  user: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    role: string;
    avatar: string | null;
    createdAt: string;
    lastLoginAt: string | null;
    isEmailVerified: boolean;
  } | null;
  activities: HiringEnquiryActivity[];
  accountByEmail: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    role: string;
    avatar: string | null;
  } | null;
  related: {
    quotes: Array<{ id: string; companyName: string; status: string; createdAt: string }>;
    assistedHiring: Array<{ id: string; roleTitle: string; status: string; createdAt: string }>;
    tickets: Array<{
      id: string;
      ticketNumber: string;
      subject: string;
      status: string;
      createdAt: string;
    }>;
    enquiries: Array<{
      id: string;
      enquiryNumber: string;
      companyName: string;
      status: HiringEnquiryStatus;
      createdAt: string;
    }>;
  };
  insight: {
    domain: string | null;
    emailKind: 'work' | 'personal' | 'disposable' | 'unknown';
    company: CompanyCard | null;
    web: WebCompanyInfo | null;
  } | null;
  labels: { services: string[]; timeline: string | null; callbackWindow: string | null };
}

export interface HiringEnquiryStats {
  byStatus: Array<{ status: HiringEnquiryStatus; label: string; count: number }>;
  open: number;
  unassigned: number;
  dueFollowUps: number;
  overdueFirstContact: number;
  last30Days: number;
  won30Days: number;
  winRate: number | null;
  avgFirstContactHours: number | null;
}

export interface MyHiringEnquiry {
  id: string;
  enquiryNumber: string;
  companyName: string;
  hiringFor: string;
  status: HiringEnquiryStatus;
  statusLabel: string;
  createdAt: string;
  updatedAt: string;
  assignedTo: { firstName: string | null } | null;
}

export interface HiringEnquiryFilters {
  page?: number;
  limit?: number;
  status?: HiringEnquiryStatus | 'OPEN';
  assignedToId?: string;
  search?: string;
  service?: string;
  timeline?: string;
  followUp?: 'due';
  sort?: 'created' | 'score' | 'followUp' | 'updated';
  /** A column sorted from the table header; wins over `sort` */
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export const ENQUIRY_STATUS_LABELS: Record<HiringEnquiryStatus, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  QUALIFIED: 'Qualified',
  PROPOSAL_SENT: 'Proposal sent',
  WON: 'Won',
  LOST: 'Lost',
  SPAM: 'Spam',
};

export const ENQUIRY_STATUS_COLORS: Record<HiringEnquiryStatus, string> = {
  NEW: 'text-[var(--info)] bg-[var(--info-light)]',
  CONTACTED: 'text-primary bg-primary-light',
  QUALIFIED: 'text-[var(--warning)] bg-[var(--warning-light)]',
  PROPOSAL_SENT: 'text-violet-700 bg-violet-50',
  WON: 'text-[var(--success)] bg-[var(--success-light)]',
  LOST: 'text-[var(--error)] bg-[var(--error-light)]',
  SPAM: 'text-[var(--text-muted)] bg-[var(--bg-secondary)]',
};

export const ENQUIRY_SERVICE_OPTIONS: Array<{ value: EnquiryService; label: string }> = [
  { value: 'JOB_POSTING', label: 'Job posting' },
  { value: 'CV_DATABASE', label: 'Resume database' },
  { value: 'ASSISTED_HIRING', label: 'Assisted hiring (we shortlist for you)' },
  { value: 'BULK_HIRING', label: 'Bulk hiring' },
  { value: 'CAMPUS_HIRING', label: 'Campus hiring' },
  { value: 'EMPLOYER_BRANDING', label: 'Employer branding' },
  { value: 'VENDOR_CONNECT', label: 'Recruitment partners (Vendor Connect)' },
  { value: 'OTHER', label: 'Something else' },
];

export const ENQUIRY_TIMELINE_OPTIONS: Array<{ value: EnquiryTimeline; label: string }> = [
  { value: 'IMMEDIATE', label: 'Immediately' },
  { value: 'WITHIN_MONTH', label: 'Within a month' },
  { value: 'WITHIN_QUARTER', label: 'Within 3 months' },
  { value: 'EXPLORING', label: 'Just exploring' },
];

export const COMPANY_SIZE_OPTIONS = [
  { value: '1-10', label: '1–10 employees' },
  { value: '11-50', label: '11–50 employees' },
  { value: '51-200', label: '51–200 employees' },
  { value: '201-500', label: '201–500 employees' },
  { value: '501-1000', label: '501–1,000 employees' },
  { value: '1000+', label: '1,000+ employees' },
];
