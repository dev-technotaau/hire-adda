'use client';

import { CalendarDays, CalendarPlus, Clock, FileText, MapPin, Navigation } from 'lucide-react';
import { buttonVariants } from '@/components/ui/Button';
import { countEvent } from '@/lib/community/api';
import {
  directionsUrl,
  postNumber,
  walkInCalendar,
  walkInDates,
  walkInTimes,
} from '@/lib/community/format';
import { postUrl } from '@/lib/community/share';
import type { CommunityPost, PostWalkIn } from '@/lib/community/types';
import { saveFile } from '@/lib/save-file';
import { cn } from '@/lib/utils';
import { useCommunityUi } from './CommunityUi';

/** A walk-in's dates, times and venue (docs/community-feed/PLAN.md 5.4, 5.7). */
export default function WalkInBox({ post, walkIn }: { post: CommunityPost; walkIn: PostWalkIn }) {
  const { inert } = useCommunityUi();
  const dates = walkInDates(walkIn);
  const times = walkInTimes(walkIn);
  const directions = directionsUrl(walkIn);
  const open = !post.closed && !walkIn.over;
  const button = cn(buttonVariants({ variant: 'outline' }), 'min-h-11 bg-white');

  const addToCalendar = () => {
    const url = postUrl(post);
    const file = url ? walkInCalendar(post, url) : null;
    if (!file) return;
    saveFile(
      new Blob([file], { type: 'text/calendar;charset=utf-8' }),
      `walk-in-${postNumber(post.number).toLowerCase()}.ics`,
    );
  };

  return (
    <div
      role="group"
      aria-label="Walk-in"
      className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-slate-900 sm:p-4"
    >
      <p className="flex items-start gap-2 font-semibold text-blue-950">
        <CalendarDays className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span>Walk-in{dates && `: ${dates}`}</span>
          {walkIn.over && (
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-800">
              Over
            </span>
          )}
        </span>
      </p>
      <div className="mt-2 space-y-1.5">
        {times && (
          <p className="flex items-start gap-2">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
            <span>
              <span className="sr-only">Time: </span>
              {times}
            </span>
          </p>
        )}
        {walkIn.venue && (
          <p className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
            <span dir="auto" className="min-w-0 [overflow-wrap:anywhere] whitespace-pre-line">
              <span className="sr-only">Venue: </span>
              {walkIn.venue}
            </span>
          </p>
        )}
        {walkIn.documents && (
          <p className="flex items-start gap-2">
            <FileText className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
            <span dir="auto" className="min-w-0 [overflow-wrap:anywhere] whitespace-pre-line">
              <span className="font-medium">Bring: </span>
              {walkIn.documents}
            </span>
          </p>
        )}
      </div>
      {open && (directions || walkIn.from) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {directions &&
            (inert ? (
              <span className={button}>
                <Navigation className="h-4 w-4 shrink-0" aria-hidden="true" /> Directions
              </span>
            ) : (
              <a
                href={directions}
                target="_blank"
                rel="nofollow ugc noopener noreferrer"
                onClick={() => countEvent(post.id, 'link')}
                className={button}
              >
                <Navigation className="h-4 w-4 shrink-0" aria-hidden="true" /> Directions
                <span className="sr-only">(opens a map in a new tab)</span>
              </a>
            ))}
          {walkIn.from && (
            <button
              type="button"
              onClick={inert ? undefined : addToCalendar}
              aria-disabled={inert || undefined}
              className={button}
            >
              <CalendarPlus className="h-4 w-4 shrink-0" aria-hidden="true" /> Add to calendar
            </button>
          )}
        </div>
      )}
    </div>
  );
}
