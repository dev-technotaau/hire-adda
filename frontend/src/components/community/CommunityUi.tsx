'use client';

import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { CommunityError, needsCheck } from '@/lib/community/api';
import { sharePostVia } from '@/lib/community/share';
import type { CommunityPageSettings, CommunityPost, ReportReason } from '@/lib/community/types';
import { prefersShareSheet } from '@/lib/job-share';

// Only needed once someone opens them
const PostShareDialog = dynamic(() => import('./PostShareDialog'), { ssr: false });
const ReportDialog = dynamic(() => import('./ReportDialog'), { ssr: false });
const CheckDialog = dynamic(() => import('./CheckDialog'), { ssr: false });

/** What a post's card needs to know from Settings */
export type CardSettings = Pick<
  NonNullable<CommunityPageSettings['page']>,
  'reactions' | 'oneTapContact' | 'safetyMessage'
>;

/**
 * What every post's card on a page shares (docs/community-feed/PLAN.md 5.4):
 * the settings, and one copy of each dialog.
 */
interface CommunityUi {
  settings: CardSettings;
  /** The panel's previews: they look the same, but nothing is sent or opened */
  inert: boolean;
  share: (post: CommunityPost) => void;
  report: (post: CommunityPost, reason?: ReportReason) => void;
  /**
   * Run a request. If the API wants to check it's a person first, ask, then
   * run it again with the answer. Closing the check is a `CANCELLED` error.
   */
  attempt: <T>(run: (check?: string) => Promise<T>) => Promise<T>;
}

const Context = createContext<CommunityUi | null>(null);

export function useCommunityUi(): CommunityUi {
  const value = use(Context);
  if (!value) throw new Error('Community posts need a CommunityUiProvider');
  return value;
}

/** Someone closed the check, so there's nothing to tell them. */
export const wasCancelled = (err: unknown): boolean =>
  err instanceof CommunityError && err.code === 'CANCELLED';

export function CommunityUiProvider({
  settings,
  inert = false,
  children,
}: {
  settings: CardSettings;
  inert?: boolean;
  children: ReactNode;
}) {
  // Kept once opened, so it can close with its animation
  const [sharing, setSharing] = useState<{ post: CommunityPost | null } | null>(null);
  const [reporting, setReporting] = useState<{
    post: CommunityPost;
    reason: ReportReason | null;
  } | null>(null);
  const [asking, setAsking] = useState<((token: string | null) => void) | null>(null);
  // One check at a time: each needs its own answer
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const ask = useCallback((): Promise<string | null> => {
    const next = queue.current.then(
      () =>
        new Promise<string | null>((resolve) => {
          setAsking(() => (token: string | null) => {
            setAsking(null);
            resolve(token);
          });
        }),
    );
    queue.current = next;
    return next;
  }, []);

  const attempt = useCallback(
    async <T,>(run: (check?: string) => Promise<T>): Promise<T> => {
      try {
        return await run();
      } catch (err) {
        if (!needsCheck(err)) throw err;
        const token = await ask();
        if (!token) throw new CommunityError('Cancelled', 0, 'CANCELLED');
        return run(token);
      }
    },
    [ask],
  );

  const share = useCallback((post: CommunityPost) => {
    // A phone's own share sheet, straight away: it has to open inside the tap
    if (prefersShareSheet()) void sharePostVia('NATIVE', post);
    else setSharing({ post });
  }, []);

  const report = useCallback(
    (post: CommunityPost, reason: ReportReason | null = null) => setReporting({ post, reason }),
    [],
  );

  const closeShare = useCallback(() => setSharing({ post: null }), []);

  const value = useMemo<CommunityUi>(
    () => ({ settings, inert, share, report, attempt }),
    [settings, inert, share, report, attempt],
  );

  return (
    <Context value={value}>
      {children}
      {sharing && <PostShareDialog post={sharing.post} onClose={closeShare} />}
      {reporting && (
        <ReportDialog
          key={reporting.post.id}
          post={reporting.post}
          reason={reporting.reason}
          onClose={() => setReporting(null)}
        />
      )}
      {asking && <CheckDialog onPass={asking} onClose={() => asking(null)} />}
    </Context>
  );
}
