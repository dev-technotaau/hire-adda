'use client';

/**
 * Job lists for the candidate's career stage (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md F1, E1, E5): a fresher's jobs
 * open to freshers for real (known experience from 0–1 year, or an
 * internship), an experienced candidate's jobs at their level, a returner's
 * jobs that welcome a career break. Each with its count, opening the job
 * search with the same filter, so the number is the list.
 */

import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  GraduationCap,
  Layers,
  RotateCcw,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import Card from '@/components/ui/Card';
import { ROUTES } from '@/constants/routes';
import type { StageInsights } from '@/types/stage-insights';

interface StageList {
  key: string;
  icon: LucideIcon;
  title: string;
  hint: string;
  count: number | null;
  href: string;
}

export function stageLists(insights: StageInsights): StageList[] {
  const jobs = ROUTES.CANDIDATE.JOBS;
  const lists: StageList[] = [];
  if (insights.stage === 'FRESHER') {
    lists.push({
      key: 'fresher',
      icon: GraduationCap,
      title: 'Jobs open to freshers',
      hint: 'Asking 0–1 year, and internships. Not jobs that only say "fresher" in a tag.',
      count: insights.counts.fresherFriendly,
      href: `${jobs}?fresherFriendly=true`,
    });
  } else {
    const years = Math.round(insights.years);
    lists.push({
      key: 'level',
      icon: Layers,
      title: 'Jobs at your level',
      hint: `Asking about ${years} year${years === 1 ? '' : 's'}, a year either side. Not jobs far above or below you.`,
      count: insights.counts.atLevel,
      href: `${jobs}?atMyLevel=true`,
    });
  }
  // H2: jobs that take their notice period (counted from their last working day when serving it)
  if (insights.counts.noticeMine !== null) {
    lists.push({
      key: 'notice',
      icon: CalendarClock,
      title: 'Jobs that take your notice period',
      hint: 'Jobs that state a notice period yours fits, or say it’s negotiable.',
      count: insights.counts.noticeMine,
      href: `${jobs}?noticeMine=true`,
    });
  }
  // H3: jobs open to their degree, field of study or batch
  if (insights.counts.openToMe !== null) {
    lists.push({
      key: 'open-to',
      icon: BadgeCheck,
      title: 'Jobs open to your degree or batch',
      hint: 'Jobs that name your degree, field of study or year of passing.',
      count: insights.counts.openToMe,
      href: `${jobs}?openToMe=true`,
    });
  }
  if (insights.detail === 'RETURNING') {
    lists.push({
      key: 'returners',
      icon: RotateCcw,
      title: 'Jobs that welcome a career break',
      hint: 'Returnships, and descriptions that say a break is welcome.',
      count: insights.counts.returners,
      href: `${jobs}?returners=true`,
    });
  }
  return lists;
}

export default function StageListsCard({ insights }: { insights: StageInsights }) {
  if (insights.enabled?.stageLists === false) return null;
  const lists = stageLists(insights);
  if (lists.length === 0) return null;
  return (
    <Card>
      <h3 className="font-semibold text-[var(--text)]">Jobs for your stage</h3>
      <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
        {insights.stage === 'FRESHER'
          ? 'Lists that leave out what a fresher can’t apply for.'
          : 'Lists that match your experience, not just your title.'}
      </p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {lists.map((list) => {
          const Icon = list.icon;
          return (
            <li key={list.key}>
              <Link
                href={list.href}
                className="group hover:border-primary/30 flex h-full cursor-pointer items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4 transition-all hover:shadow-sm"
              >
                <div className="bg-primary-light flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                  <Icon className="text-primary h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="group-hover:text-primary text-sm font-medium text-[var(--text)] transition-colors">
                    {list.title}
                    {list.count !== null && (
                      <span className="ml-1.5 text-xs font-normal text-[var(--text-muted)]">
                        {list.count.toLocaleString('en-IN')}
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{list.hint}</p>
                </div>
                <ArrowRight
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100"
                  aria-hidden="true"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
