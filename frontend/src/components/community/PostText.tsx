'use client';

import { Fragment, use, useMemo, type ReactNode } from 'react';
import Link from 'next/link';
import { Eye } from 'lucide-react';
import { countEvent } from '@/lib/community/api';
import { parsePostHtml, type PostNode } from '@/lib/community/post-html';
import { PostIdContext, reach, reachesSomeone, reachType } from '@/lib/community/reach';
import { cn } from '@/lib/utils';
import { postLinkProps } from '@/lib/community/own-links';

/**
 * A post's formatted text (docs/community-feed/PLAN.md 5.4, 5.13). Hashtags
 * open the feed filtered by them, and a hidden phone number or email is a
 * button that shows the contact details.
 */

export interface PostTextProps {
  html: string;
  /** Shows the contact details. Without it (the panel's preview), the chip is only text. */
  onShowContact?: () => void;
  /** On a coloured background: everything is white */
  onColour?: boolean;
  /** Links don't lead anywhere in the panel's preview */
  inert?: boolean;
  className?: string;
}

const CLASSES: Record<string, string> = {
  p: 'min-h-[1em]',
  h3: 'text-lg font-semibold leading-snug text-[var(--text)]',
  h4: 'text-base font-semibold leading-snug text-[var(--text)]',
  ul: 'list-disc space-y-1 pl-5',
  ol: 'list-decimal space-y-1 pl-6',
  blockquote: 'border-l-4 border-[var(--border)] pl-3 text-[var(--text-secondary)]',
  code: 'rounded bg-[var(--bg-tertiary)] px-1 py-0.5 text-[0.9em]',
  mark: 'rounded-sm px-0.5 text-inherit',
};

const LINK = 'font-medium underline underline-offset-2 break-words rounded-sm';

export default function PostText({
  html,
  onShowContact,
  onColour = false,
  inert = false,
  className,
}: PostTextProps) {
  const postId = use(PostIdContext);
  const nodes = useMemo(() => parsePostHtml(html), [html]);
  const linkColour = onColour ? 'text-white' : 'text-primary hover:text-primary-dark';

  const draw = (list: PostNode[]): ReactNode =>
    list.map((node, i) => {
      switch (node.kind) {
        case 'text':
          return <Fragment key={i}>{node.text}</Fragment>;
        case 'break':
          return <br key={i} />;
        case 'rule':
          return <hr key={i} className="border-[var(--border)]" />;
        case 'contact':
          return onShowContact ? (
            <button
              key={i}
              type="button"
              onClick={onShowContact}
              className={cn(
                'mx-0.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 align-baseline text-xs font-semibold',
                onColour
                  ? 'border-white/70 text-white'
                  : 'border-primary/40 bg-primary/5 text-primary hover:bg-primary/10',
              )}
            >
              <Eye className="h-3 w-3 shrink-0" aria-hidden="true" /> Show contact
            </button>
          ) : (
            <span
              key={i}
              className={cn(
                'mx-0.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 align-baseline text-xs font-semibold',
                onColour ? 'border-white/70' : 'border-primary/40 bg-primary/5 text-primary',
              )}
            >
              <Eye className="h-3 w-3 shrink-0" aria-hidden="true" /> Show contact
            </span>
          );
        case 'hashtag':
          return inert ? (
            <span key={i} className={cn('font-medium', linkColour)}>
              {draw(node.children)}
            </span>
          ) : (
            <Link
              key={i}
              href={`/community?tag=${encodeURIComponent(node.tag)}`}
              className={cn('font-medium hover:underline', linkColour)}
            >
              {draw(node.children)}
            </Link>
          );
        case 'link':
          if (!inert && reachesSomeone(node.href)) {
            return (
              <button
                key={i}
                type="button"
                onClick={() => {
                  if (postId) countEvent(postId, reachType(node.href));
                  reach(node.href);
                }}
                className={cn(LINK, 'inline text-left', linkColour)}
              >
                {draw(node.children)}
              </button>
            );
          }
          return inert ? (
            <span key={i} className={cn(LINK, linkColour)}>
              {draw(node.children)}
            </span>
          ) : (
            <a
              key={i}
              href={node.href}
              // Our own pages open here and pass their weight; others: a new tab, nofollow ugc
              {...(/^https?:/i.test(node.href) ? postLinkProps(node.href) : {})}
              className={cn(LINK, linkColour)}
            >
              {draw(node.children)}
            </a>
          );
        case 'element': {
          const Tag = node.tag;
          return (
            <Tag
              key={i}
              className={cn(
                onColour ? 'text-inherit' : CLASSES[Tag],
                onColour && Tag === 'ul' && 'list-disc pl-5',
                onColour && Tag === 'ol' && 'list-decimal pl-6',
                node.align === 'center' && 'text-center',
                node.align === 'right' && 'text-right',
              )}
              style={
                onColour || (!node.colour && !node.highlight)
                  ? undefined
                  : { color: node.colour, backgroundColor: node.highlight }
              }
            >
              {draw(node.children)}
            </Tag>
          );
        }
      }
    });

  return (
    <div
      className={cn(
        'space-y-2 [overflow-wrap:anywhere] break-words',
        onColour ? 'text-white' : 'text-[var(--text)]',
        className,
      )}
      dir="auto"
    >
      {draw(nodes)}
    </div>
  );
}
