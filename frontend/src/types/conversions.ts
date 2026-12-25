/**
 * Conversions & tracking (/super-admin/conversions): the backend's reports
 * (backend/src/tracking/reports.ts) and tag settings (tracking/settings.ts).
 */

export interface ConversionsQuery {
  from?: string;
  to?: string;
  device?: 'mobile' | 'tablet' | 'desktop';
  source?: string;
  /** Every visit, automated ones too; without it, those someone made */
  visits?: 'all';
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
  /** Visits that converted (signing in doesn't count), and their share of all */
  convertingVisits: number;
  conversionRate: number | null;
  revenue: number;
  previousRevenue: number;
  signUpsByRole: { role: string; count: number }[];
  daily: { day: string; conversions: Record<string, number> }[];
  /** `converting`: visits that converted. One visit can make several conversions */
  topSources: {
    source: string;
    medium: string;
    visits: number;
    converting: number;
    conversions: number;
  }[];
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
  /** The step most left at, and how many had got there */
  biggestDrop: { step: string; left: number; of: number } | null;
}

export interface FunnelStepReport {
  key: string;
  label: string;
  optional: boolean;
  /** Everyone who got at least this far: `leftHere` + `skippedHere` + the next step's `journeys` */
  journeys: number;
  fromStart: number | null;
  fromPrevious: number | null;
  leftHere: number;
  /** Chose "Skip for now" here (onboarding) */
  skippedHere: number;
  /** Fewer than `journeys` where some go straight past the step */
  shownTo: number;
  medianSeconds: number | null;
}

export interface FunnelReport {
  id: string;
  label: string;
  description: string;
  started: number;
  completed: number;
  completionRate: number | null;
  /** Each person counted once over all their visits */
  byPerson: boolean;
  /** Visits left out: nobody made them */
  idleVisits: number;
  steps: FunnelStepReport[];
  byDevice: { device: string; started: number; completed: number }[];
  bySource: { source: string; started: number; completed: number }[];
  /** By career stage (27 Nov 2026): candidate onboarding; an older API leaves it out */
  byStage?: { stage: string; started: number; completed: number }[];
}

export interface FormReport {
  form: string;
  label: string;
  /** Visits: `successes` + `abandons` */
  starts: number;
  successes: number;
  abandons: number;
  /** Of `abandons` */
  leftAfterError: number;
  skipped: number;
  /** Times */
  errors: number;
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
    label: string;
    byStaff: boolean;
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
  /** Visits that converted. One visit can make several conversions */
  converting: number;
  conversions: Record<string, number>;
  total: number;
  revenue: number;
}

export interface AttributionReport {
  conversions: { name: string; label: string }[];
  sources: AttributionRow[];
  campaigns: AttributionRow[];
  landingPages: AttributionRow[];
  /** Visits from ads, by the click tag they arrived with */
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
