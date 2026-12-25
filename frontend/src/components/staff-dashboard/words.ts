import { formatPaise } from '@/types/billing';
import type { ActivityItem, Count, PeriodDays } from '@/types/staff-dashboard';

/** How the dashboard words its numbers, times and periods. */

export const PERIODS: Array<{ key: `${PeriodDays}`; label: string }> = [
  { key: '1', label: '24 hours' },
  { key: '7', label: '7 days' },
  { key: '30', label: '30 days' },
];
export const PERIOD_KEYS = PERIODS.map((p) => p.key);

/** "last 7 days", "last 24 hours" */
export const lastPeriod = (days: PeriodDays) =>
  days === 1 ? 'last 24 hours' : `last ${days} days`;
/** "7 days", "24 hours" */
export const lengthOf = (days: PeriodDays) => (days === 1 ? '24 hours' : `${days} days`);

export const count = (n: number) => Math.round(n).toLocaleString('en-IN');
/** Rupees without paise when there are none: ₹1,197 */
export const money = (paise: number) => formatPaise(paise).replace(/\.00$/, '');

export type Direction = 'up' | 'down' | 'same' | 'unknown';

/** The change in words: "Up from 48", "Down from 460", "None in the 7 days before" */
export function changeOf(
  c: Pick<Count, 'now' | 'before'>,
  days: PeriodDays,
  format: (n: number) => string = count,
): { direction: Direction; text: string } {
  if (c.before === null) {
    return { direction: 'unknown', text: `No record of the ${lengthOf(days)} before` };
  }
  if (c.now === c.before) {
    return {
      direction: 'same',
      text: c.now === 0 ? `None in the ${lengthOf(days)} before either` : 'Same as before',
    };
  }
  return c.now > c.before
    ? { direction: 'up', text: `Up from ${format(c.before)}` }
    : { direction: 'down', text: `Down from ${format(c.before)}` };
}

const INDIA = 'Asia/Kolkata';
const dayOf = (at: Date) => at.toLocaleDateString('en-CA', { timeZone: INDIA });

/** "Just now", "12 min ago", "3 h ago", "Yesterday", "21 Dec", by India's clock */
export function ago(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 12 * 60) return `${Math.floor(minutes / 60)} h ago`;
  const today = dayOf(now);
  if (dayOf(at) === today) return 'Today';
  if (dayOf(at) === dayOf(new Date(now.getTime() - 86_400_000))) return 'Yesterday';
  return shortDate(iso, now);
}

/** The same inside a sentence: "started 3 h ago", "started yesterday", "started on 21 Dec" */
export function agoInSentence(iso: string, now: Date = new Date()): string {
  const said = ago(iso, now);
  if (/^\d+ [A-Z]/.test(said)) return `on ${said}`;
  return said.charAt(0).toLowerCase() + said.slice(1);
}

/** "21 Dec", with the year when it isn't this one */
export function shortDate(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  return at.toLocaleDateString('en-IN', {
    timeZone: INDIA,
    day: 'numeric',
    month: 'short',
    ...(dayOf(at).slice(0, 4) === dayOf(now).slice(0, 4) ? {} : { year: 'numeric' }),
  });
}

/** "24 Dec, 11:42 am" in India */
export const fullTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: INDIA,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

/** How long a reply took: "under a minute", "40 min", "3 h 20 min", "2 days" */
export function howLong(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** Where a visit came from, by the names people know; the rest as recorded */
const SOURCE_NAME: Record<string, string> = {
  '(direct)': 'Direct',
  'google.com': 'Google',
  'com.google.android.googlequicksearchbox': 'Google app',
  'com.google.android.gm': 'Gmail app',
  'chatgpt.com': 'ChatGPT',
  'bing.com': 'Bing',
  'gemini.google.com': 'Gemini',
  'perplexity.ai': 'Perplexity',
  'claude.ai': 'Claude',
  'copilot.microsoft.com': 'Copilot',
  'duckduckgo.com': 'DuckDuckGo',
  'search.brave.com': 'Brave Search',
  'linkedin.com': 'LinkedIn',
  'facebook.com': 'Facebook',
  'instagram.com': 'Instagram',
  'youtube.com': 'YouTube',
};
/** Their country and mobile addresses too: in.search.yahoo.com, google.co.in, m.facebook.com */
const SOURCE_FAMILY: Array<[RegExp, string]> = [
  [/(^|\.)google\.(com|co)(\.[a-z]{2})?$|(^|\.)google\.[a-z]{2}$/, 'Google'],
  [/(^|\.)yahoo\.(com|co)(\.[a-z]{2})?$/, 'Yahoo'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)facebook\.com$/, 'Facebook'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)linkedin\.com$/, 'LinkedIn'],
];
export const sourceName = (source: string) =>
  SOURCE_NAME[source] ?? SOURCE_FAMILY.find(([re]) => re.test(source))?.[1] ?? source;

/** The sources by the names people know, those with one name added up, most visits first */
export function namedSources(
  sources: Array<{ source: string; visits: number }>,
): Array<{ name: string; visits: number }> {
  const byName = new Map<string, number>();
  for (const { source, visits } of sources) {
    const name = sourceName(source);
    byName.set(name, (byName.get(name) ?? 0) + visits);
  }
  return [...byName]
    .map(([name, visits]) => ({ name, visits }))
    .sort((a, b) => b.visits - a.visits);
}

/** The places a search asked for: "Noida, Uttar Pradesh|Gurugram, Haryana" → "Noida or Gurugram" */
export const placesAsked = (location: string) =>
  location
    .split('|')
    .map((place) => place.split(',')[0].trim())
    .filter(Boolean)
    .join(' or ')
    .replace(/\bNcr\b/g, 'NCR');

/** One of the latest things, as a sentence: who, what they did, and to what */
export function sentenceOf(item: ActivityItem): { text: string; detail: string | null } {
  const who = item.who ?? item.company;
  const at = item.company ? ` at ${item.company}` : '';
  switch (item.kind) {
    case 'candidate':
      return { text: `${who ?? 'Someone'} joined`, detail: 'New candidate' };
    case 'employer':
      return {
        text: `${who ?? 'Someone'} joined`,
        detail:
          item.company && item.company !== who ? `New employer, ${item.company}` : 'New employer',
      };
    case 'job':
      return { text: `${item.company ?? 'An employer'} posted a job`, detail: item.what };
    case 'application':
      return {
        text: `${who ?? 'Someone'} applied`,
        detail: item.what ? `${item.what}${at}` : null,
      };
    case 'employerSiteApply':
      return {
        text: `${item.who ?? 'Someone'} went to apply on the employer’s site`,
        detail: item.what ? `${item.what}${at}` : null,
      };
    case 'payment':
      return {
        text: `${item.company ?? item.who ?? 'Someone'} paid ${money(item.paise ?? 0)}`,
        detail: item.what,
      };
    case 'ticket':
      return { text: `${who ?? 'Someone'} opened a ticket`, detail: item.what };
    case 'contactMessage':
      return { text: `${who ?? 'Someone'} sent a message`, detail: item.what };
    case 'hiringEnquiry':
      return {
        text: `${item.company ?? who ?? 'Someone'} asked for help hiring`,
        detail: item.what,
      };
    case 'quoteRequest':
      return { text: `${item.company ?? who ?? 'Someone'} asked for a quote`, detail: item.who };
    case 'companyClaim':
      return {
        text: `${item.who ?? 'Someone'} claimed ${item.company ?? 'a company'}`,
        detail: 'Company claim',
      };
  }
}
