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

/** The ad platform a visit's click tag names (backend tracking/click-ids.ts) */
export const AD_PLATFORM_LABEL: Record<string, string> = {
  gclid: 'Google Ads',
  gbraid: 'Google Ads (iOS app)',
  wbraid: 'Google Ads (iOS web)',
  fbclid: 'Meta (Facebook, Instagram)',
  msclkid: 'Microsoft Advertising',
  ttclid: 'TikTok',
  li_fat_id: 'LinkedIn',
  twclid: 'X',
  rdt_cid: 'Reddit',
  ScCid: 'Snapchat',
  epik: 'Pinterest',
  qclid: 'Quora',
};
/** The sites that tag every link, not only their ads' */
const LINK_SITE_LABEL: Record<string, string> = {
  fbclid: 'Facebook or Instagram',
  epik: 'Pinterest',
};

/** What a visit's click tag says: the ad's platform, or the site an ordinary link was on */
export function clickFact(type: string, isAd: boolean): [string, string] {
  return isAd
    ? ['Ad click', AD_PLATFORM_LABEL[type] ?? type]
    : ['Link clicked on', LINK_SITE_LABEL[type] ?? type];
}

export const DEVICE_LABEL: Record<string, string> = {
  mobile: 'Mobile',
  tablet: 'Tablet',
  desktop: 'Desktop',
  unknown: 'Not known',
  '(unknown)': 'Not known',
};

/** A cookie choice, as the events name it (lib/analytics/consent.ts) */
export const CHOICE_LABEL: Record<string, string> = {
  all: 'Accepted all',
  analytics: 'Analytics only',
  marketing: 'Marketing only',
  none: 'Declined',
  unset: 'Not chosen',
  signal: 'Browser asks not to be tracked',
  unknown: 'Not known',
};

/** The most a visit was allowed */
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
  report: 'Report a problem',
  community_report: 'Report a community post',
  job_apply: 'Apply to a job',
  job_alert: 'Job alert',
  'resume-checkup': 'Resume check-up',
};
/** A name from the code in words: "home_community_feed" → "Home community feed" */
export function codeWords(name: string): string {
  const words = name.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
/** A window's name; one that isn't listed, by its code's words */
export const windowLabel = (name: string) => WINDOW_LABEL[name] ?? codeWords(name);

const PLACE_LABEL: Record<string, string> = {
  header: 'top bar',
  nav: 'menu',
  main: 'page',
  aside: 'side panel',
  dialog: 'window',
};
/** Where on the page it sat (page-tracker.ts placeOf) */
export const placeLabel = (place: string) => PLACE_LABEL[place] ?? codeWords(place).toLowerCase();

/** How a visit ended, as backend tracking/visits/landing.ts outcomeOf writes it */
export function outcomeLabel(outcome: string): string {
  if (outcome === 'left') return 'Left without a second page';
  const [kind, what] = [outcome.slice(0, outcome.indexOf(':')), outcome.split(':')[1]];
  return kind === 'left' ? `Left from: ${pageTypeLabel(what)}` : `Converted: ${what}`;
}

const THING: Record<string, string> = {
  a: 'A link',
  button: 'A button',
  input: 'A field',
  textarea: 'A text box',
  select: 'A list to choose from',
  label: 'A field’s name',
  img: 'A picture',
  text: 'Words in a chart',
};
const DRAWING = /^(svg|path|g|rect|circle|line|polyline|polygon|canvas)$/;
const WORDS = /^(p|span|h[1-6]|strong|em|b|i|small|li|dt|dd|td|th|code)$/;

/**
 * What was clicked, when no words were kept for it (signed-in pages, icons):
 * from its description ("button#apply", "a[href=/jobs]": page-tracker.ts
 * describeElement)
 */
export function thingLabel(element: string | null): string {
  const tag = element?.match(/^[a-z0-9]+/)?.[0];
  if (!element || !tag) return 'Something';
  const part = (name: string) => element.match(new RegExp(`\\[${name}=([^\\]]+)\\]`))?.[1];
  const [id, role, type, href, cta] = [
    element.match(/#([\w-]+)/)?.[1],
    part('role'),
    part('type'),
    part('href'),
    part('cta'),
  ];
  const what =
    role === 'button' || type === 'submit' || type === 'button'
      ? 'A button'
      : type === 'checkbox' || type === 'radio'
        ? 'A tick box'
        : (THING[tag] ??
          (DRAWING.test(tag)
            ? 'An icon or drawing'
            : WORDS.test(tag)
              ? 'Some text'
              : 'A blank area'));
  const which = cta ?? id;
  return `${what}${href ? ` to ${href}` : ''}${which ? ` (${codeWords(which).toLowerCase()})` : ''}`;
}

/** A call to action or link as the reports show it: its words (else its marker's), where it sat */
export function viaLabel(v: {
  cta: string | null;
  label: string | null;
  place?: string | null;
}): string {
  const what = v.label ?? (v.cta ? codeWords(v.cta) : 'A link or button');
  return v.place ? `${what} · ${placeLabel(v.place)}` : what;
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
