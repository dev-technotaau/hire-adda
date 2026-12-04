'use client';

import { useId } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronDown, Info, RotateCcw, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Skeleton from '@/components/ui/Skeleton';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { communityBulk } from '@/services/community-bulk.service';
import type { BatchSource, BulkSetup } from '@/types/community-bulk';
import ChatSetup from './ChatSetup';
import { SOURCE_ICON, sourceText } from './names';
import PicturesSetup from './PicturesSetup';
import TableSetup from './TableSetup';
import TextSetup from './TextSetup';
import { sourceKey } from './use-setup';

const WHAT: Record<BatchSource['kind'], string> = {
  TABLE: 'Check columns',
  TEXT: 'Check where posts start',
  CHAT: 'Choose messages',
  PICTURES: 'See pictures',
};

function Setup({
  batchId,
  source,
  setup,
  inBatch,
  disabled,
  onRemovePicture,
}: {
  batchId: string;
  source: BatchSource;
  setup: BulkSetup;
  inBatch: number;
  disabled: boolean;
  onRemovePicture: (id: string) => void;
}) {
  // Pictures change as they're added and taken out, and a sheet that names
  // some changes what they're for
  const version = source.kind === 'PICTURES' ? [inBatch, source.amount] : [];
  const { data, error, refetch } = useQuery({
    queryKey: [...sourceKey(batchId, source.id), ...version],
    queryFn: ({ signal }) => communityBulk.source(batchId, source.id, { page: 1 }, signal),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    // Read again each time it's opened
    gcTime: 0,
  });
  if (!data) {
    return error ? (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-[var(--text)]">
        <p className="min-w-0 flex-1">
          {errorMessage(error, 'This couldn’t be opened. Please try again.')}
        </p>
        <Button
          size="sm"
          variant="outline"
          leftIcon={<RotateCcw className="h-4 w-4" />}
          onClick={() => void refetch()}
        >
          Try again
        </Button>
      </div>
    ) : (
      <div role="status">
        <span className="sr-only">Opening {source.name}</span>
        <Skeleton variant="rect" height={160} />
      </div>
    );
  }
  switch (data.kind) {
    case 'TABLE':
      return <TableSetup batchId={batchId} preview={data} columns={setup.columns} />;
    case 'TEXT':
      return <TextSetup batchId={batchId} preview={data} longest={setup.limits.message} />;
    case 'CHAT':
      return <ChatSetup batchId={batchId} preview={data} most={setup.limits.posts} />;
    case 'PICTURES':
      return (
        <PicturesSetup
          batchId={batchId}
          preview={data}
          disabled={disabled}
          onRemove={onRemovePicture}
        />
      );
  }
}

/** A file, text or the pictures in a batch, and how they become posts (PLAN.md 6.7). */
export default function SourceCard({
  batchId,
  source,
  setup,
  inBatch,
  open,
  disabled,
  onToggle,
  onRemove,
  onRemovePicture,
}: {
  batchId: string;
  source: BatchSource;
  setup: BulkSetup;
  /** How many files, texts and sets of pictures the batch has */
  inBatch: number;
  open: boolean;
  disabled: boolean;
  onToggle: () => void;
  onRemove: () => void;
  onRemovePicture: (id: string) => void;
}) {
  const id = useId();
  const Icon = SOURCE_ICON[source.kind];
  return (
    <li className="rounded-xl border border-[var(--border)] bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <span className="text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 basis-48">
          <h3
            id={`${id}-name`}
            dir="auto"
            className="text-sm font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
          >
            {source.name}
          </h3>
          <p
            className={cn(
              'text-sm',
              source.posts === 0 ? 'font-medium text-amber-900' : 'text-[var(--text-secondary)]',
            )}
            aria-live="polite"
          >
            {sourceText(source)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            aria-expanded={open}
            aria-controls={`${id}-setup`}
            aria-describedby={`${id}-name`}
            rightIcon={
              <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
            }
            onClick={onToggle}
          >
            {open ? 'Close' : WHAT[source.kind]}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            aria-describedby={`${id}-name`}
            leftIcon={<Trash2 className="h-4 w-4" />}
            onClick={onRemove}
          >
            Remove
          </Button>
        </div>
      </div>
      {source.notes.length > 0 && (
        <ul className="space-y-1 px-4 pb-4 text-sm text-amber-950">
          {source.notes.map((note) => (
            <li key={note} className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {note}
            </li>
          ))}
        </ul>
      )}
      <div id={`${id}-setup`} hidden={!open}>
        {open && (
          <div className="border-t border-[var(--border)] bg-[var(--bg-secondary)] p-4">
            <Setup
              key={source.kind === 'PICTURES' ? inBatch : undefined}
              batchId={batchId}
              source={source}
              setup={setup}
              inBatch={inBatch}
              disabled={disabled}
              onRemovePicture={onRemovePicture}
            />
          </div>
        )}
      </div>
    </li>
  );
}
