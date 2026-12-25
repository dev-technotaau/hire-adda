const PHONEISH = /\+?[\d\s().-]{8,}/;
const EMAILISH = /[^\s@]+@[^\s@]+\.[^\s@]+/;

/**
 * An element's words, those of its parts kept apart. A menu entry's title,
 * badge and note have no space between them in the page: `textContent` alone
 * reported "Community FeedNewNew jobs and…" (until 24 Dec 2026).
 */
const wordsOf = (el: Element): string =>
  Array.from(el.childNodes, (node) =>
    node instanceof Element
      ? ` ${wordsOf(node)} `
      : node.nodeType === Node.TEXT_NODE
        ? node.textContent
        : '',
  ).join('');

/**
 * What a clicked link or button is called in the reports: its own label, else
 * its words, short; nothing when they hold a number to call or an email.
 */
export function labelOf(el: Element): string | undefined {
  const own = el.getAttribute('data-track-label');
  if (own) return own.slice(0, 60);
  const text = (el.getAttribute('aria-label') || wordsOf(el)).replace(/\s+/g, ' ').trim();
  if (!text || PHONEISH.test(text) || EMAILISH.test(text)) return undefined;
  return text.slice(0, 60);
}
