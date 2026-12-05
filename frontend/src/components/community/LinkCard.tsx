'use client';

import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { CommunityPost } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import { isOwnSiteLink, postLinkProps } from '@/lib/community/own-links';

/** A link's preview: its picture, title, description and website (PLAN.md 6.2, D13). */
export default function LinkCard({
  link,
  inert,
  onOpen,
}: {
  link: NonNullable<CommunityPost['link']>;
  inert: boolean;
  onOpen: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const { picture } = link;
  // A small or square picture sits beside the words instead of above them
  const wide = Boolean(
    picture?.width && picture.height && picture.width >= 400 && picture.width > picture.height,
  );
  const look = cn(
    'block overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]',
    !wide && 'sm:flex sm:items-stretch',
  );

  const inside = (
    <>
      {picture && !failed && (
        // Already a small, clean copy
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={picture.url}
          alt=""
          width={picture.width ?? undefined}
          height={picture.height ?? undefined}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className={cn(
            'bg-white object-contain',
            wide
              ? 'aspect-[1.91] w-full border-b border-[var(--border)]'
              : 'h-28 w-full border-b border-[var(--border)] sm:h-auto sm:w-28 sm:shrink-0 sm:border-r sm:border-b-0',
          )}
        />
      )}
      <span className="block min-w-0 flex-1 p-3">
        <span className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <span className="min-w-0 truncate">{link.site}</span>
          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
        </span>
        <span
          dir="auto"
          className="mt-0.5 line-clamp-2 text-sm font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
        >
          {link.title}
        </span>
        {link.description && (
          <span
            dir="auto"
            className="mt-0.5 line-clamp-2 text-sm [overflow-wrap:anywhere] text-[var(--text-secondary)]"
          >
            {link.description}
          </span>
        )}
      </span>
    </>
  );

  if (inert) return <div className={look}>{inside}</div>;
  // Our own pages open here and pass their weight; others: a new tab, nofollow ugc
  const own = isOwnSiteLink(link.url);
  return (
    <a
      href={link.url}
      {...postLinkProps(link.url)}
      onClick={onOpen}
      className={cn(
        look,
        'hover:border-primary/50 focus-visible:ring-primary/50 transition-colors focus-visible:ring-2 focus-visible:outline-none',
      )}
    >
      {inside}
      {!own && <span className="sr-only">(opens in a new tab)</span>}
    </a>
  );
}
