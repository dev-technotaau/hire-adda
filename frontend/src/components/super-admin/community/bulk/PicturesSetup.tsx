'use client';

import { useId } from 'react';
import { ImageOff, X } from 'lucide-react';
import RadioGroup from '@/components/ui/Radio';
import Tooltip from '@/components/ui/Tooltip';
import type { PicturesPreview, PicturesSetup as Setup } from '@/types/community-bulk';
import { useSetup } from './use-setup';

/** What a batch's pictures are for, and taking one out (PLAN.md 6.7). */

const USES = [
  {
    value: 'EACH',
    label: 'Make a post from each picture',
    description: 'One that a row in a sheet names goes with that row’s post instead.',
  },
  {
    value: 'MATCH',
    label: 'Only use them in the rows that name them',
    description:
      'Write each picture’s name in the sheet’s Pictures column, such as poster or poster.jpg.',
  },
];

export default function PicturesSetup({
  batchId,
  preview,
  disabled,
  onRemove,
}: {
  batchId: string;
  preview: PicturesPreview;
  disabled: boolean;
  onRemove: (id: string) => void;
}) {
  const id = useId();
  const { setup, change } = useSetup(batchId, preview);
  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-[var(--text)]">
          What are they for?
        </legend>
        <RadioGroup
          name={id}
          options={USES}
          value={setup.use}
          onChange={(use) => change({ use: use as Setup['use'] })}
        />
      </fieldset>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
        {preview.pictures.map((picture) => {
          const { media, name } = picture;
          const small = media?.sizes[0]?.url ?? media?.still ?? media?.url ?? null;
          return (
            <li
              key={picture.id}
              className="min-w-0 overflow-hidden rounded-lg border border-[var(--border)] bg-white"
            >
              <div className="relative aspect-square bg-[var(--bg-tertiary)]">
                {small ? (
                  // Already resized when it was uploaded
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={small}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="flex h-full items-center justify-center text-[var(--text-muted)]">
                    <ImageOff className="h-6 w-6" aria-hidden="true" />
                  </span>
                )}
                <Tooltip content="Take it out" className="absolute top-1.5 right-1.5">
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`Take out ${name}`}
                    onClick={() => onRemove(picture.id)}
                    className="focus-visible:ring-primary/50 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-[var(--text)] shadow focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </Tooltip>
              </div>
              <p
                dir="auto"
                className="truncate px-2 py-1.5 text-xs text-[var(--text)]"
                // The whole name, for screen readers: the page shows what fits
                aria-label={name}
              >
                {name}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
