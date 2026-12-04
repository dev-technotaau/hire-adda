import type { Prisma } from '@prisma/client';
import { contactHash, contactValue } from './blocked';
import { HIDDEN_TEXT, isContactLink, maskHtml, maskText } from './contact-text';
import { contentSchema, mediaIdsOf, readContent, type CommunityContent } from './content';
import { editTexts } from './texts';

/**
 * A post's history: what it was each time it was saved (PLAN.md 7.3).
 * Saving by hand, publishing, updating and the bulk changes each add one;
 * saving while someone types doesn't. The last 50 are kept.
 */

export const KEEP_VERSIONS = 50;

export type VersionAction =
  | 'CREATED'
  | 'SAVED'
  | 'SCHEDULED'
  | 'PUBLISHED'
  | 'UPDATED'
  | 'RESTORED'
  | 'REOPENED'
  | 'PUBLISHER_CHANGED'
  | 'LABELS_CHANGED'
  | 'DETAILS_REMOVED';

/** The parts of a post, as its history names what changed */
const PARTS: Record<string, (c: CommunityContent) => unknown> = {
  headline: (c) => c.headline,
  text: (c) => c.body,
  background: (c) => c.background,
  publisher: (c) => c.publisher,
  labels: (c) => c.labels,
  hashtags: (c) => c.hashtags,
  place: (c) => c.place,
  media: (c) => c.media,
  files: (c) => c.files,
  poll: (c) => c.poll,
  video: (c) => c.video,
  link: (c) => c.link,
  button: (c) => c.button,
  contacts: (c) => [c.contacts, c.contactConsent],
  endDate: (c) => c.endsOn,
  pin: (c) => c.pin,
  source: (c) => c.source,
  notes: (c) => c.notes,
  company: (c) =>
    c.requirement && {
      name: c.requirement.companyName,
      hidden: c.requirement.companyHidden,
      industry: c.requirement.industry,
      about: c.requirement.about,
      website: c.requirement.website,
      agency: c.requirement.agencyName,
    },
  roles: (c) => c.requirement?.roles,
  walkIn: (c) => c.requirement?.walkIn,
  interview: (c) => c.requirement && [c.requirement.interviewRounds, c.requirement.interviewMode],
  apply: (c) =>
    c.requirement && {
      url: c.requirement.applyUrl,
      text: c.requirement.applyText,
      by: c.requirement.applyBy,
      note: c.requirement.applyNote,
      reference: c.requirement.reference,
    },
};

/** The parts that differ between two versions. */
export function changedParts(before: CommunityContent, after: CommunityContent): string[] {
  return Object.entries(PARTS)
    .filter(
      ([, read]) => JSON.stringify(read(before) ?? null) !== JSON.stringify(read(after) ?? null)
    )
    .map(([part]) => part);
}

/** The parts only staff see: changing them alone doesn't mark a live post "Edited" */
const STAFF_PARTS = new Set(['source', 'notes', 'pin']);

export const visiblyChanged = (parts: string[]): boolean =>
  parts.some((part) => !STAFF_PARTS.has(part));

/**
 * Add a version. A save that changed nothing since the last one adds none
 * (publishing and scheduling always do: they're what happened to it).
 */
export async function addVersion(
  tx: Prisma.TransactionClient,
  args: {
    postId: string;
    content: CommunityContent;
    action: VersionAction;
    actorId: string | null;
    now: Date;
  }
): Promise<void> {
  const last = await tx.communityPostVersion.findFirst({
    where: { postId: args.postId },
    orderBy: { number: 'desc' },
    select: { number: true, content: true },
  });
  const changed = last ? changedParts(readContent(last.content), args.content) : [];
  const always = args.action === 'PUBLISHED' || args.action === 'SCHEDULED';
  if (last && changed.length === 0 && !always) return;

  const number = (last?.number ?? 0) + 1;
  await tx.communityPostVersion.create({
    data: {
      postId: args.postId,
      number,
      content: args.content as unknown as Prisma.InputJsonValue,
      action: args.action,
      changed,
      mediaIds: mediaIdsOf(args.content),
      createdById: args.actorId,
      createdAt: args.now,
    },
  });
  if (number > KEEP_VERSIONS) {
    await tx.communityPostVersion.deleteMany({
      where: { postId: args.postId, number: { lte: number - KEEP_VERSIONS } },
    });
  }
}

/** In place of a contact detail removed for good */
const REMOVED = '(removed)';

/**
 * A post without some contact details (all of them when `only` is null):
 * taken out of its contacts, and out of every text and link in it, the
 * source and notes included.
 */
export function withoutContacts(
  content: CommunityContent,
  only: ReadonlySet<string> | null
): CommunityContent {
  const gone = (raw: string): boolean => {
    if (!raw) return false;
    if (!only) return true;
    const value = contactValue(raw);
    return value !== null && only.has(contactHash(value));
  };
  // In the texts, every detail goes, whichever were asked about: it can't be
  // told whose the others are, and a wrong guess would leave theirs up
  const plain = (text: string) => maskText(text).split(HIDDEN_TEXT).join(REMOVED);
  const cleaned = editTexts(content, {
    plain,
    html: (html) => maskHtml(html).replace(/<span data-contact-hidden="">[^<]*<\/span>/g, REMOVED),
    link: (url) => (isContactLink(url) ? '' : url),
  });
  return contentSchema.parse({
    ...cleaned,
    contacts: content.contacts
      .map((c) => ({
        name: plain(c.name),
        title: plain(c.title),
        phone: gone(c.phone) ? '' : c.phone,
        whatsapp: gone(c.whatsapp) ? '' : c.whatsapp,
        email: gone(c.email) ? '' : c.email,
        bestTime: plain(c.bestTime),
      }))
      .filter((c) => c.phone || c.whatsapp || c.email),
  });
}
