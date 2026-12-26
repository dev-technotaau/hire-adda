import type { IntegritySeverity, Prisma } from '@prisma/client';
import type { IdentityMatch, MatchReason } from './company-identity.service';

/**
 * Companies that look like one company are ONE group (26 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every company used to be compared with every other of its name, one case a
 * pair: four sign-ups as one company made six cases, three of them
 * (and three notices) in the same second, and a fifth would have added four
 * more. Each company is now compared with its group's MAIN one only, the
 * verified one or else the oldest: one more company, one more case.
 *
 * Registration, company saves and the nightly sweep all use this file, so
 * they never disagree about which company the others are measured against.
 */

/** What puts companies in a group: whoever shares it with one shares it with all of them. */
const FAMILY: Partial<Record<MatchReason, string>> = {
  GSTIN: 'GSTIN',
  PAN: 'PAN',
  CIN: 'CIN',
  LLPIN: 'LLPIN',
  DOMAIN: 'DOMAIN',
  EMAIL_DOMAIN: 'DOMAIN',
  // "Kavi Pvt Ltd" and "Kavi India Services": one name, however it is written
  NAME_EXACT: 'NAME',
  NAME_LIKE: 'NAME',
};

interface Ranked {
  trusted: boolean;
  createdAt: Date;
}

/** Sorts a group's main company first: the verified one, else the oldest. */
export const mainFirst = (a: Ranked, b: Ranked): number =>
  Number(b.trusted) - Number(a.trusted) || a.createdAt.getTime() - b.createdAt.getTime();

export interface GroupedMatch extends IdentityMatch {
  /** Others of the same group left out: compared with this one, not with each other */
  others: number;
}

/**
 * The matches to open cases for: of each group, only its main company. Those
 * that share nothing groupable (a name like a verified company's) stay, each
 * on its own, and so do unclaimed pages, which are claimed or merged.
 */
export function againstMain(matches: IdentityMatch[]): GroupedMatch[] {
  const ranked = matches
    .filter((m) => !m.unclaimed)
    .sort((a, b) =>
      mainFirst(
        { trusted: a.verified, createdAt: a.company.createdAt },
        { trusted: b.verified, createdAt: b.company.createdAt }
      )
    );
  const groups = new Map<string, IdentityMatch[]>();
  for (const m of ranked) {
    for (const family of new Set(m.reasons.map((r) => FAMILY[r]))) {
      if (family) groups.set(family, [...(groups.get(family) ?? []), m]);
    }
  }
  return matches.flatMap((m) => {
    if (m.unclaimed) return [{ ...m, others: 0 }];
    let others = 0;
    const reasons = m.reasons.filter((r) => {
      const group = groups.get(FAMILY[r] ?? '');
      if (!group) return true;
      if (group[0] !== m) return false;
      others = Math.max(others, group.length - 1);
      return true;
    });
    return reasons.length ? [{ ...m, reasons, others }] : [];
  });
}

/**
 * A sign-up that never confirmed its email isn't a company yet: nobody can
 * sign in to it, so it is no one's duplicate, and a request to join its team
 * would reach no one. Often it is the same person, who mistyped the address
 * and signed up again a minute later.
 */
export function accountConfirmed(company: {
  userId: string | null;
  isVerified: boolean;
  user?: { isEmailVerified: boolean; lastLoginAt: Date | null } | null;
}): boolean {
  return (
    !company.userId ||
    company.isVerified ||
    Boolean(company.user?.isEmailVerified || company.user?.lastLoginAt)
  );
}

/** accountConfirmed, as a query. */
export const CONFIRMED_ACCOUNT = {
  OR: [
    { userId: null },
    { isVerified: true },
    { user: { isEmailVerified: true } },
    { user: { lastLoginAt: { not: null } } },
  ],
} satisfies Prisma.CompanyProfileWhereInput;

/**
 * Items that share a key, directly or through one another, together; the
 * groups and what is in them keep the order they came in.
 */
export function connected<T>(items: T[], keysOf: (item: T) => string[]): T[][] {
  const parent = items.map((_, i) => i);
  const rootOf = (i: number): number => {
    let at = i;
    while (parent[at] !== at) {
      parent[at] = parent[parent[at]];
      at = parent[at];
    }
    return at;
  };
  const firstWith = new Map<string, number>();
  items.forEach((item, i) => {
    for (const key of keysOf(item)) {
      const seen = firstWith.get(key);
      if (seen === undefined) {
        firstWith.set(key, i);
        continue;
      }
      const [a, b] = [rootOf(i), rootOf(seen)];
      parent[Math.max(a, b)] = Math.min(a, b);
    }
  });
  const groups = new Map<number, T[]>();
  items.forEach((item, i) => {
    const root = rootOf(i);
    const group = groups.get(root);
    if (group) group.push(item);
    else groups.set(root, [item]);
  });
  return [...groups.values()];
}

// ── Cases the system closes by itself ───────────────────────────────────

/**
 * Why the nightly sweep closed a case nobody had worked on (`resolution`).
 * What it closed, it opens again by itself if the reason comes back.
 */
export const SELF_CLOSED = {
  /** What they shared was changed or removed, or one of them is gone */
  NO_LONGER_MATCHES: 'NO_LONGER_MATCHES',
  /** Another case asks the same: about the same two, or each against their group's main one */
  COVERED: 'COVERED',
  /** The account behind one of them never confirmed its email */
  NEVER_CONFIRMED: 'NEVER_CONFIRMED',
} as const;
export type SelfClosed = keyof typeof SELF_CLOSED;

export const closedItself = (c: { resolution: string | null; decidedBy: string | null }): boolean =>
  !c.decidedBy && c.resolution !== null && c.resolution in SELF_CLOSED;

/** What the sweep can check again. A case with any other reason is a reviewer's to close. */
const CHECKABLE = new Set<string>([
  ...Object.keys(FAMILY),
  'NAME_SIMILAR',
  'NAME_CONTAINS',
  // Said by the owner about the match, not a reason for it
  'CONFIRMED_DIFFERENT',
  'SAYS_PAGE_IS_THEIRS',
]);

/** Whether an open case has run its course, and why. Null keeps it open. */
export function whyClose(c: {
  reasonCodes: string[];
  /** Both companies are still here, not deleted and not merged into another */
  bothHere: boolean;
  bothConfirmed: boolean;
  /** What they share today, of what counts: a legal number only, until both are confirmed */
  sharedNow: MatchReason[];
  /** Another open case is about the same two companies */
  hasTwin: boolean;
  /** Another open case asks the same */
  covered: boolean;
}): SelfClosed | null {
  if (c.reasonCodes.some((code) => !CHECKABLE.has(code))) return null;
  if (!c.bothHere) return 'NO_LONGER_MATCHES';
  const gone = c.bothConfirmed ? 'NO_LONGER_MATCHES' : 'NEVER_CONFIRMED';
  if (!c.sharedNow.length) return gone;
  if (c.covered) return 'COVERED';
  // They share something, but nothing this case is about: its twin has it
  return c.hasTwin && !c.sharedNow.some((r) => c.reasonCodes.includes(r)) ? gone : null;
}

const SERIOUSNESS: Record<IntegritySeverity, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };

/**
 * Of two open cases about the same two companies, whether `a` is the one to
 * keep: the more serious, else the one that has all of the other's reasons,
 * else the older. Two with different reasons both stay.
 */
export function outranks(
  a: { id: string; severity: IntegritySeverity; reasonCodes: string[]; createdAt: Date },
  b: { id: string; severity: IntegritySeverity; reasonCodes: string[]; createdAt: Date }
): boolean {
  if (a.severity !== b.severity) return SERIOUSNESS[a.severity] > SERIOUSNESS[b.severity];
  const aHasAll = b.reasonCodes.every((r) => a.reasonCodes.includes(r));
  const bHasAll = a.reasonCodes.every((r) => b.reasonCodes.includes(r));
  if (aHasAll !== bHasAll) return aHasAll;
  if (!aHasAll) return false;
  const older = a.createdAt.getTime() - b.createdAt.getTime();
  return older !== 0 ? older < 0 : a.id < b.id;
}
