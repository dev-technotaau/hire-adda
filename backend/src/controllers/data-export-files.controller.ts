import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../middleware/error';
import { EXPORT_KEEP_DAYS, findExport } from '../services/data-export-files';
import { sendStoredFile } from '../utils/send-document';

/*
 * A finished candidate or CV export, for the person who asked for it (R-D6,
 * docs/r2-storage/PLAN.md): the email links the page at
 * /employer/exports/:id, which shows it and downloads it from here. The
 * owner is part of the file's key, so another person's id finds nothing.
 */

function ownerOf(req: Request): string {
  if (!req.user) throw new AppError('Not authorized', 401);
  return req.user.id;
}

const notFound = () =>
  new AppError(
    `This export wasn't found. Exports are kept for ${EXPORT_KEEP_DAYS} days.`,
    404,
    'EXPORT_NOT_FOUND'
  );

/** GET /employers/exports/:id: what the export is, for its page. */
export const getExport = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const found = await findExport(ownerOf(req), String(req.params.id));
    if (!found) throw notFound();
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json({
      status: 'success',
      data: {
        fileName: found.fileName,
        kind: found.kind,
        size: found.size,
        createdAt: found.createdAt?.toISOString() ?? null,
        availableUntil: found.availableUntil?.toISOString() ?? null,
        expired: found.expired,
      },
    });
  } catch (error) {
    next(error);
  }
};

/** GET /employers/exports/:id/file: the file itself, always as a download. */
export const downloadExport = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const found = await findExport(ownerOf(req), String(req.params.id));
    if (!found) throw notFound();
    if (found.expired) {
      throw new AppError(
        'This export has expired. You can export the candidates again from your candidate list.',
        410,
        'EXPORT_EXPIRED'
      );
    }
    await sendStoredFile(
      res,
      { key: found.key, fileName: found.fileName, mimeType: found.mimeType },
      'attachment'
    );
  } catch (error) {
    next(error);
  }
};
