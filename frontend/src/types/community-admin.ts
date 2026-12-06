import type { BenefitItem } from '@/lib/benefits-catalog';
import type { PostBackground } from '@/lib/community/palette';
import type {
  CommunityMediaKind,
  CommunityPost,
  CommunityPostType,
  CommunitySort,
  CommunityView,
  ImageSize,
  NotUsefulReason,
  PollResults,
  Publisher,
  ReportReason,
} from '@/lib/community/types';

/**
 * The community feed in the panel (docs/community-feed/PLAN.md 6). Keep in
 * step with backend/src/community: content.ts for a post's content,
 * list.ts and staff-post.ts for what the lists and pages read.
 */

export type PostStatus = 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'ARCHIVED' | 'TRASHED';
export type PayPeriod = 'YEAR' | 'MONTH' | 'DAY' | 'HOUR';
export type PollResultsWhen = 'ALWAYS' | 'AFTER_VOTE' | 'AFTER_END';

export interface PublisherContent {
  name: string;
  line: string;
  kind: 'PERSON' | 'COMPANY';
}

export interface MediaContent {
  id: string;
  alt: string;
  caption: string;
  coverId: string | null;
}

export interface FileContent {
  id: string;
  title: string;
}

export interface PollContent {
  question: string;
  options: Array<{ key: string; text: string }>;
  multiple: boolean;
  results: PollResultsWhen;
  closesAt: string | null;
}

export interface LinkContent {
  url: string;
  title: string;
  description: string;
  site: string;
  pictureId: string | null;
}

export interface ContactContent {
  name: string;
  title: string;
  phone: string;
  whatsapp: string;
  email: string;
  bestTime: string;
}

export interface RoleContent {
  title: string;
  openings: number | null;
  department: string;
  jobType: string | null;
  workMode: string | null;
  shift: string | null;
  places: string[];
  experienceMin: number | null;
  experienceMax: number | null;
  freshers: boolean;
  education: string | null;
  degrees: string[];
  subjects: string[];
  batches: number[];
  skills: string[];
  goodSkills: string[];
  languages: string[];
  certificates: string[];
  licence: string | null;
  joining: string;
  ageMin: number | null;
  ageMax: number | null;
  gender: string | null;
  payMin: number | null;
  payMax: number | null;
  currency: string;
  payPeriod: PayPeriod | null;
  payHidden: boolean;
  payNegotiable: boolean;
  incentives: string;
  responsibilities: string;
  requirements: string;
  benefits: string;
  benefitItems: BenefitItem[];
  travel: boolean;
  accommodation: boolean;
  bond: string;
}

export interface WalkInContent {
  on: boolean;
  from: string | null;
  to: string | null;
  timeFrom: string;
  timeTo: string;
  venue: string;
  mapUrl: string;
  documents: string;
}

export interface RequirementContent {
  companyName: string;
  companyHidden: boolean;
  industry: string;
  about: string;
  website: string;
  agencyName: string;
  roles: RoleContent[];
  walkIn: WalkInContent;
  interviewRounds: string;
  interviewMode: string;
  applyUrl: string;
  applyText: string;
  applyBy: string | null;
  applyNote: string;
  reference: string;
}

export interface PostContent {
  type: CommunityPostType;
  headline: string;
  body: string;
  background: PostBackground | null;
  publisher: PublisherContent | null;
  labels: string[];
  hashtags: string[];
  place: string;
  media: MediaContent[];
  files: FileContent[];
  poll: PollContent | null;
  video: string;
  link: LinkContent | null;
  button: { text: string; url: string } | null;
  contacts: ContactContent[];
  contactConsent: boolean;
  endsOn: string | null;
  pin: boolean;
  source: string;
  notes: string;
  requirement: RequirementContent | null;
}

/** An upload, as the editor shows it */
export interface MediaView {
  id: string;
  kind: CommunityMediaKind;
  status: 'PROCESSING' | 'READY' | 'FAILED';
  url: string | null;
  sizes: ImageSize[];
  still: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  pages: number | null;
  mimeType: string;
  size: number;
  fileName: string | null;
  blur: string | null;
  error: string | null;
}

/** Something wrong with a post, or worth a look */
export interface PostIssue {
  code: string;
  /** Where it is, as a path into the content ("requirement.roles.0.title") */
  field: string;
  message: string;
  /** A super admin may publish anyway, with a reason */
  overridable?: boolean;
}

export interface PostChecks {
  errors: PostIssue[];
  warnings: PostIssue[];
  /** Numbers and emails in the text that no contact has yet */
  offered: Array<{ field: 'phone' | 'whatsapp' | 'email'; value: string }>;
  duplicates: Array<{
    id: string;
    number: number;
    headline: string;
    publishedAt: string | null;
    status: PostStatus;
  }>;
}

export interface SavedState {
  id: string;
  number: number;
  status: PostStatus;
  version: number;
  url: string | null;
  updatedAt: string;
  scheduledAt: string | null;
  pendingAt: string | null;
}

export interface Person {
  id: string;
  name: string;
}

export interface PostCounts {
  views: number;
  visitors: number;
  useful: number;
  notUseful: number;
  reasons: Partial<Record<NotUsefulReason | 'NONE', number>>;
  shares: number;
  shareOpens: number;
  channels: Record<string, { shares: number; opens: number }>;
  contacts: number;
  calls: number;
  whatsapps: number;
  emails: number;
  applies: number;
  links: number;
  votes: number;
  reports: number;
  openReports: number;
}

export interface StaffRow {
  id: string;
  number: number;
  type: CommunityPostType;
  status: PostStatus;
  version: number;
  post: CommunityPost;
  url: string | null;
  source: string | null;
  notes: string;
  createdBy: Person | null;
  updatedBy: Person | null;
  publishedBy: Person | null;
  scheduledBy: Person | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  feedAt: string | null;
  repostedAt: string | null;
  editedAt: string | null;
  endsAt: string | null;
  closedAt: string | null;
  closedReason: string | null;
  archiveDueAt: string | null;
  scheduledAt: string | null;
  scheduleProblem: 'FAILED' | 'MISSED' | null;
  scheduleNote: string | null;
  archivedAt: string | null;
  archivedFrom: PostStatus | null;
  trashedAt: string | null;
  trashedFrom: PostStatus | null;
  deletedOn: string | null;
  hiddenByReportsAt: string | null;
  pending: { at: string; by: Person | null } | null;
  batch: { id: string; name: string } | null;
  canEdit: boolean;
  counts: PostCounts;
}

export interface StaffPost extends StaffRow {
  content: PostContent;
  edits: PostContent | null;
  editedParts: string[];
  media: Record<string, MediaView>;
  contactConsent: { by: Person | null; at: string } | null;
  override: { reason: string; by: Person | null; at: string } | null;
  poll: {
    voters: number;
    options: Array<{ key: string; text: string; votes: number }>;
    closesAt: string | null;
    endedAt: string | null;
  } | null;
}

export const LIST_SORTS = [
  'date',
  'created',
  'number',
  'ends',
  'views',
  'visitors',
  'useful',
  'notUseful',
  'shares',
  'shareOpens',
  'contacts',
  'calls',
  'whatsapps',
  'emails',
  'applies',
  'links',
  'votes',
  'reports',
] as const;
export type ListSort = (typeof LIST_SORTS)[number];

type YesNo = 'yes' | 'no';

export interface ListFilters {
  status: PostStatus;
  q?: string;
  type?: CommunityPostType;
  publisher?: string;
  author?: string;
  label?: string;
  place?: string;
  source?: string;
  media?: YesNo;
  open?: YesNo;
  pinned?: YesNo;
  reported?: YesNo;
  problem?: YesNo;
  batch?: string;
  from?: string;
  to?: string;
  sort?: ListSort;
  dir?: 'asc' | 'desc';
}

export interface StaffList {
  rows: StaffRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ListOption {
  value: string;
  label: string;
  count: number;
}

export type ListOptions = Record<
  'publishers' | 'authors' | 'labels' | 'places' | 'sources' | 'batches',
  ListOption[]
>;

export type BulkAction =
  | 'publish'
  | 'unschedule'
  | 'archive'
  | 'unarchive'
  | 'close'
  | 'reopen'
  | 'trash'
  | 'restore'
  | 'delete'
  | 'publisher'
  | 'labels'
  | 'schedule'
  | 'reschedule';

export interface BulkResult {
  id: string;
  ok: boolean;
  /** Why it was skipped, and which post it is */
  message?: string;
  code?: string;
  number?: number;
  headline?: string;
}

export type SchedulePlan =
  | { mode: 'SAME'; at: string }
  | { mode: 'SHIFT'; minutes: number }
  | { mode: 'SPREAD'; start: string; gapMinutes: number; from: string; to: string };

export interface PlannedTime {
  id: string;
  number: number;
  headline: string;
  at: string;
}

export interface ScheduledPost {
  id: string;
  number: number;
  type: CommunityPostType;
  headline: string;
  publisherName: string | null;
  scheduledAt: string;
  scheduleProblem: 'FAILED' | 'MISSED' | null;
  scheduleNote: string | null;
}

export interface PostEvent {
  action: string;
  label: string;
  at: string;
  by: Person | null;
  reason: string | null;
  details: Record<string, unknown>;
}

export interface PostVersion {
  number: number;
  action: string;
  changed: string[];
  at: string;
  by: Person | null;
}

export interface SavedPublisher extends Publisher {
  id: string;
  useCount: number;
  lastUsedAt: string | null;
}

/** What staff need to share a live post; none of it has contact details */
export interface ShareKit {
  url: string;
  /** Formatted for WhatsApp */
  text: string;
  /** Null: they couldn't be made this time */
  pictures: { wide: string; square: string } | null;
  /** A PNG, as a data: address */
  qr: string;
}

export interface LinkPreview {
  url: string;
  site: string;
  title: string;
  description: string;
  picture: MediaView | null;
  found: boolean;
}

// ── Settings ──────────────────────────────────────────────────────────

export interface CommunitySettings {
  page: {
    on: boolean;
    offMessage: string;
    heading: string;
    intro: string;
    seoTitle: string;
    seoDescription: string;
  };
  publisher: { name: string; line: string; logoId: string | null };
  feed: {
    pageSize: 10 | 20 | 50;
    sort: CommunitySort;
    view: CommunityView;
    cards: boolean;
    cardEvery: number;
  };
  reactions: {
    useful: boolean;
    notUseful: boolean;
    share: boolean;
    polls: boolean;
    showUseful: boolean;
    showNotUseful: boolean;
    showShares: boolean;
  };
  posting: {
    maxMedia: number;
    maxText: number;
    photos: boolean;
    videos: boolean;
    audio: boolean;
    files: boolean;
    polls: boolean;
    videoLinks: boolean;
    linkPreviews: boolean;
    buttons: boolean;
    backgrounds: boolean;
    labels: string[];
    sources: string[];
    duplicateDays: number;
  };
  endDates: {
    openDays: number;
    /** Whether closed posts move to Archive by themselves. Off (Never): they all stay. */
    autoArchive: boolean;
    archiveDays: number;
  };
  scheduling: { from: string; to: string; gapMinutes: number; lateHours: number };
  safety: {
    oneTapContact: boolean;
    contactConsent: boolean;
    message: string;
    hideAfterReports: number;
  };
  seo: { list: 'REQUIREMENTS_AND_LONG' | 'EVERYTHING' | 'NONE'; minWords: number };
  trash: { days: number };
  storage: { deleteUnused: boolean };
}

export interface SettingsPage {
  settings: CommunitySettings;
  updatedAt: string | null;
  updatedBy: Person | null;
  publisher: Publisher;
}

export interface EditorLimits {
  headline: number;
  labels: number;
  label: number;
  hashtags: number;
  place: number;
  places: number;
  media: number;
  files: number;
  alt: number;
  caption: number;
  buttonText: number;
  pollQuestion: number;
  pollOptions: number;
  pollOption: number;
  contacts: number;
  publisher: number;
  publisherLine: number;
  source: number;
  notes: number;
  roles: number;
  roleTitle: number;
  chips: number;
  shortText: number;
  about: number;
}

export interface EditorSetup {
  posting: CommunitySettings['posting'];
  reactions: { useful: boolean; notUseful: boolean; share: boolean; polls: boolean };
  scheduling: CommunitySettings['scheduling'];
  endDates: CommunitySettings['endDates'];
  oneTapContact: boolean;
  contactConsent: boolean;
  safetyMessage: string;
  pageOn: boolean;
  publisher: Publisher;
  limits: EditorLimits;
}

export interface StorageSummary {
  files: number;
  bytes: number;
  byKind: Array<{ kind: CommunityMediaKind; files: number; bytes: number }>;
  cleanUp: {
    at: string;
    deleting: boolean;
    unused: number;
    unusedBytes: number;
    marked: number;
    deleted: number;
    left: number;
    listed: Array<{
      id: string;
      kind: CommunityMediaKind;
      fileName: string | null;
      bytes: number;
      createdAt: string;
    }>;
  } | null;
}

// ── Reports ───────────────────────────────────────────────────────────

export type ReportOutcome =
  | 'KEPT'
  | 'EDITED'
  | 'CLOSED'
  | 'ARCHIVED'
  | 'DELETED'
  | 'DETAILS_REMOVED';

export interface StaffReport {
  id: string;
  reason: ReportReason;
  details: string | null;
  /** Null without permission to act on reports, or once it has been cleared */
  email: string | null;
  hasEmail: boolean;
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED';
  outcome: ReportOutcome | null;
  note: string | null;
  handledBy: Person | null;
  handledAt: string | null;
  createdAt: string;
  postNumber: number;
  postHeadline: string;
  /** Null: it was deleted for good */
  post: {
    id: string;
    status: PostStatus;
    closed: boolean;
    hidden: boolean;
    url: string | null;
    open: number;
  } | null;
}

export interface ReportFilters {
  status: 'open' | 'handled' | 'all';
  reason?: ReportReason;
  post?: string;
  report?: string;
  q?: string;
}

export interface StaffReports {
  rows: StaffReport[];
  total: number;
  page: number;
  pageSize: number;
  counts: { open: number; handled: number };
}

/** What can be removed from a post, and where else its contact details are */
export interface Removable {
  details: Array<{
    /** A scrambled code, to choose it by */
    id: string;
    kind: 'PHONE' | 'EMAIL';
    value: string;
    where: Array<'post' | 'edits' | 'versions'>;
    blocked: boolean;
  }>;
  media: MediaView[];
  others: Array<{
    id: string;
    number: number;
    headline: string;
    status: PostStatus;
    has: string[];
  }>;
}

export interface RemovalRequest {
  details: string[];
  words: string[];
  mediaIds: string[];
  block: boolean;
  reason: string;
  reportId: string | null;
}

export interface Removal {
  problems: string[];
  blocked: number;
  filesLeft: number;
}

export interface BlockedDetail {
  id: string;
  kind: 'PHONE' | 'EMAIL';
  /** "ends 4821", "r…@gmail.com": the detail itself isn't kept */
  hint: string;
  by: Person | null;
  createdAt: string;
}

export type { CommunityPost, PollResults, ReportReason };
