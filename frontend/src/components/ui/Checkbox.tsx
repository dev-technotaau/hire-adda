'use client';

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';
import { useFieldId } from '@/hooks/use-field-id';
import { Check, Minus } from 'lucide-react';

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Text, or text with an icon */
  label?: ReactNode;
  error?: string;
  description?: string;
  /**
   * Some, not all, of what the box stands for are chosen (a "select all" over a
   * partly selected list): shows a dash, and screen readers hear "mixed".
   */
  indeterminate?: boolean;
  /** Extra classes on the clickable area, e.g. padding to widen a row's tap target */
  labelClassName?: string;
}

const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  (
    {
      className,
      label,
      error,
      description,
      indeterminate,
      labelClassName,
      checked,
      disabled,
      id,
      ...props
    },
    ref,
  ) => {
    const { fieldId: checkboxId, fieldName } = useFieldId(
      id,
      typeof label === 'string' ? label : undefined,
    );
    const mixed = !!indeterminate && !checked;
    const inputRef = useRef<HTMLInputElement>(null);
    useImperativeHandle(ref, () => inputRef.current as HTMLInputElement, []);
    // The DOM's `indeterminate` has no attribute: it can only be set on the
    // element. Left alone when the prop is not used.
    useEffect(() => {
      if (indeterminate !== undefined && inputRef.current) inputRef.current.indeterminate = mixed;
    }, [indeterminate, mixed]);

    return (
      <div className={cn(className)}>
        <label
          htmlFor={checkboxId}
          className={cn(
            'inline-flex cursor-pointer items-start gap-3',
            disabled && 'cursor-not-allowed opacity-60',
            labelClassName,
          )}
        >
          <div className="relative flex shrink-0 items-center justify-center pt-0.5">
            <input
              ref={inputRef}
              id={checkboxId}
              data-field={fieldName}
              type="checkbox"
              checked={checked}
              disabled={disabled}
              className="peer sr-only"
              {...props}
            />
            <div
              className={cn(
                'flex h-[18px] w-[18px] items-center justify-center rounded border border-[var(--border)] bg-white transition-all duration-200',
                'peer-focus-visible:ring-primary/20 peer-focus-visible:border-primary peer-focus-visible:ring-2',
                'peer-checked:border-primary peer-checked:bg-primary',
                mixed && 'border-primary bg-primary',
                error && 'border-error',
                !error && 'hover:border-[var(--border-hover)]',
              )}
            >
              {mixed ? (
                <Minus className="h-3.5 w-3.5 text-white" strokeWidth={3} />
              ) : (
                <Check className="h-3.5 w-3.5 text-white transition-opacity" strokeWidth={3} />
              )}
            </div>
          </div>
          {(label || description) && (
            <div className="flex flex-col">
              {label && <span className="text-sm font-medium text-[var(--text)]">{label}</span>}
              {description && (
                <span className="text-sm text-[var(--text-muted)]">{description}</span>
              )}
            </div>
          )}
        </label>
        {error && <p className="text-error mt-1 text-sm">{error}</p>}
      </div>
    );
  },
);

Checkbox.displayName = 'Checkbox';

export default Checkbox;
