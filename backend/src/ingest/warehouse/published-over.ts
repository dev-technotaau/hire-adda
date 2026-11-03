import { ExternalJobAction } from '@prisma/client';
import { prisma } from '../../config/prisma';

/**
 * The check a person published a record over
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A super-admin can restore a job the engine rejected or hid (one with no
 * description, say) and publish it by hand. A later run that fails the same
 * check must leave it up, as that person decided; a different check still
 * applies. The version history holds both facts: the engine's version names
 * the check in its note, and a person's publish has an actorId.
 */

/** What the engine had rejected or hidden the record for when a person published it, or null. */
export async function publishedOverCheck(linkId: string): Promise<string | null> {
  const published = await prisma.externalJobLinkVersion.findFirst({
    where: { linkId, action: ExternalJobAction.PUBLISHED, actorId: { not: null } },
    orderBy: { version: 'desc' },
    select: { version: true },
  });
  if (!published) return null;
  const decided = await prisma.externalJobLinkVersion.findFirst({
    where: {
      linkId,
      action: { in: [ExternalJobAction.REJECTED, ExternalJobAction.SUPPRESSED] },
      version: { lt: published.version },
      note: { not: null },
    },
    orderBy: { version: 'desc' },
    select: { note: true },
  });
  return decided?.note ?? null;
}
