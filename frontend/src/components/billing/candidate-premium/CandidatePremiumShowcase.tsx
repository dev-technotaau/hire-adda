'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { ArrowRight, Check, Crown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAnonymousProfile } from '@/hooks/use-anonymous-profile';
import { useMotionOk } from '@/hooks/use-motion-ok';
import { ROUTES } from '@/constants/routes';
import {
  CANDIDATE_PREMIUM_CODE,
  PREMIUM_CAPABILITIES,
  PREMIUM_COMPARISON_ID,
  type PremiumAccent,
  type PremiumCapability,
} from './catalog';
import { PREMIUM_ART } from './premium-art';
import PremiumOffer from '@/components/billing/plan-terms/PremiumOffer';

/**
 * CandidatePremiumShowcase (20 Nov 2026): every Candidate Premium capability
 * as a visual card, in the same language as the employer auth page's
 * "Teams & integrations" (auth/employer/EmployerTeamsIntegrations): a
 * hand-authored, accent-matched illustration on a gradient wash with a
 * blurred glow, lifting on hover with a top accent bar, stacked on phones,
 * wide rows while a card has the room, three across from `lg`. The
 * illustrations move a little only for people whose device allows motion.
 *
 * `mode` says where each card leads:
 *   - discover: the candidate pricing page's card (the auth pages)
 *   - buy: the checkout (the pricing and plan pages; each card is an anchor)
 *   - use: where a holder uses it (the order and plan pages, after buying).
 *     Only what's theirs, so no card leads nowhere: their career stage's
 *     toolkit, and the anonymous profile when Settings has its switch
 *
 * Light mode only, like the auth and pricing pages it sits on.
 */

type Mode = 'discover' | 'buy' | 'use';

const ACCENTS: Record<
  PremiumAccent,
  {
    wash: string;
    glow: string;
    bar: string;
    tile: string;
    text: string;
    check: string;
    chip: string;
    dot: string;
    hoverBorder: string;
  }
> = {
  violet: {
    wash: 'from-violet-50 via-purple-50/60 to-white',
    glow: 'bg-violet-400/35',
    bar: 'from-violet-500 to-purple-600',
    tile: 'from-violet-500 to-purple-600',
    text: 'text-violet-700',
    check: 'text-violet-600',
    chip: 'border-violet-100 bg-violet-50 text-violet-800',
    dot: 'bg-violet-500',
    hoverBorder: 'hover:border-violet-300',
  },
  emerald: {
    wash: 'from-emerald-50 via-teal-50/60 to-white',
    glow: 'bg-emerald-400/35',
    bar: 'from-emerald-500 to-teal-600',
    tile: 'from-emerald-500 to-teal-600',
    text: 'text-emerald-700',
    check: 'text-emerald-600',
    chip: 'border-emerald-100 bg-emerald-50 text-emerald-800',
    dot: 'bg-emerald-500',
    hoverBorder: 'hover:border-emerald-300',
  },
  amber: {
    wash: 'from-amber-50 via-orange-50/60 to-white',
    glow: 'bg-amber-400/35',
    bar: 'from-amber-500 to-orange-600',
    tile: 'from-amber-500 to-orange-600',
    text: 'text-amber-700',
    check: 'text-amber-600',
    chip: 'border-amber-100 bg-amber-50 text-amber-800',
    dot: 'bg-amber-500',
    hoverBorder: 'hover:border-amber-300',
  },
  blue: {
    wash: 'from-blue-50 via-sky-50/60 to-white',
    glow: 'bg-blue-400/35',
    bar: 'from-blue-500 to-blue-700',
    tile: 'from-blue-500 to-blue-700',
    text: 'text-blue-700',
    check: 'text-blue-600',
    chip: 'border-blue-100 bg-blue-50 text-blue-800',
    dot: 'bg-blue-500',
    hoverBorder: 'hover:border-blue-300',
  },
  indigo: {
    wash: 'from-indigo-50 via-violet-50/50 to-white',
    glow: 'bg-indigo-400/35',
    bar: 'from-indigo-500 to-indigo-700',
    tile: 'from-indigo-500 to-indigo-700',
    text: 'text-indigo-700',
    check: 'text-indigo-600',
    chip: 'border-indigo-100 bg-indigo-50 text-indigo-800',
    dot: 'bg-indigo-500',
    hoverBorder: 'hover:border-indigo-300',
  },
  sky: {
    wash: 'from-sky-50 via-cyan-50/60 to-white',
    glow: 'bg-sky-400/35',
    bar: 'from-sky-500 to-cyan-600',
    tile: 'from-sky-500 to-cyan-600',
    text: 'text-sky-700',
    check: 'text-sky-600',
    chip: 'border-sky-100 bg-sky-50 text-sky-800',
    dot: 'bg-sky-500',
    hoverBorder: 'hover:border-sky-300',
  },
  teal: {
    wash: 'from-teal-50 via-emerald-50/50 to-white',
    glow: 'bg-teal-400/35',
    bar: 'from-teal-500 to-teal-700',
    tile: 'from-teal-500 to-teal-700',
    text: 'text-teal-700',
    check: 'text-teal-600',
    chip: 'border-teal-100 bg-teal-50 text-teal-800',
    dot: 'bg-teal-500',
    hoverBorder: 'hover:border-teal-300',
  },
  fuchsia: {
    wash: 'from-fuchsia-50 via-pink-50/60 to-white',
    glow: 'bg-fuchsia-400/35',
    bar: 'from-fuchsia-500 to-pink-600',
    tile: 'from-fuchsia-500 to-pink-600',
    text: 'text-fuchsia-700',
    check: 'text-fuchsia-600',
    chip: 'border-fuchsia-100 bg-fuchsia-50 text-fuchsia-800',
    dot: 'bg-fuchsia-500',
    hoverBorder: 'hover:border-fuchsia-300',
  },
  rose: {
    wash: 'from-rose-50 via-pink-50/60 to-white',
    glow: 'bg-rose-400/35',
    bar: 'from-rose-500 to-rose-700',
    tile: 'from-rose-500 to-rose-700',
    text: 'text-rose-700',
    check: 'text-rose-600',
    chip: 'border-rose-100 bg-rose-50 text-rose-800',
    dot: 'bg-rose-500',
    hoverBorder: 'hover:border-rose-300',
  },
  // The career-stage features (27 Nov 2026)
  orange: {
    wash: 'from-orange-50 via-amber-50/60 to-white',
    glow: 'bg-orange-400/35',
    bar: 'from-orange-500 to-amber-600',
    tile: 'from-orange-500 to-amber-600',
    text: 'text-orange-700',
    check: 'text-orange-600',
    chip: 'border-orange-100 bg-orange-50 text-orange-800',
    dot: 'bg-orange-500',
    hoverBorder: 'hover:border-orange-300',
  },
  cyan: {
    wash: 'from-cyan-50 via-sky-50/60 to-white',
    glow: 'bg-cyan-400/35',
    bar: 'from-cyan-500 to-sky-600',
    tile: 'from-cyan-500 to-sky-600',
    text: 'text-cyan-700',
    check: 'text-cyan-600',
    chip: 'border-cyan-100 bg-cyan-50 text-cyan-800',
    dot: 'bg-cyan-500',
    hoverBorder: 'hover:border-cyan-300',
  },
  purple: {
    wash: 'from-purple-50 via-fuchsia-50/50 to-white',
    glow: 'bg-purple-400/35',
    bar: 'from-purple-500 to-fuchsia-600',
    tile: 'from-purple-500 to-fuchsia-600',
    text: 'text-purple-700',
    check: 'text-purple-600',
    chip: 'border-purple-100 bg-purple-50 text-purple-800',
    dot: 'bg-purple-500',
    hoverBorder: 'hover:border-purple-300',
  },
  lime: {
    wash: 'from-lime-50 via-green-50/60 to-white',
    glow: 'bg-lime-400/35',
    bar: 'from-lime-500 to-green-600',
    tile: 'from-lime-500 to-green-600',
    text: 'text-green-700',
    check: 'text-green-600',
    chip: 'border-lime-100 bg-lime-50 text-green-800',
    dot: 'bg-lime-500',
    hoverBorder: 'hover:border-lime-300',
  },
  slate: {
    wash: 'from-slate-100 via-slate-50/70 to-white',
    glow: 'bg-slate-400/35',
    bar: 'from-slate-600 to-slate-800',
    tile: 'from-slate-600 to-slate-800',
    text: 'text-slate-700',
    check: 'text-slate-600',
    chip: 'border-slate-200 bg-slate-50 text-slate-800',
    dot: 'bg-slate-600',
    hoverBorder: 'hover:border-slate-400',
  },
};

function hrefFor(capability: PremiumCapability, mode: Mode): string {
  if (mode === 'use') return capability.use.href;
  if (mode === 'buy') return `/billing/checkout/${encodeURIComponent(CANDIDATE_PREMIUM_CODE)}`;
  return `${ROUTES.BILLING.PRICING_CANDIDATE}#premium-${capability.id}`;
}

function ctaFor(capability: PremiumCapability, mode: Mode): string {
  if (mode === 'use') return capability.use.label;
  return mode === 'buy' ? 'Get Premium' : 'See it in Premium';
}

function CapabilityCard({
  capability,
  mode,
  animate,
  compact,
}: {
  capability: PremiumCapability;
  mode: Mode;
  animate: boolean;
  compact: boolean;
}) {
  const a = ACCENTS[capability.accent];
  const Art = PREMIUM_ART[capability.art];
  const Icon = capability.icon;
  return (
    <Link
      href={hrefFor(capability, mode)}
      // On the pricing page each card is a place to land on (`#premium-coach`)
      id={mode === 'buy' ? `premium-${capability.id}` : undefined}
      className={cn(
        'group relative flex h-full scroll-mt-28 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm transition-all duration-300 hover:-translate-y-2 hover:shadow-2xl',
        !compact && '@xl:flex-row',
        a.hoverBorder,
      )}
    >
      {/* Top accent bar — wipes in on hover */}
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-x-0 top-0 z-20 h-1 origin-left scale-x-0 bg-gradient-to-r transition-transform duration-300 group-hover:scale-x-100',
          a.bar,
        )}
      />

      {/* Visual band: above the text, or beside it when the card is wide */}
      <div
        className={cn(
          'relative shrink-0 overflow-hidden bg-gradient-to-br',
          compact ? 'h-36' : 'h-44 @xl:h-auto @xl:w-[46%]',
          a.wash,
        )}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 [background-image:radial-gradient(rgb(148_163_184/0.28)_1px,transparent_1px)] [background-size:16px_16px] opacity-70"
        />
        <div
          aria-hidden="true"
          className={cn(
            'absolute top-1/2 left-1/2 h-36 w-44 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-60 blur-2xl transition-all duration-500 group-hover:scale-125 group-hover:opacity-90',
            a.glow,
          )}
        />
        <span className="absolute top-3 left-3 z-10 inline-flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-[var(--text)] shadow-sm ring-1 ring-black/5 backdrop-blur-sm">
          <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', a.dot)} />
          <span className="truncate">{capability.tag}</span>
        </span>
        <div
          className={cn(
            'absolute inset-0 flex items-center justify-center px-4 pt-9 pb-3 transition-transform duration-500 ease-out group-hover:scale-105',
            !compact && '@xl:px-6 @xl:pt-10 @xl:pb-6',
          )}
        >
          <Art animate={animate} />
        </div>
        <div
          aria-hidden="true"
          className={cn(
            'absolute inset-x-0 bottom-0 h-12 bg-gradient-to-b from-transparent to-white',
            !compact && '@xl:hidden',
          )}
        />
        {!compact && (
          <div
            aria-hidden="true"
            className="absolute inset-y-0 right-0 hidden w-10 bg-gradient-to-r from-transparent to-white @xl:block"
          />
        )}
      </div>

      {/* Content */}
      <div
        className={cn(
          'relative flex min-w-0 flex-1 flex-col p-5 pt-3 sm:p-6 sm:pt-4',
          !compact && '@xl:p-7',
        )}
      >
        <div className="flex items-center gap-3">
          <span
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6',
              a.tile,
            )}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <h3 className="min-w-0 text-lg font-bold tracking-tight text-[var(--text)] sm:text-xl">
            {capability.title}
          </h3>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
          {capability.description}
        </p>
        {!compact && (
          <>
            <ul className="mt-4 space-y-2">
              {capability.points.map((point) => (
                <li
                  key={point}
                  className="flex items-start gap-2 text-sm text-[var(--text-secondary)]"
                >
                  <Check className={cn('mt-0.5 h-4 w-4 shrink-0', a.check)} aria-hidden="true" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {capability.chips.map((chip) => (
                <span
                  key={chip}
                  className={cn(
                    'inline-flex max-w-full items-center rounded-full border px-2.5 py-0.5 text-xs font-medium',
                    a.chip,
                  )}
                >
                  <span className="truncate">{chip}</span>
                </span>
              ))}
            </div>
          </>
        )}
        {/* CTA — pinned to the bottom so the cards line up */}
        <div className="mt-auto pt-5">
          <span
            className={cn(
              'flex items-center gap-1.5 border-t border-[var(--border)] pt-4 text-sm font-semibold transition-all duration-300 group-hover:gap-2.5',
              a.text,
            )}
          >
            {ctaFor(capability, mode)}
            <ArrowRight
              className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1"
              aria-hidden="true"
            />
          </span>
        </div>
      </div>
    </Link>
  );
}

const COPY: Record<Mode, { badge: string; title: string; subtitle: string }> = {
  discover: {
    badge: 'Candidate Premium',
    title: 'Get understood, not just matched',
    subtitle:
      'Premium shows you exactly how you fit every job and what would make you fit better, tells you first about the jobs that fit you best, and puts you ahead when recruiters look.',
  },
  buy: {
    badge: 'Everything in Premium',
    title: 'Everything Candidate Premium does for you',
    subtitle:
      'Fourteen ways Premium works for you, from the Match Coach on every job and toolkits for your career stage to a direct line to the people hiring.',
  },
  use: {
    badge: 'Your Premium',
    title: 'Your Premium is ready: start here',
    subtitle: 'Each feature is already on. Here is where to find it.',
  },
};

export default function CandidatePremiumShowcase({
  mode = 'discover',
  id = 'candidate-premium',
  title,
  subtitle,
  compact = false,
  className,
}: {
  mode?: Mode;
  /** The section's anchor */
  id?: string;
  title?: string;
  subtitle?: string;
  /** Smaller cards: the illustration and the description (the order and plan pages) */
  compact?: boolean;
  className?: string;
}) {
  const animate = useMotionOk();
  const copy = COPY[mode];
  // Asked for only in `use`. The cards for one career stage wait for it, so
  // none flashes by for the other; if we can't tell, they all show
  const { data: theirs, isLoading: theirsLoading } = useAnonymousProfile(mode === 'use');
  const capabilities = PREMIUM_CAPABILITIES.filter((c) => {
    if (mode !== 'use' || !c.stage) return true;
    if (!theirs) return !theirsLoading;
    if (c.art === 'anonymous') return theirs.showSwitch;
    return c.stage === (theirs.experienced ? 'EXPERIENCED' : 'FRESHER');
  });
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn(
        'relative scroll-mt-24 overflow-hidden bg-gradient-to-b from-[var(--bg)] to-[var(--bg-secondary)] px-4 py-16 sm:py-20',
        className,
      )}
    >
      {/* Backdrop: a dot grid fading out towards the edges, and a brand glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 [background-image:radial-gradient(rgb(148_163_184/0.22)_1px,transparent_1px)] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_40%,#000_30%,transparent_80%)] [background-size:22px_22px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-1/2 h-80 w-[min(56rem,100%)] -translate-x-1/2 rounded-full bg-violet-500/10 blur-3xl"
      />

      <div className="relative mx-auto max-w-7xl">
        <motion.div
          className="mx-auto max-w-2xl text-center"
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
        >
          <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-100 px-3 py-1 text-xs font-semibold text-violet-700">
            <Crown className="h-3.5 w-3.5" aria-hidden="true" />
            {copy.badge}
          </span>
          <h2
            id={`${id}-title`}
            className="mt-4 text-3xl font-extrabold text-[var(--text)] sm:text-4xl"
          >
            {title ?? copy.title}
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[var(--text-muted)]">
            {subtitle ?? copy.subtitle}
          </p>
        </motion.div>

        {/* What it costs, for one month or several (the sign-in and sign-up
            pages; the pricing pages have the plan's own card) */}
        {mode === 'discover' && (
          <PremiumOffer
            className="mt-10"
            hrefFor={(months) =>
              `${ROUTES.BILLING.PRICING_CANDIDATE}${months > 1 ? `?months=${months}` : ''}#candidate_premium`
            }
          />
        )}

        <div
          className={cn(
            'mt-12 grid grid-cols-1 gap-6',
            compact ? 'sm:grid-cols-2 lg:grid-cols-3' : 'lg:grid-cols-3',
          )}
        >
          {capabilities.map((capability, i) => (
            <motion.div
              key={capability.id}
              className="@container h-full"
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ duration: 0.45, delay: Math.min((i % 3) * 0.1, 0.3) }}
            >
              <CapabilityCard
                capability={capability}
                mode={mode}
                animate={animate}
                compact={compact}
              />
            </motion.div>
          ))}
        </div>

        {mode === 'discover' && (
          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href={`${ROUTES.BILLING.PRICING_CANDIDATE}#candidate_premium`}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-3 text-sm font-semibold text-white shadow-md transition-colors hover:bg-violet-700"
            >
              <Crown className="h-4 w-4" aria-hidden="true" /> See Candidate Premium
            </Link>
            <Link
              href={`${ROUTES.BILLING.PRICING_CANDIDATE}#${PREMIUM_COMPARISON_ID}`}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-violet-700 hover:underline"
            >
              Compare Free and Premium <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
