import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { AppError } from './error';
import { UPLOAD_LIMITS } from '../community/uploads';

/**
 * One community photo, GIF or picture (field `photo`), read into memory up
 * to its limit (30 Nov 2026). What it really is comes from its bytes
 * (community/uploads.ts), so what the browser calls it only rules out what
 * can't be a picture.
 */

const DECLARED_OK = /^(image\/|application\/octet-stream$)/i;

class NotAPicture extends Error {}

function uploadError(message: string): AppError {
  const err = new AppError(message, 400, 'COMMUNITY_UPLOAD_REFUSED') as AppError & {
    details?: unknown;
  };
  err.details = [{ field: 'media', message, code: 'custom' }];
  return err;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: UPLOAD_LIMITS.photo, files: 1, fields: 2, fieldSize: 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype || DECLARED_OK.test(file.mimetype)) cb(null, true);
    else cb(new NotAPicture());
  },
}).single('photo');

export const communityPhotoUpload: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction
) =>
  upload(req, res, (err?: unknown) => {
    if (!err) return next();
    if (err instanceof NotAPicture) {
      return next(uploadError('Add the photo as a JPG, PNG, WebP, AVIF or GIF file.'));
    }
    if (err instanceof multer.MulterError) {
      return next(
        uploadError(
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Each photo can be up to 10 MB.'
            : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
              ? 'Photos are sent one at a time. Please try again.'
              : 'The photo didn’t arrive properly. Please try again.'
        )
      );
    }
    return next(err);
  });
