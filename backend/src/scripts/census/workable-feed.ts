import fs from 'fs';
import path from 'path';
import { SaxesParser } from 'saxes';
import { indiaHubOf, isIndiaJob } from '../../ingest/geo/india-location';
import type { CensusHttp } from './http';
import { JsonlStore, WINDOW_DAYS, ageDays, bump, readJson, topEntries, writeJson } from './store';

/**
 * R1 Workable: the global XML feed (§4.1).
 *
 * The feed (~860 MB, every Workable customer) is streamed once and only the
 * India jobs are kept; descriptions are skipped as they are read, so memory
 * stays flat. Each India company's Workable account name is then read from
 * one job URL's redirect (`/j/{code}` → `/{account}/j/{code}`), which is the
 * board key the per-account API (the live source) takes.
 */

export const WORKABLE_FEED_URL = 'https://www.workable.com/boards/workable.xml';

const KEPT_FIELDS = new Set([
  'title',
  'date',
  'referencenumber',
  'url',
  'company',
  'city',
  'state',
  'country',
  'remote',
  'jobtype',
  'category',
]);

export interface WorkableIndiaJob {
  ref: string;
  title: string;
  company: string;
  city: string;
  state: string;
  country: string;
  remote: boolean;
  postedAt: string | null;
  url: string;
  jobType?: string;
  category?: string;
}

export interface WorkableCompany {
  name: string;
  account?: string;
  indiaJobs: number;
  india45d: number;
  india60d: number;
  newestPostedAt?: string;
  oldestPostedAt?: string;
  cities: Record<string, number>;
  sampleUrl: string;
}

export interface WorkableFeedSummary {
  fetchedAt: string;
  feedBytes: number;
  /** What the server said it would send (Content-Length), when it said. */
  expectedBytes?: number;
  totalJobs: number;
  indiaJobs: number;
  india45d: number;
  india60d: number;
  indiaUndated: number;
  companies: number;
  companiesWithFresh: number;
  accountsResolved: number;
  topCities: Array<[string, number]>;
  error?: string;
}

export async function runWorkableFeed(
  http: CensusHttp,
  outDir: string,
  now: Date,
  log: (msg: string) => void,
  opts: {
    /**
     * A copy of the feed already downloaded to disk. Parsing while downloading
     * slowed the read enough (~30 KB/s next to the census's other work) for
     * the server to cut the connection; a plain download runs at ~300 KB/s.
     */
    feedFile?: string;
  } = {}
): Promise<WorkableFeedSummary> {
  const summaryFile = path.join(outDir, 'data', 'workable-summary.json');
  const cached = readJson<WorkableFeedSummary>(summaryFile);
  if (cached && !cached.error) {
    log(`workable: using the earlier run's results (${cached.indiaJobs} India jobs)`);
    return cached;
  }

  // A fresh read replaces any earlier (possibly partial) one.
  const jobsFile = path.join(outDir, 'data', 'workable-india-jobs.jsonl');
  fs.rmSync(jobsFile, { force: true });
  const jobsStore = new JsonlStore<WorkableIndiaJob>(jobsFile);
  const companies = new Map<string, WorkableCompany>();
  const summary: WorkableFeedSummary = {
    fetchedAt: now.toISOString(),
    feedBytes: 0,
    totalJobs: 0,
    indiaJobs: 0,
    india45d: 0,
    india60d: 0,
    indiaUndated: 0,
    companies: 0,
    companiesWithFresh: 0,
    accountsResolved: 0,
    topCities: [],
  };
  const cities: Record<string, number> = {};

  let chunks: AsyncIterable<Uint8Array>;
  if (opts.feedFile) {
    const stat = fs.statSync(opts.feedFile);
    log(
      `workable: reading the feed downloaded to ${opts.feedFile} (${(stat.size / 1e6).toFixed(0)} MB)…`
    );
    summary.fetchedAt = stat.mtime.toISOString();
    summary.expectedBytes = stat.size;
    chunks = fs.createReadStream(opts.feedFile);
  } else {
    log('workable: streaming the global feed…');
    const { response, outcome, error } = await http.stream(WORKABLE_FEED_URL);
    if (!response?.body) {
      summary.error = `${outcome}${error ? `: ${error}` : ''}`;
      writeJson(summaryFile, summary);
      return summary;
    }
    const expected = Number(response.headers.get('content-length'));
    if (Number.isFinite(expected) && expected > 0) summary.expectedBytes = expected;
    // Node's web ReadableStream is async-iterable; the DOM typings don't say so.
    chunks = response.body as unknown as AsyncIterable<Uint8Array>;
  }

  const parser = new SaxesParser();
  let job: Record<string, string> | null = null;
  let field: string | null = null;
  let text = '';
  let parseErrors = 0;
  let complete = false;

  parser.on('error', () => {
    parseErrors++;
  });
  parser.on('opentag', (tag) => {
    if (tag.name === 'job') {
      job = {};
      return;
    }
    if (job && KEPT_FIELDS.has(tag.name)) {
      field = tag.name;
      text = '';
    }
  });
  const onText = (t: string) => {
    if (field) text += t;
  };
  parser.on('text', onText);
  parser.on('cdata', onText);
  parser.on('closetag', (tag) => {
    if (tag.name === 'source') complete = true;
    if (tag.name === 'job' && job) {
      summary.totalJobs++;
      onJob(job);
      job = null;
      return;
    }
    if (job && field === tag.name) {
      job[field] = text.trim();
      field = null;
    }
  });

  const onJob = (j: Record<string, string>) => {
    const india = isIndiaJob({ countries: [j.country], texts: j.country ? [] : [j.city, j.state] });
    if (!india) return;
    const postedMs = j.date ? Date.parse(j.date) : NaN;
    const postedAt = Number.isFinite(postedMs) ? new Date(postedMs).toISOString() : null;
    const age = ageDays(postedAt, now);
    const record: WorkableIndiaJob = {
      ref: j.referencenumber ?? '',
      title: j.title ?? '',
      company: j.company ?? '',
      city: j.city ?? '',
      state: j.state ?? '',
      country: j.country ?? '',
      remote: j.remote === 'true',
      postedAt,
      url: j.url ?? '',
      jobType: j.jobtype || undefined,
      category: j.category || undefined,
    };
    jobsStore.append(record);

    summary.indiaJobs++;
    if (age === undefined) summary.indiaUndated++;
    if (age !== undefined && age <= WINDOW_DAYS) summary.india45d++;
    if (age !== undefined && age <= 60) summary.india60d++;
    const hub =
      indiaHubOf(`${record.city}, ${record.state}`) ??
      (record.remote ? 'Remote (India)' : record.city || undefined);
    bump(cities, hub);

    const key = record.company.toLowerCase();
    let company = companies.get(key);
    if (!company) {
      company = {
        name: record.company,
        indiaJobs: 0,
        india45d: 0,
        india60d: 0,
        cities: {},
        sampleUrl: record.url,
      };
      companies.set(key, company);
    }
    company.indiaJobs++;
    if (age !== undefined && age <= WINDOW_DAYS) company.india45d++;
    if (age !== undefined && age <= 60) company.india60d++;
    bump(company.cities, hub);
    if (postedAt) {
      if (!company.newestPostedAt || postedAt > company.newestPostedAt) {
        company.newestPostedAt = postedAt;
        company.sampleUrl = record.url || company.sampleUrl;
      }
      if (!company.oldestPostedAt || postedAt < company.oldestPostedAt) {
        company.oldestPostedAt = postedAt;
      }
    }
  };

  const decoder = new TextDecoder('utf-8');
  let lastLog = Date.now();
  try {
    for await (const value of chunks) {
      summary.feedBytes += value.byteLength;
      parser.write(decoder.decode(value, { stream: true }));
      if (Date.now() - lastLog > 30_000) {
        lastLog = Date.now();
        log(
          `workable: ${(summary.feedBytes / 1e6).toFixed(0)} MB read, ${summary.totalJobs} jobs, ${summary.indiaJobs} in India`
        );
      }
    }
    parser.write(decoder.decode());
    parser.close();
  } catch (err) {
    summary.error = `stream: ${err instanceof Error ? err.message : String(err)}`;
  }
  if (parseErrors > 0) log(`workable: ${parseErrors} XML parse errors skipped`);
  // A short read must never pass for the whole feed.
  if (!summary.error && summary.expectedBytes && summary.feedBytes !== summary.expectedBytes) {
    summary.error = `incomplete: ${summary.feedBytes} of ${summary.expectedBytes} bytes`;
  }
  if (!summary.error && !complete) summary.error = 'incomplete: the feed ended before </source>';
  if (summary.error) {
    log(`workable: feed read failed — ${summary.error}; a later run retries`);
    writeJson(summaryFile, summary);
    return summary;
  }

  // Account names, newest-posting companies first.
  const list = [...companies.values()].sort(
    (a, b) => b.india45d - a.india45d || b.indiaJobs - a.indiaJobs
  );
  log(
    `workable: ${summary.indiaJobs} India jobs from ${list.length} companies; resolving account names…`
  );
  for (const company of list) {
    if (!company.sampleUrl) continue;
    const res = await http.fetch(company.sampleUrl, { maxRedirects: 0, retries: 1 });
    const account = res.location?.match(/^\/([^/]+)\/j\//)?.[1];
    if (account) {
      company.account = account.toLowerCase();
      summary.accountsResolved++;
    }
  }

  summary.companies = list.length;
  summary.companiesWithFresh = list.filter((c) => c.india45d > 0).length;
  summary.topCities = topEntries(cities, 25);
  writeJson(path.join(outDir, 'data', 'workable-companies.json'), list);
  writeJson(summaryFile, summary);
  log(
    `workable: done — ${summary.indiaJobs} India jobs (${summary.india45d} posted within ${WINDOW_DAYS} days), ${summary.accountsResolved}/${list.length} accounts resolved`
  );
  return summary;
}
