/**
 * The audit trail as the audit page reads it (backend/src/audit, 6 Nov 2026).
 */
import type { AuditIntegrityStatus } from './admin';

export type AuditCategory = 'SECURITY' | 'ADMIN' | 'FINANCE' | 'USER' | 'READ';
export type AuditSeverity = 'INFO' | 'NOTICE' | 'WARNING' | 'CRITICAL';
export type AuditOutcome = 'SUCCESS' | 'FAILED' | 'INCOMPLETE';
export type AuditActorType = 'USER' | 'SYSTEM' | 'WEBHOOK' | 'API' | 'ANONYMOUS';

export interface AuditPerson {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: string;
}

export interface AuditFieldChange {
  before: unknown;
  after: unknown;
}

export interface AuditEntry {
  id: string;
  action: string;
  label: string;
  registered: boolean;
  entity: string;
  entityId: string | null;
  performedBy: string | null;
  actorId: string | null;
  actorType: AuditActorType | null;
  actorRole: string | null;
  category: AuditCategory;
  categoryLabel: string;
  severity: AuditSeverity;
  retention: 'LONG' | 'STANDARD' | 'SHORT';
  outcome: AuditOutcome | null;
  reason: string | null;
  details: Record<string, unknown> | null;
  changes: Record<string, AuditFieldChange> | null;
  ipAddress: string | null;
  userAgent: string | null;
  country: string | null;
  city: string | null;
  source: string | null;
  requestId: string | null;
  sessionId: string | null;
  createdAt: string;
  seal: string | null;
  sealedAt: string | null;
  integrity: { status: AuditIntegrityStatus; sealedAt: string | null };
  storedIntegrity: string | null;
  integrityCheckedAt: string | null;
  chainSeq: string | null;
  chainHash: string | null;
  pseudonymisedAt: string | null;
  restoredFrom: string | null;
  /** Whose record the entry changed, when it isn't the actor's own (backend audit/capture.ts) */
  subjectId?: string | null;
  isArchived: boolean;
  user: AuditPerson | null;
}

export interface AuditPage {
  items: AuditEntry[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore?: boolean;
}

/** The filters, as the page's address and the API take them. */
export interface AuditQuery {
  q?: string;
  actions?: string[];
  entity?: string;
  entityId?: string;
  person?: string;
  actorId?: string;
  ip?: string;
  outcomes?: string[];
  integrity?: string[];
  categories?: string[];
  actorTypes?: string[];
  roles?: string[];
  severities?: string[];
  requestId?: string;
  sessionId?: string;
  source?: string;
  from?: string;
  to?: string;
}

export interface AuditActionInfo {
  action: string;
  label: string;
  category: AuditCategory;
  severity: AuditSeverity;
  retention: string;
  registered: boolean;
  description: string | null;
  count: number;
}

export interface AuditMeta {
  actions: AuditActionInfo[];
  entities: Array<{ entity: string; count: number }>;
  sources: Array<{ source: string | null; count: number }>;
  roles: string[];
  categories: Array<{ value: AuditCategory; label: string }>;
  severities: AuditSeverity[];
  outcomes: string[];
  actorTypes: string[];
  integrity: string[];
  sealKey: boolean;
  you: { sensitive: boolean; canExport: boolean; canManage: boolean; superAdmin: boolean };
  retentionMonths: { LONG: number; STANDARD: number; SHORT: number };
  hotMonths: number;
}

export interface AuditEntryDetail {
  entry: AuditEntry;
  related: AuditEntry[];
  chain: { seq: string | null; hash: string | null; previous: string | null; next: string | null };
}

export interface AuditHistory extends AuditPage {
  entityId: string;
  entity: string | null;
  entities: Array<{ entity: string; count: number }>;
}

export interface AuditPersonActivity extends AuditPage {
  person: AuditPerson | null;
  userId: string;
  failed: number;
}

export interface AuditDashboardData {
  days: number;
  activity: Array<{
    day: string;
    total: number;
    failed: number;
    byCategory: Record<string, number>;
  }>;
  outcomes: Record<string, number>;
  topActions: Array<{ action: string; label: string; count: number }>;
  topActors: Array<{ actorId: string; user: AuditPerson | null; count: number }>;
  integrity: {
    sealKey: boolean;
    notSealed: number;
    byStatus: Record<string, number>;
    lastRun: AuditIntegrityRun | null;
    unchained: number;
    lastAnchor: AuditAnchor | null;
    failedWritesToday: { total: number; byAction: Record<string, number> };
  };
  table: { bytes: number; rows: number };
}

export interface AuditIntegrityRun {
  id: string;
  checked: number;
  counts: Record<string, number>;
  chainChecked: number;
  chainBreaks: number;
  gaps: { chain?: Array<{ from: string; to: string }>; hours?: string[] } | null;
  startedAt: string;
  finishedAt: string;
}

export interface AuditAnchor {
  id: string;
  day: string;
  seq: string;
  hash: string;
  entries: number;
  storedAt: string | null;
  createdAt: string;
}

export interface AuditIntegrity {
  sealKey: boolean;
  runs: AuditIntegrityRun[];
  chain: {
    head: { seq: string; hash: string } | null;
    unchained: number;
    tombstones: number;
    anchors: AuditAnchor[];
  };
  lock: { trigger: boolean };
}

export interface AuditSavedView {
  id: string;
  ownerId: string;
  name: string;
  filters: AuditQuery;
  shared: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuditExport {
  id: string;
  requestedBy: string | null;
  format: 'csv' | 'json';
  status: 'QUEUED' | 'RUNNING' | 'READY' | 'FAILED' | 'EXPIRED';
  rowCount: number | null;
  sha256: string | null;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string | null;
  fileKey: string | null;
}

export interface AuditLegalHold {
  id: string;
  name: string;
  reason: string;
  entity: string | null;
  entityId: string | null;
  actorId: string | null;
  from: string | null;
  to: string | null;
  createdBy: string | null;
  createdAt: string;
  releasedAt: string | null;
  releasedBy: string | null;
  matched?: number;
}

export interface AuditArchive {
  id: string;
  month: string;
  retention: string;
  fileKey: string;
  rowCount: number;
  firstAt: string;
  lastAt: string;
  sha256: string;
  signature: string;
  expiresAt: string;
  deletedAt: string | null;
  restoredAt: string | null;
  createdAt: string;
}

export interface AuditSettings {
  retentionMonths: { LONG: number; STANDARD: number; SHORT: number };
  hotMonths: number;
  alerts: {
    enabled: boolean;
    channels: { inApp: boolean; email: boolean; slack: boolean; discord: boolean };
    recipients: string[];
    rules: {
      newStaffAccount: boolean;
      permissionGrant: boolean;
      staffMfaDisabled: boolean;
      failedSignInBurst: { enabled: boolean; threshold: number; minutes: number };
      bulkDeletion: { enabled: boolean; threshold: number };
      bulkExport: { enabled: boolean; threshold: number };
      settingsChange: boolean;
      integrity: boolean;
    };
  };
  weeklySummary: { enabled: boolean };
  stream: { enabled: boolean; webhook: boolean; bigquery: boolean };
}

export interface AuditSettingsResponse {
  settings: AuditSettings;
  channels: { slack: boolean; slackCritical: boolean; discord: boolean };
  stream: { webhook: boolean; signed: boolean; bigquery: boolean };
}
