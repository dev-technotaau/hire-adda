import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { JobSourceKind, JobSourceMedium } from '@prisma/client';
import type { RawJob } from '../types';
import { parseCsv } from '../../utils/email-csv';
import { downloadFileFromR2 } from '../../services/storage.service';
import {
  fieldMapSchema,
  jsonGetter,
  mapItem,
  type FieldMap,
  type PathGetter,
} from '../mediums/field-map';
import { AUTH_CREDENTIAL_FIELDS, authConfigSchema, authParts, withQuery } from '../mediums/auth';
import { FetchError, sampleOf, type FetchContext, type SourceConnector } from './types';

/**
 * File imports (medium FILE_IMPORT; free-routes §3.3, task 1.24)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A CSV, XLSX or JSON file uploaded in the console (kept in object storage)
 * or fetched from a URL on a schedule, read through a column map. A file
 * marked "complete" lists every open job, so absence closes jobs; otherwise
 * it only adds and updates, and a status column (closed, filled…) closes.
 */

export const fileImportConfigSchema = z
  .object({
    origin: z.enum(['upload', 'url']).default('upload'),
    /** Upload: the stored file */
    fileKey: z.string().max(500).optional(),
    fileName: z.string().max(300).optional(),
    uploadedAt: z.string().optional(),
    /** URL: fetched on each run */
    url: z.string().url().optional(),
    format: z.enum(['csv', 'xlsx', 'json']).default('csv'),
    /** XLSX: the sheet to read (default: the first) */
    sheet: z.string().max(100).optional(),
    /** JSON: where the items are */
    itemsPath: z.string().max(200).default('$'),
    /** Column names (CSV/XLSX, case-insensitive) or JSON paths */
    columnMap: fieldMapSchema,
    /** The file lists every open job: absence closes */
    complete: z.boolean().default(false),
    companyName: z.string().trim().max(200).optional(),
    auth: authConfigSchema,
  })
  .passthrough();

export type FileImportConfig = z.infer<typeof fileImportConfigSchema>;

const columnGetter: PathGetter = (row, column) => {
  const r = row as Record<string, unknown>;
  const key = column.trim().toLowerCase();
  return r[key] ?? r[column];
};

async function loadBuffer(ctx: FetchContext, config: FileImportConfig): Promise<Buffer | null> {
  if (config.origin === 'upload') {
    if (!config.fileKey) {
      throw new FetchError('No file has been uploaded for this source', 'config');
    }
    return downloadFileFromR2(config.fileKey);
  }
  if (!config.url) throw new FetchError('A URL import needs the file URL', 'config');
  const auth = await authParts(ctx, config.auth);
  const file = path.join(ctx.workDir, `import-${Date.now()}`);
  const dl = await ctx.http.download(withQuery(config.url, auth.query), file, {
    headers: auth.headers,
    maxBytes: 200 * 1024 * 1024,
    timeoutMs: 15 * 60_000,
    etag: ctx.conditional.etag,
    lastModified: ctx.conditional.lastModified,
    ratePerMinute: ctx.ratePerMinute,
  });
  ctx.observe({ bytes: dl.bytes, status: dl.status || dl.outcome });
  if (dl.outcome === 'not_modified') {
    ctx.conditional.notModified();
    return null;
  }
  if (dl.outcome !== 'ok') {
    throw new FetchError(
      `File ${config.url}: ${dl.error ?? dl.outcome}`,
      dl.outcome,
      dl.status,
      dl.retryAfterMs
    );
  }
  ctx.conditional.set(dl.etag ?? null, dl.lastModified ?? null);
  try {
    return fs.readFileSync(file);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

async function rowsOf(
  buffer: Buffer,
  config: FileImportConfig
): Promise<{ rows: unknown[]; getter: PathGetter }> {
  if (config.format === 'csv') {
    return { rows: parseCsv(buffer.toString('utf8').replace(/^\uFEFF/, '')), getter: columnGetter };
  }
  if (config.format === 'json') {
    let data: unknown;
    try {
      data = JSON.parse(buffer.toString('utf8'));
    } catch {
      throw new FetchError('The file is not valid JSON', 'parse_error');
    }
    const found = config.itemsPath === '$' ? data : jsonGetter(data, config.itemsPath);
    return { rows: Array.isArray(found) ? found : [], getter: jsonGetter };
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = config.sheet ? workbook.getWorksheet(config.sheet) : workbook.worksheets[0];
  if (!sheet) throw new FetchError('The workbook has no such sheet', 'parse_error');
  const headers: string[] = [];
  const rows: Array<Record<string, string>> = [];
  sheet.eachRow({ includeEmpty: false }, (row, index) => {
    const values = (row.values as unknown[]).slice(1).map((v) => {
      if (v === null || v === undefined) return '';
      if (v instanceof Date) return v.toISOString();
      if (typeof v === 'object' && v && 'text' in (v as object)) {
        return String((v as { text: unknown }).text);
      }
      if (typeof v === 'object' && v && 'result' in (v as object)) {
        return String((v as { result: unknown }).result);
      }
      return String(v);
    });
    if (index === 1) {
      headers.push(...values.map((h) => h.trim().toLowerCase()));
      return;
    }
    const record: Record<string, string> = {};
    headers.forEach((h, i) => {
      record[h] = (values[i] ?? '').trim();
    });
    if (Object.values(record).some(Boolean)) rows.push(record);
  });
  return { rows, getter: columnGetter };
}

export async function* readImport(
  ctx: FetchContext,
  config: FileImportConfig,
  limit?: number
): AsyncIterable<RawJob> {
  const buffer = await loadBuffer(ctx, config);
  if (!buffer) return;
  const { rows, getter } = await rowsOf(buffer, config);
  const max = limit ?? ctx.itemLimit ?? Infinity;
  const map: FieldMap = config.columnMap;
  let count = 0;
  for (const row of rows) {
    if (count++ >= max) return;
    yield mapItem(row, map, getter, config.companyName ? { companyName: config.companyName } : {});
  }
}

export const fileImportConnector: SourceConnector = {
  kind: JobSourceKind.FILE_IMPORT,
  mediums: [JobSourceMedium.FILE_IMPORT],
  label: 'File import (CSV, XLSX or JSON)',
  available: true,
  configSchema: fileImportConfigSchema,
  credentialFields: AUTH_CREDENTIAL_FIELDS,
  multiBoard: false,
  capabilities: (config) => {
    const complete = fileImportConfigSchema.safeParse(config).data?.complete === true;
    return {
      snapshot: complete ? 'complete' : 'delta',
      expirySignal: complete ? 'absence' : 'explicit',
      fullDescription: true,
      multiBoard: false,
      clickUrlIsTracking: false,
    };
  },
  fetch: (ctx) => readImport(ctx, fileImportConfigSchema.parse(ctx.info.config)),
  async testConnection(ctx) {
    const parsed = fileImportConfigSchema.safeParse(ctx.info.config);
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid config' };
    }
    try {
      const items: RawJob[] = [];
      for await (const item of readImport(ctx, parsed.data, 25)) items.push(item);
      return {
        ok: items.length > 0,
        message: items.length ? `Read ${items.length} rows` : 'The file has no rows',
        itemCount: items.length,
        sample: sampleOf(items),
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },
};
