'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import type { ResumeShot } from '@/types/resume-builder';

/** A4 at 96 dpi, the size the resume templates are designed for */
const PAGE_WIDTH = 794;
const PAGE_HEIGHT = 1123;

interface Props {
  /** The resume as HTML (a template rendered by the server) */
  html?: string | null;
  /**
   * Or a picture of it: how a Premium design reaches a candidate without
   * Premium (the server draws it, with the "Premium preview" mark)
   */
  image?: ResumeShot | null;
  /** Read by screen readers */
  title: string;
  /**
   * `page`: the first page only, cropped to `cropHeight` (a thumbnail).
   * `full`: the whole resume, as tall as it is.
   */
  mode?: 'page' | 'full';
  /** For `page`: how much of the page to show, in page pixels */
  cropHeight?: number;
  className?: string;
}

/**
 * A resume drawn as a sheet of paper, scaled to the width it is given.
 *
 * The HTML goes in a sandboxed frame with scripts off (the templates have
 * none), so nothing in it can run or reach the page. Same-origin only so the
 * frame's height can be read for the full view. A picture is shown as it is.
 */
export default function ResumeSheet({
  html,
  image,
  title,
  mode = 'page',
  cropHeight = PAGE_HEIGHT,
  className,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [width, setWidth] = useState(0);
  const [contentHeight, setContentHeight] = useState(PAGE_HEIGHT);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const measure = () => {
    if (mode !== 'full') return;
    const doc = frameRef.current?.contentDocument;
    const h = doc?.documentElement?.scrollHeight ?? 0;
    if (h > 0) setContentHeight(Math.max(PAGE_HEIGHT, h));
  };

  const pageWidth = image?.width ?? PAGE_WIDTH;
  const scale = width > 0 ? width / pageWidth : 0;
  const fullHeight = image ? Math.max(PAGE_HEIGHT, image.height) : contentHeight;
  const frameHeight = mode === 'full' ? fullHeight : cropHeight;

  return (
    <div
      ref={boxRef}
      className={cn('relative w-full overflow-hidden bg-white', className)}
      style={{
        height: scale ? frameHeight * scale : undefined,
        aspectRatio: scale ? undefined : `${pageWidth} / ${frameHeight}`,
      }}
    >
      {scale > 0 && image ? (
        // A data: URI drawn by the server (next/image adds nothing here)
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image.src}
          alt={mode === 'page' ? '' : title}
          aria-hidden={mode === 'page' ? true : undefined}
          draggable={false}
          className="pointer-events-none absolute top-0 left-0 max-w-none select-none"
          style={{ width: image.width * scale, height: image.height * scale }}
        />
      ) : scale > 0 && html ? (
        <iframe
          ref={frameRef}
          title={title}
          srcDoc={html}
          sandbox="allow-same-origin"
          onLoad={measure}
          scrolling="no"
          tabIndex={mode === 'page' ? -1 : 0}
          aria-hidden={mode === 'page' ? true : undefined}
          className="pointer-events-none absolute top-0 left-0 origin-top-left border-0"
          style={{
            width: PAGE_WIDTH,
            height: frameHeight,
            transform: `scale(${scale})`,
          }}
        />
      ) : null}
    </div>
  );
}
