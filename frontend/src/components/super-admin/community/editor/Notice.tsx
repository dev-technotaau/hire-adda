import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Something to know, and what can be done about it, above the rest of a page */
export default function Notice({
  tone,
  title,
  children,
  actions,
}: {
  tone: 'amber' | 'red' | 'blue';
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      role={tone === 'red' ? 'alert' : 'status'}
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm',
        {
          amber: 'border-amber-200 bg-amber-50 text-amber-950',
          red: 'border-red-200 bg-red-50 text-red-950',
          blue: 'border-blue-200 bg-blue-50 text-blue-950',
        }[tone],
      )}
    >
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-semibold">{title}</p>
        {children && <div className="[overflow-wrap:anywhere]">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
