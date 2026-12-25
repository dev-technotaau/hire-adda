/**
 * The visitor analytics' reports (16 Nov 2026), as the API sends them
 * (/super-admin/conversions/visits/…; backend src/tracking/visits).
 */
import type { ConversionsQuery } from './conversions';

export type Channel =
  | 'Direct'
  | 'Organic search'
  | 'Paid search'
  | 'Organic social'
  | 'Paid social'
  | 'Display'
  | 'Email'
  | 'WhatsApp & SMS'
  | 'AI assistants'
  | 'Affiliates'
  | 'Referral'
  | 'Campaign';

export interface VisitsQuery extends ConversionsQuery {
  channel?: string;
  country?: string;
  pageType?: string;
  path?: string;
  by?: 'path' | 'route';
  heatDevice?: 'mobile' | 'tablet' | 'desktop';
  heatKind?: 'click' | 'rage' | 'dead';
  q?: string;
  converted?: 'yes' | 'no';
  level?: 'type' | 'route';
  page?: number;
  limit?: number;
  archived?: 'yes' | 'no';
}

/** Which visits a period has, and whether the one before it is on record */
export interface PeriodReport {
  visits: number;
  /** Of `visits`, the automated ones */
  leftOut: number;
  since: string | null;
  comparable: boolean;
}

// ── Traffic ──

export interface TrafficKpis {
  views: number;
  sessions: number;
  visitors: number;
  newVisitors: number;
  returningVisitors: number;
  engagedSessions: number;
  engagedRate: number | null;
  bounceRate: number | null;
  viewsPerSession: number | null;
  avgSessionActiveMs: number | null;
  avgPageActiveMs: number | null;
  convertingSessions: number;
  conversionRate: number | null;
  signedInSessions: number;
  consentedShare: number | null;
}

export interface LiveNow {
  activeVisits: number;
  views30m: number;
  perMinute: number[];
  pages: Array<{ path: string; visits: number }>;
  channels: Array<{ key: string; visits: number }>;
}

export interface TrafficReport {
  now: TrafficKpis;
  before: TrafficKpis;
  change: Record<keyof TrafficKpis, number | null>;
  days: Array<{
    day: string;
    views: number;
    sessions: number;
    engaged: number;
    converting: number;
  }>;
  hours: Array<{ dow: number; hour: number; views: number; sessions: number }>;
  channels: Array<{
    channel: string;
    sessions: number;
    views: number;
    engagedRate: number | null;
    converting: number;
    conversionRate: number | null;
    before: number;
    change: number | null;
  }>;
  devices: Array<{ key: string; sessions: number }>;
  browsers: Array<{ key: string; sessions: number }>;
  systems: Array<{ key: string; sessions: number }>;
  countries: Array<{ key: string; sessions: number }>;
  pageTypes: Array<{ key: string; views: number; activeMs: number | null }>;
  consent: Array<{ key: string; sessions: number }>;
  live: LiveNow;
}

// ── Pages ──

export interface PageRow {
  key: string;
  pageType: string;
  views: number;
  sessions: number;
  visitors: number;
  entries: number;
  exits: number;
  exitRate: number | null;
  bounceRate: number | null;
  avgActiveMs: number | null;
  avgScroll: number | null;
  converting: number;
  conversionRate: number | null;
  rageClicks: number;
  deadClicks: number;
  errors: number;
  notFound: number;
  prevViews: number;
  change: number | null;
  score: number | null;
  trend: number[] | null;
}

export interface PageMove {
  key: string;
  views: number;
  prevViews: number;
  change: number | null;
}

export interface PagesReport {
  by: 'path' | 'route';
  rows: PageRow[];
  totals: {
    views: number;
    sessions: number;
    avgActiveMs: number | null;
    avgScroll: number | null;
    exitRate: number | null;
    conversionRate: number | null;
  };
  rising: PageMove[];
  falling: PageMove[];
  fresh: PageMove[];
  gone: PageMove[];
  best: Array<{ key: string; score: number; views: number }>;
  worst: Array<{ key: string; score: number; views: number }>;
  pageTypes: Array<{
    key: string;
    views: number;
    prevViews: number;
    change: number | null;
    avgActiveMs: number | null;
    conversionRate: number | null;
  }>;
  days: string[];
  scoreWeights: { conversion: number; time: number; staying: number; reading: number };
}

export interface PageKpis {
  views: number;
  sessions: number;
  visitors: number;
  entries: number;
  exits: number;
  exitRate: number | null;
  bounceRate: number | null;
  avgActiveMs: number | null;
  avgScroll: number | null;
  converting: number;
  conversionRate: number | null;
  rageClicks: number;
  deadClicks: number;
  errors: number;
  notFound: number;
}

export interface ViaRow {
  cta: string | null;
  label: string | null;
  place: string | null;
}

export interface PageDetail {
  key: string;
  by: 'path' | 'route';
  now: PageKpis;
  before: PageKpis;
  vitals: {
    lcpMs: number | null;
    inpMs: number | null;
    cls: number | null;
    ttfbMs: number | null;
    fcpMs: number | null;
    samples: number;
  };
  days: Array<{ day: string; views: number; sessions: number; avgActiveMs: number | null }>;
  prevDays: Array<{ day: string; views: number }>;
  cameFrom: Array<{ kind: 'page' | 'source'; key: string; channel?: string; views: number }>;
  wentTo: Array<{ kind: 'page' | 'left'; key: string; views: number }>;
  exitKinds: Array<{ key: string; views: number }>;
  clickedToLeave: Array<ViaRow & { views: number; top: string | null }>;
  arrivedVia: Array<ViaRow & { views: number }>;
  scroll: Array<{ depth: number; reached: number }>;
  time: Array<{ bucket: string; views: number }>;
  devices: Array<{ key: string; views: number }>;
  channels: Array<{ key: string; views: number }>;
  countries: Array<{ key: string; views: number }>;
  conversions: Array<{ name: string; label: string; sessions: number }>;
}

// ── Landing pages ──

export interface LandingRow {
  key: string;
  pageType: string;
  sessions: number;
  prevSessions: number;
  change: number | null;
  bounceRate: number | null;
  avgPages: number | null;
  avgActiveMs: number | null;
  converting: number;
  conversionRate: number | null;
  keyPageRate: number | null;
  topChannel: string | null;
  topSource: string | null;
  topNext: string | null;
  trend: number[] | null;
}

export interface LandingReport {
  by: 'path' | 'route';
  rows: LandingRow[];
  totals: { sessions: number; bounceRate: number | null; conversionRate: number | null };
  sources: string[];
  matrix: Array<{ landing: string; source: string; sessions: number }>;
  channels: string[];
  channelMatrix: Array<{ landing: string; channel: string; sessions: number }>;
  outcomes: Array<{ landingType: string; outcome: string; sessions: number }>;
  days: string[];
}

export interface LandingKpis {
  sessions: number;
  bounceRate: number | null;
  avgPages: number | null;
  avgActiveMs: number | null;
  converting: number;
  conversionRate: number | null;
  keyPageRate: number | null;
}

type Split = Array<{ key: string; sessions: number; converting: number }>;

export interface LandingDetail {
  key: string;
  by: 'path' | 'route';
  now: LandingKpis;
  before: LandingKpis;
  days: Array<{ day: string; sessions: number; converting: number }>;
  channels: Split;
  sources: Split;
  campaigns: Split;
  devices: Split;
  countries: Split;
  next: Array<{ key: string; sessions: number }>;
  ends: Array<{ key: string; sessions: number }>;
  ctas: Array<ViaRow & { sessions: number }>;
  conversions: Array<{ name: string; label: string; sessions: number }>;
  depth: Array<{ bucket: string; sessions: number }>;
  time: Array<{ bucket: string; sessions: number }>;
}

// ── Journeys ──

export interface SankeyNode {
  id: string;
  step: number;
  label: string;
  sessions: number;
}

export interface JourneysReport {
  level: 'type' | 'route';
  sessions: number;
  paths: Array<{
    steps: string[];
    sessions: number;
    converting: number;
    conversionRate: number | null;
    avgActiveMs: number | null;
  }>;
  flow: {
    nodes: SankeyNode[];
    links: Array<{ source: string; target: string; sessions: number }>;
  };
  transitions: Array<{ from: string; to: string; views: number }>;
  steps: Array<{ step: number; sessions: number; avgActiveMs: number | null; leftHere: number }>;
  depth: Array<{ bucket: string; sessions: number }>;
  time: Array<{ bucket: string; sessions: number }>;
  ends: Array<{ key: string; sessions: number; views: number; exitRate: number | null }>;
  timeToConvert: Array<{ bucket: string; sessions: number }>;
  conversions: Array<{
    name: string;
    label: string;
    sessions: number;
    avgPages: number | null;
    medianMs: number | null;
    landings: Array<{ key: string; sessions: number }>;
    lastPages: Array<{ key: string; sessions: number }>;
    channels: Array<{ key: string; sessions: number }>;
  }>;
}

// ── Entry points ──

export interface EntryTarget {
  pageType: string;
  label: string;
  views: number;
  sessions: number;
  prevViews: number;
  change: number | null;
  fromSite: number;
  fromOutside: number;
  converting: number;
  conversionRate: number | null;
  conversions: Array<{ name: string; label: string; sessions: number }>;
  fromPages: Array<{ key: string; pageType: string; views: number }>;
  ctas: Array<ViaRow & { views: number; fromPage: string | null }>;
  sources: Array<{ key: string; channel: string; views: number }>;
  campaigns: Array<{ key: string; views: number }>;
}

export interface EntryPointsReport {
  targets: EntryTarget[];
  matrix: Array<{ from: string; to: string; views: number }>;
  ctas: Array<
    ViaRow & {
      fromType: string | null;
      toType: string | null;
      topTarget: string | null;
      navigations: number;
      sessions: number;
      converting: number;
      conversionRate: number | null;
    }
  >;
  ctaClicks: Array<{
    cta: string;
    place: string | null;
    clicks: number;
    prevClicks: number;
    change: number | null;
  }>;
  modals: Array<{
    modal: string;
    opens: number;
    prevOpens: number;
    change: number | null;
    sessions: number;
    converting: number;
    conversionRate: number | null;
    via: Array<{ key: string; opens: number }>;
    pages: Array<{ key: string; pageType: string; opens: number }>;
  }>;
}

// ── Geography ──

export interface GeoRow {
  key: string;
  country: string | null;
  region: string | null;
  city: string | null;
  sessions: number;
  views: number;
  engagedRate: number | null;
  converting: number;
  conversionRate: number | null;
  prevSessions: number;
  change: number | null;
  lat: number | null;
  lon: number | null;
}

export interface GeoReport {
  sessions: number;
  withCountry: number;
  withCity: number;
  countryCount: number;
  cityCount: number;
  countries: GeoRow[];
  regions: GeoRow[];
  cities: GeoRow[];
  points: Array<{
    lat: number;
    lon: number;
    sessions: number;
    city: string | null;
    country: string | null;
  }>;
}

// ── Heatmaps ──

export type HeatDevice = 'mobile' | 'tablet' | 'desktop';
export type HeatKind = 'all' | 'click' | 'rage' | 'dead';

export interface HeatmapReport {
  path: string;
  by: 'path' | 'route';
  device: HeatDevice;
  kind: HeatKind;
  totals: { clicks: number; rage: number; dead: number; views: number };
  docHeight: number | null;
  viewport: number | null;
  cells: Array<{ x: number; y: number; n: number }>;
  cellSize: { xPct: number; yPx: number };
  elements: Array<{
    element: string | null;
    label: string | null;
    cta: string | null;
    clicks: number;
    rage: number;
    dead: number;
    avgY: number | null;
  }>;
  scroll: Array<{ depth: number; reached: number }>;
  pages: Array<{ path: string; clicks: number }>;
}

// ── Problems ──

export type VitalRating = 'good' | 'fair' | 'poor' | null;
export type VitalKey = 'lcpMs' | 'inpMs' | 'cls' | 'ttfbMs' | 'fcpMs';

export interface ProblemsReport {
  summary: {
    views: number;
    notFound: number;
    prevNotFound: number;
    errors: number;
    prevErrors: number;
    rage: number;
    prevRage: number;
    dead: number;
    prevDead: number;
    poorPages: number;
  };
  notFound: Array<{
    path: string;
    views: number;
    sessions: number;
    fromPages: string[];
    referrers: string[];
  }>;
  errors: Array<{
    message: string;
    source: string | null;
    count: number;
    sessions: number;
    pages: string[];
    lastAt: string | null;
  }>;
  errorPages: Array<{ key: string; errors: number; views: number; perView: number | null }>;
  rage: Array<{ path: string; element: string | null; label: string | null; clicks: number }>;
  dead: Array<{ path: string; element: string | null; label: string | null; clicks: number }>;
  slow: Array<{
    route: string;
    samples: number;
    lcpMs: number | null;
    inpMs: number | null;
    cls: number | null;
    ttfbMs: number | null;
    fcpMs: number | null;
    ratings: Record<VitalKey, VitalRating>;
    worst: VitalRating;
  }>;
  vitalsByDevice: Array<{
    device: string;
    samples: number;
    lcpMs: number | null;
    inpMs: number | null;
    cls: number | null;
  }>;
  quickExits: Array<{ key: string; entries: number; quick: number; share: number | null }>;
  backtracks: Array<{ key: string; views: number; back: number; share: number | null }>;
}

// ── Sessions ──

export interface SessionListItem {
  id: string;
  startedAt: string;
  endedAt: string;
  landing: string;
  landingType: string;
  exitPage: string;
  pages: number;
  activeMs: number;
  durationMs: number;
  channel: string;
  source: string;
  campaign: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  signedIn: boolean;
  role: string | null;
  consent: string;
  /** In words */
  conversions: string[];
  rageClicks: number;
  deadClicks: number;
  errors: number;
  notFound: number;
}

export interface SessionList {
  items: SessionListItem[];
  total: number;
  page: number;
  limit: number;
}

export interface SessionStep {
  kind: 'page' | 'event';
  at: string;
  path?: string;
  pageType?: string;
  seq?: number;
  entry?: boolean;
  activeMs?: number;
  durationMs?: number;
  maxScroll?: number;
  clicks?: number;
  rageClicks?: number;
  deadClicks?: number;
  errors?: number;
  status?: number;
  via?: ViaRow | null;
  /** How the site was left, on the visit's last page */
  exitKind?: string | null;
  vitals?: { lcpMs: number | null; inpMs: number | null; cls: number | null };
  name?: string;
  label?: string;
  category?: string;
  subject?: string | null;
  step?: string | null;
  conversion?: boolean;
  props?: Record<string, unknown> | null;
}

export interface SessionTimeline {
  id: string;
  summary: SessionListItem & {
    referrer: string | null;
    medium: string | null;
    term: string | null;
    content: string | null;
    clickIdType: string | null;
    /** That click was on an ad (Facebook tags ordinary links too) */
    clickIsAd: boolean;
    landingPath: string | null;
    visitorVisits: number | null;
  };
  steps: SessionStep[];
}

// ── Needs attention ──

export type AlertSeverity = 'critical' | 'warning' | 'info';
export type AlertStatus = 'open' | 'acknowledged' | 'snoozed' | 'resolved';

export interface AnalyticsAlert {
  id: string;
  key: string;
  rule: string;
  ruleLabel: string;
  severity: AlertSeverity;
  status: AlertStatus;
  title: string;
  detail: string;
  subject: string | null;
  metric: number | null;
  baseline: number | null;
  firstSeenAt: string;
  lastSeenAt: string;
  timesSeen: number;
  snoozedUntil: string | null;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}

export interface AttentionList {
  alerts: AnalyticsAlert[];
  counts: Record<AlertStatus, number>;
  bySeverity: Record<AlertSeverity, number>;
  rules: Array<{ rule: string; label: string; watches: string }>;
  lastCheckedAt: string | null;
}

export type AlertAction = 'acknowledge' | 'snooze' | 'resolve' | 'reopen';

// ── Campaign links ──

export interface CampaignLinkInput {
  name: string;
  destination: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm?: string | null;
  utmContent?: string | null;
  notes?: string | null;
}

export interface CampaignLink {
  id: string;
  name: string;
  destination: string;
  url: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm: string | null;
  utmContent: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  performance: {
    sessions: number;
    engaged: number;
    engagedRate: number | null;
    converting: number;
    conversionRate: number | null;
    views: number;
    firstAt: string | null;
    lastAt: string | null;
  };
  trend: number[];
}

export interface CampaignLinksReport {
  links: CampaignLink[];
  campaigns: Array<{
    campaign: string;
    source: string | null;
    medium: string | null;
    sessions: number;
    engagedRate: number | null;
    converting: number;
    conversionRate: number | null;
    prevSessions: number;
    change: number | null;
    known: boolean;
  }>;
  days: string[];
}
