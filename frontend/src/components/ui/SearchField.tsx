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
import { clearInput } from '@/lib/clear-input';
import Tooltip from '@/components/ui/Tooltip';

interface SearchFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  /** The box around the input and the X (positioned): its width or flex share */
  wrapperClassName?: string;
  /** After the X emptied it: e.g. re-run a search that only applies on Enter */
  onClear?: () => void;
  /**
   * An icon at the start of the field (the magnifier), drawn by the field
   * itself; the input's left padding (`pl-10` unless the page sets its own)
   * makes room. One placed beside SearchField by hand is painted over: this
   * box is positioned and comes later, so the input's background covered the
   * icon and left an empty gap before the text (18 Nov 2026, 15 search boxes).
   */
  leftIcon?: ReactNode;
}

/**
 * A hand-styled search input with a clear (X) button while it holds text.
 * It keeps the input's own classes (only room for the X is added), and the X
 * empties it through `onChange`, so the page's handling runs. Search boxes
 * built with `Input` get the same button from `type="search"`.
 */
const SearchField = forwardRef<HTMLInputElement, SearchFieldProps>(
  ({ className, wrapperClassName, onClear, onInput, leftIcon, type = 'search', ...props }, ref) => {
    const inputRef = useRef<HTMLInputElement | null>(null);
    const setRefs = useCallback(
      (el: HTMLInputElement | null) => {
        inputRef.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      },
      [ref],
    );
    const [typed, setTyped] = useState(() => String(props.defaultValue ?? '') !== '');
    const hasText = props.value !== undefined ? String(props.value ?? '') !== '' : typed;
    const showClear = hasText && !props.disabled && !props.readOnly;

    return (
      <div className={cn('relative w-full', wrapperClassName)}>
        <input
          ref={setRefs}
          type={type}
          className={cn(leftIcon ? 'pl-10' : undefined, className, 'pr-9')}
          onInput={(e) => {
            setTyped(e.currentTarget.value !== '');
            onInput?.(e);
          }}
          {...props}
        />
        {leftIcon && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 flex -translate-y-1/2 text-[var(--text-muted)]"
          >
            {leftIcon}
          </span>
        )}
        {showClear && (
          <Tooltip content="Clear" className="absolute top-1/2 right-2 -translate-y-1/2">
            <button
              type="button"
              onClick={() => {
                clearInput(inputRef.current);
                onClear?.();
              }}
              aria-label="Clear search"
              className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </Tooltip>
        )}
      </div>
    );
  },
);

SearchField.displayName = 'SearchField';

export default SearchField;
