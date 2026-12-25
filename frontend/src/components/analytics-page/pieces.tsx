import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDownRight, ArrowUpRight, ChevronRight, Info } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/lib/utils';
import type { AnalyticsAction, AnalyticsTone, LastWeek } from '@/types/analytics-page';
import { said, type Change } from './words';

/** Where the page's links lead: another tab here, a page, or nowhere this person may go */
export interface Going {
  toTab: (key: string) => void;
  /** An address this person can open, else undefined */
  open: (href: string) => string | undefined;
}

const TAB = /^\?tab=([a-z]+)$/;
/** Whether a link from the server leads anywhere for this person */
export const leads = (href: string | null | undefined, go: Going): href is string =>
  Boolean(href && (TAB.test(href) || go.open(href)));

/** A link to a tab of this page keeps its dates; any other is an ordinary link */
export function Go({
  href,
  go,
  className,
  children,
}: {
  href: string | null | undefined;
  go: Going;
  className?: string;
  children: ReactNode;
}) {
  const tab = href ? TAB.exec(href)?.[1] : undefined;
  if (tab) {
    return (
      <button type="button" onClick={() => go.toTab(tab)} className={cn('text-left', className)}>
        {children}
      </button>
    );
  }
  const to = href ? go.open(href) : undefined;
  if (!to) return <>{children}</>;
  return (
    <Link href={to} className={className}>
      {children}
    </Link>
  );
}

/** A block's card: its title, what it counts, a link at the right */
export function Panel({
  title,
  text,
  help,
  link,
  go,
  wide,
  children,
}: {
  title: string;
  text?: string;
  help?: string;
  link?: AnalyticsAction;
  go: Going;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col rounded-xl border border-[var(--border)] bg-white p-4 sm:p-5',
        wide && 'lg:col-span-2',
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-1.5 text-base font-semibold text-[var(--text)]">
          {title}
          {help && <Help text={help} />}
        </h2>
        {link && leads(link.href, go) && (
          <Go
            href={link.href}
            go={go}
            className="text-primary inline-flex items-center gap-0.5 text-xs font-medium hover:underline"
          >
            {link.label}
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Go>
        )}
      </div>
      {text && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{text}</p>}
      <div className="mt-4 min-w-0 flex-1">{children}</div>
    </section>
  );
}

/** What exactly a figure counts */
export function Help({ text }: { text: string }) {
  return (
    <Tooltip content={text} inline>
      <button
        type="button"
        aria-label={`What is counted: ${text}`}
        className="inline-flex shrink-0 rounded-full text-[var(--text-muted)] hover:text-[var(--text)]"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

/** Said where there is nothing to draw, with the way to change that */
export function Nothing({
  empty,
  go,
}: {
  empty?: { text: string; action?: AnalyticsAction };
  go: Going;
}) {
  return (
    <div className="flex h-full min-h-28 flex-col items-center justify-center gap-2 px-2 py-4 text-center">
      <p className="max-w-md text-sm text-[var(--text-muted)]">
        {empty?.text ?? 'Nothing in this period.'}
      </p>
      {empty?.action && leads(empty.action.href, go) && (
        <Go
          href={empty.action.href}
          go={go}
          className="text-primary text-sm font-medium hover:underline"
        >
          {empty.action.label}
        </Go>
      )}
    </div>
  );
}

/** The change in words, with an arrow: never by colour alone */
export function ChangeSaid({ change }: { change: Change }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-xs',
        change.mood === 'good' && 'text-success',
        change.mood === 'bad' && 'text-error',
        change.mood === 'none' && 'text-[var(--text-muted)]',
      )}
    >
      {change.direction === 'up' && (
        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      {change.direction === 'down' && (
        <ArrowDownRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      {change.text}
    </span>
  );
}

/**
 * Under a dashboard's total: "5 in 7 days, 3 before". Not a percentage: one
 * application after none is not "100%". Nothing in both weeks says nothing.
 */
export function LastWeekSaid({ week }: { week: LastWeek | undefined }) {
  if (!week || (week.now === 0 && !week.before)) return null;
  const direction =
    week.before === null || week.now === week.before
      ? 'same'
      : week.now > week.before
        ? 'up'
        : 'down';
  return (
    <ChangeSaid
      change={{
        direction,
        text: `${said(week.now)} in 7 days${week.before === null ? '' : `, ${said(week.before)} before`}`,
        mood: direction === 'up' ? 'good' : direction === 'down' ? 'bad' : 'none',
      }}
    />
  );
}

const TONES: Record<AnalyticsTone, string> = {
  good: 'border-[#bfe5bf] bg-[#e8f6e8] text-[#006300]',
  warning: 'border-[#f5dc95] bg-[#fff6dc] text-[#7a5200]',
  serious: 'border-[#f6c9b5] bg-[#fdeee7] text-[#9a3b13]',
  critical: 'border-[#f1c0c0] bg-[#fbe9e9] text-[#a12828]',
  neutral: 'border-[var(--border)] bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
};
/** A state in words on a quiet pill */
export function Pill({ tone, children }: { tone: AnalyticsTone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}
