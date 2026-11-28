/**
 * Conversions & tracking (/super-admin/conversions): the backend's reports
 * (backend/src/tracking/reports.ts) and tag settings (tracking/settings.ts).
 */

export interface ConversionsQuery {
  from?: string;
  to?: string;
  device?: 'mobile' | 'tablet' | 'desktop';
  source?: string;
  name?: string;
}

export interface ConversionRow {
  name: string;
  label: string;
  primary: boolean;
  source: 'SERVER' | 'WEB';
  count: number;
  previous: number;
  value: number;
  browserSeen: number | null;
  browserMatch: number | null;
}

export interface ConversionsOverview {
  from: string;
  to: string;
  visits: number;
  previousVisits: number;
  visitors: number;
  conversions: ConversionRow[];
  conversionRate: number | null;
  revenue: number;
  previousRevenue: number;
  signUpsByRole: { role: string; count: number }[];
  daily: { day: string; visits: number; conversions: Record<string, number> }[];
  topSources: { source: string; medium: string; visits: number; conversions: number }[];
  consent: { choice: string; visits: number }[];
  devices: { device: string; visits: number; conversions: number }[];
}

export interface FunnelSummary {
  id: string;
  label: string;
  started: number;
  completed: number;
  completionRate: number | null;
  previousRate: number | null;
  biggestDropStep: string | null;
}

export interface FunnelStepReport {
  key: string;
  label: string;
  optional: boolean;
  journeys: number;
  fromStart: number | null;
  fromPrevious: number | null;
  leftHere: number;
  medianSeconds: number | null;
}

export interface FunnelReport {
  id: string;
  label: string;
  description: string;
  started: number;
  completed: number;
  completionRate: number | null;
  steps: FunnelStepReport[];
  byDevice: { device: string; started: number; completed: number }[];
  bySource: { source: string; started: number; completed: number }[];
  /** By career stage (27 Nov 2026): candidate onboarding; an older API leaves it out */
  byStage?: { stage: string; started: number; completed: number }[];
}

export interface FormReport {
  form: string;
  label: string;
  starts: number;
  submits: number;
  successes: number;
  errors: number;
  abandons: number;
  completionRate: number | null;
  medianSecondsToSubmit: number | null;
  topErrors: { code: string; count: number }[];
  topAbandonFields: { field: string; count: number }[];
}

export interface EventsReport {
  totals: {
    name: string;
    label: string;
    category: string;
    source: string;
    count: number;
    previous: number;
  }[];
  series: { day: string; web: number; server: number }[] | null;
  recent: {
    at: string;
    name: string;
    subject: string | null;
    step: string | null;
    source: string;
    role: string | null;
    device: string | null;
    trafficSource: string;
    path: string | null;
    value: number | null;
  }[];
}

export interface AttributionRow {
  key: string;
  visits: number;
  conversions: Record<string, number>;
  total: number;
  revenue: number;
}

export interface AttributionReport {
  conversions: { name: string; label: string }[];
  sources: AttributionRow[];
  campaigns: AttributionRow[];
  landingPages: AttributionRow[];
  paidClicks: { type: string; visits: number; conversions: number }[];
}

export interface ActivationStep {
  key: string;
  label: string;
  count: number;
  fromStart: number | null;
  fromPrevious: number | null;
}

export interface ActivationReport {
  from: string;
  to: string;
  roles: { role: 'CANDIDATE' | 'EMPLOYER'; label: string; steps: ActivationStep[] }[];
}

export interface TagHealthReport {
  checkedVisits: number;
  tags: { tag: string; visits: number; share: number | null }[];
  consent: { choice: string; visits: number; share: number | null }[];
  choices: { analytics: number; marketing: number; total: number };
}

export interface TrackingPlan {
  events: {
    name: string;
    label: string;
    category: string;
    conversion: { source: 'SERVER' | 'WEB'; primary?: boolean } | null;
    fromBrowser: boolean;
  }[];
  conversions: { name: string; label: string; source: 'SERVER' | 'WEB'; primary: boolean }[];
  funnels: {
    id: string;
    label: string;
    description: string;
    steps: { key: string; label: string; optional?: boolean; event?: string }[];
  }[];
  forms: Record<string, string>;
}

export type TagKey =
  | 'ga4'
  | 'gtm'
  | 'google_ads'
  | 'clarity'
  | 'contentsquare'
  | 'posthog'
  | 'adobe'
  | 'cloudflare'
  | 'meta'
  | 'linkedin'
  | 'pinterest'
  | 'reddit'
  | 'x'
  | 'tiktok'
  | 'quora'
  | 'bing'
  | 'snap';

export interface TrackingSettings {
  googleAds: {
    conversionId: string;
    labels: Record<string, string>;
    enhancedConversions: boolean;
    callConversion: { label: string; phoneNumber: string };
  };
  linkedin: { conversions: Record<string, string> };
  x: { events: Record<string, string> };
  meta: { capiEnabled: boolean; pixelId: string; testEventCode: string };
  ga4: { serverEvents: boolean };
  conversionValues: Record<string, number>;
  disabledTags: TagKey[];
  firstParty: boolean;
  retentionDays: number;
}

export interface TrackingSettingsView {
  settings: TrackingSettings;
  meta: { accessTokenSet: boolean; encrypted: boolean };
  server: { ga4Configured: boolean; ga4MeasurementId: string | null };
  updatedAt: string | null;
  updatedBy: string | null;
}
