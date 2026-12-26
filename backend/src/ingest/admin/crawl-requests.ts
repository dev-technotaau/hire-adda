import { z } from 'zod';
import { AppError } from '../../middleware/error';
import { REQUEST_LOG_DAYS, findRequests } from '../http/request-log';

/**
 * Crawler Log (PLAN.md §5.5): what HireAddaBot asked of a site, when, and what
 * came back. When a host asks about a complaint, the answer is due within 24
 * hours: this finds the requests by site and time.
 */

/** Longest stretch searched at once: each day's file is read through */
const MAX_DAYS = 7;

export const crawlRequestFilterSchema = z
  .object({
    /** The site complained about, its other hosts included ("acme.in"); empty: every site */
    site: z.string().trim().max(200).optional(),
    from: z.coerce.date(),
    to: z.coerce.date(),
    limit: z.coerce.number().int().min(1).max(1_000).default(500),
  })
  .refine((f) => f.from <= f.to, { message: 'The start must be before the end', path: ['from'] })
  .refine((f) => f.to.getTime() - f.from.getTime() <= MAX_DAYS * 86_400_000, {
    message: `Search at most ${MAX_DAYS} days at a time`,
    path: ['to'],
  });

export async function listCrawlRequests(filter: z.infer<typeof crawlRequestFilterSchema>) {
  const { isR2Configured } = await import('../../services/storage.service');
  if (!isR2Configured()) {
    throw new AppError("File storage isn't set up, so the crawler log can't be read", 503);
  }
  const found = await findRequests(filter);
  return { ...found, keptDays: REQUEST_LOG_DAYS };
}
