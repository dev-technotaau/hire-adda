'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Copy, Mail, MoreHorizontal, X, type LucideIcon } from 'lucide-react';
import BrandIcon, { type BrandIconName } from '@/components/common/BrandIcon';
import { lockPageScroll } from '@/lib/scroll-lock';
import {
  canUseShareSheet,
  registerJobShareDialog,
  shareJobVia,
  type JobShareChannel,
  type JobShareRequest,
} from '@/lib/job-share';

type Option = {
  channel: JobShareChannel;
  label: string;
} & ({ brand: BrandIconName; icon?: never } | { icon: LucideIcon; brand?: never });

const OPTIONS: Option[] = [
  { channel: 'WHATSAPP', label: 'WhatsApp', brand: 'whatsapp' },
  { channel: 'LINKEDIN', label: 'LinkedIn', brand: 'linkedin' },
  { channel: 'X', label: 'X', brand: 'x' },
  { channel: 'FACEBOOK', label: 'Facebook', brand: 'facebook' },
  { channel: 'TELEGRAM', label: 'Telegram', brand: 'telegram' },
  { channel: 'EMAIL', label: 'Email', icon: Mail },
  { channel: 'COPY_LINK', label: 'Copy link', icon: Copy },
];
const MORE: Option = { channel: 'NATIVE', label: 'More', icon: MoreHorizontal };

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * The job share dialog (lib/job-share.ts): one for the whole app, mounted in
 * the root layout and opened by every share button. A phone with a share
 * sheet goes straight to the sheet instead.
 *
 * Above everything a page can open, the map included; Escape closes only it,
 * not a dialog underneath (the job alerts' matches); never counted as
 * opening a search result (data-result-ignore).
 */
export default function JobShareDialog() {
  const [request, setRequest] = useState<JobShareRequest | null>(null);
  const [sheet, setSheet] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    registerJobShareDialog((next) => {
      returnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setSheet(canUseShareSheet());
      setRequest(next);
    });
    return () => registerJobShareDialog(null);
  }, []);

  const close = useCallback(() => setRequest(null), []);

  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Before any other dialog's handler: only this one closes
        e.stopPropagation();
        e.preventDefault();
        close();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const items = dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    // Counted, so another dialog's hold on the page outlasts this one (lib/scroll-lock.ts)
    const unlockScroll = lockPageScroll();
    const frame = requestAnimationFrame(() =>
      dialogRef.current
        ?.querySelector<HTMLElement>('[data-share-first]')
        ?.focus({ preventScroll: true }),
    );
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey, true);
      unlockScroll();
      returnFocus.current?.focus?.({ preventScroll: true });
    };
  }, [request, close]);

  if (typeof document === 'undefined') return null;

  const options = sheet ? [...OPTIONS, MORE] : OPTIONS;
  const job = request?.job;
  const company = job && !job.isConfidential ? job.company?.companyName || job.companyName : null;
  const pick = (channel: JobShareChannel) => {
    if (!request) return;
    close();
    // In this click: the share sheet and the clipboard need it
    void shareJobVia(channel, request.job, request.surface, request.options);
  };

  return createPortal(
    <AnimatePresence>
      {request && job && (
        <div
          className="overlay-safe fixed inset-0 z-[1100] flex items-center justify-center"
          data-result-ignore
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="absolute inset-0 bg-black/50"
            onClick={close}
            aria-hidden="true"
          />
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="job-share-title"
            aria-describedby="job-share-job"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.15, ease: [0.4, 0, 0.2, 1] }}
            className="relative flex max-h-full w-full max-w-md flex-col overflow-y-auto rounded-xl bg-white p-4 shadow-[var(--shadow-xl)] sm:p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="job-share-title" className="text-lg font-semibold text-[var(--text)]">
                  Share this job
                </h2>
                <div id="job-share-job" className="mt-0.5 min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--text)]">{job.title}</p>
                  {(company || job.location) && (
                    <p className="truncate text-xs text-[var(--text-muted)]">
                      {[company, job.location].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="shrink-0 rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 min-[360px]:grid-cols-4">
              {options.map((o, i) => {
                const Icon = o.icon;
                return (
                  <button
                    key={o.channel}
                    type="button"
                    onClick={() => pick(o.channel)}
                    {...(i === 0 ? { 'data-share-first': '' } : {})}
                    className="group focus-visible:ring-primary/40 flex min-w-0 flex-col items-center gap-1.5 rounded-lg px-1 py-2 text-[var(--text-secondary)] transition-colors outline-none hover:bg-[var(--bg-secondary)] focus-visible:ring-2"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--bg-tertiary)] transition-colors group-hover:bg-white">
                      {o.brand ? (
                        <BrandIcon name={o.brand} brandColor className="h-5 w-5" />
                      ) : Icon ? (
                        <Icon className="h-5 w-5" aria-hidden />
                      ) : null}
                    </span>
                    <span className="w-full truncate text-center text-xs">{o.label}</span>
                  </button>
                );
              })}
            </div>

            <p className="mt-3 text-[11px] leading-snug text-[var(--text-muted)]">
              Each link carries its own share code, so we can see how often it’s opened.
            </p>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
