import type {
  BlocklistType,
  BoardStatus,
  LegalBasis,
  MappingField,
  MatchType,
  Operation,
  PublishMode,
  RecordState,
  ReportReason,
  RunStatus,
  SeoMode,
  SourceCategory,
  SourceMedium,
  SourceStatus,
  Trigger,
  ChangeType,
  ClusterStatus,
  NoticeStatus,
  ChangeKind,
} from '@/types/external-jobs';

/** Readable names for the engine's enums, and dropdown options built from them. */

export const LEGAL_BASIS_LABEL: Record<LegalBasis, string> = {
  PUBLISHER_AGREEMENT: 'Publisher agreement',
  PARTNER_PROGRAMME: 'Partner programme',
  EMPLOYER_CONSENT: 'Employer consent',
  PUBLIC_CAREERS_API: 'Public careers API',
  OFFICIAL_NOTICE: 'Official notice',
};

export const PUBLISH_MODE_LABEL: Record<PublishMode, string> = {
  AUTO_PUBLISH: 'Publish automatically',
  REVIEW_FIRST: 'Review first',
  MANUAL: 'Manual',
};

export const PUBLISH_MODE_HINT: Record<PublishMode, string> = {
  AUTO_PUBLISH: 'Records that pass moderation go live, within the caps.',
  REVIEW_FIRST: 'Records wait in the warehouse until someone publishes them.',
  MANUAL:
    'Nothing runs on a schedule; operations run by hand and records are published from the warehouse.',
};

/** What the crawler asked for (backend/src/ingest/http/crawl-context.ts) */
export const CRAWL_PURPOSE_LABEL: Record<string, string> = {
  board: "A board's run",
  discovery: 'Discovery',
  'link-check': 'Link check',
  government: 'Government page',
  logo: 'Logo',
  recheck: 'Job read again',
  connect: 'Connect your ATS',
  test: 'Test or dry run',
  preview: 'Link preview',
  other: 'Other',
};

export const CATEGORY_LABEL: Record<SourceCategory, string> = {
  ATS_PUBLIC: 'ATS public API',
  ATS_PARTNER: 'ATS partner feed',
  EMPLOYER_FEED: 'Employer feed',
  STAFFING_FEED: 'Staffing feed',
  CAREERS_SITE: 'Careers site',
  AGGREGATOR: 'Aggregator',
  GOVERNMENT: 'Government',
};

export const MEDIUM_LABEL: Record<SourceMedium, string> = {
  JSON_API: 'JSON API',
  XML_FEED: 'XML feed',
  RSS_ATOM: 'RSS / Atom',
  SITEMAP_JSONLD: 'Sitemap + JSON-LD',
  PUSH_API: 'Push API',
  FILE_IMPORT: 'File import',
  MANUAL: 'Manual entry',
};

export const SOURCE_STATUS_LABEL: Record<SourceStatus, string> = {
  DRAFT: 'Draft',
  TESTING: 'Testing',
  ACTIVE: 'Active',
  PAUSED: 'Paused',
  HIDDEN: 'Hidden',
  PURGING: 'Purging',
  REMOVED: 'Removed',
};

export const BOARD_STATUS_LABEL: Record<BoardStatus, string> = {
  CANDIDATE: 'To review',
  NOTICE_PERIOD: 'Notice period',
  ACTIVE: 'Active',
  PAUSED: 'Paused',
  OPTED_OUT: 'Opted out',
  REJECTED: 'Rejected',
  DEAD: 'Dead',
};

export const OPERATION_LABEL: Record<Operation, string> = {
  DISCOVER: 'Discover',
  FETCH_NEW: 'Fetch new',
  REFRESH: 'Refresh',
  CHECK_EXPIRY: 'Check expiry',
  REMOVE: 'Remove',
};

export const OPERATION_HINT: Record<Operation, string> = {
  DISCOVER: 'Finds new boards on a multi-board provider, or new feeds from a partner.',
  FETCH_NEW: 'Adds jobs the warehouse has not seen.',
  REFRESH: 'Re-reads known jobs and applies their changes.',
  CHECK_EXPIRY: 'Closes jobs by absence, time-to-live, deadline or liveness check.',
  REMOVE: 'Closes withdrawn or opted-out jobs, then purges them on the retention schedule.',
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  QUEUED: 'Queued',
  RUNNING: 'Running',
  SUCCEEDED: 'Succeeded',
  PARTIAL: 'Partial',
  SUSPECT: 'Suspect',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  ABORTED: 'Aborted',
};

export const TRIGGER_LABEL: Record<Trigger, string> = {
  SCHEDULE: 'Schedule',
  MANUAL: 'Manual',
  ONE_TIME: 'One-time',
  RERUN: 'Re-run',
  RESUME: 'Resume',
  EVENT: 'Event',
  PUSH: 'Push',
  DRY_RUN: 'Dry run',
  BACKFILL: 'Backfill',
};

export const RECORD_STATES: RecordState[] = [
  'STAGED',
  'QUARANTINED',
  'HELD',
  'REJECTED',
  'ACTIVE',
  'HIDDEN_TEMP',
  'DUPLICATE',
  'SUPPRESSED',
  'CLOSED',
  'PURGED',
];

export const CHANGE_TYPE_LABEL: Record<ChangeType, string> = {
  NEW: 'New',
  UPDATED: 'Updated',
  REMOVED: 'Removed at source',
  REAPPEARED: 'Reappeared',
  EDITED: 'Edited here',
};

export const SEO_MODE_LABEL: Record<SeoMode, string> = {
  INDEX_MARKUP: 'Indexed with markup',
  INDEX_NO_MARKUP: 'Indexed, no markup',
  CANONICAL_SOURCE: 'Canonical to source',
  NOINDEX: 'Not indexed',
};

export const MATCH_TYPE_LABEL: Record<MatchType, string> = {
  ATS_IDENTITY: 'ATS identity',
  APPLY_URL: 'Apply URL',
  FINGERPRINT: 'Fingerprint',
  SIMHASH: 'Near-duplicate text',
  NATIVE: 'Native job',
  MANUAL: 'Manual',
};

export const CLUSTER_STATUS_LABEL: Record<ClusterStatus, string> = {
  AUTO_RESOLVED: 'Resolved automatically',
  NEEDS_REVIEW: 'Needs review',
  REVIEWED: 'Reviewed',
  DISSOLVED: 'Dissolved',
};

export const NOTICE_STATUS_LABEL: Record<NoticeStatus, string> = {
  PENDING: 'Pending',
  SENT: 'Sent',
  DELIVERED: 'Delivered',
  BOUNCED: 'Bounced',
  FAILED: 'Failed',
  OPTED_OUT: 'Opted out',
  CONSENTED: 'Consented',
  SUPERSEDED: 'Superseded',
};

export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  CLOSED: 'Job closed',
  BROKEN_LINK: 'Broken link',
  SCAM: 'Scam',
  FEE_REQUESTED: 'Fee asked',
  DUPLICATE: 'Duplicate',
  WRONG_DETAILS: 'Wrong details',
  RIGHTS_HOLDER: 'Rights holder takedown',
  OTHER: 'Other',
};

export const BLOCKLIST_TYPE_LABEL: Record<BlocklistType, string> = {
  COMPANY_NAME: 'Company name',
  COMPANY_DOMAIN: 'Company domain',
  APPLY_HOST: 'Apply host',
  KEYWORD: 'Keyword',
  EXTERNAL_ID: 'Record id',
  BOARD: 'Board',
  EMPLOYER_OPT_OUT: 'Employer opt-out',
};

export const MAPPING_FIELD_LABEL: Record<MappingField, string> = {
  functionalArea: 'Functional area',
  department: 'Department',
  category: 'Category',
  jobType: 'Job type',
  workMode: 'Work mode',
  experienceLevel: 'Experience level',
  education: 'Education',
  location: 'Location',
  skill: 'Skill',
};

export const CHANGE_KIND_LABEL: Record<ChangeKind, string> = {
  TITLE: 'Title changed',
  SALARY: 'Salary changed',
  LOCATION: 'Location changed',
  DESCRIPTION: 'Description changed',
  EXPIRY: 'Expiry changed',
  COMPANY: 'Company changed',
  CLOSED: 'Closed',
  REOPENED: 'Reopened',
  MASS_CLOSE: 'Mass close',
  SUSPECT_RUN: 'Suspect run',
  SOURCE_HEALTH: 'Source health',
  OPT_OUT: 'Employer opt-out',
  REPORT: 'Job report',
  COMPANY_MATCH: 'Company registration match',
  GOV_NOTICE: 'Government notice',
};

/** Why a record waits in STAGED (its `decisions.stagedReason`). */
export const STAGED_REASON_LABEL: Record<string, string> = {
  REVIEW_FIRST: 'Waiting for review (review first)',
  MANUAL: 'Manual publish mode',
  COMPANY_REVIEW: 'Company to confirm',
  LOW_QUALITY: 'Below the quality minimum',
  SECOND_CHECK: 'Second check (government)',
  COUNSEL_GATE: 'Counsel gate closed',
  GLOBAL_HIDE: 'Hide-all is on',
  ROLLOUT: 'Outside the go-live share',
  CAP_GLOBAL: 'Global cap reached',
  CAP_SOURCE: 'Source cap reached',
  CAP_SOURCE_DAILY: 'Source daily cap reached',
  CAP_BOARD: 'Board cap reached',
  CAP_CITY: 'City cap reached',
  CAP_CATEGORY: 'Category cap reached',
  RESTORED: 'Restored',
};

/** A label map as dropdown options. */
export function optionsOf<K extends string>(
  labels: Record<K, string>,
): Array<{ value: K; label: string }> {
  return (Object.keys(labels) as K[]).map((value) => ({ value, label: labels[value] }));
}
