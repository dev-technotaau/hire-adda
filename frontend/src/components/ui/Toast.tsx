'use client';

/**
 * Toasts: the short messages that confirm an action, report an error or show
 * progress (redesigned 13 Nov 2026).
 *
 * `showToast.success | error | warning | info | loading(message, options?)`
 * keeps the API it always had: `options` is Sonner's (`id` updates a toast in
 * place, `duration`, `action`, `cancel`, `onDismiss`, …) or just the
 * description as a string. New: `progress` (0–100) draws a loading toast's
 * progress, and `showToast.promise` follows a promise from loading to done.
 *
 * Sonner still runs them: stacking, swipe to dismiss, the countdown pausing
 * while the pointer is over them, Alt+T to reach them by keyboard, the live
 * region. Each toast is drawn by ToastCard instead of Sonner's default:
 *   - a tone: the icon, an accent down the left edge, and a bar showing the
 *     time left, which pauses exactly when Sonner's countdown does (hover,
 *     Alt+T, a swipe, a hidden tab: globals.css "Toasts")
 *   - how long it stays follows how much there is to read; errors stay
 *     longer, a toast with an action at least 8 s; `duration` still wins
 *   - the same toast shown again while it's still up isn't stacked twice:
 *     it counts (×2, ×3) and its time starts over
 *   - errors are announced at once (role="alert") and their text can be
 *     copied for support; Escape dismisses the toast that has focus
 *   - below the header on larger screens, across the top on phones (clear of
 *     the notch); at most three stacked, the rest behind, spread out on hover
 *   - motion: the icon pops in, an error's shakes, a success's tick draws
 *     itself; none of it with reduced motion
 */

import {
  isValidElement,
  useEffect,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { toast as sonner, Toaster as SonnerToaster, type ExternalToast } from 'sonner';
import { Check, Copy, Info, Loader2, TriangleAlert, X } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';

type Tone = 'success' | 'error' | 'warning' | 'info' | 'loading';

export interface ShowToastOptions extends ExternalToast {
  /** A loading toast's progress, 0–100: a bar under its text */
  progress?: number;
}

type ToastButton = ExternalToast['action'];

interface ActionSpec {
  label: ReactNode;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}

const isActionSpec = (value: unknown): value is ActionSpec =>
  typeof value === 'object' &&
  value !== null &&
  !isValidElement(value) &&
  'label' in value &&
  'onClick' in value;

/**
 * How long a toast stays: long enough to read (about 230 words a minute
 * after a glance), never less than its tone's floor, at least 8 s when it
 * offers an action, at most 15 s.
 */
function readingTime(tone: Tone, title: string, description: string, hasAction: boolean): number {
  const words = `${title} ${description}`.trim().split(/\s+/).filter(Boolean).length;
  const reading = 2000 + words * 260;
  const floor = tone === 'error' ? 6000 : tone === 'warning' ? 5500 : 4000;
  return Math.min(Math.max(reading, floor, hasAction ? 8000 : 0), 15000);
}

/** The toasts up now, by what they say, so the same one shown again counts instead of stacking */
const live = new Map<string, { id: string | number; count: number }>();
/** Each draw's number: the time-left bar starts over with every update */
let drawn = 0;

function defaultIcon(tone: Tone): ReactNode {
  switch (tone) {
    case 'success':
      return <Check className="h-4 w-4" strokeWidth={3} />;
    case 'error':
      return <X className="h-4 w-4" strokeWidth={3} />;
    case 'warning':
      return <TriangleAlert className="h-4 w-4" strokeWidth={2.5} />;
    case 'loading':
      return <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.5} />;
    default:
      return <Info className="h-[18px] w-[18px]" strokeWidth={2.25} />;
  }
}

interface ToastCardProps {
  id: string | number;
  tone: Tone;
  title: string;
  description?: ReactNode;
  action?: ToastButton;
  cancel?: ToastButton;
  icon?: ReactNode;
  count: number;
  duration: number;
  progress?: number;
  version: number;
  dismissible: boolean;
}

function ToastCard({
  id,
  tone,
  title,
  description,
  action,
  cancel,
  icon,
  count,
  duration,
  progress,
  version,
  dismissible,
}: ToastCardProps) {
  const [copied, setCopied] = useState(false);
  const isError = tone === 'error';
  // A loading toast waits for its update; Infinity never runs out
  const timed = tone !== 'loading' && Number.isFinite(duration) && duration > 0;
  // A loading toast is closed by its work finishing, as before
  const closable = dismissible && tone !== 'loading';
  const progressValue =
    typeof progress === 'number' && Number.isFinite(progress)
      ? Math.min(100, Math.max(0, progress))
      : null;

  const close = () => sonner.dismiss(id);

  const button = (spec: ToastButton, kind: 'action' | 'cancel') => {
    if (!spec) return null;
    if (!isActionSpec(spec)) return spec as ReactNode;
    return (
      <button
        type="button"
        className={kind === 'action' ? 'ha-toast-action' : 'ha-toast-cancel'}
        onClick={(event) => {
          spec.onClick(event);
          // As Sonner does: the toast goes, unless the handler kept it
          if (!event.defaultPrevented) close();
        }}
      >
        {spec.label}
      </button>
    );
  };

  /** An error's text, the page and the time, for whoever helps them */
  const copyDetails = async () => {
    const text = [
      title,
      typeof description === 'string' ? description : '',
      `${window.location.pathname} · ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (an old browser, an insecure page): nothing to do
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && closable) {
      event.stopPropagation();
      close();
    }
  };

  return (
    <div
      className="ha-toast"
      data-tone={tone}
      // Errors at once; the rest through Sonner's polite live region
      role={isError ? 'alert' : undefined}
      onKeyDown={onKeyDown}
    >
      <div className="flex items-start gap-3 py-3 pr-2.5 pl-4">
        <span key={tone} className="ha-toast-icon" aria-hidden="true">
          {icon ?? defaultIcon(tone)}
        </span>
        <div className="min-w-0 flex-1 pt-1.5">
          <p className="text-sm leading-5 font-semibold text-[var(--text)]">
            {title}
            {count > 1 && (
              <>
                <span key={count} className="ha-toast-count" aria-hidden="true">
                  ×{count}
                </span>
                <span className="sr-only">, shown {count} times</span>
              </>
            )}
          </p>
          {description ? (
            <div className="mt-1 text-[13px] leading-[1.45] text-[var(--text-secondary)]">
              {description}
            </div>
          ) : null}
          {tone === 'loading' && progressValue !== null && (
            <div
              className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--bg-tertiary)]"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progressValue)}
              aria-label={title}
            >
              <div className="ha-toast-meter" style={{ width: `${progressValue}%` }} />
            </div>
          )}
          {(action || cancel) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {button(action, 'action')}
              {button(cancel, 'cancel')}
            </div>
          )}
        </div>
        {(isError || closable) && (
          <div className="flex shrink-0 items-center gap-0.5">
            {isError && (
              <Tooltip content={copied ? 'Copied' : 'Copy error details'}>
                <button
                  type="button"
                  className="ha-toast-icon-button"
                  onClick={copyDetails}
                  aria-label={copied ? 'Copied' : 'Copy error details'}
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </Tooltip>
            )}
            {closable && (
              <Tooltip content="Dismiss">
                <button
                  type="button"
                  className="ha-toast-icon-button"
                  onClick={close}
                  aria-label="Dismiss notification"
                >
                  <X className="h-4 w-4" />
                </button>
              </Tooltip>
            )}
          </div>
        )}
      </div>
      {timed && (
        <span
          key={version}
          className="ha-toast-progress"
          style={{ animationDuration: `${duration}ms` }}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

/** Show (or, with `options.id`, update) a toast of a tone; returns its id. */
function present(tone: Tone, message: string, raw?: ShowToastOptions | string): string | number {
  const options: ShowToastOptions = typeof raw === 'string' ? { description: raw } : (raw ?? {});
  const {
    description: rawDescription,
    action,
    cancel,
    icon,
    progress,
    duration,
    id,
    onDismiss,
    onAutoClose,
    ...rest
  } = options;
  const description = typeof rawDescription === 'function' ? rawDescription() : rawDescription;
  const descriptionText = typeof description === 'string' ? description : '';

  // The same toast, still up: counted, its time started over
  const key = `${tone}\u0000${message}\u0000${descriptionText}`;
  const repeat = id === undefined && tone !== 'loading' ? live.get(key) : undefined;
  const count = repeat ? repeat.count + 1 : 1;

  const time =
    duration ??
    (tone === 'loading'
      ? Infinity
      : readingTime(tone, message, descriptionText, Boolean(action || cancel)));
  // A different duration makes Sonner start its countdown afresh (a millisecond per repeat)
  const shownFor = Number.isFinite(time) ? time + (count - 1) : time;
  drawn += 1;
  const version = drawn;

  let toastId: string | number | undefined = id ?? repeat?.id;
  const forget = () => {
    const entry = live.get(key);
    if (entry && entry.id === toastId) live.delete(key);
  };

  toastId = sonner.custom(
    (sonnerId) => (
      <ToastCard
        id={sonnerId}
        tone={tone}
        title={message}
        description={description}
        action={action}
        cancel={cancel}
        icon={icon}
        count={count}
        duration={shownFor}
        progress={progress}
        version={version}
        dismissible={rest.dismissible !== false}
      />
    ),
    {
      ...rest,
      ...(toastId !== undefined ? { id: toastId } : {}),
      duration: shownFor,
      onDismiss: (t) => {
        forget();
        onDismiss?.(t);
      },
      onAutoClose: (t) => {
        forget();
        onAutoClose?.(t);
      },
    },
  );

  if (id === undefined && tone !== 'loading') live.set(key, { id: toastId, count });
  return toastId;
}

export function Toaster() {
  // Sonner pauses a toast's countdown while the tab is hidden; the bar that
  // shows it follows (globals.css "Toasts")
  useEffect(() => {
    const sync = () =>
      document.documentElement.toggleAttribute('data-ha-page-hidden', document.hidden);
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      document.documentElement.removeAttribute('data-ha-page-hidden');
    };
  }, []);

  return (
    <SonnerToaster
      position="top-right"
      // Below the header (64–80px) on larger screens, and below the launch bar
      // above it, so its menus stay in reach
      offset={{ top: 'calc(84px + var(--launch-bar-h, 0px))', right: 20 }}
      // Phones: across the top, clear of the notch
      mobileOffset={{ top: 'calc(env(safe-area-inset-top, 0px) + 10px)', left: 10, right: 10 }}
      gap={10}
      visibleToasts={3}
      style={{ '--width': '384px' } as CSSProperties}
      // Sonner's own look, for a toast made straight through Sonner (none
      // should be: showToast draws every toast)
      richColors
      closeButton
      toastOptions={{
        style: {
          fontFamily: 'var(--font-inter), Inter, system-ui, sans-serif',
        },
        classNames: {
          toast: 'border border-[var(--border)] shadow-lg rounded-xl',
          title: 'text-sm font-medium text-[var(--text)]',
          description: 'text-sm text-[var(--text-secondary)]',
        },
      }}
    />
  );
}

/** Show a toast; `options` is Sonner's, or just the description as a string. Returns its id. */
export const showToast = {
  success: (message: string, options?: ShowToastOptions | string) =>
    present('success', message, options),
  error: (message: string, options?: ShowToastOptions | string) =>
    present('error', message, options),
  warning: (message: string, options?: ShowToastOptions | string) =>
    present('warning', message, options),
  info: (message: string, options?: ShowToastOptions | string) => present('info', message, options),
  /** Until updated with the same `id` (to success or error) or dismissed; `progress` 0–100 */
  loading: (message: string, options?: ShowToastOptions | string) =>
    present('loading', message, options),
  /** One toast that follows a promise: loading, then its success or error, in place */
  promise: <T,>(
    promise: Promise<T> | (() => Promise<T>),
    messages: {
      loading: string;
      success: string | ((data: T) => string);
      error: string | ((error: unknown) => string);
    },
    options?: ShowToastOptions,
  ): Promise<T> => {
    const id = present('loading', messages.loading, options);
    const running = typeof promise === 'function' ? promise() : promise;
    running.then(
      (data) =>
        present(
          'success',
          typeof messages.success === 'function' ? messages.success(data) : messages.success,
          { ...options, id },
        ),
      (error: unknown) =>
        present(
          'error',
          typeof messages.error === 'function' ? messages.error(error) : messages.error,
          { ...options, id },
        ),
    );
    return running;
  },
  dismiss: (id?: string | number) => {
    if (id === undefined) live.clear();
    return sonner.dismiss(id);
  },
};
