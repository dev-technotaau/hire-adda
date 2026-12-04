'use client';

import { createContext, use, useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { communityBulk } from '@/services/community-bulk.service';
import type { SourcePreview } from '@/types/community-bulk';
import { batchKey } from './use-batch';

/**
 * Saving how a file becomes posts (PLAN.md 6.7). Each change shows straight
 * away and is saved after a moment, one save at a time. Before the posts are
 * made, the page waits for every save with `SetupSaves`.
 */

/** Each open file's way to save now. It answers false if it couldn't. */
export type SetupSaves = Set<() => Promise<boolean>>;
const SavesContext = createContext<SetupSaves | null>(null);
export const SetupSavesProvider = SavesContext.Provider;

const PAUSE_MS = 500;

export const sourceKey = (batchId: string, sourceId: string) =>
  [...batchKey(batchId), 'source', sourceId] as const;

export function useSetup<P extends SourcePreview>(batchId: string, preview: P) {
  type Setup = P['setup'];
  const { id } = preview;
  const client = useQueryClient();
  const saves = use(SavesContext);
  const [setup, setSetup] = useState<Setup>(preview.setup);
  const now = useRef({ setup: preview.setup as Setup, saved: true });
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  /** What the server has now: its count of posts shows on the batch too */
  const keep = useCallback(
    (next: SourcePreview) => {
      client.setQueryData<SourcePreview>(sourceKey(batchId, id), (old) =>
        // A chat's messages stay as they're being shown
        old?.kind === 'CHAT' && next.kind === 'CHAT'
          ? { ...old, posts: next.posts, setup: next.setup }
          : next,
      );
      void client.invalidateQueries({ queryKey: batchKey(batchId), exact: true });
    },
    [batchId, client, id],
  );

  const inTurn = useCallback((work: () => Promise<boolean>): Promise<boolean> => {
    chain.current = chain.current.then(work).catch((err: unknown) => {
      showToast.error(errorMessage(err, 'That couldn’t be saved. Please try again.'));
      return false;
    });
    return chain.current;
  }, []);

  /** Save it now, if it has changed since the last save. */
  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    return inTurn(async () => {
      if (now.current.saved) return true;
      const sent = now.current.setup;
      const next = await communityBulk.saveSetup(batchId, id, sent);
      if (now.current.setup === sent) now.current.saved = true;
      keep(next);
      return true;
    });
  }, [batchId, id, inTurn, keep]);

  const change = useCallback(
    (next: Setup) => {
      now.current = { setup: next, saved: false };
      setSetup(next);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), PAUSE_MS);
    },
    [flush],
  );

  /** Have the server work it out again from this, and show what it says. */
  const suggest = useCallback(
    (input: object): Promise<boolean> => {
      clearTimeout(timer.current);
      return inTurn(async () => {
        const next = await communityBulk.saveSetup(batchId, id, input);
        now.current = { setup: next.setup as Setup, saved: true };
        setSetup(next.setup as Setup);
        keep(next);
        return true;
      });
    },
    [batchId, id, inTurn, keep],
  );

  useEffect(() => {
    saves?.add(flush);
    return () => {
      saves?.delete(flush);
      // Closing it, or leaving the page
      void flush();
    };
  }, [flush, saves]);

  return { setup, change, suggest };
}
