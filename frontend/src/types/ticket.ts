export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'AWAITING_REPLY' | 'RESOLVED' | 'CLOSED';
export type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
/** Labels, audiences and order: constants/support-categories.ts */
export type TicketCategory =
  | 'GENERAL'
  | 'ACCOUNT'
  | 'BILLING'
  | 'TECHNICAL'
  | 'BUG_REPORT'
  | 'FEATURE_REQUEST'
  | 'JOB_POSTING'
  | 'APPLICATION'
  | 'VERIFICATION'
  | 'OTHER'
  | 'LOGIN_ACCESS'
  | 'PROFILE_RESUME'
  | 'JOB_SEARCH'
  | 'CANDIDATE_SEARCH'
  | 'COMPANY_PROFILE'
  | 'TEAM_ACCESS'
  | 'PAYMENT_ISSUE'
  | 'REFUND'
  | 'SUBSCRIPTION'
  | 'NOTIFICATIONS'
  | 'PRIVACY_DATA'
  | 'SAFETY_FRAUD'
  | 'FEEDBACK'
  | 'PARTNERSHIP';
export type TicketSatisfaction = 'SATISFIED' | 'NEUTRAL' | 'NOT_SATISFIED';
export type TicketAudience = 'CANDIDATE' | 'EMPLOYER' | 'GUEST' | 'ADMIN';
export type PreferredContact = 'EMAIL' | 'PHONE' | 'WHATSAPP';
export type CallbackWindow = 'MORNING' | 'AFTERNOON' | 'EVENING' | 'ANYTIME';

/** A file sent with a ticket or reply. The bytes come from the API, never a storage link. */
export interface TicketAttachment {
  id: string;
  messageId: string | null;
  kind: 'SCREENSHOT' | 'FILE';
  fileName: string;
  mimeType: string;
  size: number;
  isInternal: boolean;
  isImage: boolean;
  createdAt: string;
}

/** Browser details recorded with a ticket (staff only). */
export interface TicketClientMeta {
  locale?: string;
  timezone?: string;
  viewport?: string;
  screen?: string;
  platform?: string;
  colorScheme?: string;
  userAgent?: string;
  browser?: string;
  device?: string;
  os?: string;
  ip?: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  subject: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  category: TicketCategory;
  userId: string | null;
  guestName: string | null;
  guestEmail: string | null;
  assignedToId: string | null;
  assignedTo?: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email?: string;
  } | null;
  user?: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    role: string;
    avatar?: string | null;
  } | null;
  satisfaction: TicketSatisfaction | null;
  satisfactionComment: string | null;
  satisfactionAt?: string | null;
  satisfactionSource?: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  firstResponseAt: string | null;
  createdAt: string;
  updatedAt: string;
  messages?: TicketMessage[];
  _count?: { messages: number; attachments?: number };

  // Where it was sent from (staff see all of these; requesters some)
  source?: 'WEB' | 'EMAIL' | 'STAFF' | 'API';
  sourceSurface?: string | null;
  sourceContext?: string | null;
  sourceForm?: string | null;
  sourceUrl?: string | null;
  sourcePageTitle?: string | null;
  previousUrl?: string | null;
  referrer?: string | null;
  clientMeta?: TicketClientMeta | null;
  audience?: TicketAudience | null;
  requesterPhone?: string | null;
  preferredContact?: PreferredContact | null;
  callbackWindow?: CallbackWindow | null;
  emailDomain?: string | null;
  tags?: string[];

  // Service levels
  firstResponseDueAt?: string | null;
  resolutionDueAt?: string | null;
  firstResponseBreachedAt?: string | null;
  resolutionBreachedAt?: string | null;

  // Activity
  lastRequesterReplyAt?: string | null;
  lastAgentReplyAt?: string | null;
  reopenCount?: number;
  /** Last reopen after a resolution: a new review round */
  reopenedAt?: string | null;
  /** When the current wait on the requester began */
  awaitingSince?: string | null;
  awaitingReminderSentAt?: string | null;
  autoReplyCount?: number;
  surveyDueAt?: string | null;
  surveySentAt?: string | null;

  // Triage
  isSpam?: boolean;
  spamMarkedAt?: string | null;
  mergedIntoId?: string | null;
  mergedInto?: { id: string; ticketNumber: string; subject: string } | null;
  mergedFrom?: Array<{ id: string; ticketNumber: string; subject: string; createdAt: string }>;
  convertedEnquiryId?: string | null;

  // Shaped by the API
  requesterName?: string;
  requesterEmail?: string | null;
  attachmentCount?: number;
}

export interface TicketMessage {
  id: string;
  ticketId: string;
  senderId: string | null;
  senderType: 'USER' | 'ADMIN' | 'SYSTEM' | 'GUEST';
  senderName: string;
  subject?: string | null;
  body: string;
  isInternal: boolean;
  channel?: 'WEB' | 'EMAIL' | 'SYSTEM' | 'AUTO' | 'STAFF';
  isAutoReply?: boolean;
  macroId?: string | null;
  attachments?: TicketAttachment[];
  createdAt: string;
}

/** Where a form sat when it was sent (lib/support-context.ts). */
export interface SupportSubmissionContext {
  surface?: string;
  context?: string;
  form?: string;
  pageUrl?: string;
  pageTitle?: string;
  previousUrl?: string;
  referrer?: string;
  client?: {
    locale?: string;
    timezone?: string;
    viewport?: string;
    screen?: string;
    platform?: string;
    colorScheme?: string;
  };
}

/** A file waiting to be sent, with how it got there. */
export interface PendingAttachment {
  id: string;
  file: File;
  kind: 'SCREENSHOT' | 'FILE';
  previewUrl: string | null;
}

export interface CreateTicketRequest {
  subject: string;
  description: string;
  category?: TicketCategory;
  priority?: TicketPriority;
  phone?: string;
  preferredContact?: PreferredContact;
  callbackWindow?: CallbackWindow;
  context?: SupportSubmissionContext;
  attachments?: PendingAttachment[];
  turnstileToken?: string;
  /** Honeypot */
  website?: string;
}

export interface CreateGuestTicketRequest extends CreateTicketRequest {
  name: string;
  email: string;
}

export interface GuestTicketCreated {
  id: string | null;
  ticketNumber: string | null;
  trackUrl?: string;
}

export interface TicketStats {
  total: number;
  open: number;
  inProgress: number;
  awaitingReply: number;
  resolved: number;
  closed: number;
  avgResponseTimeHours: number;
  satisfactionRate: number;
  todayNew: number;
  todayResolved: number;
  unassigned?: number;
  slaBreachedOpen?: number;
  spam?: number;
}

export interface TicketAnalytics {
  byCategory: { category: TicketCategory; count: number }[];
  byStatus: { status: TicketStatus; count: number }[];
  bySatisfaction: { satisfaction: TicketSatisfaction | null; count: number }[];
  bySource?: { surface: string | null; label: string; count: number }[];
  byAudience?: { audience: string; count: number }[];
  byPriority?: { priority: TicketPriority; count: number }[];
  dailyVolume: { date: string; created: number; resolved: number }[];
  sla?: {
    firstResponseMet: number;
    firstResponseMissed: number;
    firstResponseRate: number | null;
    resolutionMet: number;
    resolutionMissed: number;
    resolutionRate: number | null;
  };
  csatByCategory?: {
    category: TicketCategory;
    rated: number;
    satisfied: number;
    rate: number | null;
  }[];
  survey?: { sent: number; answered: number; responseRate: number | null };
  agents?: Array<{
    id: string;
    name: string;
    assigned: number;
    resolved: number;
    openNow: number;
    avgFirstResponseHours: number | null;
    csatRate: number | null;
  }>;
  backlog?: { underDay: number; oneToThree: number; threeToSeven: number; overWeek: number };
  escalatedTickets: SupportTicket[];
  recentFeedback?: Array<{
    id: string;
    ticketNumber: string;
    subject: string;
    category: TicketCategory;
    satisfaction: TicketSatisfaction;
    satisfactionComment: string | null;
    satisfactionAt: string | null;
    satisfactionSource: string | null;
    assignedTo: { firstName: string | null; lastName: string | null } | null;
  }>;
}

export interface TicketListFilters {
  page?: number;
  limit?: number;
  status?: TicketStatus | 'ACTIVE';
  priority?: TicketPriority;
  category?: TicketCategory;
  /** An agent id, "me" or "unassigned" */
  assignedToId?: string;
  search?: string;
  surface?: string;
  audience?: TicketAudience;
  tag?: string;
  sla?: 'breached' | 'due_soon';
  spam?: 'exclude' | 'only' | 'include';
  sort?: 'updated' | 'created' | 'priority' | 'due';
  /** A column sorted from the table header; wins over `sort` */
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

/** The emailed ticket link (/support/ticket/[number]). */
export interface PublicTicket {
  id: string;
  ticketNumber: string;
  subject: string;
  category: TicketCategory;
  status: TicketStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
  /** This resolution's review (null once a reopen started a new round) */
  satisfaction: TicketSatisfaction | null;
  satisfactionComment: string | null;
  /** The review of an earlier resolution, before the ticket was reopened */
  previousSatisfaction: TicketSatisfaction | null;
  canRate: boolean;
  mergedInto: { ticketNumber: string } | null;
  requesterName: string;
  requiresSignIn: boolean;
  signInUrl?: string;
  messages: TicketMessage[];
}

// ── Agent tools ──

export interface TicketMacro {
  id: string;
  title: string;
  body: string;
  shortcut: string | null;
  categories: TicketCategory[];
  audiences: TicketAudience[];
  keywords: string[];
  setStatus: TicketStatus | null;
  setPriority: TicketPriority | null;
  addTags: string[];
  isActive: boolean;
  usageCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MacroPlaceholder {
  key: string;
  label: string;
}

export interface ReplyAssist {
  macros: Array<{
    id: string;
    title: string;
    shortcut: string | null;
    categories: TicketCategory[];
    setStatus: TicketStatus | null;
    setPriority: TicketPriority | null;
    addTags: string[];
    usageCount: number;
    /** Filled in for this ticket */
    html: string;
  }>;
  suggestions: Array<{
    id: string;
    title: string;
    shortcut: string | null;
    score: number;
    reasons: string[];
  }>;
  similar: Array<{
    ticketId: string;
    ticketNumber: string;
    subject: string;
    category: TicketCategory;
    resolvedAt: string | null;
    satisfaction: TicketSatisfaction | null;
    similarity: number;
    replyHtml: string;
    replyExcerpt: string;
  }>;
}

export interface TicketAutomationRule {
  id: string;
  name: string;
  description: string | null;
  trigger: 'TICKET_CREATED' | 'REQUESTER_REPLIED';
  isActive: boolean;
  sortOrder: number;
  categories: TicketCategory[];
  audiences: TicketAudience[];
  surfaces: string[];
  priorities: TicketPriority[];
  keywords: string[];
  keywordScope: 'SUBJECT' | 'BODY' | 'BOTH';
  businessHours: 'ANY' | 'INSIDE' | 'OUTSIDE';
  replyBody: string | null;
  setPriority: TicketPriority | null;
  assignToId: string | null;
  addTags: string[];
  timesFired: number;
  lastFiredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

type ByPriority = Record<TicketPriority, number>;

export interface SupportSettings {
  businessHours: {
    timezone: string;
    days: number[];
    start: string;
    end: string;
    holidays: string[];
  };
  sla: {
    enabled: boolean;
    firstResponseHours: ByPriority;
    resolutionHours: ByPriority;
    businessHoursOnly: boolean;
    notifyOnBreach: boolean;
  };
  survey: {
    enabled: boolean;
    delayMinutes: number;
    notifySuperAdmins: 'ALL' | 'NEGATIVE' | 'NONE';
  };
  autoClose: {
    enabled: boolean;
    resolvedAfterDays: number;
    awaitingReminderDays: number;
    awaitingCloseDays: number;
  };
  assignment: { mode: 'MANUAL' | 'ROUND_ROBIN'; agentIds: string[] };
  alerts: { newTicket: 'QUEUE' | 'ASSIGNEE'; extraEmails: string[] };
  autoReply: { enabled: boolean; maxPerTicket: number };
  enquiries: { defaultAssigneeId: string | null; extraEmails: string[]; firstContactHours: number };
}

/** The requester and company cards (GET /tickets/:id/insights). */
export interface CompanyCard {
  source: 'HIRE_ADDA';
  id: string;
  userId: string | null;
  slug: string | null;
  companyName: string;
  logo: string | null;
  isVerified: boolean;
  industry: string | null;
  companySize: string | null;
  website: string | null;
  city: string | null;
  state: string | null;
  origin: string;
  claimStatus: string;
  primaryDomain: string | null;
  createdAt: string;
  _count: { jobs: number; teamMembers: number };
}

export interface WebCompanyInfo {
  domain: string;
  url: string;
  name: string | null;
  description: string | null;
  iconDataUri: string | null;
  fetchedAt: string;
}

export interface TicketInsights {
  email: string | null;
  emailKind: 'work' | 'personal' | 'disposable' | 'unknown';
  domain: string | null;
  requester: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    role: string;
    avatar: string | null;
    mobileNumber: string | null;
    isEmailVerified: boolean;
    isMobileVerified: boolean;
    isActive: boolean;
    isSuspended: boolean;
    createdAt: string;
    lastLoginAt: string | null;
    candidateProfile: {
      headline: string | null;
      profileImage: string | null;
      city: string | null;
      state: string | null;
      experienceYears: number | null;
      currentRole: string | null;
    } | null;
    companyProfile: CompanyCard | null;
    plans: Array<{ name: string; code: string; validUntil: string }>;
    ticketCount: number;
    enquiryCount: number;
    matchedByEmail: boolean;
  } | null;
  company: CompanyCard | null;
  web: WebCompanyInfo | null;
  history: Array<{
    id: string;
    ticketNumber: string;
    subject: string;
    status: TicketStatus;
    category: TicketCategory;
    createdAt: string;
    satisfaction: TicketSatisfaction | null;
  }>;
  enquiries: Array<{
    id: string;
    enquiryNumber: string;
    companyName: string;
    status: string;
    createdAt: string;
  }>;
}

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In Progress',
  AWAITING_REPLY: 'Awaiting Reply',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

export const TICKET_PRIORITY_LABELS: Record<TicketPriority, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  URGENT: 'Urgent',
};

export { TICKET_CATEGORY_LABELS } from '@/constants/support-categories';

export const TICKET_STATUS_COLORS: Record<TicketStatus, string> = {
  OPEN: 'text-[var(--info)] bg-[var(--info-light)]',
  IN_PROGRESS: 'text-[var(--warning)] bg-[var(--warning-light)]',
  AWAITING_REPLY: 'text-primary bg-primary-light',
  RESOLVED: 'text-[var(--success)] bg-[var(--success-light)]',
  CLOSED: 'text-[var(--text-muted)] bg-[var(--bg-secondary)]',
};

export const TICKET_PRIORITY_COLORS: Record<TicketPriority, string> = {
  LOW: 'text-[var(--text-muted)] bg-[var(--bg-secondary)]',
  MEDIUM: 'text-[var(--info)] bg-[var(--info-light)]',
  HIGH: 'text-[var(--warning)] bg-[var(--warning-light)]',
  URGENT: 'text-[var(--error)] bg-[var(--error-light)]',
};

/**
 * An admin a ticket can be assigned to.
 *
 * Deliberately minimal — the assignee picker needs a name and an id, and the
 * endpoint behind it exists specifically so the admin roster is NOT
 * enumerable through the general user-listing API.
 */
export interface TicketAgent {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
}
