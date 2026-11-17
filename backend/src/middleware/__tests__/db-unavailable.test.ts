/**
 * A database that can't be reached (Postgres restarting during a deploy, 17 Nov
 * 2026) is answered 503 with a Retry-After, and reported to Sentry as one
 * grouped warning a minute instead of an unhandled error per route and query.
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
import { Prisma } from '@prisma/client';
import { errorHandler } from '../error';
import { isDatabaseUnavailable } from '../../utils/db-unavailable';

const unreachable = () =>
  new Prisma.PrismaClientKnownRequestError(
    "\nInvalid `prisma.jobPost.findUnique()` invocation:\n\n\nCan't reach database server at `postgres:5432`",
    { code: 'P1001', clientVersion: 'test' }
  );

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
    path: '/jobs/developer-in-pune-ab12cd34',
    route: { path: '/jobs/:slug' },
  };
  const next = (() => undefined) as NextFunction;
  errorHandler(err, req as unknown as Request, res as unknown as Response, next);
  return { res, headers };
}

/** Sentry is loaded when it is needed: let that finish */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("a database that can't be reached", () => {
  it('is answered 503 with a Retry-After, and reported as one warning a minute', async () => {
    const first = answer(unreachable());
    expect(first.res.statusCode).toBe(503);
    expect(first.headers['retry-after']).toBe('10');
    expect(first.res.body).toMatchObject({ success: false, error: { code: 'DB_UNAVAILABLE' } });
    answer(unreachable());
    await settled();
    expect(captureMessage).toHaveBeenCalledTimes(1);
    expect(captureMessage.mock.calls[0][1]).toMatchObject({
      level: 'warning',
      fingerprint: ['database-unavailable'],
      tags: { route: '/api/v1/public/jobs/:slug' },
      extra: { requests: 1, reason: "Can't reach database server at `postgres:5432`" },
    });
  });

  it("leaves a query's own error as it was", () => {
    const duplicate = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: 'test',
      meta: { target: ['email'] },
    });
    const { res, headers } = answer(duplicate);
    expect(res.statusCode).toBe(409);
    expect(headers['retry-after']).toBeUndefined();
  });
});

describe('isDatabaseUnavailable', () => {
  const known = (message: string, code: string) =>
    new Prisma.PrismaClientKnownRequestError(message, { code, clientVersion: 'test' });
  const unknown = (message: string) =>
    new Prisma.PrismaClientUnknownRequestError(message, { clientVersion: 'test' });

  it("tells the server being out of reach from a query's own error", () => {
    expect(isDatabaseUnavailable(unreachable())).toBe(true);
    expect(isDatabaseUnavailable(known('Server has closed the connection.', 'P1017'))).toBe(true);
    expect(isDatabaseUnavailable(unknown('Connection terminated unexpectedly'))).toBe(true);
    expect(isDatabaseUnavailable(unknown('FATAL: the database system is starting up'))).toBe(true);
    // The cluster's DNS not answering for the database's name
    expect(
      isDatabaseUnavailable(
        known(
          'Invalid `prisma.auditChainAnchor.findFirst()` invocation: getaddrinfo EAI_AGAIN postgres',
          'P2010'
        )
      )
    ).toBe(true);
    expect(
      isDatabaseUnavailable(
        new Prisma.PrismaClientInitializationError("Can't reach database server", 'test', 'P1001')
      )
    ).toBe(true);
    // Wrong credentials stay an error worth an issue of their own
    expect(
      isDatabaseUnavailable(
        new Prisma.PrismaClientInitializationError('Authentication failed', 'test', 'P1000')
      )
    ).toBe(false);
    expect(isDatabaseUnavailable(known('Unique constraint failed', 'P2002'))).toBe(false);
    // Only Prisma's: a socket error elsewhere (OpenSearch, Redis) isn't the database
    expect(isDatabaseUnavailable(new Error('connect ECONNREFUSED 10.42.0.9:9200'))).toBe(false);
    expect(isDatabaseUnavailable(null)).toBe(false);
  });
});
