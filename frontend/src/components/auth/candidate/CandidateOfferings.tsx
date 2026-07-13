'use client';

import { motion } from 'framer-motion';
import { Search, FileText, Sparkles, Bell, Radar, ListChecks, type LucideIcon } from 'lucide-react';

type Feature = {
  icon: LucideIcon;
  title: string;
  description: string;
  badge?: string;
  highlight?: boolean;
};

const FEATURES: Feature[] = [
  {
    icon: Search,
    title: 'Search & Apply to Jobs',
    description:
      'Browse thousands of live jobs across India and apply to the right ones in a single click.',
  },
  {
    icon: FileText,
    title: 'AI Resume Builder',
    description:
      'Create a polished, ATS-friendly resume in minutes — completely free, no design skills needed.',
  },
  {
    icon: Sparkles,
    title: 'Premium Profile',
    description:
      'Get priority visibility to recruiters with a profile boost and premium perks that help you stand out.',
    badge: 'Premium',
    highlight: true,
  },
  {
    icon: Bell,
    title: 'Smart Job Alerts',
    description: 'Get notified the moment jobs matching your skills and preferences go live.',
  },
  {
    icon: Radar,
    title: 'Get Discovered',
    description: 'Let verified recruiters find your profile and reach out to you directly.',
  },
  {
    icon: ListChecks,
    title: 'Track Applications',
    description: 'Follow the status of every job you apply to, all in one organised place.',
  },
];

/**
 * "What Hire Adda Offers" — marketing section for the enhanced candidate
 * (job-seeker) auth (login/register) pages. Candidates have a single paid
 * plan, so instead of plan cards this renders a responsive grid of the
 * candidate services & features, with a staggered entrance cascade and a
 * per-card hover lift.
 *
 * Light-mode only. Designed as a sibling of the employer auth sections
 * (EmployerOfferings / EmployerHiringSimple).
 */
export default function CandidateOfferings() {
  return (
    <section id="candidate-offerings" className="bg-[var(--bg)] px-4 py-16 sm:py-20">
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
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            For job seekers
          </span>
          <h2 className="mt-4 text-3xl font-extrabold text-[var(--text)] sm:text-4xl">
            What Hire Adda Offers
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[var(--text-muted)]">
            Everything you need to find your next job faster — search and apply, build a standout
            resume, get discovered by recruiters and track it all in one place.
          </p>
        </motion.div>

        {/* ── Feature grid ── */}
        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, i) => {
            const Icon = feature.icon;
            return (
              <motion.div
                key={feature.title}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.45, delay: Math.min(i * 0.08, 0.4) }}
              >
                <article
                  className={`group hover:border-primary/40 relative flex h-full flex-col overflow-hidden rounded-2xl border bg-white p-6 shadow-sm transition-all duration-300 hover:-translate-y-1.5 hover:shadow-xl sm:p-7 ${
                    feature.highlight
                      ? 'border-primary/60 ring-primary/20 ring-1'
                      : 'border-[var(--border)]'
                  }`}
                >
                  {/* Top accent bar (reveals on hover) */}
                  <span
                    aria-hidden="true"
                    className="bg-primary absolute inset-x-0 top-0 h-1 origin-left scale-x-0 transition-transform duration-300 group-hover:scale-x-100"
                  />

                  <div className="bg-primary/10 text-primary flex h-12 w-12 items-center justify-center rounded-xl transition-transform duration-300 group-hover:scale-110">
                    <Icon className="h-6 w-6" />
                  </div>

                  <h3 className="mt-5 flex items-center gap-2 text-lg font-bold text-[var(--text)]">
                    {feature.title}
                    {feature.badge && (
                      <span className="bg-primary rounded-full px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                        {feature.badge}
                      </span>
                    )}
                  </h3>
                  <p className="mt-2 text-sm text-[var(--text-muted)]">{feature.description}</p>
                </article>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
