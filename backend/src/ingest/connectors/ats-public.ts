import { z } from 'zod';
import { JobSourceKind, JobSourceMedium } from '@prisma/client';
import type { RawJob, RawLocation } from '../types';
import { locationsInIndia } from '../geo/india-location';
import { decodeEntities } from '../pipeline/text';
import { mapItem, type FieldMap } from '../mediums/field-map';
import { streamXmlItems, xmlChunks, xmlGetter } from '../mediums/xml';
import { readRssFeed } from './rss-atom';
import {
  FetchError,
  arr,
  bool,
  failFrom,
  obj,
  sampleOf,
  str,
  type FetchContext,
  type SourceConnector,
} from './types';

/**
 * Public careers feeds of more ATSs, one board per employer, under the R1
 * conditions: Greenhouse (Phase 2, after Greenhouse's answer; §4.5) and
 * Personio, Breezy HR, BambooHR and Teamtailor (D20, Phase 2; §9.1). Each
 * board is a complete snapshot, so absence closes jobs.
 */

const boardCaps = () => ({
  snapshot: 'complete' as const,
  expirySignal: 'absence' as const,
  fullDescription: true,
  multiBoard: true,
  clickUrlIsTracking: false,
});

async function testWith(
  ctx: FetchContext,
  label: string,
  read: (board: string) => AsyncIterable<RawJob>
): Promise<{
  ok: boolean;
  message: string;
  itemCount?: number;
  sample?: ReturnType<typeof sampleOf>;
}> {
  const board = ctx.info.board?.boardKey ?? str(ctx.info.config.testBoardKey);
  if (!board) return { ok: false, message: `Give a board to test ${label} with` };
  try {
    const items: RawJob[] = [];
    for await (const item of read(board)) {
      items.push(item);
      if (items.length >= 50) break;
    }
    return {
      ok: true,
      message: `${label} answered: ${items.length} jobs on ${board}`,
      itemCount: items.length,
      sample: sampleOf(items),
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

// ── Greenhouse ─────────────────────────────────────────────────────────

async function* greenhouse(ctx: FetchContext, token: string): AsyncIterable<RawJob> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`;
  const { res, data } = await ctx.http.getJson<unknown>(url, {
    maxBytes: 60 * 1024 * 1024,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `Greenhouse board ${token}`);
  const jobs = obj(data).jobs;
  if (!Array.isArray(jobs)) {
    throw new FetchError(`Greenhouse board ${token} not found`, 'not_found');
  }
  for (const j of jobs) {
    const job = obj(j);
    const id = str(job.id);
    if (!id) continue;
    const offices = arr(job.offices).map(obj);
    const locations: RawLocation[] = [{ text: str(obj(job.location).name) }];
    for (const o of offices) locations.push({ text: str(o.location) ?? str(o.name) });
    yield {
      externalId: id,
      raw: job,
      fields: {
        title: str(job.title),
        companyName: str(job.company_name) ?? ctx.info.board?.displayName ?? token,
        // Greenhouse returns the HTML entity-escaped.
        description: decodeEntities(str(job.content) ?? ''),
        descriptionIsHtml: true,
        locations: locations.filter((l) => l.text),
        department: str(obj(arr(job.departments)[0]).name),
        postedAt: str(job.first_published) ?? str(job.updated_at),
        updatedAt: str(job.updated_at),
        expiresAt: str(job.application_deadline),
        applyUrl: str(job.absolute_url),
        sourceUrl: str(job.absolute_url),
      },
    };
  }
}

export const greenhouseConnector: SourceConnector = {
  kind: JobSourceKind.GREENHOUSE,
  mediums: [JobSourceMedium.JSON_API],
  label: 'Greenhouse',
  available: true,
  configSchema: z
    .object({
      /** Greenhouse's answer or partner approval, recorded before any run (§4.5) */
      clearanceRef: z.string().max(500).optional(),
      testBoardKey: z.string().max(100).optional(),
    })
    .passthrough(),
  multiBoard: true,
  capabilities: boardCaps,
  boardUrl: (b) => `https://job-boards.greenhouse.io/${encodeURIComponent(b)}`,
  fetch(ctx) {
    const token = ctx.info.board?.boardKey;
    if (!token) throw new FetchError('A Greenhouse run needs a board', 'config');
    return greenhouse(ctx, token);
  },
  testConnection: (ctx) => testWith(ctx, 'Greenhouse', (b) => greenhouse(ctx, b)),
};

// ── Personio ───────────────────────────────────────────────────────────

const PERSONIO_MAP: FieldMap = {
  externalId: 'id',
  title: 'name',
  companyName: 'subcompany',
  location: 'office',
  department: 'department',
  category: 'recruitingCategory',
  employmentType: 'schedule',
  experienceLevel: 'seniority',
  experienceText: 'yearsOfExperience',
  skills: 'keywords',
  postedAt: 'createdAt',
};

async function* personio(ctx: FetchContext, company: string): AsyncIterable<RawJob> {
  let host = `${company}.jobs.personio.de`;
  let res = await ctx.http.request(`https://${host}/xml`, {
    accept: 'application/xml',
    maxBytes: 30 * 1024 * 1024,
    ratePerMinute: ctx.ratePerMinute,
  });
  if (res.outcome === 'http_error' && res.status === 404) {
    host = `${company}.jobs.personio.com`;
    res = await ctx.http.request(`https://${host}/xml`, {
      accept: 'application/xml',
      maxBytes: 30 * 1024 * 1024,
      ratePerMinute: ctx.ratePerMinute,
    });
  }
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `Personio ${company}`);
  if (!/<workzag-jobs/i.test(res.body)) {
    throw new FetchError(`Personio ${company} has no jobs feed`, 'not_found');
  }
  const items: RawJob[] = [];
  await streamXmlItems(xmlChunks({ text: res.body }), 'position', (node) => {
    const item = mapItem(node, PERSONIO_MAP, xmlGetter);
    const extraOffices = xmlGetter(node, 'additionalOffices/office');
    const offices = [
      xmlGetter(node, 'office'),
      ...(Array.isArray(extraOffices) ? extraOffices : [extraOffices]),
    ].filter((o): o is string => typeof o === 'string' && Boolean(o.trim()));
    item.fields.locations = offices.map((text) => ({ text }));
    const described = xmlGetter(node, 'jobDescriptions/jobDescription');
    const parts = (Array.isArray(described) ? described : described ? [described] : []).map((d) => {
      const n = obj(d);
      return `${str(n.name) ? `<h3>${str(n.name)}</h3>` : ''}${str(n.value) ?? ''}`;
    });
    item.fields.description = parts.join('\n');
    item.fields.companyName = item.fields.companyName ?? ctx.info.board?.displayName ?? company;
    const id = item.externalId;
    item.fields.applyUrl = id ? `https://${host}/job/${id}` : null;
    item.fields.sourceUrl = item.fields.applyUrl;
    items.push(item);
  });
  yield* items;
}

export const personioConnector: SourceConnector = {
  kind: JobSourceKind.PERSONIO,
  mediums: [JobSourceMedium.XML_FEED],
  label: 'Personio',
  available: true,
  configSchema: z.object({ testBoardKey: z.string().max(100).optional() }).passthrough(),
  multiBoard: true,
  capabilities: boardCaps,
  boardUrl: (b) => `https://${b}.jobs.personio.de/`,
  fetch(ctx) {
    const company = ctx.info.board?.boardKey;
    if (!company) throw new FetchError('A Personio run needs a board', 'config');
    return personio(ctx, company);
  },
  testConnection: (ctx) => testWith(ctx, 'Personio', (b) => personio(ctx, b)),
};

// ── Breezy HR ──────────────────────────────────────────────────────────

async function* breezy(ctx: FetchContext, company: string): AsyncIterable<RawJob> {
  const { res, data } = await ctx.http.getJson<unknown>(
    `https://${company}.breezy.hr/json?verbose=true`,
    {
      maxBytes: 30 * 1024 * 1024,
      ratePerMinute: ctx.ratePerMinute,
    }
  );
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `Breezy ${company}`);
  if (!Array.isArray(data)) throw new FetchError(`Breezy ${company} not found`, 'not_found');
  for (const p of data) {
    const job = obj(p);
    const id = str(job.id) ?? str(job.friendly_id);
    if (!id) continue;
    const loc = obj(job.location);
    const description = str(job.description);
    yield {
      externalId: id,
      raw: job,
      fields: {
        title: str(job.name),
        companyName: str(obj(job.company).name) ?? ctx.info.board?.displayName ?? company,
        description,
        descriptionIsHtml: true,
        snippetOnly: !description,
        locations: [
          {
            text: str(loc.name),
            city: str(loc.city),
            region: str(obj(loc.state).name),
            country: str(obj(loc.country).id) ?? str(obj(loc.country).name),
          },
        ],
        remote: bool(loc.is_remote),
        employmentType: str(obj(job.type).name),
        department: str(job.department),
        salaryText: str(job.salary),
        postedAt: str(job.published_date),
        applyUrl: str(job.url),
        sourceUrl: str(job.url),
      },
    };
  }
}

export const breezyConnector: SourceConnector = {
  kind: JobSourceKind.BREEZY,
  mediums: [JobSourceMedium.JSON_API],
  label: 'Breezy HR',
  available: true,
  configSchema: z.object({ testBoardKey: z.string().max(100).optional() }).passthrough(),
  multiBoard: true,
  capabilities: boardCaps,
  boardUrl: (b) => `https://${b}.breezy.hr/`,
  fetch(ctx) {
    const company = ctx.info.board?.boardKey;
    if (!company) throw new FetchError('A Breezy run needs a board', 'config');
    return breezy(ctx, company);
  },
  testConnection: (ctx) => testWith(ctx, 'Breezy', (b) => breezy(ctx, b)),
};

// ── BambooHR ───────────────────────────────────────────────────────────

async function* bamboohr(ctx: FetchContext, company: string): AsyncIterable<RawJob> {
  const base = `https://${company}.bamboohr.com/careers`;
  const { res, data } = await ctx.http.getJson<unknown>(`${base}/list`, {
    maxBytes: 30 * 1024 * 1024,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `BambooHR ${company}`);
  const result = obj(data).result;
  if (!Array.isArray(result)) throw new FetchError(`BambooHR ${company} not found`, 'not_found');
  for (const r of result) {
    const job = obj(r);
    const id = str(job.id);
    if (!id) continue;
    const loc = obj(job.location);
    const ats = obj(job.atsLocation);
    const locations = [
      {
        city: str(loc.city) ?? str(ats.city),
        region: str(loc.state) ?? str(ats.state),
        country: str(ats.country),
      },
    ];
    // The list has no description or date: one detail request per job in India
    // (it does say where a job is, and the pipeline drops the rest).
    let opening = obj(null);
    if (locationsInIndia(locations)) {
      const detail = await ctx.http.getJson<unknown>(`${base}/${encodeURIComponent(id)}/detail`, {
        maxBytes: 5 * 1024 * 1024,
        ratePerMinute: ctx.ratePerMinute,
      });
      ctx.observe({ bytes: detail.res.bytes, status: detail.res.status || detail.res.outcome });
      opening = obj(obj(obj(detail.data).result).jobOpening);
    }
    yield {
      externalId: id,
      raw: { list: job, detail: opening },
      fields: {
        title: str(job.jobOpeningName) ?? str(opening.jobOpeningName),
        companyName: ctx.info.board?.displayName ?? company,
        description: str(opening.description),
        descriptionIsHtml: true,
        snippetOnly: !str(opening.description),
        locations,
        remote: bool(job.isRemote),
        workplaceType: str(job.locationType),
        employmentType: str(job.employmentStatusLabel),
        department: str(job.departmentLabel),
        postedAt: str(opening.datePosted),
        applyUrl: `${base}/${id}`,
        sourceUrl: `${base}/${id}`,
      },
    };
  }
}

export const bamboohrConnector: SourceConnector = {
  kind: JobSourceKind.BAMBOOHR,
  mediums: [JobSourceMedium.JSON_API],
  label: 'BambooHR',
  available: true,
  configSchema: z.object({ testBoardKey: z.string().max(100).optional() }).passthrough(),
  multiBoard: true,
  readsJobByJob: true,
  capabilities: boardCaps,
  boardUrl: (b) => `https://${b}.bamboohr.com/careers`,
  fetch(ctx) {
    const company = ctx.info.board?.boardKey;
    if (!company) throw new FetchError('A BambooHR run needs a board', 'config');
    return bamboohr(ctx, company);
  },
  testConnection: (ctx) => testWith(ctx, 'BambooHR', (b) => bamboohr(ctx, b)),
};

// ── Teamtailor ─────────────────────────────────────────────────────────

const TEAMTAILOR_MAP: FieldMap = {
  externalId: 'guid',
  title: 'title',
  description: 'description',
  sourceUrl: 'link',
  applyUrl: 'link',
  postedAt: 'pubDate',
  department: 'department',
  city: 'locations/location/city',
  country: 'locations/location/country',
  workplaceType: 'remoteStatus',
};

export const teamtailorConnector: SourceConnector = {
  kind: JobSourceKind.TEAMTAILOR,
  mediums: [JobSourceMedium.RSS_ATOM],
  label: 'Teamtailor',
  available: true,
  configSchema: z.object({ testBoardKey: z.string().max(100).optional() }).passthrough(),
  multiBoard: true,
  capabilities: boardCaps,
  boardUrl: (b) => `https://${b}.teamtailor.com/jobs`,
  fetch(ctx) {
    const company = ctx.info.board?.boardKey;
    if (!company) throw new FetchError('A Teamtailor run needs a board', 'config');
    return readRssFeed(ctx, {
      url: `https://${company}.teamtailor.com/jobs.rss`,
      format: 'rss',
      fieldMap: TEAMTAILOR_MAP,
      companyName: ctx.info.board?.displayName ?? company,
      auth: { type: 'none' },
    });
  },
  testConnection: (ctx) =>
    testWith(ctx, 'Teamtailor', (b) =>
      readRssFeed(
        ctx,
        {
          url: `https://${b}.teamtailor.com/jobs.rss`,
          format: 'rss',
          fieldMap: TEAMTAILOR_MAP,
          companyName: b,
          auth: { type: 'none' },
        },
        50
      )
    ),
};
