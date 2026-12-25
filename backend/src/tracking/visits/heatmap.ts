/**
 * Heatmaps (visitor analytics, 16 Nov 2026): where on a page people click
 * (all clicks, rage clicks: three or more fast on one spot, dead clicks: on
 * something that looks clickable and does nothing), which elements they
 * click, and how far down the page they get; for one page on one kind of
 * device. The console draws them over the live page (/super-admin/conversions,
 * Heatmaps).
 *
 * A click is kept as how far across (a share of the window's width) and how
 * far down (px) the page it was. Pages are of different heights on different
 * screens, so the depths are scaled to the page's usual height at this width.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { scrollReach } from './pages';
import { clickFilters, num, numOrNull, viewFilters, type VisitsScope } from './sql';

type Raw = Record<string, unknown>;
const ROW_PX = 10;
const MAX_CELLS = 20_000;

export interface HeatmapReport {
  path: string;
  by: 'path' | 'route';
  device: 'mobile' | 'tablet' | 'desktop';
  kind: 'all' | 'click' | 'rage' | 'dead';
  totals: { clicks: number; rage: number; dead: number; views: number };
  /** The page's usual height and width on this kind of device, px */
  docHeight: number | null;
  viewport: number | null;
  /** Clicks per cell: x a 1% column (0–99), y a 10 px row down the usual page height */
  cells: Array<{ x: number; y: number; n: number }>;
  cellSize: { xPct: number; yPx: number };
  elements: Array<{
    element: string | null;
    label: string | null;
    cta: string | null;
    clicks: number;
    rage: number;
    dead: number;
    /** How far down the usual page, px */
    avgY: number | null;
  }>;
  scroll: Array<{ depth: number; reached: number }>;
  /** Pages with clicks in the period on this kind of device (to choose from) */
  pages: Array<{ path: string; clicks: number }>;
}

export async function heatmapReport(
  scope: VisitsScope,
  device: 'mobile' | 'tablet' | 'desktop' = 'desktop',
  kind?: 'click' | 'rage' | 'dead'
): Promise<HeatmapReport> {
  const path = scope.path ?? '/';
  // The heatmap has its own choice of device, by the window's width
  const visits = { ...scope, device: null };
  const kept = clickFilters(visits);
  const page =
    scope.by === 'route' ? Prisma.sql`c."route" = ${path}` : Prisma.sql`c."path" = ${path}`;
  const here = Prisma.sql`${page} AND c."device" = ${device} AND ${kept}`;
  const ofKind = kind ? Prisma.sql`${here} AND c."kind" = ${kind}` : here;
  const viewPage =
    scope.by === 'route' ? Prisma.sql`v."route" = ${path}` : Prisma.sql`v."path" = ${path}`;

  const [shape, cells, elements, totals, scrollRows, pages] = await Promise.all([
    prisma.$queryRaw<Raw[]>`
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY c."docHeight") AS h,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY c."viewport") AS w
      FROM "PageClick" c WHERE ${here}`,
    prisma.$queryRaw<Raw[]>`
      WITH m AS (
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY c."docHeight") AS h
        FROM "PageClick" c WHERE ${here}
      )
      SELECT LEAST(FLOOR(c."x")::int, 99) AS x,
             (FLOOR((CASE WHEN c."docHeight" > 0 AND m.h > 0
                     THEN c."y"::float / c."docHeight" * m.h ELSE c."y" END) / ${ROW_PX}) * ${ROW_PX})::int AS y,
             COUNT(*)::int AS n
      FROM "PageClick" c CROSS JOIN m
      WHERE ${ofKind}
      GROUP BY 1, 2 ORDER BY n DESC LIMIT ${MAX_CELLS}`,
    prisma.$queryRaw<Raw[]>`
      WITH m AS (
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY c."docHeight") AS h
        FROM "PageClick" c WHERE ${here}
      )
      SELECT c."element", c."label", c."cta",
             COUNT(*) FILTER (WHERE c."kind" = 'click')::int AS clicks,
             COUNT(*) FILTER (WHERE c."kind" = 'rage')::int AS rage,
             COUNT(*) FILTER (WHERE c."kind" = 'dead')::int AS dead,
             AVG(CASE WHEN c."docHeight" > 0 AND m.h > 0
                      THEN c."y"::float / c."docHeight" * m.h ELSE c."y" END)::float AS "avgY"
      FROM "PageClick" c CROSS JOIN m
      WHERE ${here}
      GROUP BY 1, 2, 3 ORDER BY COUNT(*) DESC LIMIT 40`,
    prisma.$queryRaw<Raw[]>`
      SELECT COUNT(*) FILTER (WHERE c."kind" = 'click')::int AS clicks,
             COUNT(*) FILTER (WHERE c."kind" = 'rage')::int AS rage,
             COUNT(*) FILTER (WHERE c."kind" = 'dead')::int AS dead
      FROM "PageClick" c WHERE ${here}`,
    prisma.$queryRaw<Raw[]>`
      SELECT (LEAST(GREATEST(v."maxScroll", 0), 100) / 10) * 10 AS depth, COUNT(*)::int AS views
      FROM "PageView" v
      WHERE ${viewFilters(visits)} AND ${viewPage} AND v."device" = ${device}
      GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      SELECT ${scope.by === 'route' ? Prisma.sql`c."route"` : Prisma.sql`c."path"`} AS path,
             COUNT(*)::int AS clicks
      FROM "PageClick" c
      WHERE c."device" = ${device} AND ${kept}
      GROUP BY 1 ORDER BY clicks DESC LIMIT 60`,
  ]);

  const s = shape[0] ?? {};
  const t = totals[0] ?? {};
  const scroll = scrollReach(scrollRows.map((r) => ({ depth: num(r.depth), views: num(r.views) })));
  return {
    path,
    by: scope.by,
    device,
    kind: kind ?? 'all',
    totals: {
      clicks: num(t.clicks),
      rage: num(t.rage),
      dead: num(t.dead),
      views: scroll[0]?.reached ?? 0,
    },
    docHeight: s.h === null || s.h === undefined ? null : Math.round(num(s.h)),
    viewport: s.w === null || s.w === undefined ? null : Math.round(num(s.w)),
    cells: cells.map((c) => ({ x: num(c.x), y: num(c.y), n: num(c.n) })),
    cellSize: { xPct: 1, yPx: ROW_PX },
    elements: elements.map((e) => ({
      element: (e.element as string | null) ?? null,
      label: (e.label as string | null) ?? null,
      cta: (e.cta as string | null) ?? null,
      clicks: num(e.clicks),
      rage: num(e.rage),
      dead: num(e.dead),
      avgY: numOrNull(e.avgY),
    })),
    scroll,
    pages: pages.map((p) => ({ path: String(p.path), clicks: num(p.clicks) })),
  };
}
