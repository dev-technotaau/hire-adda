'use client';

import { type ReactNode } from 'react';
import { cn } from '@/lib/utils';

type CardVariant = 'default' | 'bordered' | 'elevated';
type CardPadding = 'sm' | 'md' | 'lg';

interface CardProps {
  variant?: CardVariant;
  padding?: CardPadding;
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  onClick?: () => void;
}

const variantStyles: Record<CardVariant, string> = {
  default: 'border border-[var(--border)] bg-white',
  bordered: 'border-2 border-[var(--border)] bg-white',
  elevated: 'border border-[var(--border)] bg-white shadow-[var(--shadow-md)]',
};

// Tighter below sm: on a 320px phone a card's own padding was taking a
// sixth of the width. From sm up, as before.
const paddingStyles: Record<CardPadding, string> = {
  sm: 'p-4',
  md: 'p-4 sm:p-6',
  lg: 'p-5 sm:p-8',
};

// The header and footer bands line up with the body's padding
const bandStyles: Record<CardPadding, string> = {
  sm: 'px-4 py-3',
  md: 'px-4 py-3 sm:px-6 sm:py-4',
  lg: 'px-5 py-4 sm:px-8 sm:py-5',
};

function Card({
  variant = 'default',
  padding = 'md',
  header,
  footer,
  children,
  className,
  id,
  onClick,
}: CardProps) {
  return (
    <div
      id={id}
      className={cn(
        'rounded-xl transition-all duration-200',
        variantStyles[variant],
        onClick &&
          'focus-visible:outline-primary cursor-pointer hover:border-[var(--border-hover)] hover:shadow-[var(--shadow-md)] focus-visible:outline-2 focus-visible:outline-offset-2',
        className,
      )}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      tabIndex={onClick ? 0 : undefined}
      role={onClick ? 'button' : undefined}
    >
      {header && (
        <div className={cn('border-b border-[var(--border)]', bandStyles[padding])}>{header}</div>
      )}
      <div className={paddingStyles[padding]}>{children}</div>
      {footer && (
        <div className={cn('border-t border-[var(--border)]', bandStyles[padding])}>{footer}</div>
      )}
    </div>
  );
}

Card.displayName = 'Card';

export default Card;
