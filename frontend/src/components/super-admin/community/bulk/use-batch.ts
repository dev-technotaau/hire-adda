'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { fileDateStamp, saveFile } from '@/lib/save-file';
import { communityBulk } from '@/services/community-bulk.service';
import type { ApiError } from '@/types/api';
import type { Batch } from '@/types/community-bulk';
import { COMMUNITY_KEYS } from '../keys';
import { isWorking } from './names';

/** A batch, and changing it. Each change answers with the batch as it is now. */

/** Past batches: add the page for one of them */
export const batchesKey = [...COMMUNITY_KEYS.imports, 'list'] as const;
export const batchKey = (id: string) => [...COMMUNITY_KEYS.imports, id] as const;
/** Its posts: add the status and page for one page of them */
export const itemsKey = (id: string) => [...batchKey(id), 'items'] as const;

/** How often it's checked while a background job is working on it */
const CHECK_EVERY = 3_000;

const MOVED_ON = new Set(['COMMUNITY_BATCH_MOVED_ON', 'COMMUNITY_BATCH_NOT_FOUND']);

export function useBatch(id: string) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: batchKey(id),
    queryFn: ({ signal }) => communityBulk.get(id, signal),
    staleTime: 5_000,
    refetchInterval: ({ state }) => (isWorking(state.data) ? CHECK_EVERY : false),
  });
  const { data: batch, refetch } = query;

  const show = useCallback((next: Batch) => client.setQueryData(batchKey(id), next), [client, id]);

  // Its posts, and the lists they're now in, when it moves on
  const status = batch?.status;
  const before = useRef(status);
  useEffect(() => {
    if (!status || before.current === status) return;
    const was = before.current;
    before.current = status;
    if (!was) return;
    void client.invalidateQueries({ queryKey: itemsKey(id) });
    void client.invalidateQueries({ queryKey: batchesKey });
    if (was === 'RUNNING' || status === 'UNDONE') {
      for (const queryKey of [
        COMMUNITY_KEYS.lists,
        COMMUNITY_KEYS.options,
        COMMUNITY_KEYS.calendar,
      ]) {
        void client.invalidateQueries({ queryKey });
      }
    }
  }, [client, id, status]);

  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  /**
   * Change the batch, show how it is now, and say what went wrong. One at a
   * time. False: it didn't work, or something else was still going.
   */
  const act = useCallback(
    async (
      work: () => Promise<Batch>,
      problem = 'It didn’t work. Please try again.',
    ): Promise<boolean> => {
      if (working.current) return false;
      working.current = true;
      setBusy(true);
      try {
        show(await work());
        return true;
      } catch (err) {
        showToast.error(errorMessage(err, problem));
        if (MOVED_ON.has((err as Partial<ApiError>).code ?? '')) void refetch();
        return false;
      } finally {
        working.current = false;
        setBusy(false);
      }
    },
    [refetch, show],
  );

  return { ...query, batch, show, act, busy };
}

export type BatchState = ReturnType<typeof useBatch>;

/** Download a batch's rows that have a problem, with what went wrong. */
export function useRowsToFix(id: string) {
  const [downloading, setDownloading] = useState(false);
  const download = async () => {
    setDownloading(true);
    try {
      saveFile(await communityBulk.failedRows(id), `bulk-post-rows-to-fix-${fileDateStamp()}.xlsx`);
    } catch (err) {
      showToast.error(errorMessage(err, 'The file couldn’t be made. Please try again.'));
    } finally {
      setDownloading(false);
    }
  };
  return { download, downloading };
}

/** What every batch needs: its columns, limits and samples. It only changes with a new version. */
export const useBulkSetup = () =>
  useQuery({
    queryKey: [...COMMUNITY_KEYS.imports, 'setup'],
    queryFn: communityBulk.setup,
    staleTime: Infinity,
  });
