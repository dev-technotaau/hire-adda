import { z } from 'zod';
import { JobSourceKind, JobSourceMedium } from '@prisma/client';
import type { RawJob } from '../types';
import { AUTH_CREDENTIAL_FIELDS, authConfigSchema, authParts, withQuery } from '../mediums/auth';
import { PRESETS, fieldMapSchema, jsonGetter, mapItem } from '../mediums/field-map';
import { FetchError, failFrom, sampleOf, type FetchContext, type SourceConnector } from './types';

/**
 * JSON APIs (medium JSON_API; free-routes §3.3, task 1.24)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Any JSON endpoint: a URL template, auth (none, a key, a bearer token,
 * basic, OAuth client credentials), paging (none, page number, offset, or a
 * cursor read from the response), the path to the items, and a field map.
 * A schema.org JobPosting JSON feed is this medium with the JobPosting preset.
 * When every page was read, the run is a complete snapshot and absence may
 * close jobs.
 */

export const jsonApiConfigSchema = z
  .object({
    /** {page}, {offset}, {limit} and {cursor} are filled in per page */
    url: z.string().url(),
    method: z.enum(['GET', 'POST']).default('GET'),
    /** JSON body for POST, with the same placeholders */
    body: z.string().max(10_000).optional(),
    /** Where the items are: "jobs", "data.results", "$" for a top-level array */
    itemsPath: z.string().trim().max(200).default('$'),
    preset: z.enum(['custom', 'jobposting']).default('custom'),
    fieldMap: fieldMapSchema.optional(),
    paging: z
      .object({
        type: z.enum(['none', 'page', 'offset', 'cursor']).default('none'),
        pageSize: z.number().int().min(1).max(1000).default(100),
        firstPage: z.number().int().min(0).max(1).default(1),
        /** For cursor paging: where the next cursor is in the response */
        cursorPath: z.string().max(200).optional(),
        maxPages: z.number().int().min(1).max(10_000).default(500),
      })
      .default({ type: 'none', pageSize: 100, firstPage: 1, maxPages: 500 }),
    companyName: z.string().trim().max(200).optional(),
    companyWebsite: z.string().url().optional(),
    auth: authConfigSchema,
    snippetOnly: z.boolean().default(false),
    trackingClickUrls: z.boolean().default(false),
    /** A query API (not a full snapshot): absence never closes its jobs */
    queryOnly: z.boolean().default(false),
  })
  .passthrough();

export type JsonApiConfig = z.infer<typeof jsonApiConfigSchema>;

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(page|offset|limit|cursor)\}/g, (_, k: string) =>
    encodeURIComponent(values[k] ?? '')
  );
}

export async function* readJsonApi(
  ctx: FetchContext,
  config: JsonApiConfig,
  limit?: number
): AsyncIterable<RawJob> {
  const map = config.fieldMap ?? (config.preset === 'jobposting' ? PRESETS.jobposting : null);
  if (!map) throw new FetchError('A JSON API source needs a field map', 'config');
  const auth = await authParts(ctx, config.auth);
  const paging = config.paging;
  const max = limit ?? ctx.itemLimit ?? Infinity;
  let yielded = 0;
  let cursor = '';
  for (let pageIndex = 0; pageIndex < (paging.type === 'none' ? 1 : paging.maxPages); pageIndex++) {
    const values = {
      page: String(paging.firstPage + pageIndex),
      offset: String(pageIndex * paging.pageSize),
      limit: String(paging.pageSize),
      cursor,
    };
    const url = withQuery(fill(config.url, values), auth.query);
    const res = await ctx.http.request(url, {
      method: config.method,
      accept: 'application/json',
      headers: { ...auth.headers, ...(config.body ? { 'Content-Type': 'application/json' } : {}) },
      body: config.body ? fill(config.body, values) : undefined,
      etag: pageIndex === 0 && paging.type === 'none' ? ctx.conditional.etag : null,
      lastModified: pageIndex === 0 && paging.type === 'none' ? ctx.conditional.lastModified : null,
      maxBytes: 50 * 1024 * 1024,
      timeoutMs: 120_000,
      ratePerMinute: ctx.ratePerMinute,
    });
    ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
    if (res.outcome === 'not_modified') {
      ctx.conditional.notModified();
      return;
    }
    if (res.outcome !== 'ok') failFrom(res, `JSON API page ${pageIndex + 1}`);
    if (pageIndex === 0 && paging.type === 'none') {
      ctx.conditional.set(res.etag ?? null, res.lastModified ?? null);
    }
    let data: unknown;
    try {
      data = JSON.parse(res.body);
    } catch {
      throw new FetchError(`JSON API page ${pageIndex + 1} is not JSON`, 'parse_error');
    }
    const found = config.itemsPath === '$' ? data : jsonGetter(data, config.itemsPath);
    const items = Array.isArray(found) ? found : found ? [found] : [];
    for (const item of items) {
      if (yielded >= max) return;
      yielded++;
      yield mapItem(item, map, jsonGetter, {
        ...(config.companyName ? { companyName: config.companyName } : {}),
        ...(config.companyWebsite ? { companyWebsite: config.companyWebsite } : {}),
        ...(config.snippetOnly ? { snippetOnly: true } : {}),
      });
    }
    if (paging.type === 'none' || items.length === 0) return;
    if (paging.type === 'cursor') {
      const next = config.paging.cursorPath ? jsonGetter(data, config.paging.cursorPath) : null;
      if (!next || typeof next !== 'string' || next === cursor) return;
      cursor = next;
    } else if (items.length < paging.pageSize) {
      return;
    }
  }
  throw new FetchError(`JSON API: more than ${paging.maxPages} pages`, 'too_large');
}

export const jsonApiConnector: SourceConnector = {
  kind: JobSourceKind.JSON_API,
  mediums: [JobSourceMedium.JSON_API],
  label: 'JSON API',
  available: true,
  configSchema: jsonApiConfigSchema,
  credentialFields: AUTH_CREDENTIAL_FIELDS,
  multiBoard: false,
  capabilities: (config) => {
    const c = jsonApiConfigSchema.safeParse(config);
    return {
      snapshot: c.success && c.data.queryOnly ? 'query' : 'complete',
      expirySignal: c.success && c.data.queryOnly ? 'none' : 'absence',
      fullDescription: !(c.success && c.data.snippetOnly),
      multiBoard: false,
      clickUrlIsTracking: Boolean(c.success && c.data.trackingClickUrls),
    };
  },
  fetch: (ctx) => readJsonApi(ctx, jsonApiConfigSchema.parse(ctx.info.config)),
  async testConnection(ctx) {
    const parsed = jsonApiConfigSchema.safeParse(ctx.info.config);
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid config' };
    }
    try {
      const items: RawJob[] = [];
      for await (const item of readJsonApi(ctx, parsed.data, 25)) items.push(item);
      return {
        ok: items.length > 0,
        message: items.length
          ? `The API answered; read ${items.length} items`
          : 'No items at the items path',
        itemCount: items.length,
        sample: sampleOf(items),
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },
};
