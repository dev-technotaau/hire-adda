'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { dropBackup, keepBackup, readBackup, type Backup } from '@/lib/community/draft-backup';
import { isStarted, sameContent } from '@/lib/community/post-content';
import { communityAdmin } from '@/services/community-admin.service';
import type { ApiError } from '@/types/api';
import type {
  MediaView,
  PostContent,
  PostStatus,
  SavedState,
  StaffPost,
} from '@/types/community-admin';

/**
 * A post being written, and how it's saved (docs/community-feed/PLAN.md 6.2,
 * 7.3).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Saves happen one at a time, each from the version the last one returned.
 * So the editor can't overtake itself, and if anyone else has saved since,
 * the server refuses and it stops, instead of replacing their work.
 *
 * Every change is also kept in this browser until the server has it
 * (draft-backup.ts). A draft is saved as it is. Any other post's changes are
 * kept apart as "unsaved edits" until Update post, so visitors never see
 * them half done.
 */

export type SaveStatus =
  /** Nothing has been typed in a new post yet */
  | 'new'
  | 'unsaved'
  | 'saving'
  | 'saved'
  /** The connection dropped: it tries again by itself */
  | 'offline'
  /** The server refused it; the next change tries again */
  | 'failed'
  /** Someone else changed, moved or deleted the post: nothing more is saved */
  | 'conflict';

/** Saved this long after the last change, or this long after the first one */
const PAUSE_MS = 1_500;
const LONGEST_MS = 10_000;
/** How long to wait before trying again when the connection drops */
const RETRY_MS = [4_000, 10_000, 30_000];

const CONFLICTS = new Set([
  'STALE_WRITE',
  'COMMUNITY_POST_NOT_FOUND',
  'COMMUNITY_POST_ID_TAKEN',
  'COMMUNITY_MOVE_REFUSED',
  'ALREADY_PUBLISHED',
  'COMMUNITY_TYPE_FIXED',
]);

export interface EditorStart {
  /** The post's id; for a new post, the one it will be saved under */
  id: string;
  content: PostContent;
  media: Record<string, MediaView>;
  /** Null: it has never been saved */
  state: SavedState | null;
  /** The id of whoever saved it last, if that's known */
  savedBy: string | null;
}

/** Changes this browser kept that the server doesn't have */
export interface Found extends Backup {
  /**
   * Someone else has saved the post since, so bringing these back would undo
   * their work. They can only be kept apart, as a new draft.
   */
  apart: boolean;
}

/**
 * Whether changes kept here can go onto the post as it is now. Either nobody
 * has saved it since they were made, or this person did: a save that was on
 * its way as the page closed. Its time alone can't tell, as pinning or
 * moving a post changes it too.
 */
function fits(backup: Backup, { state, savedBy }: EditorStart, me: string | null): boolean {
  if (!state) return true;
  if (backup.version === state.version && backup.pendingAt === state.pendingAt) return true;
  const savedAt = new Date(state.pendingAt ?? state.updatedAt).getTime();
  return me !== null && savedBy === me && backup.at > savedAt;
}

export const startFrom = (post: StaffPost): EditorStart => ({
  id: post.id,
  content: post.edits ?? post.content,
  media: post.media,
  state: {
    id: post.id,
    number: post.number,
    status: post.status,
    version: post.version,
    url: post.url,
    updatedAt: post.updatedAt,
    scheduledAt: post.scheduledAt,
    pendingAt: post.pending?.at ?? null,
  },
  savedBy: (post.pending ? post.pending.by : post.updatedBy)?.id ?? null,
});

type Change = Partial<PostContent> | ((content: PostContent) => PostContent);

/** `me`: who's signed in */
export function usePostEditor(start: EditorStart, me: string | null) {
  const { id } = start;
  const [content, setContent] = useState(start.content);
  const [media, setMedia] = useState(start.media);
  const [state, setState] = useState(start.state);
  const [status, setStatus] = useState<SaveStatus>(start.state ? 'saved' : 'new');
  const [problem, setProblem] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  /** Changes from this browser that never reached the server, to offer back */
  const [found, setFound] = useState<Found | null>(null);

  // What the saves below work from: always the latest, whenever they run
  const now = useRef({ content: start.content, state: start.state, stopped: false });
  /** What the server has */
  const kept = useRef(start.state ? start.content : null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const firstChange = useRef<number | null>(null);
  const tries = useRef(0);
  /** When the changes being offered back were made */
  const offered = useRef<number | null>(null);

  /** Something here isn't on the server yet */
  const dirty = status !== 'saved' && status !== 'new';

  // Offer back what a closed tab or a lost connection left behind
  useEffect(() => {
    const backup = readBackup(id);
    if (!backup) return;
    if (sameContent(backup.content, start.content)) dropBackup(id);
    else {
      offered.current = backup.at;
      // Told once the page is up, as it's only in this browser
      queueMicrotask(() => setFound({ ...backup, apart: !fits(backup, start, me) }));
    }
    // Only when the editor opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  /** One save at a time, in order. */
  const inTurn = useCallback(<T>(work: () => Promise<T>): Promise<T> => {
    const next = chain.current.then(work, work);
    chain.current = next.catch(() => undefined);
    return next;
  }, []);

  /** Record what the server now has. */
  const accept = useCallback(
    (next: SavedState, sent: PostContent) => {
      now.current.state = next;
      kept.current = sent;
      tries.current = 0;
      firstChange.current = null;
      setState(next);
      setProblem(null);
      setSavedAt(Date.now());
      const { content: latest } = now.current;
      if (latest === sent) {
        // Changes still being offered back stay until they're brought back or discarded
        if (readBackup(id)?.at !== offered.current) dropBackup(id);
        setStatus('saved');
      } else {
        // What was typed meanwhile is now on top of this save
        const { version, pendingAt } = next;
        keepBackup(id, { content: latest, at: Date.now(), version, pendingAt });
        setStatus('unsaved');
      }
    },
    [id],
  );

  /** What went wrong with a save, and whether it stops them. */
  const refuse = useCallback((err: unknown) => {
    const { code, statusCode = 0 } = (err ?? {}) as Partial<ApiError>;
    if (code && CONFLICTS.has(code)) {
      now.current.stopped = true;
      setStatus('conflict');
      setProblem(errorMessage(err));
      return 'conflict' as const;
    }
    if (statusCode === 0 || statusCode === 408 || statusCode === 429 || statusCode >= 500) {
      setStatus('offline');
      setProblem(null);
      return 'offline' as const;
    }
    setStatus('failed');
    setProblem(errorMessage(err));
    return 'failed' as const;
  }, []);

  /** Save what has been typed, unless the server already has it. */
  const autosave = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    return inTurn(async () => {
      const { content: sent, state: from, stopped } = now.current;
      if (stopped || sent === kept.current) return;
      if (!from && !isStarted(sent)) return;
      setStatus('saving');
      try {
        if (!from) accept(await communityAdmin.create(id, sent), sent);
        else {
          accept(
            await communityAdmin.autosave(id, {
              content: sent,
              version: from.version,
              pendingAt: from.pendingAt,
            }),
            sent,
          );
        }
      } catch (err) {
        if (refuse(err) === 'offline') {
          const wait = RETRY_MS[Math.min(tries.current, RETRY_MS.length - 1)];
          tries.current += 1;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void autosave(), wait);
        }
      }
    });
  }, [accept, id, inTurn, refuse]);

  /** Save after a wait, in place of any that was already due. */
  const saveIn = useCallback(
    (ms: number) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void autosave(), ms);
    },
    [autosave],
  );

  /** Change the post. It's kept in this browser now, and saved after a pause. */
  const change = useCallback(
    (make: Change) => {
      const before = now.current.content;
      const next = typeof make === 'function' ? make(before) : { ...before, ...make };
      if (next === before) return;
      now.current.content = next;
      setContent(next);
      if (now.current.stopped) return;
      setStatus((old) => (old === 'saving' || old === 'offline' ? old : 'unsaved'));
      keepBackup(id, {
        content: next,
        at: Date.now(),
        version: now.current.state?.version ?? null,
        pendingAt: now.current.state?.pendingAt ?? null,
      });
      firstChange.current ??= Date.now();
      const left = LONGEST_MS - (Date.now() - firstChange.current);
      saveIn(Math.max(0, Math.min(PAUSE_MS, left)));
    },
    [id, saveIn],
  );

  /**
   * Save, publish or schedule what's in the editor, after any save that's
   * already on its way. `send` gets the content and the version to send it
   * from. It's saved as a draft first if it never has been.
   */
  const commit = useCallback(
    <T extends { state: SavedState }>(
      send: (id: string, content: PostContent, from: SavedState) => Promise<T>,
    ): Promise<T> => {
      clearTimeout(timer.current);
      return inTurn(async () => {
        if (now.current.stopped) {
          throw new Error('This post has changed since you opened it. Reload it first.');
        }
        const sent = now.current.content;
        setStatus('saving');
        try {
          let from = now.current.state;
          if (!from) {
            from = await communityAdmin.create(id, sent);
            accept(from, sent);
            setStatus('saving');
          }
          const result = await send(id, sent, from);
          accept(result.state, sent);
          return result;
        } catch (err) {
          const { code } = (err ?? {}) as Partial<ApiError>;
          // A failed check isn't a failed save: the post is still there to fix
          const why = code === 'COMMUNITY_CHECKS' ? 'checks' : refuse(err);
          if (why === 'checks' || why === 'offline') {
            if (now.current.content === kept.current) {
              // The server has it all: only sending it failed
              setStatus('saved');
            } else {
              if (why === 'checks') setStatus('unsaved');
              saveIn(why === 'checks' ? PAUSE_MS : RETRY_MS[0]);
            }
          }
          throw err;
        }
      });
    },
    [accept, id, inTurn, refuse, saveIn],
  );

  /** Start again from what's on the server (after a conflict, or restoring a version). */
  const reset = useCallback(
    (from: EditorStart) => {
      clearTimeout(timer.current);
      dropBackup(id);
      now.current = { content: from.content, state: from.state, stopped: false };
      kept.current = from.content;
      tries.current = 0;
      firstChange.current = null;
      setContent(from.content);
      setMedia(from.media);
      setState(from.state);
      setStatus('saved');
      setProblem(null);
      setFound(null);
    },
    [id],
  );

  const restoreFound = useCallback(() => {
    if (!found || found.apart) return;
    change(() => found.content);
    setFound(null);
  }, [change, found]);

  /** They're discarded, or were kept as a new draft. */
  const ignoreFound = useCallback(() => {
    // Anything typed since has taken their place in this browser
    if (found && readBackup(id)?.at === found.at) dropBackup(id);
    setFound(null);
  }, [found, id]);

  const addMedia = useCallback(
    (view: MediaView) => setMedia((all) => ({ ...all, [view.id]: view })),
    [],
  );

  /** Whether the server has everything. Right even before the page has redrawn. */
  const isSaved = useCallback((): boolean => {
    const { content: latest, state: saved } = now.current;
    return latest === kept.current || (!saved && !isStarted(latest));
  }, []);

  // Back online: save straight away instead of waiting for the next try
  useEffect(() => {
    const retry = () => {
      tries.current = 0;
      void autosave();
    };
    // Hiding the tab is often the last chance on a phone
    const hidden = () => {
      if (document.visibilityState === 'hidden') void autosave();
    };
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', hidden);
      // Leaving the page: one last save, with this browser's copy behind it
      clearTimeout(timer.current);
      void autosave();
    };
  }, [autosave]);

  const postStatus: PostStatus = state?.status ?? 'DRAFT';

  return useMemo(
    () => ({
      id,
      content,
      media,
      state,
      postStatus,
      /** It's not a draft, so its changes wait for "Update post" */
      isLive: postStatus !== 'DRAFT',
      status,
      problem,
      savedAt,
      dirty,
      found,
      change,
      addMedia,
      isSaved,
      autosave,
      commit,
      reset,
      restoreFound,
      ignoreFound,
    }),
    [
      id,
      content,
      media,
      state,
      postStatus,
      status,
      problem,
      savedAt,
      dirty,
      found,
      change,
      addMedia,
      isSaved,
      autosave,
      commit,
      reset,
      restoreFound,
      ignoreFound,
    ],
  );
}

export type PostEditor = ReturnType<typeof usePostEditor>;
