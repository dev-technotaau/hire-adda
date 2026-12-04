'use client';

import { useEffect, useRef, useState } from 'react';
import { Monitor, RotateCcw, Smartphone } from 'lucide-react';
import { CommunityUiProvider } from '@/components/community/CommunityUi';
import PostCard from '@/components/community/PostCard';
import Button from '@/components/ui/Button';
import Skeleton from '@/components/ui/Skeleton';
import type { CommunityPost } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import type { EditorSetup } from '@/types/community-admin';

/**
 * The post as visitors will see it (docs/community-feed/PLAN.md 6.2), on a
 * phone or a computer. It's the feed's own card, made by the server from
 * what's in the form. Its buttons don't do anything here.
 */

/** How wide the card is on each, in pixels */
const SCREENS = [
  { key: 'phone', label: 'Phone', icon: Smartphone, width: 360 },
  { key: 'desktop', label: 'Computer', icon: Monitor, width: 704 },
] as const;

/** How wide the panel is, to make a wider card smaller instead of changing its layout */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export default function PreviewPanel({
  post,
  setup,
  updating,
  failed,
  onRetry,
}: {
  post: CommunityPost | null;
  setup: EditorSetup;
  updating: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  const [screen, setScreen] = useState<(typeof SCREENS)[number]['key']>('phone');
  const [panel, available] = useWidth();
  const { width } = SCREENS.find((s) => s.key === screen) ?? SCREENS[0];
  const zoom = available > 0 ? Math.min(1, available / width) : 1;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-[var(--text)]">Preview</h2>
          <span className="text-xs text-[var(--text-secondary)]" aria-live="polite">
            {updating && !failed ? 'Updating…' : ''}
          </span>
        </div>
        <div
          role="group"
          aria-label="Preview size"
          className="flex rounded-lg border border-[var(--border)] bg-white p-0.5"
        >
          {SCREENS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              aria-pressed={screen === key}
              onClick={() => setScreen(key)}
              className={cn(
                'focus-visible:ring-primary/50 inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                screen === key
                  ? 'bg-blue-50 text-blue-900'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text)]',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </div>

      {failed && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          The preview couldn’t be updated. Your post is still here.
          <Button
            size="sm"
            variant="outline"
            className="bg-white"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            onClick={onRetry}
          >
            Try again
          </Button>
        </div>
      )}

      <div ref={panel}>
        {post ? (
          <div className="mx-auto" style={{ width, zoom }}>
            <CommunityUiProvider
              inert
              settings={{
                reactions: setup.reactions,
                oneTapContact: setup.oneTapContact,
                safetyMessage: setup.safetyMessage,
              }}
            >
              <PostCard post={post} />
            </CommunityUiProvider>
          </div>
        ) : (
          !failed && <Skeleton variant="rect" height={320} />
        )}
      </div>
      <p className="text-center text-xs text-[var(--text-secondary)]">
        {setup.pageOn
          ? 'This is how visitors will see it. The buttons don’t work here.'
          : 'This is how visitors will see it. The Community Feed is off at the moment, so posts stay private until it’s switched on.'}
      </p>
    </div>
  );
}
