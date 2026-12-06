'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Lock, MapPin, Pin } from 'lucide-react';
import { postNumber, postPath } from '@/lib/community/format';
import type { CommunityPost } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import { useCommunityUi } from './CommunityUi';
import PostMenu from './PostMenu';
import PublisherAvatar from './PublisherAvatar';
import TimeAgo from './TimeAgo';

/** A link to the post's own page; only its words in the panel and on that page */
export function PostLinkTo({
  post,
  page = false,
  children,
  className,
}: {
  post: CommunityPost;
  page?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const { inert } = useCommunityUi();
  if (inert || page || !post.slug) return <span className={className}>{children}</span>;
  return (
    <Link
      href={postPath(post.slug)}
      className={cn(
        'focus-visible:ring-primary/50 rounded-sm hover:underline focus-visible:ring-2 focus-visible:outline-none',
        className,
      )}
    >
      {children}
    </Link>
  );
}

/** When it was posted, whether it was changed, and its number */
export function PostWhen({ post, page }: { post: CommunityPost; page?: boolean }) {
  const at = post.repostedAt ?? post.publishedAt;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-xs text-[var(--text-secondary)]">
      {at && (
        <>
          <TimeAgo at={at} before={post.repostedAt ? 'Reposted ' : ''} />
          <span aria-hidden="true">·</span>
        </>
      )}
      {post.editedAt && (
        <>
          <span>Edited</span>
          <span aria-hidden="true">·</span>
        </>
      )}
      <PostLinkTo post={post} page={page} className="-my-1 inline-block py-1 tabular-nums">
        {postNumber(post.number)}
      </PostLinkTo>
    </span>
  );
}

export default function PostHeader({
  post,
  size = 'md',
  page = false,
}: {
  post: CommunityPost;
  size?: 'sm' | 'md';
  page?: boolean;
}) {
  const { publisher } = post;
  return (
    <div className="flex items-start gap-3">
      <PublisherAvatar publisher={publisher} size={size} />
      <div className="min-w-0 flex-1">
        <p
          dir="auto"
          className="text-sm leading-snug font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
        >
          {publisher.name}
        </p>
        {publisher.line && size === 'md' && (
          <p
            dir="auto"
            className="text-xs leading-snug [overflow-wrap:anywhere] text-[var(--text-secondary)]"
          >
            {publisher.line}
          </p>
        )}
        <PostWhen post={post} page={page} />
      </div>
      <PostMenu post={post} />
    </div>
  );
}

const LABEL_COLOURS: Record<string, string> = {
  urgent: 'bg-red-50 text-red-800 ring-red-200',
  'walk-in': 'bg-blue-50 text-blue-900 ring-blue-200',
  freshers: 'bg-emerald-50 text-emerald-900 ring-emerald-200',
  'work from home': 'bg-violet-50 text-violet-900 ring-violet-200',
  'immediate joining': 'bg-amber-50 text-amber-900 ring-amber-200',
};

const LABEL =
  'inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset [overflow-wrap:anywhere]';

/** Open (a requirement) or Closed, and Pinned, then the labels staff chose */
export function PostLabels({ post, most = 5 }: { post: CommunityPost; most?: number }) {
  const { closed, pinned, labels } = post;
  // Only a requirement says it's open: a social post has nothing to apply to
  const open = !closed && post.type === 'REQUIREMENT';
  if (!open && !closed && !pinned && labels.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Labels">
      {open && (
        <li className={cn(LABEL, 'bg-emerald-700 text-white ring-emerald-700')}>
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white" aria-hidden="true" /> Open
        </li>
      )}
      {closed && (
        <li className={cn(LABEL, 'bg-slate-700 text-white ring-slate-700')}>
          <Lock className="h-3 w-3 shrink-0" aria-hidden="true" /> Closed
        </li>
      )}
      {pinned && (
        <li className={cn(LABEL, 'bg-white text-slate-700 ring-slate-300')}>
          <Pin className="h-3 w-3 shrink-0" aria-hidden="true" /> Pinned
        </li>
      )}
      {labels.slice(0, most).map((label) => (
        <li
          key={label}
          dir="auto"
          className={cn(
            LABEL,
            LABEL_COLOURS[label.toLowerCase()] ?? 'bg-slate-100 text-slate-800 ring-slate-200',
          )}
        >
          {label}
        </li>
      ))}
    </ul>
  );
}

export function PostPlace({ place }: { place: string }) {
  if (!place) return null;
  return (
    <p
      dir="auto"
      className="flex items-start gap-1.5 text-sm [overflow-wrap:anywhere] text-[var(--text-secondary)]"
    >
      <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="sr-only">Place: </span>
      {place}
    </p>
  );
}
