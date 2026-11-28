'use client';

import { useEffect, useRef, useState } from 'react';
import { Crown, Loader2, Maximize2, PauseCircle, ZoomIn } from 'lucide-react';
import { cn } from '@/lib/utils';
import Tooltip from '@/components/ui/Tooltip';
import type { ResumePageGeometry, ResumeShot } from '@/types/resume-builder';
import { estimatePages } from './design-utils';

const MM = 96 / 25.4;

interface Props {
  /** The resume as HTML (the server renders it; this only shows it) */
  html: string | null;
  /**
   * Or a picture of it: a Premium design for a candidate without Premium
   * comes drawn by the server, with the mark (its HTML would be the design)
   */
  image: ResumeShot | null;
  page: ResumePageGeometry | null;
  /** A Premium design shown to a candidate without Premium */
  locked: boolean;
  /** A newer preview is on its way */
  updating: boolean;
  failed: boolean;
  /** The Premium preview paused (the server is busy, or it was asked too often) */
  notice?: string | null;
  onRetry: () => void;
  /** The page count of a version, once its sheet is measured (with the HTML or picture it is for) */
  onMeasured?: (pages: number, source: string) => void;
}

/**
 * The resume as it will print, live (25 Nov 2026). Two frames take turns:
 * a new version loads in the hidden one and swaps in once it has drawn, so
 * the sheet never flashes while the candidate changes the design. Lines mark
 * where each page ends (approximately: the PDF keeps entries together).
 *
 * The HTML goes in a sandboxed frame with scripts off (the templates have
 * none, and their own policy forbids them); same-origin only so its height
 * can be read. A picture (a Premium design without Premium) is decoded
 * before it replaces what shows, for the same reason.
 */
export default function LivePreview({
  html,
  image,
  page,
  locked,
  updating,
  failed,
  notice,
  onRetry,
  onMeasured,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const frameA = useRef<HTMLIFrameElement>(null);
  const frameB = useRef<HTMLIFrameElement>(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState<'fit' | 'actual'>('fit');
  // The two frames: which shows, and what each holds
  const [slots, setSlots] = useState<[string | null, string | null]>([null, null]);
  const [visible, setVisible] = useState<0 | 1>(0);
  const [heights, setHeights] = useState<[number, number]>([0, 0]);
  const [incoming, setIncoming] = useState<string | null>(null);
  // A picture, once decoded; and which kind shows
  const [picture, setPicture] = useState<ResumeShot | null>(null);
  const [showing, setShowing] = useState<'html' | 'image'>('html');

  // New HTML goes into the hidden frame (state from props, during render)
  if (html && html !== incoming) {
    setIncoming(html);
    const hidden = (slots[visible] === null ? visible : 1 - visible) as 0 | 1;
    setSlots((s) => {
      const next: [string | null, string | null] = [s[0], s[1]];
      next[hidden] = html;
      return next;
    });
  }

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const pageW = (page?.widthMm ?? 210) * MM;
  const pageH = (page?.heightMm ?? 297) * MM;

  // A new picture shows once decoded (the last one stays until then)
  const reportRef = useRef(onMeasured);
  useEffect(() => {
    reportRef.current = onMeasured;
  });
  useEffect(() => {
    if (!image) return;
    let cancelled = false;
    const img = new Image();
    img.src = image.src;
    img
      .decode()
      .catch(() => undefined)
      .then(() => {
        if (cancelled) return;
        setPicture(image);
        setShowing('image');
        if (page) {
          reportRef.current?.(estimatePages(Math.max(pageH, image.sheetHeight), page), image.src);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [image, page, pageH]);

  const scale = zoom === 'fit' ? (width > 0 ? Math.min(1.25, (width - 2) / pageW) : 0) : 1;
  const contentH =
    showing === 'image' && picture
      ? Math.max(pageH, picture.sheetHeight)
      : Math.max(pageH, heights[visible] || pageH);
  const pages = page ? estimatePages(contentH, page) : 1;
  const hasContent = showing === 'image' ? Boolean(picture) : Boolean(slots[visible]);

  const measure = (i: 0 | 1, html: string) => {
    const doc = (i === 0 ? frameA : frameB).current?.contentDocument;
    const read = () => {
      // The sheet's own height: the document's is at least the frame's, which
      // still has the previous version's height while a shorter one loads
      const sheet = doc?.querySelector('.rs-page');
      const h = sheet
        ? Math.ceil(sheet.getBoundingClientRect().height)
        : (doc?.body?.scrollHeight ?? 0);
      setHeights((prev) => {
        const next: [number, number] = [prev[0], prev[1]];
        next[i] = h;
        return next;
      });
      return h;
    };
    const report = (h: number) => {
      if (page) onMeasured?.(estimatePages(Math.max(pageH, h), page), html);
    };
    read();
    // Fonts arrive after load: measure again once they have, then report
    if (doc?.fonts) {
      doc.fonts.ready.then(() => report(read())).catch(() => report(read()));
    } else {
      report(read());
    }
  };

  const onLoad = (i: 0 | 1) => {
    const html = slots[i];
    if (!html) return;
    measure(i, html);
    if (html === incoming) {
      setVisible(i);
      // HTML again (the design no longer needs Premium, or Premium came)
      if (!image) setShowing('html');
    }
  };

  // Where each page ends on the continuous sheet
  const breaks: number[] = [];
  if (page) {
    const usable = (page.heightMm - page.marginTopMm - page.marginBottomMm) * MM;
    for (let k = 1; k < pages; k++) breaks.push(page.marginTopMm * MM + k * usable);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
          <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 font-medium text-[var(--text-secondary)] ring-1 ring-[var(--border)]">
            {pages === 1 ? '1 page' : `About ${pages} pages`}
          </span>
          {locked && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-700 ring-1 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30">
              <Crown className="h-3 w-3" aria-hidden="true" /> Premium preview
            </span>
          )}
          {updating && (
            <span className="inline-flex items-center gap-1">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Updating
            </span>
          )}
          {notice && !updating && (
            <Tooltip content={notice}>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg)] px-2.5 py-1 font-medium text-[var(--text-secondary)] ring-1 ring-[var(--border)]">
                <PauseCircle className="h-3 w-3" aria-hidden="true" /> Preview paused
              </span>
            </Tooltip>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Tooltip content="Fit the page to the width">
            <button
              type="button"
              onClick={() => setZoom('fit')}
              aria-pressed={zoom === 'fit'}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium',
                zoom === 'fit'
                  ? 'bg-[var(--bg)] text-[var(--text)] ring-1 ring-[var(--border)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]',
              )}
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" /> Fit
            </button>
          </Tooltip>
          <Tooltip content="Actual size">
            <button
              type="button"
              onClick={() => setZoom('actual')}
              aria-pressed={zoom === 'actual'}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium',
                zoom === 'actual'
                  ? 'bg-[var(--bg)] text-[var(--text)] ring-1 ring-[var(--border)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]',
              )}
            >
              <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" /> 100%
            </button>
          </Tooltip>
        </div>
      </div>

      <div
        ref={boxRef}
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain rounded-xl bg-[var(--bg-tertiary)] p-3 sm:p-5"
      >
        {failed && !hasContent ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 py-20 text-center text-sm text-[var(--text-muted)]">
            The preview couldn’t be loaded.
            <button
              type="button"
              onClick={onRetry}
              className="text-primary cursor-pointer font-semibold hover:underline"
            >
              Try again
            </button>
          </div>
        ) : !hasContent ? (
          <div className="flex h-full items-center justify-center py-24">
            <Loader2 className="h-7 w-7 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
          </div>
        ) : null}

        {scale > 0 && (
          <div
            className="relative mx-auto shadow-[0_6px_28px_rgba(15,23,42,0.18)]"
            style={{ width: pageW * scale, height: contentH * scale }}
          >
            <div
              className="absolute top-0 left-0 origin-top-left"
              style={{ width: pageW, height: contentH, transform: `scale(${scale})` }}
            >
              {showing === 'image' && picture && (
                // A data: URI drawn by the server (next/image adds nothing here)
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={picture.src}
                  alt="Your resume, Premium preview"
                  draggable={false}
                  className="absolute top-0 left-0 z-[1] max-w-none bg-white select-none"
                  style={{ width: pageW, height: picture.height }}
                />
              )}
              {showing === 'image' && picture && picture.sheetHeight > picture.height && (
                <div
                  className="absolute right-0 left-0 z-[1] flex items-start justify-center bg-white pt-16 text-center text-[22px] text-gray-500"
                  style={{ top: picture.height, height: picture.sheetHeight - picture.height }}
                >
                  The Premium preview shows the first pages. The PDF has them all.
                </div>
              )}
              {slots[0] && (
                <iframe
                  ref={frameA}
                  title={visible === 0 ? 'Your resume, live preview' : 'Next preview'}
                  srcDoc={slots[0]}
                  sandbox="allow-same-origin"
                  onLoad={() => onLoad(0)}
                  scrolling="no"
                  tabIndex={visible === 0 && showing === 'html' ? 0 : -1}
                  aria-hidden={visible === 0 && showing === 'html' ? undefined : true}
                  className={cn(
                    'absolute inset-0 border-0 bg-white',
                    visible === 0 && showing === 'html'
                      ? 'z-[1] opacity-100'
                      : 'pointer-events-none z-0 opacity-0',
                  )}
                  style={{ width: pageW, height: contentH }}
                />
              )}
              {slots[1] && (
                <iframe
                  ref={frameB}
                  title={visible === 1 ? 'Your resume, live preview' : 'Next preview'}
                  srcDoc={slots[1]}
                  sandbox="allow-same-origin"
                  onLoad={() => onLoad(1)}
                  scrolling="no"
                  tabIndex={visible === 1 && showing === 'html' ? 0 : -1}
                  aria-hidden={visible === 1 && showing === 'html' ? undefined : true}
                  className={cn(
                    'absolute inset-0 border-0 bg-white',
                    visible === 1 && showing === 'html'
                      ? 'z-[1] opacity-100'
                      : 'pointer-events-none z-0 opacity-0',
                  )}
                  style={{ width: pageW, height: contentH }}
                />
              )}
              {breaks.map((y, k) => (
                <div
                  key={y}
                  aria-hidden="true"
                  className="pointer-events-none absolute right-0 left-0 z-[2] border-t border-dashed border-sky-600/70"
                  style={{ top: y }}
                >
                  <span className="absolute -top-2.5 right-2 rounded bg-sky-700 px-1.5 py-px text-[10px] font-semibold text-white">
                    Page {k + 2}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
