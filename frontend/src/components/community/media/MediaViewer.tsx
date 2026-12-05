'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
  type SetStateAction,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react';
import DialogShell from '@/components/ui/DialogShell';
import Tooltip from '@/components/ui/Tooltip';
import { useMotionOk } from '@/hooks/use-motion-ok';
import { IMAGE_SIZES, itemName, srcSetOf } from '@/lib/community/media';
import type { PostMedia } from '@/lib/community/types';
import { communityPhotoAlt } from '@/lib/image-alt';
import { cn } from '@/lib/utils';
import MediaItem from './MediaItem';

/**
 * A post's photos and videos full screen (docs/community-feed/PLAN.md 5.5).
 *
 * Swipe or use the arrows to move. To zoom in, pinch, double-tap, scroll, or
 * use the buttons or the + and − keys; drag to move around. Escape closes it,
 * and the page is where it was.
 */

const MIN = 1;
const MAX = 4;
const STEP = 1.5;
const DOUBLE_TAP_MS = 300;

interface View {
  scale: number;
  x: number;
  y: number;
}

const WHOLE: View = { scale: 1, x: 0, y: 0 };

/** Keep at least the edge of a zoomed photo in view. */
function kept(view: View, box: { width: number; height: number }): View {
  const scale = Math.max(MIN, Math.min(MAX, view.scale));
  const x = ((scale - 1) * box.width) / 2;
  const y = ((scale - 1) * box.height) / 2;
  return {
    scale,
    x: Math.max(-x, Math.min(x, view.x)),
    y: Math.max(-y, Math.min(y, view.y)),
  };
}

function ZoomPhoto({
  media,
  alt,
  view,
  onView,
}: {
  media: PostMedia;
  /** lib/image-alt.ts communityPhotoAlt */
  alt: string;
  view: View;
  onView: Dispatch<SetStateAction<View>>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef({ at: 0, x: 0, y: 0 });
  const moved = useRef(false);
  const zoomed = view.scale > 1;

  const change = useCallback(
    (make: (view: View) => View) => {
      const size = box.current?.getBoundingClientRect() ?? { width: 1, height: 1 };
      onView((old) => kept(make(old), size));
    },
    [onView],
  );

  /** Zoom towards a point, so what's under the finger or cursor stays there. */
  const zoomAt = useCallback(
    (by: number, clientX: number, clientY: number) => {
      const rect = box.current?.getBoundingClientRect();
      if (!rect) return;
      const px = clientX - rect.left - rect.width / 2;
      const py = clientY - rect.top - rect.height / 2;
      change((old) => {
        const scale = Math.max(MIN, Math.min(MAX, old.scale * by));
        const ratio = scale / old.scale;
        return { scale, x: px - (px - old.x) * ratio, y: py - (py - old.y) * ratio };
      });
    },
    [change],
  );

  // React's own wheel handler can't stop the page from scrolling
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = false;
    if (zoomed || pointers.current.size > 1) e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const before = pointers.current.get(e.pointerId);
    if (!before) return;
    const all = pointers.current;
    const now = { x: e.clientX, y: e.clientY };
    if (Math.hypot(now.x - before.x, now.y - before.y) > 3) moved.current = true;
    if (all.size === 2) {
      const other = [...all.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const was = Math.hypot(before.x - other.x, before.y - other.y);
        const is = Math.hypot(now.x - other.x, now.y - other.y);
        if (was > 0) zoomAt(is / was, (now.x + other.x) / 2, (now.y + other.y) / 2);
      }
    } else if (zoomed) {
      const [dx, dy] = [now.x - before.x, now.y - before.y];
      change((old) => ({ ...old, x: old.x + dx, y: old.y + dy }));
    }
    all.set(e.pointerId, now);
  };

  const onPointerEnd = (e: ReactPointerEvent) => {
    if (!pointers.current.delete(e.pointerId) || pointers.current.size > 0) return;
    if (moved.current || e.type === 'pointercancel') return;
    // A second tap in the same place zooms in, or back out
    const at = performance.now();
    const last = lastTap.current;
    const near = Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30;
    if (at - last.at < DOUBLE_TAP_MS && near) {
      lastTap.current = { at: 0, x: 0, y: 0 };
      if (zoomed) change(() => WHOLE);
      else zoomAt(2.5, e.clientX, e.clientY);
    } else {
      lastTap.current = { at, x: e.clientX, y: e.clientY };
    }
  };

  return (
    <div
      ref={box}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      className={cn(
        'flex h-full w-full items-center justify-center overflow-hidden select-none',
        zoomed ? 'cursor-grab touch-none active:cursor-grabbing' : 'cursor-zoom-in touch-pan-x',
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={media.url}
        srcSet={srcSetOf(media.sizes)}
        sizes={IMAGE_SIZES.screen}
        alt={alt}
        width={media.width ?? undefined}
        height={media.height ?? undefined}
        decoding="async"
        draggable={false}
        className="max-h-full max-w-full object-contain"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
      />
    </div>
  );
}

export default function MediaViewer({
  media,
  heading,
  start,
  onClose,
}: {
  media: PostMedia[];
  /** The post's heading, for the alt of a photo staff gave no words */
  heading?: string;
  start: number;
  /** With the one that was showing */
  onClose: (index: number) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(start);
  const [view, setView] = useState<View>(WHOLE);
  const motionOk = useMotionOk();
  const count = media.length;
  const item = media[index] ?? media[0];
  const canZoom = item?.kind === 'IMAGE' || item?.kind === 'PICTURE';
  const zoomed = view.scale > 1;

  // Open on the one that was tapped, without sliding past the others
  useLayoutEffect(() => {
    const el = track.current;
    if (el) el.scrollTo({ left: start * el.clientWidth, behavior: 'auto' });
  }, [start]);

  const goTo = useCallback(
    (to: number) => {
      const el = track.current;
      if (!el || to < 0 || to >= count) return;
      setView(WHOLE);
      setIndex(to);
      el.scrollTo({ left: to * el.clientWidth, behavior: motionOk ? 'smooth' : 'auto' });
    },
    [count, motionOk],
  );

  const zoomBy = useCallback((by: number) => {
    const el = track.current;
    const size = el ? { width: el.clientWidth, height: el.clientHeight } : { width: 1, height: 1 };
    setView((old) => kept({ scale: old.scale * by, x: old.x * by, y: old.y * by }, size));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName === 'VIDEO') return;
      if (e.key === 'ArrowLeft') goTo(index - 1);
      else if (e.key === 'ArrowRight') goTo(index + 1);
      else if (canZoom && (e.key === '+' || e.key === '=')) zoomBy(STEP);
      else if (canZoom && e.key === '-') zoomBy(1 / STEP);
      else if (canZoom && e.key === '0') setView(WHOLE);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goTo, index, canZoom, zoomBy]);

  // Turning the phone changes the width: stay on the same one, whole again
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      setView(WHOLE);
      el.scrollTo({ left: index * el.clientWidth, behavior: 'auto' });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [index]);

  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onScroll = () => {
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      const el = track.current;
      if (!el || el.clientWidth === 0) return;
      const now = Math.round(el.scrollLeft / el.clientWidth);
      if (now !== index) {
        setIndex(now);
        setView(WHOLE);
      }
    }, 80);
  };
  useEffect(() => () => clearTimeout(settle.current), []);

  if (!item) return null;
  const about = item.caption || item.alt;
  const button =
    'flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/30 hover:bg-white/15 disabled:opacity-40';

  return createPortal(
    <DialogShell
      onClose={() => onClose(index)}
      label={`${itemName(item, index, count)}, full screen`}
      className="fixed inset-0 z-[90] bg-black"
    >
      <div className="flex h-[100dvh] w-full flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-white">
        <div className="flex shrink-0 items-center justify-between gap-2 p-2">
          <p className="pl-2 text-sm font-semibold tabular-nums" aria-live="polite">
            <span className="sr-only">{itemName(item, index, count)}</span>
            <span aria-hidden="true">{count > 1 ? `${index + 1} of ${count}` : ''}</span>
          </p>
          <div className="flex items-center gap-2">
            {canZoom && (
              <>
                <Tooltip content="Zoom out" position="bottom">
                  <button
                    type="button"
                    onClick={() => zoomBy(1 / STEP)}
                    disabled={!zoomed}
                    aria-label="Zoom out"
                    className={button}
                  >
                    <ZoomOut className="h-5 w-5" aria-hidden="true" />
                  </button>
                </Tooltip>
                <Tooltip content="Zoom in" position="bottom">
                  <button
                    type="button"
                    onClick={() => zoomBy(STEP)}
                    disabled={view.scale >= MAX}
                    aria-label="Zoom in"
                    className={button}
                  >
                    <ZoomIn className="h-5 w-5" aria-hidden="true" />
                  </button>
                </Tooltip>
              </>
            )}
            <Tooltip content="Close" position="bottom">
              <button
                type="button"
                onClick={() => onClose(index)}
                aria-label="Close"
                className={button}
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
        </div>

        <div className="relative min-h-0 flex-1">
          <div
            ref={track}
            onScroll={onScroll}
            className={cn(
              'flex h-full w-full snap-x snap-mandatory overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
              // A zoomed photo moves instead of the slider
              zoomed ? 'overflow-hidden' : 'overflow-x-auto',
            )}
          >
            {media.map((m, i) => (
              <div
                key={m.id}
                className="h-full w-full shrink-0 snap-center snap-always"
                inert={i !== index}
              >
                {/* The ones beside it are ready; the rest load when they're near */}
                {Math.abs(i - index) > 1 ? null : m.kind === 'IMAGE' || m.kind === 'PICTURE' ? (
                  <ZoomPhoto
                    media={m}
                    alt={communityPhotoAlt(m, { about: heading, index: i, count })}
                    view={i === index ? view : WHOLE}
                    onView={setView}
                  />
                ) : (
                  <MediaItem
                    media={m}
                    index={i}
                    count={count}
                    heading={heading}
                    sizes={IMAGE_SIZES.screen}
                    active={i === index}
                  />
                )}
              </div>
            ))}
          </div>
          {count > 1 && (
            <>
              <button
                type="button"
                onClick={() => goTo(index - 1)}
                disabled={index === 0}
                aria-label="Previous"
                className={cn(button, 'absolute top-1/2 left-2 -translate-y-1/2')}
              >
                <ChevronLeft className="h-6 w-6" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => goTo(index + 1)}
                disabled={index === count - 1}
                aria-label="Next"
                className={cn(button, 'absolute top-1/2 right-2 -translate-y-1/2')}
              >
                <ChevronRight className="h-6 w-6" aria-hidden="true" />
              </button>
            </>
          )}
        </div>

        {about && (
          <p
            dir="auto"
            className="max-h-[25dvh] shrink-0 overflow-y-auto px-4 py-3 text-center text-sm [overflow-wrap:anywhere]"
          >
            {about}
          </p>
        )}
      </div>
    </DialogShell>,
    document.body,
  );
}
