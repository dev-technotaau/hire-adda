/**
 * External jobs census (task 0.14, §4.7 of external-jobs-free-routes-scope.md)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Measures how many India jobs every free route reaches, from public sources
 * only, politely (see http.ts), and writes the go/no-go against the 5,000-job
 * threshold. Stages, run side by side:
 *   - Workable's global feed (R1) → India jobs and account names;
 *   - seeds (NSE + Wikipedia lists) → websites → careers-page fingerprinting
 *     → the ATS boards they link to → board probes (R1, R6);
 *   - board-name guesses for every seed against the public APIs;
 *   - Employment News (R5) and aggregator APIs when keys are set (R4).
 *
 * Every result is appended to `<out>/data/*.jsonl` as it lands; a second run
 * picks up where the first stopped. `--report-only` rebuilds the report.
 *
 * Usage (from backend/):
 *   npx ts-node --transpile-only src/scripts/census/run.ts [--out ../external-jobs-census]
 *       [--concurrency 24] [--max-companies 6000] [--skip-name-probe] [--report-only]
 *       [--workable-file <downloaded workable.xml>] [--only-workable] [--skip-workable]
 *
 * The Workable feed (~860 MB) is best downloaded on its own first (curl with
 * the bot's User-Agent and `Accept-Encoding: identity`, one connection) and
 * passed with --workable-file: read while the census does everything else, it
 * slowed until the server cut it.
 */
import fs from 'fs';
import path from 'path';
import {
  atsReferenceKey,
  type AtsKind,
  type AtsReference,
} from '../../ingest/discovery/ats-fingerprints';
import { fingerprintCompany, type FingerprintRecord } from './fingerprint';
import { CensusHttp } from './http';
import { NAME_PROBES, slugVariants } from './names';
import {
  countAggregators,
  countEmploymentNews,
  type AggregatorCount,
  type GovernmentCount,
} from './other-routes';
import { probeBoard, type BoardRecord } from './probes';
import { writeReport } from './report';
import { collectSeedList, resolveWebsites, type SeedCompany } from './seeds';
import { JsonlStore, readJson, writeJson } from './store';
import { runWorkableFeed, type WorkableCompany, type WorkableFeedSummary } from './workable-feed';

interface Args {
  out: string;
  concurrency: number;
  maxCompanies?: number;
  skipNameProbe: boolean;
  skipWorkable: boolean;
  /** Parse this downloaded copy of the Workable feed instead of streaming it. */
  workableFile?: string;
  /** Run only the Workable stage (then rebuild the report). */
  onlyWorkable: boolean;
  reportOnly: boolean;
}

/** Add this run's per-host counters to an earlier run's (numbers summed, maps merged). */
function mergeStats(
  earlier: Record<string, Record<string, unknown>>,
  current: Record<string, Record<string, unknown>>
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = JSON.parse(JSON.stringify(earlier));
  for (const [host, stats] of Object.entries(current)) {
    const into = (out[host] ??= {});
    for (const [k, v] of Object.entries(stats)) {
      if (typeof v === 'number') into[k] = Number(into[k] ?? 0) + v;
      else if (v && typeof v === 'object') {
        const map = (into[k] ??= {}) as Record<string, number>;
        for (const [code, n] of Object.entries(v as Record<string, number>)) {
          map[code] = (map[code] ?? 0) + n;
        }
      } else into[k] = v;
    }
  }
  return out;
}

function parseArgs(argv: string[]): Args {
  const get = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    out: path.resolve(
      get('--out') ?? path.join(__dirname, '..', '..', '..', '..', 'external-jobs-census')
    ),
    concurrency: Number(get('--concurrency') ?? 24),
    maxCompanies: get('--max-companies') ? Number(get('--max-companies')) : undefined,
    skipNameProbe: argv.includes('--skip-name-probe'),
    skipWorkable: argv.includes('--skip-workable'),
    workableFile: get('--workable-file'),
    onlyWorkable: argv.includes('--only-workable'),
    reportOnly: argv.includes('--report-only'),
  };
}

/** A queue that runs `worker` on up to `concurrency` items at a time; `drain` waits for empty. */
class WorkQueue<T> {
  private items: T[] = [];
  private active = 0;
  private idle: Array<() => void> = [];
  constructor(
    private readonly concurrency: number,
    private readonly worker: (item: T) => Promise<void>,
    private readonly onError: (err: unknown) => void
  ) {}
  get size(): number {
    return this.items.length + this.active;
  }
  push(item: T): void {
    this.items.push(item);
    this.pump();
  }
  private pump(): void {
    while (this.active < this.concurrency && this.items.length > 0) {
      const item = this.items.shift() as T;
      this.active++;
      this.run(item).catch(this.onError);
    }
  }
  private async run(item: T): Promise<void> {
    try {
      await this.worker(item);
    } catch (err) {
      this.onError(err);
    } finally {
      this.active--;
      this.pump();
      if (this.size === 0) for (const resolve of this.idle.splice(0)) resolve();
    }
  }
  drain(): Promise<void> {
    return this.size === 0 ? Promise.resolve() : new Promise((resolve) => this.idle.push(resolve));
  }
}

const log = (msg: string) => console.info(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const dataDir = path.join(args.out, 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  // One clock for the whole census, kept across resumed runs.
  const stateFile = path.join(dataDir, 'state.json');
  const state = readJson<{ startedAt: string }>(stateFile) ?? {
    startedAt: new Date().toISOString(),
  };
  writeJson(stateFile, state);
  const now = new Date(state.startedAt);

  const boardsStore = new JsonlStore<BoardRecord>(path.join(dataDir, 'boards.jsonl'));
  const linksStore = new JsonlStore<{ key: string; via: string; company?: string }>(
    path.join(dataDir, 'board-links.jsonl')
  );
  const fpStore = new JsonlStore<FingerprintRecord>(path.join(dataDir, 'fingerprints.jsonl'));
  const missesFile = path.join(dataDir, 'name-probe-misses.txt');
  const nameStatsFile = path.join(dataDir, 'name-probe-stats.json');

  const boards = new Map(boardsStore.readAll().map((b) => [b.key, b]));
  // Sites found unreachable before failure causes were recorded get one more try.
  const fingerprinted = new Set(
    fpStore
      .readAll()
      .filter((f) => !(f.status === 'unreachable' && !f.errorCode))
      .map((f) => f.key)
  );
  const misses = new Set(
    fs.existsSync(missesFile) ? fs.readFileSync(missesFile, 'utf8').split('\n').filter(Boolean) : []
  );
  const nameStats = readJson<{ attempted: number; found: number; errors: number; robots: number }>(
    nameStatsFile
  ) ?? { attempted: 0, found: 0, errors: 0, robots: 0 };
  nameStats.robots ??= 0;
  const http = new CensusHttp(args.concurrency);
  const httpStatsFile = path.join(dataDir, 'http-stats.json');
  const earlierHttp = readJson<Record<string, Record<string, unknown>>>(httpStatsFile) ?? {};
  const httpStats = () =>
    mergeStats(earlierHttp, http.stats() as unknown as Record<string, Record<string, unknown>>);

  const report = (seeds: SeedCompany[]) => {
    writeJson(nameStatsFile, nameStats);
    writeReport({
      outDir: args.out,
      startedAt: state.startedAt,
      finishedAt: new Date().toISOString(),
      workable: readJson<WorkableFeedSummary>(path.join(dataDir, 'workable-summary.json')),
      workableCompanies:
        readJson<WorkableCompany[]>(path.join(dataDir, 'workable-companies.json')) ?? [],
      boards: [...new Map(boardsStore.readAll().map((b) => [b.key, b])).values()],
      links: linksStore.readAll(),
      // A site's latest result wins (retried sites appear twice).
      fingerprints: [...new Map(fpStore.readAll().map((f) => [f.key, f])).values()],
      seeds,
      government: readJson<GovernmentCount>(path.join(dataDir, 'government.json')),
      aggregators: readJson<AggregatorCount[]>(path.join(dataDir, 'aggregators.json')) ?? [],
      http: httpStats(),
      nameProbe: nameStats,
    });
  };

  if (args.reportOnly) {
    const seeds = new JsonlStore<SeedCompany>(path.join(dataDir, 'seed-companies.jsonl')).readAll();
    report(seeds);
    log(`report written to ${path.join(args.out, 'REPORT.md')}`);
    return;
  }
  // Counters survive an interrupted run: written with the merged totals on exit.
  process.on('SIGINT', () => {
    writeJson(httpStatsFile, httpStats());
    writeJson(nameStatsFile, nameStats);
    process.exit(130);
  });

  const onError = (err: unknown) =>
    log(`error: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);

  // ── Board probes ──
  const queued = new Set<string>();
  const probeQueue = new WorkQueue<BoardRecord>(
    48,
    async (record) => {
      const done = await probeBoard(http, record, now);
      boardsStore.append(done);
      boards.set(done.key, done);
    },
    onError
  );
  const enqueueBoard = (
    ref: Pick<AtsReference, 'ats' | 'board'>,
    via: string,
    company?: string
  ) => {
    const key = atsReferenceKey(ref);
    linksStore.append({ key, via, company });
    if (boards.has(key) || queued.has(key)) return;
    queued.add(key);
    probeQueue.push({
      key,
      ats: ref.ats,
      board: ref.board,
      via: [via],
      companies: company ? [company] : [],
      status: 'not_found',
    });
  };

  // ── Fingerprinting ──
  const fpQueue = new WorkQueue<SeedCompany>(
    16,
    async (company) => {
      if (!company.website || fingerprinted.has(company.key)) return;
      fingerprinted.add(company.key);
      const fp = await fingerprintCompany(http, company, now);
      fpStore.append(fp);
      for (const ref of fp.ats) enqueueBoard(ref, 'fingerprint', company.name);
    },
    onError
  );

  // ── Board-name guesses: one queue per ATS, so every API host stays busy ──
  const nameQueues = new Map<AtsKind, WorkQueue<{ board: string; company: string }>>();
  for (const { ats } of NAME_PROBES) {
    nameQueues.set(
      ats,
      new WorkQueue<{ board: string; company: string }>(
        4,
        async ({ board, company }) => {
          const key = atsReferenceKey({ ats, board });
          if (boards.has(key) || queued.has(key) || misses.has(key)) {
            if (boards.get(key)?.status === 'found') {
              linksStore.append({ key, via: 'name', company });
            }
            return;
          }
          queued.add(key);
          nameStats.attempted++;
          const done = await probeBoard(
            http,
            { key, ats, board, via: ['name'], companies: [company], status: 'not_found' },
            now
          );
          if (done.status === 'found') {
            nameStats.found++;
            boardsStore.append(done);
            boards.set(key, done);
            linksStore.append({ key, via: 'name', company });
          } else {
            // A guessed subdomain that doesn't exist often answers with a
            // disallow-all robots.txt (Personio) or no DNS: a miss, not an error.
            if (done.status === 'robots') nameStats.robots++;
            else if (done.status !== 'not_found') nameStats.errors++;
            misses.add(key);
            fs.appendFileSync(missesFile, `${key}\n`);
          }
        },
        onError
      )
    );
  }
  /** Indian employers get every variant the ATS allows; global ones the likeliest. */
  const queueNameGuesses = (company: SeedCompany) => {
    const variants = slugVariants(company.name);
    for (const { ats, variants: n } of NAME_PROBES) {
      for (const board of variants.slice(0, company.scope === 'INDIA' ? n : 1)) {
        nameQueues.get(ats)!.push({ board, company: company.name });
      }
    }
  };
  const nameQueueSize = () => [...nameQueues.values()].reduce((n, q) => n + q.size, 0);

  // Progress every minute.
  const ticker = setInterval(() => {
    const found = [...boards.values()].filter((b) => b.status === 'found');
    const india = found.reduce((n, b) => n + (b.india45d ?? 0), 0);
    log(
      `progress: fingerprint queue ${fpQueue.size}, name queue ${nameQueueSize()}, probe queue ${probeQueue.size}; ` +
        `${fingerprinted.size} sites fingerprinted, ${found.length} boards found, ${india} fresh India jobs on probed boards`
    );
    writeJson(httpStatsFile, httpStats());
    writeJson(nameStatsFile, nameStats);
  }, 60_000);

  // ── Stages ──
  const workable = (
    args.skipWorkable
      ? Promise.resolve(undefined)
      : runWorkableFeed(http, args.out, now, log, { feedFile: args.workableFile })
  )
    .then((summary) => {
      // Only a complete feed counts; its records replace any earlier ones.
      if (!summary || summary.error) return summary;
      const companies =
        readJson<WorkableCompany[]>(path.join(dataDir, 'workable-companies.json')) ?? [];
      for (const c of companies) {
        if (!c.account) continue;
        const key = atsReferenceKey({ ats: 'WORKABLE', board: c.account });
        linksStore.append({ key, via: 'workable-feed', company: c.name });
        const record: BoardRecord = {
          key,
          ats: 'WORKABLE' as AtsKind,
          board: c.account,
          via: ['workable-feed'],
          companies: [c.name],
          status: 'found',
          companyName: c.name,
          indiaJobs: c.indiaJobs,
          india45d: c.india45d,
          newestIndiaPostedAt: c.newestPostedAt,
          cities: c.cities,
        };
        boardsStore.append(record);
        boards.set(key, record);
      }
      return summary;
    })
    .catch(onError);
  if (args.onlyWorkable) {
    // Re-read the Workable feed (e.g. from a downloaded copy) and rebuild the report.
    await workable;
    clearInterval(ticker);
    writeJson(httpStatsFile, httpStats());
    report(new JsonlStore<SeedCompany>(path.join(dataDir, 'seed-companies.jsonl')).readAll());
    log(`Workable stage done — report at ${path.join(args.out, 'REPORT.md')}`);
    return;
  }
  const government = countEmploymentNews(http, now)
    .then((g) => writeJson(path.join(dataDir, 'government.json'), g))
    .catch(onError);
  const aggregators = countAggregators(http)
    .then((a) => writeJson(path.join(dataDir, 'aggregators.json'), a))
    .catch(onError);

  const seedList = await collectSeedList(http, args.out, { maxCompanies: args.maxCompanies }, log);
  const allSeeds = [...seedList.resolved, ...seedList.pending].sort(
    (a, b) => Number(a.scope !== 'INDIA') - Number(b.scope !== 'INDIA')
  );
  log(
    `seeds: ${allSeeds.length} companies (${seedList.pending.length} still need a website lookup)`
  );
  if (!args.skipNameProbe) for (const company of allSeeds) queueNameGuesses(company);
  for (const company of seedList.resolved) if (company.website) fpQueue.push(company);
  await resolveWebsites(http, args.out, seedList.pending, (company) => fpQueue.push(company), log);

  await Promise.all([workable, government, aggregators]);
  await fpQueue.drain();
  log('fingerprinting done; waiting for name guesses and board probes…');
  await Promise.all([...nameQueues.values()].map((q) => q.drain()));
  await probeQueue.drain();
  clearInterval(ticker);
  writeJson(httpStatsFile, httpStats());

  const seeds = new JsonlStore<SeedCompany>(path.join(dataDir, 'seed-companies.jsonl')).readAll();
  report(seeds);
  log(`census complete — report at ${path.join(args.out, 'REPORT.md')}`);
}

main().catch((err) => {
  console.error('census failed:', err);
  process.exit(1);
});
