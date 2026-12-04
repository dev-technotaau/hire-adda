'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Flag, Link2, MoreHorizontal, UserX } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { postNumber } from '@/lib/community/format';
import { copyPostLink } from '@/lib/community/share';
import type { CommunityPost } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import { useCommunityUi } from './CommunityUi';

/** A post's menu (docs/community-feed/PLAN.md 5.4), which also works with a keyboard. */
export default function PostMenu({ post }: { post: CommunityPost }) {
  const { inert, report } = useCommunityUi();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const items = box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
    items?.[0]?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    const items = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = {
      ArrowDown: (at + 1) % items.length,
      ArrowUp: (at - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    items[to]?.focus();
  };

  const items = [
    { label: 'Copy link', icon: Link2, run: () => void copyPostLink(post) },
    { label: 'Report this post', icon: Flag, run: () => report(post) },
    {
      label: 'Ask to remove my details',
      icon: UserX,
      run: () => report(post, 'REMOVE_DETAILS'),
    },
  ];

  return (
    <div ref={box} onKeyDown={onKeyDown} className="relative shrink-0">
      <Tooltip content="More">
        <button
          ref={button}
          type="button"
          onClick={inert ? undefined : () => setOpen(!open)}
          aria-disabled={inert || undefined}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-label={`More about ${post.number === null ? 'this post' : postNumber(post.number)}`}
          className={cn(
            'focus-visible:ring-primary/50 flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors focus-visible:ring-2 focus-visible:outline-none sm:pointer-fine:h-9 sm:pointer-fine:w-9',
            inert ? 'cursor-default' : 'hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
          )}
        >
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
        </button>
      </Tooltip>
      {open && (
        <div
          id={id}
          role="menu"
          className="animate-slide-down absolute top-full right-0 z-30 mt-1 w-max max-w-[min(16rem,80vw)] rounded-lg border border-[var(--border)] bg-white py-1 shadow-[var(--shadow-lg)]"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                close();
                item.run();
              }}
              className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-[var(--text)] hover:bg-[var(--bg-secondary)] focus-visible:bg-[var(--bg-secondary)] focus-visible:outline-none"
            >
              <item.icon
                className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
