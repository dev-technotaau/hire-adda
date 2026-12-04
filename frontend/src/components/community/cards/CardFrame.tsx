'use client';

import { useId, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import {
  CARD_LOOKS,
  CARD_WORDS,
  cardStyle,
  type CardLook,
  type CardName,
} from '@/lib/community/card-looks';
import { cn } from '@/lib/utils';
import type { ArtProps } from './art';

/**
 * What all the feed's cards are made of (docs/community-feed/PLAN.md 5.10).
 * A card lays itself out by its own width, not the screen's: on a 1024 px
 * screen, the one between posts is only about 350 px wide.
 */

const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--card-focus)]';

export default function CardFrame({
  name,
  art: Art,
  label,
  title,
  onHide,
  children,
}: {
  name: CardName;
  art: (props: ArtProps) => ReactNode;
  /** A word or two above the title */
  label: string;
  title: string;
  /** Between posts, people can hide it. The rail's cards stay. */
  onHide?: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const look: CardLook = CARD_LOOKS[name];
  const [heading, text] = CARD_WORDS[look.dark ? 'dark' : 'light'];
  const style = {
    ...cardStyle(name),
    '--card-heading': heading,
    '--card-text': text,
    '--card-label': look.label,
    '--card-button': look.button[0],
    '--card-on-button': look.button[1],
    '--card-focus': look.dark ? '#ffffff' : look.label,
  } as CSSProperties;

  return (
    <section
      aria-labelledby={id}
      style={style}
      className="@container relative overflow-hidden rounded-2xl border shadow-sm"
    >
      {/* The narrowest cards do without the drawing, so their words have room */}
      <div
        className={cn(
          'grid gap-x-4 gap-y-3 p-4 @md:gap-x-6 @lg:p-5',
          onHide
            ? 'grid-cols-1 @xs:grid-cols-[auto_minmax(0,1fr)]'
            : 'grid-cols-[auto_minmax(0,1fr)]',
        )}
      >
        <div className={cn('self-center @md:row-span-2', onHide && 'hidden @xs:block')}>
          <Art className="h-16 w-20 @md:h-30 @md:w-36" />
        </div>
        <div className={cn('min-w-0 self-center @md:self-end', onHide && 'pr-9')}>
          <p className="text-xs font-semibold [overflow-wrap:anywhere] text-[var(--card-label)]">
            {label}
          </p>
          <h3
            id={id}
            className="mt-0.5 text-base leading-snug font-bold [overflow-wrap:anywhere] text-[var(--card-heading)] @lg:text-lg"
          >
            {title}
          </h3>
        </div>
        <div
          className={cn(
            'min-w-0 space-y-3 @md:col-span-1 @md:col-start-2 @md:self-start',
            onHide ? '@xs:col-span-2' : 'col-span-2',
          )}
        >
          {children}
        </div>
      </div>

      {onHide && (
        <Tooltip content="Hide this" className="absolute top-0 right-0">
          <button
            type="button"
            onClick={onHide}
            aria-label={`Hide “${title}”`}
            data-track-cta={`community_hide_${name}`}
            className={cn(
              'flex h-11 w-11 items-center justify-center rounded-full text-[var(--card-text)] focus-visible:-outline-offset-4',
              FOCUS,
            )}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </Tooltip>
      )}
    </section>
  );
}

export function CardText({ children }: { children: ReactNode }) {
  return (
    <p className="text-sm leading-relaxed [overflow-wrap:anywhere] text-[var(--card-text)]">
      {children}
    </p>
  );
}

/** A card's button and its other link, beside each other when there's room */
export function CardActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-stretch gap-x-5 gap-y-1 @md:flex-row @md:flex-wrap @md:items-center">
      {children}
    </div>
  );
}

const BUTTON = cn(
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--card-button)] px-5 py-2 text-center text-sm font-bold text-[var(--card-on-button)] shadow-sm transition-shadow hover:shadow-lg motion-reduce:transition-none',
  FOCUS,
);

/** Its main button. `track` names its clicks. */
export function CardButton({
  track,
  children,
  ...to
}: {
  track: string;
  children: ReactNode;
} & ({ href: string; outside?: boolean } | { onClick: () => void })) {
  if ('onClick' in to) {
    return (
      <button type="button" onClick={to.onClick} data-track-cta={track} className={BUTTON}>
        {children}
      </button>
    );
  }
  if (to.outside) {
    return (
      <a
        href={to.href}
        target="_blank"
        rel="noopener noreferrer"
        data-track-cta={track}
        className={BUTTON}
      >
        {children}
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    );
  }
  return (
    <Link href={to.href} data-track-cta={track} className={BUTTON}>
      {children}
    </Link>
  );
}

/** Its other link */
export function CardLink({
  href,
  track,
  children,
}: {
  href: string;
  track: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      data-track-cta={track}
      className={cn(
        'inline-flex min-h-11 items-center justify-center rounded-md text-sm font-semibold text-[var(--card-label)] underline-offset-4 hover:underline',
        FOCUS,
      )}
    >
      {children}
    </Link>
  );
}

/** One of a few choices, such as a filter: in place on the feed, or a link to it */
export function CardChoice({
  track,
  children,
  ...to
}: {
  track: string;
  children: ReactNode;
} & ({ href: string } | { onClick: () => void })) {
  const look = cn(
    'inline-flex min-h-11 max-w-full items-center rounded-full border border-[var(--card-label)] bg-white px-3.5 py-1 text-left text-sm leading-tight font-semibold [overflow-wrap:anywhere] text-[var(--card-label)] transition-shadow hover:shadow-md motion-reduce:transition-none sm:pointer-fine:min-h-9',
    FOCUS,
  );
  return 'onClick' in to ? (
    <button type="button" onClick={to.onClick} data-track-cta={track} className={look}>
      {children}
    </button>
  ) : (
    <Link href={to.href} data-track-cta={track} className={look}>
      {children}
    </Link>
  );
}
