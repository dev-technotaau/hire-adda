'use client';

import { motion } from 'framer-motion';
import { Package } from 'lucide-react';
import PlanCard from '@/components/billing/PlanCard';
import { EMPLOYER_PRICING_SECTIONS } from '@/components/billing/PricingSections';
import { usePlans } from '@/hooks/use-plans';
import type { Plan } from '@/types/billing';

/**
 * "What Hire Adda Offers" — marketing section for the enhanced employer
 * auth (login/register) pages. Renders every employer plan card in a
 * responsive grid (never a carousel) with a staggered entrance cascade
 * and per-card hover lift (the lift comes from PlanCard itself).
 *
 * Light-mode only. For guests, PlanCard renders no current-plan badge,
 * so it's safe to mount on unauthenticated auth pages.
 */
export default function EmployerOfferings() {
  const { data: plans = [], isLoading } = usePlans();

  const employerCategories = new Set(EMPLOYER_PRICING_SECTIONS.map((s) => s.category));
  const employerPlans: Plan[] = plans
    .filter((p) => employerCategories.has(p.category))
    .sort((a, b) => a.displayOrder - b.displayOrder || a.basePricePaise - b.basePricePaise);

  return (
    <section id="offerings" className="bg-[var(--bg)] px-4 py-16 sm:py-20">
      <div className="mx-auto max-w-7xl">
        {/* ── Header ── */}
        <motion.div
          className="mx-auto max-w-2xl text-center"
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
        >
          <span className="bg-primary-light text-primary inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            Employer Plans
          </span>
          <h2 className="mt-4 text-3xl font-extrabold text-[var(--text)] sm:text-4xl">
            What Hire Adda Offers
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[var(--text-muted)]">
            Flexible plans for job posting, CV database access, assisted hiring and vendor connect —
            pick what fits your hiring.
          </p>
        </motion.div>

        {/* ── Plan grid ── */}
        {isLoading ? (
          <div className="mt-12 grid grid-cols-1 items-stretch gap-6 md:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-[420px] animate-pulse rounded-2xl border border-[var(--border)] bg-white"
              />
            ))}
          </div>
        ) : employerPlans.length === 0 ? null : (
          <div className="mt-12 grid grid-cols-1 items-stretch gap-6 md:grid-cols-2 lg:grid-cols-3">
            {employerPlans.map((plan, i) => (
              <motion.div
                key={plan.id}
                className="h-full"
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.4, delay: Math.min(i * 0.08, 0.4) }}
              >
                <PlanCard plan={plan} />
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
