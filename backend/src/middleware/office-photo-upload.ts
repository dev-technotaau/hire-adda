import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { AppError } from './error';
import { OFFICE_PHOTO_LIMITS } from '../services/company-office-photos.service';

/**
 * One office photo (field `photo`) with its caption and place (12 Nov 2026).
 * Parsed into memory with a size cap and room for the two text fields only.
 * The service reads the real type from the bytes, so the browser's declared
 * type only screens out the obvious here.
 */

const DECLARED_OK = /^(image\/(jpeg|jpg|pjpeg|png|webp)|application\/octet-stream)$/i;

class UnsupportedPhoto extends Error {}

function photoError(message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field: 'photo', message, code: 'custom' }];
  return err;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: OFFICE_PHOTO_LIMITS.maxBytes,
    files: 1,
    fields: 4,
    fieldSize: 4 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype || DECLARED_OK.test(file.mimetype)) cb(null, true);
    else cb(new UnsupportedPhoto());
  },
}).single('photo');

export const officePhotoUpload: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction
) =>
  upload(req, res, (err?: unknown) => {
    if (!err) return next();
    if (err instanceof UnsupportedPhoto) {
      return next(photoError('Upload the photo as a JPG, PNG or WebP image'));
    }
    if (err instanceof multer.MulterError) {
      return next(
        photoError(
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Each photo must be 5 MB or smaller'
            : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
              ? 'Upload one photo at a time'
              : 'The upload could not be read. Please try again.'
        )
      );
    }
    return next(err);
  });
