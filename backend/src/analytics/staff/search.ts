/** Staff analytics, Search: what people look for, and what they don't find (the headlines of Search Insights). */
import { Prisma } from '@prisma/client';
import {
  notFoundQueries,
  topOpenedResults,
  topSearchQueries,
} from '../../services/search-events.service';
import { searchPatterns } from '../../services/search-patterns.service';
import { lineOf, plain, tileOf, type Block } from '../blocks';
import { inEither, measure, sumOf } from '../measure';
import { addedUp, placeOf } from '../names';
import type { Period } from '../period';
import { recordsBegan } from '../records';
import type { Part } from '../run';
import { placesOf } from '../employer/database';
import { KEEP, type StaffContext } from './context';

const can = (c: StaffContext) => c.can('analytics.search');
const link = { label: 'Open Search Insights', href: '/super-admin/search-insights' };

const SURFACES = {
  JOBS: 'Public job search',
  CANDIDATE_JOBS: 'Candidates’ job search',
  COMPANIES: 'Company search',
  CANDIDATES: 'CV database',
} as const;
type Surface = keyof typeof SURFACES;
const KEYS = Object.keys(SURFACES) as Surface[];

async function searches(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = inEither(Prisma.sql`e."createdAt"`, p);
  const s = await measure(
    [...KEYS, 'nothing', 'opened', 'worded'] as const,
    Prisma.sql`
      SELECT e."surface"::text AS "kind", e."createdAt" AS "at", e."searchId" AS "id"
      FROM "SearchEvent" e WHERE e."kind" = 'SEARCH' AND ${during}
      UNION ALL
      SELECT 'nothing', e."createdAt", e."searchId" FROM "SearchEvent" e
      WHERE e."kind" = 'SEARCH' AND e."resultCount" = 0 AND ${during}
      UNION ALL
      SELECT 'worded', e."createdAt", e."searchId" FROM "SearchEvent" e
      WHERE e."kind" = 'SEARCH' AND e."query" IS NOT NULL AND ${during}
      UNION ALL
      SELECT 'opened', e."createdAt", e."searchId" FROM "SearchEvent" e WHERE e."kind" = 'CLICK' AND ${during}`,
    p,
    { distinct: true, recordsSince: await recordsBegan('searches') }
  );
  const all = sumOf(...KEYS.map((k) => s[k]));
  const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);
  const before = (part: number | null, whole: number | null) =>
    part === null || whole === null ? null : share(part, whole);
  return [
    {
      kind: 'tiles',
      key: 'searches',
      title: 'Searches',
      wide: true,
      link,
      tiles: [
        tileOf('all', 'Searches', all, {
          help: 'Every results page shown, landing pages included. A search counts once, however many pages of it were read.',
        }),
        tileOf('worded', 'With words typed', s.worded),
        {
          key: 'nothing',
          label: 'Found nothing',
          value: share(s.nothing.now, all.now),
          before: before(s.nothing.before, all.before),
          unit: 'percent',
          good: 'down',
          note: `${s.nothing.now.toLocaleString('en-IN')} searches`,
        },
        {
          key: 'opened',
          label: 'Led to a result opened',
          value: share(s.opened.now, all.now),
          before: before(s.opened.before, all.before),
          unit: 'percent',
          good: 'up',
          note: `${s.opened.now.toLocaleString('en-IN')} searches`,
        },
        ...KEYS.map((k) => tileOf(k, SURFACES[k], s[k])),
      ],
    },
    {
      kind: 'trend',
      key: 'over',
      title: 'Searches over time',
      text: '“Found nothing” and “Led to a result” count every search, with words or without.',
      wide: true,
      series: [
        lineOf('worded', 'With words typed', s.worded),
        lineOf('nothing', 'Found nothing', s.nothing),
        lineOf('opened', 'Led to a result', s.opened),
      ],
      empty: { text: 'No search in this period.' },
    },
  ];
}

/** Searches by nobody we can tell apart are still somebody's: not known, never 0 */
const countable = (n: number): number | null => n || null;
const scopeOf = (p: Period, limit: number) => ({ from: p.from, to: p.to, surface: null, limit });

async function lists(_c: StaffContext, p: Period): Promise<Block[]> {
  const [top, nothing, opened] = await Promise.all([
    topSearchQueries(scopeOf(p, 10)),
    notFoundQueries(scopeOf(p, 10)),
    topOpenedResults(scopeOf(p, 10)),
  ]);
  return [
    {
      kind: 'table',
      key: 'top',
      title: 'Searched most',
      text: 'People: those who can be told apart. A dash: they declined analytics.',
      columns: [
        { key: 'search', label: 'Words' },
        { key: 'searches', label: 'Searches', unit: 'count' },
        { key: 'people', label: 'People', unit: 'count' },
        { key: 'results', label: 'Results', unit: 'count' },
        { key: 'opened', label: 'Opened one', unit: 'percent' },
      ],
      rows: top.map((r) => ({
        search: r.query,
        searches: r.searches,
        people: countable(r.people),
        results: r.avgResults,
        opened: r.clickRate === null ? null : r.clickRate * 100,
      })),
      empty: { text: 'No search with words in this period.' },
    },
    {
      kind: 'table',
      key: 'nothing',
      title: 'Searched, and not found',
      text: 'What people want and Hire Adda doesn’t have, or doesn’t understand.',
      columns: [
        { key: 'search', label: 'Search' },
        { key: 'searches', label: 'Searches', unit: 'count' },
        { key: 'people', label: 'People', unit: 'count' },
        { key: 'fixed', label: 'Corrected to' },
      ],
      rows: nothing.map((r) => ({
        search: [r.query, r.location && `in ${placesOf(r.location)}`].filter(Boolean).join(' '),
        searches: r.searches,
        people: countable(r.people),
        fixed: r.usualCorrection,
      })),
      empty: { text: 'Every search with words found something.' },
    },
    {
      kind: 'table',
      key: 'opened',
      title: 'Opened most from a search',
      wide: true,
      columns: [
        { key: 'what', label: 'Result' },
        { key: 'detail', label: 'Company or role' },
        { key: 'where', label: 'Search' },
        { key: 'clicks', label: 'Opened', unit: 'count' },
        { key: 'position', label: 'Usual place in the list', unit: 'count' },
      ],
      rows: opened.map((r) => ({
        what: r.label,
        href: r.href,
        detail: r.detail,
        where: SURFACES[r.surface as Surface] ?? plain(r.surface),
        clicks: r.clicks,
        position: r.avgPosition,
      })),
      empty: { text: 'No result was opened from a search in this period.' },
    },
  ];
}

async function patterns(_c: StaffContext, p: Period): Promise<Block[]> {
  const r = await searchPatterns(scopeOf(p, 10));
  const empty = { text: 'No search in this period.' };
  return [
    {
      kind: 'bars',
      key: 'places',
      title: 'Places searched for',
      valueName: 'Searches',
      // "Bengaluru" and "Bengaluru Urban District" are one place to people
      rows: addedUp(
        r.locations.map((x) => ({
          label: placeOf(placesOf(x.location) || x.location),
          value: x.searches,
        }))
      ).slice(0, 10),
      empty: { text: 'No search named a place in this period.' },
    },
    {
      kind: 'bars',
      key: 'filters',
      title: 'Filters used',
      valueName: 'Searches',
      rows: r.filters.slice(0, 10).map((x) => ({ label: plain(x.key), value: x.searches })),
      empty: { text: 'No search used a filter in this period.' },
    },
    {
      kind: 'columns',
      key: 'words',
      title: 'How many words they type',
      valueName: 'Searches',
      rows: r.words.map((x) => ({ label: x.bucket, value: x.searches })),
      empty,
    },
    {
      kind: 'columns',
      key: 'results',
      title: 'How many results they get',
      valueName: 'Searches',
      rows: r.results.map((x) => ({ label: x.bucket, value: x.searches })),
      empty,
    },
    {
      kind: 'hours',
      key: 'hours',
      title: 'When people search',
      text: 'By day and hour, India time.',
      valueName: 'Searches',
      wide: true,
      cells: r.hours.map((x) => ({ dow: x.dow, hour: x.hour, value: x.searches })),
      empty,
    },
  ];
}

export const SEARCH: Array<Part<StaffContext>> = [
  { key: 'searches', title: 'Searches', can, keep: KEEP.events, load: searches },
  { key: 'lists', title: 'What people search for', can, keep: KEEP.events, load: lists },
  { key: 'patterns', title: 'How people search', can, keep: KEEP.heavy, load: patterns },
];
