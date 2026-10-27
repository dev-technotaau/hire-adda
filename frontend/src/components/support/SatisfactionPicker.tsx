'use client';

import { Frown, Meh, Smile } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TicketSatisfaction } from '@/types/ticket';

/** Three-way rating used by the ticket pages and the survey page. */
export const SATISFACTION_OPTIONS: Array<{
  value: TicketSatisfaction;
  label: string;
  icon: typeof Smile;
  tone: string;
}> = [
  {
    value: 'SATISFIED',
    label: 'Satisfied',
    icon: Smile,
    tone: 'text-[var(--success)] border-[var(--success)] bg-[var(--success-light)]',
  },
  {
    value: 'NEUTRAL',
    label: 'Okay',
    icon: Meh,
    tone: 'text-[var(--warning)] border-[var(--warning)] bg-[var(--warning-light)]',
  },
  {
    value: 'NOT_SATISFIED',
    label: 'Not satisfied',
    icon: Frown,
    tone: 'text-[var(--error)] border-[var(--error)] bg-[var(--error-light)]',
  },
];

export default function SatisfactionPicker({
  value,
  onChange,
  disabled,
  size = 'md',
}: {
  value: TicketSatisfaction | null;
  onChange: (v: TicketSatisfaction) => void;
  disabled?: boolean;
  size?: 'md' | 'lg';
}) {
  return (
    <div role="radiogroup" aria-label="How satisfied are you?" className="grid grid-cols-3 gap-2">
      {SATISFACTION_OPTIONS.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex flex-col items-center gap-1 rounded-lg border px-2 transition-colors disabled:opacity-60',
              size === 'lg' ? 'py-4 text-sm' : 'py-2.5 text-xs',
              on
                ? o.tone
                : 'border-[var(--border)] bg-white text-[var(--text-secondary)] hover:border-[var(--text-muted)]',
            )}
          >
            <o.icon className={size === 'lg' ? 'h-7 w-7' : 'h-5 w-5'} />
            <span className="font-medium">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
