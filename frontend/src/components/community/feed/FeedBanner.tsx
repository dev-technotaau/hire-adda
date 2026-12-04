'use client';

import { useId } from 'react';
import dynamic from 'next/dynamic';
import { useMediaQuery } from '@/hooks/use-media-query';
import { BANNER_BACKGROUND, BANNER_LINES, headingParts } from '@/lib/community/banner';
import type { CommunityPageSettings } from '@/lib/community/types';

/**
 * The top of the feed (docs/community-feed/PLAN.md 5.2): what it is, on a
 * panel as wide as the posts below, with a picture beside it where there's
 * room. The search, quick filters and numbers are above the posts (FeedSearch).
 */

const BannerScene = dynamic(() => import('./BannerScene'), { ssr: false });

/** Where there's room for the picture beside the words */
const ROOM = '(min-width: 768px) and (min-height: 501px)';

/** Fine lines that fan out as they cross the banner */
const LINES = Array.from(
  { length: 12 },
  (_, i) => `M-20 ${236 + i * 9} C260 ${322 - i * 5} 560 ${40 + i * 18} 1240 ${-150 + i * 42}`,
);

function Lines() {
  const id = useId();
  return (
    <svg
      viewBox="0 0 1216 300"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className="absolute inset-0 -z-10 h-full w-full"
    >
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1216" y2="0">
          <stop offset="0" stopColor={BANNER_LINES.colour} stopOpacity="0.02" />
          <stop offset="0.5" stopColor={BANNER_LINES.colour} stopOpacity={BANNER_LINES.strength} />
          <stop offset="1" stopColor={BANNER_LINES.colour} stopOpacity="0.04" />
        </linearGradient>
      </defs>
      {LINES.map((d) => (
        <path key={d} d={d} fill="none" stroke={`url(#${id})`} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

export default function FeedBanner({
  settings,
}: {
  settings: NonNullable<CommunityPageSettings['page']>;
}) {
  const roomy = useMediaQuery(ROOM);
  const [start, end] = headingParts(settings.heading);

  return (
    <section
      aria-labelledby="community-heading"
      className="under-public-header bg-gradient-to-b from-[var(--bg-secondary)] to-[var(--bg)] px-4 sm:px-6 lg:px-8"
    >
      <div
        className="relative isolate mx-auto max-w-7xl overflow-hidden rounded-3xl text-white shadow-[0_8px_24px_-16px_rgb(8_27_69/0.3)]"
        style={BANNER_BACKGROUND}
      >
        <Lines />
        {roomy && <BannerScene />}
        <div className="relative px-5 py-8 sm:px-10 sm:py-12 md:w-[54%] md:pr-6 lg:w-[48%] lg:pr-4 lg:pl-12 [@media(max-height:500px)]:w-auto [@media(max-height:500px)]:py-6">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold ring-1 ring-white/25 ring-inset">
            <span aria-hidden="true" className="relative flex h-2 w-2">
              <span className="absolute h-full w-full animate-ping rounded-full bg-emerald-400 motion-reduce:hidden" />
              <span className="relative h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            Community Feed
          </p>
          <h1
            id="community-heading"
            className="mt-4 text-3xl leading-[1.15] font-extrabold tracking-tight text-balance [overflow-wrap:anywhere] sm:text-4xl xl:text-[2.5rem]"
          >
            {start}{' '}
            {end && (
              <span className="bg-gradient-to-r from-amber-200 to-orange-400 bg-clip-text text-transparent forced-colors:text-[CanvasText]">
                {end}
              </span>
            )}
          </h1>
          <p
            data-speakable="true"
            className="hero-subtitle mt-4 max-w-lg text-base leading-relaxed [overflow-wrap:anywhere] text-blue-50 sm:text-lg"
          >
            {settings.intro}
          </p>
        </div>
        {/* White posts can touch the edge, and would fade into the white page */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-[rgb(8_27_69/0.18)] ring-inset"
        />
      </div>
    </section>
  );
}
