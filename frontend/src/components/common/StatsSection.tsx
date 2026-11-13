'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { API } from '@/constants/api';

interface PublicStats {
  activeJobs: number;
  companies: number;
  /** Cities and towns with open jobs */
  cities: number;
  /** Job roles with open jobs */
  roles: number;
}

const fallbackStats: PublicStats = {
  activeJobs: 0,
  companies: 0,
  cities: 0,
  roles: 0,
};

function formatNumber(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '')}k+`;
  return `${n}+`;
}

export default function StatsSection({ variant = 'inline' }: { variant?: 'inline' | 'card' }) {
  const [stats, setStats] = useState<PublicStats>(fallbackStats);

  useEffect(() => {
    api
      .get(API.PUBLIC_STATS)
      // Over the defaults, so a count the answer lacks shows 0+, never "undefined+"
      .then((res) => setStats({ ...fallbackStats, ...(res.data?.data ?? {}) }))
      .catch(() => {});
  }, []);

  const items = [
    { label: 'Active Jobs', value: formatNumber(stats.activeJobs), color: 'text-primary' },
    { label: 'Companies', value: formatNumber(stats.companies), color: 'text-secondary' },
    // Cities and job roles with open jobs, counted and refreshed like the two
    // above (GET /public/stats). They replaced candidates and applications
    // submitted on 13 Nov 2026.
    { label: 'Cities', value: formatNumber(stats.cities), color: 'text-accent' },
    { label: 'Job Roles', value: formatNumber(stats.roles), color: 'text-primary' },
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
