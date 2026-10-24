import { JobSourceCategory } from '@prisma/client';

/**
 * Government notices get a second check before they go live (free-routes
 * §8): whoever entered a notice can't publish it. True when this person may
 * not publish the record.
 */
export function secondCheckBlocks(
  link: { decisions: unknown },
  sourceCategory: JobSourceCategory,
  actorId: string | null | undefined
): boolean {
  if (sourceCategory !== JobSourceCategory.GOVERNMENT || !actorId) return false;
  return (link.decisions as { enteredBy?: string } | null)?.enteredBy === actorId;
}
