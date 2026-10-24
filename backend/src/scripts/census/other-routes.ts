import * as cheerio from 'cheerio';
import type { CensusHttp } from './http';

/**
 * The routes the census can only partly measure
 * ═══════════════════════════════════════════════════════════════════════
 *
 * R5 (government notices, §8): Employment News's "All Jobs" listing, the
 * cross-check source the scope names. Counted, not copied: facts per notice
 * are entered by editors in Phase 3.
 *
 * R4 (aggregator feeds, §7): every partner needs a publisher agreement. Adzuna
 * and Jooble issue free API keys on sign-up; when `ADZUNA_APP_ID` /
 * `ADZUNA_APP_KEY` or `JOOBLE_API_KEY` are set, their India totals are read.
 * Without keys the route is reported as "needs an account".
 */

export interface GovernmentCount {
  source: string;
  status: 'ok' | 'error';
  notices: number;
  /** Notices whose last date is today or later. */
  open: number;
  organisations: number;
  sample: Array<{ organisation: string; post: string; lastDate: string }>;
  error?: string;
}

/** DD/MM/YYYY → Date at 23:59:59 IST, as the scope defines expiry for R5. */
function lastDateIst(value: string): Date | undefined {
  const m = value.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return undefined;
  const iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}T23:59:59+05:30`;
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d : undefined;
}

export async function countEmploymentNews(http: CensusHttp, now: Date): Promise<GovernmentCount> {
  const source = 'https://employmentnews.gov.in/NewEmp/AllJobs.aspx?k=All';
  const res = await http.fetch(source, { accept: 'text/html', maxBytes: 5 * 1024 * 1024 });
  if (res.outcome !== 'ok') {
    return {
      source,
      status: 'error',
      notices: 0,
      open: 0,
      organisations: 0,
      sample: [],
      error: res.error ?? `${res.outcome} ${res.status}`,
    };
  }
  const $ = cheerio.load(res.body);
  const rows = $('table tr')
    .toArray()
    .map((tr) =>
      $(tr)
        .find('td')
        .toArray()
        .map((td) => $(td).text().replace(/\s+/g, ' ').trim())
    )
    .filter((cells) => cells.length >= 5 && /\d{1,2}\/\d{1,2}\/\d{4}/.test(cells[4] ?? ''));
  const orgs = new Set(rows.map((c) => c[1]));
  const open = rows.filter((c) => {
    const d = lastDateIst(c[4] ?? '');
    return d !== undefined && d >= now;
  });
  return {
    source,
    status: 'ok',
    notices: rows.length,
    open: open.length,
    organisations: orgs.size,
    sample: rows
      .slice(0, 10)
      .map((c) => ({ organisation: c[1] ?? '', post: c[2] ?? '', lastDate: c[4] ?? '' })),
  };
}

export interface AggregatorCount {
  partner: string;
  status: 'ok' | 'needs_account' | 'error';
  indiaJobs?: number;
  india45d?: number;
  note?: string;
}

export async function countAggregators(http: CensusHttp): Promise<AggregatorCount[]> {
  const out: AggregatorCount[] = [];

  const adzunaId = process.env.ADZUNA_APP_ID;
  const adzunaKey = process.env.ADZUNA_APP_KEY;
  if (adzunaId && adzunaKey) {
    const q = (extra: string) =>
      `https://api.adzuna.com/v1/api/jobs/in/search/1?app_id=${encodeURIComponent(adzunaId)}&app_key=${encodeURIComponent(adzunaKey)}&results_per_page=1${extra}`;
    const all = await http.fetch(q(''), { accept: 'application/json' });
    const fresh = await http.fetch(q('&max_days_old=45'), { accept: 'application/json' });
    const count = (body: string) => {
      try {
        return Number((JSON.parse(body) as { count?: number }).count);
      } catch {
        return undefined;
      }
    };
    out.push(
      all.outcome === 'ok'
        ? {
            partner: 'Adzuna',
            status: 'ok',
            indiaJobs: count(all.body),
            india45d: count(fresh.body),
          }
        : { partner: 'Adzuna', status: 'error', note: all.error ?? `HTTP ${all.status}` }
    );
  } else {
    out.push({
      partner: 'Adzuna',
      status: 'needs_account',
      note: 'Free API key from developer.adzuna.com; snippet-only, licence needed to display (§7.2)',
    });
  }

  const joobleKey = process.env.JOOBLE_API_KEY;
  if (joobleKey) {
    const res = await http.fetch(`https://jooble.org/api/${encodeURIComponent(joobleKey)}`, {
      method: 'POST',
      accept: 'application/json',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keywords: '', location: 'India' }),
    });
    let total: number | undefined;
    try {
      total = Number((JSON.parse(res.body) as { totalCount?: number }).totalCount);
    } catch {
      total = undefined;
    }
    out.push(
      res.outcome === 'ok'
        ? { partner: 'Jooble', status: 'ok', indiaJobs: total }
        : { partner: 'Jooble', status: 'error', note: res.error ?? `HTTP ${res.status}` }
    );
  } else {
    out.push({
      partner: 'Jooble',
      status: 'needs_account',
      note: 'API key on request; written permission needed to display (§7.2)',
    });
  }

  for (const partner of [
    'Jobg8',
    'Talent.com',
    'Careerjet (XML publisher feed)',
    'WhatJobs',
    'Joveo',
  ]) {
    out.push({
      partner,
      status: 'needs_account',
      note: 'Publisher agreement first (§7.1); no public endpoint to count',
    });
  }
  return out;
}
