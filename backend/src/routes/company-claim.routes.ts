import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { createRedisStore } from '../middleware/rate-limit';
import { z } from 'zod';
import { optionalAuth } from '../middleware/auth';
import { verifyTurnstile } from '../middleware/turnstile';
import { AppError } from '../middleware/error';
import { validate } from '../validators/validate';
import {
  claimTokenParamsSchema,
  infoResponseBodySchema,
  startOnboardingBodySchema,
  submitClaimBodySchema,
  verifyOnboardingBodySchema,
} from '../schemas/company-claim.schema';
import { CLAIM_FILE_FIELDS, CLAIM_LIMITS, fieldError } from '../services/company-claim.service';
import * as controller from '../controllers/company-claim.controller';
import { audit } from '../middleware/audit';

/**
 * /api/v1/company-claims — the claimant's side of the company claim system
 *
 *   GET  /companies/:slug                 the claim page's view of a company
 *   POST /                                a claim (multipart: details + documents)
 *   GET  /info/:token                     what a reviewer asked for
 *   POST /info/:token                     the claimant's answer (multipart)
 *   GET  /onboarding/:token               the approved claim, for account set-up
 *   POST /onboarding/:token/start         the account details; emails a code
 *   POST /onboarding/:token/resend-otp    the code again
 *   POST /onboarding/:token/verify        the code: the company is handed over
 *
 * Forms carry a Turnstile token (header `cf-turnstile-response`). Uploads are
 * PDF, JPG, PNG or WebP, 5 MB each and 15 MB in all.
 */

const router = Router();

function limiter(prefix: string, windowMs: number, max: number) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    store: createRedisStore(prefix),
    message: {
      success: false,
      error: { code: 'RATE_LIMIT', message: 'Too many requests, please try again later.' },
    },
  });
}

const readLimiter = limiter('claim-read', 60_000, 60);
const submitLimiter = limiter('claim-submit', 60 * 60_000, 10);
const infoLimiter = limiter('claim-info', 60 * 60_000, 10);
const onboardLimiter = limiter('claim-onboard', 15 * 60_000, 15);
const verifyLimiter = limiter('claim-verify', 15 * 60_000, 30);

class UnsupportedFile extends Error {
  constructor(readonly field: string) {
    super('Unsupported file type');
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: CLAIM_LIMITS.maxFileBytes,
    files: CLAIM_LIMITS.maxFiles,
    fields: 60,
    fieldSize: 64 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if ((CLAIM_LIMITS.mimeTypes as readonly string[]).includes(file.mimetype)) cb(null, true);
    else cb(new UnsupportedFile(file.fieldname));
  },
});

/** Turn upload errors into field errors the form can show. */
function withUploads(handler: RequestHandler): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) =>
    handler(req, res, (err?: unknown) => {
      if (!err) return next();
      if (err instanceof UnsupportedFile) {
        return next(fieldError(err.field, 'Upload a PDF, JPG, PNG or WebP file'));
      }
      if (err instanceof multer.MulterError) {
        const field = err.field ?? 'documents';
        const message =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Each file must be 5 MB or smaller'
            : err.code === 'LIMIT_FILE_COUNT'
              ? 'Too many files'
              : err.code === 'LIMIT_UNEXPECTED_FILE'
                ? 'This file was not expected here'
                : 'The upload could not be read. Please try again.';
        return next(fieldError(field, message));
      }
      return next(err);
    });
}

/** A signed-in person already has an account; the company's is set up signed out. */
const signedOutOnly = (req: Request, _res: Response, next: NextFunction) => {
  if (req.user) {
    return next(
      new AppError(
        'Sign out first: a company claim sets up the company’s own account.',
        403,
        'CLAIM_SIGNED_IN'
      )
    );
  }
  next();
};

const tokenParams = { params: claimTokenParamsSchema };

router.get(
  '/companies/:slug',
  readLimiter,
  validate({ params: z.object({ slug: z.string().trim().min(1).max(200) }) }),
  controller.context
);

router.post(
  '/',
  submitLimiter,
  optionalAuth,
  signedOutOnly,
  withUploads(upload.fields(CLAIM_FILE_FIELDS.map(({ name, maxCount }) => ({ name, maxCount })))),
  verifyTurnstile,
  validate({ body: submitClaimBodySchema }),
  audit('COMPANY_CLAIM_SUBMIT', 'CompanyClaim', { anonymous: true }),
  controller.submit
);

router.get('/info/:token', readLimiter, validate(tokenParams), controller.getInfoRequest);
router.post(
  '/info/:token',
  infoLimiter,
  validate(tokenParams),
  withUploads(upload.any()),
  verifyTurnstile,
  validate({ body: infoResponseBodySchema }),
  audit('COMPANY_CLAIM_INFO_SUBMIT', 'CompanyClaim', { anonymous: true }),
  controller.postInfo
);

router.get('/onboarding/:token', readLimiter, validate(tokenParams), controller.getOnboarding);
router.post(
  '/onboarding/:token/start',
  onboardLimiter,
  optionalAuth,
  signedOutOnly,
  verifyTurnstile,
  validate({ ...tokenParams, body: startOnboardingBodySchema }),
  audit('COMPANY_CLAIM_ONBOARDING_START', 'CompanyClaim', { anonymous: true }),
  controller.start
);
router.post(
  '/onboarding/:token/resend-otp',
  onboardLimiter,
  optionalAuth,
  signedOutOnly,
  validate(tokenParams),
  audit('COMPANY_CLAIM_OTP_RESEND', 'CompanyClaim', { anonymous: true }),
  controller.resendOtp
);
router.post(
  '/onboarding/:token/verify',
  verifyLimiter,
  optionalAuth,
  signedOutOnly,
  validate({ ...tokenParams, body: verifyOnboardingBodySchema }),
  audit('COMPANY_CLAIM_ONBOARDING_VERIFY', 'CompanyClaim', {
    failuresOnly: true,
    anonymous: true,
    redact: ['code'],
  }),
  controller.verify
);

export default router;
