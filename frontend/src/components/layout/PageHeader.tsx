import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import BackLink from '@/components/layout/BackLink';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  title: ReactNode;
  /** A line on what the page is for, under the title */
  description?: ReactNode;
  /** Leads the title; the super-admin pages show their section's icon */
  icon?: LucideIcon;
  /** The page's own buttons and links: right of the title, under it on a phone */
  actions?: ReactNode;
  /** A status badge beside the title */
  badge?: ReactNode;
  /**
   * Detail pages: the "← Back to …" link, as its own row above the title, in
   * the variant's style (the dashboard's detail pages link back this way)
   */
  back?: { href: string; label: string };
  /**
   * 'dashboard' (the default) is the employer and candidate pages' header;
   * 'admin' is the super-admin pages' (a wrapping row, top-aligned, with a
   * wider line under the title).
   */
  variant?: 'dashboard' | 'admin';
  className?: string;
}

/**
 * The top of a dashboard page: its title, a line on what the page is for,
 * and the page's own buttons. It's the markup the dashboard's pages write by
 * hand (a `text-2xl` title, a muted line under it, actions to the right that
 * drop under the title on a phone), kept in one place so the billing pages
 * match the rest of the dashboard (2 Dec 2026).
 *
 * The two sides keep their own conventions: 'dashboard' is the employer and
 * candidate pages' header, 'admin' the super-admin pages'.
 *
 * The page's wrapper (`space-y-6`) spaces it; it brings no margin of its own.
 * With `back`, the "← Back to …" link is a sibling row above the title, and a
 * link back to a list opens it as it was left (`useListHref`).
 */
export default function PageHeader({
  title,
  description,
  icon: Icon,
  actions,
  badge,
  back,
  variant = 'dashboard',
  className,
}: PageHeaderProps) {
  const header = (
    <div
      className={cn(
        variant === 'admin'
          ? 'flex flex-wrap items-start justify-between gap-4'
          : 'flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="flex min-w-0 items-center gap-2 text-2xl font-bold text-[var(--text)]">
            {Icon && <Icon className="h-6 w-6 shrink-0 text-[var(--primary)]" aria-hidden="true" />}
            <span className="min-w-0 break-words">{title}</span>
          </h1>
          {badge}
        </div>
        {description && (
          <p
            className={cn(
              'mt-1 text-sm text-[var(--text-muted)]',
              variant === 'admin' && 'max-w-3xl',
            )}
          >
            {description}
          </p>
        )}
      </div>
      {/* Admin actions can include a labelled filter, so they line up at the bottom */}
      {actions && (
        <div
          className={cn('flex flex-wrap gap-2', variant === 'admin' ? 'items-end' : 'items-center')}
        >
          {actions}
        </div>
      )}
    </div>
  );

  if (!back) return header;
  return (
    <>
      <BackLink href={back.href} label={back.label} variant={variant} />
      {header}
    </>
  );
}
