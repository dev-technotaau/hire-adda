/**
 * Where visitors are (visitor analytics, 16 Nov 2026), from the country,
 * region and city Cloudflare names for each request (never an IP address):
 * visits, engagement and conversions by country, region and city, against
 * the period before, and the places on a map (positions rounded to about
 * 10 km, a city's centre at best).
 *
 * The country comes with every request; the region, city and position only
 * once Cloudflare's "Add visitor location headers" managed transform is on.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { Period } from '../scope';
import { change, convertedCte, num, numOrNull, rate, viewFilters, type VisitsScope } from './sql';

const ENGAGED_MS = 10_000;
type Raw = Record<string, unknown>;

export interface GeoRow {
  key: string;
  country: string | null;
  region: string | null;
  city: string | null;
  sessions: number;
  views: number;
  engagedRate: number | null;
  converting: number;
  conversionRate: number | null;
  prevSessions: number;
  change: number | null;
  lat: number | null;
  lon: number | null;
}

export interface GeoReport {
  sessions: number;
  /** Visits with a known country, and with a known city (the location headers are on) */
  withCountry: number;
  withCity: number;
  /** How many there are: the lists below stop at the busiest */
  countryCount: number;
  cityCount: number;
  countries: GeoRow[];
  regions: GeoRow[];
  cities: GeoRow[];
  /** Places on the map: a rounded position and its visits */
  points: Array<{
    lat: number;
    lon: number;
    sessions: number;
    city: string | null;
    country: string | null;
  }>;
}

/** One row per visit, at its first page's place */
function visitPlaces(scope: VisitsScope, period: Period = 'now'): Prisma.Sql {
  const first = Prisma.sql`ORDER BY v."seq", v."createdAt"`;
  return Prisma.sql`s AS (
    SELECT v."sessionId",
           (ARRAY_AGG(v."country" ${first}))[1] AS country,
           (ARRAY_AGG(v."region" ${first}))[1] AS region,
           (ARRAY_AGG(v."city" ${first}))[1] AS city,
           (ARRAY_AGG(v."geoLat" ${first}))[1] AS lat,
           (ARRAY_AGG(v."geoLon" ${first}))[1] AS lon,
           COUNT(*)::int AS views,
           SUM(v."activeMs")::bigint AS active
    FROM "PageView" v
    WHERE ${viewFilters(scope, period)}
    GROUP BY v."sessionId"
  )`;
}

const ENGAGED = Prisma.sql`(s.views >= 2 OR s.active >= ${ENGAGED_MS} OR cs."sessionId" IS NOT NULL)`;

function rows(raw: Raw[], prev: Map<string, number>, keyOf: (r: Raw) => string): GeoRow[] {
  return raw.map((r) => {
    const sessions = num(r.sessions);
    const key = keyOf(r);
    const before = prev.get(key) ?? 0;
    return {
      key,
      country: (r.country as string | null) ?? null,
      region: (r.region as string | null) ?? null,
      city: (r.city as string | null) ?? null,
      sessions,
      views: num(r.views),
      engagedRate: rate(num(r.engaged), sessions),
      converting: num(r.converting),
      conversionRate: rate(num(r.converting), sessions),
      prevSessions: before,
      change: change(sessions, before),
      lat: numOrNull(r.lat),
      lon: numOrNull(r.lon),
    };
  });
}

export async function geoReport(scope: VisitsScope): Promise<GeoReport> {
  const withS = Prisma.sql`WITH ${convertedCte(scope)}, ${visitPlaces(scope)}`;
  const measures = Prisma.sql`
    COUNT(*)::int AS sessions, SUM(s.views)::int AS views,
    COUNT(*) FILTER (WHERE ${ENGAGED})::int AS engaged,
    COUNT(cs."sessionId")::int AS converting`;
  const countryKey = (r: Raw) => String(r.country ?? '??');
  const regionKey = (r: Raw) => `${String(r.country ?? '??')}|${String(r.region ?? '')}`;
  const cityKey = (r: Raw) =>
    `${String(r.country ?? '??')}|${String(r.region ?? '')}|${String(r.city ?? '')}`;

  const [totals, countries, regions, cities, points, prevCountries, prevRegions, prevCities] =
    await Promise.all([
      prisma.$queryRaw<Raw[]>`
        WITH ${visitPlaces(scope)}
        SELECT COUNT(*)::int AS sessions,
               COUNT(s.country)::int AS "withCountry", COUNT(s.city)::int AS "withCity",
               COUNT(DISTINCT s.country)::int AS "countryCount",
               COUNT(DISTINCT (s.country, s.region, s.city)) FILTER (WHERE s.city IS NOT NULL)::int AS "cityCount"
        FROM s`,
      prisma.$queryRaw<Raw[]>`
        ${withS}
        SELECT s.country, ${measures}
        FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId"
        GROUP BY 1 ORDER BY sessions DESC`,
      prisma.$queryRaw<Raw[]>`
        ${withS}
        SELECT s.country, s.region, ${measures}, AVG(s.lat)::float AS lat, AVG(s.lon)::float AS lon
        FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId"
        WHERE s.region IS NOT NULL
        GROUP BY 1, 2 ORDER BY sessions DESC LIMIT 60`,
      prisma.$queryRaw<Raw[]>`
        ${withS}
        SELECT s.country, s.region, s.city, ${measures}, AVG(s.lat)::float AS lat, AVG(s.lon)::float AS lon
        FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId"
        WHERE s.city IS NOT NULL
        GROUP BY 1, 2, 3 ORDER BY sessions DESC LIMIT 100`,
      prisma.$queryRaw<Raw[]>`
        WITH ${visitPlaces(scope)}
        SELECT s.lat, s.lon, COUNT(*)::int AS sessions,
               MODE() WITHIN GROUP (ORDER BY s.city) AS city,
               MODE() WITHIN GROUP (ORDER BY s.country) AS country
        FROM s WHERE s.lat IS NOT NULL AND s.lon IS NOT NULL
        GROUP BY 1, 2 ORDER BY sessions DESC LIMIT 1500`,
      prisma.$queryRaw<Raw[]>`
        WITH ${visitPlaces(scope, 'before')}
        SELECT s.country, COUNT(*)::int AS sessions FROM s GROUP BY 1`,
      prisma.$queryRaw<Raw[]>`
        WITH ${visitPlaces(scope, 'before')}
        SELECT s.country, s.region, COUNT(*)::int AS sessions FROM s
        WHERE s.region IS NOT NULL GROUP BY 1, 2`,
      prisma.$queryRaw<Raw[]>`
        WITH ${visitPlaces(scope, 'before')}
        SELECT s.country, s.region, s.city, COUNT(*)::int AS sessions FROM s
        WHERE s.city IS NOT NULL GROUP BY 1, 2, 3`,
    ]);

  const prevMap = (raw: Raw[], keyOf: (r: Raw) => string) =>
    new Map(raw.map((r) => [keyOf(r), num(r.sessions)]));
  const t = totals[0] ?? {};
  return {
    sessions: num(t.sessions),
    withCountry: num(t.withCountry),
    withCity: num(t.withCity),
    countryCount: num(t.countryCount),
    cityCount: num(t.cityCount),
    countries: rows(countries, prevMap(prevCountries, countryKey), countryKey),
    regions: rows(regions, prevMap(prevRegions, regionKey), regionKey),
    cities: rows(cities, prevMap(prevCities, cityKey), cityKey),
    points: points.map((p) => ({
      lat: num(p.lat),
      lon: num(p.lon),
      sessions: num(p.sessions),
      city: (p.city as string | null) ?? null,
      country: (p.country as string | null) ?? null,
    })),
  };
}
