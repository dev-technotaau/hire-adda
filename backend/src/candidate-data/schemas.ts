/**
 * Requests to the candidate data desk (routes/super-admin-candidate-data.routes.ts).
 */
import { z } from 'zod';
import { MAX_PAGE_SIZE, MAX_SELECTED, candidateFilterSchema, sortSchema } from './filters';
import { LIMITS } from './desk';

export const searchQuerySchema = candidateFilterSchema.extend({
  sort: sortSchema,
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
});

const selection = {
  filters: candidateFilterSchema.default({}),
  /** Candidates ticked by hand (user ids) */
  ids: z.array(z.string().uuid()).min(1).max(MAX_SELECTED).optional(),
  sort: sortSchema,
};

const fieldKeys = z.array(z.string().trim().min(1).max(40)).max(200);

export const exportBodySchema = z.object({
  ...selection,
  fields: fieldKeys.min(1, 'Choose at least one field to export'),
  format: z.enum(['csv', 'xlsx', 'json', 'pdf']),
  limit: z.coerce.number().int().min(1).max(LIMITS.rows),
});

export const cvBundleBodySchema = z.object({
  ...selection,
  limit: z.coerce.number().int().min(1).max(LIMITS.cvs),
  cv: z.enum(['uploaded', 'built', 'any']).default('any'),
  watermark: z.boolean().default(false),
  sheet: z.enum(['xlsx', 'csv', 'none']).default('xlsx'),
  fields: fieldKeys.default([]),
});

export type SearchQuery = z.infer<typeof searchQuerySchema>;
export type ExportBody = z.infer<typeof exportBodySchema>;
export type CvBundleBody = z.infer<typeof cvBundleBodySchema>;
