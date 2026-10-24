export interface WebhookEndpoint {
  id: string;
  url: string;
  secret?: string;
  events: string[];
  isActive: boolean;
  description: string | null;
  failureCount: number;
  lastTriggeredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  event: string;
  payload: Record<string, unknown>;
  statusCode: number | null;
  response: string | null;
  success: boolean;
  attempt: number;
  error: string | null;
  createdAt: string;
}

export interface CreateWebhookRequest {
  url: string;
  events: string[];
  description?: string;
}

export interface UpdateWebhookRequest {
  url?: string;
  events?: string[];
  description?: string;
  isActive?: boolean;
}

/**
 * Events an endpoint can subscribe to. Employers receive only their own
 * company's events; candidate profile changes concern no employer, so they
 * reach admin endpoints only (`adminOnly`) and aren't offered to employers.
 */
export const WEBHOOK_EVENTS = [
  { value: 'job.posted', label: 'Job Posted', adminOnly: false },
  { value: 'job.updated', label: 'Job Updated', adminOnly: false },
  { value: 'job.closed', label: 'Job Closed', adminOnly: false },
  { value: 'application.submitted', label: 'Application Submitted', adminOnly: false },
  { value: 'application.status_changed', label: 'Application Status Changed', adminOnly: false },
  { value: 'candidate.profile_updated', label: 'Candidate Profile Updated', adminOnly: true },
] as const;
