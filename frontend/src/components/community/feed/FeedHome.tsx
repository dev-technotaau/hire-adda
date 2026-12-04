'use client';

import { useCallback, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { buttonVariants } from '@/components/ui/Button';
import { ROUTES } from '@/constants/routes';
import type { FeedSummary } from '@/lib/community/api';
import { readLook, type FeedLook } from '@/lib/community/feed-state';
import { countSharedVisit } from '@/lib/community/share';
import type { CommunityPageSettings } from '@/lib/community/types';
import CommunityFeed, { type FeedInitial } from './CommunityFeed';
import { FeedOff } from './FeedStates';
import { useEarlyLook } from './use-early-look';

/** The feed while it's on, or its message and a staff member's early look (D17). */

/** Count a visit from a shared link, and take its code out of the address */
export function useSharedVisit(): void {
  useEffect(() => countSharedVisit(), []);
}

/** The feed was switched off while the page was open: ask the server for the page again */
export function useSwitchedOff(): () => void {
  const router = useRouter();
  return useCallback(() => router.refresh(), [router]);
}

export function FeedOpen({
  settings,
  look,
  initial,
  summary,
  openJobs,
}: {
  settings: NonNullable<CommunityPageSettings['page']>;
  look: FeedLook;
  initial: FeedInitial;
  summary: FeedSummary | null;
  openJobs: number | null;
}) {
  useSharedVisit();
  const onOff = useSwitchedOff();
  return (
    <CommunityFeed
      settings={settings}
      look={look}
      initial={initial}
      summary={summary}
      openJobs={openJobs}
      onOff={onOff}
    />
  );
}

/** Links for someone who came while it's off */
export function OffLinks() {
  return (
    <Link href={ROUTES.PUBLIC.JOBS} className={buttonVariants({ variant: 'primary' })}>
      Browse jobs
    </Link>
  );
}

export function FeedClosed({ message }: { message: string }) {
  const early = useEarlyLook();
  const onOff = useSwitchedOff();
  if (!early) {
    return (
      <FeedOff message={message}>
        <OffLinks />
      </FeedOff>
    );
  }
  return (
    <CommunityFeed
      settings={early}
      look={readLook(undefined, early)}
      initial={null}
      summary={null}
      preview
      onOff={onOff}
    />
  );
}
