/** Names people know for what the records keep. */
import { FUNCTIONAL_AREA_LABEL } from '../candidate-data/fields';
import { placeName } from '../community/places';
import { plain } from './blocks';

/** Where a visit came from (tracking/click-ids.ts names it by its address) */
const SOURCES: Record<string, string> = {
  '(direct)': 'Direct',
  'com.google.android.googlequicksearchbox': 'Google app',
  'com.google.android.gm': 'Gmail app',
  'chatgpt.com': 'ChatGPT',
  'gemini.google.com': 'Gemini',
  'perplexity.ai': 'Perplexity',
  'claude.ai': 'Claude',
  'copilot.microsoft.com': 'Copilot',
  'duckduckgo.com': 'DuckDuckGo',
  'search.brave.com': 'Brave Search',
  'youtube.com': 'YouTube',
  'whatsapp.com': 'WhatsApp',
  'facebook or instagram': 'Facebook or Instagram',
  pwa: 'Our app on their phone',
};
/** Their country and mobile addresses too: google.co.in, m.facebook.com */
const FAMILIES: Array<[RegExp, string]> = [
  [/^google$|(^|\.)google\.(com|co)(\.[a-z]{2})?$|(^|\.)google\.[a-z]{2}$/, 'Google'],
  [/(^|\.)yahoo\.(com|co)(\.[a-z]{2})?$/, 'Yahoo'],
  [/^bing$|(^|\.)bing\.com$/, 'Bing'],
  [/^facebook$|(^|\.)facebook\.com$/, 'Facebook'],
  [/^instagram$|(^|\.)instagram\.com$/, 'Instagram'],
  [/^linkedin$|(^|\.)linkedin\.com$|^lnkd\.in$/, 'LinkedIn'],
  [/^whatsapp$|(^|\.)whatsapp\.com$|^wa\.me$/, 'WhatsApp'],
];
export const sourceName = (source: string): string =>
  SOURCES[source] ?? FAMILIES.find(([re]) => re.test(source))?.[1] ?? source;

/** Rows with one name added up ("google.com" and "google.co.in"), the largest first */
export function addedUp<T extends { label: string; value: number; before?: number | null }>(
  rows: T[]
): T[] {
  const by = new Map<string, T>();
  for (const row of rows) {
    const held = by.get(row.label);
    if (!held) {
      by.set(row.label, { ...row });
      continue;
    }
    held.value += row.value;
    if (held.before !== undefined && held.before !== null) held.before += row.before ?? 0;
  }
  return [...by.values()].sort((a, b) => b.value - a.value);
}

/** "IT_SOFTWARE" → "IT / Software" */
export const areaName = (area: string): string => FUNCTIONAL_AREA_LABEL[area] ?? plain(area);

/** "Jhānsi", "bangalore", "Bengaluru, Karnataka": the place as Hire Adda writes it */
export const placeOf = (place: string): string => {
  // The marks the location service puts on letters aren't how anyone writes them here
  const bare = place.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const named = placeName(bare) || bare;
  // As someone typed it: "indore"
  return named === named.toLowerCase()
    ? named.replace(/(^|\s)\p{Ll}/gu, (c) => c.toUpperCase())
    : named;
};

const STAGE_NAMES: Record<string, string> = {
  APPLIED: 'Applied',
  VIEWED: 'Viewed',
  SHORTLISTED: 'Shortlisted',
  SELECTED: 'Selected',
  INTERVIEW_SCHEDULED: 'In progress',
  OFFERED: 'Offer',
  HIRED: 'Hired',
  REJECTED: 'Not selected',
  WITHDRAWN: 'Withdrawn',
};
export const stageName = (status: string): string => STAGE_NAMES[status] ?? plain(status);

export const DEVICES: Record<string, string> = {
  mobile: 'Phone',
  desktop: 'Computer',
  tablet: 'Tablet',
};

/** "Rs 4.5 lakh": short pay for a table or a line */
export function shortPay(rupees: number): string {
  if (rupees >= 1_00_00_000) return `₹${trimmed(rupees / 1_00_00_000)} crore`;
  if (rupees >= 1_00_000) return `₹${trimmed(rupees / 1_00_000)} lakh`;
  return `₹${Math.round(rupees).toLocaleString('en-IN')}`;
}
const trimmed = (n: number) => n.toFixed(1).replace(/\.0$/, '');

export const NOTICE: Record<string, string> = {
  IMMEDIATE: 'At once',
  FIFTEEN_DAYS: '15 days',
  THIRTY_DAYS: '30 days',
  SIXTY_DAYS: '60 days',
  NINETY_DAYS: '90 days',
  MORE_THAN_NINETY_DAYS: 'Over 90 days',
};

export const EDUCATION: Record<string, string> = {
  TENTH: '10th',
  TWELFTH: '12th',
  DIPLOMA: 'Diploma',
  BACHELORS: 'Bachelor’s degree',
  MASTERS: 'Master’s degree',
  PHD: 'PhD',
  POST_DOCTORAL: 'Post-doctoral',
};

/** What a plan's credits are for (ResourceUnit) */
export const CREDITS: Record<string, string> = {
  JOB_POST: 'Job posts',
  APPLICATIONS: 'Applications',
  CV_UNLOCK: 'CV unlocks',
  SEARCH_RESULT: 'CV search results',
  BOOST_DAYS: 'Boost days',
  VENDOR_LEAD: 'Employer connects',
  SEAT: 'Team seats',
  MATCHED_PROFILE_EMAIL: 'Matched candidates by email',
};
