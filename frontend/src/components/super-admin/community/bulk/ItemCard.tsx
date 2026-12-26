'use client';

import { useId } from 'react';
import Link from 'next/link';
import { AlertCircle, Eye, Info, Pencil } from 'lucide-react';
import PostThumb from '@/components/community/PostThumb';
import Badge from '@/components/ui/Badge';
import Button, { buttonVariants } from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { factsLine, postNumber } from '@/lib/community/format';
import { IMAGE_SIZES, rowCanvas } from '@/lib/community/media';
import { cn } from '@/lib/utils';
import type { BatchItem } from '@/types/community-bulk';
import { LISTS } from '../BackToList';
import { FIXED, ITEM_STATUS } from './names';

/** A post in a batch: what it will look like, and anything to fix or look at (PLAN.md 6.7). */

function Point({ bad = false, children }: { bad?: boolean; children: React.ReactNode }) {
  const Icon = bad ? AlertCircle : Info;
  return (
    <li
      className={cn(
        'flex items-start gap-2',
        bad ? 'text-error font-medium' : 'text-[var(--text-secondary)]',
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </li>
  );
}

function PostLink({ id, children }: { id: string; children: React.ReactNode }) {
  const { can } = usePermissions();
  // Someone who only runs batches can't open every post
  if (!can(PERM.COMMUNITY_POSTS_VIEW)) return <>{children}</>;
  return (
    <Link
      href={ROUTES.SUPER_ADMIN.COMMUNITY.POST(id)}
      target="_blank"
      className="text-primary focus-visible:ring-primary/50 rounded-sm font-medium underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none"
    >
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </Link>
  );
}

export default function ItemCard({
  item,
  batchId,
  checking,
  disabled,
  onTick,
  onPreview,
}: {
  item: BatchItem;
  batchId: string;
  /** They can be ticked and changed now */
  checking: boolean;
  disabled: boolean;
  onTick: (ticked: boolean) => void;
  onPreview: () => void;
}) {
  const id = useId();
  const { post, status, made } = item;
  const { label, tone } = ITEM_STATUS[status];
  const open = checking && !FIXED.has(status) && !made && post !== null;
  const facts = post ? factsLine(post) : '';
  const company = post?.requirement ? (post.requirement.company ?? 'Company name hidden') : '';
  const about = post && !facts && post.excerpt !== post.title ? post.excerpt : '';

  return (
    <article
      aria-labelledby={id}
      className={cn(
        'min-w-0 rounded-xl border bg-white p-4 shadow-sm',
        open && item.selected ? 'border-primary ring-primary ring-1' : 'border-[var(--border)]',
      )}
    >
      <div className="flex gap-3">
        {open && (
          <Checkbox
            checked={item.selected}
            disabled={disabled || status === 'BLOCKED'}
            onChange={(e) => onTick(e.target.checked)}
            aria-labelledby={id}
            labelClassName="-m-2 p-2"
          />
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
            <span className="font-semibold tabular-nums">{item.position}</span>
            <Badge size="sm" variant={tone}>
              {label}
            </Badge>
            {post && (
              <Badge size="sm">{post.type === 'REQUIREMENT' ? 'Requirement' : 'Social post'}</Badge>
            )}
            {item.edited && <Badge size="sm">Changed</Badge>}
            <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">
              {[item.source, item.ref].filter(Boolean).join(' · ')}
            </span>
          </div>

          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <h3
                id={id}
                dir="auto"
                className="line-clamp-2 font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
              >
                {post ? post.title : 'This post’s details have been cleared'}
              </h3>
              {company && (
                <p dir="auto" className="truncate text-sm text-[var(--text)]">
                  {company}
                </p>
              )}
              {(facts || about) && (
                <p
                  dir="auto"
                  className="line-clamp-2 text-sm [overflow-wrap:anywhere] text-[var(--text-secondary)]"
                >
                  {facts || about}
                </p>
              )}
            </div>
            {post && (
              <PostThumb
                post={post}
                sizes={IMAGE_SIZES.thumb}
                className="shrink-0 rounded-lg [--thumb-h:4rem] [--thumb-w:4rem]"
                style={rowCanvas(post.media[0])}
              />
            )}
          </div>

          <ul className="space-y-1 text-sm empty:hidden">
            {status === 'FAILED' && item.error && <Point bad>{item.error}</Point>}
            {status !== 'FAILED' &&
              item.errors.map((issue, i) => (
                <Point key={`${issue.code}-${i}`} bad>
                  {issue.message}
                </Point>
              ))}
            {item.repeats.map((other) => (
              <Point key={other.id}>
                This may repeat{' '}
                <PostLink id={other.id}>
                  {postNumber(other.number)}: {other.headline}
                </PostLink>{' '}
                ({LISTS[other.status].name}).
              </Point>
            ))}
            {item.repeatsInBatch.length > 0 && (
              <Point>
                This may repeat number {item.repeatsInBatch.slice(0, 5).join(', ')} in this batch.
              </Point>
            )}
            {status !== 'CREATED' &&
              item.warnings.map((issue, i) => (
                <Point key={`${issue.code}-${i}`}>{issue.message}</Point>
              ))}
            {status !== 'CREATED' && item.notes.map((note) => <Point key={note}>{note}</Point>)}
            {made && (
              <Point>
                It’s <PostLink id={made.id}>{postNumber(made.number)}</PostLink>, in{' '}
                {LISTS[made.status].name}.
              </Point>
            )}
            {status === 'CREATED' && !made && <Point>Its post has been deleted since.</Point>}
          </ul>

          {post && (
            <div className="flex flex-wrap gap-2 pt-1">
              {open && (
                <Link
                  href={ROUTES.SUPER_ADMIN.COMMUNITY.BATCH_POST(batchId, item.id)}
                  aria-describedby={id}
                  className={cn(
                    buttonVariants({ variant: 'outline', size: 'sm' }),
                    'min-h-11 sm:min-h-9',
                  )}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  {status === 'NEEDS_FIX' ? 'Fix it' : 'Change it'}
                </Link>
              )}
              <Button
                size="sm"
                variant="outline"
                aria-describedby={id}
                leftIcon={<Eye className="h-4 w-4" />}
                className="min-h-11 sm:min-h-9"
                onClick={onPreview}
              >
                Preview
              </Button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
