'use client';

import { useEffect, useState } from 'react';
import ShareDialog from '@/components/share/ShareDialog';
import { factsLine, postNumber } from '@/lib/community/format';
import { sharePostVia } from '@/lib/community/share';
import type { CommunityPost, ShareChannel } from '@/lib/community/types';
import { canUseShareSheet } from '@/lib/job-share';

/** A community post's share dialog (docs/community-feed/PLAN.md 5.6). */
export default function PostShareDialog({
  post,
  onClose,
}: {
  /** Null: closed */
  post: CommunityPost | null;
  /** Keep it the same between renders */
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  // Copy link shows its tick, then goes back
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_500);
    return () => clearTimeout(timer);
  }, [copied]);

  const pick = (channel: ShareChannel) => {
    if (!post) return;
    if (channel === 'COPY_LINK') {
      void sharePostVia(channel, post).then(setCopied);
      return;
    }
    onClose();
    // In this tap: the share sheet needs it
    void sharePostVia(channel, post);
  };

  return (
    <ShareDialog
      open={post !== null}
      title="Share this post"
      about={
        post && (
          <>
            <p dir="auto" className="truncate text-sm font-medium text-[var(--text)]">
              {post.title}
            </p>
            <p className="truncate text-xs text-[var(--text-secondary)]">
              {[postNumber(post.number), factsLine(post, 2)].filter(Boolean).join(' · ')}
            </p>
          </>
        )
      }
      sheet={post !== null && canUseShareSheet()}
      note="Each link has its own code, so we can count how often it’s opened. It doesn’t say who shared it."
      copied={copied}
      onPick={pick}
      onClose={onClose}
    />
  );
}
