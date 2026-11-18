/**
 * OpenSearch that can't be reached or can't answer (a node restarting, the
 * cluster still starting) is answered 503 with a Retry-After, and reported to
 * Sentry as one grouped warning a minute instead of an error per request
 * (17 Nov 2026: ~130 public 500s in under a minute during a deploy).
 */
const captureMessage = jest.fn();

jest.mock('@sentry/node', () => ({
  captureMessage: (...args: unknown[]) => captureMessage(...args),
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import type { NextFunction, Request, Response } from 'express';
import { errors } from '@opensearch-project/opensearch';
import { errorHandler } from '../error';
import { isSearchUnavailable } from '../../utils/search-unavailable';

const meta = (body: unknown = null, statusCode: number | null = null) =>
  ({ body, statusCode, headers: {}, meta: {} }) as never;

const searchError = (type: string, causes: string[], statusCode: number) =>
  new errors.ResponseError(
    meta(
      {
        error: {
          type,
          root_cause: causes.map((cause) => ({ type: cause, reason: 'Node not connected' })),
        },
        status: statusCode,
      },
      statusCode
    )
  );

const nodeGone = () =>
  searchError('search_phase_execution_exception', ['node_not_connected_exception'], 500);

function answer(err: unknown) {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    getHeader(name: string) {
      return headers[name.toLowerCase()];
    },
  };
  const req = {
    id: 'req-1',
    baseUrl: '/api/v1/public',
    path: '/jobs',
    route: { path: '/jobs' },
  };
  const next = (() => undefined) as NextFunction;
  errorHandler(err, req as unknown as Request, res as unknown as Response, next);
  return { res, headers };
}

/** Sentry is loaded when it is needed: let that finish */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("a search cluster that can't answer", () => {
  it('is answered 503 with a Retry-After, and reported as one warning a minute', async () => {
    const first = answer(nodeGone());
    expect(first.res.statusCode).toBe(503);
    expect(first.headers['retry-after']).toBe('10');
    expect(first.res.body).toMatchObject({ success: false, error: { code: 'SEARCH_UNAVAILABLE' } });
    answer(new errors.ConnectionError('Connection Error', meta()));
    await settled();
    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(captureMessage.mock.calls[0][1]).toMatchObject({
      level: 'warning',
      fingerprint: ['search-unavailable'],
      tags: { route: '/api/v1/public/jobs' },
      extra: {
        requests: 1,
        reason:
          'search_phase_execution_exception: [node_not_connected_exception] Reason: Node not connected',
      },
    });
  });
});

describe('isSearchUnavailable', () => {
  it("tells the cluster being out of reach from a query's own error", () => {
    expect(isSearchUnavailable(nodeGone())).toBe(true);
    expect(isSearchUnavailable(new errors.ConnectionError('Connection Error', meta()))).toBe(true);
    expect(
      isSearchUnavailable(new errors.NoLivingConnectionsError('No living connections', meta()))
    ).toBe(true);
    expect(isSearchUnavailable(searchError('cluster_block_exception', [], 503))).toBe(true);
    // All shards failed with no cause named: a cluster still allocating them
    expect(isSearchUnavailable(searchError('search_phase_execution_exception', [], 503))).toBe(
      true
    );
    // A query OpenSearch refuses is our bug: it stays an error
    expect(
      isSearchUnavailable(
        searchError('search_phase_execution_exception', ['query_shard_exception'], 400)
      )
    ).toBe(false);
    // A slow query isn't an outage
    expect(isSearchUnavailable(new errors.TimeoutError('Request timed out', meta()))).toBe(false);
    // Only the OpenSearch client's: another library's error of the same name has no meta
    expect(isSearchUnavailable(Object.assign(new Error('x'), { name: 'ConnectionError' }))).toBe(
      false
    );
    expect(isSearchUnavailable(null)).toBe(false);
  });
});
