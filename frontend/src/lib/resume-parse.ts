/**
 * Helpers for the AI resume parser: its monthly quota (1 a month on the free
 * plan, 5 on Candidate Premium) and polling for a parse's result.
 */
import type { ParsedResumeData } from '@/types/resume-parse';

/** The month's parses are used up (403, with the quota in `details`). */
export const RESUME_PARSE_LIMIT_REACHED = 'RESUME_PARSE_LIMIT_REACHED';
/** The candidate's previous parse is still running (409). */
export const RESUME_PARSE_IN_PROGRESS = 'RESUME_PARSE_IN_PROGRESS';

/** Whether an API error is one of the parser's quota refusals. */
export function isResumeParseRefusal(code: string | undefined): boolean {
  return code === RESUME_PARSE_LIMIT_REACHED || code === RESUME_PARSE_IN_PROGRESS;
}

/**
 * Whether polled parse data is the result of the parse that started at
 * `startedAt`. The endpoint returns whatever was parsed last, so without this
 * a re-parse showed the previous result at once, as if it were the new one.
 * Without `startedAt` (an older API) any data counts, as before.
 */
export function isParseResultFresh(
  data: ParsedResumeData | null | undefined,
  startedAt: string | null,
): boolean {
  if (!data) return false;
  if (!startedAt) return true;
  const parsedAt = (data as { _metadata?: { parsedAt?: string } })._metadata?.parsedAt;
  return !!parsedAt && new Date(parsedAt).getTime() >= new Date(startedAt).getTime();
}

/** The quota's reset date, e.g. "1 Nov" (months run in IST). */
export function formatQuotaReset(resetsAt: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(resetsAt));
}
