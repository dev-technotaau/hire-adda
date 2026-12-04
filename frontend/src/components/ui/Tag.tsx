'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { X } from 'lucide-react';
import Tooltip from './Tooltip';

type TagVariant = 'default' | 'primary' | 'outline' | 'success' | 'secondary' | 'accent';
type TagSize = 'sm' | 'md';

interface TagProps {
  label: string;
  onRemove?: () => void;
  variant?: TagVariant;
  size?: TagSize;
  className?: string;
  /** A small icon before the label (a preferred skill's star) */
  icon?: ReactNode;
  /** The hover text; the label by default */
  title?: string;
}

const variantStyles: Record<TagVariant, string> = {
  default: 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
  primary: 'bg-[var(--primary-light)] text-primary',
  outline: 'border border-[var(--border)] bg-transparent text-[var(--text-secondary)]',
  success: 'bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200',
  secondary: 'bg-[var(--secondary-light)] text-[var(--secondary-dark)]',
  accent: 'bg-[var(--accent-light)] text-[var(--accent-dark)]',
};

const sizeStyles: Record<TagSize, string> = {
  sm: 'px-2 py-0.5 text-xs gap-1',
  md: 'px-2.5 py-1 text-sm gap-1.5',
};

function Tag({
  label,
  onRemove,
  variant = 'default',
  size = 'md',
  className,
  icon,
  title,
}: TagProps) {
  return (
    <span
      // Never wider than its row: a long skill ("Cross-functional
      // Collaboration") ends in an ellipsis on a narrow phone instead of
      // pushing the page sideways; the tooltip keeps the full text
      className={cn(
        'inline-flex max-w-full items-center rounded-md font-medium whitespace-nowrap transition-colors duration-200',
        variantStyles[variant],
        sizeStyles[size],
        className,
      )}
    >
      {/* The hover text covers the icon and label, not the remove button,
          which has its own tooltip (two would show at once) */}
      <Tooltip content={title ?? label} inline className="min-w-0">
        <span
          className={cn('inline-flex min-w-0 items-center', size === 'sm' ? 'gap-1' : 'gap-1.5')}
        >
          {icon && (
            <span aria-hidden="true" className="inline-flex shrink-0">
              {icon}
            </span>
          )}
          <span className="min-w-0 truncate">{label}</span>
        </span>
      </Tooltip>
      {onRemove && (
        <Tooltip content={`Remove ${label}`}>
          <button
            type="button"
            onClick={onRemove}
            className={cn(
              'tap-area inline-flex shrink-0 items-center justify-center rounded-sm transition-colors',
              'hover:bg-black/10',
              size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4',
            )}
            aria-label={`Remove ${label}`}
          >
            <X className={size === 'sm' ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
          </button>
        </Tooltip>
      )}
    </span>
  );
}

Tag.displayName = 'Tag';

export default Tag;
