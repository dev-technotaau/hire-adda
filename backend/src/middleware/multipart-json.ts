import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { AppError } from './error';

/**
 * A JSON body sent as one multipart field, `payload`.
 *
 * The global sanitiser (`middleware/xss-sanitize.ts`) strips every tag from
 * JSON bodies, which is right almost everywhere but erases the formatting of
 * rich text: canned replies, auto-reply text, emails written in the editor.
 * Those routes take their JSON as a multipart field instead, which that
 * sanitiser never sees. Their services run every rich field through the
 * allow-list (utils/rich-text) and every plain field through `cleanLine`,
 * so nothing reaches storage unsanitised. A plain JSON request still works.
 */
const fields = multer({ limits: { fields: 5, fieldSize: 256 * 1024, files: 0 } }).none();

export const multipartJson: RequestHandler = (req: Request, res: Response, next: NextFunction) =>
  fields(req, res, (err?: unknown) => {
    if (err) return next(new AppError('The form could not be read', 400, 'BAD_REQUEST'));
    const payload = (req.body as Record<string, unknown> | undefined)?.payload;
    if (typeof payload === 'string') {
      try {
        req.body = JSON.parse(payload);
      } catch {
        return next(new AppError('The form could not be read', 400, 'BAD_REQUEST'));
      }
    }
    next();
  });
