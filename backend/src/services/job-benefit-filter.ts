import { prisma } from '../config/prisma';
import { picksOf } from '../lib/filter-picks';
import { isBenefitKey, isJobBenefitKey } from './benefits-catalog';

/**
 * The job search's Benefits filter (28 Nov 2026, D6 and D12): the catalogue
 * keys a query picks ("pf,esi"; unknown ones dropped), and with `mineFor` the
 * signed-in candidate's own list added ("My benefits"). Nothing picked: no
 * filter.
 */
export async function benefitPicks(raw: unknown, mineFor?: string): Promise<string[] | undefined> {
  // The sidebar's picks, joined as its other filters are ("pf|esi", "pf,esi")
  const picks = new Set(picksOf(raw).picked.filter(isJobBenefitKey));
  if (mineFor) {
    const profile = await prisma.candidateProfile.findUnique({
      where: { userId: mineFor },
      select: { preferredBenefits: true },
    });
    for (const key of profile?.preferredBenefits ?? []) if (isJobBenefitKey(key)) picks.add(key);
  }
  return picks.size > 0 ? [...picks] : undefined;
}

/**
 * A Benefits filter's picks from a query string ("pf|esi", "pf,esi"): catalogue keys,
 * unknown ones dropped, at most 40. Jobs never filter by a work mode; the
 * company directory may (a company's work from home days are its own).
 */
export function benefitKeysFromQuery(
  raw: unknown,
  opts: { forJobs: boolean }
): string[] | undefined {
  if (typeof raw !== 'string') return undefined;
  const known = opts.forJobs ? isJobBenefitKey : isBenefitKey;
  const keys = picksOf(raw).picked.filter(known);
  return keys.length > 0 ? keys.slice(0, 40) : undefined;
}
