/**
 * Webhooks and API keys (v2, 11 Nov 2026; backend services/webhooks).
 * A company's webhook URLs belong to the company; the message format, events
 * and signature are documented at /developers/webhooks.
 */

export type WebhookEndpointState =
  | 'ACTIVE'
  | 'FAILING'
  | 'OFF'
  | 'AUTO_DISABLED'
  | 'STAFF_DISABLED';

/**
 * Whom a company URL sends as (the person who last set its address or
 * events) and what it holds back now: a URL sends only what that person's
 * dashboard shows them, while they are on the team.
 */
export interface WebhookEndpointAccess {
  sendsAs: { id: string; name: string | null };
  ok: boolean;
  /** Events it doesn't send now */
  heldBack: string[];
  /** Why, e.g. "Ravi Kumar, who set this URL up, is no longer on the team" */
  problem: string | null;
  /** The person looking may take it over (they see everything it sends) */
  canTakeOver: boolean;
}

export interface WebhookEndpoint {
  id: string;
  url: string;
  /** Only in the answer that made or rotated it: shown once */
  secret?: string;
  /** The secret's last 4 characters */
  secretHint?: string;
  events: string[];
  isActive: boolean;
  state?: WebhookEndpointState;
  description: string | null;
  /** Failed attempts in a row */
  failureCount: number;
  failingSince?: string | null;
  lastSuccessAt?: string | null;
  lastFailureAt?: string | null;
  lastError?: string | null;
  lastTriggeredAt: string | null;
  autoDisabledAt?: string | null;
  staffDisabledAt?: string | null;
  staffDisabledReason?: string | null;
  secretRotatedAt?: string | null;
  /** While the old secret still signs too (after a rotation) */
  previousSecretExpiresAt?: string | null;
  createdBy?: { id: string; name: string | null } | null;
  /** Company URLs in the settings */
  access?: WebhookEndpointAccess | null;
  createdAt: string;
  updatedAt: string;
}

export type WebhookDeliveryStatus = 'PENDING' | 'RETRYING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  event: string;
  eventId?: string | null;
  status?: WebhookDeliveryStatus;
  /** v1 rows only */
  payload?: Record<string, unknown>;
  statusCode: number | null;
  /** v1 rows only: the receiver's reply (no longer kept) */
  response?: string | null;
  /** v1 rows */
  success?: boolean;
  /** v1: the attempt number; v2: attempts made */
  attempt?: number;
  attempts?: number;
  error: string | null;
  durationMs?: number | null;
  createdAt: string;
  lastAttemptAt?: string | null;
  nextAttemptAt?: string | null;
  completedAt?: string | null;
  isTest?: boolean;
  resendOfId?: string | null;
  /** A delivery from before v2 (one row per attempt) */
  legacy?: boolean;
}

export interface WebhookDeliveryDetail extends WebhookDelivery {
  request: {
    method: string;
    url: string;
    headers: Record<string, string>;
    /** What was sent; null when hidden (staff without the grant) */
    body: Record<string, unknown> | null;
  };
  payloadHidden?: boolean;
  /** Why it is hidden, when the role doesn't show what it carries */
  payloadHiddenReason?: string;
}

export interface WebhookLimits {
  maxEndpoints: number | null;
  used: number;
  testsPerHour: number;
  resendsPerHour: number;
  maxAttempts: number;
  timeoutSeconds: number;
  retryScheduleMinutes: number[];
  autoDisableAfterFailures: number;
  retentionDays: number;
}

export interface WebhookListResult {
  items: WebhookEndpoint[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  /** Whose URLs: a company's, an admin's own, or Hire Adda's WhatsApp ones */
  scope?: 'company' | 'staff' | 'whatsapp';
  /** Whether the company's plan includes Webhooks & API (`feature.webhooks_api`) */
  plan?: { included: boolean };
  limits?: WebhookLimits;
}

export interface WebhookCatalogEvent {
  key: string;
  group: string;
  label: string;
  description: string;
  staffOnly: boolean;
  /** The team permission that shows what it carries ("See applicants"), besides Integrations */
  teamPermission?: string | null;
  teamPermissionLabel?: string | null;
  /** In the settings: whether the person may choose it */
  allowed?: boolean;
  /** A whole sample message (the envelope with this event's data) */
  sample: Record<string, unknown>;
}

export interface WebhookCatalog {
  apiVersion: string;
  events: WebhookCatalogEvent[];
}

export interface CreateWebhookRequest {
  url: string;
  events: string[];
  description?: string;
}

export interface UpdateWebhookRequest {
  url?: string;
  events?: string[];
  description?: string | null;
  isActive?: boolean;
  /** Make the URL send as you (you must see all its events) */
  takeOver?: boolean;
}

export type RotateWindow = 'now' | '1h' | '24h' | '7d';

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  state: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
  createdBy?: { id: string; name: string | null } | null;
  /** An active key: what it can't read now (it reads as its maker), and why */
  access?: { ok: boolean; heldBack: string[]; problem: string | null } | null;
}

export interface ApiKeyScopeOption {
  value: string;
  label: string;
  /** The team permission it needs ("See applicants") */
  permissionLabel?: string;
  /** Whether the person may give a key this scope */
  allowed?: boolean;
}

export interface ApiKeyList {
  items: ApiKey[];
  /** Whether the company's plan includes Webhooks & API */
  plan: { included: boolean };
  limits: { maxKeys: number; active: number; requestsPerMinute: number };
  scopes: ApiKeyScopeOption[];
}

/**
 * Events a company can subscribe to, before the catalogue loads (the
 * catalogue from the API is the full list, with descriptions and samples).
 * Candidate profile changes concern no company: staff endpoints only.
 */
export const WEBHOOK_EVENTS = [
  { value: 'job.posted', label: 'Job Posted', adminOnly: false },
  { value: 'job.updated', label: 'Job Updated', adminOnly: false },
  { value: 'job.closed', label: 'Job Closed', adminOnly: false },
  { value: 'application.submitted', label: 'Application Submitted', adminOnly: false },
  { value: 'application.status_changed', label: 'Application Status Changed', adminOnly: false },
  { value: 'candidate.profile_updated', label: 'Candidate Profile Updated', adminOnly: true },
] as const;

// ── Super Admin → Webhooks (every company's URLs and keys) ──

export interface AdminWebhookRow extends WebhookEndpoint {
  company: { id: string; name: string; slug: string | null } | null;
  staffEndpoint: boolean;
  last24h: { succeeded: number; failed: number; waiting: number };
  plan?: { included: boolean };
}

export interface WebhookSettings {
  limits: {
    maxEndpointsPerCompany: number;
    perEndpointPerMinute: number;
    perCompanyPerMinute: number;
    globalPerMinute: number;
    testsPerHour: number;
    resendsPerHour: number;
  };
  delivery: { maxAttempts: number; autoDisableAfterFailures: number; timeoutSeconds: number };
  retention: { deliveryDays: number };
  apiKeys: { maxPerCompany: number; requestsPerMinute: number };
}

export interface AdminWebhookOverview {
  endpoints: {
    total: number;
    active: number;
    failing: number;
    autoDisabled: number;
    staffDisabled: number;
  };
  deliveries24h: { succeeded: number; failed: number; waiting: number; cancelled: number };
  apiKeys: { active: number };
  settings: WebhookSettings;
  retryScheduleMinutes: number[];
}

export interface AdminApiKeyRow extends ApiKey {
  lastUsedIp: string | null;
  company: { id: string; name: string; slug: string | null };
}

export interface AdminPage<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
