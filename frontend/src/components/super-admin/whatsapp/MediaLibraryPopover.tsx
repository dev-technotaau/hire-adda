'use client';

import { useState, type RefObject } from 'react';
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, FolderOpen, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { useClickOutside } from '@/hooks/use-click-outside';
import { errorMessage } from '@/lib/api';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import { LibraryThumb } from '@/components/super-admin/whatsapp/MediaLibraryManager';
import type { WaMediaLibraryItem } from '@/types/whatsapp';

/** Where the library is managed */
const LIBRARY_PATH = '/super-admin/whatsapp/media-library';

const captionable = (kind: string) => kind !== 'audio' && kind !== 'sticker';

/**
 * The composer's media library: pick a saved file (a brochure, a price list, a
 * photo) and send it in this chat, with its caption or another one.
 */
export default function MediaLibraryPopover({
  containerRef,
  conversationId,
  onClose,
  onSent,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  conversationId: string;
  onClose: () => void;
  onSent: () => void;
}) {
  useClickOutside(containerRef, onClose, true);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<WaMediaLibraryItem | null>(null);
  const [caption, setCaption] = useState('');
  const listQ = useQuery({
    queryKey: ['wa-media-library', q.trim(), ''],
    queryFn: async () => (await svc.listMediaLibrary({ q: q.trim() || undefined })).data ?? [],
  });
  const sendM = useMutation({
    mutationFn: () =>
      svc.sendMediaLibraryItem(
        conversationId,
        (picked as WaMediaLibraryItem).id,
        caption.trim() || null,
      ),
    onSuccess: () => {
      showToast.success('Sent');
      onSent();
      onClose();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not send the file')),
  });
  const items = listQ.data ?? [];

  return (
    <div className="absolute bottom-14 left-3 z-20 max-h-[70dvh] w-80 max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-lg border border-[var(--border)] bg-white shadow-lg">
      <div className="sticky top-0 flex items-center gap-2 border-b border-[var(--border)] bg-white px-3 py-2">
        {picked ? (
          <button type="button" onClick={() => setPicked(null)} aria-label="Back to the library">
            <ArrowLeft className="h-4 w-4" />
          </button>
        ) : (
          <FolderOpen className="h-4 w-4 text-amber-500" aria-hidden />
        )}
        <span className="text-xs font-semibold text-[var(--text)]">Media library</span>
        <Link href={LIBRARY_PATH} className="text-primary ml-auto text-[11px] hover:underline">
          Manage
        </Link>
        <button type="button" onClick={onClose} aria-label="Close the media library">
          <X className="h-4 w-4" />
        </button>
      </div>

      {picked ? (
        <div className="space-y-2 p-3">
          <div className="flex items-center gap-2">
            <LibraryThumb item={picked} size="sm" />
            <p className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--text)]">
              {picked.title}
            </p>
          </div>
          {captionable(picked.kind) && (
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={3}
              maxLength={1024}
              placeholder="Caption"
              className="w-full rounded-md border border-[var(--border)] px-2 py-1.5 text-sm"
            />
          )}
          <div className="flex justify-end">
            <Button size="sm" isLoading={sendM.isPending} onClick={() => sendM.mutate()}>
              Send
            </Button>
          </div>
        </div>
      ) : (
        <div className="p-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name or tag"
            aria-label="Search the library"
            className="mb-2 w-full rounded-md border border-[var(--border)] px-2 py-1.5 text-sm"
          />
          {listQ.isLoading ? (
            <p className="p-2 text-xs text-[var(--text-muted)]">Loading…</p>
          ) : !items.length ? (
            <p className="p-2 text-xs text-[var(--text-muted)]">
              {q ? 'Nothing matches.' : 'No saved files yet. Add them under Manage.'}
            </p>
          ) : (
            <ul className="space-y-1">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setPicked(item);
                      setCaption(item.caption ?? '');
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[var(--bg-secondary)]"
                  >
                    <LibraryThumb item={item} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-[var(--text)]">
                        {item.title}
                      </span>
                      {item.tags.length > 0 && (
                        <span className="block truncate text-[10px] text-[var(--text-muted)]">
                          {item.tags.join(', ')}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
