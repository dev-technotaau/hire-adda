import type { NextFunction, Request, Response } from 'express';
import {
  claimContextBySlug,
  completeOnboarding,
  infoRequest,
  onboardingContext,
  resendOnboardingOtp,
  startOnboarding,
  submitClaim,
  submitInfo,
} from '../services/company-claim.service';
import { hashIp } from '../ingest/privacy';
import { setTokenCookies } from '../utils/cookie-helpers';
import { runSignInChecks } from '../utils/sign-in-checks';
import { trackServerEvent } from '../tracking/ingest';

/**
 * The claimant's endpoints (/api/v1/company-claims): the claim page's view
 * of a company, the claim itself, the information round and the account
 * set-up. Everything here is for people who are signed out.
 */

type Handler = (req: Request, res: Response) => Promise<void>;
const wrap =
  (fn: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };

export const context = wrap(async (req, res) => {
  res.json({ success: true, data: await claimContextBySlug(String(req.params.slug)) });
});

export const submit = wrap(async (req, res) => {
  const files = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
  const result = await submitClaim({
    input: req.body,
    files,
    signedIn: Boolean(req.user),
    ipHash: hashIp(req.ip),
    userAgent: req.headers['user-agent'] ?? null,
  });
  // Conversion: a company page claimed, an employer lead (src/tracking)
  void trackServerEvent(
    req.user?.id ?? null,
    { name: 'generate_lead', params: { kind: 'company_claim' } },
    { subject: 'company_claim', dedupeKey: `generate_lead:company_claim:${result.id}` }
  );
  res.status(201).json({ success: true, data: result });
});

export const getInfoRequest = wrap(async (req, res) => {
  res.json({ success: true, data: await infoRequest(String(req.params.token)) });
});

export const postInfo = wrap(async (req, res) => {
  const files = Array.isArray(req.files) ? (req.files as Express.Multer.File[]) : [];
  const result = await submitInfo({
    token: String(req.params.token),
    responses: (req.body?.responses ?? {}) as Record<string, string>,
    files,
  });
  res.json({ success: true, data: result });
});

export const getOnboarding = wrap(async (req, res) => {
  res.json({ success: true, data: await onboardingContext(String(req.params.token)) });
});

export const start = wrap(async (req, res) => {
  const result = await startOnboarding({ token: String(req.params.token), input: req.body });
  res.json({ success: true, data: result });
});

export const resendOtp = wrap(async (req, res) => {
  res.json({ success: true, data: await resendOnboardingOtp(String(req.params.token)) });
});

export const verify = wrap(async (req, res) => {
  const result = await completeOnboarding({
    token: String(req.params.token),
    otp: String(req.body.otp),
    userAgent: req.headers['user-agent'],
    ipAddress: req.ip,
  });
  // The account's first device on record (a taken-over account's devices were
  // cleared in the hand-over): remembered, not announced.
  runSignInChecks(result.user.id, req);
  // The BFF sets the browser's cookies from the body; these cover direct API use.
  setTokenCookies(res, result.accessToken, result.refreshToken, true, result.sessionId);
  res.json({ success: true, message: 'Your company account is ready', data: result });
});
