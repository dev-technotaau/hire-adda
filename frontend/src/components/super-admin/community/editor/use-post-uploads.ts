'use client';

import { useEffect } from 'react';
import type { MediaView, PostContent } from '@/types/community-admin';
import { useUploads, type Uploads } from './use-uploads';

/**
 * The post form's uploads (docs/community-feed/PLAN.md 6.2): each goes in
 * the post as it's sent, and a video gets a cover made from it. Ones that
 * were still being checked when the post was last open are followed too.
 */
export function usePostUploads({
  startMedia,
  addMedia,
  change,
}: {
  /** The post's uploads when it was opened */
  startMedia: Record<string, MediaView>;
  addMedia: (media: MediaView) => void;
  change: (make: (content: PostContent) => PostContent) => void;
}): Uploads {
  const uploads = useUploads({
    onAdded: (media, kind) => {
      addMedia(media);
      change((c) =>
        kind === 'PHOTO' || kind === 'VIDEO'
          ? { ...c, media: [...c.media, { id: media.id, alt: '', caption: '', coverId: null }] }
          : { ...c, files: [...c.files, { id: media.id, title: '' }] },
      );
    },
    onChanged: addMedia,
    onCover: (videoId, cover) => {
      addMedia(cover);
      change((c) => ({
        ...c,
        media: c.media.map((m) =>
          m.id === videoId && !m.coverId ? { ...m, coverId: cover.id } : m,
        ),
      }));
    },
  });

  const { watch } = uploads;
  useEffect(() => {
    Object.values(startMedia)
      .filter((m) => m.status === 'PROCESSING')
      .forEach((m) => watch(m.id));
    // Only when the form opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watch]);

  return uploads;
}
