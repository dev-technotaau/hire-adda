/**
 * plan-theme — the per-category accent tokens for every pricing / billing
 * plan surface (chips, accent bars, tick colours, background washes).
 *
 * Deliberately a PLAIN module (no `'use client'`) so Server Components can
 * call `getPlanTheme()` directly. The illustrations live in the sibling
 * `plan-visuals.tsx`, which must be a client module because it uses
 * `useId()` to namespace SVG gradient ids — a Server Component may render
 * `<PlanVisualBand />` as a component, but it can never CALL a function
 * exported from a client module, which is why these tokens live here.
 */

import type { PlanCategory } from '@/types/billing';

export interface PlanTheme {
  /** Tailwind gradient for a band / panel background wash. */
  wash: string;
  /** Blurred accent glow sitting behind an illustration. */
  glow: string;
  /** Accent bar / rule colour for this category. */
  bar: string;
  /** Soft accent surface (chips, tick tiles) for this category. */
  soft: string;
  /** Accent text colour for this category. */
  text: string;
}

/** Neutral slate theme — used for any category not in the map below, so a new
 *  backend PlanCategory can never break a pricing surface. */
const FALLBACK_THEME: PlanTheme = {
  wash: 'from-slate-100 to-white',
  glow: 'bg-slate-400/30',
  bar: 'bg-slate-500',
  soft: 'bg-slate-100',
  text: 'text-slate-700',
};

const PLAN_THEMES: Record<PlanCategory, PlanTheme> = {
  EMPLOYER_JOB_POST: {
    wash: 'from-blue-50 to-white',
    glow: 'bg-blue-400/35',
    bar: 'bg-blue-500',
    soft: 'bg-blue-50',
    text: 'text-blue-700',
  },
  EMPLOYER_CV_DATABASE: {
    wash: 'from-emerald-50 to-white',
    glow: 'bg-emerald-400/35',
    bar: 'bg-emerald-500',
    soft: 'bg-emerald-50',
    text: 'text-emerald-700',
  },
  EMPLOYER_ASSISTED_HIRING: {
    wash: 'from-amber-50 to-white',
    glow: 'bg-amber-400/35',
    bar: 'bg-amber-500',
    soft: 'bg-amber-50',
    text: 'text-amber-700',
  },
  CANDIDATE_PREMIUM: {
    wash: 'from-violet-50 to-white',
    glow: 'bg-violet-400/35',
    bar: 'bg-violet-500',
    soft: 'bg-violet-50',
    text: 'text-violet-700',
  },
  VENDOR_CONNECT: {
    wash: 'from-purple-50 to-white',
    glow: 'bg-purple-400/35',
    bar: 'bg-purple-500',
    soft: 'bg-purple-50',
    text: 'text-purple-700',
  },
  EMPLOYER_CV_ENTERPRISE_CUSTOM: {
    wash: 'from-indigo-50 to-white',
    glow: 'bg-indigo-400/35',
    bar: 'bg-indigo-500',
    soft: 'bg-indigo-50',
    text: 'text-indigo-700',
  },
};

/** Accent tokens for a plan category, with a safe neutral fallback. */
export function getPlanTheme(category: PlanCategory | string | undefined): PlanTheme {
  if (!category) return FALLBACK_THEME;
  return PLAN_THEMES[category as PlanCategory] ?? FALLBACK_THEME;
}
