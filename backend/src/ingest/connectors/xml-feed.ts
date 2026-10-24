import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { JobSourceKind, JobSourceMedium } from '@prisma/client';
import type { RawJob } from '../types';
import { AUTH_CREDENTIAL_FIELDS, authConfigSchema, authParts, withQuery } from '../mediums/auth';
import { PRESETS, fieldMapSchema, mapItem, type FieldMap } from '../mediums/field-map';
import { streamXmlItems, xmlChunks, xmlGetter } from '../mediums/xml';
import { AsyncQueue } from '../mediums/channel';
import { FetchError, sampleOf, type FetchContext, type SourceConnector } from './types';

/**
 * XML feeds (medium XML_FEED; free-routes §6.1, §5.2, §7.2)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Indeed-style XML (the de-facto Job Sync format) by default, or any XML
 * with an item element and a field map: employer and staffing feeds,
 * SuccessFactors and Zoho careers feeds, iCIMS, Personio, aggregator
 * publisher feeds. Downloaded to disk with conditional GET (a 304 is a
 * complete, unchanged run), checked to be whole (the root closes), then
 * streamed item by item. Senders' rules (/employers/feeds): every open job,
 * every time, so absence can close jobs.
 */

export const xmlFeedConfigSchema = z
  .object({
    url: z.string().url(),
    itemTag: z.string().trim().min(1).max(60).default('job'),
    preset: z.enum(['indeed', 'successfactors', 'zoho', 'custom']).default('indeed'),
    fieldMap: fieldMapSchema.optional(),
    /** For a single employer's feed whose items don't name the company */
    companyName: z.string().trim().max(200).optional(),
    companyWebsite: z.string().url().optional(),
    auth: authConfigSchema,
    /** A snippet feed (aggregators often are): never indexed */
    snippetOnly: z.boolean().default(false),
    /** CPC feeds: click URLs are paid tracking links, never fetched server-side */
    trackingClickUrls: z.boolean().default(false),
    maxMegabytes: z.number().int().min(1).max(2048).default(200),
  })
  .passthrough();

export type XmlFeedConfig = z.infer<typeof xmlFeedConfigSchema>;

function mapFor(config: XmlFeedConfig, fallback: FieldMap): FieldMap {
  if (config.preset === 'custom' && config.fieldMap) return config.fieldMap;
  return config.fieldMap ?? PRESETS[config.preset] ?? fallback;
}

/** Download a feed to the run's work dir (conditional), then stream its items. */
export async function* readXmlFeed(
  ctx: FetchContext,
  config: {
    url: string;
    itemTag: string;
    map: FieldMap;
    auth: z.infer<typeof authConfigSchema>;
    maxMegabytes: number;
    extra?: Partial<RawJob['fields']>;
  }
): AsyncIterable<RawJob> {
  const auth = await authParts(ctx, config.auth);
  const file = path.join(ctx.workDir, `feed-${Date.now()}.xml`);
  const dl = await ctx.http.download(withQuery(config.url, auth.query), file, {
    timeoutMs: 30 * 60_000,
    maxBytes: config.maxMegabytes * 1024 * 1024,
    headers: auth.headers,
    etag: ctx.conditional.etag,
    lastModified: ctx.conditional.lastModified,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: dl.bytes, status: dl.status || dl.outcome });
  if (dl.outcome === 'not_modified') {
    ctx.conditional.notModified();
    return;
  }
  if (dl.outcome !== 'ok') {
    fs.rmSync(file, { force: true });
    throw new FetchError(
      `Feed ${config.url}: ${dl.error ?? dl.outcome}`,
      dl.outcome,
      dl.status,
      dl.retryAfterMs
    );
  }
  ctx.conditional.set(dl.etag ?? null, dl.lastModified ?? null);
  // Parse in the background into a bounded queue, so items stream to the
  // pipeline and the feed never sits in memory.
  const queue = new AsyncQueue<RawJob>(500);
  let summary: { items: number; closedRoot: boolean; errors: number } | null = null;
  void streamXmlItems(
    xmlChunks({ file }),
    config.itemTag,
    (item) => queue.push(mapItem(item, config.map, xmlGetter, config.extra)),
    { maxItems: ctx.itemLimit ?? undefined }
  )
    .then((s) => {
      summary = s;
      queue.close();
      return s;
    })
    .catch((err) =>
      queue.close(
        new FetchError(`Feed ${config.url} could not be parsed: ${String(err)}`, 'parse_error')
      )
    );
  try {
    yield* queue.drain();
  } finally {
    removeQuietly(file);
  }
  const done = summary as { items: number; closedRoot: boolean; errors: number } | null;
  if (done && done.errors > 0) ctx.log(`${done.errors} XML errors skipped`);
  if (done && !done.closedRoot && !ctx.itemLimit) {
    throw new FetchError(
      `Feed ${config.url} ended before its closing tag (incomplete)`,
      'network_error'
    );
  }
}

/** Delete a work file; a parser still closing it (Windows) is not an error. */
export function removeQuietly(file: string): void {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // Removed with the work directory at the end of the run.
  }
}

export const xmlFeedConnector: SourceConnector = {
  kind: JobSourceKind.XML_FEED,
  mediums: [JobSourceMedium.XML_FEED],
  label: 'XML feed (Indeed-style or custom)',
  available: true,
  configSchema: xmlFeedConfigSchema,
  credentialFields: AUTH_CREDENTIAL_FIELDS,
  multiBoard: false,
  capabilities: (config) => {
    const c = xmlFeedConfigSchema.safeParse(config);
    return {
      snapshot: 'complete',
      expirySignal: 'absence',
      fullDescription: !(c.success && c.data.snippetOnly),
      multiBoard: false,
      clickUrlIsTracking: Boolean(c.success && c.data.trackingClickUrls),
    };
  },
  async *fetch(ctx) {
    const config = xmlFeedConfigSchema.parse(ctx.info.config);
    yield* readXmlFeed(ctx, {
      url: config.url,
      itemTag: config.itemTag,
      map: mapFor(config, PRESETS.indeed),
      auth: config.auth,
      maxMegabytes: config.maxMegabytes,
      extra: {
        ...(config.companyName ? { companyName: config.companyName } : {}),
        ...(config.companyWebsite ? { companyWebsite: config.companyWebsite } : {}),
        ...(config.snippetOnly ? { snippetOnly: true } : {}),
      },
    });
  },
  async testConnection(ctx) {
    const parsed = xmlFeedConfigSchema.safeParse(ctx.info.config);
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid config' };
    }
    const items: RawJob[] = [];
    try {
      for await (const item of readXmlFeed(
        { ...ctx, itemLimit: 25 },
        {
          url: parsed.data.url,
          itemTag: parsed.data.itemTag,
          map: mapFor(parsed.data, PRESETS.indeed),
          auth: parsed.data.auth,
          maxMegabytes: parsed.data.maxMegabytes,
        }
      )) {
        items.push(item);
        if (items.length >= 25) break;
      }
      return {
        ok: items.length > 0,
        message: items.length
          ? `The feed answered; read ${items.length} items`
          : `No <${parsed.data.itemTag}> items found`,
        itemCount: items.length,
        sample: sampleOf(items),
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },
};
