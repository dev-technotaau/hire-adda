import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { IMPORT_LIMITS } from '../community/imports/sources';
import { cantRead } from '../community/imports/read-file';

/**
 * One of Bulk Post's files (field `file`), read into memory up to its limit
 * (1 Dec 2026). Its name says what it is, and its bytes must agree
 * (community/imports/read-document.ts), so what the browser calls it
 * doesn't matter. Nothing is written to disk.
 */

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: IMPORT_LIMITS.fileBytes, files: 1, fields: 2, fieldSize: 1024 },
  // A name in Hindi, say, comes as UTF-8
  defParamCharset: 'utf8',
}).single('file');

export const communityFileUpload: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction
) =>
  upload(req, res, (err?: unknown) => {
    if (!err) return next();
    if (!(err instanceof multer.MulterError)) return next(err);
    return next(
      cantRead(
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Each file can be up to 10 MB. Split it into smaller files, and add each one.'
          : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
            ? 'Files are sent one at a time. Please try again.'
            : 'The file didn’t arrive properly. Please try again.'
      )
    );
  });
