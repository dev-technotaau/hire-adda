import ExcelJS from 'exceljs';
import { z } from 'zod';
import { formatCsv } from '../../utils/email-csv';
import { readListSort, type ListSort } from '../../utils/list-sort';

/** Shared helpers for the console's services. */

const IST_OFFSET_MS = 330 * 60_000;

/** Midnight IST of the day `at` falls on, as a UTC instant. */
export function istDayStart(at: Date = new Date()): Date {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  return new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS
  );
}

/** The IST calendar date of `at` as a DATE value (for @db.Date columns). */
export function istDate(at: Date = new Date()): Date {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

export const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type PageQuery = z.infer<typeof pageSchema>;

/**
 * The column a console table was sorted by. The router's schemas keep
 * `sortBy`/`sortOrder` in the query, so a list reads them off its filter.
 */
export function tableSort(f: object): ListSort | undefined {
  return readListSort(f as Record<string, unknown>);
}

export function pageArgs(p: { page?: number; limit?: number }): {
  skip: number;
  take: number;
  page: number;
  limit: number;
} {
  const page = Math.max(1, p.page ?? 1);
  const limit = Math.min(200, Math.max(1, p.limit ?? 50));
  return { skip: (page - 1) * limit, take: limit, page, limit };
}

export function paged<T>(items: T[], total: number, p: { page: number; limit: number }) {
  return {
    items,
    total,
    page: p.page,
    limit: p.limit,
    pages: Math.max(1, Math.ceil(total / p.limit)),
  };
}

/** A comma-separated query value as a list. */
export function csvList<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v),
    z.array(schema)
  );
}

/** A table as a CSV or XLSX file. */
export async function tableFile(
  columns: string[],
  rows: Array<Record<string, unknown>>,
  format: 'csv' | 'xlsx',
  sheetName = 'Data'
): Promise<{ buffer: Buffer; mime: string; ext: string }> {
  if (format === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(sheetName.slice(0, 31));
    sheet.columns = columns.map((c) => ({
      header: c,
      key: c,
      width: Math.min(60, Math.max(12, c.length + 4)),
    }));
    for (const r of rows) sheet.addRow(r);
    return {
      buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ext: 'xlsx',
    };
  }
  return {
    buffer: Buffer.from(formatCsv(columns, rows), 'utf8'),
    mime: 'text/csv; charset=utf-8',
    ext: 'csv',
  };
}

/** BigInt is not JSON: a run's byte count goes out as a number. */
export function serialiseRun<T extends { bytes: bigint }>(
  run: T
): Omit<T, 'bytes'> & { bytes: number } {
  return { ...run, bytes: Number(run.bytes) };
}

/** BigInt is not JSON: a record's simhash goes out as a string. */
export function serialiseLink<T extends { simhash: bigint | null }>(
  link: T
): Omit<T, 'simhash'> & { simhash: string | null } {
  return { ...link, simhash: link.simhash !== null ? link.simhash.toString() : null };
}

/** Group counts from a Prisma groupBy into a plain map. */
export function countsBy<K extends string>(
  rows: Array<{ _count: { _all: number } } & Record<K, unknown>>,
  key: K
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) out[String(r[key])] = r._count._all;
  return out;
}
