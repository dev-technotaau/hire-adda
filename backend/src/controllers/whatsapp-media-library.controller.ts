import type { Request, Response, NextFunction } from 'express';
import * as library from '../services/whatsapp-media-library.service';

/** The media library: files saved to send again and again. */

const handle =
  (fn: (req: Request) => Promise<unknown>, status = 200) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(status).json({ success: true, data: await fn(req) });
    } catch (e) {
      next(e);
    }
  };

/** GET /media-library?q=&kind= */
export const list = handle((req) =>
  library.listLibrary({
    q: typeof req.query.q === 'string' ? req.query.q : null,
    kind: typeof req.query.kind === 'string' ? req.query.kind : null,
  })
);

/** POST /media-library — after the file is uploaded (POST /media-library/media) */
export const create = handle(
  (req) => library.createLibraryItem(req.body, req.user?.id ?? null),
  201
);

/** PATCH /media-library/:id */
export const update = handle((req) => library.updateLibraryItem(String(req.params.id), req.body));

/** DELETE /media-library/:id */
export const remove = handle((req) => library.deleteLibraryItem(String(req.params.id)));

/** POST /conversations/:id/media-library/:itemId — send it in the chat */
export const send = handle(
  (req) =>
    library.sendLibraryItem(String(req.params.id), String(req.params.itemId), {
      caption: typeof req.body?.caption === 'string' ? req.body.caption : null,
      actorUserId: req.user?.id ?? null,
    }),
  201
);
