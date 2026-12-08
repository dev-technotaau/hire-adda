/** @jest-environment node */
/**
 * Reading Accept for the agent features (lib/agent/accept.ts): only a client
 * that names Markdown itself gets it, browsers and curl never do, and q-values
 * decide between Markdown, HTML and JSON as RFC 9110 says.
 */
import { parseAccept, prefersHtml, prefersJson, prefersMarkdown, weightOf } from '../accept';

const BROWSER =
  'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8';

describe('prefersHtml', () => {
  it.each([
    [BROWSER, true],
    ['text/html', true],
    ['*/*', false],
    ['text/markdown, text/html', false],
    ['application/json, text/html;q=0.5', false],
    ['', false],
  ])('%s → %s', (header, wanted) => {
    expect(prefersHtml(header)).toBe(wanted);
  });
});

describe('prefersMarkdown', () => {
  it.each([
    ['text/markdown', true],
    ['text/markdown, text/html', true],
    ['text/html, text/markdown', true],
    ['text/markdown;q=1, text/html;q=0.9', true],
    ['text/x-markdown', true],
    ['TEXT/MARKDOWN', true],
    ['text/markdown, */*;q=0.1', true],
    ['text/html, text/markdown;q=0.5', false],
    ['text/markdown;q=0', false],
    ['text/markdown;q=0, text/html', false],
    ['*/*', false],
    ['text/*', false],
    [
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      false,
    ],
    ['application/json', false],
    ['', false],
  ])('%s → %s', (header, wanted) => {
    expect(prefersMarkdown(header)).toBe(wanted);
  });

  it('gives no Markdown without a header', () => {
    expect(prefersMarkdown(null)).toBe(false);
    expect(prefersMarkdown(undefined)).toBe(false);
  });
});

describe('prefersJson', () => {
  it.each([
    ['application/json', true],
    ['application/json, text/markdown;q=0.5', true],
    ['application/json, text/markdown', false],
    ['application/json, text/plain, */*', false],
    ['*/*', false],
    ['text/markdown', false],
    ['application/json;q=0', false],
  ])('%s → %s', (header, wanted) => {
    expect(prefersJson(header)).toBe(wanted);
  });
});

describe('weightOf', () => {
  it('takes the most specific range, and 0 when none matches', () => {
    const ranges = parseAccept('text/*;q=0.4, text/html;q=0.9, */*;q=0.1');
    expect(weightOf(ranges, 'text/html')).toBe(0.9);
    expect(weightOf(ranges, 'text/markdown')).toBe(0.4);
    expect(weightOf(ranges, 'image/png')).toBe(0.1);
    expect(weightOf(parseAccept('text/html'), 'image/png')).toBe(0);
  });

  it('reads a bad q as 0 and skips ranges that are not media types', () => {
    const ranges = parseAccept('text/markdown;q=abc, nonsense, */html, text/html;q=1.5');
    expect(ranges.map((r) => `${r.type}/${r.subtype}:${r.q}`)).toEqual([
      'text/markdown:0',
      'text/html:0',
    ]);
  });

  it('reads at most 64 ranges of a long header', () => {
    const header = Array.from({ length: 200 }, (_v, i) => `x/y${i}`).join(', ');
    expect(parseAccept(header).length).toBeLessThanOrEqual(64);
  });
});
