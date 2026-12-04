'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { blobToMp3 } from '@/lib/audio-to-mp3';
import { readAudioLength, readVideo } from '@/lib/community/video-cover';
import { uploadDirect, uploadPhoto, waitForMedia } from '@/services/community-admin.service';
import type { MediaView } from '@/types/community-admin';

/**
 * The post editor's uploads (docs/community-feed/PLAN.md 6.2, 7.4). Two go
 * at a time. They're added to the post in the order they were chosen, however
 * long each takes, and each can be cancelled or tried again.
 *
 * Videos, audio and files are added as soon as they've been sent, while the
 * server checks them. That way they're in the saved draft even if the page
 * closes first.
 */

export type UploadKind = 'PHOTO' | 'VIDEO' | 'AUDIO' | 'FILE';

export interface PendingUpload {
  key: string;
  kind: UploadKind;
  name: string;
  size: number;
  stage: 'waiting' | 'preparing' | 'sending' | 'failed';
  /** 0 to 100 */
  progress: number;
  error: string | null;
}

export interface UploadHandlers {
  /** A new upload to put in the post */
  onAdded: (media: MediaView, kind: UploadKind) => void;
  /** One in the post has been checked: it's ready, or refused */
  onChanged: (media: MediaView) => void;
  /** A cover picture made from a video */
  onCover: (videoId: string, cover: MediaView) => void;
}

const AT_ONCE = 2;

const isAbort = (err: unknown): boolean =>
  (err as { name?: string } | null)?.name === 'AbortError' ||
  (err as { name?: string } | null)?.name === 'CanceledError';

/** Audio that phones can play as it is; anything else is turned into MP3 first */
const PLAYS_EVERYWHERE = /\.(?:mp3|m4a)$/i;

const asMp3 = (name: string): string => `${name.replace(/\.[^.]+$/, '') || 'audio'}.mp3`;

export function useUploads(handlers: UploadHandlers) {
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const files = useRef(new Map<string, { file: File; kind: UploadKind }>());
  const cancels = useRef(new Map<string, AbortController>());
  const checking = useRef(new Map<string, AbortController>());
  const working = useRef(0);
  const waiting = useRef<Array<() => void>>([]);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });

  // Leaving the page stops what's still being sent; what has been sent is in the draft
  useEffect(() => {
    const sending = cancels.current;
    const checks = checking.current;
    return () => {
      sending.forEach((c) => c.abort());
      checks.forEach((c) => c.abort());
    };
  }, []);

  const patch = useCallback(
    (key: string, change: Partial<PendingUpload>) =>
      setPending((list) => list.map((u) => (u.key === key ? { ...u, ...change } : u))),
    [],
  );
  const drop = useCallback((key: string) => {
    files.current.delete(key);
    cancels.current.delete(key);
    setPending((list) => list.filter((u) => u.key !== key));
  }, []);

  /** Wait for one that's being checked, and say how it went. */
  const watch = useCallback((id: string) => {
    if (checking.current.has(id)) return;
    const stop = new AbortController();
    checking.current.set(id, stop);
    waitForMedia(id, stop.signal)
      .then((media) => latest.current.onChanged(media))
      // Still being checked, or gone: the post's own checks say so before it's posted
      .catch(() => undefined)
      .finally(() => checking.current.delete(id));
  }, []);

  const inTurn = useCallback(async <T>(work: () => Promise<T>): Promise<T> => {
    if (working.current >= AT_ONCE) {
      await new Promise<void>((resolve) => waiting.current.push(resolve));
    } else working.current += 1;
    try {
      return await work();
    } finally {
      const next = waiting.current.shift();
      if (next) next();
      else working.current -= 1;
    }
  }, []);

  /** Send one file. Null when it was cancelled or refused (its row says why). */
  const send = useCallback(
    async (
      key: string,
    ): Promise<{ media: MediaView; kind: UploadKind; cover: Blob | null } | null> => {
      const item = files.current.get(key);
      const cancel = cancels.current.get(key);
      if (!item || !cancel || cancel.signal.aborted) return null;
      const { signal } = cancel;
      const onProgress = (progress: number) => patch(key, { stage: 'sending', progress });
      try {
        patch(key, { stage: 'preparing', progress: 0, error: null });
        if (item.kind === 'PHOTO') {
          const media = await uploadPhoto(item.file, item.file.name, { onProgress, signal });
          return { media, kind: item.kind, cover: null };
        }
        if (item.kind === 'VIDEO') {
          const { measured, cover } = await readVideo(item.file);
          const media = await uploadDirect(item.file, item.file.name, 'VIDEO', {
            measured,
            onProgress,
            signal,
          });
          return { media, kind: item.kind, cover };
        }
        if (item.kind === 'AUDIO') {
          let sound: Blob = item.file;
          let { name } = item.file;
          if (!PLAYS_EVERYWHERE.test(name)) {
            try {
              sound = await blobToMp3(item.file, {
                onProgress: (ratio) => patch(key, { progress: Math.round(ratio * 100) }),
              });
            } catch {
              throw new Error(
                'This browser couldn’t read the audio. Save it as an MP3, and add that.',
              );
            }
            name = asMp3(name);
            signal.throwIfAborted();
          }
          const durationMs = await readAudioLength(sound);
          const media = await uploadDirect(sound, name, 'AUDIO', {
            measured: { durationMs },
            onProgress,
            signal,
          });
          return { media, kind: item.kind, cover: null };
        }
        const media = await uploadDirect(item.file, item.file.name, 'FILE', {
          onProgress,
          signal,
        });
        return { media, kind: item.kind, cover: null };
      } catch (err) {
        if (isAbort(err) || signal.aborted) drop(key);
        else {
          patch(key, {
            stage: 'failed',
            error: errorMessage(err, 'It couldn’t be uploaded. Please try again.'),
          });
        }
        return null;
      }
    },
    [drop, patch],
  );

  /** Put one that has been sent into the post, then its cover. */
  const settle = useCallback(
    async (key: string, sent: Awaited<ReturnType<typeof send>>) => {
      if (!sent) return;
      latest.current.onAdded(sent.media, sent.kind);
      drop(key);
      if (sent.media.status === 'PROCESSING') watch(sent.media.id);
      if (sent.cover) {
        try {
          const cover = await uploadPhoto(sent.cover, 'Video cover.jpg', { as: 'PICTURE' });
          latest.current.onCover(sent.media.id, cover);
        } catch {
          // The video works without a cover, and staff can choose one
        }
      }
    },
    [drop, watch],
  );

  const run = useCallback(
    async (keys: string[]) => {
      const sending = keys.map((key) => inTurn(() => send(key)));
      // Added in the order they were chosen, as each one before them is done
      for (const [i, key] of keys.entries()) await settle(key, await sending[i]);
    },
    [inTurn, send, settle],
  );

  const add = useCallback(
    (chosen: Array<{ file: File; kind: UploadKind }>) => {
      if (chosen.length === 0) return;
      const items = chosen.map(({ file, kind }) => {
        const key = crypto.randomUUID();
        files.current.set(key, { file, kind });
        cancels.current.set(key, new AbortController());
        return {
          key,
          kind,
          name: file.name,
          size: file.size,
          stage: 'waiting' as const,
          progress: 0,
          error: null,
        };
      });
      setPending((list) => [...list, ...items]);
      void run(items.map((item) => item.key));
    },
    [run],
  );

  const retry = useCallback(
    (key: string) => {
      if (!files.current.has(key)) return;
      cancels.current.set(key, new AbortController());
      patch(key, { stage: 'waiting', progress: 0, error: null });
      void run([key]);
    },
    [patch, run],
  );

  const cancel = useCallback(
    (key: string) => {
      cancels.current.get(key)?.abort();
      drop(key);
    },
    [drop],
  );

  return {
    pending,
    /** Anything still being sent (a failed one isn't) */
    busy: pending.some((u) => u.stage !== 'failed'),
    add,
    retry,
    cancel,
    watch,
  };
}

export type Uploads = ReturnType<typeof useUploads>;
