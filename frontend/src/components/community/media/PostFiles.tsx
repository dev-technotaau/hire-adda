'use client';

import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import {
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Headphones,
  Presentation,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { announcePlaying, clockTime, onOtherPlaying } from '@/lib/community/media';
import type { PostFile } from '@/lib/community/types';
import { formatFileSize } from '@/lib/utils';

/**
 * A post's audio clips and files (docs/community-feed/PLAN.md 5.5). A PDF
 * opens in a window on larger screens and a new tab on phones; every other
 * file downloads.
 */

const TYPES: Record<string, { name: string; icon: LucideIcon }> = {
  'application/pdf': { name: 'PDF', icon: FileText },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    name: 'Word',
    icon: FileText,
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    name: 'Excel',
    icon: FileSpreadsheet,
  },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    name: 'PowerPoint',
    icon: Presentation,
  },
  'text/csv': { name: 'CSV', icon: FileSpreadsheet },
  'text/plain': { name: 'Text', icon: FileText },
};

function AudioClip({ file }: { file: PostFile }) {
  const id = useId();
  const audio = useRef<HTMLAudioElement>(null);
  const [failed, setFailed] = useState(false);
  const length = clockTime(file.durationMs);

  useEffect(() => onOtherPlaying(id, () => audio.current?.pause()), [id]);

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
      <div className="mb-2 flex items-center gap-2">
        <Headphones className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
        <p dir="auto" className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--text)]">
          {file.name}
        </p>
        {length && (
          <span className="shrink-0 text-xs text-[var(--text-secondary)] tabular-nums">
            {length}
          </span>
        )}
      </div>
      {failed ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
          This audio couldn’t be played.
          <Button
            size="sm"
            variant="outline"
            leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
            onClick={() => setFailed(false)}
          >
            Try again
          </Button>
        </div>
      ) : (
        <audio
          ref={audio}
          src={file.url}
          controls
          preload="none"
          aria-label={file.name}
          onPlay={() => announcePlaying(id)}
          onError={() => setFailed(true)}
          className="h-11 w-full"
        />
      )}
    </div>
  );
}

function Document({ file, onOpen }: { file: PostFile; onOpen?: () => void }) {
  const [viewing, setViewing] = useState(false);
  const type = TYPES[file.mimeType] ?? { name: 'File', icon: FileText };
  const pdf = file.mimeType === 'application/pdf';
  const about = [
    type.name,
    formatFileSize(file.size),
    file.pages ? `${file.pages} ${file.pages === 1 ? 'page' : 'pages'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const open = (e: MouseEvent) => {
    onOpen?.();
    // Phones open it in their own viewer, and so does a click that asks for a new tab
    const large = window.matchMedia('(min-width: 768px) and (min-height: 480px)').matches;
    if (!pdf || !large || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    setViewing(true);
  };

  return (
    <>
      <a
        href={file.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={open}
        className="hover:border-primary/50 flex min-h-14 items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 transition-colors hover:bg-[var(--bg-tertiary)]"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm">
          <type.icon className="text-primary h-5 w-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span
            dir="auto"
            className="line-clamp-2 text-sm font-medium [overflow-wrap:anywhere] text-[var(--text)]"
          >
            {file.name}
          </span>
          <span className="block text-xs text-[var(--text-secondary)]">{about}</span>
        </span>
        {pdf ? (
          <ExternalLink
            className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
            aria-hidden="true"
          />
        ) : (
          <Download className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
        )}
        <span className="sr-only">{pdf ? '(opens)' : '(downloads)'}</span>
      </a>
      {viewing && (
        <Modal
          isOpen
          onClose={() => setViewing(false)}
          title={file.name}
          size="full"
          footer={
            <div className="flex justify-end">
              <a
                href={file.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold hover:underline sm:pointer-fine:min-h-9"
              >
                Open in a new tab <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          }
        >
          <iframe
            src={file.url}
            title={file.name}
            className="h-[70dvh] w-full rounded-lg border border-[var(--border)] bg-white"
          />
        </Modal>
      )}
    </>
  );
}

export default function PostFiles({
  files,
  onOpen,
}: {
  files: PostFile[];
  /** A file was opened or downloaded */
  onOpen?: () => void;
}) {
  if (files.length === 0) return null;
  return (
    <ul className="space-y-2" aria-label="Files">
      {files.map((file) => (
        <li key={file.id}>
          {file.kind === 'AUDIO' ? (
            <AudioClip file={file} />
          ) : (
            <Document file={file} onOpen={onOpen} />
          )}
        </li>
      ))}
    </ul>
  );
}
