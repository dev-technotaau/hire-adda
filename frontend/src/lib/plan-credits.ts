/**
 * The header's plan-and-credits menu (23 Nov 2026), as plain functions of the
 * entitlement snapshot: which credits to list and where they come from, each
 * plan's end or renewal, and what needs attention. Employers and candidates
 * share it (components/billing/PlanCreditsMenu.tsx).
 */
import type { EntitlementSnapshot, ResolvedEntitlement, ResourceUnit } from '@/types/entitlement';

/** An allocation this large stands for "unlimited" (an old seeding convention) */
export const UNLIMITED_THRESHOLD = 1_000_000;

/**
 * The credits the menu lists, in this order. Left out: seats (the Team page),
 * listing days (a duration) and applications (a per-job limit; the pool never
 * stops anyone applying, so "N left" would mislead).
 */
export const MENU_UNITS: readonly ResourceUnit[] = [
  'JOB_POST',
  'CV_UNLOCK',
  'SEARCH_RESULT',
  'VENDOR_LEAD',
  'MATCHED_PROFILE_EMAIL',
  'BOOST_DAYS',
];

export const CREDIT_LABELS: Partial<Record<ResourceUnit, string>> = {
  JOB_POST: 'Job posts',
  CV_UNLOCK: 'CV unlocks',
  SEARCH_RESULT: 'Search results',
  VENDOR_LEAD: 'Employer connects',
  MATCHED_PROFILE_EMAIL: 'Matched CVs',
  BOOST_DAYS: 'Profile boost days',
};

/** A plan feature that makes a credit unlimited: the row says so even without a pool */
const UNLIMITED_FEATURES: Partial<Record<ResourceUnit, string>> = {
  CV_UNLOCK: 'feature.cv_unlock_unlimited',
  SEARCH_RESULT: 'feature.search_unlimited',
};

/**
 * Credits worth a warning when they run low: the ones spent on hiring work.
 * A used-up boost or matched-CV allowance is no emergency.
 */
export const WATCHED_UNITS: readonly ResourceUnit[] = [
  'JOB_POST',
  'CV_UNLOCK',
  'SEARCH_RESULT',
  'VENDOR_LEAD',
];

/** A plan's end, within this many days, is worth a warning (unless it renews) */
export const ENDING_SOON_DAYS = 3;

const DAY_MS = 86_400_000;

export interface CreditSource {
  planName: string;
  /** Left from this plan */
  remaining: number;
  validUntil: string;
}

export interface CreditRow {
  unit: ResourceUnit;
  label: string;
  unlimited: boolean;
  total: number;
  used: number;
  remaining: number;
  /** The plans it comes from that still have some, soonest ending (spent first) first */
  sources: CreditSource[];
}

export type CreditLevel = 'ok' | 'low' | 'out';

/** One of each, for "Only 1 job post left" */
const CREDIT_SINGULAR: Partial<Record<ResourceUnit, string>> = {
  JOB_POST: 'job post',
  CV_UNLOCK: 'CV unlock',
  SEARCH_RESULT: 'search result',
  VENDOR_LEAD: 'employer connect',
  MATCHED_PROFILE_EMAIL: 'matched CV',
  BOOST_DAYS: 'profile boost day',
};

/** The credit's name for a count, in a sentence: "job post" for 1, "job posts" otherwise */
export function creditNoun(unit: ResourceUnit, n: number): string {
  // "Job posts" → "job posts"; "CV unlocks" keeps its capitals
  const plural = (CREDIT_LABELS[unit] ?? unit).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
  return n === 1 ? (CREDIT_SINGULAR[unit] ?? plural) : plural;
}

/**
 * Used up, running low (a fifth or less, at least one, once some were used),
 * or fine. An allowance nobody has touched isn't running low, even a single one.
 */
export function creditLevel(
  row: Pick<CreditRow, 'unlimited' | 'total' | 'remaining'>,
): CreditLevel {
  if (row.unlimited || row.total <= 0) return 'ok';
  if (row.remaining <= 0) return 'out';
  if (row.remaining >= row.total) return 'ok';
  return row.remaining <= Math.max(1, Math.floor(row.total * 0.2)) ? 'low' : 'ok';
}

/** The credits the company (or candidate) holds, in the menu's order */
export function creditRows(snap: EntitlementSnapshot): CreditRow[] {
  const rows: CreditRow[] = [];
  for (const unit of MENU_UNITS) {
    const pool = snap.resources[unit];
    const featureKey = UNLIMITED_FEATURES[unit];
    const unlimitedByFeature = Boolean(featureKey && snap.features[featureKey]);
    if (!pool && !unlimitedByFeature) continue;
    const total = pool?.totalAllocated ?? 0;
    // A pool granted nothing (a plan listing the unit at 0) isn't a credit to show
    if (!unlimitedByFeature && total <= 0) continue;
    const unlimited = unlimitedByFeature || total >= UNLIMITED_THRESHOLD;
    const sources: CreditSource[] = snap.entitlements
      .flatMap((ent) =>
        ent.resources
          .filter((r) => r.unit === unit && r.remaining > 0)
          .map((r) => ({
            planName: ent.planName,
            remaining: r.remaining,
            validUntil: ent.validUntil,
          })),
      )
      .sort((a, b) => new Date(a.validUntil).getTime() - new Date(b.validUntil).getTime());
    rows.push({
      unit,
      label: CREDIT_LABELS[unit] ?? unit,
      unlimited,
      total,
      used: pool?.totalConsumed ?? 0,
      remaining: Math.max(0, pool?.totalRemaining ?? 0),
      sources,
    });
  }
  return rows;
}

/**
 * The plan to name on the button: an ACTIVE one before one in grace or
 * paused, then the one ending last (in practice the main subscription).
 */
export function pickPrimaryEntitlement(
  entitlements: ResolvedEntitlement[],
): ResolvedEntitlement | null {
  if (entitlements.length === 0) return null;
  const active = entitlements.filter((e) => e.status === 'ACTIVE');
  const pool = active.length > 0 ? active : entitlements;
  return [...pool].sort(
    (a, b) => new Date(b.validUntil).getTime() - new Date(a.validUntil).getTime(),
  )[0];
}

/**
 * Candidate Premium bought again while it runs: the new days start when the
 * running ones end (backend services/plan-days.ts), so it is one plan that
 * ends when the last of them does. That one, or null when none follows.
 */
export function followedBy(
  ent: ResolvedEntitlement,
  held: readonly ResolvedEntitlement[],
): ResolvedEntitlement | null {
  if (ent.planCategory !== 'CANDIDATE_PREMIUM') return null;
  const ends = (e: ResolvedEntitlement) => new Date(e.validUntil).getTime();
  return held.reduce<ResolvedEntitlement | null>(
    (last, e) => (e.planId === ent.planId && ends(e) > ends(last ?? ent) ? e : last),
    null,
  );
}

export interface PlanLine {
  id: string;
  name: string;
  validUntil: string;
  /** It renews on its own (a subscription), so its end is no warning */
  renews: boolean;
  /** Whole days left, at least 0 */
  daysLeft: number;
  free: boolean;
  /** Ends within ENDING_SOON_DAYS and doesn't renew */
  endingSoon: boolean;
}

/** Each plan held, soonest ending first; days bought after a plan's own are its end, not a second plan */
export function planLines(snap: EntitlementSnapshot, now: number): PlanLine[] {
  return snap.entitlements
    .filter((ent) => !followedBy(ent, snap.entitlements))
    .sort((a, b) => new Date(a.validUntil).getTime() - new Date(b.validUntil).getTime())
    .map((ent) => {
      const daysLeft = Math.max(0, Math.ceil((new Date(ent.validUntil).getTime() - now) / DAY_MS));
      const renews = Boolean(ent.autoRenew) && !ent.cancelledAt;
      return {
        id: ent.id,
        name: ent.planName,
        validUntil: ent.validUntil,
        renews,
        daysLeft,
        free: ent.planPricePaise === 0,
        endingSoon: !renews && daysLeft <= ENDING_SOON_DAYS,
      };
    });
}

export type AttentionTone = 'danger' | 'warning';
export type AttentionKind = 'renewal' | 'expired' | 'ending' | 'credit';

export interface AttentionItem {
  kind: AttentionKind;
  tone: AttentionTone;
  text: string;
}

/**
 * What needs attention, most urgent first: a failed renewal, a plan that has
 * ended, plans ending soon (not renewing), then watched credits that are used
 * up or running low. Empty when all is well.
 */
export function attentionItems(args: {
  hasFailingRenewal: boolean;
  plans: PlanLine[];
  rows: CreditRow[];
  /** Earliest end among the plans (snapshot.nextExpiryAt) */
  nextExpiryAt: string | null;
  now: number;
}): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (args.hasFailingRenewal) {
    items.push({
      kind: 'renewal',
      tone: 'danger',
      text: 'A renewal payment failed. Update your payment method to keep your plan.',
    });
  }
  // The snapshot holds plans still running; one can end between refreshes
  if (args.nextExpiryAt && new Date(args.nextExpiryAt).getTime() <= args.now) {
    items.push({ kind: 'expired', tone: 'danger', text: 'A plan has ended.' });
  }
  for (const plan of args.plans) {
    if (!plan.endingSoon || plan.daysLeft <= 0) continue;
    items.push({
      kind: 'ending',
      tone: 'warning',
      text: `${plan.name} ends in ${plan.daysLeft} day${plan.daysLeft === 1 ? '' : 's'}.`,
    });
  }
  for (const row of args.rows) {
    if (!WATCHED_UNITS.includes(row.unit)) continue;
    const level = creditLevel(row);
    if (level === 'ok') continue;
    items.push({
      kind: 'credit',
      tone: 'warning',
      text:
        level === 'out'
          ? `No ${creditNoun(row.unit, 0)} left.`
          : `Only ${row.remaining} ${creditNoun(row.unit, row.remaining)} left.`,
    });
  }
  return items;
}

/** The button's dot: red for a danger, amber for a warning, green otherwise */
export function overallLevel(items: AttentionItem[]): 'ok' | AttentionTone {
  if (items.some((i) => i.tone === 'danger')) return 'danger';
  return items.length > 0 ? 'warning' : 'ok';
}
