import type { CommunityPublisher, CommunityPublisherKind } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { decodeEntities } from '../ingest/pipeline/text';
import { isUniqueViolation } from '../utils/prisma-errors';
import { cutText } from '../utils/savable';
import { diffChanges } from '../audit/diff';
import { assertMay, type Actor } from './access';
import { communityAudit } from './audit';
import { maskText } from './contact-text';
import { CONTENT_LIMITS } from './content';
import { imitatesUs, namedPublisher, type PublisherView } from './publisher';
import { getSettings } from './settings';
import { nameKey } from './text';

/**
 * Publishers staff saved to use again (PLAN.md 6.8). A post keeps its own
 * copy of who it's from, so changing or removing a saved one never changes a
 * post. The default publisher is in Settings, not here.
 */

const MAX_SAVED = 500;

const plain = (max: number) =>
  z.string().transform((v) => cutText(decodeEntities(v).replace(/\s+/g, ' ').trim(), max));

export const publisherInput = z.object({
  name: plain(CONTENT_LIMITS.publisher).pipe(z.string().min(2, 'Write the publisher’s name')),
  line: plain(CONTENT_LIMITS.publisherLine).default(''),
  kind: z.enum(['PERSON', 'COMPANY'] satisfies CommunityPublisherKind[]).default('PERSON'),
});

export type PublisherInput = z.infer<typeof publisherInput>;

export interface SavedPublisher extends PublisherView {
  id: string;
  useCount: number;
  lastUsedAt: string | null;
}

const toSaved = (p: CommunityPublisher): SavedPublisher => ({
  id: p.id,
  ...namedPublisher(p),
  useCount: p.useCount,
  lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
});

/** Every saved publisher, the most recently used first. */
export async function listPublishers(): Promise<SavedPublisher[]> {
  const rows = await prisma.communityPublisher.findMany({
    orderBy: [{ lastUsedAt: { sort: 'desc', nulls: 'last' } }, { name: 'asc' }],
    take: MAX_SAVED,
  });
  return rows.map(toSaved);
}

const taken = (name: string) =>
  new AppError(`“${name}” is already saved.`, 409, 'COMMUNITY_PUBLISHER_EXISTS');

const gone = () =>
  new AppError('This publisher isn’t saved any more.', 404, 'COMMUNITY_PUBLISHER_NOT_FOUND');

/** A saved publisher, as the audit log has it */
const forLog = (p: CommunityPublisher) => ({
  name: maskText(p.name),
  line: p.line && maskText(p.line),
  kind: p.kind,
});

/** Save a new publisher, or change a saved one. */
export async function savePublisher(
  input: PublisherInput,
  actor: Actor,
  id: string | null = null
): Promise<SavedPublisher> {
  assertMay(actor, 'community.publishers.manage');
  const settings = await getSettings();
  if (imitatesUs(input.name, settings.publisher.name)) {
    throw new AppError(
      `“${input.name}” could be mistaken for ${settings.publisher.name}, so it can’t be used.`,
      400,
      'COMMUNITY_PUBLISHER_NAME'
    );
  }
  const key = nameKey(input.name);
  if (!key) {
    throw new AppError('Use a name with letters in it.', 400, 'COMMUNITY_PUBLISHER_NAME');
  }
  const data = { name: input.name, nameKey: key, line: input.line || null, kind: input.kind };
  const before = id ? await prisma.communityPublisher.findUnique({ where: { id } }) : null;
  if (id && !before) throw gone();
  if (!id && (await prisma.communityPublisher.count()) >= MAX_SAVED) {
    throw new AppError(
      `You can save up to ${MAX_SAVED} publishers. Remove one first.`,
      400,
      'COMMUNITY_PUBLISHERS_FULL'
    );
  }
  try {
    const saved = id
      ? await prisma.communityPublisher.update({ where: { id }, data })
      : await prisma.communityPublisher.create({ data: { ...data, createdById: actor.id } });
    await communityAudit('COMMUNITY_PUBLISHER_SAVED', {
      actor,
      entity: 'CommunityPublisher',
      entityId: saved.id,
      details: { name: forLog(saved).name, added: !id },
      changes: before ? diffChanges(forLog(before), forLog(saved)) : null,
    });
    return toSaved(saved);
  } catch (err) {
    if (isUniqueViolation(err, 'nameKey')) throw taken(input.name);
    throw err;
  }
}

export async function deletePublisher(id: string, actor: Actor): Promise<void> {
  assertMay(actor, 'community.publishers.manage');
  const before = await prisma.communityPublisher.findUnique({ where: { id } });
  if (!before) throw gone();
  await prisma.communityPublisher.deleteMany({ where: { id } });
  await communityAudit('COMMUNITY_PUBLISHER_DELETED', {
    actor,
    entity: 'CommunityPublisher',
    entityId: id,
    details: { name: forLog(before).name },
  });
}

/** A post by this publisher was published: it moves up the list, if it's on it. */
export async function notePublisherUse(name: string, now: Date): Promise<void> {
  try {
    await prisma.communityPublisher.updateMany({
      where: { nameKey: nameKey(name) },
      data: { useCount: { increment: 1 }, lastUsedAt: now },
    });
  } catch (err) {
    logger.warn('Community feed: a publisher’s use was not counted', {
      err: err instanceof Error ? err.message : err,
    });
  }
}
