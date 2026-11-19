/**
 * A server-side fetch tried once more when the connection fails before any
 * answer (Sentry HIRE-ADDA-WEB-10, 19 Nov 2026: one pod's request for sitemap
 * file 3138 never left it), and nothing else asked for twice.
 */
jest.mock('next/navigation', () => ({
  // Next.js's own signals carry a digest; anything else is an ordinary error
  unstable_rethrow: (err: unknown) => {
    if ((err as { digest?: unknown } | null)?.digest === 'NEXT_SIGNAL') throw err;
  },
}));

import { fetchFailure, fetchOnceMore } from '@/lib/fetch-once-more';

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

const answer = (status: number) => ({ ok: status < 400, status }) as Response;

describe('fetchOnceMore', () => {
  it('asks once more when the connection fails before any answer', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(answer(200));
    await expect(fetchOnceMore('http://nginx/api/v1/x', {})).resolves.toMatchObject({
      status: 200,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never asks again for an answer, even an error status', async () => {
    fetchMock.mockResolvedValue(answer(503));
    await expect(fetchOnceMore('http://nginx/api/v1/x', {})).resolves.toMatchObject({
      status: 503,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gives up when the second try fails too', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(fetchOnceMore('http://nginx/api/v1/x', {})).rejects.toThrow('fetch failed');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("passes Next.js's own signals straight through", async () => {
    const signal = Object.assign(new Error('dynamic'), { digest: 'NEXT_SIGNAL' });
    fetchMock.mockRejectedValue(signal);
    await expect(fetchOnceMore('http://nginx/api/v1/x', {})).rejects.toBe(signal);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('fetchFailure', () => {
  it('names what lay under a failed fetch', () => {
    const err = new TypeError('fetch failed', {
      cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }),
    });
    expect(fetchFailure(err)).toBe('fetch failed: ECONNRESET');
  });

  it("is the error's own message when nothing lies under it", () => {
    expect(fetchFailure(new Error('the catalogue page answered 503'))).toBe(
      'the catalogue page answered 503',
    );
    expect(fetchFailure('socket hang up')).toBe('socket hang up');
  });
});
