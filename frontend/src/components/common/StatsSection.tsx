'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { API } from '@/constants/api';
import {
  PUBLIC_COUNT_FIELDS,
  publicCountText,
  readPublicCounts,
  type PublicCounts,
} from '@/lib/public-count-text';

/**
 * The site's counts: live jobs, companies, and the cities and job roles with
 * open jobs (About's "Our Impact in Numbers").
 *
 * The page reads them on the server and passes them in (`counts`), so they're
 * in its HTML for search engines and AI agents as well as people. Until 8 Dec
 * 2026 this fetched them only in the browser and the HTML said "0+". Only a
 * count the server couldn't read is fetched here; until it arrives, or if it
 * can't be read either, that count shows a dash, never 0.
 */
export default function StatsSection({
  variant = 'inline',
  counts = null,
}: {
  variant?: 'inline' | 'card';
  /** As the server read them (lib/public-counts.ts); null when it couldn't */
  counts?: PublicCounts | null;
}) {
  const [fetched, setFetched] = useState<PublicCounts | null>(null);
  const missing = PUBLIC_COUNT_FIELDS.some((field) => counts?.[field] === undefined);

  useEffect(() => {
    if (!missing) return;
    let current = true;
    api
      .get(API.PUBLIC_STATS)
      .then((res) => {
        if (current) setFetched(readPublicCounts(res.data?.data));
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [missing]);

  // The server's counts first; the browser's only fill the gaps
  const shown: PublicCounts = {};
  for (const field of PUBLIC_COUNT_FIELDS) shown[field] = counts?.[field] ?? fetched?.[field];

  const items = [
    { label: 'Active Jobs', value: publicCountText(shown.activeJobs), color: 'text-primary' },
    { label: 'Companies', value: publicCountText(shown.companies), color: 'text-secondary' },
    // Cities and job roles with open jobs, counted and refreshed like the two
    // above (GET /public/stats). They replaced candidates and applications
    // submitted on 13 Nov 2026.
    { label: 'Cities', value: publicCountText(shown.cities), color: 'text-accent' },
    { label: 'Job Roles', value: publicCountText(shown.roles), color: 'text-primary' },
  ];

  if (variant === 'card') {
    return (
      // Two cards a row on a phone: the gap, the padding and (below 360px) the
      // type come down so a figure like "9.3k+" and a label like
      // "Applications" fit inside a card a 280px screen leaves (58px before)
      <div className="grid grid-cols-2 gap-3 sm:gap-8 lg:grid-cols-4">
        {items.map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-[var(--border)] bg-white p-4 text-center sm:p-6"
          >
            <div className={`${stat.color} text-2xl font-bold min-[360px]:text-3xl sm:text-4xl`}>
              {stat.value}
            </div>
            <div className="mt-2 text-xs font-medium text-[var(--text-muted)] min-[360px]:text-sm">
              {stat.label}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-8 px-4 sm:gap-16">
      {items.map((stat) => (
        <div key={stat.label} className="text-center">
          <div className={`${stat.color} text-2xl font-bold sm:text-3xl`}>{stat.value}</div>
          <div className="mt-1 text-sm text-[var(--text-muted)]">{stat.label}</div>
        </div>
      ))}
    </div>
  );
}
