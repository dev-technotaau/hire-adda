/**
 * The staff dashboard, GET /admin/dashboard (backend src/staff-dashboard),
 * and the System page, GET /admin/system. A part the viewer may not see is
 * left out; one that couldn't be counted is null, never 0.
 */

/** The last 24 hours, 7 days or 30 days */
export type PeriodDays = 1 | 7 | 30;

export interface Count {
  now: number;
  /** In the period before; null when its records begin later than that */
  before: number | null;
  /** Each of the charts' days (chartDays), oldest first */
  daily: number[];
}

export type FigureKey =
  | 'visits'
  | 'candidates'
  | 'employers'
  | 'activePeople'
  | 'applications'
  | 'employerSiteApplies'
  | 'revenue'
  | 'tickets'
  | 'contactMessages'
  | 'hiringEnquiries'
  | 'quoteRequests';

/** What each console says, in the order shown */
export interface ConsoleFigures {
  analytics: {
    searches: number | null;
    searchesNothing: number | null;
    agentRequests: number | null;
    jobShares: number | null;
    resumesRead: number | null;
  };
  people: {
    candidates: number | null;
    employers: number | null;
    teams: number | null;
    staff: number | null;
  };
  content: {
    employerJobs: number | null;
    applications: number | null;
    verifiedCompanies: number | null;
    reviews: number | null;
  };
  community: { posts: number | null; views: number | null; contacts: number | null };
  hiring: {
    vendors: number | null;
    vendorRequests: number | null;
    connects: number | null;
    assistedOpen: number | null;
  };
  support: {
    ticketsOpen: number | null;
    enquiriesOpen: number | null;
    /** The middle one of the replies in the period */
    firstReplySeconds: number | null;
  };
  whatsapp: {
    sent: number | null;
    delivered: number | null;
    received: number | null;
    lastMessage: string | null;
  };
  email: {
    sent: number | null;
    opened: number | null;
    bounced: number | null;
    contacts: number | null;
  };
  externalJobs: {
    engine: 'RUNNING' | 'PAUSED' | 'STOPPED' | 'OFF_IN_CODE' | null;
    engineSince: string | null;
    live: number | null;
    added: number | null;
    closed: number | null;
    lastAdded: string | null;
  };
  billing: {
    ordersPaid: number | null;
    ordersUnpaid: number | null;
    activePlans: number | null;
    subscriptions: number | null;
  };
}
export type ConsoleKey = keyof ConsoleFigures;

/** `behind`: it runs, with a backlog; `off`: switched off on purpose */
export type Working = 'up' | 'behind' | 'down' | 'off';
export interface SystemState {
  database: Working;
  search: Working;
  cache: Working;
  events: Working;
}

export type ActivityKind =
  | 'candidate'
  | 'employer'
  | 'job'
  | 'application'
  | 'employerSiteApply'
  | 'payment'
  | 'ticket'
  | 'contactMessage'
  | 'hiringEnquiry'
  | 'quoteRequest'
  | 'companyClaim';

export interface ActivityItem {
  kind: ActivityKind;
  id: string;
  at: string;
  who: string | null;
  what: string | null;
  company: string | null;
  paise?: number;
}

export interface StaffDashboardData {
  days: PeriodDays;
  from: string;
  to: string;
  /** yyyy-MM-dd, India's days, oldest first */
  chartDays: string[];
  figures: Partial<Record<FigureKey, Count | null>>;
  sources?: Array<{ source: string; medium: string; visits: number }> | null;
  jobsOpened?: Array<{
    path: string;
    title: string | null;
    company: string | null;
    visits: number;
  }> | null;
  searchesNothing?: Array<{ query: string; location: string | null; people: number }> | null;
  live: { visitors?: number; candidates?: number; employers?: number } | null;
  system: SystemState | null;
  consoles: { [K in ConsoleKey]?: Partial<ConsoleFigures[K]> | null };
}

/** What people did last (its own request: it names them, so each look is audited) */
export interface LatestActivity {
  items: ActivityItem[];
  /** Some of the latest things couldn't be read */
  incomplete: boolean;
}

// ── The System page ─────────────────────────────────────────────────────

export interface QueueSnapshot {
  name: string;
  waiting: number;
  active: number;
  delayed: number;
  completed: number;
  failed: number;
  /** False when Redis did not answer in time: the counts are unknown, not zero */
  reachable: boolean;
}

export interface SystemReport {
  checks: SystemState;
  /** The copy of the server that answered */
  server: { startedAt: string; memoryMb: number; node: string };
  events: { lag: Record<string, number> | null; totalLag: number | null };
  /** Events that couldn't be handled and wait for someone */
  deadLetters: number | null;
  queues: QueueSnapshot[];
  checkedAt: string;
}

export interface FailedJob {
  id: string;
  name: string;
  reason: string;
  attempts: number;
  failedAt: string | null;
}

export interface DeadLetter {
  id: string;
  originalTopic: string;
  partition: number;
  offset: string;
  error: string | null;
  timestamp: string;
  replayed: boolean;
  replayedAt: string | null;
  createdAt: string;
  /** What happened, e.g. user.registered; null when it can't be read */
  eventType: string | null;
  replayable: boolean;
}

export interface DeadLetterPage {
  items: DeadLetter[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface EventKind {
  eventType: string;
  count: number;
}

export interface RecentEvent {
  eventType: string;
  topic: string;
  key: string | null;
  timestamp: string;
}
