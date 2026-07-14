'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Sparkles, ArrowRight } from 'lucide-react';
import Button from '@/components/ui/Button';
import { type PublicJobCardData } from '@/components/job-search/PublicJobCard';
import HomeJobCard from '@/components/home/HomeJobCard';
import { publicJobsService } from '@/services/public-jobs.service';
import SectionBackdrop from '@/components/home/SectionBackdrop';

const LIMIT = 6;

/**
 * LatestJobsSection — a live glimpse of real open roles on the homepage,
 * pulled from the public jobs API (guest-safe). Renders HomeJobCard (the
 * homepage-tuned card that reuses PublicJobCard's exact auth-gate logic) so
 * the cards are authentic and every gated action bounces guests through the
 * auth gate. Hides itself when empty.
 */
export default function LatestJobsSection() {
  const { data, isLoading } = useQuery({
    queryKey: ['public-jobs-latest', LIMIT],
    queryFn: () => publicJobsService.search({ limit: LIMIT }),
    staleTime: 5 * 60 * 1000,
  });

  const jobs = data?.items ?? [];
  if (!isLoading && jobs.length === 0) return null;

  return (
    <section className="relative overflow-hidden bg-[var(--bg-secondary)] px-4 py-16 sm:py-20">
      <SectionBackdrop variant="mesh" />
      <div className="relative mx-auto max-w-7xl">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <span className="bg-primary-light text-primary inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Live jobs
            </span>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-[var(--text)] sm:text-4xl">
              Fresh opportunities, updated daily
            </h2>
            <p className="mt-3 text-[var(--text-muted)]">
              A glimpse of the roles companies are hiring for right now.
            </p>
          </div>
          <Link href="/jobs" className="group hidden sm:block">
            <Button
              variant="outline"
              className="hover:border-primary hover:text-primary transition-colors hover:bg-white hover:shadow-sm"
              rightIcon={
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              }
            >
              Browse all jobs
            </Button>
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {(isLoading ? Array.from({ length: LIMIT }) : jobs).map((raw, i) => {
            const job = raw as PublicJobCardData | undefined;
            if (!job) {
              return (
                <div
                  key={`s-${i}`}
                  className="h-64 animate-pulse rounded-2xl border border-[var(--border)] bg-white"
                />
              );
            }
            return (
              <motion.div
                key={job.id}
                className="h-full"
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.4, delay: Math.min(i * 0.08, 0.4) }}
              >
                <HomeJobCard job={job} isGuest />
              </motion.div>
            );
          })}
        </div>

        <div className="mt-8 sm:hidden">
          <Link href="/jobs">
            <Button
              variant="outline"
              fullWidth
              className="hover:border-primary hover:text-primary hover:bg-white"
              rightIcon={<ArrowRight className="h-4 w-4" />}
            >
              Browse all jobs
            </Button>
          </Link>
        </div>
      </div>
    </section>
  );
}
