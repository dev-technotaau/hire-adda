/**
 * What is running, for naming the searches it sends (16 Nov 2026): a request by its method and
 * route pattern (never its address), background work by its source, else the system.
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import type { Request, Response } from 'express';
import { auditContext, currentCaller, runAs, runAsJob } from '../context';

/** currentCaller() inside a request's context, as a handler would call it. */
function callerIn(req: Partial<Request>): string {
  let caller = '';
  auditContext()(
    { originalUrl: '/api/v1/jobs/react-developer-a1b2?ref=x', ...req } as Request,
    {} as Response,
    () => {
      caller = currentCaller();
    }
  );
  return caller;
}

describe('currentCaller', () => {
  it('names a request by its method and the route it matched', () => {
    expect(callerIn({ method: 'GET', baseUrl: '/api/v1/jobs', route: { path: '/:slug' } })).toBe(
      'GET /api/v1/jobs/:slug'
    );
    expect(callerIn({ method: 'GET', baseUrl: '/api/v1/jobs', route: { path: '/' } })).toBe(
      'GET /api/v1/jobs'
    );
  });

  it('names a request no route has matched yet by the router it is in', () => {
    expect(callerIn({ method: 'POST', baseUrl: '/api/v1/jobs' })).toBe('POST /api/v1/jobs/*');
  });

  it('names background work by its source, and anything else as the system', () => {
    expect(runAsJob('job-alerts', () => currentCaller())).toBe('job:job-alerts');
    expect(runAs('SYSTEM', 'consumer:job.created', () => currentCaller())).toBe(
      'consumer:job.created'
    );
    expect(currentCaller()).toBe('system');
  });
});
