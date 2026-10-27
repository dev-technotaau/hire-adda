'use client';

/**
 * Files and screenshots for a help desk form.
 *
 * Four ways in: choose files, drag them onto the box, paste an image
 * (Ctrl/Cmd+V anywhere in the form), or "Capture screen", which asks the
 * browser for one frame of a tab or window the person picks (nothing is
 * recorded, and the browser asks first). Big captures are re-encoded as
 * JPEG so they upload quickly.
 *
 * The limits mirror the API's (support-attachment.service): signed-in
 * people 5 files of 10 MB, guests 3 files of 5 MB, and the whole request
 * stays under the 20 MB the ingress accepts. The server re-checks every
 * file's real type from its bytes.
 */

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Camera, FileText, ImageIcon, Paperclip, Video, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PendingAttachment } from '@/types/ticket';

export interface AttachmentLimits {
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
  allowVideo: boolean;
}

export const SIGNED_IN_ATTACHMENT_LIMITS: AttachmentLimits = {
  maxFiles: 5,
  maxFileBytes: 10 * 1024 * 1024,
  maxTotalBytes: 18 * 1024 * 1024,
  allowVideo: true,
};

export const GUEST_ATTACHMENT_LIMITS: AttachmentLimits = {
  maxFiles: 3,
  maxFileBytes: 5 * 1024 * 1024,
  maxTotalBytes: 12 * 1024 * 1024,
  allowVideo: false,
};

const BASE_ACCEPT =
  'image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,text/csv,.log,.txt,.csv,.doc,.docx,.xls,.xlsx';
const ALLOWED =
  /^(image\/(png|jpe?g|webp|gif)|application\/(pdf|msword|vnd\.ms-excel|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet))|text\/(plain|csv))$/i;
const ALLOWED_EXT = /\.(png|jpe?g|webp|gif|pdf|txt|log|csv|docx?|xlsx?)$/i;
const VIDEO = /^video\/(mp4|webm)$/i;

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** One frame of a tab or window the person picks, as an image file. */
async function captureScreenFrame(): Promise<File | null> {
  const media = navigator.mediaDevices as MediaDevices & {
    getDisplayMedia?: (opts: unknown) => Promise<MediaStream>;
  };
  if (!media?.getDisplayMedia) return null;
  const stream = await media.getDisplayMedia({
    video: { displaySurface: 'browser' },
    audio: false,
    // Chrome: offer "this tab" first
    preferCurrentTab: true,
  });
  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    // A moment for the picker overlay to leave the frame
    await new Promise((r) => setTimeout(r, 350));
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    let blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (blob && blob.size > 2 * 1024 * 1024) {
      blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    }
    if (!blob) return null;
    const ext = blob.type === 'image/jpeg' ? 'jpg' : 'png';
    return new File([blob], `screenshot-${stamp()}.${ext}`, { type: blob.type });
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

interface SupportAttachmentInputProps {
  value: PendingAttachment[];
  onChange: (next: PendingAttachment[]) => void;
  limits: AttachmentLimits;
  disabled?: boolean;
  /** Pastes anywhere inside this element add images too (defaults to this control) */
  pasteTargetRef?: RefObject<HTMLElement | null>;
  /** Hide a modal or panel while the screen is captured, then show it again */
  onCaptureStart?: () => void;
  onCaptureEnd?: () => void;
  compact?: boolean;
  label?: string;
  hint?: string;
}

export default function SupportAttachmentInput({
  value,
  onChange,
  limits,
  disabled,
  pasteTargetRef,
  onCaptureStart,
  onCaptureEnd,
  compact,
  label = 'Screenshots or files',
  hint,
}: SupportAttachmentInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [canCapture, setCanCapture] = useState(false);
  const valueRef = useRef(value);

  useEffect(() => {
    // Desktop browsers only (phones have no screen-share picker), and only
    // where the page's Permissions-Policy lets it ask
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    type PolicyApi = { allowsFeature?: (feature: string) => boolean };
    const doc = document as Document & { permissionsPolicy?: PolicyApi; featurePolicy?: PolicyApi };
    const policy = doc.permissionsPolicy ?? doc.featurePolicy;
    const allowed = policy?.allowsFeature ? policy.allowsFeature('display-capture') : true;
    setCanCapture(!!(media && 'getDisplayMedia' in media) && allowed && window.isSecureContext);
  }, []);

  // Free the preview URL of every file that left the list (removed here, or
  // cleared by the form after sending), and all of them on unmount
  useEffect(() => {
    const kept = new Set(value.map((a) => a.id));
    valueRef.current.forEach((a) => {
      if (!kept.has(a.id) && a.previewUrl) URL.revokeObjectURL(a.previewUrl);
    });
    valueRef.current = value;
  }, [value]);
  useEffect(
    () => () => {
      valueRef.current.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
    },
    [],
  );

  const add = useCallback(
    (files: File[], kind: 'SCREENSHOT' | 'FILE' = 'FILE') => {
      setError(null);
      const current = valueRef.current;
      const next = [...current];
      for (const file of files) {
        const okType =
          ALLOWED.test(file.type) ||
          (limits.allowVideo && VIDEO.test(file.type)) ||
          (!file.type && ALLOWED_EXT.test(file.name)) ||
          (file.type === 'application/octet-stream' && ALLOWED_EXT.test(file.name));
        if (!okType) {
          setError(
            `${file.name} isn't a supported file. Send images, PDFs, text, Word or Excel files${limits.allowVideo ? ' or short MP4/WebM videos' : ''}.`,
          );
          continue;
        }
        if (file.size > limits.maxFileBytes) {
          setError(`${file.name} is over ${mb(limits.maxFileBytes)}.`);
          continue;
        }
        if (next.length >= limits.maxFiles) {
          setError(`You can attach up to ${limits.maxFiles} files.`);
          break;
        }
        const total = next.reduce((s, a) => s + a.file.size, 0) + file.size;
        if (total > limits.maxTotalBytes) {
          setError(`Attachments can be ${mb(limits.maxTotalBytes)} in total.`);
          break;
        }
        next.push({
          id: newId(),
          file,
          kind:
            kind === 'SCREENSHOT' || file.name.startsWith('screenshot-') ? 'SCREENSHOT' : 'FILE',
          previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
        });
      }
      if (next.length !== current.length) onChange(next);
    },
    [limits, onChange],
  );

  // Paste an image straight from the clipboard
  useEffect(() => {
    const target = pasteTargetRef?.current ?? rootRef.current;
    if (!target || disabled) return;
    const onPaste = (e: Event) => {
      const items = Array.from((e as ClipboardEvent).clipboardData?.items ?? []);
      const images = items
        .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
        .map((i) => i.getAsFile())
        .filter((f): f is File => !!f)
        .map(
          (f) =>
            new File([f], `screenshot-${stamp()}.${f.type === 'image/jpeg' ? 'jpg' : 'png'}`, {
              type: f.type,
            }),
        );
      if (images.length) {
        e.preventDefault();
        add(images, 'SCREENSHOT');
      }
    };
    target.addEventListener('paste', onPaste);
    return () => target.removeEventListener('paste', onPaste);
  }, [pasteTargetRef, add, disabled]);

  const remove = (id: string) => {
    onChange(value.filter((a) => a.id !== id));
    setError(null);
  };

  const capture = async () => {
    setError(null);
    setCapturing(true);
    onCaptureStart?.();
    try {
      const file = await captureScreenFrame();
      if (file) add([file], 'SCREENSHOT');
    } catch (err) {
      const e = err as DOMException;
      // Closing the browser's picker is a NotAllowedError too, and says nothing.
      // A refusal by the browser's policy or the computer's settings says so.
      const refused = /policy|system|disallowed/i.test(e?.message ?? '');
      if (e?.name !== 'NotAllowedError' || refused) {
        setError(
          refused
            ? "Screen capture isn't allowed in this browser or by your computer's settings. Take a screenshot and attach or paste it instead."
            : "The screen couldn't be captured. Take a screenshot and attach it instead.",
        );
      }
    } finally {
      onCaptureEnd?.();
      setCapturing(false);
    }
  };

  const used = value.reduce((s, a) => s + a.file.size, 0);

  return (
    <div ref={rootRef} className="space-y-2">
      {label && (
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-medium text-[var(--text)]">{label}</span>
          <span className="text-xs text-[var(--text-muted)]">
            {value.length}/{limits.maxFiles} · up to {mb(limits.maxFileBytes)} each
          </span>
        </div>
      )}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) add(Array.from(e.dataTransfer.files));
        }}
        className={cn(
          'rounded-lg border border-dashed px-3 transition-colors',
          compact ? 'py-2' : 'py-3',
          dragging
            ? 'border-primary bg-primary-light/40'
            : 'border-[var(--border)] bg-[var(--bg-secondary)]/40',
          disabled && 'opacity-60',
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled || value.length >= limits.maxFiles}
            onClick={() => inputRef.current?.click()}
            className="hover:border-primary hover:text-primary inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Paperclip className="h-3.5 w-3.5" />
            Attach files
          </button>
          {canCapture && (
            <button
              type="button"
              disabled={disabled || capturing || value.length >= limits.maxFiles}
              onClick={capture}
              className="hover:border-primary hover:text-primary inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-white px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Camera className="h-3.5 w-3.5" />
              {capturing ? 'Choose a screen…' : 'Capture screen'}
            </button>
          )}
          <span className="text-xs text-[var(--text-muted)]">
            {hint ?? 'or drag files here, or paste a screenshot'}
          </span>
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          accept={limits.allowVideo ? `${BASE_ACCEPT},video/mp4,video/webm` : BASE_ACCEPT}
          onChange={(e) => {
            add(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        {value.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2">
            {value.map((a) => (
              <li
                key={a.id}
                className="group relative flex max-w-[220px] items-center gap-2 rounded-md border border-[var(--border)] bg-white p-1.5 pr-7"
              >
                {a.previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={a.previewUrl}
                    alt=""
                    className="h-9 w-9 shrink-0 rounded object-cover"
                  />
                ) : (
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-[var(--bg-secondary)]">
                    {a.file.type.startsWith('video/') ? (
                      <Video className="h-4 w-4 text-[var(--text-muted)]" />
                    ) : a.file.type.startsWith('image/') ? (
                      <ImageIcon className="h-4 w-4 text-[var(--text-muted)]" />
                    ) : (
                      <FileText className="h-4 w-4 text-[var(--text-muted)]" />
                    )}
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium text-[var(--text)]">
                    {a.file.name}
                  </span>
                  <span className="block text-[11px] text-[var(--text-muted)]">
                    {a.kind === 'SCREENSHOT' ? 'Screenshot · ' : ''}
                    {formatBytes(a.file.size)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => remove(a.id)}
                  disabled={disabled}
                  aria-label={`Remove ${a.file.name}`}
                  className="absolute top-1 right-1 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--error)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && <p className="text-xs text-[var(--error)]">{error}</p>}
      {used > 0 && !error && (
        <p className="text-[11px] text-[var(--text-muted)]">
          {formatBytes(used)} of {mb(limits.maxTotalBytes)}
        </p>
      )}
    </div>
  );
}
