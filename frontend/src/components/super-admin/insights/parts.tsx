import type { ElementType, ReactNode } from 'react';
import Spinner from '@/components/ui/Spinner';
import { cn } from '@/lib/utils';

/** Card header in the dashboard's style: icon, title, a note on the right. */
export function InsightHeader({
  icon: Icon,
  iconClassName,
  title,
  aside,
}: {
  icon: ElementType;
  iconClassName: string;
  title: string;
  aside?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <Icon className={cn('h-5 w-5', iconClassName)} />
      <h2 className="text-lg font-semibold text-[var(--text)]">{title}</h2>
      {aside && <span className="ml-auto text-xs text-[var(--text-muted)]">{aside}</span>}
    </div>
  );
}

/** One figure in a card's grid. */
export function InsightStat({
  label,
  value,
  sub,
  warn,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  /** Show the value in the warning colour. */
  warn?: boolean;
}) {
  return (
    <div className="rounded-lg bg-[var(--bg-secondary)] px-3 py-2">
      <p className={cn('text-lg font-bold', warn ? 'text-[var(--warning)]' : 'text-[var(--text)]')}>
        {value}
      </p>
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
      {sub && <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{sub}</p>}
    </div>
  );
}

/** The loading spinner or error line the cards share; null once data is in. */
export function InsightStatus({ isLoading, isError }: { isLoading: boolean; isError: boolean }) {
  if (isLoading) {
    return (
      <div className="flex justify-center py-6">
        <Spinner />
      </div>
    );
  }
  if (isError) {
    return <p className="text-sm text-[var(--text-muted)]">Couldn&apos;t load this right now.</p>;
  }
  return null;
}
