'use client';

import { useEffect, useState } from 'react';
import {
  Download,
  X,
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

interface MessageAttachmentProps {
  message: WaMessage;
  outbound: boolean;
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
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/3gpp': '3gp',
    'video/quicktime': 'mov',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/ogg': 'ogg',
    'audio/aac': 'aac',
    'audio/amr': 'amr',
    'audio/wav': 'wav',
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

/** Caption rendered beneath media (WhatsApp-style). */
function Caption({ text }: { text: string }) {
  return (
    <p className="mt-1.5 text-sm break-words whitespace-pre-wrap text-[var(--text)]">{text}</p>
  );
}

/** Subtle icon-only download affordance for image/video/audio. */
function DownloadIconLink({ src, filename }: { src: string; filename: string }) {
  return (
    <a
      href={src}
      download={filename}
      aria-label="Download"
      title="Download"
      className={cn(
        'absolute top-1.5 right-1.5 z-10 inline-flex items-center justify-center rounded-md',
        'bg-black/45 p-1.5 text-white opacity-80 transition-opacity hover:opacity-100',
      )}
      onClick={(e) => e.stopPropagation()}
    >
      <Download className="h-4 w-4" />
    </a>
  );
}

export default function MessageAttachment({ message, outbound }: MessageAttachmentProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Close the lightbox on Escape.
  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  if (!message.mediaId) return null;

  const src = `/api/proxy${API.SUPER_ADMIN.WA_MEDIA(message.mediaId)}`;

  // Derive a filename: prefer the payload-provided one, else type + guessed ext.
  const payloadName = payloadString(message.payload, 'filename');
  const filename = payloadName || `${message.type.toLowerCase()}.${extFromMime(message.mediaMime)}`;

  // Optional human size from the payload, if present.
  const sizeBytes =
    payloadNumber(message.payload, 'fileSize') ?? payloadNumber(message.payload, 'size');
  const sizeLabel = sizeBytes ? humanSize(sizeBytes) : '';

  const caption = message.text && message.text.trim() ? message.text : null;
  const isSticker = message.type === 'STICKER';
  const isImage = message.type === 'IMAGE' || isSticker;
  const isVideo = message.type === 'VIDEO';
  const isAudio = message.type === 'AUDIO';

  // ── IMAGE / STICKER ──────────────────────────────────────────────────────
  if (isImage) {
    return (
      <>
        <div className="relative inline-block">
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label="View image"
            className="block overflow-hidden rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={caption || filename}
              loading="lazy"
              className={cn(
                'max-w-full rounded-lg object-contain',
                isSticker ? 'max-h-32' : 'max-h-72',
              )}
            />
          </button>
          {!isSticker && <DownloadIconLink src={src} filename={filename} />}
        </div>
        {caption && <Caption text={caption} />}

        {lightboxOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Image preview"
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4"
          >
            {/* Controls */}
            <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
              <a
                href={src}
                download={filename}
                aria-label="Download"
                title="Download"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center justify-center rounded-full bg-white/10 p-2.5 text-white transition-colors hover:bg-white/20"
              >
                <Download className="h-5 w-5" />
              </a>
              <button
                type="button"
                aria-label="Close"
                title="Close"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxOpen(false);
                }}
                className="inline-flex items-center justify-center rounded-full bg-white/10 p-2.5 text-white transition-colors hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={caption || filename}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
            />
          </div>
        )}
      </>
    );
  }

  // ── VIDEO ────────────────────────────────────────────────────────────────
  if (isVideo) {
    return (
      <>
        <div className="relative inline-block">
          <video src={src} controls preload="metadata" className="max-h-72 max-w-full rounded-lg" />
          <DownloadIconLink src={src} filename={filename} />
        </div>
        {caption && <Caption text={caption} />}
      </>
    );
  }

  // ── AUDIO (incl. voice messages) ───────────────────────────────────────────
  if (isAudio) {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <audio src={src} controls className="w-full min-w-[15rem]" />
          <a
            href={src}
            download={filename}
            aria-label="Download"
            title="Download"
            className="inline-flex shrink-0 items-center justify-center rounded-md p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
          >
            <Download className="h-4 w-4" />
          </a>
        </div>
        {caption && <Caption text={caption} />}
      </div>
    );
  }

  // ── DOCUMENT / any other media-bearing type → file card ────────────────────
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
          <p className="truncate text-sm font-medium text-[var(--text)]" title={filename}>
            {filename}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {[message.mediaMime?.split('/')[1]?.toUpperCase(), sizeLabel]
              .filter(Boolean)
              .join(' · ') || 'File'}
          </p>
        </div>
        <a
          href={src}
          download={filename}
          aria-label="Download"
          title="Download"
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-md border border-[var(--border)] p-2',
            'text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
          )}
        >
          <Download className="h-4 w-4" />
        </a>
      </div>
      {caption && <Caption text={caption} />}
    </div>
  );
}
