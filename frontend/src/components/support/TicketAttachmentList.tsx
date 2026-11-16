'use client';

/**
 * The files on a ticket message. Images show as previews (a small version
 * the API makes); everything opens in a new tab from bytes the API sends,
 * so no storage address ever reaches the browser (r2_bucket_is_public).
 */

import { useEffect, useState } from 'react';
import { FileText, Lock, Video } from 'lucide-react';
import { cn } from '@/lib/utils';
import { openDocumentInNewTab } from '@/lib/open-document';
import { showToast } from '@/components/ui/Toast';
import { formatBytes } from './SupportAttachmentInput';
import type { TicketAttachment } from '@/types/ticket';
import type { ApiError } from '@/types/api';
import Tooltip from '@/components/ui/Tooltip';

type Loader = (attachmentId: string, thumb: boolean) => Promise<Blob>;

function ImagePreview({ attachment, load }: { attachment: TicketAttachment; load: Loader }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    load(attachment.id, true)
      .then((b) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(b);
        setUrl(objectUrl);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.id, load]);

  if (failed) {
    return (
      <span className="flex h-24 w-32 items-center justify-center rounded-md bg-[var(--bg-secondary)] text-[11px] text-[var(--text-muted)]">
        Preview unavailable
      </span>
    );
  }
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={attachment.fileName}
      className="h-24 w-32 rounded-md border border-[var(--border)] object-cover"
    />
  ) : (
    <span className="h-24 w-32 animate-pulse rounded-md bg-[var(--bg-secondary)]" />
  );
}

export default function TicketAttachmentList({
  attachments,
  load,
  tone = 'light',
}: {
  attachments: TicketAttachment[] | undefined;
  load: Loader;
  /** On a dark (agent) bubble the file chips invert */
  tone?: 'light' | 'dark';
}) {
  if (!attachments?.length) return null;

  const open = async (a: TicketAttachment) => {
    try {
      await openDocumentInNewTab(() => load(a.id, false));
    } catch (e) {
      showToast.error((e as ApiError)?.message || "The file couldn't be opened");
    }
  };

  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {attachments.map((a) => (
        <li key={a.id}>
          <Tooltip content={`Open ${a.fileName}`}>
            <button type="button" onClick={() => open(a)} className="group block text-left">
              {a.isImage && a.mimeType !== 'image/gif' ? (
                <span className="relative block">
                  <ImagePreview attachment={a} load={load} />
                  {a.isInternal && (
                    <Lock className="absolute top-1 right-1 h-3.5 w-3.5 rounded bg-white/90 p-0.5 text-amber-600" />
                  )}
                </span>
              ) : (
                <span
                  className={cn(
                    'flex max-w-[240px] items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors',
                    tone === 'dark'
                      ? 'border-white/30 bg-white/10 text-white hover:bg-white/20'
                      : 'hover:border-primary border-[var(--border)] bg-white text-[var(--text)]',
                  )}
                >
                  {a.mimeType.startsWith('video/') ? (
                    <Video className="h-4 w-4 shrink-0" />
                  ) : (
                    <FileText className="h-4 w-4 shrink-0" />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{a.fileName}</span>
                    <span
                      className={cn(
                        'block text-[11px]',
                        tone === 'dark' ? 'text-white/70' : 'text-[var(--text-muted)]',
                      )}
                    >
                      {formatBytes(a.size)}
                      {a.isInternal ? ' · internal' : ''}
                    </span>
                  </span>
                </span>
              )}
            </button>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}
