/**
 * The skills and places most candidates have (the Analytics pages). One skill
 * or place however it is written: "SQL" and "sql", "Bangalore" and
 * "Bengaluru, Karnataka" were counted apart.
 */
import { prisma } from '../config/prisma';
import { placeName } from '../community/places';

const TOP = 20;

/** The commonest values, each under the spelling most people use */
export function commonest(lists: string[][], top = TOP): Array<{ name: string; count: number }> {
  const seen = new Map<string, { count: number; spellings: Map<string, number> }>();
  for (const list of lists) {
    // Someone who wrote one twice still counts once, as they first wrote it
    const own = new Map<string, string>();
    for (const value of list.map((v) => v.trim()).filter(Boolean)) {
      if (!own.has(value.toLowerCase())) own.set(value.toLowerCase(), value);
    }
    for (const [key, spelling] of own) {
      const entry = seen.get(key) ?? { count: 0, spellings: new Map<string, number>() };
      entry.count += 1;
      entry.spellings.set(spelling, (entry.spellings.get(spelling) ?? 0) + 1);
      seen.set(key, entry);
    }
  }
  return [...seen.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, top)
    .map(({ count, spellings }) => ({
      name: [...spellings].sort((a, b) => b[1] - a[1])[0][0],
      count,
    }));
}

export async function candidatesSkillsAndPlaces() {
  const profiles = await prisma.candidateProfile.findMany({
    select: { skills: true, currentLocation: true },
    orderBy: { updatedAt: 'desc' },
    take: 1000,
  });
  const places = profiles.map(({ currentLocation }) =>
    currentLocation ? [placeName(currentLocation) || currentLocation] : []
  );
  return {
    topSkills: commonest(profiles.map((p) => p.skills)).map(({ name, count }) => ({
      skill: name,
      count,
    })),
    topLocations: commonest(places).map(({ name, count }) => ({ location: name, count })),
  };
}
