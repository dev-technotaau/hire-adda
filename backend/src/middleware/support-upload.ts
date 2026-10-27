import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { AppError } from './error';
import {
  ATTACHMENT_LIMITS,
  GUEST_ATTACHMENT_LIMITS,
  type AttachmentLimits,
} from '../services/support-attachment.service';

/**
 * Files on help desk forms (field `attachments`). Parsed into memory with
 * per-file and count caps; the attachment service then reads each file's
 * real type from its bytes, so the browser's declared type only screens out
 * the obvious here. A JSON request passes straight through.
 */

const DECLARED_OK =
  /^(image\/(png|jpe?g|webp|gif)|application\/(pdf|msword|vnd\.ms-excel|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|octet-stream)|text\/(plain|csv)|video\/(mp4|webm))$/i;

class UnsupportedFile extends Error {
  constructor(public fileName: string) {
    super('Unsupported file type');
  }
}

function attachmentError(message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field: 'attachments', message, code: 'custom' }];
  return err;
}

function build(limits: AttachmentLimits): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: limits.maxFileBytes,
      files: limits.maxFiles,
      fields: 40,
      fieldSize: 64 * 1024,
    },
    fileFilter: (_req, file, cb) => {
      // Browsers send "" for unusual extensions (.log); the bytes decide later
      if (!file.mimetype || DECLARED_OK.test(file.mimetype)) cb(null, true);
      else cb(new UnsupportedFile(file.originalname));
    },
  }).array('attachments', limits.maxFiles);

  const mb = Math.round(limits.maxFileBytes / (1024 * 1024));
  return (req: Request, res: Response, next: NextFunction) =>
    upload(req, res, (err?: unknown) => {
      if (!err) return next();
      if (err instanceof UnsupportedFile) {
        return next(
          attachmentError(
            `${err.fileName.slice(0, 80)} isn't a supported file. Send images, PDFs, text, Word or Excel files.`
          )
        );
      }
      if (err instanceof multer.MulterError) {
        return next(
          attachmentError(
            err.code === 'LIMIT_FILE_SIZE'
              ? `Each file must be ${mb} MB or smaller`
              : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
                ? `Attach up to ${limits.maxFiles} files`
                : err.code === 'LIMIT_FIELD_VALUE'
                  ? 'The message is too long'
                  : 'The upload could not be read. Please try again.'
          )
        );
      }
      return next(err);
    });
}

/** Signed-in requesters and staff: 5 files, 10 MB each. */
export const supportUpload = build(ATTACHMENT_LIMITS);
/** Guests (public forms and the emailed ticket link): 3 files, 5 MB each. */
export const guestSupportUpload = build(GUEST_ATTACHMENT_LIMITS);
