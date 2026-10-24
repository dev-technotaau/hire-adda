/**
 * Deep-page cursors (utils/search-cursor.ts): `search_after` values carried
 * by the public jobs API past OpenSearch's 10,000-result window (task 0.9).
 */
import { decodeSearchCursor, encodeSearchCursor } from '../search-cursor';

describe('search cursors', () => {
  it('round-trips sort values', () => {
    const values = [12.5, '0b8f6c3e-1d2a-4f4b-9e1a-6a2f3c1d9e00'];
    expect(decodeSearchCursor(encodeSearchCursor(values))).toEqual(values);
  });

  it('is URL-safe', () => {
    expect(encodeSearchCursor([1730000000000, 'a/b+c'])).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('rejects anything that is not a short list of strings and numbers', () => {
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    expect(decodeSearchCursor('not-a-cursor')).toBeUndefined();
    expect(decodeSearchCursor(enc({ a: 1 }))).toBeUndefined();
    expect(decodeSearchCursor(enc([]))).toBeUndefined();
    expect(decodeSearchCursor(enc([1, 2, 3, 4, 5]))).toBeUndefined();
    expect(decodeSearchCursor(enc([1, { x: 1 }]))).toBeUndefined();
  });
});
