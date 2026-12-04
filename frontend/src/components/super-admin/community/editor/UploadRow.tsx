'use client';

import { AlertCircle, RotateCcw, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import ProgressBar from '@/components/ui/ProgressBar';
import { formatFileSize } from '@/lib/utils';
import type { PendingUpload, Uploads } from './use-uploads';

/** One upload on its way, with its progress, and how to stop it or try it again. */

const STAGE: Record<PendingUpload['stage'], string> = {
  waiting: 'Waiting its turn',
  preparing: 'Getting it ready',
  sending: 'Uploading',
  failed: 'Not uploaded',
};

export default function UploadRow({
  upload,
  uploads,
}: {
  upload: PendingUpload;
  uploads: Uploads;
}) {
  const failed = upload.stage === 'failed';
  return (
    <li className="rounded-lg border border-[var(--border)] bg-white p-3">
      <div className="flex items-start gap-2">
        {failed && <AlertCircle className="text-error mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-[var(--text)]">{upload.name}</p>
          <p className="text-xs text-[var(--text-secondary)]" role="status">
            {STAGE[upload.stage]}
            {upload.stage === 'sending' ? `, ${upload.progress}%` : ''}
            {' · '}
            {formatFileSize(upload.size)}
          </p>
          {failed && upload.error && (
            <p className="text-error mt-1 text-sm" role="alert">
              {upload.error}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-1">
          {failed && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => uploads.retry(upload.key)}
            >
              Try again
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            aria-label={failed ? `Remove ${upload.name}` : `Cancel ${upload.name}`}
            tooltip={failed ? 'Remove' : 'Cancel'}
            onClick={() => uploads.cancel(upload.key)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
      {!failed && (
        <div className="mt-2">
          <ProgressBar value={upload.stage === 'waiting' ? 0 : upload.progress} size="sm" />
        </div>
      )}
    </li>
  );
}
