import { z } from 'zod';
import { JobSourceKind, JobSourceMedium } from '@prisma/client';
import type { RawJob } from '../types';
import {
  FetchError,
  arr,
  failFrom,
  num,
  obj,
  sampleOf,
  str,
  type FetchContext,
  type SourceConnector,
} from './types';

/**
 * Lever boards (R1, free-routes §4.2)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * `GET https://api.lever.co/v0/postings/{site}?mode=json`: the whole board,
 * with full descriptions, `createdAt` (ms), the hosted and apply URLs, and
 * categories (location, team, commitment). The API gives no employer name;
 * the board's name stands in. Lever's robots.txt sets Crawl-delay 1, which
 * the shared pacing honours across all Lever boards.
 */

const SALARY_INTERVALS: Record<string, string> = {
  'per-year-salary': 'year',
  'per-month-salary': 'month',
  'per-week-salary': 'week',
  'per-day-wage': 'day',
  'per-hour-wage': 'hour',
};

function descriptionOf(p: Record<string, unknown>): string {
  const parts: string[] = [];
  const body = str(p.description) ?? str(p.descriptionBody);
  if (body) parts.push(body);
  for (const list of arr(p.lists)) {
    const l = obj(list);
    const heading = str(l.text);
    const content = str(l.content);
    if (!content) continue;
    parts.push(`${heading ? `<h3>${heading}</h3>` : ''}<ul>${content}</ul>`);
  }
  const additional = str(p.additional);
  if (additional) parts.push(additional);
  return parts.join('\n');
}

export function leverItem(p: unknown, boardName: string | null): RawJob | null {
  const posting = obj(p);
  const id = str(posting.id);
  if (!id) return null;
  const categories = obj(posting.categories);
  const all = arr(categories.allLocations)
    .map(str)
    .filter((s): s is string => Boolean(s));
  const locs = all.length ? all : [str(categories.location)].filter((s): s is string => Boolean(s));
  const country = str(posting.country);
  const salary = obj(posting.salaryRange);
  return {
    externalId: id,
    raw: posting,
    fields: {
      title: str(posting.text),
      companyName: boardName,
      description: descriptionOf(posting),
      descriptionIsHtml: true,
      locations: locs.length
        ? locs.map((text) => ({ text, country }))
        : country
          ? [{ country }]
          : [],
      workplaceType: str(posting.workplaceType),
      employmentType: str(categories.commitment),
      department: str(categories.department),
      team: str(categories.team),
      postedAt: num(posting.createdAt),
      applyUrl: str(posting.applyUrl),
      sourceUrl: str(posting.hostedUrl),
      salaryMin: num(salary.min),
      salaryMax: num(salary.max),
      salaryCurrency: str(salary.currency),
      salaryPeriod: SALARY_INTERVALS[str(salary.interval) ?? ''] ?? str(salary.interval),
    },
  };
}

async function readBoard(ctx: FetchContext, site: string): Promise<unknown[]> {
  const url = `https://api.lever.co/v0/postings/${encodeURIComponent(site)}?mode=json`;
  const { res, data } = await ctx.http.getJson<unknown>(url, {
    maxBytes: 40 * 1024 * 1024,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `Lever board ${site}`);
  if (!Array.isArray(data)) {
    // Lever answers an unknown site with {"ok":false,"error":"Document not found"}.
    throw new FetchError(`Lever board ${site} not found`, 'not_found', res.status);
  }
  return data;
}

export const leverConnector: SourceConnector = {
  kind: JobSourceKind.LEVER,
  mediums: [JobSourceMedium.JSON_API],
  label: 'Lever',
  available: true,
  configSchema: z.object({}).passthrough(),
  multiBoard: true,
  capabilities: () => ({
    snapshot: 'complete',
    expirySignal: 'absence',
    fullDescription: true,
    multiBoard: true,
    clickUrlIsTracking: false,
  }),
  boardUrl: (boardKey) => `https://jobs.lever.co/${encodeURIComponent(boardKey)}`,
  async *fetch(ctx) {
    const site = ctx.info.board?.boardKey;
    if (!site) throw new FetchError('A Lever run needs a board', 'config');
    const postings = await readBoard(ctx, site);
    for (const p of postings) {
      const item = leverItem(p, ctx.info.board?.displayName ?? site);
      if (item) yield item;
    }
  },
  async testConnection(ctx) {
    const site = ctx.info.board?.boardKey ?? (ctx.info.config.testBoardKey as string | undefined);
    if (!site) return { ok: false, message: 'Give a board (Lever site name) to test with' };
    try {
      const postings = await readBoard(ctx, site);
      const items = postings.map((p) => leverItem(p, site)).filter((i): i is RawJob => i !== null);
      return {
        ok: true,
        message: `Lever answered: ${items.length} postings on ${site}`,
        itemCount: items.length,
        sample: sampleOf(items),
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },
};
