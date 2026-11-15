/**
 * One way to call Meta's Graph API for the WhatsApp account tools (display name,
 * Official Business Account, QR codes, welcome sequences, template groups, the
 * Marketing Messages API, the Conversions API, Flows keys).
 *
 * Every call is bounded by a timeout, and a failure becomes an AppError carrying
 * Meta's own explanation — or a plainer one when we know the code — instead of a
 * bare status, so an operator reads why Meta refused.
 */
import { env } from '../config/env';
import { AppError } from '../middleware/error';

/* eslint-disable @typescript-eslint/no-explicit-any -- Meta's response shapes */

const DEFAULT_TIMEOUT_MS = 15_000;

function versionNumber(v: string): number {
  const n = Number(String(v).replace(/^v/i, ''));
  return Number.isFinite(n) ? n : 0;
}

/**
 * The Graph version to call: the configured one, raised to `min` when a feature
 * needs a newer version than the deployment pins (the portfolio messaging limit
 * needs v24.0, for example). Never lowered.
 */
export function graphVersionAtLeast(min?: string): string {
  const configured = env.META_WHATSAPP_API_VERSION || 'v22.0';
  if (!min) return configured;
  return versionNumber(configured) >= versionNumber(min) ? configured : min;
}

export interface GraphRequest {
  method?: 'GET' | 'POST' | 'DELETE';
  /** Path after the version, e.g. `${phoneNumberId}/message_qrdls` */
  path: string;
  token: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** JSON body (POST) */
  body?: Record<string, unknown>;
  /** Lowest Graph version this call needs */
  minVersion?: string;
  /** Meta error code → what to tell the operator instead */
  errors?: Record<number, string>;
  /** AppError code for a refusal (default WA_META_ERROR) */
  errorCode?: string;
  timeoutMs?: number;
}

/**
 * Meta error codes that mean "not now" rather than "no": throttling at the app,
 * user, page or business level, and Meta's own temporary failures. Meta can
 * answer these with an HTTP 400, the status it also uses for a request that will
 * never succeed, so the status alone cannot tell them apart.
 */
const TRANSIENT_META_CODES = new Set([1, 2, 4, 17, 32, 341, 613, 130429]);

/** Whether a Meta error code is one a later retry can get past */
export function isTransientMetaCode(code: number | null): boolean {
  if (code === null) return false;
  // 80000–80099: the business use case rate limits
  return TRANSIENT_META_CODES.has(code) || (code >= 80000 && code <= 80099);
}

/** A Meta refusal, with the code Meta gave, for callers that branch on it */
export class GraphError extends AppError {
  constructor(
    message: string,
    statusCode: number,
    code: string,
    public readonly metaCode: number | null,
    /**
     * Meta said, or its code shows, that the same request may pass later
     * (`is_transient`, or a throttling code). A caller that retries should keep
     * retrying these whatever the HTTP status.
     */
    public readonly transient: boolean = false
  ) {
    super(message, statusCode, code);
  }
}

export async function graphRequest<T = any>(req: GraphRequest): Promise<T> {
  const url = new URL(
    `https://graph.facebook.com/${graphVersionAtLeast(req.minVersion)}/${req.path}`
  );
  for (const [key, value] of Object.entries(req.query ?? {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, {
      method: req.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${req.token}`,
        ...(req.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(req.body ? { body: JSON.stringify(req.body) } : {}),
      signal: controller.signal,
    });
  } catch (e) {
    const timedOut = (e as Error)?.name === 'AbortError';
    throw new GraphError(
      timedOut ? 'Meta did not answer in time — try again' : 'Could not reach Meta — try again',
      502,
      'WA_META_UNREACHABLE',
      null,
      true
    );
  } finally {
    clearTimeout(timer);
  }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) {
    const err = data?.error ?? {};
    const metaCode = Number.isFinite(Number(err.code)) ? Number(err.code) : null;
    const subcode = Number.isFinite(Number(err.error_subcode)) ? Number(err.error_subcode) : null;
    const message =
      (metaCode != null && req.errors?.[metaCode]) ||
      (subcode != null && req.errors?.[subcode]) ||
      err.error_user_msg ||
      err.message ||
      `Meta returned ${res.status}`;
    // A request Meta judged invalid is the operator's to fix (400); throttling is
    // a 429; anything else is Meta's side or our configuration (502)
    const status = res.status === 429 ? 429 : res.status === 400 ? 400 : 502;
    throw new GraphError(
      String(message),
      status,
      req.errorCode ?? 'WA_META_ERROR',
      metaCode ?? subcode,
      err.is_transient === true || isTransientMetaCode(metaCode)
    );
  }
  return data as T;
}
