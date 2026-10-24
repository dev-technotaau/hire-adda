import { z } from 'zod';
import { JobSourceKind, JobSourceMedium } from '@prisma/client';
import type { RawJob, RawLocation } from '../types';
import {
  FetchError,
  arr,
  bool,
  failFrom,
  num,
  obj,
  sampleOf,
  str,
  type FetchContext,
  type SourceConnector,
} from './types';

/**
 * Ashby job boards (R1, free-routes §4.3)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * `GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true`:
 * every listed job with its HTML description, location and postal address,
 * secondary locations, employment type, `publishedAt`, the job and apply
 * URLs, and compensation when the employer shows it. Unlisted jobs
 * (`isListed: false`) are skipped. No employer name; the board's name stands in.
 */

const INTERVALS: Record<string, string> = {
  '1 YEAR': 'year',
  '1 MONTH': 'month',
  '1 WEEK': 'week',
  '1 DAY': 'day',
  '1 HOUR': 'hour',
};

function addressLocation(text: string | null, address: unknown): RawLocation {
  const postal = obj(obj(address).postalAddress);
  return {
    text,
    city: str(postal.addressLocality),
    region: str(postal.addressRegion),
    country: str(postal.addressCountry),
  };
}

export function ashbyItem(j: unknown, boardName: string | null): RawJob | null {
  const job = obj(j);
  const id = str(job.id);
  if (!id || bool(job.isListed) === false) return null;
  const locations: RawLocation[] = [addressLocation(str(job.location), job.address)];
  for (const s of arr(job.secondaryLocations)) {
    const sec = obj(s);
    locations.push(addressLocation(str(sec.location), sec.address));
  }
  let salaryMin: number | null = null;
  let salaryMax: number | null = null;
  let salaryCurrency: string | null = null;
  let salaryPeriod: string | null = null;
  let salaryText: string | null = null;
  const comp = obj(job.compensation);
  if (bool(job.shouldDisplayCompensationOnJobPostings) !== false) {
    const salary = arr(comp.summaryComponents)
      .map(obj)
      .find((c) => str(c.compensationType)?.toLowerCase() === 'salary');
    if (salary) {
      salaryMin = num(salary.minValue);
      salaryMax = num(salary.maxValue);
      salaryCurrency = str(salary.currencyCode);
      salaryPeriod = INTERVALS[str(salary.interval) ?? ''] ?? str(salary.interval);
    } else {
      salaryText =
        str(comp.compensationTierSummary) ?? str(comp.scrapeableCompensationSalarySummary);
    }
  }
  return {
    externalId: id,
    raw: job,
    fields: {
      title: str(job.title),
      companyName: boardName,
      description: str(job.descriptionHtml) ?? str(job.descriptionPlain),
      descriptionIsHtml: Boolean(str(job.descriptionHtml)),
      locations: locations.filter((l) => l.text || l.city || l.country),
      remote: bool(job.isRemote),
      workplaceType: str(job.workplaceType),
      employmentType: str(job.employmentType),
      department: str(job.department),
      team: str(job.team),
      postedAt: str(job.publishedAt),
      applyUrl: str(job.applyUrl),
      sourceUrl: str(job.jobUrl),
      salaryMin,
      salaryMax,
      salaryCurrency,
      salaryPeriod,
      salaryText,
    },
  };
}

async function readBoard(ctx: FetchContext, board: string): Promise<unknown[]> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`;
  const { res, data } = await ctx.http.getJson<unknown>(url, {
    maxBytes: 40 * 1024 * 1024,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `Ashby board ${board}`);
  const jobs = obj(data).jobs;
  if (!Array.isArray(jobs)) {
    throw new FetchError(`Ashby board ${board} not found`, 'not_found', res.status);
  }
  return jobs;
}

export const ashbyConnector: SourceConnector = {
  kind: JobSourceKind.ASHBY,
  mediums: [JobSourceMedium.JSON_API],
  label: 'Ashby',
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
  boardUrl: (boardKey) => `https://jobs.ashbyhq.com/${encodeURIComponent(boardKey)}`,
  async *fetch(ctx) {
    const board = ctx.info.board?.boardKey;
    if (!board) throw new FetchError('An Ashby run needs a board', 'config');
    for (const j of await readBoard(ctx, board)) {
      const item = ashbyItem(j, ctx.info.board?.displayName ?? board);
      if (item) yield item;
    }
  },
  async testConnection(ctx) {
    const board = ctx.info.board?.boardKey ?? (ctx.info.config.testBoardKey as string | undefined);
    if (!board) return { ok: false, message: 'Give a board (Ashby job-board name) to test with' };
    try {
      const items = (await readBoard(ctx, board))
        .map((j) => ashbyItem(j, board))
        .filter((i): i is RawJob => i !== null);
      return {
        ok: true,
        message: `Ashby answered: ${items.length} listed jobs on ${board}`,
        itemCount: items.length,
        sample: sampleOf(items),
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },
};
