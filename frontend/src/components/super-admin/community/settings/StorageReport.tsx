'use client';

import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import Skeleton from '@/components/ui/Skeleton';
import { errorMessage } from '@/lib/api';
import { dateTimeLabel, shortDate } from '@/lib/community/india-time';
import { cn, formatFileSize } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import type { StorageSummary } from '@/types/community-admin';
import { COMMUNITY_KEYS } from '../keys';

/** What's in storage, and what the last nightly clean-up found (PLAN.md 7.4). */

const KINDS: Record<string, string> = {
  IMAGE: 'Photo',
  GIF: 'GIF',
  VIDEO: 'Video',
  AUDIO: 'Audio',
  FILE: 'File',
  PICTURE: 'Cover, logo or link picture',
};

const files = (n: number): string => `${n.toLocaleString('en-IN')} ${n === 1 ? 'file' : 'files'}`;

function LastCleanUp({ report }: { report: NonNullable<StorageSummary['cleanUp']> }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { unused, unusedBytes, deleted, left, deleting, listed } = report;
  return (
    <div className="space-y-2">
      <p className="text-sm text-[var(--text)]">
        The last clean-up, {dateTimeLabel(report.at)}, found {files(unused)} that nothing uses
        {unused > 0 ? ` (${formatFileSize(unusedBytes)})` : ''}.{' '}
        {deleting
          ? `It deleted ${files(deleted)}.${left > 0 ? ` ${files(left)} couldn’t be deleted, and will be tried again.` : ''}`
          : 'Nothing was deleted, as deleting is off.'}
      </p>
      {listed.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
            className="text-primary focus-visible:ring-primary/50 inline-flex min-h-9 items-center gap-1 rounded-sm text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            {listed.length < unused
              ? `See ${listed.length.toLocaleString('en-IN')} of them`
              : 'See them'}
            <ChevronDown
              className={cn('h-4 w-4 transition-transform', open && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
          <ul
            id={id}
            hidden={!open}
            data-lenis-prevent
            className="max-h-80 divide-y divide-[var(--border)] overflow-y-auto overscroll-contain rounded-xl border border-[var(--border)] text-sm"
          >
            {listed.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2"
              >
                <span
                  dir="auto"
                  className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere] text-[var(--text)]"
                >
                  {item.fileName || KINDS[item.kind] || item.kind}
                </span>
                <span className="text-[var(--text-secondary)]">
                  {KINDS[item.kind] ?? item.kind} · {formatFileSize(item.bytes)} · added{' '}
                  {shortDate(item.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export default function StorageReport() {
  const { data, error } = useQuery({
    queryKey: COMMUNITY_KEYS.storage,
    queryFn: communityAdmin.storage,
    staleTime: 60_000,
  });
  if (!data) {
    return error ? (
      <p role="alert" className="text-sm text-[var(--text-secondary)]">
        {errorMessage(error, 'How much is in storage couldn’t be loaded.')}
      </p>
    ) : (
      <Skeleton variant="rect" height={56} />
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--text)]">
        <strong className="font-semibold">{formatFileSize(data.bytes)}</strong> in storage now, in{' '}
        {data.files.toLocaleString('en-IN')} {data.files === 1 ? 'upload' : 'uploads'}.
      </p>
      {data.cleanUp ? (
        <LastCleanUp report={data.cleanUp} />
      ) : (
        <p className="text-sm text-[var(--text-secondary)]">
          The nightly clean-up hasn’t run yet. What it finds will be listed here.
        </p>
      )}
    </div>
  );
}
