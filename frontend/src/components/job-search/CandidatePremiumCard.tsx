'use client';

/**
 * The right rail's Premium card on the public job and company listings
 * (12 Nov 2026), under the signup card. It shows the candidate plan from the
 * live catalogue (`/plans`, category CANDIDATE_PREMIUM: the highlighted one,
 * else the first), so its name, price, validity and features are always the
 * ones on sale, and links to the plan's pricing page.
 *
 * Shown to guests and to candidates who don't have it; nothing for
 * employers and staff, while a candidate's plans are loading, or when the
 * catalogue has no such plan. From `lg:` up, like the rest of the rail.
 */

import { useMemo } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Crown } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { useEntitlements } from '@/hooks/use-entitlements';
import { usePlans } from '@/hooks/use-plans';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';
import { formatPaise, type Plan } from '@/types/billing';
import { bestLonger, monthsLabel } from '@/lib/plan-terms';
import { SavingPill } from '@/components/billing/plan-terms/SavingBadge';
import { PremiumArt } from './cta/Illustrations';

/** What the candidate jobs page reads as "has Premium" too */
const PREMIUM_FEATURE = 'feature.candidate_top_visibility';

/** The features this small card leads with (20 Nov 2026), in order, when the plan has them */
const SIDEBAR_FEATURES = [
  'feature.candidate_match_coach',
  'feature.candidate_priority_alerts',
  'feature.candidate_top_visibility',
  'feature.candidate_verified_badge',
];

/** The plan to show: on sale, priced, not made to order; the highlighted one first */
export function featuredPlan(plans: Plan[] | undefined): Plan | null {
  const onSale = (plans ?? []).filter(
    (p) =>
      p.status === 'ACTIVE' &&
      p.category === 'CANDIDATE_PREMIUM' &&
      p.basePricePaise > 0 &&
      !p.isCustom &&
      !p.requiresQuote,
  );
  onSale.sort(
    (a, b) => Number(b.highlight) - Number(a.highlight) || a.displayOrder - b.displayOrder,
  );
  return onSale[0] ?? null;
}

/** What a small card says the plan includes: four that say the most, when it has them, else its first four */
export function leadingFeatures(plan: Plan): Plan['features'] {
  const included = plan.features
    .filter((f) => f.included)
    .sort((a, b) => a.displayOrder - b.displayOrder);
  const picked = SIDEBAR_FEATURES.map((key) => included.find((f) => f.key === key)).filter(
    (f): f is (typeof included)[number] => Boolean(f),
  );
  return [...picked, ...included.filter((f) => !picked.includes(f))].slice(0, 4);
}

/** "for 30 days" */
export const validityOf = (plan: Plan): string | null =>
  plan.validityDays ? `for ${plan.validityDays} ${plan.validityDays === 1 ? 'day' : 'days'}` : null;

export default function CandidatePremiumCard({ className }: { className?: string }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.user?.role);
  const { hasFeature, isLoading: loadingEntitlements } = useEntitlements();
  const { data: plans } = usePlans({ category: 'CANDIDATE_PREMIUM' });
  const plan = useMemo(() => featuredPlan(plans), [plans]);

  if (isAuthenticated && role !== 'CANDIDATE') return null;
  if (isAuthenticated && (loadingEntitlements || hasFeature(PREMIUM_FEATURE))) return null;
  if (!plan) return null;

  const features = leadingFeatures(plan);
  const validity = validityOf(plan);
  const longer = bestLonger(plan);

  return (
    <aside
      aria-label={`${plan.name} for job seekers`}
      className={cn(
        'via-primary-800 to-primary-700 relative hidden overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 p-5 text-white shadow-lg lg:block',
        className,
      )}
    >
      {/* A slow shine across the card, and a warm glow in its corner */}
      <div
        aria-hidden="true"
        className="animate-cta-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/10 to-transparent motion-reduce:hidden"
      />
      <div
        aria-hidden="true"
        className="bg-secondary/25 pointer-events-none absolute -top-12 -right-10 h-36 w-36 rounded-full blur-3xl"
      />

      <div className="relative">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="bg-secondary inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white shadow-sm">
              <Crown className="h-3 w-3" aria-hidden="true" />
              {plan.badgeText || 'Premium'}
            </span>
            <h3 className="mt-2 text-lg leading-snug font-bold">Stand out to recruiters</h3>
            <p className="mt-0.5 text-xs text-white/70">with {plan.name}</p>
          </div>
          <PremiumArt className="h-16 w-20 shrink-0" />
        </div>

        <p className="mt-4 flex flex-wrap items-baseline gap-x-1.5">
          <span className="text-3xl font-extrabold tracking-tight">
            {formatPaise(plan.basePricePaise, plan.currency)}
          </span>
          {validity && <span className="text-sm text-white/75">{validity}</span>}
        </p>
        {plan.gstInclusive && plan.gstRatePercent > 0 && (
          <p className="text-[11px] text-white/55">GST included</p>
        )}
        {longer && (
          // The same plan for longer, one tap from the card
          <Link
            href={`${ROUTES.BILLING.PRICING_CANDIDATE}?months=${longer.months}#candidate_premium`}
            className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-sm transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            data-track-cta="listing_premium_longer"
          >
            <span className="min-w-0 font-semibold">
              {monthsLabel(longer.months)} for {formatPaise(longer.pricePaise, plan.currency)}
            </span>
            <SavingPill percent={longer.savingPercent} />
          </Link>
        )}

        {features.length > 0 && (
          <ul className="mt-4 space-y-2">
            {features.map((f) => (
              <li key={f.key} className="flex items-start gap-2 text-sm text-white/90">
                <CheckCircle2
                  className="text-secondary mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span className="min-w-0">{f.label}</span>
              </li>
            ))}
          </ul>
        )}

        <Link
          href={`/pricing/${encodeURIComponent(plan.slug)}`}
          className="bg-secondary hover:bg-secondary-hover mt-5 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white shadow-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          data-track-cta="listing_premium_card"
        >
          Get {plan.name}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <Link
          href={ROUTES.BILLING.PRICING_CANDIDATE}
          className="mt-2.5 block rounded-md text-center text-xs font-medium text-white/75 hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-white"
          data-track-cta="listing_premium_compare"
        >
          See everything it includes
        </Link>
      </div>
    </aside>
  );
}
