'use client';

import Link from 'next/link';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, CircleCheckBig } from 'lucide-react';
import { useCommunityOn } from '@/components/community/CommunitySwitch';
import { buttonVariants } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import CommunityFeedArt from './CommunityFeedArt';

/**
 * The homepage's Community Feed section, above "Hire your way" (8 Dec 2026):
 * what the feed is, three things it lets people do, and the way in. Light
 * and calm: the owner chose it over a deep-blue first version they found too
 * busy and dark. Only while the feed is on (the root layout's
 * CommunitySwitch, D17): switched off, the feed shows a closed page, so
 * nothing leads there.
 *
 * Its words say only what the feed does (lib/community/faqs.ts). Nothing
 * promises a job.
 */

const POINTS = [
  'Call, WhatsApp or email recruiters without an account',
  'Walk-in interviews with dates and directions',
  'Filter by city, role, experience and pay',
] as const;

export default function CommunityFeedSection() {
  const on = useCommunityOn();
  const reduce = useReducedMotion();
  if (!on) return null;

  return (
    <section
      aria-labelledby="home-community-heading"
      className="bg-[var(--bg)] px-4 pt-14 sm:px-6 sm:pt-20 lg:px-8"
    >
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '-60px' }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        className="border-primary-100 from-primary-50 mx-auto grid max-w-7xl items-center gap-x-10 gap-y-10 overflow-hidden rounded-3xl border bg-gradient-to-br via-white to-white px-5 py-10 sm:px-10 sm:py-12 lg:grid-cols-2 lg:py-14 lg:pr-10 lg:pl-14"
      >
        <div className="min-w-0">
          <span className="bg-primary-light text-primary inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Community Feed
          </span>

          <h2
            id="home-community-heading"
            className="mt-4 text-3xl font-bold tracking-tight text-balance text-[var(--text)] sm:text-4xl"
          >
            Fresh openings and <span className="whitespace-nowrap">walk-ins,</span>{' '}
            <span className="text-primary">shared every day</span>
          </h2>
          <p className="mt-4 max-w-xl leading-relaxed text-[var(--text-secondary)] sm:text-lg">
            Hiring requirements from recruiters across India, gathered in one feed by the Hire Adda
            team. Every post is free to read.
          </p>

          <ul className="mt-6 space-y-2.5">
            {POINTS.map((point) => (
              <li
                key={point}
                className="flex items-start gap-2.5 text-[var(--text)] sm:text-[0.95rem]"
              >
                <CircleCheckBig
                  className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600"
                  aria-hidden="true"
                />
                {point}
              </li>
            ))}
          </ul>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/community"
              data-track-cta="home_community_feed"
              className={cn(
                buttonVariants({ variant: 'highlight', size: 'lg' }),
                'group w-full sm:w-auto',
              )}
            >
              Browse the feed
              <ArrowRight
                className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </Link>
            <Link
              href="/community?walkIn=any"
              data-track-cta="home_community_walkins"
              className={cn(
                buttonVariants({ variant: 'outline', size: 'lg' }),
                'w-full bg-white sm:w-auto',
              )}
            >
              See walk-ins
            </Link>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[24rem] sm:max-w-[30rem] lg:max-w-none">
          <CommunityFeedArt className="h-auto w-full" />
        </div>
      </motion.div>
    </section>
  );
}
