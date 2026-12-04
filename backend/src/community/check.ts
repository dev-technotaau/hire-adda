import type { CommunityMedia } from '@prisma/client';
import { prisma } from '../config/prisma';
import {
  applicantFee,
  countedKeywordTerms,
  identityUpfront,
  scamSigns,
  sentencesOf,
  withoutWarnings,
} from '../ingest/pipeline/moderate';
import { moderationService } from '../services/moderation.service';
import { toE164 } from '../utils/phone';
import { blockedContactsIn, contactValuesOf } from './blocked';
import { hasContact, maskText } from './contact-text';
import { mediaIdsOf, richTexts, type CommunityContent } from './content';
import { headlineOf } from './derive';
import { hiddenNameIn, needsNewAddress } from './hidden-company';
import { indiaDay } from './india-time';
import { linkWarning, siteOf, videoLink, webUrl } from './links';
import { plainText } from './plain-text';
import { imitatesUs } from './publisher';
import type { CommunitySettings } from './settings';
import { charCount, searchable, textOf } from './text';
import { typedContacts, visibleTexts } from './texts';

/**
 * What a post must have before it's published, and what staff should look
 * at first (PLAN.md 6.2, 6.3, D9, D10).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every way to publish runs these (posts.ts): the Post button, Drafts,
 * Scheduled, Bulk Post and the schedule itself. An error stops the post. A
 * warning doesn't: staff see it and decide. The money and ID checks are the
 * ones imported jobs go through; only a super admin can publish past them,
 * with a reason that's kept.
 */

export interface Issue {
  code: string;
  /** The field to go to, as a path into the content ("requirement.roles.0.title") */
  field: string;
  message: string;
  /** A super admin may publish past it, with a reason */
  overridable?: boolean;
  /** The sentences it's in. A reason for publishing past it is only for these. */
  about?: string[];
}

export interface CheckResult {
  errors: Issue[];
  warnings: Issue[];
  duplicates: DuplicatePost[];
}

export interface DuplicatePost {
  id: string;
  number: number;
  headline: string;
  publishedAt: string | null;
  status: string;
}

type MediaRow = Pick<CommunityMedia, 'id' | 'postId' | 'kind' | 'status'> & {
  fileName?: string | null;
};

export interface CheckContext {
  settings: CommunitySettings;
  /** The post being checked (null: a new one) */
  postId: string | null;
  media: ReadonlyMap<string, MediaRow>;
  /** Hints of numbers and emails on the "don't post again" list */
  blocked: readonly string[];
  now: Date;
  /**
   * What a post that has been live is saved as. Anything Settings has since
   * switched off, or given a lower limit, can stay if it's already in it.
   * Otherwise nothing else in the post could be fixed: a poll people have
   * voted in can't be taken out.
   */
  had?: CommunityContent | null;
}

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
/** Numbers without a country code that can still be called (toll-free, short codes) */
const LOCAL_NUMBER = /^(?:1800|1860)\d{6,7}$/;

/**
 * A whole number, in any country. Indian ones always have ten digits after
 * +91, landlines included, so one with a digit missing (or with +91 typed
 * twice) isn't whole.
 */
export function isWholeNumber(raw: string): boolean {
  const number = toE164(raw);
  return number !== null && (!number.startsWith('+91') || number.length === 13);
}

const callable = (raw: string): boolean =>
  isWholeNumber(raw) || LOCAL_NUMBER.test(raw.replace(/\D/g, ''));

interface ReadableText {
  field: string;
  text: string;
}

/**
 * Every text people can read in a post, each on its own and in plain
 * letters, for the checks on its words. It goes through the whole post
 * (texts.ts), so a field added later is checked too. A headline that's
 * written from the post only repeats these.
 */
function readableTexts(c: CommunityContent, media: CheckContext['media']): ReadableText[] {
  const off = c.requirement && !c.requirement.walkIn.on ? 'requirement.walkIn.' : null;
  const texts: ReadableText[] = [
    ...visibleTexts(c).filter((t) => !t.isLink && !(off && t.field.startsWith(off))),
    ...c.contacts.flatMap((contact, i) =>
      (['name', 'title', 'bestTime'] as const).map((key) => ({
        field: `contacts.${i}.${key}`,
        text: contact[key],
      }))
    ),
    // A file without a title shows its own name
    ...c.files.flatMap((file, i) =>
      file.title ? [] : [{ field: `files.${i}`, text: media.get(file.id)?.fileName ?? '' }]
    ),
  ];
  return texts
    .map(({ field, text }) => ({ field, text: plainText(text) }))
    .filter(({ text }) => text.trim() !== '');
}

/** Every request for ID or bank details in a text. One can run over several lines. */
function identityIn(text: string): string[] {
  const found: string[] = [];
  let rest = withoutWarnings(text);
  for (let hit = identityUpfront(rest); hit; hit = identityUpfront(rest)) {
    found.push(hit);
    const at = rest.indexOf(hit);
    if (at === -1) break;
    rest = rest.slice(at + hit.length);
  }
  return found;
}

/**
 * Where a post asks candidates for money, or for ID or bank details up front
 * (D9): one issue for each thing it asks for, with every sentence it's in.
 * So a reason for publishing past one never covers another.
 */
function unsafeIssues(texts: ReadableText[]): Issue[] {
  const issues = new Map<string, Issue & { about: string[] }>();
  const add = (code: string, field: string, message: string, about: string) => {
    const key = `${code}|${message}`;
    const known = issues.get(key);
    if (!known) issues.set(key, { code, field, message, overridable: true, about: [about] });
    else if (!known.about.includes(about)) known.about.push(about);
  };
  for (const { field, text } of texts) {
    for (const sentence of sentencesOf(text)) {
      const fee = applicantFee(sentence);
      if (fee) {
        add(
          'ASKS_FOR_MONEY',
          field,
          `This asks candidates for money (“${fee}”), so it can’t be published.`,
          sentence
        );
      }
    }
    for (const identity of identityIn(text)) {
      add(
        'ASKS_FOR_ID',
        field,
        `This asks candidates for ID or bank details up front (“${identity}”), so it can’t be published.`,
        identity
      );
    }
  }
  return [...issues.values()];
}

/** Whether a post has anything in it at all. */
export function hasSomething(c: CommunityContent): boolean {
  return Boolean(
    textOf(c.body).trim() ||
    c.media.length ||
    c.files.length ||
    c.poll?.question ||
    c.poll?.options.some((o) => o.text) ||
    c.video ||
    c.link ||
    c.button?.url ||
    (c.requirement && (c.requirement.companyName || c.requirement.roles.length))
  );
}

/** Whether it gives anyone's contact details, in its fields, texts or links */
export const givesContacts = (c: CommunityContent): boolean =>
  c.contacts.length > 0 || typedContacts(c).length > 0;

/** A coloured background shows only on a short post that is text alone. */
export const BACKGROUND_MAX_CHARS = 160;
export function showsBackground(c: CommunityContent): boolean {
  return Boolean(
    c.background &&
    c.type === 'SOCIAL' &&
    !c.media.length &&
    !c.files.length &&
    !c.poll &&
    !c.video &&
    !c.link &&
    charCount(textOf(c.body)) <= BACKGROUND_MAX_CHARS
  );
}

/** The checks that need nothing but the post and what's passed in. */
export function checkContent(
  c: CommunityContent,
  ctx: CheckContext
): Pick<CheckResult, 'errors' | 'warnings'> {
  const { settings, media, now } = ctx;
  const had = ctx.had ?? null;
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const error = (code: string, field: string, message: string) =>
    errors.push({ code, field, message });
  const warn = (code: string, field: string, message: string) =>
    warnings.push({ code, field, message });
  const { posting } = settings;
  const req = c.requirement;

  // ── Something to show ──
  if (!hasSomething(c)) {
    error('EMPTY', 'body', 'Add some text, a photo, a video, a poll, a file or a link first.');
  }
  const chars = charCount(textOf(c.body));
  const mostChars = Math.max(posting.maxText, had ? charCount(textOf(had.body)) : 0);
  if (chars > mostChars) {
    const over = chars - mostChars;
    error(
      'TOO_LONG',
      'body',
      `The text is ${over.toLocaleString('en-IN')} ${over === 1 ? 'character' : 'characters'} too long.`
    );
  }

  // ── Who it's from ──
  if (c.publisher && imitatesUs(c.publisher.name, settings.publisher.name)) {
    error(
      'PUBLISHER_NAME',
      'publisher.name',
      `“${c.publisher.name}” could be mistaken for ${settings.publisher.name}. Use the default publisher, or another name.`
    );
  }

  // ── Photos, videos and files ──
  const mostMedia = Math.max(posting.maxMedia, had?.media.length ?? 0);
  if (c.media.length > mostMedia) {
    error(
      'TOO_MANY_MEDIA',
      'media',
      `A post can have up to ${mostMedia} photos and videos. Remove ${c.media.length - mostMedia}.`
    );
  }
  const allowed: Record<string, boolean> = {
    IMAGE: posting.photos,
    GIF: posting.photos,
    VIDEO: posting.videos,
    AUDIO: posting.audio,
    FILE: posting.files,
    PICTURE: true,
  };
  const slider = new Set(c.media.map((m) => m.id));
  const hadMedia = new Set(mediaIdsOf(had));
  for (const id of mediaIdsOf(c)) {
    const field = slider.has(id) || c.media.some((m) => m.coverId === id) ? 'media' : 'files';
    const row = media.get(id);
    if (!row || (row.postId && row.postId !== ctx.postId)) {
      error('MEDIA_MISSING', field, 'One of the uploads is no longer available. Add it again.');
    } else if (row.status === 'PROCESSING') {
      error(
        'MEDIA_BUSY',
        field,
        'An upload is still being processed. Wait a moment, then try again.'
      );
    } else if (row.status === 'FAILED') {
      error(
        'MEDIA_FAILED',
        field,
        "One of the uploads couldn't be processed. Remove it or add it again."
      );
    } else if (!allowed[row.kind] && !hadMedia.has(id)) {
      error('MEDIA_OFF', field, 'One of the uploads is a kind that Settings no longer allows.');
    }
  }
  const noAlt = c.media.filter((m) => !m.alt && media.get(m.id)?.kind !== 'VIDEO').length;
  if (noAlt > 0) {
    warn(
      'NO_ALT',
      'media',
      noAlt === 1
        ? 'One picture has no description for people who can’t see it.'
        : `${noAlt} pictures have no description for people who can’t see them.`
    );
  }

  // ── Its background ──
  if (c.background && !posting.backgrounds && !had?.background) {
    error(
      'BACKGROUND_OFF',
      'background',
      'Coloured backgrounds are switched off in Settings. Choose None.'
    );
  }

  // ── Poll ──
  if (c.poll) {
    if (!posting.polls && !had?.poll) {
      error('POLL_OFF', 'poll', 'Polls are switched off in Settings.');
    }
    if (!c.poll.question) error('POLL_QUESTION', 'poll.question', 'Write the poll’s question.');
    const named = c.poll.options.map((o) => o.text.toLowerCase()).filter(Boolean);
    if (c.poll.options.length < 2 || named.length < c.poll.options.length) {
      error(
        'POLL_OPTIONS',
        'poll.options',
        'Give the poll at least 2 options, and fill in each one.'
      );
    } else if (new Set(named).size < named.length) {
      error('POLL_REPEATED', 'poll.options', 'Two of the poll’s options are the same.');
    }
    if (c.poll.closesAt && new Date(c.poll.closesAt) <= now) {
      error('POLL_ENDED', 'poll.closesAt', 'The poll’s end is in the past. Choose a later time.');
    }
  }

  // ── Links ──
  const linkField = (raw: string, field: string, what: string) => {
    if (!raw) return;
    const url = webUrl(raw);
    if (!url) {
      error('BAD_LINK', field, `${what} isn’t a link people can open. Check it.`);
      return;
    }
    const why = linkWarning(url);
    if (why) warn('CHECK_LINK', field, why);
  };
  if (c.video) {
    if (!posting.videoLinks && !had?.video)
      error('VIDEO_OFF', 'video', 'Video links are switched off in Settings.');
    else if (!videoLink(c.video)) {
      error('BAD_VIDEO', 'video', 'Use a link to a YouTube or Vimeo video.');
    }
  }
  if (c.link) {
    if (!posting.linkPreviews && !had?.link)
      error('LINK_OFF', 'link.url', 'Link previews are switched off in Settings.');
    linkField(c.link.url, 'link.url', 'The link');
  }
  if (c.button) {
    if (!posting.buttons && !had?.button)
      error('BUTTON_OFF', 'button.text', 'Buttons are switched off in Settings.');
    if (!c.button.text) error('BUTTON_TEXT', 'button.text', 'Write the button’s words.');
    if (!c.button.url) error('BUTTON_LINK', 'button.url', 'Add the button’s link.');
    linkField(c.button.url, 'button.url', 'The button’s link');
  }
  for (const href of richTexts(c).flatMap((h) =>
    [...h.matchAll(/href="(https?:[^"]+)"/gi)].map((m) => m[1].replace(/&amp;/g, '&'))
  )) {
    const url = webUrl(href);
    const why = url ? linkWarning(url) : null;
    if (why && !warnings.some((w) => w.message === why)) warn('CHECK_LINK', 'body', why);
  }

  // ── Contacts ──
  c.contacts.forEach((contact, i) => {
    const at = `contacts.${i}`;
    if (!contact.phone && !contact.whatsapp && !contact.email) {
      error(
        'CONTACT_EMPTY',
        `${at}.phone`,
        `Add a number or email for ${contact.name || 'this contact'}.`
      );
    }
    if (contact.phone && !callable(contact.phone)) {
      error('BAD_PHONE', `${at}.phone`, `“${contact.phone}” isn’t a complete phone number.`);
    }
    if (contact.whatsapp && !isWholeNumber(contact.whatsapp)) {
      error(
        'BAD_WHATSAPP',
        `${at}.whatsapp`,
        `“${contact.whatsapp}” isn’t a complete WhatsApp number.`
      );
    }
    if (contact.email && !EMAIL.test(contact.email)) {
      error('BAD_EMAIL', `${at}.email`, `“${contact.email}” isn’t a complete email address.`);
    }
  });
  const textContacts = typedContacts(c).length > 0;
  if (textContacts && c.contacts.length === 0) {
    warn(
      'CONTACT_IN_TEXT',
      'contacts',
      'The post has a phone number, email or chat link in its text or links. Add it under Contacts, so people can call or message in one tap.'
    );
  }
  if (hasContact([c.headline, c.poll?.question, c.button?.text].filter(Boolean).join('\n'))) {
    warn(
      'CONTACT_IN_HEADLINE',
      'headline',
      'Part of the headline, poll or button looks like a phone number or email. Visitors will see “[contact hidden]” instead.'
    );
  }
  if (
    settings.safety.contactConsent &&
    !c.contactConsent &&
    (c.contacts.length > 0 || textContacts)
  ) {
    error(
      'CONSENT',
      'contactConsent',
      'Confirm that the recruiter has made these contact details public, or agreed to us showing them.'
    );
  }
  for (const hint of ctx.blocked) {
    error(
      'BLOCKED_CONTACT',
      'contacts',
      `This post has contact details (${hint}) that someone asked us not to post again. Remove them.`
    );
  }

  // ── End date ──
  if (c.endsOn && c.endsOn < indiaDay(now)) {
    error('ENDED', 'endsOn', 'The end date is in the past. Choose today or later.');
  }

  // ── Requirement ──
  if (req) {
    if (!req.companyName && !req.companyHidden) {
      error(
        'COMPANY',
        'requirement.companyName',
        'Add the company’s name, or tick “Hide company name”.'
      );
    }
    const named = hiddenNameIn(c);
    if (named) {
      warn(
        'COMPANY_NAMED',
        named.field,
        `The company’s name is hidden, but people can still read it in ${named.where}.`
      );
    }
    if (req.roles.length === 0) {
      error('ROLES', 'requirement.roles', 'Add at least one role.');
    }
    req.roles.forEach((role, i) => {
      const at = `requirement.roles.${i}`;
      const name = role.title || `Role ${i + 1}`;
      if (!role.title) error('ROLE_TITLE', `${at}.title`, `Add role ${i + 1}’s title.`);
      if (role.places.length === 0 && role.workMode !== 'REMOTE') {
        error(
          'ROLE_PLACE',
          `${at}.places`,
          `Add a place for ${name}, or set its work mode to Remote.`
        );
      }
      if (role.payMin !== null && role.payMax !== null && role.payMin > role.payMax) {
        error('PAY_ORDER', `${at}.payMax`, `${name}: the highest pay is lower than the lowest.`);
      }
      if ((role.payMin !== null || role.payMax !== null) && !role.payPeriod && !role.payHidden) {
        error(
          'PAY_PERIOD',
          `${at}.payPeriod`,
          `${name}: choose what the pay is per (year, month…).`
        );
      }
      if (
        role.experienceMin !== null &&
        role.experienceMax !== null &&
        role.experienceMin > role.experienceMax
      ) {
        error(
          'EXPERIENCE_ORDER',
          `${at}.experienceMax`,
          `${name}: the most experience is less than the least.`
        );
      }
      if (role.ageMin !== null && role.ageMax !== null && role.ageMin > role.ageMax) {
        error('AGE_ORDER', `${at}.ageMax`, `${name}: the highest age is lower than the lowest.`);
      }
    });
    const { walkIn } = req;
    if (walkIn.on) {
      if (!walkIn.from) error('WALKIN_DATE', 'requirement.walkIn.from', 'Add the walk-in’s date.');
      if (!walkIn.venue)
        error('WALKIN_VENUE', 'requirement.walkIn.venue', 'Add the walk-in’s venue.');
      if (walkIn.from && walkIn.to && walkIn.to < walkIn.from) {
        error('WALKIN_ORDER', 'requirement.walkIn.to', 'The walk-in ends before it starts.');
      }
      const last = walkIn.to ?? walkIn.from;
      if (last && last < indiaDay(now)) {
        error(
          'WALKIN_PAST',
          'requirement.walkIn.from',
          'The walk-in is over. Change its date, or turn it off.'
        );
      }
      const sameDay = !walkIn.to || walkIn.to === walkIn.from;
      if (sameDay && walkIn.timeFrom && walkIn.timeTo && walkIn.timeTo <= walkIn.timeFrom) {
        error(
          'WALKIN_TIME',
          'requirement.walkIn.timeTo',
          'The walk-in’s end time is before its start.'
        );
      }
      linkField(walkIn.mapUrl, 'requirement.walkIn.mapUrl', 'The map link');
    }
    linkField(req.applyUrl, 'requirement.applyUrl', 'The apply link');
    linkField(req.website, 'requirement.website', 'The company’s website');
    if (req.applyBy && req.applyBy < indiaDay(now)) {
      error('APPLY_BY', 'requirement.applyBy', 'The last date to apply is in the past.');
    }
    const reachable =
      c.contacts.length > 0 || textContacts || req.applyUrl || (walkIn.on && walkIn.venue);
    if (!reachable) {
      error(
        'NO_WAY_TO_APPLY',
        'contacts',
        'Add at least one way to apply: a number, WhatsApp, email, link or walk-in venue.'
      );
    }
    if (
      req.roles.some((r) => r.gender === 'MALE' || r.gender === 'FEMALE' || r.ageMin || r.ageMax)
    ) {
      warn(
        'AGE_OR_GENDER',
        'requirement.roles',
        'A role asks for an age or gender. Only ask where the law allows it.'
      );
    }
  }

  // ── Its words ──
  const texts = readableTexts(c, media);
  errors.push(...unsafeIssues(texts));
  const text = texts.map((t) => t.text).join('\n');
  const signs = scamSigns(text);
  if (signs.length > 0) {
    warn(
      'SCAM_SIGNS',
      'body',
      `This reads like a common job scam (“${signs[0]}”). Check it’s real.`
    );
  }
  const flagged = countedKeywordTerms(
    headlineOf(c),
    moderationService.screenContent(withoutWarnings(text)).flaggedTerms
  );
  if (flagged.length > 0) {
    warn('BLOCKED_WORDS', 'body', `Words on the blocked list: ${flagged.slice(0, 5).join(', ')}.`);
  }

  return { errors, warnings };
}

/** The media a post uses, as the checks need them. */
export async function mediaRowsFor(content: CommunityContent): Promise<Map<string, MediaRow>> {
  const ids = mediaIdsOf(content);
  if (ids.length === 0) return new Map();
  const rows = await prisma.communityMedia.findMany({
    where: { id: { in: ids }, deleteAfter: null },
    select: { id: true, postId: true, kind: true, status: true, fileName: true },
  });
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Likely repeats of a post: from the last so many days (Settings), with the
 * same number or email and a role in common, or nearly the same words.
 */
export async function findDuplicates(
  content: CommunityContent,
  opts: { settings: CommunitySettings; postId: string | null; now: Date }
): Promise<DuplicatePost[]> {
  const days = opts.settings.posting.duplicateDays;
  if (days === 0) return [];
  const since = new Date(opts.now.getTime() - days * 24 * 60 * 60_000);
  const select = {
    id: true,
    number: true,
    headline: true,
    publishedAt: true,
    status: true,
  } as const;
  const recent = {
    id: opts.postId ? { not: opts.postId } : undefined,
    status: {
      in: ['PUBLISHED', 'SCHEDULED', 'ARCHIVED'] as Array<'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED'>,
    },
    OR: [{ publishedAt: { gte: since } }, { status: 'SCHEDULED' as const }],
  };

  // A number typed with or without +91 is the same number
  const values = contactValuesOf(content).map((v) =>
    v.kind === 'PHONE' ? v.value.replace(/^\+(?:91)?/, '') : v.value
  );
  const titles = (content.requirement?.roles ?? [])
    .map((r) => searchable(r.title))
    .filter((t) => t.length >= 3);
  const sameContact =
    values.length > 0
      ? await prisma.communityPost.findMany({
          where: {
            ...recent,
            AND: [
              {
                OR: values.map((v) => ({ staffSearchText: { contains: v } })),
              },
              titles.length > 0
                ? { OR: titles.map((t) => ({ staffSearchText: { contains: t } })) }
                : {},
            ],
          },
          select,
          orderBy: { publishedAt: 'desc' },
          take: 5,
        })
      : [];

  // Nearly the same words, whatever the order (at least a sentence of them)
  const words = searchable([...richTexts(content).map(textOf)].join(' ')).slice(0, 1_000);
  const sameWords =
    words.length >= 60
      ? await prisma.$queryRaw<Array<{ id: string }>>`
          SELECT p."id" FROM "CommunityPost" p
          WHERE p."status" IN ('PUBLISHED', 'SCHEDULED', 'ARCHIVED')
            AND (p."publishedAt" >= ${since} OR p."status" = 'SCHEDULED')
            AND (${opts.postId}::text IS NULL OR p."id" <> ${opts.postId}::text)
            AND word_similarity(${words}, p."searchText") > 0.85
          ORDER BY p."publishedAt" DESC NULLS FIRST
          LIMIT 5`
      : [];
  const known = new Set(sameContact.map((p) => p.id));
  const more = sameWords.map((r) => r.id).filter((id) => !known.has(id));
  const others = more.length
    ? await prisma.communityPost.findMany({ where: { id: { in: more } }, select })
    : [];
  return [...sameContact, ...others].slice(0, 5).map((p) => ({
    ...p,
    // Someone who only writes posts may not be able to see this one
    headline: maskText(p.headline),
    publishedAt: p.publishedAt?.toISOString() ?? null,
  }));
}

/** Every check, for the editor, publishing and Bulk Post. */
export async function checkPost(
  content: CommunityContent,
  opts: {
    settings: CommunitySettings;
    postId: string | null;
    now?: Date;
    duplicates?: boolean;
    had?: CommunityContent | null;
  }
): Promise<CheckResult> {
  const now = opts.now ?? new Date();
  const [media, blocked, duplicates, saved] = await Promise.all([
    mediaRowsFor(content),
    blockedContactsIn(content),
    opts.duplicates === false ? [] : findDuplicates(content, { ...opts, now }),
    opts.postId && content.requirement?.companyHidden
      ? prisma.communityPost.findUnique({
          where: { id: opts.postId },
          select: { slug: true, content: true },
        })
      : null,
  ]);
  const { errors, warnings } = checkContent(content, {
    settings: opts.settings,
    postId: opts.postId,
    media,
    blocked,
    now,
    had: opts.had,
  });
  if (saved && needsNewAddress(saved, content)) {
    warnings.push({
      code: 'NEW_ADDRESS',
      field: 'requirement.companyName',
      message:
        'The company’s name is in this post’s address, so hiding it gives the post a new one. Links people have already shared will stop working.',
    });
  }
  if (duplicates.length > 0) {
    const [first] = duplicates;
    warnings.push({
      code: 'DUPLICATE',
      field: 'body',
      message: `This looks like CF-${first.number}: “${first.headline}”. Check it isn’t a repeat.`,
    });
  }
  return { errors, warnings, duplicates };
}

/** A link's site, for "Apply on careers.example.com". */
export const linkSite = (raw: string): string | null => {
  const url = webUrl(raw);
  return url ? siteOf(url) : null;
};
