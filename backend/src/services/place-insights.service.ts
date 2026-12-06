import { searchAs } from '../config/elasticsearch';
import { prisma } from '../config/prisma';
import { ELASTIC_INDICES } from '../constants';
import { pincodeDataVersion, placeModel, placeModelVersion } from './places/model';
import { resolvePlaceText } from './places/resolve';
import { villageCount } from './places/villages';
import type { SearchInsightsScope } from './search-events.service';
import { searchService } from './search.service';

/**
 * Search insights → Places (3 Dec 2026): how well the place search reads the
 * places it meets (services/places).
 *
 * - How precisely jobs, candidates and companies are placed: in a town or
 *   neighbourhood, a district, only a state, only "India", or nowhere.
 * - The addresses no place answers, most common first: new towns, spellings
 *   and office codes worth teaching it (data/india-districts-all.ts,
 *   data/indian-districts.ts, the hub spellings).
 * - What people typed in the location boxes over the period: what each was
 *   read as, and what was searched as words because no place answers it.
 *
 * Counts only, like the rest of search insights: never who.
 */

export interface PlaceCount {
  text: string;
  count: number;
}

export interface PlaceInsights {
  /** The indices file records under place ids yet (a deploy rebuilds them first) */
  indexed: { jobs: boolean; candidates: boolean; companies: boolean };
  /** Records by the most precise place they name (locate.ts placeScope) */
  precision: {
    jobs: Record<string, number>;
    candidates: Record<string, number>;
    companies: Record<string, number>;
  };
  /** Addresses no place answers (not remote, not abroad), most common first */
  unplaced: { jobs: PlaceCount[]; candidates: PlaceCount[]; companies: PlaceCount[] };
  /** Location box entries over the period */
  typed: {
    read: Array<PlaceCount & { place: string; level: string }>;
    unread: PlaceCount[];
  };
  /** The place data in use */
  data: { places: number; byLevel: Record<string, number>; version: string; pincodes: string };
}

const UNPLACED_LIMIT = 50;

/** One index's records by precision, and its commonest unplaced addresses */
async function indexInsights(
  index: string,
  opts: {
    base: Array<Record<string, unknown>>;
    idsField: string;
    textField: string;
  }
): Promise<{ precision: Record<string, number>; unplaced: PlaceCount[] }> {
  const res = await searchAs('Place insights').search({
    index,
    size: 0,
    query: { bool: { filter: opts.base } },
    aggs: {
      precision: { terms: { field: 'placeScope', size: 10, missing: 'none' } },
      unplaced: {
        filter: {
          bool: {
            filter: [{ term: { placeScope: 'none' } }],
            must_not: [{ terms: { [opts.idsField]: ['remote', 'abroad'] } }],
          },
        },
        aggs: { texts: { terms: { field: opts.textField, size: UNPLACED_LIMIT } } },
      },
    },
  });
  const aggs = res.aggregations ?? {};
  const precision: Record<string, number> = {};
  for (const b of (aggs.precision?.buckets ?? []) as Array<{ key: string; doc_count: number }>) {
    precision[b.key] = b.doc_count;
  }
  const unplaced = (
    (aggs.unplaced?.texts?.buckets ?? []) as Array<{ key: string; doc_count: number }>
  )
    .filter((b) => String(b.key).trim())
    .map((b) => ({ text: String(b.key), count: b.doc_count }));
  return { precision, unplaced };
}

/** The place search's insights for a period (the location boxes' entries) */
export async function placeInsights(scope: SearchInsightsScope): Promise<PlaceInsights> {
  const [jobsIndexed, candidatesIndexed, companiesIndexed] = await Promise.all([
    searchService.placeIdsIndexed('jobs'),
    searchService.placeIdsIndexed('candidates'),
    searchService.placeIdsIndexed('companies'),
  ]);
  const empty = { precision: {}, unplaced: [] as PlaceCount[] };
  const [jobs, candidates, companies] = await Promise.all([
    jobsIndexed
      ? indexInsights(ELASTIC_INDICES.JOBS, {
          base: [{ term: { status: 'OPEN' } }],
          idsField: 'placeIds',
          textField: 'location.keyword',
        })
      : empty,
    candidatesIndexed
      ? indexInsights(ELASTIC_INDICES.CANDIDATES, {
          base: [{ exists: { field: 'currentLocation' } }],
          idsField: 'livePlaceIds',
          textField: 'currentLocation.keyword',
        })
      : empty,
    companiesIndexed
      ? indexInsights(ELASTIC_INDICES.EMPLOYERS, {
          base: [{ exists: { field: 'headquarters' } }],
          idsField: 'placeIds',
          textField: 'headquarters.keyword',
        })
      : empty,
  ]);

  // What the location boxes were given over the period, a search's first page each
  const rows = await prisma.searchEvent.groupBy({
    by: ['location'],
    where: {
      kind: 'SEARCH',
      location: { not: null },
      page: 1,
      createdAt: { gte: scope.from, lte: scope.to },
      ...(scope.surface ? { surface: scope.surface } : {}),
    },
    _count: { _all: true },
    orderBy: { _count: { location: 'desc' } },
    take: 500,
  });
  const entries = new Map<string, number>();
  for (const row of rows) {
    for (const entry of String(row.location ?? '').split('|')) {
      const text = entry.trim();
      if (text) entries.set(text, (entries.get(text) ?? 0) + row._count._all);
    }
  }
  const read: PlaceInsights['typed']['read'] = [];
  const unread: PlaceCount[] = [];
  for (const [text, count] of [...entries].sort((a, b) => b[1] - a[1])) {
    const found = resolvePlaceText(text);
    const place = found.places[0];
    if (place) {
      if (read.length < scope.limit * 2) {
        read.push({ text, count, place: place.label, level: place.level });
      }
    } else if (!found.hybrid && !found.anywhere && unread.length < scope.limit * 2) {
      unread.push({ text, count });
    }
  }

  const byLevel: Record<string, number> = {};
  for (const place of placeModel().byId.values()) {
    byLevel[place.level] = (byLevel[place.level] ?? 0) + 1;
  }
  // Villages are kept apart from the model (services/places/villages.ts)
  byLevel.village = villageCount();
  return {
    indexed: { jobs: jobsIndexed, candidates: candidatesIndexed, companies: companiesIndexed },
    precision: {
      jobs: jobs.precision,
      candidates: candidates.precision,
      companies: companies.precision,
    },
    unplaced: {
      jobs: jobs.unplaced,
      candidates: candidates.unplaced,
      companies: companies.unplaced,
    },
    typed: { read, unread },
    data: {
      places: placeModel().byId.size,
      byLevel,
      version: placeModelVersion(),
      pincodes: pincodeDataVersion(),
    },
  };
}
