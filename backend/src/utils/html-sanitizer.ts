import DOMPurify, { clearWindow } from 'isomorphic-dompurify';
import logger from '../config/logger';

type SanitizeConfig = NonNullable<Parameters<typeof DOMPurify.sanitize>[1]>;

/** Strings parsed on one window before it's replaced. A new window takes about 5 ms. */
export const PARSES_PER_WINDOW = 500;

let parses = 0;

/**
 * DOMPurify.sanitize on a window that gets replaced regularly. Use this, not DOMPurify
 * directly: isomorphic-dompurify keeps one jsdom window for the life of the process,
 * and jsdom gives every document it parses a selector engine that adds event listeners
 * to that window and never removes them, so each parsed string stays in memory for as
 * long as the window does. That was the ingest worker's leak: about 50 MiB an hour
 * until it crashed at its heap limit every 5 to 6 hours (heap profile, 2 Nov 2026).
 */
export function sanitizeHtml(dirty: string, config: SanitizeConfig): string {
  const clean = DOMPurify.sanitize(dirty, config) as string;
  // Text with no tags comes straight back without being parsed, so it costs nothing.
  if (dirty.includes('<')) {
    parses += 1;
    if (parses >= PARSES_PER_WINDOW) {
      parses = 0;
      replaceWindow();
    }
  }
  return clean;
}

function replaceWindow(): void {
  try {
    clearWindow();
  } catch (err) {
    // The result is already good, so tidying up mustn't fail the caller.
    logger.warn('Could not replace the HTML sanitiser window', {
      err: err instanceof Error ? err.message : err,
    });
  }
}
