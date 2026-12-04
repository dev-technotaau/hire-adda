'use client';

import { useEffect, useId, useState } from 'react';
import { ExternalLink, Play } from 'lucide-react';
import {
  announcePlaying,
  embedUrl,
  onOtherPlaying,
  VIDEO_SITE,
  watchUrl,
} from '@/lib/community/media';
import type { VideoLink } from '@/lib/community/types';

/**
 * A YouTube or Vimeo video (docs/community-feed/PLAN.md 5.5). Nothing is
 * loaded from either site until it's tapped, which saves mobile data and
 * means they only know about people who choose to watch.
 */
export default function EmbedPlayer({
  video,
  title,
  onOpenLink,
}: {
  video: VideoLink;
  title: string;
  onOpenLink?: () => void;
}) {
  const id = useId();
  const [playing, setPlaying] = useState(false);
  const site = VIDEO_SITE[video.kind];

  // Something else started: this player goes back to its button
  useEffect(() => onOtherPlaying(id, () => setPlaying(false)), [id]);

  return (
    <div>
      <div className="relative aspect-video w-full overflow-hidden bg-slate-900">
        {playing ? (
          <iframe
            src={embedUrl(video)}
            title={`${site} video: ${title}`}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            className="absolute inset-0 h-full w-full border-0"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setPlaying(true);
              announcePlaying(id);
              onOpenLink?.();
            }}
            aria-label={`Play the ${site} video`}
            className="group absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950 text-white"
          >
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-slate-900 transition-transform group-hover:scale-105 group-focus-visible:ring-4 group-focus-visible:ring-sky-400 motion-reduce:transition-none">
              <Play className="ml-1 h-7 w-7 fill-current" aria-hidden="true" />
            </span>
            <span className="text-sm font-semibold">Play the {site} video</span>
          </button>
        )}
      </div>
      <p className="px-4 text-xs text-[var(--text-secondary)] @[40rem]:px-5">
        <a
          href={watchUrl(video)}
          target="_blank"
          rel="nofollow ugc noopener noreferrer"
          onClick={onOpenLink}
          className="text-primary inline-flex min-h-11 items-center gap-1 font-medium underline underline-offset-2 sm:pointer-fine:min-h-9"
        >
          Watch on {site} <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </p>
    </div>
  );
}
