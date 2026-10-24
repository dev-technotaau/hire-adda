import { z } from 'zod';
import { JobSourceKind, JobSourceMedium } from '@prisma/client';
import type { SourceConnector } from './types';

/**
 * Sources whose jobs are sent to Hire Adda rather than fetched: the push
 * API (partners post jobs; free-routes §6.2) and manual entry in the console
 * (one-off listings and, in Phase 3, government notices; §8). They have no
 * fetch: their items arrive on the ingest-items queue and go through the
 * same pipeline. A push partner's full-sync call makes a complete snapshot.
 */

export const pushConfigSchema = z
  .object({
    /** Requests a minute for the partner (the source's pushRateLimitPerMin overrides) */
    rateLimitPerMinute: z.number().int().min(1).max(10_000).default(120),
    /** A staffing firm or partner posting for many employers names the employer per job */
    multiEmployer: z.boolean().default(true),
    companyName: z.string().trim().max(200).optional(),
  })
  .passthrough();

export const pushApiConnector: SourceConnector = {
  kind: JobSourceKind.PUSH_API,
  mediums: [JobSourceMedium.PUSH_API],
  label: 'Push API (partners send jobs)',
  available: true,
  configSchema: pushConfigSchema,
  multiBoard: false,
  capabilities: () => ({
    snapshot: 'delta',
    expirySignal: 'explicit',
    fullDescription: true,
    multiBoard: false,
    clickUrlIsTracking: false,
  }),
  async *fetch() {
    // Items arrive through POST /api/v1/partner/jobs.
  },
  async testConnection(ctx) {
    return {
      ok: true,
      message: ctx.info.credentials
        ? 'Push source: the partner sends jobs with its key to /api/v1/partner/jobs'
        : 'Push source: issue the partner a key from the source page',
    };
  },
};

export const editorialConfigSchema = z
  .object({
    /** Government notices: the official domains a notice's link may point at */
    officialDomains: z.array(z.string().trim().min(3).max(200)).max(500).default([]),
  })
  .passthrough();

export const editorialConnector: SourceConnector = {
  kind: JobSourceKind.EDITORIAL,
  mediums: [JobSourceMedium.MANUAL],
  label: 'Manual entry (editorial)',
  available: true,
  configSchema: editorialConfigSchema,
  multiBoard: false,
  capabilities: () => ({
    snapshot: 'delta',
    expirySignal: 'explicit',
    fullDescription: true,
    multiBoard: false,
    clickUrlIsTracking: false,
  }),
  async *fetch() {
    // Items are entered in the console.
  },
  async testConnection() {
    return { ok: true, message: 'Manual source: jobs are entered in the console' };
  },
};
