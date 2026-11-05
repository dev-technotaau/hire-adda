import { Prisma } from '@prisma/client';

/**
 * Which fields a unique-constraint failure (P2002) was on
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Prisma 7 with the pg driver adapter (config/prisma.ts) no longer fills
 * `meta.target`: the fields are in `meta.driverAdapterError.cause.constraint`,
 * read from Postgres's own detail ("Key (slug)=(…) already exists"), with a
 * camelCase column in quotes. Every check of `meta.target` stopped matching,
 * so a publish never retried a taken slug (4 Nov 2026: 165 jobs failed to go
 * live) and a claim never retried a taken reference. Read both shapes here.
 */

interface UniqueMeta {
  target?: unknown;
  driverAdapterError?: { cause?: { constraint?: { fields?: unknown; index?: unknown } } };
}

/** The fields of a unique-constraint failure, or null for any other error. */
export function uniqueViolationFields(err: unknown): string[] | null {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') return null;
  const meta = (err.meta ?? {}) as UniqueMeta;
  const clean = (values: unknown[]) => values.map((v) => String(v).replace(/"/g, '').trim());
  if (Array.isArray(meta.target)) return clean(meta.target);
  if (typeof meta.target === 'string') return clean([meta.target]);
  const constraint = meta.driverAdapterError?.cause?.constraint;
  if (Array.isArray(constraint?.fields)) return clean(constraint.fields);
  if (typeof constraint?.index === 'string') return clean([constraint.index]);
  // "Unique constraint failed on the fields: (`slug`)"
  const named = /fields: \(([^)]*)\)/.exec(err.message)?.[1];
  return named ? clean(named.split(',').map((f) => f.replace(/`/g, ''))) : [];
}

/** Whether `err` is a unique-constraint failure, on `field` when one is named. */
export function isUniqueViolation(err: unknown, field?: string): boolean {
  const fields = uniqueViolationFields(err);
  if (fields === null) return false;
  return !field || fields.some((f) => f === field || f.split('_').includes(field));
}
