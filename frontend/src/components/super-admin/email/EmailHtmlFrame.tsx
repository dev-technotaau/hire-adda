'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EMAIL_IMAGE_PATH, proxyEmailImages } from '@/lib/email-html';

const FRAME_STYLE =
  'html{background:#fff;overflow-y:hidden}' +
  'body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;color:#111;margin:12px;overflow-wrap:anywhere}' +
  'img{max-width:100%;height:auto}a{color:#2563eb}';

/**
 * A received email as its sender designed it, in a sandboxed frame. allow-scripts
 * is absent, so its own JS can never run, and allow-same-origin lets this page
 * measure its height. The frame grows to fit, so the message list does the scrolling.
 */
export default function EmailHtmlFrame({
  html,
  onRendered,
}: {
  html: string;
  /** The frame reached its full height (its images have loaded or failed) */
  onRendered?: () => void;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(48);
  const [loaded, setLoaded] = useState(false);

  const srcDoc = useMemo(
    () =>
      `<!doctype html><html><head><base target="_blank"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${FRAME_STYLE}</style></head><body>${proxyEmailImages(html, EMAIL_IMAGE_PATH.inbox)}</body></html>`,
    [html],
  );

  const measure = useCallback(() => {
    try {
      const doc = ref.current?.contentDocument;
      if (!doc?.documentElement) return;
      const next = Math.max(doc.documentElement.scrollHeight, doc.body?.scrollHeight ?? 0);
      if (next > 0) setHeight(next);
    } catch {
      // Keep the height it has.
    }
  }, []);

  // A slow image holds back the load event: the text shouldn't sit in a sliver until then.
  useEffect(() => {
    if (loaded) return;
    const timer = setInterval(measure, 300);
    return () => clearInterval(timer);
  }, [loaded, measure]);

  return (
    <iframe
      ref={ref}
      title="Email message"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      className="block w-full rounded-lg border-0 bg-white"
      style={{ height }}
      srcDoc={srcDoc}
      onLoad={() => {
        measure();
        setLoaded(true);
        onRendered?.();
      }}
    />
  );
}
