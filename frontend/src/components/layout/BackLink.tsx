'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useListHref } from '@/hooks/use-url-state';
import { cn } from '@/lib/utils';

interface BackLinkProps {
  href: string;
  label: string;
  /** 'dashboard': the employer/candidate pages' link; 'admin': the super-admin pages' */
  variant?: 'dashboard' | 'admin';
  className?: string;
}

/**
 * The "← Back to …" link above a detail page's title, in its side's own
 * style: muted on employer and candidate pages, secondary grey with a smaller
 * arrow on super-admin pages. A link back to a list opens it as it was left in
 * this tab (`useListHref`); any other address it opens as given.
 */
export default function BackLink({ href, label, variant = 'dashboard', className }: BackLinkProps) {
  const target = useListHref(href);
  return (
    <Link
      href={target}
      className={cn(
        'inline-flex items-center gap-1.5 text-sm hover:text-[var(--text)]',
        variant === 'admin'
          ? 'text-[var(--text-secondary)]'
          : 'text-[var(--text-muted)] transition-colors',
        className,
      )}
    >
      <ArrowLeft className={variant === 'admin' ? 'h-3.5 w-3.5' : 'h-4 w-4'} aria-hidden="true" />
      {label}
    </Link>
  );
}
