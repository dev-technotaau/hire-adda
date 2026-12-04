'use client';

import type { Accept } from 'react-dropzone';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  FileText,
  Headphones,
  Loader2,
  Trash2,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import FileUpload from '@/components/ui/FileUpload';
import Input from '@/components/ui/Input';
import { showToast } from '@/components/ui/Toast';
import { clockTime } from '@/lib/community/media';
import { formatFileSize } from '@/lib/utils';
import { Field, Section, useEditorContext } from './context';
import UploadRow from './UploadRow';
import type { UploadKind } from './use-uploads';

/**
 * A post's audio clips and files (docs/community-feed/PLAN.md 6.2). Audio
 * that some phones can't play is turned into MP3 here first.
 */

const FILES: Accept = {
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
  'text/csv': ['.csv'],
  'text/plain': ['.txt'],
  // These get in to be told how to save them
  'application/msword': ['.doc'],
  'application/vnd.ms-excel': ['.xls'],
  'application/vnd.ms-powerpoint': ['.ppt'],
};
const AUDIO: Accept = {
  'audio/mpeg': ['.mp3'],
  'audio/mp4': ['.m4a'],
  'audio/x-m4a': ['.m4a'],
  'audio/wav': ['.wav'],
  'audio/ogg': ['.ogg', '.oga', '.opus'],
  'audio/webm': ['.weba'],
  'audio/aac': ['.aac'],
  'audio/flac': ['.flac'],
};

const MAX_BYTES = 20 * 1024 * 1024;

const isAudio = (file: File) =>
  file.type.startsWith('audio/') || /\.(?:mp3|m4a|wav|og[ga]|opus|weba|aac|flac)$/i.test(file.name);

export default function FilesField() {
  const { content, change, media, setup, uploads, readOnly } = useEditorContext();
  const { posting, limits } = setup;
  const sending = uploads.pending.filter((u) => u.kind === 'AUDIO' || u.kind === 'FILE');
  const coming = sending.filter((u) => u.stage !== 'failed').length;
  const room = limits.files - content.files.length - coming;
  if (!posting.files && !posting.audio && content.files.length === 0) return null;

  const add = (files: File[]) => {
    const chosen = files.flatMap((file) => {
      const kind: UploadKind = isAudio(file) ? 'AUDIO' : 'FILE';
      if (kind === 'AUDIO' ? !posting.audio : !posting.files) {
        showToast.error(
          kind === 'AUDIO'
            ? 'Audio is switched off in Settings.'
            : 'Files are switched off in Settings.',
        );
        return [];
      }
      // Audio that's turned into MP3 gets smaller, so only what's sent is limited
      if (file.size > MAX_BYTES && !(kind === 'AUDIO' && !/\.(?:mp3|m4a)$/i.test(file.name))) {
        showToast.error(`“${file.name}” is over 20 MB.`);
        return [];
      }
      return [{ file, kind }];
    });
    if (chosen.length === 0) return;
    if (chosen.length > room) {
      showToast.info(`A post can have up to ${limits.files} files, so the rest weren’t added.`);
    }
    uploads.add(chosen.slice(0, Math.max(0, room)));
  };

  const move = (index: number, by: -1 | 1) =>
    change((c) => {
      const next = [...c.files];
      const to = index + by;
      if (to < 0 || to >= next.length) return c;
      [next[index], next[to]] = [next[to], next[index]];
      return { ...c, files: next };
    });

  return (
    <Section
      title="Files and audio"
      about={`Up to ${limits.files}. Files with macros, scripts or passwords can’t be added.`}
    >
      <Field path="files" className="space-y-4">
        {!readOnly && (posting.files || posting.audio) && (
          <FileUpload
            accept={{ ...(posting.files ? FILES : {}), ...(posting.audio ? AUDIO : {}) }}
            multiple
            onDrop={add}
            disabled={room <= 0}
            hint={
              room <= 0
                ? `All ${limits.files} places are used. Remove one to add another.`
                : `${[
                    posting.files && 'PDF, DOCX, XLSX, PPTX, CSV or TXT',
                    posting.audio && 'audio',
                  ]
                    .filter(Boolean)
                    .join(', or ')} · up to 20 MB each`
            }
          />
        )}

        {sending.length > 0 && (
          <ul className="space-y-2" aria-label="Adding files">
            {sending.map((upload) => (
              <UploadRow key={upload.key} upload={upload} uploads={uploads} />
            ))}
          </ul>
        )}

        {content.files.length > 0 && (
          <ul className="space-y-3">
            {content.files.map((item, index) => {
              const view = media[item.id];
              const audio = view?.kind === 'AUDIO';
              const Icon = audio ? Headphones : FileText;
              const name = view?.fileName ?? 'File';
              return (
                <li
                  key={item.id}
                  className="space-y-2 rounded-xl border border-[var(--border)] bg-white p-3"
                >
                  <div className="flex items-start gap-2">
                    <Icon className="text-primary mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[var(--text)]">{name}</p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {view ? formatFileSize(view.size) : ''}
                        {view?.pages
                          ? ` · ${view.pages} ${view.pages === 1 ? 'page' : 'pages'}`
                          : ''}
                        {audio && view.durationMs ? ` · ${clockTime(view.durationMs)}` : ''}
                      </p>
                    </div>
                    {!readOnly && (
                      <div className="flex shrink-0 gap-1">
                        {content.files.length > 1 && (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Move ${name} up`}
                              tooltip="Move up"
                              disabled={index === 0}
                              onClick={() => move(index, -1)}
                            >
                              <ArrowUp className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Move ${name} down`}
                              tooltip="Move down"
                              disabled={index === content.files.length - 1}
                              onClick={() => move(index, 1)}
                            >
                              <ArrowDown className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${name}`}
                          tooltip="Remove"
                          className="text-error"
                          onClick={() =>
                            change((c) => ({
                              ...c,
                              files: c.files.filter((f) => f.id !== item.id),
                            }))
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                  {view?.status === 'PROCESSING' && (
                    <p
                      role="status"
                      className="flex items-center gap-2 text-sm text-[var(--text-secondary)]"
                    >
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Checking it’s safe…
                    </p>
                  )}
                  {(!view || view.status === 'FAILED') && (
                    <p role="alert" className="text-error flex gap-1.5 text-sm">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {view?.error ??
                          'This upload is no longer available. Remove it, and add it again.'}
                      </span>
                    </p>
                  )}
                  {view?.status === 'READY' && (
                    <Input
                      label="Name people see (optional)"
                      inputSize="sm"
                      value={item.title}
                      maxLength={limits.shortText}
                      placeholder={name}
                      disabled={readOnly}
                      onChange={(e) =>
                        change((c) => ({
                          ...c,
                          files: c.files.map((f) =>
                            f.id === item.id ? { ...f, title: e.target.value } : f,
                          ),
                        }))
                      }
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Field>
    </Section>
  );
}
