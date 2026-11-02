import { parseMultiValue } from './operator-parser';

/**
 * Several picks in one filter
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A sidebar's checkboxes send a filter's picks as one string. A job or company
 * holds one value of these fields (its work mode, its level, its type), so "all
 * of" two values could only ever find nothing: every pick means any of them,
 * whichever joiner it came with, and `!` means except (lib/operator-parser.ts).
 *
 * Free-text values can hold a comma ("Health, Wellness and Fitness"), so only
 * `|` joins those, and they match whole and in any case.
 */

type Clause = Record<string, unknown>;

/** More than any sidebar offers: a query stays small whatever an address holds. */
const MAX_PICKS = 50;

const textOf = (raw: unknown): string => {
  if (Array.isArray(raw)) return raw.filter((v) => typeof v === 'string').join('|');
  return typeof raw === 'string' ? raw : '';
};

const capped = (values: string[]): string[] => [...new Set(values)].slice(0, MAX_PICKS);

/** The values of a filter with fixed values (an enum, a size band). */
export function picksOf(raw: unknown): { picked: string[]; except: string[] } {
  const { must, should, mustNot } = parseMultiValue(textOf(raw));
  return { picked: capped([...must, ...should]), except: capped(mustNot) };
}

/** The values of a free-text filter, which may hold commas. */
export function textPicksOf(raw: unknown): string[] {
  return capped(
    textOf(raw)
      .split('|')
      .map((value) => value.trim())
      .filter(Boolean)
  );
}

/** Search clauses for a filter with fixed values, on a keyword field. */
export function anyOfClauses(field: string, raw: unknown): { filter: Clause[]; mustNot: Clause[] } {
  const { picked, except } = picksOf(raw);
  return {
    filter: picked.length > 0 ? [{ terms: { [field]: picked } }] : [],
    mustNot: except.length > 0 ? [{ terms: { [field]: except } }] : [],
  };
}

/** A search clause for a free-text filter on a keyword field, or null with no picks. */
export function textAnyOfClause(field: string, raw: unknown): Clause | null {
  const values = textPicksOf(raw);
  if (values.length === 0) return null;
  return {
    bool: {
      should: values.map((value) => ({ term: { [field]: { value, case_insensitive: true } } })),
      minimum_should_match: 1,
    },
  };
}

/**
 * A database condition for an enum filter. Prisma throws on a value its enum
 * doesn't hold, so those are dropped: asking only for such a value matches nothing.
 */
export function enumCondition(
  raw: unknown,
  values: Record<string, string>
): { in?: string[]; notIn?: string[] } {
  const { picked, except } = picksOf(raw);
  const allowed = new Set(Object.values(values));
  return {
    ...(picked.length > 0 ? { in: picked.filter((v) => allowed.has(v)) } : {}),
    ...(except.length > 0 ? { notIn: except.filter((v) => allowed.has(v)) } : {}),
  };
}

/** Whether a string is one or more picks of these values and nothing else. */
export function isEnumPicks(raw: string, values: Record<string, string>): boolean {
  const { picked, except } = picksOf(raw);
  const allowed = new Set(Object.values(values));
  const all = [...picked, ...except];
  return all.length > 0 && all.every((v) => allowed.has(v));
}
