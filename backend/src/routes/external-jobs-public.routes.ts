import { Router, type Request, type Response, type NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { createRedisStore } from '../middleware/rate-limit';
import { z } from 'zod';
import { ExternalApplyStatus } from '@prisma/client';
import { optionalAuth, protect } from '../middleware/auth';
import { verifyTurnstile } from '../middleware/turnstile';
import { validate } from '../validators/validate';
import {
  externalJobSummary,
  listExternalApplications,
  markExternalApplication,
  pendingApplyPrompts,
  resolveOutbound,
} from '../ingest/outbound';
import { jobReportSchema, submitJobReport } from '../ingest/reports';
import { submitBotOptOut, confirmBotOptOut } from '../ingest/notices/optout-requests';
import { noticeChoice, noticeSummary } from '../ingest/notices/public';
import { hashIp } from '../ingest/privacy';
import { APPLY_LEAD_HEADER, parseApplyLeadHeader } from '../ingest/apply-leads';
import { audit } from '../middleware/audit';

/**
 * /api/v1/external-jobs — the public side of the external jobs engine
 * (external-jobs-free-routes-scope.md §3.7, §3.9, §3.11):
 *
 *   GET  /go/:id                         "Apply" on an external job (/go/job/{id}); a guest's
 *                                        apply-form details come in the x-apply-lead header
 *   GET  /jobs/:id/summary               the job in brief, for the pages /go sends people to
 *   POST /jobs/:id/report                "Report this job"
 *   POST /bot/opt-out                    the /bot opt-out form (emailed confirmation)
 *   POST /bot/opt-out/confirm            its confirmation link
 *   GET  /notice/:token                  the employer's notice page
 *   POST /notice/:token                  …and its choice (opt out or consent)
 *   GET  /applications                   a candidate's "applied elsewhere" list
 *   GET  /applications/pending           jobs to ask "did you apply?" about
 *   POST /applications/:jobId            the candidate's answer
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

const goLimiter = limiter('xj-go', 60_000, 120);
const reportLimiter = limiter('xj-report', 15 * 60_000, 20);
const formLimiter = limiter('xj-form', 60 * 60_000, 10);

/** Guests prove they're human; signed-in candidates don't have to. */
const turnstileForGuests = (req: Request, res: Response, next: NextFunction) =>
  req.user ? next() : verifyTurnstile(req, res, next);

const jobParams = { params: z.object({ id: z.string().uuid() }) };
const tokenParams = { params: z.object({ token: z.string().min(10).max(1000) }) };

router.get(
  '/go/:id',
  goLimiter,
  optionalAuth,
  validate({
    ...jobParams,
    query: z.object({ surface: z.string().max(40).optional(), confirm: z.enum(['1']).optional() }),
  }),
  async (req: Request, res: Response) => {
    const decision = await resolveOutbound({
      jobPostId: String(req.params.id),
      surface: typeof req.query.surface === 'string' ? req.query.surface : undefined,
      userId: req.user?.id ?? null,
      ip: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      purpose: req.get('sec-purpose') ?? req.get('purpose') ?? req.get('x-purpose') ?? null,
      confirm: req.query.confirm === '1',
      // A guest's apply form, passed on by the frontend's /go/job route (ingest/apply-leads.ts)
      guest: req.user ? null : parseApplyLeadHeader(req.get(APPLY_LEAD_HEADER)),
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: decision });
  }
);

router.get(
  '/jobs/:id/summary',
  goLimiter,
  validate(jobParams),
  async (req: Request, res: Response) => {
    const summary = await externalJobSummary(String(req.params.id));
    if (!summary) {
      res
        .status(404)
        .json({ success: false, error: { code: 'NOT_FOUND', message: 'Job not found' } });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: summary });
  }
);

router.post(
  '/jobs/:id/report',
  reportLimiter,
  optionalAuth,
  turnstileForGuests,
  validate({ ...jobParams, body: jobReportSchema }),
  audit('EXTERNAL_JOB_REPORT', 'JobPost', { anonymous: true }),
  async (req: Request, res: Response) => {
    const result = await submitJobReport({
      jobPostId: String(req.params.id),
      input: req.body,
      userId: req.user?.id ?? null,
      ip: req.ip ?? null,
    });
    res.status(201).json({ success: true, data: result });
  }
);

const botOptOutSchema = z.object({
  requesterName: z.string().trim().max(200).optional(),
  requesterEmail: z.string().trim().toLowerCase().email().max(200),
  companyName: z.string().trim().min(2).max(200),
  website: z.string().trim().max(500).optional(),
  message: z.string().trim().max(5000).optional(),
  kind: z.enum(['OPT_OUT', 'TAKEDOWN']).default('OPT_OUT'),
});

router.post(
  '/bot/opt-out',
  formLimiter,
  verifyTurnstile,
  validate({ body: botOptOutSchema.passthrough() }),
  audit('EMPLOYER_OPT_OUT_REQUEST', 'JobSourceBoard', { anonymous: true }),
  async (req: Request, res: Response) => {
    const body = botOptOutSchema.parse(req.body);
    await submitBotOptOut({ ...body, ipHash: hashIp(req.ip) });
    // The same answer whatever happened, so the form can't probe addresses.
    res
      .status(202)
      .json({ success: true, data: { message: 'Check your inbox to confirm the request.' } });
  }
);

router.post(
  '/bot/opt-out/confirm',
  formLimiter,
  validate({ body: z.object({ token: z.string().min(10).max(1000) }) }),
  audit('EMPLOYER_OPT_OUT_CONFIRM', 'JobSourceBoard', { anonymous: true }),
  async (req: Request, res: Response) => {
    res.json({ success: true, data: await confirmBotOptOut(req.body.token) });
  }
);

router.get(
  '/notice/:token',
  goLimiter,
  validate(tokenParams),
  async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: await noticeSummary(String(req.params.token)) });
  }
);

router.post(
  '/notice/:token',
  formLimiter,
  validate({
    ...tokenParams,
    body: z.object({
      choice: z.enum(['opt-out', 'consent']),
      name: z.string().trim().max(200).optional(),
      reason: z.string().trim().max(1000).optional(),
    }),
  }),
  audit('EMPLOYER_NOTICE_RESPONSE', 'EmployerNotice', { anonymous: true }),
  async (req: Request, res: Response) => {
    res.json({ success: true, data: await noticeChoice(String(req.params.token), req.body) });
  }
);

router.get(
  '/applications',
  protect,
  validate({
    query: z.object({
      status: z.nativeEnum(ExternalApplyStatus).optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
      cursor: z.string().uuid().optional(),
    }),
  }),
  async (req: Request, res: Response) => {
    const query = req.query as { status?: ExternalApplyStatus; limit?: number; cursor?: string };
    res.json({ success: true, data: await listExternalApplications(req.user!.id, query) });
  }
);

router.get('/applications/pending', protect, async (req: Request, res: Response) => {
  res.json({ success: true, data: await pendingApplyPrompts(req.user!.id) });
});

router.post(
  '/applications/:jobId',
  protect,
  validate({
    params: z.object({ jobId: z.string().uuid() }),
    body: z.object({ status: z.enum(['APPLIED', 'NOT_APPLIED']) }),
  }),
  audit('EXTERNAL_JOB_APPLICATION_TRACK', 'JobPost'),
  async (req: Request, res: Response) => {
    res.json({
      success: true,
      data: await markExternalApplication(req.user!.id, String(req.params.jobId), req.body.status),
    });
  }
);

export default router;
