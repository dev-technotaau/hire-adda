/**
 * Names for what the visitor analytics groups by (backend
 * src/tracking/visits/classify.ts holds the rules; keep these in step).
 */
import { VIZ } from './viz';

export const PAGE_TYPE_LABEL: Record<string, string> = {
  home: 'Home page',
  job_search: 'Job search',
  job_landing: 'Job landing pages',
  job: 'Job pages',
  company_search: 'Company search',
  company_landing: 'Company landing pages',
  company: 'Company profiles',
  company_jobs: 'A company’s jobs',
  company_reviews: 'Company reviews',
  company_claim: 'Company claims',
  auth_register: 'Sign-up pages',
  auth_login: 'Sign-in pages',
  auth: 'Other account pages',
  pricing: 'Pricing',
  checkout: 'Checkout',
  enquiry: 'Hiring enquiry',
  contact: 'Contact',
  vendors: 'Vendors',
  community: 'Community feed',
  community_post: 'Community posts',
  help: 'Help and support',
  legal: 'Policies',
  candidate_dashboard: 'Candidate dashboard',
  employer_dashboard: 'Employer dashboard',
  billing: 'Billing',
  other: 'Other pages',
  '(began here)': 'Began the visit here',
  '(unknown)': 'Not known',
  'Left the site': 'Left the site',
  Other: 'Other',
};

/** A kind of page's name; a window ("window:contact") as such */
export function pageTypeLabel(key: string | null | undefined): string {
  if (!key) return 'Not known';
  if (key.startsWith('window:')) return `Window: ${windowLabel(key.slice(7))}`;
  return PAGE_TYPE_LABEL[key] ?? key;
}

export const PAGE_TYPE_OPTIONS = Object.entries(PAGE_TYPE_LABEL)
  .filter(([k]) => /^[a-z_]+$/.test(k))
  .map(([value, label]) => ({ value, label }));

export const CHANNELS = [
  'Direct',
  'Organic search',
  'Paid search',
  'Organic social',
  'Paid social',
  'Display',
  'Email',
  'WhatsApp & SMS',
  'AI assistants',
  'Affiliates',
  'Referral',
  'Campaign',
] as const;

/**
 * Each channel keeps its colour whatever is shown (the eight categorical
 * slots in order); the rest fold into Other (grey).
 */
const CHANNEL_SLOT: Record<string, number> = {
  Direct: 0,
  'Organic search': 1,
  Referral: 2,
  'WhatsApp & SMS': 3,
  'Organic social': 4,
  'Paid search': 5,
  Email: 6,
  'AI assistants': 7,
};
export const channelColour = (channel: string) =>
  CHANNEL_SLOT[channel] === undefined ? VIZ.other : VIZ.series[CHANNEL_SLOT[channel]];

export const DEVICE_LABEL: Record<string, string> = {
  mobile: 'Mobile',
  tablet: 'Tablet',
  desktop: 'Desktop',
  unknown: 'Not known',
  '(unknown)': 'Not known',
};

export const CONSENT_LABEL: Record<string, string> = {
  FULL: 'Analytics consent (visits join up across pages)',
  BASIC: 'Marketing only, or not chosen yet',
  ANONYMOUS: 'Declined, or Do Not Track',
};

export const EXIT_LABEL: Record<string, string> = {
  next: 'Went to another page',
  outbound: 'Went to another site',
  hidden: 'Closed or left the tab',
  unknown: 'Not known',
};

const WINDOW_LABEL: Record<string, string> = {
  contact: 'Contact us',
  callback: 'Request a callback',
  hiring_enquiry: 'Hiring enquiry',
  vendor_lead: 'Vendor enquiry',
  vendor_request: 'Vendor request',
  report: 'Report',
  job_apply: 'Apply to a job',
  job_alert: 'Job alert',
};
export const windowLabel = (name: string) => WINDOW_LABEL[name] ?? name.replace(/_/g, ' ');

/** A call to action or link as the reports show it: its marker, its words, where it sat */
export function viaLabel(v: {
  cta: string | null;
  label: string | null;
  place?: string | null;
}): string {
  const what = v.cta
    ? v.label
      ? `${v.label} (${v.cta})`
      : v.cta
    : (v.label ?? 'A link or button');
  return v.place ? `${what} · ${v.place}` : what;
}

/** Common countries for the filter (any other through the Geography tab) */
export const COUNTRY_OPTIONS = [
  'IN',
  'US',
  'GB',
  'AE',
  'SA',
  'QA',
  'KW',
  'OM',
  'BH',
  'SG',
  'MY',
  'CA',
  'AU',
  'DE',
  'NP',
  'BD',
  'LK',
  'PK',
];
