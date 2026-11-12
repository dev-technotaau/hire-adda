import crypto from 'crypto';
import { env } from '../../config/env';

/**
 * Links in webhook messages and API answers (11 Nov 2026): pages on the site
 * (dashboard and public), and the CV link.
 *
 * The CV link is a signed, expiring URL on our API
 * (GET /api/v1/integrations/cv/:token): anyone holding it may download the
 * application's CV until it expires (7 days), as long as the company may
 * still see it then (the application exists, the candidate is still open to
 * the company and the company's plan still includes Webhooks & API). The token names the
 * application and the company; it is signed with a key derived from
 * JWT_SECRET for this purpose only.
 */

export const CV_LINK_DAYS = 7;

const SITE = () => (env.FRONTEND_URL ?? 'https://hireadda.in').replace(/\/$/, '');
/** The public API host (the email tracking links are served by the same API) */
const API = () => (env.EMAIL_TRACKING_BASE_URL || 'https://api.hireadda.in').replace(/\/$/, '');

export const siteUrl = (path: string) => `${SITE()}${path}`;
export const apiUrl = (path: string) => `${API()}${path}`;

export const jobDashboardUrl = (jobId: string) => siteUrl(`/employer/jobs/${jobId}`);
export const applicationDashboardUrl = (applicationId: string) =>
  siteUrl(`/employer/applications/${applicationId}`);
export const candidateDashboardUrl = (candidateProfileId: string) =>
  siteUrl(`/employer/candidates/${candidateProfileId}`);
export const assistedHiringUrl = (requestId: string) =>
  siteUrl(`/employer/assisted-hiring/${requestId}`);
export const companyPublicUrl = (slug: string | null | undefined) =>
  slug ? siteUrl(`/companies/${slug}`) : null;

/** The job's public page, when it has one anyone can open. */
export function jobPublicUrl(job: {
  slug: string | null;
  status: string;
  publicSearchable: boolean;
}): string | null {
  if (!job.slug || !job.publicSearchable || job.status !== 'OPEN') return null;
  return siteUrl(`/jobs/${job.slug}`);
}

let derivedKey: Buffer | null = null;
function cvKey(): Buffer {
  if (!derivedKey) {
    derivedKey = crypto
      .createHmac('sha256', String(env.JWT_SECRET))
      .update('hire-adda:webhook-cv-link:v1')
      .digest();
  }
  return derivedKey;
}

function sign(payload: string): string {
  return crypto.createHmac('sha256', cvKey()).update(payload).digest('base64url');
}

/** A signed link to an application's CV, valid `CV_LINK_DAYS` days. */
export function cvLink(
  applicationId: string,
  companyId: string,
  now = new Date()
): { url: string; expiresAt: string } {
  const expires = new Date(now.getTime() + CV_LINK_DAYS * 86_400_000);
  const payload = Buffer.from(
    JSON.stringify({ a: applicationId, c: companyId, e: Math.floor(expires.getTime() / 1000) })
  ).toString('base64url');
  return {
    url: apiUrl(`/api/v1/integrations/cv/${payload}.${sign(payload)}`),
    expiresAt: expires.toISOString(),
  };
}

/** What a CV link's token names, when it is ours and hasn't expired. */
export function readCvToken(
  token: string
): { applicationId: string; companyId: string } | 'expired' | null {
  if (typeof token !== 'string' || token.length > 600) return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      a?: unknown;
      c?: unknown;
      e?: unknown;
    };
    if (typeof parsed.a !== 'string' || typeof parsed.c !== 'string') return null;
    if (typeof parsed.e !== 'number' || parsed.e * 1000 < Date.now()) return 'expired';
    return { applicationId: parsed.a, companyId: parsed.c };
  } catch {
    return null;
  }
}
