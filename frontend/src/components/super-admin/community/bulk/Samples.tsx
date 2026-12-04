'use client';

import { useId, useState } from 'react';
import { ChevronDown, Download } from 'lucide-react';
import { buttonVariants } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { sampleUrl } from '@/services/community-bulk.service';
import { useBulkSetup } from './use-batch';

/** Sample files to download, and every column a sheet can have (PLAN.md 6.7). */
export default function Samples({ className }: { className?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { data } = useBulkSetup();
  if (!data) return null;
  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-1 text-sm font-medium text-[var(--text)]">Download a sample:</p>
        {data.samples.map(({ type, name }) => (
          <a
            key={type}
            href={sampleUrl(type)}
            download
            className={cn(
              buttonVariants({ variant: 'outline', size: 'sm' }),
              'min-h-11 bg-white sm:min-h-9',
            )}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>
              {name}
              <span className="sr-only"> sample</span>
            </span>
          </a>
        ))}
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="text-primary focus-visible:ring-primary/50 inline-flex min-h-9 items-center gap-1 rounded-sm text-left text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
      >
        Which columns can a sheet have?
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      <div id={id} hidden={!open} className="space-y-4">
        <p className="max-w-3xl text-sm text-[var(--text-secondary)]">
          Any of these, in any order. They’re matched for you when you add a sheet, even if its
          headings are worded differently, and you can change the matches. Each row is a social post
          or one role. Rows with the same value in Group become one requirement with several roles.
          A column called Whole message can hold a full WhatsApp message in each row.
        </p>
        <dl className="grid gap-x-6 gap-y-4 text-sm md:grid-cols-2 xl:grid-cols-3">
          {data.columns.map((group) => (
            <div key={group.name}>
              <dt className="font-semibold text-[var(--text)]">{group.name}</dt>
              <dd className="mt-1 text-[var(--text-secondary)]">
                {group.columns.map((column) => column.name).join(', ')}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
