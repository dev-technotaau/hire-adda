/**
 * The audit middleware writes its entry once the response is sent (6 Nov
 * 2026), so it can name the record: the route's parameter whatever it is
 * called, a create's new id, the account on /me routes, a bulk request's
 * count. Failed attempts are marked, never read as done; secrets in the URL
 * are never kept. A request that changes one record keeps its before and
 * after (7 Nov 2026, audit/capture.ts, mocked here).
 */
import { EventEmitter } from 'events';

const log = jest.fn();
jest.mock('../../services/audit.service', () => ({
  AuditService: { log: (...args: unknown[]) => log(...args) },
}));

// Before and after (audit/capture.ts): nothing can be captured unless a test says so
const capture = {
  capturable: jest.fn(),
  snapshot: jest.fn(),
  changesSince: jest.fn(),
};
jest.mock('../../audit/capture', () => ({
  capturable: (...args: unknown[]) => capture.capturable(...args),
  snapshot: (...args: unknown[]) => capture.snapshot(...args),
  changesSince: (...args: unknown[]) => capture.changesSince(...args),
}));

import type { NextFunction, Request, Response } from 'express';
import { audit, type AuditOptions } from '../audit';

type FakeRes = EventEmitter & {
  statusCode: number;
  writableFinished: boolean;
  locals: Record<string, unknown>;
  json: (body?: unknown) => FakeRes;
  status: (code: number) => FakeRes;
};

function fakeRes(): FakeRes {
  const res = new EventEmitter() as FakeRes;
  res.statusCode = 200;
  res.writableFinished = false;
  res.locals = {};
  res.json = function json(this: FakeRes) {
    return this;
  };
  res.status = function status(this: FakeRes, code: number) {
    this.statusCode = code;
    return this;
  };
  return res;
}

function fakeReq(over: Record<string, unknown> = {}): Request {
  return {
    user: { id: 'admin-1' },
    ip: '203.0.113.9',
    socket: { remoteAddress: '203.0.113.9' },
    get: (header: string) => (header.toLowerCase() === 'user-agent' ? 'jest' : undefined),
    params: {},
    body: undefined,
    method: 'POST',
    originalUrl: '/api/v1/things',
    path: '/things',
    ...over,
  } as unknown as Request;
}

/** Run the middleware, let the "handler" respond, then end the response as Express does. */
function run(
  action: string,
  entity: string,
  req: Request,
  respond: (res: FakeRes, req: Request) => void = (res) => res.json({ success: true }),
  opts?: AuditOptions
) {
  const res = fakeRes();
  const next = jest.fn() as unknown as NextFunction;
  audit(action, entity, opts)(req, res as unknown as Response, next);
  expect(next).toHaveBeenCalled();
  respond(res, req);
  res.writableFinished = true;
  res.emit('finish');
  res.emit('close');
  return res;
}

const entry = () =>
  log.mock.calls[0][0] as Record<string, unknown> & {
    details: Record<string, unknown>;
  };

beforeEach(() => log.mockClear());
beforeEach(() => {
  capture.capturable.mockReset();
  capture.capturable.mockReturnValue(null);
  capture.snapshot.mockReset();
  capture.changesSince.mockReset();
});

describe('audit middleware: when it writes', () => {
  it('writes nothing until the response is sent, then exactly once', () => {
    const res = fakeRes();
    audit('THING_UPDATE', 'Thing')(
      fakeReq({ params: { id: 't1' } }),
      res as unknown as Response,
      jest.fn()
    );
    expect(log).not.toHaveBeenCalled();
    res.writableFinished = true;
    res.emit('finish');
    res.emit('close');
    expect(log).toHaveBeenCalledTimes(1);
    expect(entry()).toMatchObject({ action: 'THING_UPDATE', entity: 'Thing', entityId: 't1' });
  });

  it('does nothing for a request with no signed-in user', () => {
    run('THING_UPDATE', 'Thing', fakeReq({ user: undefined }));
    expect(log).not.toHaveBeenCalled();
  });

  it('marks a failed attempt with its status, never as done', () => {
    run('CREATE_COUPON', 'Coupon', fakeReq(), (res) =>
      res.status(400).json({ success: false, message: 'Code taken' })
    );
    expect(entry().entityId).toBeUndefined();
    expect(entry().details).toMatchObject({ status: 400, outcome: 'FAILED' });
  });

  it('marks a request the client left before its response as incomplete', () => {
    const res = fakeRes();
    audit('THING_UPDATE', 'Thing')(
      fakeReq({ params: { id: 't1' } }),
      res as unknown as Response,
      jest.fn()
    );
    res.emit('close');
    expect(entry().details).toMatchObject({ outcome: 'INCOMPLETE' });
  });

  it('with failuresOnly, leaves successes to the code and keeps the failures', () => {
    run('CREATE_USER', 'User', fakeReq(), (res) => res.status(201).json({ data: { id: 'u1' } }), {
      failuresOnly: true,
    });
    expect(log).not.toHaveBeenCalled();
    run('CREATE_USER', 'User', fakeReq(), (res) => res.status(409).json({ success: false }), {
      failuresOnly: true,
    });
    expect(entry().details).toMatchObject({ status: 409, outcome: 'FAILED' });
  });
});

describe('audit middleware: the record it names', () => {
  it('takes a route parameter whatever it is called', () => {
    run('EMPLOYER_NOTICE_RESEND', 'JobSourceBoard', fakeReq({ params: { boardId: 'b1' } }));
    expect(entry().entityId).toBe('b1');
  });

  it('takes the parameter the entity is named after, else the first', () => {
    run(
      'ADMIN_ROLE_UNASSIGN',
      'AdminRoleAssignment',
      fakeReq({ params: { roleId: 'r1', adminId: 'a1' } })
    );
    expect(entry().entityId).toBe('r1');
    log.mockClear();
    run('APPLICATION_SHORTLIST', 'JobApplication', fakeReq({ params: { candidateId: 'c1' } }));
    expect(entry().entityId).toBe('c1');
  });

  it("takes a create's new id from its response", () => {
    run('CREATE_COUPON', 'Coupon', fakeReq(), (res) =>
      res.status(201).json({ success: true, data: { id: 'coupon-9', code: 'DIWALI' } })
    );
    expect(entry().entityId).toBe('coupon-9');
    log.mockClear();
    run('CREATE_ADMIN', 'User', fakeReq(), (res) =>
      res.status(201).json({ status: 'success', data: { user: { id: 'user-7' } } })
    );
    expect(entry().entityId).toBe('user-7');
  });

  it('names the account on a /me route when the response names no record', () => {
    run(
      'RESUME_UPLOAD',
      'CandidateProfile',
      fakeReq({ originalUrl: '/api/v1/candidates/me/resume' }),
      (res) => res.json({ success: true, data: { url: 'https://cdn/resume.pdf' } })
    );
    expect(entry().entityId).toBe('admin-1');
    log.mockClear();
    run(
      'PROFILE_UPDATE',
      'CandidateProfile',
      fakeReq({ originalUrl: '/api/v1/candidates/me' }),
      (res) => res.json({ success: true, data: { id: 'profile-3' } })
    );
    expect(entry().entityId).toBe('profile-3');
  });

  it("counts a bulk request's records, and names the one when there is one", () => {
    const body = (ids: string[]) => ({ action: 'publish', selection: { ids } });
    run('EXTERNAL_JOB_BULK', 'ExternalJobLink', fakeReq({ body: body(['a', 'b', 'c']) }));
    expect(entry().entityId).toBeUndefined();
    expect(entry().details).toMatchObject({ count: 3 });
    log.mockClear();
    run('EXTERNAL_JOB_BULK', 'ExternalJobLink', fakeReq({ body: body(['a']) }));
    expect(entry().entityId).toBe('a');
    expect(entry().details).toMatchObject({ count: 1 });
  });

  it('never counts the records a bulk request leaves out, nor ids a create names', () => {
    run(
      'EXTERNAL_JOB_BULK',
      'ExternalJobLink',
      fakeReq({ body: { action: 'hide', selection: { filter: {}, excludeIds: ['x', 'y'] } } })
    );
    expect(entry().details.count).toBeUndefined();
    log.mockClear();
    run('CREATE_USER', 'User', fakeReq({ body: { email: 'a@b.in', roleIds: ['role-1'] } }), (res) =>
      res.status(201).json({ data: { id: 'u1' } })
    );
    expect(entry().entityId).toBe('u1');
    expect(entry().details.count).toBeUndefined();
  });

  it('lets the handler name the record itself', () => {
    run('THING_SYNC', 'Thing', fakeReq(), (res) => {
      res.locals.auditEntityId = 'chosen';
      res.json({ data: { id: 'other' } });
    });
    expect(entry().entityId).toBe('chosen');
  });
});

describe('audit middleware: what it keeps', () => {
  it('never takes a secret parameter as the id, and hides secrets in the URL', () => {
    run(
      'CLAIM_INFO_ANSWER',
      'CompanyClaim',
      fakeReq({
        params: { token: 'sekrit-123' },
        originalUrl: '/api/v1/company-claims/info/sekrit-123?otp=999999&page=2',
      })
    );
    expect(entry().entityId).toBeUndefined();
    expect(entry().details.url).toBe(
      '/api/v1/company-claims/info/[REDACTED]?otp=[REDACTED]&page=2'
    );
  });

  it('keeps the request body as it arrived, redacted', () => {
    run(
      'EXTERNAL_JOBS_ENGINE_STATE',
      'IngestEngine',
      fakeReq({ body: { action: 'pause', password: 'hunter2' } }),
      (res, req) => {
        (req.body as Record<string, unknown>).action = 'changed by the handler';
        res.json({ success: true });
      }
    );
    expect(entry().details.body).toEqual({ action: 'pause', password: '[REDACTED]' });
  });
});

describe('audit middleware: outcome, reason and who', () => {
  it('writes the outcome as a column, and why a refused request was refused', () => {
    run('CREATE_COUPON', 'Coupon', fakeReq(), (res) =>
      res.status(409).json({ success: false, error: { code: 'CONFLICT', message: 'Code taken' } })
    );
    expect(entry()).toMatchObject({ outcome: 'FAILED', reason: 'CONFLICT: Code taken' });
    log.mockClear();
    run('CREATE_COUPON', 'Coupon', fakeReq(), (res) =>
      res.status(201).json({ data: { id: 'c1' } })
    );
    expect(entry()).toMatchObject({ outcome: 'SUCCESS', entityId: 'c1' });
    expect(entry().reason).toBeUndefined();
  });

  it('lets the handler say it refused, why, and what changed', () => {
    run('THING_UPDATE', 'Thing', fakeReq({ params: { id: 't1' } }), (res) => {
      res.locals.auditOutcome = 'FAILED';
      res.locals.auditReason = 'Nothing to change';
      res.locals.auditChanges = { status: { before: 'OPEN', after: 'OPEN' } };
      res.locals.auditDetails = { attempt: 2 };
      res.json({ success: true });
    });
    expect(entry()).toMatchObject({
      outcome: 'FAILED',
      reason: 'Nothing to change',
      changes: { status: { before: 'OPEN', after: 'OPEN' } },
    });
    expect(entry().details).toMatchObject({ attempt: 2, outcome: 'FAILED' });
  });

  it('with anonymous, writes for no one signed in, and names the account a sign-up returns', () => {
    run(
      'REGISTER',
      'User',
      fakeReq({ user: undefined, body: { email: 'a@b.in', password: 'x' } }),
      (res) => res.status(201).json({ data: { user: { id: 'new-1' } } }),
      { anonymous: true, actorFromResponse: true }
    );
    expect(entry()).toMatchObject({ performedBy: 'new-1', outcome: 'SUCCESS' });
    expect(entry().details.body).toEqual({ email: 'a@b.in', password: '[REDACTED]' });
    log.mockClear();
    run(
      'REGISTER',
      'User',
      fakeReq({ user: undefined }),
      (res) => res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR' } }),
      { anonymous: true, actorFromResponse: true }
    );
    expect(entry()).toMatchObject({
      performedBy: null,
      outcome: 'FAILED',
      reason: 'VALIDATION_ERROR',
    });
  });

  it('keeps out the body keys a route names, and free text', () => {
    run(
      'MFA_VERIFY',
      'User',
      fakeReq({ body: { code: '123456', note: 'private', method: 'totp' } }),
      undefined,
      { redact: ['code'] }
    );
    expect(entry().details.body).toEqual({
      code: '[REDACTED]',
      note: '[REDACTED]',
      method: 'totp',
    });
  });
});

/** Let the promises in flight settle. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('audit middleware: before and after', () => {
  const model = { name: 'JobPost' };
  const snap = {
    model,
    where: { id: 'j1' },
    row: { id: 'j1', title: 'Old' },
    subjectId: 'owner-1',
  };

  function start(req: Request) {
    const res = fakeRes();
    const next = jest.fn();
    audit('UPDATE_JOB', 'JobPost')(
      req,
      res as unknown as Response,
      next as unknown as NextFunction
    );
    return { res, next };
  }

  function finish(res: FakeRes, status = 200) {
    res.status(status).json({ success: status < 400 });
    res.writableFinished = true;
    res.emit('finish');
    res.emit('close');
  }

  it('reads the record before the handler runs, and keeps what changed', async () => {
    capture.capturable.mockReturnValue(model);
    capture.snapshot.mockResolvedValue(snap);
    capture.changesSince.mockResolvedValue({
      changes: { title: { before: 'Old', after: 'New' } },
      omitted: 0,
    });
    const { res, next } = start(fakeReq({ method: 'PATCH', params: { id: 'j1' } }));
    expect(capture.snapshot).toHaveBeenCalledWith(model, 'j1', false);
    expect(next).not.toHaveBeenCalled();
    await settle();
    expect(next).toHaveBeenCalledTimes(1);
    finish(res);
    await settle();
    expect(capture.changesSince).toHaveBeenCalledWith(snap, []);
    expect(log).toHaveBeenCalledTimes(1);
    expect(entry()).toMatchObject({
      entityId: 'j1',
      subjectId: 'owner-1',
      changes: { title: { before: 'Old', after: 'New' } },
    });
  });

  it("uses the handler's own changes, and reads nothing after", async () => {
    capture.capturable.mockReturnValue(model);
    capture.snapshot.mockResolvedValue(snap);
    const { res } = start(fakeReq({ method: 'PATCH', params: { id: 'j1' } }));
    await settle();
    res.locals.auditChanges = { status: { before: 'DRAFT', after: 'ACTIVE' } };
    finish(res);
    await settle();
    expect(capture.changesSince).not.toHaveBeenCalled();
    expect(entry().changes).toEqual({ status: { before: 'DRAFT', after: 'ACTIVE' } });
  });

  it('keeps no changes for a refused attempt, but whose record it was', async () => {
    capture.capturable.mockReturnValue(model);
    capture.snapshot.mockResolvedValue(snap);
    const { res } = start(fakeReq({ method: 'PATCH', params: { id: 'j1' } }));
    await settle();
    finish(res, 403);
    await settle();
    expect(capture.changesSince).not.toHaveBeenCalled();
    expect(entry()).toMatchObject({ outcome: 'FAILED', subjectId: 'owner-1' });
    expect(entry().changes).toBeUndefined();
  });

  it('finds a /me record by its owner', async () => {
    capture.capturable.mockReturnValue(model);
    capture.snapshot.mockResolvedValue(null);
    start(fakeReq({ method: 'PUT', originalUrl: '/api/v1/candidates/me', path: '/me' }));
    await settle();
    expect(capture.snapshot).toHaveBeenCalledWith(model, 'admin-1', true);
  });

  it('reads nothing for a read, a bulk request, a create or a failuresOnly route', () => {
    capture.capturable.mockReturnValue(model);
    run('VIEW_JOB', 'JobPost', fakeReq({ method: 'GET', params: { id: 'j1' } }));
    run('BULK_JOBS', 'JobPost', fakeReq({ method: 'POST', body: { ids: ['a', 'b'] } }));
    run('CREATE_JOB', 'JobPost', fakeReq({ method: 'POST' }));
    run('MODERATE_JOB', 'JobPost', fakeReq({ method: 'PATCH', params: { id: 'j1' } }), undefined, {
      failuresOnly: true,
    });
    expect(capture.snapshot).not.toHaveBeenCalled();
  });
});
