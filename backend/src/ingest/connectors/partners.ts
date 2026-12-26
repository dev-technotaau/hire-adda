import { z } from 'zod';
import { ExternalJobState, JobSourceKind, JobSourceMedium } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import type { RawJob, RawLocation } from '../types';
import { locationText, locationsInIndia, placeVerdict } from '../geo/india-location';
import { ashbyItem } from './ashby';
import { readXmlFeed } from './xml-feed';
import { isHeld } from '../http/held';
import { AUTH_CREDENTIAL_FIELDS, authConfigSchema, authParts, withQuery } from '../mediums/auth';
import { fieldMapSchema, type FieldMap } from '../mediums/field-map';
import { oracleWorkplace } from './oracle-workplace';
import { reopenBudget } from '../policy/source-policy';
import { readJobPage, sitemapUrls } from './jsonld';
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
  type Obj,
  type SourceConnector,
} from './types';

/**
 * Partner programmes, careers-site connectors and licensed aggregators
 * (free-routes §4.4, §4.6, §5.1–§5.3, §7.2, §9.3–§9.4)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Each runs only once its legal gate is recorded (the registry's preflight):
 * a partner agreement, the employer's consent on the board (unless the
 * source lists its boards by default, D30), counsel's clearance, or a signed
 * publisher agreement. Until then the source can be set up and tested, but
 * no run fetches.
 */

async function testRead(
  label: string,
  read: () => AsyncIterable<RawJob>
): Promise<{
  ok: boolean;
  message: string;
  itemCount?: number;
  sample?: ReturnType<typeof sampleOf>;
}> {
  try {
    const items: RawJob[] = [];
    for await (const item of read()) {
      // A job counted as listed carries no details to show
      if (item.listedOnly) continue;
      items.push(item);
      if (items.length >= 25) break;
    }
    return {
      ok: items.length > 0,
      message: `${label}: read ${items.length} jobs`,
      itemCount: items.length,
      sample: sampleOf(items),
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

const multiBoardCaps = () => ({
  snapshot: 'complete' as const,
  expirySignal: 'absence' as const,
  fullDescription: true,
  multiBoard: true,
  clickUrlIsTracking: false,
});

// ── SmartRecruiters (R2: partner programme or employer consent) ─────────

async function* smartRecruiters(ctx: FetchContext, companyId: string): AsyncIterable<RawJob> {
  const base = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(companyId)}/postings`;
  const auth = await authParts(
    ctx,
    authConfigSchema.parse(obj(ctx.info.config).auth ?? { type: 'none' })
  );
  for (let offset = 0; offset < 10_000; offset += 100) {
    const { res, data } = await ctx.http.getJson<unknown>(
      withQuery(`${base}?country=in&limit=100&offset=${offset}`, auth.query),
      {
        headers: auth.headers,
        maxBytes: 20 * 1024 * 1024,
        ratePerMinute: ctx.ratePerMinute,
      }
    );
    ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
    if (res.outcome !== 'ok') failFrom(res, `SmartRecruiters ${companyId}`);
    const content = arr(obj(data).content);
    for (const p of content) {
      const posting = obj(p);
      const id = str(posting.id);
      if (!id) continue;
      const detail = await ctx.http.getJson<unknown>(
        withQuery(`${base}/${encodeURIComponent(id)}`, auth.query),
        {
          headers: auth.headers,
          maxBytes: 5 * 1024 * 1024,
          ratePerMinute: ctx.ratePerMinute,
        }
      );
      ctx.observe({ bytes: detail.res.bytes, status: detail.res.status || detail.res.outcome });
      const ad = obj(obj(detail.data).jobAd);
      const sections = obj(ad.sections);
      const description = [
        'companyDescription',
        'jobDescription',
        'qualifications',
        'additionalInformation',
      ]
        .map((k) => {
          const s = obj(sections[k]);
          return str(s.text)
            ? `${str(s.title) ? `<h3>${str(s.title)}</h3>` : ''}${str(s.text)}`
            : '';
        })
        .filter(Boolean)
        .join('\n');
      const loc = obj(posting.location);
      yield {
        externalId: id,
        raw: { posting, detail: detail.data },
        fields: {
          title: str(posting.name),
          companyName: str(obj(posting.company).name),
          description,
          descriptionIsHtml: true,
          locations: [{ city: str(loc.city), region: str(loc.region), country: str(loc.country) }],
          remote: bool(loc.remote),
          employmentType: str(obj(posting.typeOfEmployment).label),
          department: str(obj(posting.department).label),
          experienceLevel: str(obj(posting.experienceLevel).label),
          postedAt: str(posting.releasedDate),
          applyUrl: str(obj(detail.data).applyUrl) ?? str(obj(detail.data).postingUrl),
          sourceUrl: str(obj(detail.data).postingUrl),
          referenceCode: str(posting.refNumber),
        },
      };
    }
    if (content.length < 100) return;
  }
}

export const smartRecruitersConnector: SourceConnector = {
  kind: JobSourceKind.SMARTRECRUITERS,
  mediums: [JobSourceMedium.JSON_API],
  label: 'SmartRecruiters',
  available: true,
  configSchema: z
    .object({ auth: authConfigSchema, testBoardKey: z.string().max(100).optional() })
    .passthrough(),
  credentialFields: AUTH_CREDENTIAL_FIELDS,
  multiBoard: true,
  readsJobByJob: true,
  capabilities: multiBoardCaps,
  boardUrl: (b) => `https://jobs.smartrecruiters.com/${encodeURIComponent(b)}`,
  fetch(ctx) {
    const companyId = ctx.info.board?.boardKey;
    if (!companyId) {
      throw new FetchError('A SmartRecruiters run needs a board (company identifier)', 'config');
    }
    return smartRecruiters(ctx, companyId);
  },
  testConnection(ctx) {
    const board = ctx.info.board?.boardKey ?? str(ctx.info.config.testBoardKey);
    if (!board) {
      return Promise.resolve({ ok: false, message: 'Give a company identifier to test with' });
    }
    return testRead('SmartRecruiters', () => smartRecruiters(ctx, board));
  },
};

// ── Ashby dedicated partner job feeds (R2, task 2.15) ───────────────────

const ashbyPartnerConfig = z
  .object({
    feedUrl: z.string().url(),
    itemsPath: z.string().max(100).default('jobs'),
    auth: authConfigSchema,
  })
  .passthrough();

async function* ashbyPartner(ctx: FetchContext): AsyncIterable<RawJob> {
  const config = ashbyPartnerConfig.parse(ctx.info.config);
  const auth = await authParts(ctx, config.auth);
  const { res, data } = await ctx.http.getJson<unknown>(withQuery(config.feedUrl, auth.query), {
    headers: auth.headers,
    etag: ctx.conditional.etag,
    lastModified: ctx.conditional.lastModified,
    maxBytes: 100 * 1024 * 1024,
    timeoutMs: 180_000,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome === 'not_modified') {
    ctx.conditional.notModified();
    return;
  }
  if (res.outcome !== 'ok') failFrom(res, 'Ashby partner feed');
  ctx.conditional.set(res.etag ?? null, res.lastModified ?? null);
  for (const j of arr(obj(data)[config.itemsPath] ?? data)) {
    const job = obj(j);
    const org = str(job.organizationName) ?? str(obj(job.organization).name);
    const item = ashbyItem(job, org);
    if (item) yield item;
  }
}

export const ashbyPartnerConnector: SourceConnector = {
  kind: JobSourceKind.ASHBY_PARTNER_FEED,
  mediums: [JobSourceMedium.JSON_API],
  label: 'Ashby partner feed',
  available: true,
  configSchema: ashbyPartnerConfig,
  credentialFields: AUTH_CREDENTIAL_FIELDS,
  multiBoard: false,
  capabilities: () => ({ ...multiBoardCaps(), multiBoard: false }),
  fetch: ashbyPartner,
  testConnection: (ctx) => testRead('Ashby partner feed', () => ashbyPartner(ctx)),
};

// ── iCIMS Standard XML Feed for Job Boards (R2, task 3.2) ───────────────

const ICIMS_MAP: FieldMap = {
  externalId: 'id',
  title: 'title',
  companyName: 'company',
  description: 'description',
  city: 'city',
  region: 'state',
  country: 'country',
  postedAt: 'postedDate',
  applyUrl: 'url',
  sourceUrl: 'url',
  category: 'category',
  employmentType: 'jobType',
};

const icimsConfig = z
  .object({
    url: z.string().url(),
    itemTag: z.string().max(60).default('job'),
    fieldMap: fieldMapSchema.optional(),
    auth: authConfigSchema,
  })
  .passthrough();

export const icimsConnector: SourceConnector = {
  kind: JobSourceKind.ICIMS_FEED,
  mediums: [JobSourceMedium.XML_FEED],
  label: 'iCIMS job board feed',
  available: true,
  configSchema: icimsConfig,
  credentialFields: AUTH_CREDENTIAL_FIELDS,
  multiBoard: false,
  capabilities: () => ({ ...multiBoardCaps(), multiBoard: false }),
  fetch(ctx) {
    const c = icimsConfig.parse(ctx.info.config);
    return readXmlFeed(ctx, {
      url: c.url,
      itemTag: c.itemTag,
      map: c.fieldMap ?? ICIMS_MAP,
      auth: c.auth,
      maxMegabytes: 200,
    });
  },
  testConnection(ctx) {
    const c = icimsConfig.safeParse(ctx.info.config);
    if (!c.success) {
      return Promise.resolve({
        ok: false,
        message: c.error.issues[0]?.message ?? 'Invalid config',
      });
    }
    return testRead('iCIMS', () =>
      readXmlFeed(
        { ...ctx, itemLimit: 25 },
        {
          url: c.data.url,
          itemTag: c.data.itemTag,
          map: c.data.fieldMap ?? ICIMS_MAP,
          auth: c.data.auth,
          maxMegabytes: 200,
        }
      )
    );
  },
};

// ── Recruitee (D30: listed by default; the employer's token if connected) ─

async function* recruitee(ctx: FetchContext, company: string): AsyncIterable<RawJob> {
  const token = ctx.info.credentials?.token;
  const { res, data } = await ctx.http.getJson<unknown>(
    `https://${company}.recruitee.com/api/offers/`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      maxBytes: 30 * 1024 * 1024,
      ratePerMinute: ctx.ratePerMinute,
    }
  );
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, `Recruitee ${company}`);
  for (const o of arr(obj(data).offers)) {
    const offer = obj(o);
    const id = str(offer.id);
    if (!id) continue;
    yield {
      externalId: id,
      raw: offer,
      fields: {
        title: str(offer.title),
        companyName: str(offer.company_name) ?? ctx.info.board?.displayName ?? company,
        description: [str(offer.description), str(offer.requirements)].filter(Boolean).join('\n'),
        descriptionIsHtml: true,
        locations: [
          { text: str(offer.location), city: str(offer.city), country: str(offer.country_code) },
        ],
        remote: bool(offer.remote),
        employmentType: str(offer.employment_type_code),
        department: str(offer.department),
        postedAt: str(offer.published_at) ?? str(offer.created_at),
        applyUrl: str(offer.careers_apply_url) ?? str(offer.careers_url),
        sourceUrl: str(offer.careers_url),
      },
    };
  }
}

export const recruiteeConnector: SourceConnector = {
  kind: JobSourceKind.RECRUITEE,
  mediums: [JobSourceMedium.JSON_API],
  label: 'Recruitee',
  available: true,
  configSchema: z.object({ testBoardKey: z.string().max(100).optional() }).passthrough(),
  credentialFields: [{ key: 'token', label: "The employer's Recruitee API token", secret: true }],
  multiBoard: true,
  capabilities: multiBoardCaps,
  fetch(ctx) {
    const company = ctx.info.board?.boardKey;
    if (!company) throw new FetchError('A Recruitee run needs a board', 'config');
    return recruitee(ctx, company);
  },
  testConnection(ctx) {
    const board = ctx.info.board?.boardKey ?? str(ctx.info.config.testBoardKey);
    if (!board) return Promise.resolve({ ok: false, message: 'Give a board to test with' });
    return testRead('Recruitee', () => recruitee(ctx, board));
  },
};

// ── JazzHR (D23: consent, the employer's own key) ───────────────────────

async function* jazzhr(ctx: FetchContext, company: string): AsyncIterable<RawJob> {
  const key = ctx.info.credentials?.apiKey;
  if (!key) throw new FetchError("A JazzHR source needs the employer's API key", 'config');
  const { res, data } = await ctx.http.getJson<unknown>(
    `https://api.resumatorapi.com/v1/jobs/status/open?apikey=${encodeURIComponent(key)}`,
    { maxBytes: 30 * 1024 * 1024, ratePerMinute: ctx.ratePerMinute }
  );
  ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
  if (res.outcome !== 'ok') failFrom(res, 'JazzHR');
  for (const j of Array.isArray(data) ? data : [data]) {
    const job = obj(j);
    const id = str(job.id);
    if (!id) continue;
    const apply = str(job.board_code)
      ? `https://${company}.applytojob.com/apply/${str(job.board_code)}`
      : null;
    yield {
      externalId: id,
      raw: job,
      fields: {
        title: str(job.title),
        companyName: ctx.info.board?.displayName ?? company,
        description: str(job.description),
        descriptionIsHtml: true,
        locations: [{ city: str(job.city), region: str(job.state), country: str(job.country_id) }],
        employmentType: str(job.type),
        department: str(job.department),
        postedAt: str(job.original_open_date),
        applyUrl: apply,
        sourceUrl: apply,
      },
    };
  }
}

export const jazzhrConnector: SourceConnector = {
  kind: JobSourceKind.JAZZHR,
  mediums: [JobSourceMedium.JSON_API],
  label: 'JazzHR (with consent)',
  available: true,
  configSchema: z.object({}).passthrough(),
  credentialFields: [{ key: 'apiKey', label: "The employer's JazzHR API key", secret: true }],
  multiBoard: true,
  capabilities: multiBoardCaps,
  fetch(ctx) {
    const company = ctx.info.board?.boardKey;
    if (!company) {
      throw new FetchError('A JazzHR run needs a board (the applytojob subdomain)', 'config');
    }
    return jazzhr(ctx, company);
  },
  testConnection(ctx) {
    return testRead('JazzHR', () => jazzhr(ctx, ctx.info.board?.boardKey ?? 'test'));
  },
};

// ── Oracle Recruiting Cloud (D30: listed by default) ─────────────────────

/** Rows a list page asks for. */
const ORACLE_PAGE = 100;
/** Oracle serves at most this many rows of a list: offset 10,000 answers with none. */
const ORACLE_ROWS_MAX = 10_000;
/**
 * Detail requests one run may make. Every Oracle host shares one request a
 * second (http/pacing.ts), so about 17 minutes; new jobs past it are read by
 * the next runs.
 */
const ORACLE_DETAILS_PER_RUN = 1_000;
/** A closed job comes back only this long after closing (persist/lifecycle.ts). */
const ORACLE_REOPEN_WITHIN_MS = 30 * 86_400_000;
/** Records under review: their details are read at every run. */
const ORACLE_READ_EVERY_RUN = new Set<ExternalJobState>([
  ExternalJobState.QUARANTINED,
  ExternalJobState.HELD,
]);
/** Records the list alone keeps as seen on the days their details aren't read (keepListed). */
const ORACLE_KEPT_LISTED = new Set<ExternalJobState>([
  ExternalJobState.ACTIVE,
  ExternalJobState.HIDDEN_TEMP,
  ExternalJobState.STAGED,
  ExternalJobState.DUPLICATE,
  ExternalJobState.REJECTED,
]);
/** How far short of Oracle's own count a list may be and still be whole (jobs come and go mid-read). */
function oracleShortfallAllowed(total: number): number {
  return Math.max(10, Math.ceil(total * 0.01));
}

interface OracleHeld {
  state: ExternalJobState;
  /** Marked to be decided again (`reconsider`) */
  reprocess: boolean;
  closedAt: Date | null;
  published: boolean;
  /**
   * It holds another site's job (its address is not this board's): written
   * over by another board's run while ids were requisition numbers alone
   * (oracleJobKey). Its own job's details are read to put it right.
   */
  foreign: boolean;
}

/**
 * An Oracle job's id among all of the source's boards: its board's key and its
 * requisition number ("host|site|id"). A requisition number is unique only
 * within one employer's Oracle tenant, and every Oracle board shares one
 * source, so until 18 Nov 2026 two employers' jobs with the same number were
 * one record that each board's run wrote over. Williams-Sonoma's 13511
 * ("Product Engineer") and Jubilant's ("MIT Asst.GDM") swapped every hour; 959
 * records swapped that day, 773 live pages showed another employer's job, and
 * the older posting date closed them as too old. The site is in the key too:
 * a board owns its records outright, and a requisition an employer posts on
 * two of its sites is two records that the duplicate check pairs.
 */
export function oracleJobKey(boardKey: string, requisitionId: string): string {
  return `${boardKey}|${requisitionId}`;
}

/** The requisition number in a job key of this board (an id in any other form is returned as is). */
export function oracleRequisitionId(boardKey: string, externalId: string): string {
  const prefix = `${boardKey}|`;
  return externalId.startsWith(prefix) ? externalId.slice(prefix.length) : externalId;
}

/** Where a board's job pages live: every job it stores links under this. */
function oracleJobsAddress(boardKey: string): string {
  const [host, site] = boardKey.split('|');
  return `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/`.toLowerCase();
}

/** The board's records by requisition number; a connection test without a board holds none. */
async function heldOracleJobs(
  ctx: FetchContext,
  boardKey: string
): Promise<Map<string, OracleHeld>> {
  const boardId = ctx.info.board?.id;
  if (!boardId) return new Map();
  const rows = await prisma.externalJobLink.findMany({
    where: { sourceId: ctx.info.sourceId, boardId },
    select: {
      externalId: true,
      state: true,
      contentHash: true,
      closedAt: true,
      jobPostId: true,
      applyUrl: true,
    },
  });
  const address = oracleJobsAddress(boardKey);
  return new Map(
    rows.map((r) => [
      oracleRequisitionId(boardKey, r.externalId),
      {
        state: r.state,
        reprocess: r.contentHash === 'reprocess',
        closedAt: r.closedAt,
        published: Boolean(r.jobPostId),
        foreign: Boolean(r.applyUrl) && !r.applyUrl.toLowerCase().startsWith(address),
      },
    ])
  );
}

/**
 * A board's jobs. The list is read newest first (Oracle's own order mixes 2023
 * postings into its first pages) to its real end: an empty page, Oracle's own
 * count, or the 10,000 rows it serves. Never to the first short page: Oracle
 * answers 99 rows mid-list now and then, and runs that stopped there read
 * 1,699 of Kotak's 12,130 jobs and 2,099 of JPMorgan's 6,893, closing every
 * job past that point as missing (1,644 still open on 17 Nov 2026). A list
 * that falls short of Oracle's count is partial, so nothing closes as missing.
 *
 * The list says where a job is, so only India's jobs get a detail request
 * (the pipeline drops the rest). A job we hold gets one once a week, on a day
 * of its own, or while it is under review or due to be decided again; on the
 * other days its place on the list is its sighting (RawJob.listedOnly).
 * Reading every India job's details at every run came to 1,700 requests a run
 * for Kotak alone, six times that for its 10,000 readable jobs. A closed job
 * still listed is read so it can come back, a share of the live jobs a run.
 * `maxPages` bounds a connection test.
 */
async function* oracle(
  ctx: FetchContext,
  boardKey: string,
  maxPages = Infinity
): AsyncIterable<RawJob> {
  const [host, site] = boardKey.split('|');
  if (!host || !site) throw new FetchError('An Oracle board is "{host}|{site}"', 'config');
  const api = `https://${host}/hcmRestApi/resources/latest`;

  const listed: Array<{ id: string; req: Obj }> = [];
  const ids = new Set<string>();
  let total: number | null = null;
  let reachedEnd = false;
  let pages = 0;
  for (let offset = 0; offset < ORACLE_ROWS_MAX && pages < maxPages; offset += ORACLE_PAGE) {
    const finder = `findReqs;siteNumber=${site},limit=${ORACLE_PAGE},offset=${offset},sortBy=POSTING_DATES_DESC`;
    const { res, data } = await ctx.http.getJson<unknown>(
      `${api}/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=${encodeURIComponent(finder)}`,
      { maxBytes: 20 * 1024 * 1024, ratePerMinute: ctx.ratePerMinute }
    );
    ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
    if (res.outcome !== 'ok') failFrom(res, `Oracle ${host}`);
    pages++;
    const first = obj(arr(obj(data).items)[0]);
    total ??= num(first.TotalJobsCount);
    const list = arr(first.requisitionList);
    if (list.length === 0) {
      reachedEnd = true;
      break;
    }
    for (const r of list) {
      const req = obj(r);
      const id = str(req.Id);
      if (!id || ids.has(id)) continue;
      ids.add(id);
      listed.push({ id, req });
    }
    if (total !== null && offset + ORACLE_PAGE >= total) {
      reachedEnd = true;
      break;
    }
  }
  if (
    maxPages === Infinity &&
    (!reachedEnd || (total !== null && ids.size < total - oracleShortfallAllowed(total)))
  ) {
    const why =
      total === null
        ? `Oracle listed ${ids.size} jobs, as many as it serves, and its list goes on, so none closes for being missing`
        : `Oracle listed ${ids.size} of the ${total} jobs it counts` +
          `${total > ORACLE_ROWS_MAX ? ` (it serves the newest ${ORACLE_ROWS_MAX})` : ''},` +
          ' so none closes for being missing';
    ctx.log(why);
    ctx.partialListing?.(why);
  }

  const employer = ctx.info.board?.displayName ?? host;
  /** The requisition's places; with its details, the branch or office it names (oracle-workplace.ts). */
  const locationsOf = (req: Obj, detail?: Obj): RawLocation[] => [
    {
      text: str(req.PrimaryLocation),
      country: str(req.PrimaryLocationCountry),
      ...(detail ? (oracleWorkplace(detail, str(req.PrimaryLocation)) ?? {}) : {}),
    },
    ...arr(req.secondaryLocations).map((l) => ({
      text: str(obj(l).Name),
      country: str(obj(l).CountryCode),
    })),
  ];
  const item = (id: string, req: Obj, d: Obj, listedOnly = false): RawJob => {
    const url = `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${id}`;
    return {
      // The requisition number alone is shared with other employers' tenants
      externalId: oracleJobKey(boardKey, id),
      formerExternalId: id,
      raw: { requisition: req, detail: d },
      fields: {
        title: str(req.Title),
        companyName: employer,
        description: [
          str(d.ExternalDescriptionStr),
          str(d.ExternalResponsibilitiesStr),
          str(d.ExternalQualificationsStr),
        ]
          .filter(Boolean)
          .join('\n'),
        descriptionIsHtml: true,
        locations: locationsOf(req, d),
        workplaceType: str(req.WorkplaceType),
        employmentType: str(d.JobSchedule) ?? str(req.JobSchedule),
        postedAt: str(req.PostedDate),
        applyUrl: url,
        sourceUrl: url,
      },
      ...(listedOnly ? { listedOnly: true } : {}),
    };
  };
  /** The job's details, or null when Oracle didn't give them (never stored over what we hold). */
  const details = async (id: string): Promise<Obj | null> => {
    const { res, data } = await ctx.http.getJson<unknown>(
      `${api}/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=${encodeURIComponent(`ById;Id="${id}",siteNumber=${site}`)}`,
      { maxBytes: 5 * 1024 * 1024, ratePerMinute: ctx.ratePerMinute }
    );
    ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
    if (res.outcome !== 'ok') return null;
    const d = arr(obj(data).items)[0];
    return d && typeof d === 'object' ? obj(d) : null;
  };

  const held = await heldOracleJobs(ctx, boardKey);
  const now = Date.now();
  const today = istDayNumber(now);
  // Held jobs whose weekly read was done today: a board runs many times a day
  const readTodayKey = `ingest:oracle:read:${host}:${site}:${today}`;
  const readToday = new Set<string>(
    held.size ? await redis.smembers(readTodayKey).catch(() => [] as string[]) : []
  );
  let live = 0;
  for (const h of held.values()) {
    if (h.state === ExternalJobState.ACTIVE || h.state === ExternalJobState.HIDDEN_TEMP) live++;
  }

  // Jobs due a detail request, in the order the run's requests go to them
  const foreign: typeof listed = [];
  const reopen: typeof listed = [];
  const review: typeof listed = [];
  const weekly: typeof listed = [];
  const fresh: typeof listed = [];
  for (const entry of listed) {
    const { id, req } = entry;
    if (!locationsInIndia(locationsOf(req))) {
      yield item(id, req, {});
      continue;
    }
    const h = held.get(id);
    if (!h) fresh.push(entry);
    else if (h.state === ExternalJobState.CLOSED) {
      // Never published: decided again as a new job is. Published: back if it closed lately.
      if (!h.published) fresh.push(entry);
      else if (h.closedAt && now - h.closedAt.getTime() <= ORACLE_REOPEN_WITHIN_MS) {
        reopen.push(entry);
      }
    } else if (ORACLE_READ_EVERY_RUN.has(h.state) || h.reprocess) review.push(entry);
    else if (h.foreign) {
      // Showing another site's job: a live one is put right within the run's
      // share of changes, any other at once
      if (h.state === ExternalJobState.ACTIVE || h.state === ExternalJobState.HIDDEN_TEMP) {
        foreign.push(entry);
      } else if (ORACLE_KEPT_LISTED.has(h.state)) review.push(entry);
    } else if (ORACLE_KEPT_LISTED.has(h.state)) {
      if (weeklyReadDay(id, today) && !readToday.has(id)) weekly.push(entry);
      else yield item(id, req, {}, true);
    }
    // A suppressed or purged record is left as it is
  }

  let left = ORACLE_DETAILS_PER_RUN;
  // Live jobs a run may change by reading them: each counts toward the run's
  // mass-change guard (runner/finalize.ts). A live job holding another site's
  // job goes first, then closed jobs read back so they can come back.
  let changesLeft = reopenBudget(live, ctx.info.massChangeSharePct);
  for (const { id, req } of foreign) {
    let d: Obj | null = null;
    if (left > 0 && changesLeft > 0) {
      left--;
      changesLeft--;
      d = await details(id);
    }
    // Not read this run: still listed, so still seen, and read at the next
    yield d ? item(id, req, d) : item(id, req, {}, true);
  }
  for (const { id, req } of reopen) {
    if (left <= 0 || changesLeft <= 0) break;
    left--;
    changesLeft--;
    const d = await details(id);
    if (d) yield item(id, req, d);
  }
  // A held job read this run, or still listed when the run's requests ran out
  async function* readHeld(entries: typeof listed, weeklyRead: boolean): AsyncIterable<RawJob> {
    for (const { id, req } of entries) {
      let d: Obj | null = null;
      if (left > 0) {
        left--;
        d = await details(id);
      }
      if (!d) {
        yield item(id, req, {}, true);
        continue;
      }
      yield item(id, req, d);
      if (weeklyRead) await redis.sadd(readTodayKey, id).catch(() => {});
    }
  }
  yield* readHeld(review, false);
  yield* readHeld(weekly, true);
  if (weekly.length) await redis.expire(readTodayKey, 2 * 86_400).catch(() => {});
  let waiting = 0;
  for (const { id, req } of fresh) {
    if (left <= 0) {
      waiting++;
      continue;
    }
    left--;
    const d = await details(id);
    if (d) yield item(id, req, d);
  }
  if (waiting > 0) {
    ctx.log(
      `Read the ${ORACLE_DETAILS_PER_RUN} job details a run may: ${waiting} new jobs wait for the next runs`
    );
  }
}

export const oracleConnector: SourceConnector = {
  kind: JobSourceKind.ORACLE_RECRUITING,
  mediums: [JobSourceMedium.JSON_API],
  label: 'Oracle Recruiting Cloud',
  available: true,
  configSchema: z.object({ testBoardKey: z.string().max(300).optional() }).passthrough(),
  multiBoard: true,
  readsJobByJob: true,
  capabilities: multiBoardCaps,
  fetch(ctx) {
    const board = ctx.info.board?.boardKey;
    if (!board) throw new FetchError('An Oracle run needs a board', 'config');
    return oracle(ctx, board);
  },
  testConnection(ctx) {
    const board = ctx.info.board?.boardKey ?? str(ctx.info.config.testBoardKey);
    if (!board) {
      return Promise.resolve({ ok: false, message: 'Give a board ("{host}|{site}") to test with' });
    }
    return testRead('Oracle Recruiting', () => oracle(ctx, board, 1));
  },
};

// ── Workday careers sites (D7: counsel's clearance; D30: listed by default) ─

/**
 * Job pages one run may read: at Workday's pace (a request every 10 seconds,
 * http/pacing.ts) about 80 minutes. A held job counted as listed costs no read.
 */
const WORKDAY_PAGES_PER_RUN = 500;
/**
 * A job's page is read when the job is new to us, then once a week, on a day of
 * its own (its id's hash), so a site's pages spread over the week. On the other
 * days its place in the sitemap is its sighting: a live job counts as listed
 * (RawJob.listedOnly), and any other record is left as it is. Reading every
 * India page at every daily run came to about 3,500 requests a day, and from
 * 16 Nov 2026 Workday answered every request with a challenge page.
 */
const WORKDAY_REREAD_EVERY_DAYS = 7;
/** Records whose job counts as listed on the days its page isn't read */
const WORKDAY_HELD_LIVE = new Set<ExternalJobState>([
  ExternalJobState.ACTIVE,
  ExternalJobState.HIDDEN_TEMP,
]);
/** Records still being decided (a cap, a review): their page is read at every run */
const WORKDAY_READ_EVERY_RUN = new Set<ExternalJobState>([
  ExternalJobState.STAGED,
  ExternalJobState.QUARANTINED,
  ExternalJobState.HELD,
]);
/** A page with no posting left is read again at the next run, not counted as listed. */
const WORKDAY_GONE_TTL_S = 8 * 86_400;
/** Far above any site seen (4,710 jobs in October 2026). */
const WORKDAY_URLS_MAX = 20_000;
/** Pages tried on an unclear place whose pages don't say where they are. */
const WORKDAY_PLACE_TRIES = 3;
/** What a page taught about a place is kept for its calendar month (see the key below). */
const WORKDAY_PLACES_TTL_S = 40 * 86_400;
/** Locations that name no single place, so one job says nothing about the next. */
const WORKDAY_NO_ONE_PLACE =
  /^(remote|virtual|hybrid|home|anywhere|global|worldwide|multiple|various|telecommute|work from home|wfh|flexible|field|\d+ locations?|locations?)\b/i;

interface WorkdayPage {
  url: string;
  /** The URL's location segment as words, or null when it has none */
  place: string | null;
  title: string;
  id: string | null;
}

/** A Workday job whose address names no title. */
const WORKDAY_UNTITLED = 'Workday job';

/** Job URLs look like /job/{location}/{title}_{id}, and a few have no location. */
function workdayPage(url: string): WorkdayPage {
  const words = (segment: string): string => {
    let text = segment;
    try {
      text = decodeURIComponent(segment);
    } catch {
      // Not encoded after all: the raw segment reads well enough.
    }
    return text.replace(/[-_]+/g, ' ').trim();
  };
  const last = url.slice(url.lastIndexOf('/') + 1);
  const place = url.match(/\/job\/([^/]+)\/[^/]+$/)?.[1];
  return {
    url,
    place: place ? words(place) || null : null,
    title: words(last.replace(/_[A-Za-z0-9-]+$/, '')) || WORKDAY_UNTITLED,
    id: last.match(/_([A-Za-z0-9-]+)$/)?.[1] ?? null,
  };
}

/**
 * A Workday site's job URLs from its sitemap, at the address its board names
 * ({tenant}.{wdN}.myworkdayjobs.com) or where the site has moved.
 *
 * Workday moves careers sites to {tenant}.myworkdayjobs.com, and the old
 * address then answers every request with a server error that sends a browser
 * to Workday's maintenance page (NXP from 8 Nov 2026: six failed runs, then
 * its 31 jobs soft-hidden as a stale source). So when the old address fails
 * that way, with a server error or no answer at all, the new one is read
 * instead; the job URLs its sitemap lists are at the new address. When that
 * fails too, the run fails with the old address's error. A refusal (403, a
 * challenge, robots), a 404 or a limit of our own is never tried elsewhere.
 */
async function workdaySitemap(
  ctx: FetchContext,
  tenant: string,
  wd: string,
  site: string
): Promise<Array<{ url: string; lastmod: string | null }>> {
  const read = (host: string) =>
    sitemapUrls(ctx, [`https://${host}/${site}/siteMap.xml`], {
      domains: [host],
      max: WORKDAY_URLS_MAX,
    });
  const named = `${tenant}.${wd}.myworkdayjobs.com`;
  try {
    return await read(named);
  } catch (err) {
    const movedAway =
      err instanceof FetchError &&
      ((err.outcome === 'http_error' && err.status >= 500) || err.outcome === 'network_error');
    if (!movedAway) throw err;
    const moved = `${tenant}.myworkdayjobs.com`;
    let urls: Array<{ url: string; lastmod: string | null }>;
    try {
      urls = await read(moved);
    } catch (second) {
      throw isHeld(second) ? second : err;
    }
    ctx.log(
      `${named} answers with an error (the site has moved there when Workday says so): read ${moved} instead`
    );
    return urls;
  }
}

/** Whether a read page's job is in India, or null when the page doesn't say. */
function workdayPageInIndia(items: RawJob[]): boolean | null {
  const located = items.filter((i) => i.fields.locations?.some((l) => locationText(l)));
  if (located.length === 0) return null;
  return located.some((i) => locationsInIndia(i.fields.locations));
}

/** The day's number in India (days since 1970, IST): re-read days turn at midnight IST. */
function istDayNumber(at: number): number {
  return Math.floor((at + 330 * 60_000) / 86_400_000);
}

/**
 * Whether `day` is the day of the week a held job is read again (its page on
 * Workday, its details on Oracle): a day of its own, from its id's hash, so a
 * board's reads spread over the week.
 */
export function weeklyReadDay(id: string, day: number): boolean {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) + day) % WORKDAY_REREAD_EVERY_DAYS === 0;
}
export const workdayRereadDay = weeklyReadDay;

/** The board's records by job id; a connection test without a board holds none. */
async function heldWorkdayJobs(ctx: FetchContext): Promise<Map<string, ExternalJobState>> {
  const boardId = ctx.info.board?.id;
  if (!boardId) return new Map();
  const rows = await prisma.externalJobLink.findMany({
    where: { sourceId: ctx.info.sourceId, boardId },
    select: { externalId: true, state: true },
  });
  return new Map(rows.map((r) => [r.externalId, r.state]));
}

/** A read page's places, as kept for a job outside India that names no single place. */
function placesOf(items: RawJob[]): RawLocation[] {
  return items
    .flatMap((i) => i.fields.locations ?? [])
    .filter((l) => locationText(l))
    .slice(0, 5)
    .map((l) => ({
      text: l.text ?? null,
      city: l.city ?? null,
      region: l.region ?? null,
      country: l.country ?? null,
    }));
}

/** Places kept by placesOf, or null when what was kept can't be read back. */
function keptPlaces(raw: string | undefined): RawLocation[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const text = (v: unknown) => (typeof v === 'string' ? v : null);
    const places = parsed.map((p) => {
      const o = obj(p);
      return {
        text: text(o.text),
        city: text(o.city),
        region: text(o.region),
        country: text(o.country),
      };
    });
    // Kept because the page was outside India: anything else is read again
    return places.some((l) => locationText(l)) && !locationsInIndia(places) ? places : null;
  } catch {
    return null;
  }
}

async function* workday(ctx: FetchContext, boardKey: string): AsyncIterable<RawJob> {
  const [tenant, wd, site] = boardKey.split('|');
  if (!tenant || !wd || !site) {
    throw new FetchError('A Workday board is "{tenant}|{wdN}|{site}"', 'config');
  }
  // The board's own address names the site (the places cache below is keyed on it,
  // wherever the site has moved)
  const host = `${tenant}.${wd}.myworkdayjobs.com`;
  // Some sites list only their newest 100 jobs, so closures come from each job's
  // own page (liveness), never from absence. The list has no dates, but every
  // job's URL says where it is. All of Workday shares one request every 10
  // seconds, and most of a global employer's jobs aren't in India, so the URL
  // decides which pages are read: India's first, so a cap or an item limit never
  // costs them. A job we hold is read once a week (WORKDAY_REREAD_EVERY_DAYS).
  const sitemap = await workdaySitemap(ctx, tenant, wd, site);
  const inIndia: WorkdayPage[] = [];
  const unclearPlaces = new Map<string, WorkdayPage[]>();
  const noOnePlace: WorkdayPage[] = [];
  const elsewhere: WorkdayPage[] = [];
  for (const { url } of sitemap) {
    const page = workdayPage(url);
    const verdict = placeVerdict(page.place);
    if (verdict === 'india') {
      inIndia.push(page);
    } else if (verdict === 'elsewhere') {
      elsewhere.push(page);
    } else if (!page.place || WORKDAY_NO_ONE_PLACE.test(page.place)) {
      noOnePlace.push(page);
    } else {
      const group = unclearPlaces.get(page.place);
      if (group) group.push(page);
      else unclearPlaces.set(page.place, [page]);
    }
  }

  let pagesLeft = WORKDAY_PAGES_PER_RUN;
  const month = new Date().toISOString().slice(0, 7);
  const held = await heldWorkdayJobs(ctx);
  const today = istDayNumber(Date.now());
  // Pages whose last read found no posting: read at every run until one comes
  // back, never counted as listed (liveness closes the job meanwhile)
  const goneKey = `ingest:workday:gone:${host}:${site}`;
  const goneBefore = new Set(
    held.size ? Object.keys(await redis.hgetall(goneKey).catch(() => ({}))) : []
  );
  // The board names the employer: the page names a legal entity with an internal
  // code ("123 Cisco Systems (India) Private Limited"), a different one per country.
  const employer = (fromPage?: string | null) => ctx.info.board?.displayName ?? fromPage ?? tenant;
  const read = async (page: WorkdayPage): Promise<RawJob[]> => {
    pagesLeft--;
    const items = await readJobPage(ctx, page.url);
    if (items === 'gone') {
      if (page.id && held.has(page.id)) {
        await redis.hset(goneKey, page.id, String(today)).catch(() => {});
        await redis.expire(goneKey, WORKDAY_GONE_TTL_S).catch(() => {});
      }
      return [];
    }
    if (page.id && goneBefore.has(page.id)) await redis.hdel(goneKey, page.id).catch(() => {});
    for (const item of items) {
      item.externalId = page.id ?? item.externalId ?? page.url;
      item.fields.companyName = employer(item.fields.companyName);
      // Some sites (DaVita) leave the JobPosting's title empty: the job's
      // address carries it ("…/job/Gurugram/Data-Analyst_R123" is "Data Analyst").
      if (!item.fields.title?.trim() && page.title !== WORKDAY_UNTITLED) {
        item.fields.title = page.title;
      }
    }
    return items;
  };

  /**
   * A page that may be in India: read when the job is new to us, still being
   * decided, due its weekly read, or gone at its last read; otherwise a live job
   * counts as listed and any other record is left as it is. A held live job the
   * run has no read left for counts as listed too: it is still on the list.
   * `learn` sees what a read page held.
   */
  async function* take(
    page: WorkdayPage,
    learn?: (items: RawJob[]) => Promise<void>
  ): AsyncIterable<RawJob> {
    const state = page.id ? held.get(page.id) : undefined;
    const due =
      state === undefined ||
      WORKDAY_READ_EVERY_RUN.has(state) ||
      goneBefore.has(page.id!) ||
      weeklyReadDay(page.id!, today);
    if (due && pagesLeft > 0) {
      const items = await read(page);
      if (learn) await learn(items);
      yield* items;
    } else if (state !== undefined && WORKDAY_HELD_LIVE.has(state) && !goneBefore.has(page.id!)) {
      yield {
        externalId: page.id,
        raw: { url: page.url },
        fields: {
          title: page.title,
          companyName: employer(),
          applyUrl: page.url,
          sourceUrl: page.url,
        },
        listedOnly: true,
      };
    }
  }

  for (const page of inIndia) yield* take(page);
  // An unclear place ("Greenville", "Shanghai") is one place: a job or two says
  // where it is, and the other jobs there need no request of their own. The answer
  // lasts the month, so a place costs one read a month, and a site with more places
  // than a run may read gets through them over several runs.
  const placesKey = `ingest:workday:places:${month}:${host}:${site}`;
  const knownPlaces: Record<string, string> = await redis.hgetall(placesKey).catch(() => ({}));
  for (const [place, group] of unclearPlaces) {
    const known = knownPlaces[place];
    let inPlace: boolean | null = known ? known === 'india' : null;
    let next = 0;
    while (
      inPlace === null &&
      next < Math.min(group.length, WORKDAY_PLACE_TRIES) &&
      pagesLeft > 0
    ) {
      const items = await read(group[next++]!);
      inPlace = workdayPageInIndia(items);
      yield* items;
    }
    if (inPlace !== null && !known) {
      await redis.hset(placesKey, place, inPlace ? 'india' : 'elsewhere').catch(() => {});
      await redis.expire(placesKey, WORKDAY_PLACES_TTL_S).catch(() => {});
    }
    if (inPlace === false) {
      elsewhere.push(...group.slice(next));
    } else if (inPlace === true) {
      for (const page of group.slice(next)) yield* take(page);
    }
  }
  // A job that names no single place ("Remote", "3 Locations") is read once: when
  // its page puts it outside India, its places are kept for the month and it is
  // counted below with the others outside India, without a request. Read at every
  // run, these were most of the requests of big global sites (GE Vernova: about
  // 140 of its 470 reads a run, Nov 2026).
  const elsewhereKey = `ingest:workday:elsewhere:${month}:${host}:${site}`;
  const keptElsewhere: Record<string, string> = noOnePlace.length
    ? await redis.hgetall(elsewhereKey).catch(() => ({}))
    : {};
  const placedElsewhere: Array<{ page: WorkdayPage; places: RawLocation[] }> = [];
  for (const page of noOnePlace) {
    const places = page.id && !held.has(page.id) ? keptPlaces(keptElsewhere[page.id]) : null;
    if (places) {
      placedElsewhere.push({ page, places });
      continue;
    }
    yield* take(page, async (items) => {
      if (!page.id || held.has(page.id) || workdayPageInIndia(items) !== false) return;
      await redis.hset(elsewhereKey, page.id, JSON.stringify(placesOf(items))).catch(() => {});
      await redis.expire(elsewhereKey, WORKDAY_PLACES_TTL_S).catch(() => {});
    });
  }
  if (pagesLeft <= 0) {
    ctx.log(`Read the ${WORKDAY_PAGES_PER_RUN} pages a run may: the rest wait for the next run`);
  }
  for (const { page, places } of placedElsewhere) {
    yield {
      externalId: page.id ?? page.url,
      raw: { url: page.url },
      fields: {
        title: page.title,
        companyName: employer(),
        locations: places,
        applyUrl: page.url,
        sourceUrl: page.url,
      },
    };
  }
  // Counted as the site's jobs and dropped as outside India, without a request.
  for (const page of elsewhere) {
    yield {
      externalId: page.id ?? page.url,
      raw: { url: page.url },
      fields: {
        title: page.title,
        companyName: employer(),
        locations: [{ text: page.place }],
        applyUrl: page.url,
        sourceUrl: page.url,
      },
    };
  }
}

export const workdayConnector: SourceConnector = {
  kind: JobSourceKind.WORKDAY_SITEMAP,
  mediums: [JobSourceMedium.SITEMAP_JSONLD],
  label: 'Workday careers sites',
  available: true,
  configSchema: z
    .object({
      /** Counsel's clearance of the Workday site terms (D7), recorded before any run */
      counselClearanceRef: z.string().max(500).optional(),
      testBoardKey: z.string().max(200).optional(),
    })
    .passthrough(),
  multiBoard: true,
  readsJobByJob: true,
  // Some sites list only their newest 100, so it isn't a snapshot: absence never closes.
  capabilities: () => ({ ...multiBoardCaps(), snapshot: 'delta', expirySignal: 'explicit' }),
  fetch(ctx) {
    const board = ctx.info.board?.boardKey;
    if (!board) throw new FetchError('A Workday run needs a board', 'config');
    return workday(ctx, board);
  },
  testConnection(ctx) {
    const board = ctx.info.board?.boardKey ?? str(ctx.info.config.testBoardKey);
    if (!board) {
      return Promise.resolve({
        ok: false,
        message: 'Give a board ("{tenant}|{wdN}|{site}") to test with',
      });
    }
    return testRead('Workday', () => workday(ctx, board));
  },
};

// ── Adzuna and Jooble (R4: licence, query plans, snippets, tracking URLs) ─

const queryPlanSchema = z
  .array(
    z.object({ what: z.string().max(200).default(''), where: z.string().max(200).default('') })
  )
  .max(200);

async function* adzuna(ctx: FetchContext): AsyncIterable<RawJob> {
  const c = z
    .object({
      queries: queryPlanSchema.default([{ what: '', where: '' }]),
      maxDaysOld: z.number().int().min(1).max(60).default(7),
      pages: z.number().int().min(1).max(20).default(5),
    })
    .parse(ctx.info.config);
  const appId = ctx.info.credentials?.appId;
  const appKey = ctx.info.credentials?.appKey;
  if (!appId || !appKey) throw new FetchError('Adzuna needs its app id and key', 'config');
  for (const q of c.queries) {
    for (let page = 1; page <= c.pages; page++) {
      const url =
        `https://api.adzuna.com/v1/api/jobs/in/search/${page}?app_id=${encodeURIComponent(appId)}&app_key=${encodeURIComponent(appKey)}` +
        `&results_per_page=50&max_days_old=${c.maxDaysOld}&content-type=application/json` +
        (q.what ? `&what=${encodeURIComponent(q.what)}` : '') +
        (q.where ? `&where=${encodeURIComponent(q.where)}` : '');
      const { res, data } = await ctx.http.getJson<unknown>(url, {
        maxBytes: 10 * 1024 * 1024,
        ratePerMinute: ctx.ratePerMinute,
      });
      ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
      if (res.outcome !== 'ok') failFrom(res, 'Adzuna');
      const results = arr(obj(data).results);
      for (const r of results) {
        const job = obj(r);
        const id = str(job.id);
        if (!id) continue;
        yield {
          externalId: id,
          raw: job,
          fields: {
            title: str(job.title),
            companyName: str(obj(job.company).display_name),
            description: str(job.description),
            descriptionIsHtml: false,
            snippetOnly: true,
            locations: [{ text: str(obj(job.location).display_name), country: 'IN' }],
            employmentType: str(job.contract_time),
            category: str(obj(job.category).label),
            salaryMin: num(job.salary_min),
            salaryMax: num(job.salary_max),
            salaryPeriod: 'year',
            salaryCurrency: 'INR',
            salaryPredicted:
              str(job.salary_is_predicted) === '1' || bool(job.salary_is_predicted) === true,
            postedAt: str(job.created),
            applyUrl: str(job.redirect_url),
            sourceUrl: str(job.redirect_url),
            originalSource: str(obj(job.company).display_name),
          },
        };
      }
      if (results.length < 50) break;
    }
  }
}

async function* jooble(ctx: FetchContext): AsyncIterable<RawJob> {
  const c = z
    .object({
      queries: queryPlanSchema.default([{ what: '', where: 'India' }]),
      pages: z.number().int().min(1).max(20).default(5),
    })
    .parse(ctx.info.config);
  const key = ctx.info.credentials?.apiKey;
  if (!key) throw new FetchError('Jooble needs its API key', 'config');
  for (const q of c.queries) {
    for (let page = 1; page <= c.pages; page++) {
      const res = await ctx.http.request(`https://jooble.org/api/${encodeURIComponent(key)}`, {
        method: 'POST',
        accept: 'application/json',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          keywords: q.what,
          location: q.where || 'India',
          page: String(page),
        }),
        maxBytes: 10 * 1024 * 1024,
        ratePerMinute: ctx.ratePerMinute,
      });
      ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
      if (res.outcome !== 'ok') failFrom(res, 'Jooble');
      let data: unknown;
      try {
        data = JSON.parse(res.body);
      } catch {
        throw new FetchError('Jooble answered with something other than JSON', 'parse_error');
      }
      const jobs = arr(obj(data).jobs);
      for (const j of jobs) {
        const job = obj(j);
        const id = str(job.id);
        if (!id) continue;
        yield {
          externalId: id,
          raw: job,
          fields: {
            title: str(job.title),
            companyName: str(job.company),
            description: str(job.snippet),
            descriptionIsHtml: true,
            snippetOnly: true,
            locations: [{ text: str(job.location) }],
            employmentType: str(job.type),
            salaryText: str(job.salary),
            postedAt: str(job.updated),
            applyUrl: str(job.link),
            sourceUrl: str(job.link),
            originalSource: str(job.source),
          },
        };
      }
      if (jobs.length === 0) break;
    }
  }
}

const queryCaps = () => ({
  snapshot: 'query' as const,
  expirySignal: 'none' as const,
  fullDescription: false,
  multiBoard: false,
  clickUrlIsTracking: true,
});

export const adzunaConnector: SourceConnector = {
  kind: JobSourceKind.ADZUNA,
  mediums: [JobSourceMedium.JSON_API],
  label: 'Adzuna (licensed)',
  available: true,
  configSchema: z
    .object({
      queries: queryPlanSchema.optional(),
      maxDaysOld: z.number().int().optional(),
      pages: z.number().int().optional(),
    })
    .passthrough(),
  credentialFields: [
    { key: 'appId', label: 'Adzuna app id', secret: false },
    { key: 'appKey', label: 'Adzuna app key', secret: true },
  ],
  multiBoard: false,
  capabilities: queryCaps,
  fetch: adzuna,
  testConnection: (ctx) =>
    testRead('Adzuna', () =>
      adzuna({ ...ctx, info: { ...ctx.info, config: { ...ctx.info.config, pages: 1 } } })
    ),
};

export const joobleConnector: SourceConnector = {
  kind: JobSourceKind.JOOBLE,
  mediums: [JobSourceMedium.JSON_API],
  label: 'Jooble (with written permission)',
  available: true,
  configSchema: z
    .object({ queries: queryPlanSchema.optional(), pages: z.number().int().optional() })
    .passthrough(),
  credentialFields: [{ key: 'apiKey', label: 'Jooble API key', secret: true }],
  multiBoard: false,
  capabilities: queryCaps,
  fetch: jooble,
  testConnection: (ctx) =>
    testRead('Jooble', () =>
      jooble({ ...ctx, info: { ...ctx.info, config: { ...ctx.info.config, pages: 1 } } })
    ),
};
