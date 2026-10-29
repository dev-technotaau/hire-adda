'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';
import { useListHref } from '@/hooks/use-url-state';
import { ChevronRight } from 'lucide-react';

interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface BreadcrumbProps {
  items: BreadcrumbItem[];
  className?: string;
}

function Breadcrumb({ items, className }: BreadcrumbProps) {
  return (
    <nav aria-label="Breadcrumb" className={cn('flex items-center', className)}>
      <ol className="flex items-center gap-1.5">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;

          return (
            <li key={index} className="flex items-center gap-1.5">
              {index > 0 && <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />}
              {isLast || !item.href ? (
                <span
                  className={cn(
                    'text-sm',
                    isLast ? 'font-medium text-[var(--text)]' : 'text-[var(--text-muted)]',
                  )}
                >
                  {item.label}
                </span>
              ) : (
                <CrumbLink href={item.href} label={item.label} />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** A crumb back to a list opens it as it was left in this tab (useListHref). */
function CrumbLink({ href, label }: { href: string; label: string }) {
  const listHref = useListHref(href);
  return (
    <Link
      href={listHref}
      className="text-sm text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
    >
      {label}
    </Link>
  );
}

Breadcrumb.displayName = 'Breadcrumb';

export default Breadcrumb;
