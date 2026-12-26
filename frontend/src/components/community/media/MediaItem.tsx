'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ImageOff, Maximize2, Pause, Play, RotateCcw, VideoOff } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { useMotionOk } from '@/hooks/use-motion-ok';
import {
  announcePlaying,
  clockTime,
  itemName,
  onOtherPlaying,
  srcSetOf,
} from '@/lib/community/media';
import type { PostMedia } from '@/lib/community/types';
import { communityPhotoAlt, communityVideoAlt } from '@/lib/image-alt';
import { cn } from '@/lib/utils';

/**
 * One item in a post's slider or viewer (docs/community-feed/PLAN.md 5.5):
 * a photo, a GIF or a video, always shown whole.
 */

/**
 * What stands in an item's place until it has loaded: a photo's own tiny
 * blurred copy, in the same shape. The photo then covers all of it.
 */
export function LoadingCopy({ media }: { media: PostMedia }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'absolute inset-0 overflow-hidden',
        media.kind === 'VIDEO' ? 'bg-black' : 'bg-[var(--bg-tertiary)]',
      )}
    >
      {media.blur && (
        <div
          className="absolute inset-0 scale-110 bg-cover bg-center blur-xl"
          style={{ backgroundImage: `url("${media.blur}")` }}
        />
      )}
    </div>
  );
}

/** Something that couldn't be loaded, with another try. */
function Missing({ video, onRetry }: { video?: boolean; onRetry: () => void }) {
  const Icon = video ? VideoOff : ImageOff;
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900 p-4 text-center text-white">
      <Icon className="h-7 w-7 shrink-0" aria-hidden="true" />
      <p className="text-sm">
        {video
          ? 'This video couldn’t be played here. Try again, or open it on another device.'
          : 'This picture couldn’t be loaded.'}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-white/60 px-4 text-sm font-semibold hover:bg-white/10 sm:pointer-fine:min-h-9"
      >
        <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" /> Try again
      </button>
    </div>
  );
}

/** Try the same address again, past the copy that failed */
const again = (url: string, tries: number) =>
  tries === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}retry=${tries}`;

interface ItemProps {
  media: PostMedia;
  index: number;
  count: number;
  /** The post's heading, for a photo or video picture staff gave no words (lib/image-alt.ts) */
  heading?: string;
  /** How wide it's drawn, for the browser to choose a copy */
  sizes: string;
  /** Load it straight away: it's at the top of the page */
  eager?: boolean;
  /** Whether this is the one in view */
  active: boolean;
  /** Opens the full-screen viewer; left out inside it */
  onOpen?: () => void;
}

function Photo({ media, index, count, heading, sizes, eager, onOpen }: ItemProps) {
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <Missing
        onRetry={() => {
          setTries((n) => n + 1);
          setFailed(false);
        }}
      />
    );
  }
  const image = (
    // Its copies are already the right sizes, so it skips our server's resizer
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={again(media.url, tries)}
      srcSet={tries === 0 ? srcSetOf(media.sizes) : undefined}
      sizes={sizes}
      alt={communityPhotoAlt(media, { about: heading, index, count })}
      width={media.width ?? undefined}
      height={media.height ?? undefined}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : 'auto'}
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className="relative h-full w-full object-contain"
    />
  );
  if (!onOpen) return image;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${itemName(media, index, count)} full screen`}
      className="group absolute inset-0 cursor-zoom-in focus-visible:outline-none"
    >
      {image}
      <span
        aria-hidden="true"
        className="absolute right-2 bottom-2 rounded-full bg-black/60 p-1.5 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        <Maximize2 className="h-4 w-4" />
      </span>
      <span className="pointer-events-none absolute inset-0 ring-inset group-focus-visible:ring-4 group-focus-visible:ring-[var(--primary)]" />
    </button>
  );
}

function Gif({ media, index, count, heading, active, eager, onOpen }: ItemProps) {
  const motionOk = useMotionOk();
  // Until someone presses the button, it plays unless their device asks for less motion
  const [choice, setChoice] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const playing = (choice ?? motionOk) && active;
  const src = playing || !media.still ? again(media.url, tries) : media.still;

  if (failed) {
    return (
      <Missing
        onRetry={() => {
          setTries((n) => n + 1);
          setFailed(false);
        }}
      />
    );
  }
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={communityPhotoAlt(media, { about: heading, index, count })}
        width={media.width ?? undefined}
        height={media.height ?? undefined}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
        className="relative h-full w-full object-contain"
      />
      {onOpen && (
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open ${itemName(media, index, count)} full screen`}
          className="absolute inset-0 cursor-zoom-in"
        />
      )}
      <Tooltip
        content={playing ? 'Pause' : 'Play'}
        position="top"
        className="absolute bottom-2 left-2"
      >
        <button
          type="button"
          onClick={() => setChoice(!playing)}
          aria-label={playing ? 'Pause this GIF' : 'Play this GIF'}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-black/70 px-3 text-xs font-bold text-white hover:bg-black/85 sm:pointer-fine:min-h-8"
        >
          {playing ? (
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          GIF
        </button>
      </Tooltip>
    </>
  );
}

function Video({ media, index, count, heading, active }: ItemProps) {
  const id = useId();
  const video = useRef<HTMLVideoElement>(null);
  // Nothing is downloaded until it's tapped, to save mobile data
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);

  const stop = useCallback(() => video.current?.pause(), []);

  // It stops when it's swiped away, scrolled out of view, or something else plays
  useEffect(() => {
    if (!active) stop();
  }, [active, stop]);
  useEffect(() => onOtherPlaying(id, stop), [id, stop]);
  useEffect(() => {
    const el = video.current;
    if (!started || !el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const full = document.fullscreenElement;
        if (!entry.isIntersecting && full !== el && !(full && full.contains(el))) el.pause();
      },
      { threshold: 0.25 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [started]);

  if (failed) {
    return (
      <Missing
        video
        onRetry={() => {
          setTries((n) => n + 1);
          setFailed(false);
          setStarted(true);
        }}
      />
    );
  }
  if (!started) {
    const length = clockTime(media.durationMs);
    return (
      <button
        type="button"
        onClick={() => setStarted(true)}
        aria-label={`Play ${itemName(media, index, count)}${length ? `, ${length} long` : ''}`}
        className="group absolute inset-0 flex items-center justify-center"
      >
        {media.cover && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={media.cover.url}
            srcSet={srcSetOf(media.cover.sizes)}
            sizes="(min-width: 1024px) 55vw, 100vw"
            alt={communityVideoAlt(media, heading)}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="absolute inset-0 h-full w-full object-contain"
          />
        )}
        <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-black/65 text-white ring-2 ring-white/80 transition-transform group-hover:scale-105 group-focus-visible:ring-4 motion-reduce:transition-none">
          <Play className="ml-1 h-7 w-7 fill-current" aria-hidden="true" />
        </span>
        {length && (
          <span
            aria-hidden="true"
            className="absolute right-2 bottom-2 rounded bg-black/75 px-1.5 py-0.5 text-xs font-semibold text-white"
          >
            {length}
          </span>
        )}
      </button>
    );
  }
  return (
    <video
      ref={video}
      key={tries}
      src={again(media.url, tries)}
      poster={media.cover?.url}
      controls
      autoPlay
      playsInline
      preload="metadata"
      aria-label={itemName(media, index, count)}
      onPlay={() => announcePlaying(id)}
      onError={() => setFailed(true)}
      className="relative h-full w-full object-contain"
    />
  );
}

export default function MediaItem(props: ItemProps) {
  const { media } = props;
  return (
    <div className="relative h-full w-full overflow-hidden">
      {media.kind === 'VIDEO' ? (
        <Video {...props} />
      ) : media.kind === 'GIF' ? (
        <Gif {...props} />
      ) : (
        <Photo {...props} />
      )}
    </div>
  );
}
