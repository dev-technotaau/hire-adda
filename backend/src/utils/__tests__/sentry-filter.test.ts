/**
 * Which errors Sentry reports (instrument.ts). From 17 Nov 2026 every 4xx
 * AppError was reported as an error: the filter read AppError's `status`
 * ('fail') before its `statusCode`, and the NaN fell back to 500.
 */
import { Prisma } from '@prisma/client';
import { errors } from '@opensearch-project/opensearch';
import { AppError } from '../../middleware/error';
import { httpStatusOf, shouldReportError } from '../sentry-filter';

const transportMeta = () => ({ body: null, statusCode: null, headers: null, meta: {} }) as never;

describe('shouldReportError', () => {
  it("leaves out the answers a client's request deserved (4xx)", () => {
    expect(
      shouldReportError(new AppError('Invalid or expired token. Please log in again.', 401))
    ).toBe(false);
    expect(shouldReportError(new AppError('Required: View.', 403, 'PERMISSION_DENIED'))).toBe(
      false
    );
    expect(shouldReportError(new AppError('Candidate profile not found', 404))).toBe(false);
    expect(shouldReportError(new AppError('Email already registered', 400))).toBe(false);
    // A body parser's refusal carries its number in `status`
    const badJson = Object.assign(new Error('Unexpected token'), {
      status: 400,
      statusCode: 400,
      type: 'entity.parse.failed',
    });
    expect(shouldReportError(badJson)).toBe(false);
  });

  it("reports the server's failures", () => {
    expect(shouldReportError(new AppError('Database table not found', 500))).toBe(true);
    expect(shouldReportError(new Error('boom'))).toBe(true);
    expect(
      shouldReportError(
        new Prisma.PrismaClientValidationError('Argument `name` must not be null.', {
          clientVersion: 'test',
        })
      )
    ).toBe(true);
    expect(shouldReportError({ output: { statusCode: 502 } })).toBe(true);
    expect(shouldReportError(null)).toBe(true);
  });

  it('reports a request the API could not answer in time', () => {
    expect(
      shouldReportError(new AppError('Request timed out after 30s', 408, 'REQUEST_TIMEOUT'))
    ).toBe(true);
  });

  it('leaves out a database or search cluster briefly out of reach (grouped warnings instead)', () => {
    expect(
      shouldReportError(
        new Prisma.PrismaClientKnownRequestError("Can't reach database server at `postgres:5432`", {
          code: 'P1001',
          clientVersion: 'test',
        })
      )
    ).toBe(false);
    expect(shouldReportError(new errors.ConnectionError('Connection Error', transportMeta()))).toBe(
      false
    );
  });
});

describe('httpStatusOf', () => {
  it('reads the first numeric status, else 500', () => {
    expect(httpStatusOf(new AppError('no', 401))).toBe(401);
    expect(httpStatusOf({ status: '503' })).toBe(503);
    expect(httpStatusOf({ status: 'fail' })).toBe(500);
    expect(httpStatusOf({})).toBe(500);
  });
});
