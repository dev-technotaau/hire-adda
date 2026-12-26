'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import dynamic from 'next/dynamic';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMotionOk } from '@/hooks/use-motion-ok';
import { canvasOf, capOf, IMAGE_SIZES, itemName, roomOf, VIDEO_CAP } from '@/lib/community/media';
import type { PostMedia } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import MediaItem, { LoadingCopy } from './MediaItem';

// Only needed once someone opens a photo
const MediaViewer = dynamic(() => import('./MediaViewer'), { ssr: false });

/**
 * A post's photos, GIFs and videos (docs/community-feed/PLAN.md 5.5): one on
 * its own, or several in a slider that can be swiped or moved with the
 * arrows, dots or keyboard. Each is shown whole on a canvas of its own shape,
 * whose space is kept from the start; moving to one of another shape, the
 * slider grows or shrinks to it.
 */
export default function MediaSlider({
  media,
  sizes = IMAGE_SIZES.full,
  eager = false,
  label = 'Photos and videos',
  rounded = false,
  heading,
}: {
  media: PostMedia[];
  sizes?: string;
  /** Load the first one straight away: it's at the top of the page */
  eager?: boolean;
  label?: string;
  rounded?: boolean;
  /** The post's heading: the alt of a photo staff gave no words (lib/image-alt.ts) */
  heading?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  /** Where an arrow, a dot or a key is taking it, until it gets there */
  const goingTo = useRef<number | null>(null);
  const [index, setIndex] = useState(0);
  const [viewing, setViewing] = useState<number | null>(null);
  const motionOk = useMotionOk();
  const count = media.length;
  const several = count > 1;
  // Posts can be edited while a page is open
  const current = Math.min(index, Math.max(0, count - 1));

  const goTo = useCallback(
    (to: number, smooth = true) => {
      const el = track.current;
      if (!el) return;
      const next = Math.max(0, Math.min(count - 1, to));
      goingTo.current = next;
      el.scrollTo({
        left: next * el.clientWidth,
        behavior: smooth && motionOk ? 'smooth' : 'auto',
      });
      setIndex(next);
    },
    [count, motionOk],
  );

  // Turning the phone changes the width: stay on the same one. Its height
  // changes with every shape, which mustn't stop a swipe half way
  useEffect(() => {
    const el = track.current;
    if (!el || !several) return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      el.scrollTo({ left: current * width, behavior: 'auto' });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [several, current]);

  const frame = useRef(0);
  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const el = track.current;
      if (!el || el.clientWidth === 0) return;
      const at = el.scrollLeft / el.clientWidth;
      if (goingTo.current !== null) {
        // The ones it slides past weren't chosen: the slider would change shape for each
        if (Math.abs(at - goingTo.current) > 0.02) return;
        goingTo.current = null;
      }
      setIndex(Math.round(at));
    });
  };
  /** A finger, the wheel or a trackpad takes over */
  const takeOver = () => {
    goingTo.current = null;
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const onKeyDown = (e: KeyboardEvent) => {
    // A video's own controls use these keys
    if ((e.target as HTMLElement).tagName === 'VIDEO') return;
    const to = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      Home: 0,
      End: count - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    goTo(to);
  };

  if (count === 0) return null;

  const shown = media[current];
  // Half way down the shortest one, so the arrows stay under the cursor as the
  // slider changes shape (a margin's % is of the width)
  const half = `${50 / Math.max(...media.map(roomOf))}%`;
  const arrowAt: CSSProperties = { marginTop: `min(${half}, calc(${VIDEO_CAP} / 2))` };
  const arrow =
    'absolute top-0 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white transition-opacity hover:bg-black/80 disabled:pointer-events-none disabled:opacity-0 sm:pointer-fine:h-9 sm:pointer-fine:w-9';

  return (
    <div
      role={several ? 'group' : undefined}
      aria-roledescription={several ? 'carousel' : undefined}
      aria-label={several ? label : undefined}
      onKeyDown={several ? onKeyDown : undefined}
      className="[--video-cap:200vh] @[32rem]:[--video-cap:min(80dvh,42rem)]"
    >
      <div
        className={cn(
          'relative w-full overflow-hidden transition-[aspect-ratio] duration-300 motion-reduce:transition-none',
          rounded && 'rounded-xl',
        )}
        style={{ aspectRatio: roomOf(shown), maxHeight: capOf(shown) }}
      >
        <div
          ref={track}
          onScroll={several ? onScroll : undefined}
          onPointerDown={several ? takeOver : undefined}
          onWheel={several ? takeOver : undefined}
          className={cn(
            'flex h-full w-full',
            several
              ? 'snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
              : 'overflow-hidden',
          )}
        >
          {media.map((item, i) => (
            <div
              key={item.id}
              className="h-full w-full shrink-0 snap-center snap-always overflow-clip"
              role={several ? 'group' : undefined}
              aria-roledescription={several ? 'slide' : undefined}
              aria-label={several ? itemName(item, i, count) : undefined}
              // Off-screen ones are out of the way of the keyboard and screen readers
              inert={several && i !== current}
            >
              <div className="relative mx-auto" style={canvasOf(item)}>
                <LoadingCopy media={item} />
                <div className="absolute inset-0">
                  <MediaItem
                    media={item}
                    index={i}
                    count={count}
                    heading={heading}
                    sizes={sizes}
                    eager={eager && i === 0}
                    active={i === current && viewing === null}
                    onOpen={item.kind === 'VIDEO' ? undefined : () => setViewing(i)}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {several && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-2 right-2 z-10 rounded-full bg-black/70 px-2 py-0.5 text-xs font-semibold text-white tabular-nums"
            >
              {current + 1}/{count}
            </span>
            <button
              type="button"
              onClick={() => goTo(current - 1)}
              disabled={current === 0}
              aria-label="Previous"
              className={cn(arrow, 'left-2')}
              style={arrowAt}
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => goTo(current + 1)}
              disabled={current === count - 1}
              aria-label="Next"
              className={cn(arrow, 'right-2')}
              style={arrowAt}
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {shown.caption && (
        <p
          dir="auto"
          className="px-4 pt-2 text-sm [overflow-wrap:anywhere] text-[var(--text-secondary)] @[40rem]:px-5"
        >
          {shown.caption}
        </p>
      )}

      {several && (
        <div className="flex flex-wrap justify-center px-4 pt-1">
          {media.map((item, i) => (
            <button
              key={item.id}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`Show ${itemName(item, i, count)}`}
              aria-current={i === current}
              className="flex h-8 w-6 items-center justify-center"
            >
              <span
                className={cn(
                  'h-2 rounded-full transition-all motion-reduce:transition-none',
                  i === current ? 'bg-primary w-4' : 'w-2 bg-slate-400',
                )}
              />
            </button>
          ))}
        </div>
      )}
      {several && (
        <p className="sr-only" aria-live="polite">
          {itemName(shown, current, count)}
        </p>
      )}

      {viewing !== null && (
        <MediaViewer
          media={media}
          heading={heading}
          start={viewing}
          onClose={(last) => {
            setViewing(null);
            // Closing it leaves the slider where the viewer was
            goTo(last, false);
          }}
        />
      )}
    </div>
  );
}
