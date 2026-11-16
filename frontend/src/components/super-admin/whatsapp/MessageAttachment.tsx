'use client';

import {
  Download,
  FileText,
  FileImage,
  FileVideo,
  FileAudio,
  FileSpreadsheet,
  File as FileIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { API } from '@/constants/api';
import type { WaMessage } from '@/types/whatsapp';
import MessageImage from './MessageImage';
import MessageVideo from './MessageVideo';
import MessageAudio from './MessageAudio';
import Tooltip from '@/components/ui/Tooltip';

interface MessageAttachmentProps {
  message: WaMessage;
  outbound: boolean;
  /**
   * Name to show on the file card, overriding the one read off the payload.
   *
   * A TEMPLATE row's payload is the record of the template send, not a Meta media
   * callback, so the DOCUMENT header's filename lives under `values` there — and
   * without it a sent brochure showed up on the operator's side as "template.bin".
   */
  filename?: string;
}

/** Defensive read of a string field off an `unknown` payload. */
function payloadString(payload: unknown, key: string): string | null {
  if (payload && typeof payload === 'object' && key in payload) {
    const v = (payload as Record<string, unknown>)[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

/** Defensive read of a numeric field off an `unknown` payload. */
function payloadNumber(payload: unknown, key: string): number | null {
  if (payload && typeof payload === 'object' && key in payload) {
    const v = (payload as Record<string, unknown>)[key];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

/** Guess a sensible file extension from a MIME type. */
function extFromMime(mime: string | null): string {
  if (!mime) return 'bin';
  const map: Record<string, string> = {
    'application/pdf': 'pdf',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.ms-powerpoint': 'ppt',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
    'text/plain': 'txt',
    'text/csv': 'csv',
    'application/zip': 'zip',
  };
  if (map[mime]) return map[mime];
  // Fall back to the subtype (e.g. "application/x-foo" → "foo").
  const sub = mime.split('/')[1];
  return sub ? sub.replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'bin' : 'bin';
}

/** Human-readable byte size. */
function humanSize(bytes: number): string {
  if (bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val % 1 === 0 ? val : val.toFixed(1)} ${units[i]}`;
}

/** Pick a file-card icon based on the MIME type. */
function iconForMime(mime: string | null) {
  const cls = 'h-7 w-7 shrink-0';
  if (!mime) return <FileIcon className={cls} />;
  if (mime.startsWith('image/')) return <FileImage className={cls} />;
  if (mime.startsWith('video/')) return <FileVideo className={cls} />;
  if (mime.startsWith('audio/')) return <FileAudio className={cls} />;
  if (mime === 'application/pdf') return <FileText className={cls} />;
  if (mime.includes('spreadsheet') || mime.includes('excel') || mime === 'text/csv')
    return <FileSpreadsheet className={cls} />;
  if (mime.includes('word') || mime.startsWith('text/')) return <FileText className={cls} />;
  return <FileIcon className={cls} />;
}

/**
 * Routes a media message to the right rich renderer: images/stickers, video, and
 * audio (voice notes + audio files) each have their own custom player/loader;
 * everything else (documents and any other file type) falls back to a download
 * card here.
 */
export default function MessageAttachment({
  message,
  outbound,
  filename: filenameOverride,
}: MessageAttachmentProps) {
  if (!message.mediaId) return null;

  if (message.type === 'IMAGE' || message.type === 'STICKER') {
    return <MessageImage message={message} outbound={outbound} />;
  }
  if (message.type === 'VIDEO') {
    return <MessageVideo message={message} outbound={outbound} />;
  }
  if (message.type === 'AUDIO') {
    return <MessageAudio message={message} outbound={outbound} />;
  }

  // ── DOCUMENT / any other media-bearing type → file card ────────────────────
  const src = `/api/proxy${API.SUPER_ADMIN.WA_MEDIA(message.mediaId)}`;
  const payloadName = filenameOverride?.trim() || payloadString(message.payload, 'filename');
  const filename = payloadName || `${message.type.toLowerCase()}.${extFromMime(message.mediaMime)}`;
  const sizeBytes =
    payloadNumber(message.payload, 'fileSize') ?? payloadNumber(message.payload, 'size');
  const sizeLabel = sizeBytes ? humanSize(sizeBytes) : '';
  const caption = message.text && message.text.trim() ? message.text : null;

  return (
    <div className="flex flex-col">
      <div
        className={cn(
          'flex max-w-xs items-center gap-3 rounded-lg border border-[var(--border)] p-2.5',
          outbound ? 'bg-[var(--bg)]' : 'bg-[var(--bg-secondary)]',
        )}
      >
        <span className="text-[var(--text-muted)]">{iconForMime(message.mediaMime)}</span>
        <div className="min-w-0 flex-1">
          <Tooltip content={filename}>
            <p dir="auto" className="truncate text-sm font-medium text-[var(--text)]">
              {filename}
            </p>
          </Tooltip>
          <p className="text-xs text-[var(--text-muted)]">
            {[message.mediaMime?.split('/')[1]?.toUpperCase(), sizeLabel]
              .filter(Boolean)
              .join(' · ') || 'File'}
          </p>
          {/* Archival gave up: once Meta's own ~30-day copy expires the file is
              gone, and a download button that simply 404s later tells the
              operator nothing about why. */}
          {message.mediaArchiveStatus === 'FAILED' && (
            <p className="text-xs text-amber-600">Not archived — may no longer be available</p>
          )}
        </div>
        <Tooltip content="Download" inline className="shrink-0">
          <a
            href={src}
            download={filename}
            aria-label="Download"
            className={cn(
              'inline-flex items-center justify-center rounded-md border border-[var(--border)] p-2',
              'text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
            )}
          >
            <Download className="h-4 w-4" />
          </a>
        </Tooltip>
      </div>
      {caption && (
        <p
          className={cn(
            'mt-1.5 text-sm break-words whitespace-pre-wrap',
            // The caption sits OUTSIDE the file card, directly on the bubble —
            // which is emerald-600 with white text when outbound. Hard-coding
            // --text (#0f172a, defined unconditionally) rendered it near-black
            // on dark green. MessageImage and MessageVideo already branch here.
            outbound ? 'text-white' : 'text-[var(--text)]',
          )}
          dir="auto"
        >
          {caption}
        </p>
      )}
    </div>
  );
}
