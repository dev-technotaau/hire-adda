'use client';

import { useId } from 'react';
import PostThumb from '@/components/community/PostThumb';
import PublisherAvatar from '@/components/community/PublisherAvatar';
import Checkbox from '@/components/ui/Checkbox';
import Tag from '@/components/ui/Tag';
import { factsLine, postNumber } from '@/lib/community/format';
import { IMAGE_SIZES, rowCanvas } from '@/lib/community/media';
import { cn } from '@/lib/utils';
import type { StaffRow } from '@/types/community-admin';
import { CountsRow } from './Counts';
import { moreText, RowActions, RowNote, RowTitle, StatusBadges, whenText } from './RowParts';
import type { PostActions } from './use-post-actions';

/** A post in the panel's lists (docs/community-feed/PLAN.md 6.5), as a card. */
export default function StaffPostCard({
  row,
  actions,
  selected,
  onSelect,
}: {
  row: StaffRow;
  actions: PostActions;
  selected: boolean;
  /** Left out when there's nothing to do to several posts */
  onSelect?: (id: string) => void;
}) {
  const id = useId();
  const { post } = row;
  const name = postNumber(row.number);
  const facts = factsLine(post);
  const company = post.requirement ? (post.requirement.company ?? 'Company name hidden') : null;
  const about = facts || (post.showTitle ? post.excerpt : '');

  return (
    <article
      aria-labelledby={id}
      className={cn(
        '@container min-w-0 space-y-3 rounded-xl border bg-white p-4 shadow-sm',
        selected ? 'border-primary ring-primary ring-1' : 'border-[var(--border)]',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {onSelect && (
          <Checkbox
            checked={selected}
            onChange={() => onSelect(row.id)}
            aria-label={`Select ${name}`}
            // A bigger target, without moving anything
            labelClassName="-m-2 p-2"
          />
        )}
        <span className="text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
          {name}
        </span>
        <StatusBadges row={row} />
      </div>

      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h2
            id={id}
            dir="auto"
            className="line-clamp-3 text-base leading-snug font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
          >
            <RowTitle row={row}>{post.title}</RowTitle>
          </h2>
          {company && (
            <p dir="auto" className="truncate text-sm font-medium text-[var(--text)]">
              {company}
            </p>
          )}
          {about && (
            <p
              dir="auto"
              className="line-clamp-2 text-sm [overflow-wrap:anywhere] text-[var(--text-secondary)]"
            >
              {about}
            </p>
          )}
        </div>
        <PostThumb
          post={post}
          sizes={IMAGE_SIZES.thumb}
          className="shrink-0 rounded-lg [--thumb-h:5rem] [--thumb-w:5rem] @[28rem]:[--thumb-h:6rem] @[28rem]:[--thumb-w:7rem]"
          style={rowCanvas(post.media[0])}
        />
      </div>

      {post.labels.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Labels">
          {post.labels.map((label) => (
            <li key={label} className="max-w-full" dir="auto">
              <Tag size="sm" label={label} />
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-2">
        <PublisherAvatar publisher={post.publisher} size="sm" />
        <div className="min-w-0 text-xs leading-relaxed [overflow-wrap:anywhere] text-[var(--text-secondary)]">
          <p dir="auto" className="font-medium text-[var(--text)]">
            <span className="sr-only">Publisher: </span>
            {post.publisher.name}
          </p>
          <p>{whenText(row)}</p>
        </div>
      </div>
      {moreText(row).length > 0 && (
        <p
          dir="auto"
          className="text-xs leading-relaxed [overflow-wrap:anywhere] text-[var(--text-secondary)]"
        >
          {moreText(row).join(' · ')}
        </p>
      )}

      <RowNote row={row} />
      <CountsRow row={row} className="-mx-1.5 border-t border-[var(--border)] pt-2" />
      <RowActions row={row} actions={actions} />
    </article>
  );
}
