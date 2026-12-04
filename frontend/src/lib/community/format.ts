import {
  DRIVING_LICENSE_TYPE_LABELS,
  EDUCATION_LEVEL_LABELS,
  GENDER_PREFERENCE_LABELS,
  JOB_TYPE_LABELS,
  SHIFT_TYPE_LABELS,
  SPECIFIC_DEGREE_LABELS,
  WORK_MODE_LABELS,
} from '@/constants/enums';
import { clockLabel, dayLabel } from './india-time';
import type { CommunityPost, PostContact, PostRole, PostWalkIn } from './types';

/** How a post's facts, contacts and links are worded (docs/community-feed/PLAN.md 5.4, 5.7). */

export const postNumber = (number: number | null): string =>
  number === null ? 'CF-…' : `CF-${number}`;

export const postPath = (slug: string): string => `/community/${slug}`;

/** A post's address from the page's own. A broken one is just an address no post has. */
export function readSlug(param: string): string {
  try {
    return decodeURIComponent(param);
  } catch {
    return param;
  }
}

const label = (labels: Record<string, string>, value: string | null): string =>
  value ? (labels[value] ?? value) : '';

export const jobTypeLabel = (v: string | null) => label(JOB_TYPE_LABELS, v);
export const workModeLabel = (v: string | null) => label(WORK_MODE_LABELS, v);
export const shiftLabel = (v: string | null) => label(SHIFT_TYPE_LABELS, v);
export const educationLabel = (v: string | null) => label(EDUCATION_LEVEL_LABELS, v);
export const degreeLabel = (v: string) => label(SPECIFIC_DEGREE_LABELS, v);
export const licenceLabel = (v: string | null) =>
  v && v !== 'NONE' ? label(DRIVING_LICENSE_TYPE_LABELS, v) : '';
export const genderLabel = (v: string | null) =>
  v && v !== 'ANY' ? label(GENDER_PREFERENCE_LABELS, v) : '';

export const openingsLabel = (n: number | null): string =>
  n ? `${n.toLocaleString('en-IN')} ${n === 1 ? 'opening' : 'openings'}` : '';

export function ageLabel(role: Pick<PostRole, 'ageMin' | 'ageMax'>): string {
  const { ageMin: min, ageMax: max } = role;
  if (min && max) return `${min} to ${max} years`;
  if (min) return `${min} years and above`;
  return max ? `Up to ${max} years` : '';
}

export function educationText(role: PostRole): string {
  return [educationLabel(role.education), role.degrees.map(degreeLabel).join(', ')]
    .filter(Boolean)
    .join(': ');
}

/** Every fact a role's card and page can show, in order, leaving out what isn't said */
export type FactKey =
  | 'pay'
  | 'experience'
  | 'place'
  | 'openings'
  | 'jobType'
  | 'workMode'
  | 'shift'
  | 'education';

export interface Fact {
  key: FactKey;
  name: string;
  value: string;
}

const placesText = (places: string[], most = 4): string =>
  places.length <= most
    ? places.join(', ')
    : `${places.slice(0, most).join(', ')} +${places.length - most} more`;

export function roleFacts(role: PostRole): Fact[] {
  const facts: Fact[] = [
    { key: 'pay', name: 'Pay', value: role.pay },
    { key: 'experience', name: 'Experience', value: role.experience },
    { key: 'place', name: 'Place', value: placesText(role.places) },
    { key: 'openings', name: 'Openings', value: openingsLabel(role.openings) },
    { key: 'jobType', name: 'Job type', value: jobTypeLabel(role.jobType) },
    { key: 'workMode', name: 'Work mode', value: workModeLabel(role.workMode) },
    { key: 'shift', name: 'Shift', value: shiftLabel(role.shift) },
    { key: 'education', name: 'Education', value: educationText(role) },
  ];
  return facts.filter((f) => f.value);
}

/** The main facts of a whole requirement: its one role's, or what its roles add up to */
export function postFacts(post: CommunityPost): Fact[] {
  const roles = post.requirement?.roles ?? [];
  if (roles.length === 0) return [];
  if (roles.length === 1) return roleFacts(roles[0]);
  const openings = roles.reduce((sum, r) => sum + (r.openings ?? 0), 0);
  const places = [...new Set(roles.flatMap((r) => r.places))];
  const same = (read: (r: PostRole) => string): string => {
    const values = new Set(roles.map(read));
    return values.size === 1 ? [...values][0] : '';
  };
  const facts: Fact[] = [
    { key: 'place', name: 'Places', value: placesText(places) },
    { key: 'openings', name: 'Openings', value: openingsLabel(openings || null) },
    { key: 'jobType', name: 'Job type', value: same((r) => jobTypeLabel(r.jobType)) },
    { key: 'workMode', name: 'Work mode', value: same((r) => workModeLabel(r.workMode)) },
    { key: 'shift', name: 'Shift', value: same((r) => shiftLabel(r.shift)) },
  ];
  return facts.filter((f) => f.value);
}

/** The shorter facts: for compact cards, previews and descriptions */
export const factsLine = (post: CommunityPost, most = 4): string =>
  postFacts(post)
    .slice(0, most)
    .map((f) => f.value)
    .join(' · ');

// ── Walk-ins ──────────────────────────────────────────────────────────

/** "Mon, 1 Dec to Wed, 3 Dec" */
export function walkInDates(walkIn: Pick<PostWalkIn, 'from' | 'to'>): string {
  const { from, to } = walkIn;
  if (!from) return to ? `Until ${dayLabel(to)}` : '';
  return to && to !== from ? `${dayLabel(from)} to ${dayLabel(to)}` : dayLabel(from);
}

/** "10 AM to 4 PM" */
export function walkInTimes(walkIn: Pick<PostWalkIn, 'timeFrom' | 'timeTo'>): string {
  const from = clockLabel(walkIn.timeFrom);
  const to = clockLabel(walkIn.timeTo);
  if (from && to) return `${from} to ${to}`;
  if (from) return `From ${from}`;
  return to ? `Until ${to}` : '';
}

/** What the API puts where a contact detail was, in plain text (backend contact-text.ts) */
const HIDDEN_TEXT = '[contact hidden]';

/** A map of the venue: the post's own link, or a search for the address */
export function directionsUrl(walkIn: Pick<PostWalkIn, 'mapUrl' | 'venue'>): string | null {
  if (walkIn.mapUrl) return walkIn.mapUrl;
  const address = walkIn.venue.replaceAll(HIDDEN_TEXT, ' ').replace(/\s+/g, ' ').trim();
  return address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
    : null;
}

const icsText = (text: string): string =>
  text
    .replace(/\\/g, '\\\\')
    .replace(/[;,]/g, (c) => `\\${c}`)
    .replace(/\r?\n/g, '\\n');

/** Lines in a calendar file are at most 75 bytes; longer ones carry on after a space */
function icsFold(line: string): string {
  const out: string[] = [];
  let part = '';
  let size = 0;
  for (const char of line) {
    const bytes = new TextEncoder().encode(char).length;
    if (size + bytes > 73) {
      out.push(part);
      part = ' ';
      size = 1;
    }
    part += char;
    size += bytes;
  }
  return [...out, part].join('\r\n');
}

const icsMoment = (at: Date): string =>
  at
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

/**
 * A walk-in as a calendar file. It starts and ends at the walk-in's times on
 * its first day, and repeats for each day. Without times, it's all day.
 */
export function walkInCalendar(post: CommunityPost, url: string, now = new Date()): string | null {
  const walkIn = post.requirement?.walkIn;
  if (!walkIn?.from) return null;
  const last = walkIn.to && walkIn.to > walkIn.from ? walkIn.to : walkIn.from;
  const days =
    Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${walkIn.from}T00:00:00Z`)) / 864e5) +
    1;
  const when: string[] = [];
  if (walkIn.timeFrom) {
    const start = new Date(`${walkIn.from}T${walkIn.timeFrom}:00+05:30`);
    const stated = walkIn.timeTo ? new Date(`${walkIn.from}T${walkIn.timeTo}:00+05:30`) : null;
    const end = stated && stated > start ? stated : new Date(start.getTime() + 2 * 60 * 60_000);
    when.push(`DTSTART:${icsMoment(start)}`, `DTEND:${icsMoment(end)}`);
    if (days > 1) when.push(`RRULE:FREQ=DAILY;COUNT=${days}`);
  } else {
    const after = new Date(Date.parse(`${last}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
    when.push(
      `DTSTART;VALUE=DATE:${walkIn.from.replace(/-/g, '')}`,
      `DTEND;VALUE=DATE:${after.replace(/-/g, '')}`,
    );
  }
  const about = [
    post.title,
    walkIn.documents && `Bring: ${walkIn.documents}`,
    `${postNumber(post.number)}: ${url}`,
  ].filter(Boolean);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hire Adda//Community Feed//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${post.id}@hireadda.in`,
    `DTSTAMP:${icsMoment(now)}`,
    ...when,
    `SUMMARY:${icsText(`Walk-in: ${post.title}`)}`,
    ...(walkIn.venue ? [`LOCATION:${icsText(walkIn.venue)}`] : []),
    `DESCRIPTION:${icsText(about.join('\n'))}`,
    `URL:${url}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(icsFold)
    .join('\r\n');
}

// ── Contacts ──────────────────────────────────────────────────────────

/** "+91 98765 43210"; a number from elsewhere stays as it is */
export function phoneLabel(phone: string): string {
  const indian = /^\+91(\d{5})(\d{5})$/.exec(phone.replace(/[\s-]/g, ''));
  return indian ? `+91 ${indian[1]} ${indian[2]}` : phone;
}

/** What the message to a recruiter says the post is about */
const subjectOf = (post: CommunityPost): string =>
  `${post.title} (${postNumber(post.number)} on Hire Adda)`;

export const callUrl = (contact: PostContact): string =>
  `tel:${contact.phone.replace(/[^\d+]/g, '')}`;

export const whatsappUrl = (contact: PostContact, post: CommunityPost): string =>
  `https://wa.me/${contact.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(
    `Hello${contact.name ? ` ${contact.name}` : ''}, I saw your post: ${subjectOf(
      post,
    )}. I’m interested. Could you share the details?`,
  )}`;

export const emailUrl = (contact: PostContact, post: CommunityPost): string =>
  `mailto:${encodeURIComponent(contact.email).replace(/%40/g, '@')}?subject=${encodeURIComponent(
    subjectOf(post),
  )}`;
