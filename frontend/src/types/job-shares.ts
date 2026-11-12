/**
 * Job shares (/super-admin/job-shares): the shapes the backend answers with
 * (backend/src/services/job-share.service.ts).
 */

export type JobShareChannelKey =
  | 'WHATSAPP'
  | 'LINKEDIN'
  | 'X'
  | 'FACEBOOK'
  | 'TELEGRAM'
  | 'EMAIL'
  | 'COPY_LINK'
  | 'NATIVE';

export interface JobSharesQuery {
  from?: string;
  to?: string;
  channel?: string;
  surface?: string;
  role?: string;
  origin?: string;
  jobId?: string;
  sharerId?: string;
  limit?: number;
}

export interface JobShareListQuery extends JobSharesQuery {
  status?: 'SHARED' | 'CANCELLED';
  q?: string;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface ShareBreakdownRow {
  key: string;
  shares: number;
  opens: number;
  openedShares: number;
  applied: number;
  clickedOut: number;
}

export interface JobSharesSummary {
  from: string;
  to: string;
  shares: number;
  sharers: number;
  cancelled: number;
  opens: number;
  people: number;
  openedShares: number;
  openRate: number | null;
  signedUp: number;
  signedIn: number;
  applied: number;
  clickedOut: number;
  saved: number;
  appliedElsewhere: number;
  reshares: number;
  byDay: Array<{ day: string; shares: number; opens: number }>;
  byChannel: ShareBreakdownRow[];
  bySurface: ShareBreakdownRow[];
  byRole: ShareBreakdownRow[];
  byOrigin: ShareBreakdownRow[];
}

export interface TopSharedJob {
  jobId: string;
  title: string;
  company: string | null;
  origin: string;
  status: string;
  slug: string | null;
  shares: number;
  opens: number;
  people: number;
  applied: number;
  clickedOut: number;
  saved: number;
}

export interface TopSharer {
  userId: string;
  name: string;
  email: string;
  role: string;
  shares: number;
  opens: number;
  people: number;
  applied: number;
  clickedOut: number;
}

export interface JobSharesLists {
  jobs: TopSharedJob[];
  sharers: TopSharer[];
}

export interface ShareUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface JobShareRow {
  id: string;
  code: string;
  createdAt: string;
  channel: string;
  surface: string;
  status: string;
  sharer: ShareUser | null;
  guestTag: string | null;
  job: {
    id: string;
    title: string;
    company: string | null;
    origin: string;
    status: string;
    slug: string | null;
  };
  opens: number;
  people: number;
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
  signedUp: number;
  signedIn: number;
  applied: number;
  clickedOut: number;
  saved: number;
  reshares: number;
  fromShare: boolean;
}

export interface JobShareList {
  items: JobShareRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ShareOpener {
  key: string;
  user: ShareUser | null;
  kind: 'ACCOUNT' | 'GUEST' | 'UNKNOWN';
  guestTag: string | null;
  opens: number;
  firstOpenedAt: string;
  lastOpenedAt: string;
  devices: string[];
  referrers: string[];
  signedUp: boolean;
  signedIn: boolean;
  saved: string | null;
  applied: { at: string; status: string } | null;
  clickedOut: string | null;
  otherApplications: Array<{ jobId: string; title: string; at: string }>;
}

export type ShareTimelineKind =
  | 'SHARED'
  | 'OPENED'
  | 'OPENED_BY_SHARER'
  | 'SIGNED_UP'
  | 'SIGNED_IN'
  | 'SAVED'
  | 'APPLIED'
  | 'CLICKED_OUT'
  | 'APPLIED_ELSEWHERE'
  | 'RESHARED';

export interface ShareTimelineEntry {
  at: string;
  kind: ShareTimelineKind;
  who: string;
  detail: string | null;
  shareId?: string;
  jobId?: string;
}

export interface JobShareDetail {
  id: string;
  code: string;
  createdAt: string;
  channel: string;
  surface: string;
  status: string;
  sharer: ShareUser | null;
  guestTag: string | null;
  job: {
    id: string;
    title: string;
    slug: string | null;
    status: string;
    origin: string;
    location: string | null;
    company: { id: string; name: string; slug: string | null } | null;
  };
  parent: { id: string; code: string; channel: string; createdAt: string; sharer: string } | null;
  reshares: Array<{
    id: string;
    code: string;
    channel: string;
    createdAt: string;
    sharer: string;
    opens: number;
  }>;
  totals: {
    opens: number;
    selfOpens: number;
    people: number;
    signedUp: number;
    signedIn: number;
    saved: number;
    applied: number;
    clickedOut: number;
    appliedElsewhere: number;
    reshares: number;
  };
  people: ShareOpener[];
  timeline: ShareTimelineEntry[];
}

export type JobShareSummaryForJob = Omit<
  JobSharesSummary,
  'byDay' | 'bySurface' | 'byRole' | 'byOrigin'
> & { recent: JobShareRow[] };
