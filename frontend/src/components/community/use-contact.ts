'use client';

import { useCallback, useRef, useState } from 'react';
import { showToast } from '@/components/ui/Toast';
import { communityApi } from '@/lib/community/api';
import type { CommunityPost } from '@/lib/community/types';
import { visitorCode } from '@/lib/community/visitor';
import { useCommunityUi, wasCancelled } from './CommunityUi';

/**
 * Show contact (docs/community-feed/PLAN.md 5.7, D2): one tap gets the same
 * post again, with its contact details, which were never in the page before.
 */
export function useContact(given: CommunityPost) {
  const { inert, attempt } = useCommunityUi();
  const [shown, setShown] = useState<CommunityPost | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  // The post can be edited or closed while the page is open
  const current =
    shown && shown.id === given.id && shown.editedAt === given.editedAt && !given.closed
      ? shown
      : null;
  const hidden = Boolean(given.contact) && !given.contacts && !current;

  const reveal = useCallback(async () => {
    if (inert || running.current) return;
    running.current = true;
    setBusy(true);
    try {
      setShown(await attempt((check) => communityApi.contact(given.id, visitorCode(), check)));
    } catch (err) {
      if (!wasCancelled(err)) showToast.error((err as Error).message);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [attempt, given.id, inert]);

  return {
    post: current ?? given,
    /** There are details the visitor hasn't asked for yet */
    hidden,
    /** They've just been shown */
    revealed: current !== null,
    busy,
    reveal,
  };
}

export type Contact = ReturnType<typeof useContact>;
