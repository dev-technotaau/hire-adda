'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import Tooltip from './Tooltip';
import { noteWindowOpened } from '@/lib/analytics/page-tracker';
import { lockPageScroll } from '@/lib/scroll-lock';

type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: ModalSize;
  className?: string;
  /**
   * The form's id in the conversion reports (/super-admin/conversions →
   * Forms) when the dialog is a form: its starts and abandons are then
   * counted (components/analytics/AutoTracker.tsx).
   */
  trackForm?: string;
  /**
   * The window's name in the visitor analytics (/super-admin/conversions →
   * Entry points: windows opened, and what opened them). Defaults to
   * `trackForm`; a dialog with neither isn't counted.
   */
  trackOpen?: string;
}

const sizeStyles: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  // As big as the screen allows: the overlay's padding is the margin
  full: 'max-w-none',
};

function Modal({
  isOpen,
  onClose,
  title,
  children,
  footer,
  size = 'md',
  className,
  trackForm,
  trackOpen,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  // Its own: with two dialogs open (a question over a form), the second was
  // announced with the first one's title (30 Nov 2026)
  const ownId = useId();
  const titleId = title ? `modal-title-${ownId}` : undefined;

  // Store latest callbacks in refs so the keydown listener always calls the
  // current version without needing to re-attach (which would re-focus the
  // dialog container and steal focus from inputs inside the modal).
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Visitor analytics: the window opened, and what was clicked to open it
  const openName = trackOpen ?? trackForm;
  useEffect(() => {
    if (isOpen && openName) noteWindowOpened(openName);
  }, [isOpen, openName]);

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current = document.activeElement as HTMLElement;

    const onKeyDown = (e: KeyboardEvent) => {
      // Escape
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      // Focus trap
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    // The page behind stays where it is, sticky header and sidebar included
    const unlockScroll = lockPageScroll();

    // Focus the dialog only on initial open
    requestAnimationFrame(() => {
      dialogRef.current?.focus({ preventScroll: true });
    });

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      unlockScroll();
      // Restore focus on close, without scrolling the page to it
      if (previousFocusRef.current) {
        previousFocusRef.current.focus({ preventScroll: true });
        previousFocusRef.current = null;
      }
    };
  }, [isOpen]);

  if (typeof window === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        // The overlay's padding keeps the dialog clear of the screen edges
        // and, on phones, of the notch and the home indicator; the dialog
        // fills what is left at most (`max-h-full`), which follows the
        // visible area as a mobile browser's toolbars show and hide (100vh
        // didn't, and could put the footer buttons under the toolbar)
        <div className="overlay-safe fixed inset-0 z-50 flex items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 bg-black/50"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            data-track-form={trackForm}
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
            // `overflow-hidden` is required so child content
            // (gradient heros, bleed strips with negative margins, the
            // built-in absolute-positioned close button) respects the
            // rounded-xl corner clip. Without it, inner blocks that
            // overshoot via `-mx-*` / `-mb-*` paint past the rounded
            // boundary and produce visible square corners.
            // The inner scroll container still has its own
            // `overflow-y-auto`, so scrolling inside the modal works
            // independently of this clip.
            className={cn(
              'relative flex max-h-full w-full flex-col overflow-hidden rounded-xl bg-white shadow-[var(--shadow-xl)] outline-none',
              sizeStyles[size],
              className,
            )}
          >
            {title && (
              // A long title wraps beside the close button (phones)
              <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3 sm:px-6 sm:py-4">
                <h2
                  id={titleId}
                  className="min-w-0 text-lg font-semibold break-words text-[var(--text)]"
                >
                  {title}
                </h2>
                {/* Never squeezed by a long title (the tooltip's wrapper may shrink) */}
                <Tooltip content="Close dialog" className="shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close dialog"
                    className="shrink-0 rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </Tooltip>
              </div>
            )}
            {!title && (
              <Tooltip content="Close dialog">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close dialog"
                  className="absolute top-4 right-4 z-10 rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
                >
                  <X className="h-5 w-5" />
                </button>
              </Tooltip>
            )}
            <div
              data-lenis-prevent
              className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6"
            >
              {children}
            </div>
            {/* A row of footer buttons wraps on a narrow screen instead of
                running past the dialog's edge */}
            {footer && (
              <div className="border-t border-[var(--border)] px-4 py-3 sm:px-6 sm:py-4 [&>div]:flex-wrap">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

Modal.displayName = 'Modal';

export default Modal;
