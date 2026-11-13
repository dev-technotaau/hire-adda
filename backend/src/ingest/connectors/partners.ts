import { z } from 'zod';
import { JobSourceKind, JobSourceMedium } from '@prisma/client';
import { redis } from '../../config/redis';
import type { RawJob } from '../types';
import { locationText, locationsInIndia, placeVerdict } from '../geo/india-location';
import { ashbyItem } from './ashby';
import { readXmlFeed } from './xml-feed';
import { AUTH_CREDENTIAL_FIELDS, authConfigSchema, authParts, withQuery } from '../mediums/auth';
import { fieldMapSchema, type FieldMap } from '../mediums/field-map';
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

async function* oracle(ctx: FetchContext, boardKey: string): AsyncIterable<RawJob> {
  const [host, site] = boardKey.split('|');
  if (!host || !site) throw new FetchError('An Oracle board is "{host}|{site}"', 'config');
  const api = `https://${host}/hcmRestApi/resources/latest`;
  for (let offset = 0; offset < 5_000; offset += 100) {
    const finder = `findReqs;siteNumber=${site},limit=100,offset=${offset}`;
    const { res, data } = await ctx.http.getJson<unknown>(
      `${api}/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=${encodeURIComponent(finder)}`,
      { maxBytes: 20 * 1024 * 1024, ratePerMinute: ctx.ratePerMinute }
    );
    ctx.observe({ bytes: res.bytes, status: res.status || res.outcome });
    if (res.outcome !== 'ok') failFrom(res, `Oracle ${host}`);
    const list = arr(obj(arr(obj(data).items)[0]).requisitionList);
    for (const r of list) {
      const req = obj(r);
      const id = str(req.Id);
      if (!id) continue;
      const locations = [
        { text: str(req.PrimaryLocation), country: str(req.PrimaryLocationCountry) },
        ...arr(req.secondaryLocations).map((l) => ({
          text: str(obj(l).Name),
          country: str(obj(l).CountryCode),
        })),
      ];
      // The list says where the job is, and the pipeline drops what isn't in
      // India, so only India's jobs get their own request. At 15 requests a
      // minute a global employer's 5,000 jobs took over 5 hours for nothing.
      let d = obj(null);
      if (locationsInIndia(locations)) {
        const detail = await ctx.http.getJson<unknown>(
          `${api}/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=${encodeURIComponent(`ById;Id="${id}",siteNumber=${site}`)}`,
          { maxBytes: 5 * 1024 * 1024, ratePerMinute: ctx.ratePerMinute }
        );
        ctx.observe({ bytes: detail.res.bytes, status: detail.res.status || detail.res.outcome });
        d = obj(arr(obj(detail.data).items)[0]);
      }
      const url = `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${id}`;
      yield {
        externalId: id,
        raw: { requisition: req, detail: d },
        fields: {
          title: str(req.Title),
          companyName: ctx.info.board?.displayName ?? host,
          description: [
            str(d.ExternalDescriptionStr),
            str(d.ExternalResponsibilitiesStr),
            str(d.ExternalQualificationsStr),
          ]
            .filter(Boolean)
            .join('\n'),
          descriptionIsHtml: true,
          locations,
          workplaceType: str(req.WorkplaceType),
          employmentType: str(d.JobSchedule) ?? str(req.JobSchedule),
          postedAt: str(req.PostedDate),
          applyUrl: url,
          sourceUrl: url,
        },
      };
    }
    if (list.length < 100) return;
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
    return testRead('Oracle Recruiting', () => oracle(ctx, board));
  },
};

// ── Workday careers sites (D7: counsel's clearance; D30: listed by default) ─

/** Job pages one run may read: at Workday's request every 3 seconds, about 50 minutes. */
const WORKDAY_PAGES_PER_RUN = 1_000;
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
    } catch {
      throw err;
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
  // job's URL says where it is. All of Workday shares one request every 3 seconds,
  // and most of a global employer's jobs aren't in India, so the URL decides which
  // pages are read: India's first, so a cap or an item limit never costs them.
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
  // The board names the employer: the page names a legal entity with an internal
  // code ("123 Cisco Systems (India) Private Limited"), a different one per country.
  const employer = (fromPage?: string | null) => ctx.info.board?.displayName ?? fromPage ?? tenant;
  const read = async (page: WorkdayPage): Promise<RawJob[]> => {
    pagesLeft--;
    const items = await readJobPage(ctx, page.url);
    if (items === 'gone') return [];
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

  for (const page of inIndia) {
    if (pagesLeft <= 0) break;
    yield* await read(page);
  }
  // An unclear place ("Greenville", "Shanghai") is one place: a job or two says
  // where it is, and the other jobs there need no request of their own. The answer
  // lasts the month, so a place costs one read a month, and a site with more places
  // than a run may read gets through them over several runs.
  const placesKey = `ingest:workday:places:${new Date().toISOString().slice(0, 7)}:${host}:${site}`;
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
      for (const page of group.slice(next)) {
        if (pagesLeft <= 0) break;
        yield* await read(page);
      }
    }
  }
  for (const page of noOnePlace) {
    if (pagesLeft <= 0) break;
    yield* await read(page);
  }
  if (pagesLeft <= 0) {
    ctx.log(`Read the ${WORKDAY_PAGES_PER_RUN} pages a run may: the rest wait for the next run`);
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
