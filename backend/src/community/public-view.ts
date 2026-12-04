import type { CommunityMedia, CommunityMediaKind, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import type { BenefitItem } from '../services/benefits-catalog';
import { showsBackground } from './check';
import { HIDDEN_HTML, HIDDEN_TEXT, isContactLink, isWhatsAppLink, maskText } from './contact-text';
import {
  mediaIdsOf,
  readContent,
  type CommunityContent,
  type CommunityRoleContent,
} from './content';
import { addedHashtags, cleanContact, experienceText, headlineOf, payText } from './derive';
import { isClosed } from './fresh';
import { indiaDay } from './india-time';
import { siteOf, videoLink, webUrl, type VideoLink } from './links';
import { mediaView, type MediaView } from './media';
import type { PostBackground } from './palette';
import { namedPublisher, type PublisherView } from './publisher';
import { defaultPublisher, type CommunitySettings } from './settings';
import { linkHashtags, shorten, textOf } from './text';
import { maskContent, typedContacts } from './texts';

/**
 * A post as visitors get it (docs/community-feed/PLAN.md 5.4, 5.11, 7.7).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Built field by field from what's allowed, never by leaving things out, so
 * a new field stays private until it's added here. Staff names, the source,
 * notes, drafts and hidden details are never in it
 * (__tests__/public-view.test.ts fails if anything else gets in).
 *
 * With one-tap contact (D2), every contact detail is hidden: in the text, in
 * plain fields such as a walk-in's venue, and links that open a chat. Only
 * Show contact gets the same post with them (`reveal`), and never for a
 * closed post. The panel's cards and preview use this too, so staff see
 * exactly what visitors will.
 *
 * Mirrored in frontend/src/lib/community/types.ts.
 */

export interface PublicMedia {
  id: string;
  kind: CommunityMediaKind;
  url: string;
  sizes: MediaView['sizes'];
  still: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  mimeType: string;
  blur: string | null;
  alt: string;
  caption: string;
  /** A video's cover picture */
  cover: { url: string; sizes: MediaView['sizes'] } | null;
}

export interface PublicFile {
  id: string;
  kind: CommunityMediaKind;
  url: string;
  name: string;
  mimeType: string;
  size: number;
  pages: number | null;
  durationMs: number | null;
}

export interface PublicPoll {
  question: string;
  options: Array<{ key: string; text: string }>;
  multiple: boolean;
  results: 'ALWAYS' | 'AFTER_VOTE' | 'AFTER_END';
  closesAt: string | null;
  closed: boolean;
}

/** A link and its site. Null address: it's a contact detail, shown after the tap. */
export interface PublicLink {
  url: string | null;
  site: string;
}

export interface PublicRole {
  title: string;
  openings: number | null;
  department: string | null;
  jobType: CommunityRoleContent['jobType'];
  workMode: CommunityRoleContent['workMode'];
  shift: CommunityRoleContent['shift'];
  places: string[];
  experience: string;
  freshers: boolean;
  education: CommunityRoleContent['education'];
  degrees: CommunityRoleContent['degrees'];
  subjects: string[];
  batches: number[];
  skills: string[];
  goodSkills: string[];
  languages: string[];
  certificates: string[];
  licence: CommunityRoleContent['licence'];
  joining: string;
  ageMin: number | null;
  ageMax: number | null;
  gender: CommunityRoleContent['gender'];
  pay: string;
  incentives: string;
  responsibilities: string;
  requirements: string;
  benefits: string;
  benefitItems: BenefitItem[];
  travel: boolean;
  accommodation: boolean;
  bond: string;
}

export interface PublicRequirement {
  /** Null while its name is hidden */
  company: string | null;
  companyHidden: boolean;
  industry: string;
  about: string;
  website: PublicLink | null;
  agency: string;
  roles: PublicRole[];
  walkIn: {
    from: string | null;
    to: string | null;
    timeFrom: string;
    timeTo: string;
    venue: string;
    mapUrl: string | null;
    documents: string;
    /** Its last day has passed */
    over: boolean;
  } | null;
  interviewRounds: string;
  interviewMode: string;
  apply: PublicLink | null;
  applyText: string;
  applyBy: string | null;
  applyNote: string;
  reference: string;
}

export interface PublicContact {
  name: string;
  title: string;
  phone: string;
  whatsapp: string;
  email: string;
  bestTime: string;
}

export interface PublicPost {
  id: string;
  /** Null in the panel's preview of a post that hasn't been saved */
  number: number | null;
  slug: string | null;
  type: 'SOCIAL' | 'REQUIREMENT';
  /** For its page, links to it and screen readers */
  title: string;
  /** Whether it's also shown above the text (a social post's only if staff wrote one) */
  showTitle: boolean;
  excerpt: string;
  publisher: PublisherView;
  /** Cleaned HTML, with contact details as `data-contact-hidden` chips */
  body: string;
  background: PostBackground | null;
  labels: string[];
  /** The ones that aren't already links in the text */
  hashtags: string[];
  place: string;
  media: PublicMedia[];
  files: PublicFile[];
  poll: PublicPoll | null;
  video: VideoLink | null;
  link: {
    url: string;
    site: string;
    title: string;
    description: string;
    picture: { url: string; width: number | null; height: number | null } | null;
  } | null;
  button: (PublicLink & { text: string }) | null;
  requirement: PublicRequirement | null;
  /** The kinds of contact details there are to show. Null: none, or the post is closed. */
  contact: { call: boolean; whatsapp: boolean; email: boolean; people: number } | null;
  /** The details: after the tap, or always when one-tap contact is off */
  contacts: PublicContact[] | null;
  publishedAt: string | null;
  feedAt: string | null;
  repostedAt: string | null;
  editedAt: string | null;
  /** Its last moment open, when it has one */
  endsAt: string | null;
  closed: boolean;
  pinned: boolean;
}

/** The columns a view needs; never the search texts, notes or staff ids. */
export const VIEW_COLUMNS = {
  id: true,
  number: true,
  slug: true,
  content: true,
  mediaIds: true,
  publishedAt: true,
  feedAt: true,
  repostedAt: true,
  editedAt: true,
  endsAt: true,
  closedAt: true,
  pinnedAt: true,
} as const satisfies Prisma.CommunityPostSelect;

export type ViewRow = Prisma.CommunityPostGetPayload<{ select: typeof VIEW_COLUMNS }>;

/** What's known of a post besides its content (a preview has none of it). */
export type ViewFacts = Omit<ViewRow, 'content' | 'mediaIds' | 'number'> & {
  number: number | null;
};

export interface ViewContext {
  settings: CommunitySettings;
  media: ReadonlyMap<string, CommunityMedia>;
  /** Polls ended early, by post */
  endedPolls: ReadonlySet<string>;
  now: Date;
}

const iso = (at: Date | null): string | null => at?.toISOString() ?? null;

const publicLink = (raw: string): PublicLink | null => {
  if (!raw) return null;
  // Its real address is the contact detail, so only where it goes is shown
  if (isContactLink(raw)) return { url: null, site: isWhatsAppLink(raw) ? 'WhatsApp' : 'Contact' };
  const url = webUrl(raw);
  return url ? { url: url.href, site: siteOf(url) } : null;
};

/** A link that's only worth showing when it opens. */
const openLink = (raw: string): PublicLink | null => {
  const link = publicLink(raw);
  return link?.url ? link : null;
};

const ready = (m: CommunityMedia | undefined): m is CommunityMedia => m?.status === 'READY';

/**
 * A post as visitors get it. `reveal` is for Show contact alone: it's the
 * caller's job to check that the post is open and the tap is allowed.
 */
export function publicPost(
  content: CommunityContent,
  facts: ViewFacts,
  ctx: ViewContext,
  opts: { reveal?: boolean } = {}
): PublicPost {
  const { settings, media, now } = ctx;
  const closed = isClosed(facts, now);
  // A closed post gives nothing out, whatever Settings says
  const open = !closed && (opts.reveal === true || !settings.safety.oneTapContact);
  const shown = open ? content : maskContent(content);
  const chips = (html: string) => (closed ? html.split(HIDDEN_HTML).join(HIDDEN_TEXT) : html);
  const rich = (html: string) => linkHashtags(chips(html));

  const typed = closed ? [] : typedContacts(content);
  const contacts = closed ? [] : content.contacts.map(cleanContact);
  const call =
    contacts.some((c) => c.phone) ||
    typed.some((f) => f.kind === 'PHONE' && !isWhatsAppLink(f.text));
  const whatsapp = contacts.some((c) => c.whatsapp) || typed.some((f) => isWhatsAppLink(f.text));
  const email = contacts.some((c) => c.email) || typed.some((f) => f.kind === 'EMAIL');

  const logo = settings.publisher.logoId ? media.get(settings.publisher.logoId) : undefined;

  return {
    id: facts.id,
    number: facts.number,
    slug: facts.slug,
    type: content.type,
    title: headlineOf(shown),
    showTitle: content.type === 'REQUIREMENT' || Boolean(content.headline),
    // Not from the shown HTML: its chips' words ("Show contact") would be in it
    excerpt: shorten(open ? textOf(content.body) : maskText(textOf(content.body)), 240),
    publisher: shown.publisher
      ? namedPublisher(shown.publisher)
      : defaultPublisher(settings, ready(logo) ? mediaView(logo).url : null),
    body: rich(shown.body),
    background: showsBackground(content) ? content.background : null,
    labels: shown.labels,
    hashtags: addedHashtags(content),
    place: shown.place,
    media: publicMedia(shown, media),
    files: publicFiles(shown, media),
    poll: shown.poll && {
      question: shown.poll.question,
      options: shown.poll.options.map((o) => ({ key: o.key, text: o.text })),
      multiple: shown.poll.multiple,
      results: shown.poll.results,
      closesAt: shown.poll.closesAt,
      closed:
        closed ||
        ctx.endedPolls.has(facts.id) ||
        (shown.poll.closesAt !== null && new Date(shown.poll.closesAt) <= now),
    },
    video: shown.video ? videoLink(shown.video) : null,
    link: publicLinkCard(shown, media),
    button: closed || !content.button ? null : button(content, shown, open),
    requirement: shown.requirement
      ? publicRequirement(shown.requirement, content.requirement, { closed, open, rich, now })
      : null,
    contact: call || whatsapp || email ? { call, whatsapp, email, people: contacts.length } : null,
    contacts: open && contacts.length > 0 ? contacts.map(publicContact) : null,
    publishedAt: iso(facts.publishedAt),
    feedAt: iso(facts.feedAt),
    repostedAt: iso(facts.repostedAt),
    editedAt: iso(facts.editedAt),
    endsAt: iso(facts.endsAt),
    closed,
    pinned: facts.pinnedAt !== null,
  };
}

const publicContact = (c: PublicContact): PublicContact => ({
  name: c.name,
  title: c.title,
  phone: c.phone,
  whatsapp: c.whatsapp,
  email: c.email,
  bestTime: c.bestTime,
});

function button(
  content: CommunityContent,
  shown: CommunityContent,
  open: boolean
): PublicPost['button'] {
  if (!content.button || !shown.button) return null;
  const { url } = content.button;
  const link = open && isContactLink(url) ? openable(url) : publicLink(url);
  return link ? { text: shown.button.text, ...link } : null;
}

/** A contact link once it may be shown. */
const openable = (raw: string): PublicLink | null => {
  const url = webUrl(raw);
  return url ? { url: url.href, site: siteOf(url) } : null;
};

function publicMedia(
  shown: CommunityContent,
  media: ReadonlyMap<string, CommunityMedia>
): PublicMedia[] {
  return shown.media.flatMap((item): PublicMedia[] => {
    const row = media.get(item.id);
    if (!ready(row)) return [];
    const view = mediaView(row);
    if (!view.url) return [];
    const coverRow = item.coverId ? media.get(item.coverId) : undefined;
    const cover = ready(coverRow) ? mediaView(coverRow) : null;
    return [
      {
        id: view.id,
        kind: view.kind,
        url: view.url,
        sizes: view.sizes,
        still: view.still,
        width: view.width,
        height: view.height,
        durationMs: view.durationMs,
        mimeType: view.mimeType,
        blur: view.blur,
        alt: item.alt,
        caption: item.caption,
        cover: cover?.url ? { url: cover.url, sizes: cover.sizes } : null,
      },
    ];
  });
}

function publicFiles(
  shown: CommunityContent,
  media: ReadonlyMap<string, CommunityMedia>
): PublicFile[] {
  return shown.files.flatMap((item): PublicFile[] => {
    const row = media.get(item.id);
    if (!ready(row)) return [];
    const view = mediaView(row);
    if (!view.url) return [];
    return [
      {
        id: view.id,
        kind: view.kind,
        url: view.url,
        name: item.title || ownName(view.fileName) || 'File',
        mimeType: view.mimeType,
        size: view.size,
        pages: view.pages,
        durationMs: view.durationMs,
      },
    ];
  });
}

/**
 * A file's own name, unless there's a contact detail in it: one named after
 * someone's number usually has their name too.
 */
const ownName = (name: string | null): string => (name && maskText(name) === name ? name : '');

function publicLinkCard(
  shown: CommunityContent,
  media: ReadonlyMap<string, CommunityMedia>
): PublicPost['link'] {
  const link = shown.link ? openLink(shown.link.url) : null;
  if (!link?.url || !shown.link) return null;
  const row = shown.link.pictureId ? media.get(shown.link.pictureId) : undefined;
  const picture = ready(row) ? mediaView(row) : null;
  return {
    url: link.url,
    site: shown.link.site || link.site,
    title: shown.link.title || link.site,
    description: shown.link.description,
    picture: picture?.url
      ? { url: picture.url, width: picture.width, height: picture.height }
      : null,
  };
}

function publicRequirement(
  r: NonNullable<CommunityContent['requirement']>,
  full: CommunityContent['requirement'],
  opts: { closed: boolean; open: boolean; rich: (html: string) => string; now: Date }
): PublicRequirement {
  const { closed, rich, now } = opts;
  const applyUrl = full?.applyUrl ?? '';
  const apply =
    closed || !applyUrl
      ? null
      : opts.open && isContactLink(applyUrl)
        ? openable(applyUrl)
        : publicLink(applyUrl);
  const lastDay = r.walkIn.to ?? r.walkIn.from;
  return {
    company: r.companyHidden ? null : r.companyName || null,
    companyHidden: r.companyHidden,
    industry: r.industry,
    about: r.companyHidden ? '' : r.about,
    // A hidden company's website or About would name it
    website: r.companyHidden ? null : openLink(r.website),
    agency: r.agencyName,
    roles: r.roles.map((role) => publicRole(role, rich)),
    walkIn: r.walkIn.on
      ? {
          from: r.walkIn.from,
          to: r.walkIn.to,
          timeFrom: r.walkIn.timeFrom,
          timeTo: r.walkIn.timeTo,
          venue: r.walkIn.venue,
          mapUrl: closed ? null : (openLink(r.walkIn.mapUrl)?.url ?? null),
          documents: r.walkIn.documents,
          over: lastDay !== null && lastDay < indiaDay(now),
        }
      : null,
    interviewRounds: r.interviewRounds,
    interviewMode: r.interviewMode,
    apply,
    applyText: r.applyText,
    applyBy: r.applyBy,
    applyNote: closed ? '' : rich(r.applyNote),
    reference: r.reference,
  };
}

const publicRole = (role: CommunityRoleContent, rich: (html: string) => string): PublicRole => ({
  title: role.title,
  openings: role.openings,
  department: role.department || null,
  jobType: role.jobType,
  workMode: role.workMode,
  shift: role.shift,
  places: role.places.length === 0 && role.workMode === 'REMOTE' ? ['Remote'] : role.places,
  experience: experienceText(role),
  freshers: role.freshers,
  education: role.education,
  degrees: role.degrees,
  subjects: role.subjects,
  batches: role.batches,
  skills: role.skills,
  goodSkills: role.goodSkills,
  languages: role.languages,
  certificates: role.certificates,
  licence: role.licence,
  joining: role.joining,
  ageMin: role.ageMin,
  ageMax: role.ageMax,
  gender: role.gender,
  pay: payText(role),
  incentives: role.incentives,
  responsibilities: rich(role.responsibilities),
  requirements: rich(role.requirements),
  benefits: rich(role.benefits),
  benefitItems: role.benefitItems.map((b) => ({
    key: b.key,
    ...(b.label ? { label: b.label } : {}),
    ...(b.group ? { group: b.group } : {}),
    ...(b.note ? { note: b.note } : {}),
  })),
  travel: role.travel,
  accommodation: role.accommodation,
  bond: role.bond,
});

// ── Loading ───────────────────────────────────────────────────────────

/** The uploads some posts use (and the publisher's logo), and their ended polls. */
export async function viewContext(
  posts: ReadonlyArray<{ id: string | null; mediaIds: readonly string[] }>,
  settings: CommunitySettings,
  now: Date = new Date()
): Promise<ViewContext> {
  const mediaIds = new Set(posts.flatMap((p) => [...p.mediaIds]));
  if (settings.publisher.logoId) mediaIds.add(settings.publisher.logoId);
  const postIds = posts.map((p) => p.id).filter((id): id is string => id !== null);
  const [media, polls] = await Promise.all([
    mediaIds.size > 0
      ? prisma.communityMedia.findMany({
          where: { id: { in: [...mediaIds] }, deleteAfter: null },
        })
      : [],
    postIds.length > 0
      ? prisma.communityPoll.findMany({
          where: { postId: { in: postIds }, closedAt: { not: null } },
          select: { postId: true },
        })
      : [],
  ]);
  return {
    settings,
    media: new Map(media.map((m) => [m.id, m])),
    endedPolls: new Set(polls.map((p) => p.postId)),
    now,
  };
}

/** Saved posts as visitors get them, in the same order. */
export async function publicPosts(
  rows: ViewRow[],
  settings: CommunitySettings,
  opts: { reveal?: boolean; now?: Date } = {}
): Promise<PublicPost[]> {
  if (rows.length === 0) return [];
  const ctx = await viewContext(rows, settings, opts.now);
  return rows.map((row) => publicPost(readContent(row.content), row, ctx, opts));
}

/** A post that's still being written, as it would look: the editor's preview. */
export async function previewPost(
  content: CommunityContent,
  settings: CommunitySettings,
  facts: ViewFacts | null
): Promise<PublicPost> {
  const now = new Date();
  const ctx = await viewContext(
    [{ id: facts?.id ?? null, mediaIds: mediaIdsOf(content) }],
    settings,
    now
  );
  const base: ViewFacts = facts ?? {
    id: 'preview',
    number: null,
    slug: null,
    publishedAt: null,
    feedAt: null,
    repostedAt: null,
    editedAt: null,
    endsAt: null,
    closedAt: null,
    pinnedAt: null,
  };
  return publicPost(
    content,
    {
      ...base,
      publishedAt: base.publishedAt ?? now,
      feedAt: base.feedAt ?? now,
      // A post being written shows as open, whenever it's due to end
      ...(facts?.publishedAt ? {} : { endsAt: null, closedAt: null }),
    },
    ctx
  );
}
