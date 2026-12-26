'use client';

import type { CSSProperties } from 'react';
import { Images, Play } from 'lucide-react';
import { srcSetOf } from '@/lib/community/media';
import type { CommunityPost, PostMedia } from '@/lib/community/types';
import { communityThumbAlt } from '@/lib/image-alt';
import { cn } from '@/lib/utils';
import { LoadingCopy } from './media/MediaItem';

/**
 * What a small card shows in place of its slider: the first picture, filling
 * the box it's given. The feed's cards give it the picture's own shape
 * (lib/community/media gridCanvas and rowCanvas), so nothing is cut off; where
 * the box is another shape, its top shows, which is where a poster's heading is.
 */
export default function PostThumb({
  post,
  sizes,
  eager = false,
  className,
  style,
}: {
  post: CommunityPost;
  sizes: string;
  eager?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const first: PostMedia | undefined = post.media[0];
  const picture =
    first?.kind === 'VIDEO'
      ? first.cover
      : first
        ? { url: first.still ?? first.url, sizes: first.still ? [] : first.sizes }
        : null;
  const video = first?.kind === 'VIDEO' || (!first && post.video !== null);
  if (!first && !post.video) return null;
  return (
    <div className={cn('relative overflow-hidden bg-slate-900', className)} style={style}>
      {first && <LoadingCopy media={first} />}
      {picture && (
        // Already the right sizes, so it skips our server's resizer
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={picture.url}
          srcSet={srcSetOf(picture.sizes)}
          sizes={sizes}
          alt={communityThumbAlt(first)}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover object-top"
        />
      )}
      {video && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/65 text-white ring-2 ring-white/80">
            <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
          </span>
          <span className="sr-only">Has a video</span>
        </span>
      )}
      {post.media.length > 1 && (
        <span className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-xs font-semibold text-white">
          <Images className="h-3 w-3" aria-hidden="true" />
          {post.media.length}
          <span className="sr-only"> photos and videos</span>
        </span>
      )}
    </div>
  );
}
