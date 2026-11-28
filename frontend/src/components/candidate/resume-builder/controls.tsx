'use client';

import type { ReactNode } from 'react';
import { Crown } from 'lucide-react';
import { cn } from '@/lib/utils';
import Switch from '@/components/ui/Switch';
import Tooltip from '@/components/ui/Tooltip';

/** "Premium" beside a control a candidate without Premium can try but not download */
export function PremiumBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
        className,
      )}
    >
      <Crown className="h-2.5 w-2.5" aria-hidden="true" /> Premium
    </span>
  );
}

/** One group of controls in the panel */
export function PanelSection({
  title,
  description,
  premium,
  action,
  children,
  className,
}: {
  title: string;
  description?: string;
  /** Show the Premium badge (the whole group is Premium) */
  premium?: boolean;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn('border-b border-[var(--border)] px-4 py-4 last:border-b-0 sm:px-5', className)}
    >
      <div className="mb-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            {title}
            {premium && <PremiumBadge />}
          </h3>
          {description && (
            <p className="mt-0.5 text-xs leading-snug text-[var(--text-muted)]">{description}</p>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  /** Premium for a candidate without the plan: a crown, still selectable (try it) */
  premium?: boolean;
  /** Says what it does (a tooltip) */
  hint?: string;
}

/** A row of mutually exclusive buttons */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: {
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        'flex w-full flex-wrap gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-1',
        className,
      )}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const button = (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              'relative inline-flex min-h-8 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors',
              selected
                ? 'bg-[var(--bg)] text-[var(--text)] shadow-sm ring-1 ring-[var(--border)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg)]/60 hover:text-[var(--text)]',
            )}
          >
            {option.icon}
            {option.label}
            {option.premium && (
              <Crown
                className="h-3 w-3 flex-none text-amber-600 dark:text-amber-400"
                aria-label="Premium"
              />
            )}
          </button>
        );
        return option.hint ? (
          <Tooltip key={option.value} content={option.hint} className="flex min-w-0 flex-1">
            {button}
          </Tooltip>
        ) : (
          button
        );
      })}
    </div>
  );
}

/** A switch with its label and an optional line under it */
export function ToggleRow({
  label,
  description,
  checked,
  onChange,
  disabled,
  premium,
  id,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  premium?: boolean;
  id: string;
}) {
  return (
    <div className="flex items-start gap-3 py-1.5">
      <div className="min-w-0 flex-1">
        <label
          htmlFor={id}
          className="flex flex-wrap items-center gap-1.5 text-sm text-[var(--text)]"
        >
          {label}
          {premium && <PremiumBadge />}
        </label>
        {description && (
          <p className="mt-0.5 text-xs leading-snug text-[var(--text-muted)]">{description}</p>
        )}
      </div>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
        className="w-auto flex-none"
      />
    </div>
  );
}

/** A slider with its value shown */
export function RangeRow({
  id,
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="py-1.5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-[var(--text-secondary)]">
          {label}
        </label>
        <span className="text-xs text-[var(--text)] tabular-nums">{format(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="accent-primary h-6 w-full cursor-pointer"
      />
    </div>
  );
}
