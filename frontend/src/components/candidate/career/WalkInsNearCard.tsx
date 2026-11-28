'use client';

/**
 * "Walk-in drives near you" on the candidate's dashboard (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md H1): drives not yet over,
 * nearest first, with the date, time and venue; past drives drop off. A drive
 * whose date and place are only in its description says so. Nothing near:
 * said plainly, not an empty list.
 */

import Link from 'next/link';
import { ArrowRight, CalendarDays, Clock, MapPin } from 'lucide-react';
import Card from '@/components/ui/Card';
import { ROUTES } from '@/constants/routes';
import type { StageInsights } from '@/types/stage-insights';
import { profileLinkFor } from './ProfileStrength';

type WalkIns = NonNullable<StageInsights['walkIns']>;

/** "3 Dec", "1–5 Dec", "30 Dec – 2 Jan" (dates are stored as UTC days) */
export function walkInDates(start: string | null, end: string | null): string | null {
  if (!start) return null;
  const fmt = (iso: string, withMonth = true) =>
    new Date(iso).toLocaleDateString('en-IN', {
      day: 'numeric',
      ...(withMonth ? { month: 'short' } : {}),
      timeZone: 'UTC',
    });
  if (!end || end.slice(0, 10) === start.slice(0, 10)) return fmt(start);
  const a = new Date(start);
  const b = new Date(end);
  return a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear()
    ? `${fmt(start, false)}–${fmt(end)}`
    : `${fmt(start)} – ${fmt(end)}`;
}

/** The job search with the same drives (walk-ins not yet over, near them or in their city) */
export function walkInsSearchHref(w: WalkIns): string {
  const p = new URLSearchParams({ walkInUpcoming: 'true' });
  if (w.near) {
    p.set('latitude', String(w.near.latitude));
    p.set('longitude', String(w.near.longitude));
    p.set('radiusKm', String(w.near.km));
    p.set('sortBy', 'distance');
  } else if (w.city) {
    p.set('location', w.city);
  }
  return `${ROUTES.CANDIDATE.JOBS}?${p.toString()}`;
}

export default function WalkInsNearCard({ insights }: { insights: StageInsights }) {
  if (insights.enabled?.walkIns === false) return null;
  const w = insights.walkIns;
  if (!w) {
    return (
      <Card>
        <h3 className="font-semibold text-[var(--text)]">Walk-in drives near you</h3>
        <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
          <Link
            href={profileLinkFor({ section: 'personal' })}
            className="text-primary font-medium hover:underline"
          >
            Add your city
          </Link>{' '}
          to see walk-in interviews near you.
        </p>
      </Card>
    );
  }
  const where = w.near ? `within ${w.near.km} km` : w.city ? `in ${w.city}` : 'near you';
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-[var(--text)]">Walk-in drives near you</h3>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            {w.list.length === 0
              ? `No walk-in drives ${where} right now.`
              : `Drives not yet over, ${where}, nearest first.`}
          </p>
        </div>
        {w.list.length > 0 && (
          <Link
            href={walkInsSearchHref(w)}
            className="text-primary inline-flex shrink-0 items-center gap-1 text-sm font-medium hover:underline"
          >
            See all <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>
      {w.list.length > 0 && (
        <ul className="mt-3 divide-y divide-[var(--border)]">
          {w.list.map((d) => {
            const dates = walkInDates(d.startDate, d.endDate);
            return (
              <li key={d.id} className="py-2.5">
                <Link
                  href={ROUTES.CANDIDATE.JOB_DETAIL(d.id)}
                  className="hover:text-primary block truncate text-sm font-medium text-[var(--text)]"
                >
                  {d.title}
                </Link>
                <p className="truncate text-xs text-[var(--text-muted)]">
                  {d.companyName ?? 'Confidential'}
                  {d.distanceKm !== null ? ` · ${d.distanceKm} km away` : ` · ${d.location}`}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                    {dates ?? 'Date in the description'}
                  </span>
                  {d.time && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {d.time}
                    </span>
                  )}
                  {d.venue && (
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{d.venue}</span>
                    </span>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
