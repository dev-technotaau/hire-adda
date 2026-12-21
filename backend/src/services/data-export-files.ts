import path from 'path';
import { randomUUID } from 'crypto';
import { deleteFileFromR2, isR2Configured, listObjectKeys } from './storage.service';

/**
 * Finished candidate and CV exports (R-D6, docs/r2-storage/PLAN.md).
 *
 * Each is kept under the person who asked for it and its own random id,
 * `exports/<userId>/<exportId>/<file>` (a spreadsheet) or
 * `resume-exports/<userId>/<exportId>/<file>` (a ZIP of CVs), in the private
 * bucket. The email and the notices link a signed-in page
 * (/employer/exports/<exportId>), and the file is downloaded from there
 * through the API, for that person only: a forwarded email gives nobody
 * else the file. It used to carry a 7-day signed storage link.
 */

export const EXPORT_FOLDERS = ['exports', 'resume-exports'] as const;
export type ExportFolder = (typeof EXPORT_FOLDERS)[number];

/** How long an export can be downloaded, as the email and the page say. */
export const EXPORT_KEEP_DAYS = 7;
/** When the cleanup deletes it: a day after it stops being offered. */
export const EXPORT_DELETE_DAYS = EXPORT_KEEP_DAYS + 1;

const DAY_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TYPES: Record<string, string> = {
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.zip': 'application/zip',
};

export function newExportId(): string {
  return randomUUID();
}

export function exportKey(
  folder: ExportFolder,
  userId: string,
  exportId: string,
  fileName: string
): string {
  return `${folder}/${userId}/${exportId}/${fileName}`;
}

/** The signed-in page an export's email and notices link to. */
export function exportPagePath(exportId: string): string {
  return `/employer/exports/${exportId}`;
}

export interface StoredExport {
  key: string;
  fileName: string;
  mimeType: string;
  kind: 'candidates' | 'resumes';
  size: number | null;
  createdAt: Date | null;
  /** Until when it can be downloaded (null: not known) */
  availableUntil: Date | null;
  expired: boolean;
}

/**
 * One of this person's exports, or null when there is no such export (or it
 * is someone else's: the owner is part of the key, so another person's id
 * finds nothing).
 */
export async function findExport(
  userId: string,
  exportId: string,
  now: Date = new Date()
): Promise<StoredExport | null> {
  if (!UUID.test(exportId) || !userId || userId.includes('/')) return null;
  for (const folder of EXPORT_FOLDERS) {
    let token: string | undefined;
    do {
      const page = await listObjectKeys(exportKey(folder, userId, exportId, ''), token, 10);
      token = page.nextToken;
      const found = page.objects[0];
      if (found) {
        const fileName = found.key.slice(found.key.lastIndexOf('/') + 1) || 'export';
        const createdAt = found.lastModified ?? null;
        const availableUntil = createdAt
          ? new Date(createdAt.getTime() + EXPORT_KEEP_DAYS * DAY_MS)
          : null;
        return {
          key: found.key,
          fileName,
          mimeType: TYPES[path.extname(fileName).toLowerCase()] ?? 'application/octet-stream',
          kind: folder === 'exports' ? 'candidates' : 'resumes',
          size: found.size ?? null,
          createdAt,
          availableUntil,
          expired: availableUntil ? availableUntil.getTime() <= now.getTime() : false,
        };
      }
    } while (token);
  }
  return null;
}

/** Delete every export older than EXPORT_DELETE_DAYS, in both folders. */
export async function deleteOldExports(now: Date = new Date()): Promise<number> {
  if (!isR2Configured()) return 0;
  const cutoff = new Date(now.getTime() - EXPORT_DELETE_DAYS * DAY_MS);
  let deleted = 0;
  for (const folder of EXPORT_FOLDERS) {
    let token: string | undefined;
    do {
      const page = await listObjectKeys(`${folder}/`, token);
      token = page.nextToken;
      for (const o of page.objects) {
        if (o.lastModified && o.lastModified < cutoff) {
          await deleteFileFromR2(o.key);
          deleted++;
        }
      }
    } while (token);
  }
  return deleted;
}
