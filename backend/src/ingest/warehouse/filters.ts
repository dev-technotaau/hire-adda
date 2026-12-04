import { z } from 'zod';
import { ExternalJobChangeType, ExternalJobState, type Prisma } from '@prisma/client';
import { cityNamesCondition } from '../../services/places/db';

/**
 * Warehouse filters (free-routes §3.14): by route, source, board, company,
 * city, category, state, change type, date, quality and duplicate status.
 * The same filter drives the list, the counts and "select everything
 * matching" for bulk actions.
 */

function csv<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v),
    z.array(schema)
  );
}

export const warehouseFilterSchema = z.object({
  q: z.string().trim().max(200).optional(),
  routeId: z.string().uuid().optional(),
  sourceId: z.string().uuid().optional(),
  boardId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  city: z.string().trim().max(100).optional(),
  functionalArea: z.string().trim().max(50).optional(),
  state: csv(z.nativeEnum(ExternalJobState)).optional(),
  changeType: csv(z.nativeEnum(ExternalJobChangeType)).optional(),
  stagedReason: z.string().trim().max(60).optional(),
  rejectCode: z.string().trim().max(80).optional(),
  flag: z.string().trim().max(60).optional(),
  duplicate: z.enum(['yes', 'no']).optional(),
  minQuality: z.coerce.number().int().min(0).max(100).optional(),
  maxQuality: z.coerce.number().int().min(0).max(100).optional(),
  minScam: z.coerce.number().int().min(0).max(100).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  pending: z.enum(['yes', 'no']).optional(),
  pinned: z.enum(['yes', 'no']).optional(),
});

export type WarehouseFilter = z.infer<typeof warehouseFilterSchema>;

export function warehouseWhere(f: WarehouseFilter): Prisma.ExternalJobLinkWhereInput {
  const where: Prisma.ExternalJobLinkWhereInput = {};
  const and: Prisma.ExternalJobLinkWhereInput[] = [];
  if (f.q) {
    and.push({
      OR: [
        { title: { contains: f.q, mode: 'insensitive' } },
        { companyName: { contains: f.q, mode: 'insensitive' } },
        { externalId: { equals: f.q } },
      ],
    });
  }
  if (f.routeId) where.source = { routeId: f.routeId };
  if (f.sourceId) where.sourceId = f.sourceId;
  if (f.boardId) where.boardId = f.boardId;
  if (f.companyId) where.companyId = f.companyId;
  if (f.city) {
    // As typed, and any town within the place it names (services/places):
    // "Bangalore" finds Bengaluru's records, "Maharashtra" every town's
    const city = cityNamesCondition(f.city);
    if (city) where.city = city;
  }
  if (f.functionalArea) where.functionalArea = f.functionalArea;
  if (f.state?.length) where.state = { in: f.state };
  if (f.changeType?.length) where.changeType = { in: f.changeType };
  if (f.stagedReason) and.push({ decisions: { path: ['stagedReason'], equals: f.stagedReason } });
  if (f.rejectCode) where.rejectCode = f.rejectCode;
  if (f.flag) where.flags = { has: f.flag };
  if (f.duplicate === 'yes') where.clusterId = { not: null };
  if (f.duplicate === 'no') where.clusterId = null;
  if (f.minQuality !== undefined || f.maxQuality !== undefined) {
    where.qualityScore = { gte: f.minQuality ?? 0, lte: f.maxQuality ?? 100 };
  }
  if (f.minScam !== undefined) where.scamScore = { gte: f.minScam };
  if (f.from || f.to) {
    where.lastChangedAt = {
      ...(f.from ? { gte: new Date(f.from) } : {}),
      ...(f.to ? { lte: new Date(f.to) } : {}),
    };
  }
  if (f.pending === 'yes') where.pendingRunId = { not: null };
  if (f.pending === 'no') where.pendingRunId = null;
  if (f.pinned === 'yes') where.pinned = true;
  if (and.length) where.AND = and;
  return where;
}
