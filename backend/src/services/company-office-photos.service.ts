import crypto from 'crypto';
import sharp from 'sharp';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { uploadImage, uploadOptions, deleteImage, extractPublicId } from '../config/cloudinary';
import { scanFile } from '../utils/file-scan';
import { cleanLine } from '../utils/rich-text';
import { findAccessibleCompany } from './employer-context.service';

/**
 * Office photos: the company page's Gallery (12 Nov 2026). Until now the page
 * showed `CompanyProfile.officePhotos` but nothing could add one.
 *
 * Each photo is checked the way the site's other uploads are:
 * - its real type is read from its bytes;
 * - its size and dimensions are checked;
 * - it is decoded and re-encoded with sharp. That drops the camera's EXIF
 *   data (a phone photo's GPS position included) and anything appended to
 *   the file;
 * - it is scanned (utils/file-scan);
 * - then it is stored on Cloudinary beside the company's logo and cover.
 *
 * The employer (Company profile → Office Photos) and staff
 * (super-admin/users/[id]/company-profile) use the same functions. A list
 * change is read-modify-write on the JSON column, guarded by `updatedAt`,
 * so two uploads at once can't drop each other.
 */

export const OFFICE_PHOTO_LIMITS = {
  /** Photos a company can show */
  maxPhotos: 12,
  /** Per photo, as uploaded */
  maxBytes: 5 * 1024 * 1024,
  /** What the upload control offers; the bytes decide */
  mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  /** Shortest side, in pixels: anything smaller is a thumbnail, not a photo */
  minDimension: 200,
  /** Longest side kept, in pixels (Cloudinary then serves at most 1600) */
  maxDimension: 2400,
  captionMax: 200,
  locationMax: 200,
} as const;

export interface OfficePhoto {
  /** Stable id (rows from before ids get one made from their URL) */
  id: string;
  url: string;
  caption?: string;
  location?: string;
  uploadedAt?: string;
}

export interface OfficePhotoText {
  caption?: string | null;
  location?: string | null;
}

/** Where this feature's files live on Cloudinary: only these are ever deleted */
const PHOTO_FOLDER = 'hire_adda/companies/office-photos/';

function photoError(message: string, code = 'VALIDATION_ERROR', field = 'photo'): AppError {
  const err = new AppError(message, 400, code) as AppError & { details?: unknown };
  err.details = [{ field, message, code: 'custom' }];
  return err;
}

const legacyId = (url: string) =>
  `p-${crypto.createHash('sha1').update(url).digest('hex').slice(0, 16)}`;

const text = (value: unknown, max: number): string | undefined => {
  const cleaned = typeof value === 'string' ? cleanLine(value, max) : '';
  return cleaned || undefined;
};

/**
 * The saved list as photos: entries with a URL, each URL once, each with an
 * id, a caption and place of at most their length. Anything else is dropped.
 */
export function officePhotoList(raw: unknown): OfficePhoto[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const photos: OfficePhoto[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    const url = typeof row.url === 'string' ? row.url.trim() : '';
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const id = typeof row.id === 'string' && row.id.trim() ? row.id.trim() : legacyId(url);
    const caption = text(row.caption, OFFICE_PHOTO_LIMITS.captionMax);
    const location = text(row.location, OFFICE_PHOTO_LIMITS.locationMax);
    const uploadedAt = typeof row.uploadedAt === 'string' ? row.uploadedAt : undefined;
    photos.push({
      id,
      url,
      ...(caption ? { caption } : {}),
      ...(location ? { location } : {}),
      ...(uploadedAt ? { uploadedAt } : {}),
    });
  }
  return photos;
}

/**
 * The photos a full-profile save (PUT /employers/me) sends, kept to the ones
 * the company already has: a save can reorder, re-caption or drop photos,
 * but a photo only comes in through the upload, never as a bare URL.
 */
export function officePhotosFromProfileSave(stored: unknown, input: unknown): OfficePhoto[] {
  const known = officePhotoList(stored);
  const byId = new Map(known.map((p) => [p.id, p]));
  const byUrl = new Map(known.map((p) => [p.url, p]));
  const kept: OfficePhoto[] = [];
  const used = new Set<string>();
  for (const entry of Array.isArray(input) ? input : []) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    const match =
      (typeof row.id === 'string' ? byId.get(row.id) : undefined) ??
      (typeof row.url === 'string' ? byUrl.get(row.url.trim()) : undefined);
    if (!match || used.has(match.id)) continue;
    used.add(match.id);
    const caption = text(row.caption, OFFICE_PHOTO_LIMITS.captionMax);
    const location = text(row.location, OFFICE_PHOTO_LIMITS.locationMax);
    kept.push({
      id: match.id,
      url: match.url,
      ...(caption ? { caption } : {}),
      ...(location ? { location } : {}),
      ...(match.uploadedAt ? { uploadedAt: match.uploadedAt } : {}),
    });
  }
  return kept;
}

/** Delete photos' files from Cloudinary (this feature's folder only; best-effort). */
export function discardOfficePhotoFiles(urls: string[]): void {
  for (const url of urls) {
    if (!url.includes('res.cloudinary.com/')) continue;
    const publicId = extractPublicId(url);
    if (!publicId || !publicId.startsWith(PHOTO_FOLDER)) continue;
    deleteImage(publicId).catch((err) =>
      logger.warn(`Office photo file not deleted (${publicId}): ${(err as Error).message}`)
    );
  }
}

/** What the file really is, from its bytes: the three photo formats only. */
function sniffPhoto(buf: Buffer): 'jpeg' | 'png' | 'webp' | null {
  const at = (bytes: number[], offset = 0) => bytes.every((b, i) => buf[offset + i] === b);
  if (buf.length >= 8 && at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (buf.length >= 3 && at([0xff, 0xd8, 0xff])) return 'jpeg';
  if (
    buf.length >= 12 &&
    at([0x52, 0x49, 0x46, 0x46]) &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

const FILE_SCAN_PATTERN_REASON = 'File contains potentially dangerous content';

/**
 * The upload, checked and cleaned: a real JPEG, PNG or WebP within the
 * limits, turned upright, shrunk to the longest side kept, and re-encoded as
 * a JPEG with no metadata, then scanned.
 *
 * A re-encoded image is pixels only, so a pattern the scan finds in it is
 * compressed data that happens to look like markup: it is encoded once more,
 * at another quality, and scanned again before being refused.
 */
async function cleanPhoto(file: Express.Multer.File): Promise<Buffer> {
  const { maxBytes, minDimension, maxDimension } = OFFICE_PHOTO_LIMITS;
  const input = file?.buffer;
  if (!input?.length) throw photoError('Choose a photo to upload');
  if (input.length > maxBytes) throw photoError('Each photo must be 5 MB or smaller');
  if (!sniffPhoto(input)) throw photoError('Upload the photo as a JPG, PNG or WebP image');

  let width = 0;
  let height = 0;
  try {
    const meta = await sharp(input, { failOn: 'error', limitInputPixels: 80_000_000 }).metadata();
    width = meta.width ?? 0;
    height = meta.height ?? 0;
  } catch {
    throw photoError("This photo couldn't be read as an image. Try saving it again as a JPG.");
  }
  if (Math.min(width, height) < minDimension) {
    throw photoError(
      `The photo is too small: use one at least ${minDimension} pixels on each side`
    );
  }

  const encode = (quality: number) =>
    sharp(input, { failOn: 'error', limitInputPixels: 80_000_000 })
      .rotate()
      .resize({
        width: maxDimension,
        height: maxDimension,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();

  for (const quality of [86, 83]) {
    let cleaned: Buffer;
    try {
      cleaned = await encode(quality);
    } catch {
      throw photoError("This photo couldn't be read as an image. Try saving it again as a JPG.");
    }
    // The cap is the input's: re-encoding never makes a photo bigger than allowed
    const scan = scanFile(cleaned, 'office-photo.jpg', 'image/jpeg', maxBytes * 3);
    if (scan.safe) return cleaned;
    if (scan.reason !== FILE_SCAN_PATTERN_REASON) {
      throw photoError(scan.reason || 'The photo was rejected');
    }
  }
  throw photoError('The photo was rejected. Try a different photo.');
}

/** The company this employer edits (theirs, or their team's), with its photos. */
async function companyFor(userId: string) {
  const company = await findAccessibleCompany(userId, {
    id: true,
    companyName: true,
    officePhotos: true,
  });
  if (!company) throw new AppError('Set up your company profile first', 404, 'COMPANY_NOT_FOUND');
  return company;
}

/**
 * Change the photo list. The change works on the list as saved just now, and
 * the write only lands if no other change came in between (`updatedAt`);
 * otherwise it reads again and retries.
 */
async function changePhotos(
  companyId: string,
  change: (photos: OfficePhoto[]) => OfficePhoto[]
): Promise<OfficePhoto[]> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await prisma.companyProfile.findUnique({
      where: { id: companyId },
      select: { officePhotos: true, updatedAt: true },
    });
    if (!row) throw new AppError('Company profile not found', 404, 'COMPANY_NOT_FOUND');
    const next = change(officePhotoList(row.officePhotos));
    const written = await prisma.companyProfile.updateMany({
      where: { id: companyId, updatedAt: row.updatedAt },
      data: {
        officePhotos: next as unknown as Prisma.InputJsonValue,
        updatedAt: new Date(),
      },
    });
    if (written.count === 1) return next;
  }
  throw new AppError(
    'Your photos were being changed at the same time. Please try again.',
    409,
    'OFFICE_PHOTOS_BUSY'
  );
}

const limitReached = () =>
  photoError(
    `A company can show up to ${OFFICE_PHOTO_LIMITS.maxPhotos} office photos. Remove one to add another.`,
    'OFFICE_PHOTO_LIMIT'
  );

const notFound = () =>
  new AppError(
    'That photo is no longer on your profile. Reload and try again.',
    404,
    'OFFICE_PHOTO_NOT_FOUND'
  );

/** The company's photos and what an upload may be. */
export async function listOfficePhotos(userId: string) {
  const company = await findAccessibleCompany(userId, { officePhotos: true });
  return {
    photos: officePhotoList(company?.officePhotos),
    limits: OFFICE_PHOTO_LIMITS,
  };
}

/** Add one photo at the end of the list, with its caption and place. */
export async function addOfficePhoto(
  userId: string,
  file: Express.Multer.File | undefined,
  meta: OfficePhotoText
) {
  const company = await companyFor(userId);
  if (officePhotoList(company.officePhotos).length >= OFFICE_PHOTO_LIMITS.maxPhotos) {
    throw limitReached();
  }
  if (!file) throw photoError('Choose a photo to upload');
  const cleaned = await cleanPhoto(file);

  let url: string;
  try {
    url = (await uploadImage(cleaned, uploadOptions.companyOfficePhoto)).secure_url;
  } catch (err) {
    logger.error(`Office photo upload failed: ${(err as Error).message}`);
    throw new AppError(
      "Your photo couldn't be uploaded right now. Please try again.",
      503,
      'OFFICE_PHOTO_STORAGE_UNAVAILABLE'
    );
  }

  const caption = text(meta.caption, OFFICE_PHOTO_LIMITS.captionMax);
  const location = text(meta.location, OFFICE_PHOTO_LIMITS.locationMax);
  const photo: OfficePhoto = {
    id: crypto.randomUUID(),
    url,
    ...(caption ? { caption } : {}),
    ...(location ? { location } : {}),
    uploadedAt: new Date().toISOString(),
  };

  let photos: OfficePhoto[];
  try {
    photos = await changePhotos(company.id, (list) => {
      if (list.length >= OFFICE_PHOTO_LIMITS.maxPhotos) throw limitReached();
      return [...list, photo];
    });
  } catch (err) {
    discardOfficePhotoFiles([url]);
    throw err;
  }

  // Followers hear about new photos, at most once a day per company, in the
  // app only (as a profile save adding photos already did)
  import('./company-follow.service')
    .then(({ notifyFollowersOfCompanyUpdate }) =>
      notifyFollowersOfCompanyUpdate(
        company.id,
        `${company.companyName} added new photos to their profile.`
      )
    )
    .catch((err) => logger.warn('notifyFollowersOfCompanyUpdate failed', err));

  return { photos, limits: OFFICE_PHOTO_LIMITS };
}

/** Change a photo's caption or place (an empty one clears it). */
export async function updateOfficePhoto(userId: string, photoId: string, meta: OfficePhotoText) {
  const company = await companyFor(userId);
  const photos = await changePhotos(company.id, (list) => {
    const index = list.findIndex((p) => p.id === photoId);
    if (index === -1) throw notFound();
    const current = list[index];
    const caption =
      meta.caption === undefined
        ? current.caption
        : text(meta.caption, OFFICE_PHOTO_LIMITS.captionMax);
    const location =
      meta.location === undefined
        ? current.location
        : text(meta.location, OFFICE_PHOTO_LIMITS.locationMax);
    const updated: OfficePhoto = {
      id: current.id,
      url: current.url,
      ...(caption ? { caption } : {}),
      ...(location ? { location } : {}),
      ...(current.uploadedAt ? { uploadedAt: current.uploadedAt } : {}),
    };
    return list.map((p, i) => (i === index ? updated : p));
  });
  return { photos, limits: OFFICE_PHOTO_LIMITS };
}

/** Put the photos in this order (every photo, each once). */
export async function reorderOfficePhotos(userId: string, ids: string[]) {
  const company = await companyFor(userId);
  const photos = await changePhotos(company.id, (list) => {
    const byId = new Map(list.map((p) => [p.id, p]));
    const unique = new Set(ids);
    if (
      unique.size !== ids.length ||
      ids.length !== list.length ||
      ids.some((id) => !byId.has(id))
    ) {
      throw new AppError(
        'Your photos changed since this page loaded. Reload and try again.',
        409,
        'OFFICE_PHOTOS_CHANGED'
      );
    }
    return ids.map((id) => byId.get(id)!);
  });
  return { photos, limits: OFFICE_PHOTO_LIMITS };
}

/** Take a photo off the page and delete its file. */
export async function removeOfficePhoto(userId: string, photoId: string) {
  const company = await companyFor(userId);
  const removed: { url?: string } = {};
  const photos = await changePhotos(company.id, (list) => {
    const photo = list.find((p) => p.id === photoId);
    if (!photo) throw notFound();
    removed.url = photo.url;
    return list.filter((p) => p.id !== photoId);
  });
  if (removed.url) discardOfficePhotoFiles([removed.url]);
  return { photos, limits: OFFICE_PHOTO_LIMITS };
}
