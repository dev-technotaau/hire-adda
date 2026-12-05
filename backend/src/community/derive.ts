import type { CommunityPayPeriod, Prisma } from '@prisma/client';
import { benefitNames } from '../services/benefits-catalog';
import { toE164 } from '../utils/phone';
import {
  findContacts,
  HIDDEN_TEXT,
  isWhatsAppLink,
  maskText,
  withoutContact,
} from './contact-text';
import {
  richTexts,
  type CommunityContactContent,
  type CommunityContent,
  type CommunityRoleContent,
} from './content';
import { dateColumn } from './india-time';
import { isRemotePlace, readPlaces } from './places';
import {
  hashtagKey,
  hashtagsIn,
  hashtagText,
  searchable,
  shorten,
  textOf,
  wordCount,
} from './text';
import { contactWords, typedContacts } from './texts';

/**
 * What lists, filters and search read, worked out from a post (PLAN.md 7.2).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Written in the same transaction as the content, every time it's saved, so
 * the two can't disagree. Nothing edits these on their own.
 *
 * Two search texts: visitors' never holds a contact detail (in a field or in
 * the text), a hidden company's name, the source or the notes; staff's has
 * everything. What the public filters use (labels, places, roles and so on)
 * never has a contact detail either: their choices are in the page before
 * anyone taps Show contact.
 */

/** Working days and hours used to compare pay of any period, as rupees a year */
const PER_YEAR: Record<CommunityPayPeriod, number> = {
  YEAR: 1,
  MONTH: 12,
  DAY: 26 * 12,
  HOUR: 8 * 26 * 12,
};

const MAX_INT = 2_147_483_647;

function perYear(
  amount: number | null,
  period: CommunityPayPeriod | null,
  role: CommunityRoleContent
): number | null {
  if (amount === null || !period || role.payHidden || role.currency !== 'INR') return null;
  return Math.min(MAX_INT, Math.round(amount * PER_YEAR[period]));
}

/** Each text once, whatever its capitals; empty ones left out */
const uniqueText = (values: string[]): string[] => {
  const seen = new Set<string>();
  return values.filter((v) => v && !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
};

/**
 * Where a role is, as a written headline says it (4 Dec 2026): " in Pune",
 * " in Pune and Nashik", " in Pune, Nashik and Thane", " in Pune, Nashik and
 * 3 more places", " (remote)", or nothing. It named the first place only, so
 * a role in five cities read as one in the first. One place reads as typed;
 * several by each one's first part ("Indore" of "Indore, Madhya Pradesh"), so
 * a typed state doesn't read as another place.
 */
function whereText(role: CommunityRoleContent): string {
  const typed = role.places.map((p) => p.trim()).filter(Boolean);
  const named = typed.filter((p) => !isRemotePlace(p));
  if (named.length === 0) {
    return role.workMode === 'REMOTE' || typed.length > 0 ? ' (remote)' : '';
  }
  if (named.length === 1) return ` in ${named[0]}`;
  // "Pune" and "Pune, Maharashtra" are one
  const names = uniqueText(named.map((p) => p.split(',')[0].trim()));
  if (names.length === 1) return ` in ${names[0]}`;
  if (names.length <= 3) {
    return ` in ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }
  return ` in ${names[0]}, ${names[1]} and ${names.length - 2} more places`;
}

/** A post's headline: its own, or one written from it. */
export function headlineOf(c: CommunityContent): string {
  if (c.headline) return c.headline;
  if (c.requirement) {
    const { roles, companyName, companyHidden } = c.requirement;
    const at = companyName && !companyHidden ? ` at ${companyName}` : '';
    const titles = roles.map((r) => r.title).filter(Boolean);
    if (titles.length === 0) return at ? `Hiring${at}` : 'New hiring requirement';
    if (titles.length === 1) {
      const where = whereText(roles.find((r) => r.title) as CommunityRoleContent);
      return shorten(`${titles[0]}${where}${at}`, 160);
    }
    const rest = titles.length - 2;
    const named =
      rest > 0
        ? `${titles[0]}, ${titles[1]} and ${rest} more ${rest === 1 ? 'role' : 'roles'}`
        : `${titles[0]} and ${titles[1]}`;
    return shorten(`${named}${at}`, 160);
  }
  const firstLine = textOf(c.body)
    .split('\n')
    .map((l) => l.replace(/^[•\s]+/, '').trim())
    .find(Boolean);
  return shorten(
    firstLine ||
      c.poll?.question ||
      c.link?.title ||
      c.media.find((m) => m.caption || m.alt)?.caption ||
      c.media.find((m) => m.alt)?.alt ||
      c.files.find((f) => f.title)?.title ||
      'New post',
    100
  );
}

/** What a post says instead of its pay */
export const PAY_NOT_SHARED = 'Pay not shared';

/** "₹3 to 5 LPA", "₹18,000 a month", "Pay not shared"; '' when the post doesn't say. */
export function payText(role: CommunityRoleContent): string {
  if (role.payHidden) return PAY_NOT_SHARED;
  const { payMin, payMax, payPeriod, currency } = role;
  if (payMin === null && payMax === null) return role.payNegotiable ? 'Pay negotiable' : '';
  const sign = currency === 'INR' ? '₹' : `${currency} `;
  const lakhs =
    currency === 'INR' &&
    payPeriod === 'YEAR' &&
    [payMin, payMax].every((n) => n === null || n >= 100_000);
  const amount = (n: number) =>
    lakhs
      ? String(Math.round((n / 100_000) * 100) / 100)
      : n.toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US');
  const unit = lakhs
    ? ' LPA'
    : { YEAR: ' a year', MONTH: ' a month', DAY: ' a day', HOUR: ' an hour' }[payPeriod ?? 'MONTH'];
  const low = payMin ?? payMax ?? 0;
  const high = payMax ?? payMin ?? 0;
  let text: string;
  if (payMin === null) text = `Up to ${sign}${amount(high)}`;
  else if (payMax === null || low === high) {
    text = `${sign}${amount(low)}${payMax === null ? '+' : ''}`;
  } else text = `${sign}${amount(Math.min(low, high))} to ${amount(Math.max(low, high))}`;
  return `${text}${payPeriod ? unit : ''}${role.payNegotiable ? ', negotiable' : ''}`;
}

/** "2 to 5 years", "Freshers can apply"; '' when the post doesn't say. */
export function experienceText(role: CommunityRoleContent): string {
  const { experienceMin: min, experienceMax: max, freshers } = role;
  const years = (n: number) => `${n} ${n === 1 ? 'year' : 'years'}`;
  if (min === null && max === null) return freshers ? 'Freshers can apply' : '';
  if (max === 0) return 'Freshers';
  if (min === null || min === 0) {
    return max === null
      ? 'Freshers can apply'
      : `${freshers || min === 0 ? '0 to' : 'Up to'} ${years(max)}`;
  }
  if (max === null) return `${min}+ years`;
  return min === max ? years(min) : `${Math.min(min, max)} to ${years(Math.max(min, max))}`;
}

/** A role's places; a remote one with none is in "Remote". */
const rolePlaces = (r: CommunityRoleContent): string[] =>
  r.places.length === 0 && r.workMode === 'REMOTE' ? ['Remote'] : r.places;

/** A contact as it's kept: numbers in international form where they can be read. */
export function cleanContact(c: CommunityContactContent): CommunityContactContent {
  return {
    ...c,
    phone: c.phone ? (toE164(c.phone) ?? c.phone) : '',
    whatsapp: c.whatsapp ? (toE164(c.whatsapp) ?? c.whatsapp) : '',
    email: c.email.toLowerCase(),
  };
}

export interface Derived {
  columns: {
    headline: string;
    excerpt: string;
    wordCount: number;
    publisherName: string | null;
    labels: string[];
    hashtags: string[];
    places: string[];
    hasMedia: boolean;
    hasCall: boolean;
    hasWhatsapp: boolean;
    hasEmail: boolean;
    hasApplyLink: boolean;
    searchText: string;
    staffSearchText: string;
    source: string | null;
  };
  requirement: Omit<Prisma.CommunityRequirementUncheckedCreateInput, 'postId'> | null;
  roles: Array<Omit<Prisma.CommunityRequirementRoleUncheckedCreateInput, 'postId'>>;
  contacts: Array<Omit<Prisma.CommunityPostContactUncheckedCreateInput, 'postId'>>;
}

/** Every hashtag a post has: the ones in its text, then the ones added. */
export function hashtagsOf(c: CommunityContent): string[] {
  const added = c.hashtags.map(hashtagKey).filter((t): t is string => t !== null);
  return [...new Set([...hashtagsIn(textOf(c.body)), ...added])].slice(0, 15);
}

/** The hashtags besides the ones in its text, as they were typed: capitals make them easier to read. */
export function addedHashtags(c: CommunityContent): string[] {
  const inText = new Set(hashtagsIn(textOf(c.body)));
  const typed = new Map(
    c.hashtags.map((tag) => [hashtagKey(tag), hashtagText(tag)] as const).reverse()
  );
  return hashtagsOf(c)
    .filter((key) => !inText.has(key))
    .map((key) => typed.get(key) ?? key);
}

export function derive(content: CommunityContent): Derived {
  const req = content.requirement;
  const headline = headlineOf(content);
  const texts = richTexts(content).map(textOf);
  const bodyText = textOf(content.body);
  const contacts = content.contacts.map(cleanContact);
  const typed = typedContacts(content);
  const chats = typed.filter((f) => isWhatsAppLink(f.text));
  const roles = req?.roles ?? [];
  const hashtags = hashtagsOf(content);
  const typedPlaces = uniqueText([content.place, ...roles.flatMap(rolePlaces)]);
  const named = typedPlaces.map(withoutContact).flatMap(readPlaces);
  const cities = uniqueText(named.map((p) => p.name));
  // A neighbourhood's city too ("Hinjewadi": Pune), so Pune's filter and count find it
  const withins = named.map((p) => p.within).filter((w): w is string => Boolean(w));
  const states = named.map((p) => p.state).filter((s): s is string => s !== null);
  const places = uniqueText([...cities, ...withins, ...states]);

  // What visitors can read in the post, in words
  const visible = [
    headline,
    content.publisher?.name,
    content.publisher?.line,
    ...content.labels,
    ...typedPlaces,
    ...places,
    ...hashtags,
    ...texts,
    content.poll?.question,
    ...(content.poll?.options.map((o) => o.text) ?? []),
    content.link?.title,
    content.link?.description,
    ...content.media.flatMap((m) => [m.caption, m.alt]),
    ...content.files.map((f) => f.title),
    content.button?.text,
    ...(req
      ? [
          // "About" could name a hidden company, so searching for it would too
          ...(req.companyHidden ? [] : [req.companyName, req.about]),
          req.industry,
          req.agencyName,
          req.reference,
          req.walkIn.on ? `walk-in ${req.walkIn.venue}` : '',
          ...roles.flatMap((r) => [
            r.title,
            r.department,
            ...r.skills,
            ...r.goodSkills,
            ...r.subjects,
            ...r.languages,
            ...r.certificates,
            ...benefitNames(r.benefitItems),
          ]),
        ]
      : []),
  ].filter((v): v is string => Boolean(v));

  const summary = req
    ? [
        roles.length === 1 ? payText(roles[0]) : '',
        roles.length === 1 ? experienceText(roles[0]) : '',
        cities.slice(0, 3).join(', '),
        req.walkIn.on ? 'Walk-in' : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return {
    columns: {
      headline,
      excerpt: shorten(maskText(bodyText || summary), 240),
      wordCount: texts.reduce((n, t) => n + wordCount(t), 0),
      // Null is the default publisher, so a name that's only a number isn't
      publisherName: content.publisher
        ? withoutContact(content.publisher.name) || HIDDEN_TEXT
        : null,
      labels: uniqueText(content.labels.map(withoutContact)),
      hashtags,
      places,
      hasMedia: content.media.length > 0 || Boolean(content.video),
      hasCall:
        contacts.some((c) => c.phone) ||
        typed.some((f) => f.kind === 'PHONE' && !chats.includes(f)),
      hasWhatsapp: contacts.some((c) => c.whatsapp) || chats.length > 0,
      hasEmail: contacts.some((c) => c.email) || typed.some((f) => f.kind === 'EMAIL'),
      hasApplyLink: Boolean(req?.applyUrl || content.button?.url),
      searchText: searchable(maskText(visible.join('\n'))),
      staffSearchText: searchable(
        ...visible,
        req?.companyName,
        req?.about,
        content.source,
        content.notes,
        ...contacts.flatMap((c) => [
          c.name,
          c.title,
          c.phone,
          c.phone.replace(/\D/g, ''),
          c.whatsapp,
          c.whatsapp.replace(/\D/g, ''),
          c.email,
        ]),
        // Those typed anywhere, the notes and contacts' names included,
        // however they were written
        ...[
          ...typed,
          ...findContacts(content.notes),
          ...contactWords(content).flatMap((words) => findContacts(words)),
        ].map((f) => (f.kind === 'EMAIL' ? f.text : f.text.replace(/\D/g, '')))
      ),
      source: content.source || null,
    },
    requirement: req
      ? {
          companyName: req.companyHidden ? null : withoutContact(req.companyName) || null,
          companyHidden: req.companyHidden,
          industry: withoutContact(req.industry) || null,
          agencyName: withoutContact(req.agencyName) || null,
          walkIn: req.walkIn.on,
          walkInFrom: req.walkIn.on && req.walkIn.from ? dateColumn(req.walkIn.from) : null,
          walkInTo:
            req.walkIn.on && (req.walkIn.to || req.walkIn.from)
              ? dateColumn((req.walkIn.to || req.walkIn.from) as string)
              : null,
          applyBy: req.applyBy ? dateColumn(req.applyBy) : null,
        }
      : null,
    roles: roles.map((r, position) => ({
      position,
      title: withoutContact(r.title),
      titleKey: searchable(withoutContact(r.title)),
      openings: r.openings,
      department: withoutContact(r.department) || null,
      jobType: r.jobType,
      workMode: r.workMode,
      shift: r.shift,
      // With their states, as the post's are: the Place filter offers both
      places: uniqueText(
        rolePlaces(r)
          .map(withoutContact)
          .flatMap((p) => readPlaces(p).flatMap((n) => [n.name, n.within ?? '', n.state ?? '']))
      ),
      experienceMin: r.experienceMin,
      experienceMax: r.experienceMax,
      freshers: r.freshers || r.experienceMin === 0 || r.experienceMax === 0,
      education: r.education,
      payMin: r.payHidden ? null : r.payMin,
      payMax: r.payHidden ? null : r.payMax,
      payCurrency: r.currency,
      payPeriod: r.payPeriod,
      payYearMin: perYear(r.payMin ?? r.payMax, r.payPeriod, r),
      payYearMax: perYear(r.payMax ?? r.payMin, r.payPeriod, r),
    })),
    contacts: contacts.map((c, position) => ({
      position,
      name: c.name || null,
      title: c.title || null,
      phone: c.phone || null,
      whatsapp: c.whatsapp || null,
      email: c.email || null,
      bestTime: c.bestTime || null,
    })),
  };
}
