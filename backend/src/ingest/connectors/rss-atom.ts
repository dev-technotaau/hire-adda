import { z } from 'zod';
import { JobSourceKind, JobSourceMedium } from '@prisma/client';
import type { RawJob } from '../types';
import { AUTH_CREDENTIAL_FIELDS, authConfigSchema, authParts, withQuery } from '../mediums/auth';
import { ATOM_MAP, RSS_MAP, fieldMapSchema, mapItem } from '../mediums/field-map';
import { streamXmlItems, xmlChunks, xmlGetter } from '../mediums/xml';
import { FetchError, failFrom, sampleOf, type FetchContext, type SourceConnector } from './types';

/**
 * RSS and Atom feeds (medium RSS_ATOM; free-routes §3.3)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Items are <item> (RSS 2.0) or <entry> (Atom), read through a field map
 * (the RSS or Atom preset, with the feed's own location and company
 * elements added). A feed shows a window of recent items, so absence closes
 * a job only within that window: the source's missing-runs rule should be 2
 * or more. Teamtailor's careers feed (R6) uses this medium.
 */

export const rssConfigSchema = z
  .object({
    url: z.string().url(),
    format: z.enum(['auto', 'rss', 'atom']).default('auto'),
    fieldMap: fieldMapSchema.optional(),
    companyName: z.string().trim().max(200).optional(),
    companyWebsite: z.string().url().optional(),
    auth: authConfigSchema,
  })
  .passthrough();

async function* readFeed(
  ctx: FetchContext,
  config: z.infer<typeof rssConfigSchema>,
  limit?: number
): AsyncIterable<RawJob> {
  const auth = await authParts(ctx, config.auth);
  const res = await ctx.http.request(withQuery(config.url, auth.query), {
    accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.5',
    headers: auth.headers,
    etag: ctx.conditional.etag,
    lastModified: ctx.conditional.lastModified,
    maxBytes: 50 * 1024 * 1024,
    timeoutMs: 120_000,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome === 'not_modified') {
    ctx.conditional.notModified();
    return;
  }
  if (res.outcome !== 'ok') failFrom(res, `Feed ${config.url}`);
  ctx.conditional.set(res.etag ?? null, res.lastModified ?? null);
  const atom =
    config.format === 'atom' ||
    (config.format === 'auto' && /<feed[\s>]/i.test(res.body.slice(0, 2000)));
  const map = config.fieldMap ?? (atom ? ATOM_MAP : RSS_MAP);
  const items: RawJob[] = [];
  const summary = await streamXmlItems(
    xmlChunks({ text: res.body }),
    atom ? 'entry' : 'item',
    (item) => {
      items.push(
        mapItem(item, map, xmlGetter, {
          ...(config.companyName ? { companyName: config.companyName } : {}),
          ...(config.companyWebsite ? { companyWebsite: config.companyWebsite } : {}),
        })
      );
    },
    { maxItems: limit ?? ctx.itemLimit ?? undefined }
  );
  if (!summary.closedRoot && !limit && !ctx.itemLimit) {
    throw new FetchError(`Feed ${config.url} is incomplete`, 'network_error');
  }
  yield* items;
}

export const rssAtomConnector: SourceConnector = {
  kind: JobSourceKind.RSS_ATOM,
  mediums: [JobSourceMedium.RSS_ATOM],
  label: 'RSS or Atom feed',
  available: true,
  configSchema: rssConfigSchema,
  credentialFields: AUTH_CREDENTIAL_FIELDS,
  multiBoard: false,
  capabilities: () => ({
    snapshot: 'complete',
    expirySignal: 'absence',
    fullDescription: true,
    multiBoard: false,
    clickUrlIsTracking: false,
  }),
  fetch: (ctx) => readFeed(ctx, rssConfigSchema.parse(ctx.info.config)),
  async testConnection(ctx) {
    const parsed = rssConfigSchema.safeParse(ctx.info.config);
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid config' };
    }
    try {
      const items: RawJob[] = [];
      for await (const item of readFeed(ctx, parsed.data, 25)) items.push(item);
      return {
        ok: items.length > 0,
        message: items.length ? `The feed answered; read ${items.length} items` : 'No items found',
        itemCount: items.length,
        sample: sampleOf(items),
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },
};

export { readFeed as readRssFeed };
