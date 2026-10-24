import fs from 'fs';
import path from 'path';
import type { AtsKind } from '../../ingest/discovery/ats-fingerprints';
import type { FingerprintRecord } from './fingerprint';
import type { AggregatorCount, GovernmentCount } from './other-routes';
import type { BoardRecord } from './probes';
import type { SeedCompany } from './seeds';
import { WINDOW_DAYS, bump, topEntries, writeJson } from './store';
import type { WorkableCompany, WorkableFeedSummary } from './workable-feed';

/**
 * The census result: `summary.json` (machine-readable) and `REPORT.md`.
 * The go/no-go compares Phase 1's sources with the 5,000-job threshold (§4.7).
 */

export const GO_LIVE_THRESHOLD = 5000;

/**
 * Workable's last full feed read (6 Oct 2026, in the master scope), quoted
 * when a census can't complete its own.
 */
const WORKABLE_REFERENCE =
  'the full read of 6 Oct 2026 counted 3,103 India jobs from 284 companies, 1,129 posted within 60 days';

interface AtsRoute {
  route: string;
  phase: string;
  gate: string;
}

const ATS_ROUTES: Record<AtsKind, AtsRoute> = {
  WORKABLE: { route: 'R1', phase: '1', gate: 'Public careers API; notice and opt-out first' },
  LEVER: { route: 'R1', phase: '1', gate: 'Public careers API; notice and opt-out first' },
  ASHBY: { route: 'R1', phase: '1', gate: 'Public careers API; notice and opt-out first' },
  SMARTRECRUITERS: {
    route: 'R1→R2',
    phase: '—',
    gate: 'API robots.txt admits only LinkedInBot: partner programme needed',
  },
  GREENHOUSE: { route: 'R1', phase: '2', gate: 'Ask Greenhouse first (§4.5)' },
  WORKDAY: {
    route: 'R1',
    phase: '3',
    gate: 'Sitemap + JSON-LD only, employer consent and counsel (D7)',
  },
  PERSONIO: { route: 'R6', phase: '2', gate: 'D20: R1 restrictions' },
  BREEZY: { route: 'R6', phase: '2', gate: 'D20: R1 restrictions' },
  BAMBOOHR: { route: 'R6', phase: '2', gate: 'D20: R1 restrictions' },
  TEAMTAILOR: { route: 'R6', phase: '2', gate: 'D20: R1 restrictions' },
  ORACLE_RECRUITING: { route: 'R6', phase: '3', gate: 'Consent only (D22)' },
  RECRUITEE: { route: 'R6', phase: '3', gate: 'Employer key via Connect your ATS (D23)' },
  JAZZHR: { route: 'R6', phase: '3', gate: 'Employer key via Connect your ATS (D23)' },
  ICIMS: { route: 'R2', phase: '3', gate: 'Partner feed (iCIMS programme) or employer feed' },
  SUCCESSFACTORS: { route: 'R2', phase: '3', gate: 'Per-employer careers-site feed' },
  TALEO: { route: 'R2', phase: '—', gate: 'Employer feed or consent' },
  ZOHO_RECRUIT: { route: 'R2', phase: '3', gate: 'Per-employer "job board" XML' },
  DARWINBOX: { route: '—', phase: '—', gate: 'Business development (§9.5)' },
  KEKA: { route: '—', phase: '—', gate: 'Business development; JSON-LD with consent (§9.5)' },
  FRESHTEAM: { route: 'R2', phase: '—', gate: 'Employer consent' },
  JOBVITE: { route: 'R2', phase: '—', gate: 'Employer consent' },
};

interface SourceRow {
  ats: AtsKind;
  route: string;
  phase: string;
  gate: string;
  boardsChecked: number;
  boardsFound: number;
  boardsWithIndia: number;
  indiaJobs: number;
  india45d: number;
  indiaUndated: number;
  robotsBlocked: number;
  errors: number;
  employersSeen: number;
  topEmployers: Array<{ name: string; india45d: number; indiaJobs: number }>;
  cities: Array<[string, number]>;
}

export interface CensusInputs {
  outDir: string;
  startedAt: string;
  finishedAt: string;
  workable?: WorkableFeedSummary;
  workableCompanies: WorkableCompany[];
  boards: BoardRecord[];
  links: Array<{ key: string; via: string; company?: string }>;
  fingerprints: FingerprintRecord[];
  seeds: SeedCompany[];
  government?: GovernmentCount;
  aggregators: AggregatorCount[];
  http: Record<string, unknown>;
  nameProbe: { attempted: number; found: number; errors: number; robots?: number };
}

function sourceRows(inputs: CensusInputs): SourceRow[] {
  const byAts = new Map<AtsKind, BoardRecord[]>();
  for (const b of inputs.boards) {
    const list = byAts.get(b.ats) ?? [];
    list.push(b);
    byAts.set(b.ats, list);
  }
  const employersByAts = new Map<AtsKind, Set<string>>();
  for (const fp of inputs.fingerprints) {
    for (const ref of fp.ats) {
      const set = employersByAts.get(ref.ats) ?? new Set<string>();
      set.add(fp.key);
      employersByAts.set(ref.ats, set);
    }
  }
  const companiesByKey = new Map<string, Set<string>>();
  for (const link of inputs.links) {
    if (!link.company) continue;
    const set = companiesByKey.get(link.key) ?? new Set<string>();
    set.add(link.company);
    companiesByKey.set(link.key, set);
  }

  const rows: SourceRow[] = [];
  for (const ats of Object.keys(ATS_ROUTES) as AtsKind[]) {
    const list = byAts.get(ats) ?? [];
    const meta = ATS_ROUTES[ats];
    const cities: Record<string, number> = {};
    let indiaJobs = 0;
    let india45d = 0;
    let indiaUndated = 0;
    const found = list.filter((b) => b.status === 'found');
    for (const b of found) {
      indiaJobs += b.indiaJobs ?? 0;
      india45d += b.india45d ?? 0;
      indiaUndated += b.indiaUndated ?? 0;
      for (const [city, n] of Object.entries(b.cities ?? {})) bump(cities, city, n);
    }
    const nameOf = (b: BoardRecord) =>
      b.companyName ?? [...(companiesByKey.get(b.key) ?? [])][0] ?? b.board;
    rows.push({
      ats,
      ...meta,
      boardsChecked: list.length,
      boardsFound: found.length,
      boardsWithIndia: found.filter((b) => (b.indiaJobs ?? 0) > 0).length,
      indiaJobs,
      india45d,
      indiaUndated,
      robotsBlocked: list.filter((b) => b.status === 'robots').length,
      errors: list.filter((b) => b.status === 'error' || b.status === 'challenge').length,
      employersSeen: employersByAts.get(ats)?.size ?? 0,
      topEmployers: found
        .filter((b) => (b.indiaJobs ?? 0) > 0)
        .sort(
          (a, b) => (b.india45d ?? 0) - (a.india45d ?? 0) || (b.indiaJobs ?? 0) - (a.indiaJobs ?? 0)
        )
        .slice(0, 15)
        .map((b) => ({ name: nameOf(b), india45d: b.india45d ?? 0, indiaJobs: b.indiaJobs ?? 0 })),
      cities: topEntries(cities, 12),
    });
  }

  // Workable's numbers come from the global feed (complete for every account).
  // A feed read that didn't finish counts for nothing: the feed runs oldest
  // first, so a partial read holds old jobs and would understate Workable.
  const wk = rows.find((r) => r.ats === 'WORKABLE')!;
  if (!inputs.workable || inputs.workable.error) {
    Object.assign(wk, {
      boardsChecked: 0,
      boardsFound: 0,
      boardsWithIndia: 0,
      indiaJobs: 0,
      india45d: 0,
      indiaUndated: 0,
      cities: [],
      topEmployers: [],
      gate: `${wk.gate}. Not re-measured: the feed read did not complete (${WORKABLE_REFERENCE})`,
    });
  } else {
    wk.boardsChecked = inputs.workable.companies;
    wk.boardsFound = inputs.workable.companies;
    wk.boardsWithIndia = inputs.workable.companies;
    wk.indiaJobs = inputs.workable.indiaJobs;
    wk.india45d = inputs.workable.india45d;
    wk.indiaUndated = inputs.workable.indiaUndated;
    wk.cities = inputs.workable.topCities.slice(0, 12);
    wk.topEmployers = inputs.workableCompanies
      .slice(0, 15)
      .map((c) => ({ name: c.name, india45d: c.india45d, indiaJobs: c.indiaJobs }));
  }
  return rows;
}

function fingerprintStats(inputs: CensusInputs) {
  const status: Record<string, number> = {};
  const unreachableCauses: Record<string, number> = {};
  const atsIndia: Record<string, number> = {};
  const atsGlobal: Record<string, number> = {};
  const boards: Record<string, number> = {};
  let withAts = 0;
  let jsonLdSites = 0;
  let jsonLdPostings = 0;
  let jsonLdIndia = 0;
  let jsonLdIndia45d = 0;
  let noCareersFound = 0;
  for (const fp of inputs.fingerprints) {
    bump(status, fp.status);
    if (fp.status === 'unreachable') {
      bump(
        unreachableCauses,
        fp.errorCode ?? (fp.error?.includes('robots.txt') ? 'robots.txt 5xx' : 'other')
      );
    }
    if (fp.ats.length > 0) withAts++;
    for (const ats of new Set(fp.ats.map((r) => r.ats))) {
      bump(fp.scope === 'INDIA' ? atsIndia : atsGlobal, ats);
    }
    for (const board of fp.jobBoards) bump(boards, board);
    if (fp.jsonLd.postings > 0) jsonLdSites++;
    jsonLdPostings += fp.jsonLd.postings;
    jsonLdIndia += fp.jsonLd.india;
    jsonLdIndia45d += fp.jsonLd.india45d;
    if (fp.status === 'ok' && fp.careersUrls.length === 0 && fp.ats.length === 0) noCareersFound++;
  }
  return {
    companies: inputs.fingerprints.length,
    status,
    unreachableCauses: topEntries(unreachableCauses, 12),
    withAts,
    noCareersFound,
    atsAmongIndianEmployers: topEntries(atsIndia, 30),
    atsAmongGlobalEmployers: topEntries(atsGlobal, 30),
    jobBoardLinks: topEntries(boards, 20),
    jsonLd: {
      sites: jsonLdSites,
      postings: jsonLdPostings,
      india: jsonLdIndia,
      india45d: jsonLdIndia45d,
    },
  };
}

function seedStats(seeds: SeedCompany[]) {
  const bySource: Record<string, number> = {};
  const misses: Record<string, number> = {};
  for (const s of seeds) {
    for (const src of s.sources) {
      bump(bySource, src.startsWith('wikipedia:') ? 'wikipedia lists' : src);
    }
    if (s.websiteMiss) bump(misses, s.websiteMiss);
  }
  return {
    companies: seeds.length,
    india: seeds.filter((s) => s.scope === 'INDIA').length,
    global: seeds.filter((s) => s.scope === 'GLOBAL').length,
    withWebsite: seeds.filter((s) => s.website).length,
    bySource,
    websiteMisses: misses,
  };
}

function fmt(n: number | undefined): string {
  return (n ?? 0).toLocaleString('en-IN');
}

export function writeReport(inputs: CensusInputs): void {
  const rows = sourceRows(inputs);
  const fp = fingerprintStats(inputs);
  const seeds = seedStats(inputs.seeds);
  const row = (ats: AtsKind) => rows.find((r) => r.ats === ats)!;
  const phase1 = (['WORKABLE', 'LEVER', 'ASHBY'] as AtsKind[]).reduce(
    (n, a) => n + row(a).india45d,
    0
  );
  const phase1All = (['WORKABLE', 'LEVER', 'ASHBY'] as AtsKind[]).reduce(
    (n, a) => n + row(a).indiaJobs,
    0
  );
  const phase2 = (
    ['GREENHOUSE', 'PERSONIO', 'BREEZY', 'BAMBOOHR', 'TEAMTAILOR'] as AtsKind[]
  ).reduce((n, a) => n + row(a).india45d, 0);
  const workday = row('WORKDAY');
  const workableMissing = !inputs.workable || Boolean(inputs.workable.error);
  const verdict =
    (phase1 >= GO_LIVE_THRESHOLD
      ? `GO: Phase 1 sources reach ${fmt(phase1)} fresh India jobs, above the ${fmt(GO_LIVE_THRESHOLD)} threshold.`
      : `BELOW THRESHOLD: Phase 1 sources reach ${fmt(phase1)} fresh India jobs against ${fmt(GO_LIVE_THRESHOLD)}` +
        `${workableMissing ? ` without Workable (not re-measured; ${WORKABLE_REFERENCE})` : ''}. ` +
        `With Greenhouse and the R6 feeds (Phase 2) the total is ${fmt(phase1 + phase2)}.`) +
    ' On 22 Oct 2026 the owner removed the go-live threshold; the plan otherwise stands (scope §4.7).';

  const summary = {
    startedAt: inputs.startedAt,
    finishedAt: inputs.finishedAt,
    windowDays: WINDOW_DAYS,
    threshold: GO_LIVE_THRESHOLD,
    verdict,
    totals: {
      phase1India45d: phase1,
      phase1IndiaAll: phase1All,
      phase2Added45d: phase2,
      workdayIndiaUpdated45d: workday.india45d,
      jsonLdIndiaPostings: fp.jsonLd.india,
    },
    sources: rows,
    seeds,
    fingerprints: fp,
    nameProbe: inputs.nameProbe,
    government: inputs.government,
    aggregators: inputs.aggregators,
    workable: inputs.workable,
    http: inputs.http,
  };
  writeJson(path.join(inputs.outDir, 'summary.json'), summary);

  const lines: string[] = [];
  lines.push('# External jobs census (task 0.14)', '');
  lines.push(
    `Run from the owner's PC, ${inputs.startedAt.slice(0, 10)} to ${inputs.finishedAt.slice(0, 10)}. ` +
      `"Fresh" means first posted within ${WINDOW_DAYS} days (§4.0 \`maxAgeDays\`). ` +
      'Every request identified itself as `HireAddaBot/1.0 (+https://hireadda.in/bot)`, honoured robots.txt and was paced per host.',
    ''
  );
  lines.push('## Verdict', '', verdict, '');
  lines.push('## India jobs by source', '');
  lines.push(
    '| Source | Route | Phase | Boards checked | Boards found | With India jobs | India jobs | Fresh (≤45 d) | Undated | Employers seen on careers pages | Gate |'
  );
  lines.push('| --- | --- | --- | --: | --: | --: | --: | --: | --: | --: | --- |');
  for (const r of rows) {
    lines.push(
      `| ${r.ats} | ${r.route} | ${r.phase} | ${fmt(r.boardsChecked)} | ${fmt(r.boardsFound)} | ${fmt(r.boardsWithIndia)} | ${fmt(r.indiaJobs)} | ${fmt(r.india45d)} | ${fmt(r.indiaUndated)} | ${fmt(r.employersSeen)} | ${r.gate} |`
    );
  }
  lines.push('');
  const workdaySampled = inputs.boards.filter(
    (b) => b.ats === 'WORKDAY' && b.status === 'found' && (b.totalJobs ?? 0) >= 100
  ).length;
  lines.push(
    `Workday counts come from careers-site sitemaps, which list each site's newest 100 jobs and no dates ` +
      `(${fmt(workdaySampled)} of ${fmt(workday.boardsFound)} sites hit that limit): India jobs among recent postings, a lower bound, all "undated". ` +
      'Full Workday totals would need its CXS API, which D7 rules out; consenting employers can send a feed instead. ' +
      'Workable counts come from its global feed, which covers every account.',
    ''
  );
  for (const r of rows.filter((x) => x.topEmployers.length > 0)) {
    lines.push(`### ${r.ats}: top employers by fresh India jobs`, '');
    lines.push('| Employer | Fresh | All India |', '| --- | --: | --: |');
    for (const e of r.topEmployers) {
      lines.push(`| ${e.name} | ${fmt(e.india45d)} | ${fmt(e.indiaJobs)} |`);
    }
    if (r.cities.length > 0) {
      lines.push('', `Cities: ${r.cities.map(([c, n]) => `${c} ${fmt(n)}`).join(', ')}`);
    }
    lines.push('');
  }
  lines.push('## Seeds and careers pages', '');
  lines.push(
    `- Seed companies: ${fmt(seeds.companies)} (${fmt(seeds.india)} Indian, ${fmt(seeds.global)} global employers with India hiring), ${fmt(seeds.withWebsite)} with a known website.`
  );
  lines.push(
    `- Seed sources: ${Object.entries(seeds.bySource)
      .map(([k, v]) => `${k} ${fmt(v)}`)
      .join(', ')}.`
  );
  lines.push(
    `- Careers pages fingerprinted: ${fmt(fp.companies)}; outcomes ${Object.entries(fp.status)
      .map(([k, v]) => `${k} ${fmt(v)}`)
      .join(', ')}; ` +
      `${fmt(fp.withAts)} link to an ATS board; ${fmt(fp.noCareersFound)} had no careers link we could follow.`
  );
  if (fp.unreachableCauses.length > 0) {
    lines.push(
      `- Unreachable sites by cause: ${fp.unreachableCauses.map(([k, v]) => `${k} ${fmt(v)}`).join(', ')}. ` +
        'Certificate-chain errors are sites whose TLS chain browsers repair and Node does not; the census never turns verification off.'
    );
  }
  lines.push(
    `- ATS among Indian employers: ${fp.atsAmongIndianEmployers.map(([k, v]) => `${k} ${fmt(v)}`).join(', ') || 'none found'}.`
  );
  lines.push(
    `- ATS among global employers: ${fp.atsAmongGlobalEmployers.map(([k, v]) => `${k} ${fmt(v)}`).join(', ') || 'none found'}.`
  );
  lines.push(
    `- Job-board links on careers pages (never sources, rule L2): ${fp.jobBoardLinks.map(([k, v]) => `${k} ${fmt(v)}`).join(', ') || 'none'}.`
  );
  lines.push(
    `- schema.org JobPosting markup on careers pages (D21 crawler, consent-first): ${fmt(fp.jsonLd.sites)} sites, ${fmt(fp.jsonLd.postings)} postings, ${fmt(fp.jsonLd.india)} in India (${fmt(fp.jsonLd.india45d)} fresh).`
  );
  lines.push(
    `- Board-name guesses: ${fmt(inputs.nameProbe.attempted)} tried, ${fmt(inputs.nameProbe.found)} boards found, ` +
      `${fmt(inputs.nameProbe.robots ?? 0)} answered with a disallow-all robots.txt (no such board), ${fmt(inputs.nameProbe.errors)} errors.`,
    ''
  );
  lines.push('## Government notices (R5)', '');
  if (inputs.government?.status === 'ok') {
    lines.push(
      `Employment News "All Jobs": ${fmt(inputs.government.notices)} notices from ${fmt(inputs.government.organisations)} organisations, ${fmt(inputs.government.open)} still open. ` +
        'R5 is editorial (Phase 3): an allow-list of official sites with a change watcher, so this is a lower bound.',
      ''
    );
  } else {
    lines.push(`Not measured: ${inputs.government?.error ?? 'not run'}.`, '');
  }
  lines.push('## Aggregator feeds (R4)', '');
  for (const a of inputs.aggregators) {
    lines.push(
      `- ${a.partner}: ${a.status === 'ok' ? `${fmt(a.indiaJobs)} India jobs${a.india45d !== undefined ? ` (${fmt(a.india45d)} within 45 days)` : ''}` : a.status.replace('_', ' ')}${a.note ? ` — ${a.note}` : ''}`
    );
  }
  lines.push('', '## Partner routes (R2, R3)', '');
  lines.push(
    'Not measurable before the programmes and partners answer (§5.1, §6). The employer counts per ATS above size R2: every employer seen on iCIMS, SuccessFactors, Zoho Recruit, Taleo or SmartRecruiters is a "Connect your ATS" or partner-feed candidate.',
    ''
  );
  lines.push('## Requests', '');
  lines.push(
    '| Host group | Requests | OK | robots.txt refusals | Network errors | Stopped |',
    '| --- | --: | --: | --: | --: | --- |'
  );
  const httpRows = Object.entries(inputs.http as Record<string, Record<string, unknown>>)
    .sort((a, b) => Number(b[1].requests) - Number(a[1].requests))
    .slice(0, 40);
  for (const [host, s] of httpRows) {
    lines.push(
      `| ${host} | ${fmt(Number(s.requests))} | ${fmt(Number(s.ok))} | ${fmt(Number(s.robotsDisallowed))} | ${fmt(Number(s.networkErrors))} | ${s.stopped ? String(s.stopped) : ''} |`
    );
  }
  lines.push('');
  fs.writeFileSync(path.join(inputs.outDir, 'REPORT.md'), `${lines.join('\n')}\n`);
}
