import type { ElementType, ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDownRight, ArrowUpRight, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Direction } from './words';

/** The dashboard's card: a title, a line under it, a link at the right. */
export function Panel({
  title,
  note,
  link,
  children,
  className,
}: {
  title: string;
  note?: ReactNode;
  link?: { href: string; label: string };
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'min-w-0 rounded-xl border border-[var(--border)] bg-white p-4 sm:p-5',
        className,
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold text-[var(--text)]">{title}</h2>
        {link && <PanelLink {...link} />}
      </div>
      {note && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function PanelLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="text-primary inline-flex items-center gap-0.5 text-xs font-medium hover:underline"
    >
      {label}
      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
    </Link>
  );
}

/** Said in place of a list or a number */
export function Quiet({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-[var(--text-muted)]">{children}</p>;
}
export const UNREAD = 'Couldn’t load this right now. It will try again in a minute.';

/** The change in words, with an arrow: never by colour alone */
export function Change({ direction, text }: { direction: Direction; text: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-xs',
        direction === 'up' && 'text-success',
        direction === 'down' && 'text-error',
        (direction === 'same' || direction === 'unknown') && 'text-[var(--text-muted)]',
      )}
    >
      {direction === 'up' && <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {direction === 'down' && (
        <ArrowDownRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      {text}
    </span>
  );
}

/** The last two weeks as small columns beside a number (not on a phone); the chart has the figures */
export function MiniColumns({ values }: { values: number[] }) {
  const shown = values.slice(-14);
  const top = Math.max(...shown, 1);
  const width = 4;
  const gap = 2;
  const height = 28;
  return (
    <svg
      width={shown.length * (width + gap) - gap}
      height={height}
      aria-hidden="true"
      className="hidden shrink-0 sm:block"
    >
      {shown.map((v, i) => {
        const h = v > 0 ? Math.max(3, (v / top) * height) : 1.5;
        return (
          <rect
            key={i}
            x={i * (width + gap)}
            y={height - h}
            width={width}
            height={h}
            rx={1}
            fill={v > 0 ? '#2a78d6' : '#c3c2b7'}
          />
        );
      })}
    </svg>
  );
}

/** A small square with the console's icon */
export function IconBox({ icon: Icon }: { icon: ElementType }) {
  return (
    <span className="bg-primary-light text-primary flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
      <Icon className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}
