'use client';

import {
  forwardRef,
  useCallback,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFieldId } from '@/hooks/use-field-id';
import { clearInput } from '@/lib/clear-input';
import Tooltip from '@/components/ui/Tooltip';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  inputSize?: 'sm' | 'md' | 'lg';
  /**
   * A clear (X) button while it holds text. On for `type="search"`; it
   * empties the field through `onChange`, so the page's own handling runs.
   */
  clearable?: boolean;
  /** After the X emptied it: e.g. re-run a search that only applies on Enter */
  onClear?: () => void;
}

const sizeStyles = {
  sm: 'h-8 text-sm px-3',
  md: 'h-10 text-sm px-3',
  lg: 'h-12 text-base px-4',
};

const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      label,
      error,
      helperText,
      leftIcon,
      rightIcon,
      inputSize = 'md',
      id,
      clearable,
      onClear,
      onInput,
      ...props
    },
    ref,
  ) => {
    const { fieldId: inputId, fieldName } = useFieldId(id, label);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const setRefs = useCallback(
      (el: HTMLInputElement | null) => {
        inputRef.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      },
      [ref],
    );

    // Whether there is text: the value when controlled, else what was typed
    const [typed, setTyped] = useState(() => String(props.defaultValue ?? '') !== '');
    const hasText = props.value !== undefined ? String(props.value ?? '') !== '' : typed;
    const canClear = (clearable ?? props.type === 'search') && !props.disabled && !props.readOnly;
    const showClear = canClear && hasText;

    return (
      <div className="w-full">
        {label && (
          <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium text-[var(--text)]">
            {label}
            {props.required && <span className="text-error ml-0.5">*</span>}
          </label>
        )}
        <div className="relative">
          {leftIcon && (
            <div className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--text-muted)]">
              {leftIcon}
            </div>
          )}
          <input
            ref={setRefs}
            id={inputId}
            data-field={fieldName}
            className={cn(
              'w-full rounded-lg border border-[var(--border)] bg-white text-[var(--text)] transition-colors duration-200 placeholder:text-[var(--text-muted)]',
              'focus:border-primary focus:ring-primary/20 focus:ring-2 focus:outline-none',
              'disabled:cursor-not-allowed disabled:bg-[var(--bg-secondary)] disabled:opacity-60',
              error && 'border-error focus:border-error focus:ring-error/20',
              sizeStyles[inputSize],
              leftIcon && 'pl-10',
              (rightIcon || canClear) && 'pr-10',
              rightIcon && canClear && 'pr-16',
              className,
            )}
            onInput={(e) => {
              setTyped(e.currentTarget.value !== '');
              onInput?.(e);
            }}
            {...props}
          />
          {showClear && (
            <Tooltip
              content="Clear"
              className={cn('absolute top-1/2 -translate-y-1/2', rightIcon ? 'right-9' : 'right-2')}
            >
              <button
                type="button"
                onClick={() => {
                  clearInput(inputRef.current);
                  onClear?.();
                }}
                aria-label="Clear"
                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </Tooltip>
          )}
          {rightIcon && (
            <div className="absolute top-1/2 right-3 -translate-y-1/2 text-[var(--text-muted)]">
              {rightIcon}
            </div>
          )}
        </div>
        {error && <p className="text-error mt-1 text-sm">{error}</p>}
        {helperText && !error && (
          <p className="mt-1 text-sm text-[var(--text-muted)]">{helperText}</p>
        )}
      </div>
    );
  },
);

Input.displayName = 'Input';

export default Input;
