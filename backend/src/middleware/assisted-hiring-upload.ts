import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { AppError } from './error';
import { CV_MAX_BYTES } from '../services/assisted-hiring-files';

/**
 * One CV for an Assisted Hiring profile (field `file`). Parsed into memory
 * with a size cap; the CV service reads the real type from the bytes, so
 * the browser's declared type only screens out the obvious here.
 */

const DECLARED_OK =
  /^(application\/(pdf|msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document|octet-stream))$/i;

class UnsupportedFile extends Error {}

function cvError(message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field: 'file', message, code: 'custom' }];
  return err;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: CV_MAX_BYTES, files: 1, fields: 5, fieldSize: 16 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype || DECLARED_OK.test(file.mimetype)) cb(null, true);
    else cb(new UnsupportedFile());
  },
}).single('file');

export const assistedHiringCvUpload: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction
) =>
  upload(req, res, (err?: unknown) => {
    if (!err) return next();
    if (err instanceof UnsupportedFile) {
      return next(cvError('Upload the CV as a PDF or Word (.docx, .doc) file'));
    }
    if (err instanceof multer.MulterError) {
      return next(
        cvError(
          err.code === 'LIMIT_FILE_SIZE'
            ? 'The CV must be 10 MB or smaller'
            : 'The upload could not be read. Please try again.'
        )
      );
    }
    return next(err);
  });
