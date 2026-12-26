import api from '@/lib/api';
import { API } from '@/constants/api';
import type {
  ApplicantKind,
  ApplicantRow,
  ActivateReadyResult,
  Analytics,
  AnalyticsFilter,
  BlocklistEntry,
  BlocklistInput,
  BoardActionName,
  BoardDetail,
  BoardListItem,
  BoardStatus,
  ConnectRequestItem,
  ConnectRequestStatus,
  EmployerConnection,
  BoardUpdate,
  BulkJob,
  BulkOutcome,
  BulkRequest,
  BulkStart,
  BrandingPart,
  ChangeListItem,
  ChangeStatus,
  ClaimStatus,
  ClusterDetail,
  ClusterListItem,
  ClusterStatus,
  CompanyAlias,
  CompanyBrandingView,
  CompanyDetail,
  CompanyMatchStatus,
  CompanyRow,
  ConnectorKind,
  Counts,
  CrawlRequests,
  DiscoverySeed,
  EditableField,
  EngineState,
  FieldPolicyPatch,
  FieldPolicyRow,
  GovFlag,
  GovNoticeEntered,
  GovNoticeForm,
  GovNoticeInput,
  GovWatch,
  GovWatchInput,
  HealthRoute,
  InboundJob,
  InboundResult,
  IssueCodeCount,
  JobReportRow,
  JobRoute,
  JobSource,
  LicenceUpdate,
  LiveBlocklistType,
  LiveJobRow,
  ManualDecisionInput,
  MappingField,
  MappingRule,
  MappingRuleInput,
  MatchType,
  NoticeBoardRow,
  NoticeHistory,
  NoticeStatus,
  NoticeTemplateState,
  NotifyPrefs,
  Operation,
  OperationPatch,
  OperationRow,
  OptOutRequest,
  Overview,
  Paged,
  RecordActionInput,
  RecordCounts,
  RecordDetail,
  RequirementsCoverage,
  RecordRow,
  RecordVersion,
  RegistrationMatchRow,
  RenderedEmail,
  ReportReason,
  ReportResolveInput,
  ReportStatus,
  RequestKind,
  RequestStatus,
  ReviewItem,
  ReviewQueueKey,
  RouteDetail,
  RouteInput,
  RouteListItem,
  RunDetail,
  RunListItem,
  RunStarted,
  RunStatus,
  RuleTestResult,
  SalesLead,
  ScheduleBoard,
  ScheduledRun,
  SettingsPatch,
  SettingsResponse,
  GlobalSettings,
  SuspectBulkOutcome,
  SuspectDecision,
  SourceCategory,
  SourceDetail,
  SourceHistory,
  SourceInput,
  SourceKind,
  SourceListItem,
  SourceMedium,
  SourceStatus,
  SourceUpdate,
  TestResult,
  Trigger,
  UnmappedValue,
  WarehouseFilter,
  WarehouseSort,
  XjResponse,
} from '@/types/external-jobs';

/**
 * The External Jobs console API (`/super-admin/external-jobs/*`, admins and
 * super-admins with MFA; each route checks its `external_jobs.*` permission).
 * Every method resolves to the response's `data`. List filters go out with
 * arrays joined by commas, which is how the backend reads them.
 */

const BASE = API.SUPER_ADMIN.EXTERNAL_JOBS;
const p = (path: string) => `${BASE}${path}`;

type Params = Record<string, string | number | boolean | string[] | null | undefined>;

/** Drop empty values and join lists, so `state: ['A', 'B']` goes out as `state=A,B`. */
export function toQuery(params: Params = {}): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      if (v.length) out[k] = v.join(',');
      continue;
    }
    out[k] = v;
  }
  return out;
}

async function get<T>(path: string, params?: Params): Promise<T> {
  return ((await api.get(p(path), { params: toQuery(params) })).data as XjResponse<T>).data;
}
async function post<T>(path: string, body?: unknown): Promise<T> {
  return ((await api.post(p(path), body ?? {})).data as XjResponse<T>).data;
}
async function patch<T>(path: string, body: unknown): Promise<T> {
  return ((await api.patch(p(path), body)).data as XjResponse<T>).data;
}
async function put<T>(path: string, body: unknown): Promise<T> {
  return ((await api.put(p(path), body)).data as XjResponse<T>).data;
}
async function del<T>(path: string): Promise<T> {
  return ((await api.delete(p(path))).data as XjResponse<T>).data;
}
async function blob(path: string, params?: Params): Promise<Blob> {
  return (await api.get(p(path), { params: toQuery(params), responseType: 'blob' })).data as Blob;
}

type BoardFilter = {
  sourceId?: string;
  routeId?: string;
  status?: BoardStatus[];
  q?: string;
  discoveredVia?: string;
  postsForOthers?: 'yes' | 'no';
  consent?: 'yes' | 'no';
  sort?: 'discovered' | 'name' | 'india' | 'lastRun';
};

/** A page of a list, and the column its table is sorted by (if any). */
type PageQuery = {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
};

export const xjService = {
  // ── Overview and engine ──
  overview: () => get<Overview>('/overview'),
  health: () => get<HealthRoute[]>('/health'),
  engine: (action: 'start' | 'pause' | 'resume' | 'stop', reason?: string) =>
    post<{ state: EngineState; codeSwitchOn: boolean }>('/engine', { action, reason }),
  hideAll: (active: boolean) =>
    post<{ active: boolean; changed: number }>('/engine/hide-all', { active }),
  /** Crawler Log: the requests made to a site between two moments */
  crawlRequests: (f: { site?: string; from: string; to: string; limit?: number }) =>
    get<CrawlRequests>('/crawl-requests', f),

  // ── Routes ──
  routes: () => get<RouteListItem[]>('/routes'),
  route: (id: string) => get<RouteDetail>(`/routes/${id}`),
  createRoute: (body: RouteInput) => post<JobRoute>('/routes', body),
  updateRoute: (
    id: string,
    body: Partial<Omit<RouteInput, 'key' | 'category'>> & { category?: SourceCategory | null },
  ) => patch<JobRoute>(`/routes/${id}`, body),
  deleteRoute: (id: string) => del<{ deleted: boolean }>(`/routes/${id}`),
  pauseRoute: (id: string, paused: boolean, reason?: string) =>
    post<JobRoute>(`/routes/${id}/pause`, { paused, reason }),
  setRouteFieldPolicy: (id: string, fields: FieldPolicyPatch) =>
    put<FieldPolicyRow>(`/routes/${id}/field-policy`, { fields }),

  // ── Sources ──
  sourceKinds: () => get<ConnectorKind[]>('/source-kinds'),
  sources: (
    f: {
      routeId?: string;
      status?: SourceStatus;
      kind?: SourceKind;
      medium?: SourceMedium;
      q?: string;
    } = {},
  ) => get<SourceListItem[]>('/sources', f),
  source: (id: string) => get<SourceDetail>(`/sources/${id}`),
  sourceHistory: (id: string) => get<SourceHistory>(`/sources/${id}/history`),
  createSource: (body: SourceInput) => post<JobSource>('/sources', body),
  updateSource: (id: string, body: SourceUpdate) => patch<JobSource>(`/sources/${id}`, body),
  updateLicence: (id: string, body: LicenceUpdate) =>
    patch<JobSource>(`/sources/${id}/licence`, body),
  setCredentials: (id: string, credentials: Record<string, string>) =>
    put<{ configured: boolean; keys: string[]; updatedAt: string }>(`/sources/${id}/credentials`, {
      credentials,
    }),
  issuePushKey: (
    id: string,
    body: { ipAllowList?: string[]; rateLimitPerMin?: number | null } = {},
  ) => post<{ key: string; prefix: string }>(`/sources/${id}/push-key`, body),
  setSourceFieldPolicy: (id: string, fields: FieldPolicyPatch) =>
    put<FieldPolicyRow>(`/sources/${id}/field-policy`, { fields }),
  testSource: (id: string, boardKey?: string) =>
    post<TestResult>(`/sources/${id}/test`, { boardKey }),
  runSource: (
    id: string,
    body: {
      operation?: Operation;
      boardId?: string | null;
      dryRun?: boolean;
      itemLimit?: number | null;
      backfill?: boolean;
    },
  ) => post<RunStarted>(`/sources/${id}/run`, body),
  activateSource: (id: string) => post<JobSource>(`/sources/${id}/activate`),
  /** Activate every draft source whose dry run passed; dry-run the others that can run */
  activateReadySources: () => post<ActivateReadyResult>('/sources/activate-ready'),
  pauseSource: (id: string, body: { until?: string | null; reason?: string } = {}) =>
    post<JobSource>(`/sources/${id}/pause`, body),
  resumeSource: (id: string) => post<JobSource>(`/sources/${id}/resume`),
  hideSource: (id: string) => post<{ hidden: number }>(`/sources/${id}/hide`),
  purgeSource: (id: string, confirmKey: string, wipeCredentials = false) =>
    post<{ purged: number }>(`/sources/${id}/purge`, { confirmKey, wipeCredentials }),
  removeSource: (id: string, purge: boolean) => post<JobSource>(`/sources/${id}/remove`, { purge }),
  importFile: async (id: string, file: File, opts: { run?: boolean; dryRun?: boolean } = {}) => {
    const form = new FormData();
    form.append('file', file);
    if (opts.run === false) form.append('run', 'false');
    if (opts.dryRun !== undefined) form.append('dryRun', String(opts.dryRun));
    return (
      (
        await api.post(p(`/sources/${id}/import`), form, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      ).data as XjResponse<{ fileKey: string; runIds: string[] }>
    ).data;
  },
  manualJobs: (id: string, body: { jobs?: InboundJob[]; close?: string[] }) =>
    post<InboundResult>(`/sources/${id}/manual-jobs`, body),

  // ── Boards and discovery ──
  boards: (f: PageQuery & BoardFilter = {}) =>
    get<Paged<BoardListItem> & { statusCounts: Counts }>('/boards', f),
  /** Every board matching the filter (up to 5,000), for "Approve all" */
  boardIds: (f: BoardFilter = {}) => get<{ ids: string[]; total: number }>('/boards/ids', f),
  board: (id: string) => get<BoardDetail>(`/boards/${id}`),
  createBoard: (body: {
    sourceId: string;
    boardKey: string;
    displayName?: string;
    careersUrl?: string;
    /** A careers site's sitemap and job-page pattern */
    sitemapUrl?: string;
    urlPattern?: string;
    approve?: boolean;
  }) => post<BoardListItem>('/boards', body),
  updateBoard: (id: string, body: BoardUpdate) => patch<BoardListItem>(`/boards/${id}`, body),
  boardAction: (
    id: string,
    action: BoardActionName,
    extra: { note?: string; until?: string } = {},
  ) => post<Record<string, unknown>>(`/boards/${id}/actions`, { action, ...extra }),
  bulkBoards: (
    ids: string[],
    action: BoardActionName,
    extra: { note?: string; until?: string } = {},
  ) => post<BulkOutcome>('/boards/bulk', { ids, action, ...extra }),
  // ── Connect your ATS: every employer's connections, and Hire Adda's Disconnect ──
  employerConnections: (f: { companyId?: string } = {}) =>
    get<{ items: EmployerConnection[]; total: number; counts: Counts; capped: boolean }>(
      '/connections',
      f,
    ),
  /** Stop syncing a connected board and close its jobs; the employer is emailed the reason. */
  staffDisconnectBoard: (id: string, reason: string) =>
    post<{ disconnected: true; closed: number }>(`/connections/boards/${id}/disconnect`, {
      reason,
    }),
  /** The same for a connected feed. */
  staffDisconnectFeed: (id: string, reason: string) =>
    post<{ disconnected: true; closed: number }>(`/connections/feeds/${id}/disconnect`, {
      reason,
    }),
  // ── Connect your ATS requests that wait for a reviewer ──
  connectRequests: (
    f: PageQuery & { status?: ConnectRequestStatus; q?: string; companyId?: string } = {},
  ) => get<Paged<ConnectRequestItem> & { statusCounts: Counts }>('/connect-requests', f),
  /** Apply the connection (refused while another company has the board). */
  approveConnectRequest: (id: string, note?: string) =>
    post<{ boardId: string }>(`/connect-requests/${id}/approve`, note ? { note } : {}),
  /** Decline it; the employer is sent the note. */
  declineConnectRequest: (id: string, note: string) =>
    post<{ declined: true }>(`/connect-requests/${id}/decline`, { note }),
  seeds: (
    f: PageQuery & {
      q?: string;
      origin?: string;
      status?: string;
      found?: 'ats' | 'none' | 'jobboards';
    } = {},
  ) => get<Paged<DiscoverySeed> & { originCounts: Counts }>('/discovery/seeds', f),
  addSeeds: (seeds: Array<{ name: string; website?: string; scope?: 'INDIA' | 'GLOBAL' }>) =>
    post<{ added: number; skipped: number; refused: string[] }>('/discovery/seeds', { seeds }),
  resetSeed: (id: string) => post<DiscoverySeed>(`/discovery/seeds/${id}/reset`),
  deleteSeed: (id: string) => del<{ deleted: boolean }>(`/discovery/seeds/${id}`),

  // ── Schedules ──
  schedules: (
    f: { routeId?: string; sourceId?: string; operation?: Operation; days?: number } = {},
  ) => get<ScheduleBoard>('/schedules', f),
  updateOperation: (id: string, body: OperationPatch) =>
    patch<OperationRow>(`/operations/${id}`, body),
  createScheduledRun: (body: {
    sourceId: string;
    boardId?: string | null;
    operation: Operation;
    runAt: string;
    note?: string;
  }) => post<ScheduledRun>('/scheduled-runs', body),
  cancelScheduledRun: (id: string) => del<ScheduledRun>(`/scheduled-runs/${id}`),

  // ── Runs ──
  runs: (
    f: PageQuery & {
      routeId?: string;
      sourceId?: string;
      boardId?: string;
      operation?: Operation[];
      status?: RunStatus[];
      trigger?: Trigger[];
      dryRun?: 'yes' | 'no';
      suspect?: 'open';
      from?: string;
      to?: string;
    } = {},
  ) => get<Paged<RunListItem> & { statusCounts: Counts }>('/runs', f),
  issueCodes: (f: { sourceId?: string; days?: number } = {}) =>
    get<IssueCodeCount[]>('/runs/issue-codes', f),
  run: (
    id: string,
    f: PageQuery & { code?: string; severity?: 'INFO' | 'WARN' | 'ERROR'; stage?: string } = {},
  ) => get<RunDetail>(`/runs/${id}`, f),
  rerun: (id: string, body: { at?: string; note?: string } = {}) =>
    post<{ runId?: string; duplicate?: boolean; scheduledRunId?: string; runAt?: string }>(
      `/runs/${id}/rerun`,
      body,
    ),
  cancelRun: (id: string) =>
    post<{ cancelled?: boolean; cancelRequested?: boolean }>(`/runs/${id}/cancel`),
  decideRun: (id: string, decision: SuspectDecision) =>
    post<Record<string, unknown>>(`/runs/${id}/decision`, { decision }),
  /**
   * Decide many held runs: confirm them, apply their changes only, or ignore
   * them. Confirm skips a run whose board has been read since (`skips`).
   */
  decideRuns: (body: {
    decision: SuspectDecision;
    selection:
      | { ids: string[] }
      | {
          filter: {
            routeId?: string;
            sourceId?: string;
            boardId?: string;
            from?: string;
            to?: string;
          };
        };
    excludeIds?: string[];
  }) => post<SuspectBulkOutcome>('/runs/decisions', body),

  // ── Warehouse ──
  records: (f: WarehouseFilter & PageQuery & { sort?: WarehouseSort; dir?: 'asc' | 'desc' } = {}) =>
    get<Paged<RecordRow>>('/warehouse', f as Params),
  recordCounts: (f: WarehouseFilter = {}) => get<RecordCounts>('/warehouse/counts', f as Params),
  record: (id: string) => get<RecordDetail>(`/warehouse/${id}`),
  recordVersions: (id: string, q: PageQuery = {}) =>
    get<Paged<RecordVersion>>(`/warehouse/${id}/versions`, q),
  editRecord: (
    id: string,
    body: { values?: Partial<Record<EditableField, unknown>>; fields?: FieldPolicyPatch },
  ) => patch<RecordRow>(`/warehouse/${id}`, body),
  recordAction: (id: string, body: RecordActionInput) =>
    post<Record<string, unknown>>(`/warehouse/${id}/actions`, body),
  /** What live jobs' descriptions said, and the night walk's progress */
  requirements: (fresh = false) =>
    get<RequirementsCoverage>('/requirements', fresh ? { fresh: '1' } : {}),
  bulk: (body: BulkRequest) => post<BulkStart>('/warehouse/bulk', body),
  bulkJobs: () => get<BulkJob[]>('/bulk-jobs'),
  bulkJob: (id: string) => get<BulkJob>(`/bulk-jobs/${id}`),
  cancelBulkJob: (id: string) => post<{ cancelled: boolean }>(`/bulk-jobs/${id}/cancel`),
  bulkJobDownload: (id: string) => get<{ url: string }>(`/bulk-jobs/${id}/download`),

  // ── Review ──
  review: (f: PageQuery & { queue?: ReviewQueueKey; sourceId?: string } = {}) =>
    get<Paged<ReviewItem> & { queueCounts: Record<ReviewQueueKey, number> }>('/review', f),
  reviewUnmapped: (f: { field?: string; sourceId?: string; days?: number } = {}) =>
    get<{ values: UnmappedValue[]; byField: Counts }>('/review/unmapped', f),
  decideQuarantine: (id: string, decision: 'approve' | 'reject' | 'reprocess', note?: string) =>
    post<Record<string, unknown>>(`/review/${id}/quarantine`, { decision, note }),
  decideCompany: (
    id: string,
    body: { decision: 'existing'; companyId: string } | { decision: 'new'; name?: string },
  ) => post<{ companyId: string; records: number; jobId?: string }>(`/review/${id}/company`, body),

  // ── Duplicates ──
  clusters: (
    f: PageQuery & {
      status?: ClusterStatus[];
      matchType?: MatchType[];
      sourceId?: string;
      native?: 'yes' | 'no';
    } = {},
  ) => get<Paged<ClusterListItem> & { statusCounts: Counts }>('/duplicates', f),
  cluster: (id: string) => get<ClusterDetail>(`/duplicates/${id}`),
  swapCanonical: (id: string, linkId: string) =>
    post<{ canonicalLinkId: string; jobPostId?: string }>(`/duplicates/${id}/swap`, { linkId }),
  splitCluster: (id: string, linkIds: string[], note?: string) =>
    post<{ split: number; jobId?: string }>(`/duplicates/${id}/split`, { linkIds, note }),
  mergeClusters: (id: string, otherClusterId: string) =>
    post<{ merged: boolean }>(`/duplicates/${id}/merge`, { otherClusterId }),
  notDuplicate: (id: string, linkId: string, note?: string) =>
    post<{ split: number; jobId?: string }>(`/duplicates/${id}/not-duplicate`, { linkId, note }),
  confirmCluster: (id: string) => post<Record<string, unknown>>(`/duplicates/${id}/confirm`),

  // ── Live jobs and the change feed ──
  liveJobs: (
    f: WarehouseFilter & PageQuery & { sort?: WarehouseSort; dir?: 'asc' | 'desc' } = {},
  ) => get<Paged<LiveJobRow>>('/jobs', f as Params),
  /** Bulk from the Live jobs page: live records only (needs external_jobs.jobs.bulk). */
  bulkLive: (body: BulkRequest) => post<BulkStart>('/jobs/bulk', body),
  blocklistLiveJob: (id: string, type: LiveBlocklistType, reason: string) =>
    post<{ entryId: string; applied: number }>(`/jobs/${id}/blocklist`, { type, reason }),
  changes: (
    f: PageQuery & {
      routeId?: string;
      sourceId?: string;
      companyId?: string;
      jobPostId?: string;
      kind?: string[];
      status?: ChangeStatus[];
      notable?: 'yes' | 'no';
      from?: string;
      to?: string;
    } = {},
  ) => get<Paged<ChangeListItem>>('/changes', f),
  changeAction: (id: string, action: 'revert' | 'lock' | 'hide', note?: string) =>
    post<Record<string, unknown>>(`/changes/${id}/actions`, { action, note }),

  // ── Employer notices ──
  notices: (f: NoticeFilter = {}) =>
    get<Paged<NoticeBoardRow> & { boardStatusCounts: Counts; noticeStatusCounts: Counts }>(
      '/notices',
      f,
    ),
  exportNotices: (f: NoticeFilter, format: 'csv' | 'xlsx') =>
    blob('/notices/export', { ...f, format }),
  noticeRequests: (
    f: PageQuery & {
      status?: RequestStatus[];
      kind?: RequestKind;
      channel?: string;
      overdue?: 'yes';
    } = {},
  ) => get<Paged<OptOutRequest> & { statusCounts: Counts }>('/notices/requests', f),
  decideRequest: (
    id: string,
    body: {
      decision: 'ACTIONED' | 'DISMISSED';
      boardIds?: string[];
      /** Unclaimed companies to remove (purged, page hidden, blocked) */
      companyIds?: string[];
      /** An opt-out: everything on the request's domain, blocked everywhere */
      blockDomain?: boolean;
      resolution: string;
    },
  ) => post<{ ok: boolean }>(`/notices/requests/${id}/decision`, body),
  noticeTemplate: () => get<NoticeTemplateState>('/notices/template'),
  approveNoticeTemplate: (counselRef?: string | null) =>
    post<Record<string, unknown>>('/notices/template/approve', { counselRef: counselRef ?? null }),
  bulkResendNotices: (boardIds: string[]) =>
    post<BulkOutcome>('/notices/bulk-resend', { boardIds }),
  previewSentNotice: (noticeId: string) =>
    get<{ rendered: RenderedEmail; version: number | null; sent: boolean }>(
      `/notices/sent/${noticeId}/preview`,
    ),
  noticeHistory: (boardId: string) => get<NoticeHistory>(`/notices/boards/${boardId}`),
  previewBoardNotice: (boardId: string) =>
    get<{ rendered: RenderedEmail; version: number; approved: boolean }>(
      `/notices/boards/${boardId}/preview`,
    ),
  resendNotice: (boardId: string, contact?: string | null) =>
    post<{ noticeId: string }>(`/notices/boards/${boardId}/resend`, { contact: contact ?? null }),
  noticeDecision: (boardId: string, body: ManualDecisionInput) =>
    post<{ ok: boolean }>(`/notices/boards/${boardId}/decision`, body),
  noticePeriod: (boardId: string, days: number, reason?: string) =>
    post<{ noticePeriodEndsAt: string }>(`/notices/boards/${boardId}/period`, { days, reason }),

  // ── Companies ──
  companies: (
    f: PageQuery & {
      q?: string;
      claimStatus?: ClaimStatus[];
      hidden?: 'yes' | 'no';
      merged?: 'yes' | 'no';
      sort?: 'jobs' | 'name' | 'created';
    } = {},
  ) => get<Paged<CompanyRow>>('/companies', f),
  company: (id: string) => get<CompanyDetail>(`/companies/${id}`),
  salesLeads: (q: PageQuery = {}) => get<Paged<SalesLead>>('/companies/leads', q),
  registrationMatches: (f: PageQuery & { status?: CompanyMatchStatus[] } = {}) =>
    get<Paged<RegistrationMatchRow>>('/companies/matches', f),
  decideMatch: (
    id: string,
    body: { decision: 'merge' | 'dismiss'; attachJobs?: boolean; note?: string },
  ) => post<Record<string, unknown>>(`/companies/matches/${id}/decision`, body),
  addAlias: (id: string, kind: 'NAME' | 'DOMAIN' | 'SOURCE_REF', value: string) =>
    post<CompanyAlias[]>(`/companies/${id}/aliases`, { kind, value }),
  removeAlias: (id: string, aliasId: string) =>
    del<{ removed: boolean }>(`/companies/${id}/aliases/${aliasId}`),
  setCompanyHidden: (id: string, hidden: boolean) =>
    patch<Record<string, unknown>>(`/companies/${id}/visibility`, { hidden }),
  refetchBranding: (id: string) =>
    post<CompanyBrandingView & { result: { outcome: string; reason?: string } }>(
      `/companies/${id}/branding/refetch`,
    ),
  removeBranding: (id: string, part: BrandingPart) =>
    del<CompanyBrandingView>(`/companies/${id}/branding/${part}`),
  replaceBranding: async (id: string, part: BrandingPart, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return (
      (
        await api.post(p(`/companies/${id}/branding/${part}`), form, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      ).data as XjResponse<CompanyBrandingView>
    ).data;
  },
  mergeCompany: (id: string, body: { intoId: string; attachJobs?: boolean; note?: string }) =>
    post<{ merged: boolean; suppressed: number; reviewsMoved: number }>(
      `/companies/${id}/merge`,
      body,
    ),

  // ── Rules ──
  rules: (
    f: PageQuery & {
      field?: MappingField;
      sourceId?: string;
      scope?: 'global' | 'source';
      enabled?: 'yes' | 'no';
      q?: string;
    } = {},
  ) => get<Paged<MappingRule>>('/rules/mapping', f),
  testRule: (
    rule: Omit<MappingRuleInput, 'priority' | 'enabled' | 'description'>,
    values?: string[],
  ) => post<RuleTestResult>('/rules/mapping/test', { rule, values }),
  createRule: (body: MappingRuleInput) => post<MappingRule>('/rules/mapping', body),
  updateRule: (id: string, body: Partial<MappingRuleInput>) =>
    patch<MappingRule>(`/rules/mapping/${id}`, body),
  deleteRule: (id: string) => del<{ deleted: boolean }>(`/rules/mapping/${id}`),
  unmapped: (f: { field?: string; sourceId?: string; days?: number } = {}) =>
    get<UnmappedValue[]>('/rules/unmapped', f),
  reprocessUnmapped: (field: MappingField, value: string) =>
    post<BulkStart>('/rules/unmapped/reprocess', { field, value }),
  blocklist: (f: PageQuery & { type?: string[]; scope?: string; q?: string } = {}) =>
    get<Paged<BlocklistEntry> & { typeCounts: Counts }>('/rules/blocklist', f),
  createBlocklistEntry: (body: BlocklistInput) =>
    post<{ entry: BlocklistEntry; applied: number }>('/rules/blocklist', body),
  deleteBlocklistEntry: (id: string) => del<{ deleted: boolean }>(`/rules/blocklist/${id}`),

  // ── Government notices ──
  govWatches: (sourceId?: string) => get<GovWatch[]>('/government/watches', { sourceId }),
  createGovWatch: (body: GovWatchInput) => post<GovWatch>('/government/watches', body),
  updateGovWatch: (
    id: string,
    body: Partial<Omit<GovWatchInput, 'sourceId'>> & { enabled?: boolean },
  ) => patch<GovWatch>(`/government/watches/${id}`, body),
  deleteGovWatch: (id: string) => del<{ deleted: boolean }>(`/government/watches/${id}`),
  checkGovWatch: (id: string) =>
    post<{ status: string; newLinks: number }>(`/government/watches/${id}/check`),
  govFlags: (f: { status?: 'OPEN' | 'ENTERED' | 'DISMISSED'; watchId?: string } = {}) =>
    get<GovFlag[]>('/government/flags', f),
  dismissGovFlag: (id: string, note?: string) =>
    post<GovFlag>(`/government/flags/${id}/dismiss`, { note }),
  enterGovNotice: (body: GovNoticeInput) => post<GovNoticeEntered>('/government/notices', body),
  govNoticeForm: (linkId: string) => get<GovNoticeForm>(`/government/notices/${linkId}`),

  // ── Reports ──
  reports: (
    f: PageQuery & {
      status?: ReportStatus[];
      reason?: ReportReason[];
      origin?: 'NATIVE' | 'EXTERNAL';
      sourceId?: string;
      jobPostId?: string;
      verified?: 'yes' | 'no';
      overdue?: 'yes';
    } = {},
  ) => get<Paged<JobReportRow> & { reasonCounts: Counts }>('/reports', f),
  resolveReport: (id: string, body: ReportResolveInput) =>
    post<{ resolved: number; status: ReportStatus }>(`/reports/${id}/resolve`, body),

  // ── Applicants: who went to apply on an employer's site through us ──
  applicants: (
    f: PageQuery & {
      kind?: ApplicantKind;
      q?: string;
      jobPostId?: string;
      sourceId?: string;
      from?: string;
      to?: string;
    } = {},
  ) => get<Paged<ApplicantRow> & { counts: Counts }>('/applicants', f),
  exportApplicants: (
    f: { kind?: ApplicantKind; q?: string; jobPostId?: string; sourceId?: string },
    format: 'csv' | 'xlsx',
  ) => blob('/applicants/export', { ...f, format }),

  // ── Analytics ──
  analytics: (f: AnalyticsFilter = {}) => get<Analytics>('/analytics', f as Params),
  exportAnalytics: (f: AnalyticsFilter, format: 'csv' | 'xlsx') =>
    blob('/analytics/export', { ...(f as Params), format }),

  // ── Settings ──
  settings: () => get<SettingsResponse>('/settings'),
  updateSettings: (body: SettingsPatch) =>
    patch<{
      settings: GlobalSettings;
      trimmed: { global: number; rollout: number; city: number; category: number };
    }>('/settings', body),
  setCounsel: (cleared: boolean, counselRef: string) =>
    post<GlobalSettings>('/settings/counsel', { cleared, counselRef }),
  setNotifyPrefs: (prefs: NotifyPrefs) => put<NotifyPrefs>('/settings/notifications', prefs),
};

export type NoticeFilter = PageQuery & {
  boardStatus?: BoardStatus[];
  noticeStatus?: NoticeStatus[];
  routeId?: string;
  sourceId?: string;
  companyId?: string;
  boardId?: string;
  consent?: 'yes' | 'no';
  q?: string;
};
