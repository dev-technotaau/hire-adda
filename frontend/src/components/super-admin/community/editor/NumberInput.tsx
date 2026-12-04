'use client';

import { useState, type ComponentProps } from 'react';
import Input from '@/components/ui/Input';

/** "1,50,000" as 150000, "2.5" as 2.5; null when there's no number. */
function numberFrom(text: string): number | null {
  const n = text.trim() === '' ? NaN : Number(text.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/**
 * A number that can be left empty. It's a text field with a number keyboard,
 * so it can't change by itself when the page is scrolled over it.
 */
export default function NumberInput({
  value,
  onValueChange,
  decimals = false,
  grouped = false,
  ...props
}: Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type' | 'inputMode'> & {
  value: number | null;
  onValueChange: (value: number | null) => void;
  /** Half years, for example */
  decimals?: boolean;
  /** An amount of money: "1,50,000" once it's been typed */
  grouped?: boolean;
}) {
  // What's being typed, which can be half a number ("2.")
  const [typed, setTyped] = useState<string | null>(null);
  const tidy = value === null ? '' : grouped ? value.toLocaleString('en-IN') : String(value);
  const shown = typed !== null && numberFrom(typed) === value ? typed : tidy;

  return (
    <Input
      {...props}
      inputMode={decimals ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={shown}
      onChange={(e) => {
        const text = e.target.value.replace(decimals ? /[^\d.]/g : /\D/g, '');
        setTyped(text);
        onValueChange(numberFrom(text));
      }}
      onBlur={() => setTyped(null)}
    />
  );
}
