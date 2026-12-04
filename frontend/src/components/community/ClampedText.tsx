'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { cn } from '@/lib/utils';
import PostText from './PostText';

/**
 * A post's text, where "Show more" opens the rest of a long one (docs/
 * community-feed/PLAN.md 5.4). The button sits over the end of the text, so
 * nothing moves when it appears.
 */
export default function ClampedText({
  html,
  clamp,
  inert,
  onShowContact,
  onLink,
  className,
}: {
  html: string;
  /** Its own page shows all of it */
  clamp: boolean;
  inert: boolean;
  onShowContact?: () => void;
  /** Someone opened a link in it */
  onLink: () => void;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const closed = clamp && !open;

  useEffect(() => {
    const el = box.current;
    if (!el || !closed) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 8);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    return () => observer.disconnect();
  }, [closed, html]);

  const onClick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('a[target="_blank"]')) onLink();
  };

  return (
    <div className={cn('relative', className)}>
      <div
        ref={box}
        onClick={onClick}
        // Someone using the Tab key got to a link below the cut
        onFocus={closed && long ? () => setOpen(true) : undefined}
        className={cn(closed && 'max-h-60 overflow-hidden')}
      >
        <PostText
          html={html}
          inert={inert}
          onShowContact={onShowContact}
          className="text-[15px] leading-relaxed"
        />
      </div>
      {closed && long && (
        <div className="absolute inset-x-0 bottom-0 flex justify-end bg-gradient-to-t from-white from-45% to-white/0 pt-12">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-expanded={false}
            className="text-primary focus-visible:ring-primary/50 inline-flex min-h-11 items-end rounded pb-0.5 pl-4 text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none sm:pointer-fine:min-h-8"
          >
            Show more
          </button>
        </div>
      )}
      {clamp && open && (
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            // Closing a long one could leave the reader far below it
            box.current?.scrollIntoView({ block: 'nearest' });
          }}
          aria-expanded
          className="text-primary focus-visible:ring-primary/50 inline-flex min-h-11 items-center rounded text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none sm:pointer-fine:min-h-8"
        >
          Show less
        </button>
      )}
    </div>
  );
}
