/**
 * The suggestion lists' admin API (/api/v1/super-admin/suggestions, backend
 * services/suggestions/admin.ts): every list behind a typed field, its
 * entries, who uses them, and the contextual lists the forms show first.
 */

export type SuggestionStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'MERGED';
export type SuggestionSource = 'SEED' | 'ADMIN' | 'USER' | 'JOB_FEED';
export type SuggestionOwnerKind = 'CANDIDATE' | 'COMPANY' | 'JOB';

export interface PersonRef {
  id: string;
  name: string | null;
}

export interface SuggestionEntryRow {
  id: string;
  category: string;
  listLabel: string;
  text: string;
  status: SuggestionStatus;
  source: SuggestionSource;
  /** Offered to everyone */
  live: boolean;
  pinned: boolean;
  region: string | null;
  parent: string | null;
  candidateCount: number;
  companyCount: number;
  jobCount: number;
  feedCount: number;
  peopleCount: number;
  useCount: number;
  lastUsedAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
  mergedInto: { id: string; text: string } | null;
  spellingCount: number;
  groupCount: number;
  reviewedBy: PersonRef | null;
  createdBy: PersonRef | null;
}

export interface SuggestionEntryList {
  items: SuggestionEntryRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SuggestionListStats {
  list: string;
  label: string;
  total: number;
  live: number;
  approved: number;
  waiting: number;
  waitingFromPeople: number;
  waitingFromFeeds: number;
  rejected: number;
  spellings: number;
  addedByPeople: number;
}

export interface ReconcileResult {
  candidates: number;
  companies: number;
  jobs: number;
  forgotten: number;
  recounted: number;
  startedAt: string;
  finishedAt: string;
  seconds: number;
}

export interface RebuildStatus {
  current: {
    state: 'queued' | 'running' | 'done' | 'failed';
    requestedBy: string | null;
    at: string;
    error?: string;
    result?: ReconcileResult;
  } | null;
  last: ReconcileResult | null;
}

export interface SuggestionsOverview {
  lists: SuggestionListStats[];
  totals: {
    entries: number;
    live: number;
    approved: number;
    waiting: number;
    waitingFromPeople: number;
    waitingFromFeeds: number;
    rejected: number;
    spellings: number;
    addedThisWeek: number;
    contextualLists: number;
    contextualItems: number;
  };
  liveRule: { people: number };
  rebuild: RebuildStatus;
  /**
   * The place search's own numbers (8 Dec 2026): its places come from
   * government data, not these lists. Null or missing when its index can't
   * be read (or the API is older).
   */
  placeSearch?: PlaceSearchCounts | null;
}

/** How many places the location boxes offer, by kind */
export interface PlaceSearchCounts {
  total: number;
  villages: number;
  /** Head, sub and branch post offices' areas */
  postOffices: number;
  pincodes: number;
  /** Tehsils, talukas, mandals, blocks and circles */
  subDistricts: number;
  /** India's towns and cities */
  towns: number;
  /** Neighbourhoods, districts, states, regions, and the world's places */
  others: number;
}

export interface SuggestionEntryDetail {
  entry: SuggestionEntryRow;
  /** Records that hold the entry's own spelling */
  ownUses: number;
  spellings: Array<{
    id: string;
    text: string;
    source: SuggestionSource;
    createdAt: string;
    uses: number;
  }>;
  groups: Array<{ key: string; label: string; family: string | null; position: number }>;
  usage: Array<{
    kind: SuggestionOwnerKind;
    field: string;
    label: string;
    fromFeed: boolean;
    count: number;
  }>;
  /** The last change of its spelling in records, if any */
  rewrite: {
    state: 'queued' | 'running' | 'done';
    at: string;
    total?: number;
    done?: number;
    changed?: { candidates: number; companies: number; jobs: number };
  } | null;
}

export interface SuggestionUseRow {
  kind: SuggestionOwnerKind;
  id: string;
  fromFeed: boolean;
  fields: string[];
  spellings: string[];
  since: string;
  name: string;
  userId: string | null;
  slug?: string | null;
  detail: string | null;
}

export interface SuggestionUseList {
  items: SuggestionUseRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SuggestionHistoryRow {
  id: string;
  action: string;
  outcome: string | null;
  at: string;
  by: PersonRef | null;
  details: unknown;
}

export interface SuggestionGroupSummary {
  key: string;
  label: string;
  list: string;
  listLabel: string;
  total: number;
  shown: number;
}

export interface SuggestionGroupFamily {
  family: string;
  label: string;
  shownWhere: string;
  groups: SuggestionGroupSummary[];
}

export interface SuggestionGroupItem {
  entryId: string;
  text: string;
  status: SuggestionStatus;
  live: boolean;
  mergedInto: { id: string; text: string; live: boolean } | null;
  position: number;
}

export interface SuggestionGroupDetail {
  group: {
    key: string;
    label: string;
    family: string;
    familyLabel: string;
    shownWhere: string | null;
    list: string;
    listLabel: string;
    /** What the list held as first shipped */
    shipped: string[];
  };
  items: SuggestionGroupItem[];
}

export interface EntryFilter {
  list?: string;
  /** Comma list of statuses */
  status?: string;
  /** Comma list of sources */
  source?: string;
  live?: 'yes' | 'no';
  used?: 'people' | 'jobs' | 'any' | 'none';
  pinned?: 'yes' | 'no';
  review?: 'people' | 'feeds' | 'all';
  region?: string;
  q?: string;
}

export interface EntryListQuery extends EntryFilter {
  page: number;
  pageSize: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export type BulkAction = 'approve' | 'reject' | 'review' | 'pin' | 'unpin' | 'merge' | 'delete';

export interface BulkRequest {
  action: BulkAction;
  ids?: string[];
  filter?: EntryFilter;
  targetId?: string;
  note?: string | null;
  updateRecords?: boolean;
}

export interface BulkResult {
  action: BulkAction;
  changed: number;
  skipped: number;
  kept?: Array<{ id: string; text: string; reason: string }>;
  rewrite?: { queued: boolean } | null;
}

export interface ImportResult {
  added: number;
  approved: number;
  alreadyThere: number;
  refused: Array<{ text: string; reason: string }>;
}

/** An entry an action was refused for because the list already has it (409 ENTRY_EXISTS). */
export interface ExistingEntry {
  id: string;
  text: string;
  status: SuggestionStatus;
}
