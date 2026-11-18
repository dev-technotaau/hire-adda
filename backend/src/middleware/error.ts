export class AppError extends Error {
  public statusCode: number;
  public status: string;
  public isOperational: boolean;
  public code?: string;

  constructor(message: string, statusCode: number, code?: string) {
    super(message);

    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith('4') ? 'fail' : 'error';
    this.isOperational = true;
    this.code = code;

    Error.captureStackTrace(this, this.constructor);
  }
}

import type { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { uniqueViolationFields } from '../utils/prisma-errors';
import { isDatabaseUnavailable } from '../utils/db-unavailable';
import { isSearchUnavailable } from '../utils/search-unavailable';
import logger from '../config/logger';

/** How long a 503's client is told to wait before trying again (seconds) */
const RETRY_AFTER_S = 10;
/** A pod tells Sentry (and its log) a backing service can't be reached at most this often */
const UNAVAILABLE_REPORT_MS = 60_000;

/** The backing services whose outage is answered 503 (utils/db-unavailable, utils/search-unavailable) */
type Unavailable = 'database' | 'search';

const UNAVAILABLE: Record<
  Unavailable,
  { log: string; sentry: string; reportedAt: number; requests: number }
> = {
  database: {
    log: 'The database could not be reached: requests answered 503',
    sentry: 'Database unreachable: API requests answered 503',
    reportedAt: 0,
    requests: 0,
  },
  search: {
    log: 'OpenSearch could not be reached: requests answered 503',
    sentry: 'Search unreachable: API requests answered 503',
    reportedAt: 0,
    requests: 0,
  },
};

/**
 * One grouped Sentry warning a minute per service while it can't be reached,
 * with the requests answered 503 since the last one. Sentry's own handler
 * leaves these errors out (instrument.ts).
 */
function reportUnavailable(service: Unavailable, req: Request, err: Error): void {
  const state = UNAVAILABLE[service];
  state.requests++;
  const now = Date.now();
  if (now - state.reportedAt < UNAVAILABLE_REPORT_MS) return;
  const requests = state.requests;
  state.reportedAt = now;
  state.requests = 0;
  // Prisma's message starts with the invocation; the reason is its last line
  const reason =
    String(err.message ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .pop() ?? '';
  const route = `${req.baseUrl ?? ''}${req.route?.path ?? req.path ?? ''}`;
  logger.warn(state.log, { requests, route, reason });
  // Loaded when needed, as utils/sentry-billing.ts does: every module imports AppError from here
  void (async () => {
    try {
      const Sentry = await import('@sentry/node');
      Sentry.captureMessage(state.sentry, {
        level: 'warning',
        fingerprint: [`${service}-unavailable`],
        tags: { route },
        extra: { requests, reason },
      });
    } catch {
      /* Sentry optional */
    }
  })();
}

/**
 * Transform Prisma-specific errors into user-friendly AppError instances
 */
const handlePrismaError = (err: Error): AppError => {
  // Unique constraint violation (e.g. duplicate email)
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case 'P2002': {
        // Prisma 7's driver adapter names the fields elsewhere (utils/prisma-errors).
        const target = uniqueViolationFields(err)?.join(', ') || 'field';
        return new AppError(`A record with this ${target} already exists`, 409, 'DUPLICATE_ENTRY');
      }
      case 'P2025':
        return new AppError('Record not found', 404, 'NOT_FOUND');
      case 'P2003':
        return new AppError('Related record not found', 400, 'FOREIGN_KEY_VIOLATION');
      case 'P2014':
        return new AppError(
          'This operation would violate a required relation',
          400,
          'RELATION_VIOLATION'
        );
      case 'P2021':
        return new AppError('Database table not found', 500, 'TABLE_NOT_FOUND');
      case 'P2024':
        return new AppError('Database connection timed out. Please try again.', 503, 'DB_TIMEOUT');
      default:
        logger.error(`Unhandled Prisma error code: ${err.code}`, err);
        return new AppError('A database error occurred', 500, 'DB_ERROR');
    }
  }

  // Validation error (invalid data shape)
  if (err instanceof Prisma.PrismaClientValidationError) {
    return new AppError('Invalid data provided', 400, 'VALIDATION_ERROR');
  }

  // Initialization error (connection issues)
  if (err instanceof Prisma.PrismaClientInitializationError) {
    return new AppError('Service temporarily unavailable', 503, 'DB_UNAVAILABLE');
  }

  // Rust panic (critical internal error)
  if (err instanceof Prisma.PrismaClientRustPanicError) {
    logger.error('Prisma Rust panic error', err);
    return new AppError('An internal error occurred', 500, 'INTERNAL_ERROR');
  }

  return new AppError('An unexpected error occurred', 500);
};

function sizeText(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${Math.round(bytes / (1024 * 1024))} MB`
    : `${Math.round(bytes / 1024)} KB`;
}

/**
 * A body parser's refusal (express.json, urlencoded): the client sent a bad
 * body, so it gets a 4xx it can act on, not a 500. Null for anything else.
 */
const handleBodyParserError = (err: { type?: unknown; limit?: unknown }): AppError | null => {
  switch (err?.type) {
    case 'entity.parse.failed':
      return new AppError('The request body is not valid JSON', 400, 'INVALID_JSON');
    case 'entity.too.large':
      return new AppError(
        typeof err.limit === 'number'
          ? `The request body is larger than ${sizeText(err.limit)}`
          : 'The request body is too large',
        413,
        'PAYLOAD_TOO_LARGE'
      );
    case 'parameters.too.many':
      return new AppError('The request has too many parameters', 413, 'PAYLOAD_TOO_LARGE');
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return new AppError(
        'The request body encoding is not supported',
        415,
        'UNSUPPORTED_ENCODING'
      );
    case 'request.aborted':
    case 'request.size.invalid':
      return new AppError('The request body was incomplete', 400, 'INVALID_BODY');
    default:
      return null;
  }
};

/**
 * Check if an error is a Prisma error
 */
const isPrismaError = (err: Error): boolean => {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError ||
    err instanceof Prisma.PrismaClientValidationError ||
    err instanceof Prisma.PrismaClientInitializationError ||
    err instanceof Prisma.PrismaClientRustPanicError
  );
};

export const errorHandler = (err: any, req: Request, res: Response, _next: NextFunction) => {
  // A database that can't be reached for a while (Postgres restarting): a
  // 503 the client can retry, not a 500 (17 Nov 2026)
  if (isDatabaseUnavailable(err)) {
    reportUnavailable('database', req, err);
    err = new AppError(
      'The service is briefly unavailable. Please try again in a few seconds.',
      503,
      'DB_UNAVAILABLE'
    );
  } else if (isSearchUnavailable(err)) {
    // OpenSearch restarting or still starting (18 Nov 2026): the same, for search
    reportUnavailable('search', req, err);
    err = new AppError(
      'Search is briefly unavailable. Please try again in a few seconds.',
      503,
      'SEARCH_UNAVAILABLE'
    );
  }
  // Transform Prisma errors into AppErrors
  if (isPrismaError(err)) {
    const prismaError = handlePrismaError(err);
    err = prismaError;
  }
  const bodyError = handleBodyParserError(err);
  if (bodyError) err = bodyError;
  // File uploads with no handler of their own (the WhatsApp console's among
  // them). A MulterError has no `isOperational`, so an oversized attachment
  // came back as a 500 "Something went wrong", which says nothing about the
  // file being too big. (From the WhatsApp Cloud Module.)
  if (err?.name === 'MulterError') {
    const whatsapp = req.originalUrl.startsWith('/api/v1/super-admin/whatsapp/');
    const uploadErrors: Record<string, [string, number, string]> = {
      LIMIT_FILE_SIZE: [
        whatsapp ? 'File is larger than the 100 MB WhatsApp limit' : 'The file is too large',
        413,
        'FILE_TOO_LARGE',
      ],
      LIMIT_FILE_COUNT: ['Too many files — send one at a time', 400, 'TOO_MANY_FILES'],
      LIMIT_UNEXPECTED_FILE: ['Unexpected file field', 400, 'UNEXPECTED_FILE'],
    };
    const [message, code, errorCode] = uploadErrors[err.code as string] ?? [
      'File upload failed',
      400,
      'UPLOAD_FAILED',
    ];
    err = new AppError(message, code, errorCode);
  }

  // NEVER assign onto the caught error. Some library errors expose these as
  // getter-only accessors — notably the OpenSearch client's ResponseError,
  // which defines `get statusCode()` with no setter
  // (@opensearch-project/opensearch/lib/errors.js:124-129). Under strict mode
  // (which TS emits) the assignment throws TypeError INSIDE this handler, so
  // Express falls back to its default handler: the original error is never
  // logged, never reaches Sentry, and the client gets a raw HTML error page
  // instead of the {success,error:{…}} envelope.
  //
  // That silently swallowed every OpenSearch failure across the entire API.
  // Read into locals instead.
  const statusCode: number = Number(err?.statusCode) || 500;
  const status: string = err?.status || 'error';

  // Include request ID for tracing
  const requestId = req.id;

  /**
   * Structured payload some operational errors attach for the client to act
   * on — e.g. a 409 stale-write carries the expected vs actual version so
   * the UI can offer "reload / overwrite", and a 409 resource-lock carries
   * the holder so it can name them.
   *
   * Only forwarded for OPERATIONAL errors (errors we constructed
   * deliberately), so an unexpected exception can never leak internals here.
   */
  const details = (err as AppError & { details?: unknown }).details;

  // A 503 says when to come back: browsers, crawlers and the BFF retry rather
  // than treat the page as gone
  const retryLater = () => {
    if (statusCode === 503 && !res.getHeader('Retry-After')) {
      res.setHeader('Retry-After', String(RETRY_AFTER_S));
    }
  };

  if (process.env.NODE_ENV === 'development') {
    logger.error(`[${requestId}] Error: ${err.message}`, err);
    retryLater();
    res.status(statusCode).json({
      success: false,
      error: {
        message: err.message,
        code: err.code,
        status,
        stack: err.stack,
        ...(details !== undefined ? { details } : {}),
        requestId,
      },
    });
  } else {
    // Production
    if (err.isOperational) {
      retryLater();
      res.status(statusCode).json({
        success: false,
        error: {
          message: err.message,
          code: err.code,
          ...(details !== undefined ? { details } : {}),
          requestId,
        },
      });
    } else {
      // Programming or other unknown error: don't leak details
      logger.error(`[${requestId}] ERROR`, err);
      res.status(500).json({
        success: false,
        error: {
          message: 'Something went wrong. Please try again later.',
          requestId,
        },
      });
    }
  }
};
