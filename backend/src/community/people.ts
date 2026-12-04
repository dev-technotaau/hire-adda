import { prisma } from '../config/prisma';

/**
 * The names of the staff who did things. Posts keep only their ids, so a
 * deleted account never takes its posts with it.
 */

export interface Person {
  id: string;
  name: string;
}

export const DELETED_ACCOUNT = 'Deleted account';

/** Look several up at once, as a function from id to person (null when there's no id). */
export async function namesOf(
  ids: ReadonlyArray<string | null | undefined>
): Promise<(id: string | null | undefined) => Person | null> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const users =
    wanted.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: wanted } },
          select: { id: true, firstName: true, lastName: true, email: true },
        })
      : [];
  const names = new Map(
    users.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email])
  );
  return (id) => (id ? { id, name: names.get(id) ?? DELETED_ACCOUNT } : null);
}
