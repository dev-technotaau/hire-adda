import type { NextFunction, Request, Response } from 'express';
import {
  addNote,
  decideClaim,
  documentFile,
  getClaim,
  listClaims,
  registryForClaim,
  resendLink,
} from '../services/company-claim-admin.service';
import type { ListClaimsQuery } from '../schemas/company-claim.schema';
import { sendDocument } from '../utils/send-document';
import { readListSort } from '../utils/list-sort';

/** Super Admin → Company Claims: the queue, a claim, its documents and the decisions. */

type Handler = (req: Request, res: Response) => Promise<void>;
const wrap =
  (fn: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };

const id = (req: Request) => String(req.params.id);

export const list = wrap(async (req, res) => {
  res.json({
    success: true,
    data: await listClaims(req.query as unknown as ListClaimsQuery, readListSort(req.query)),
  });
});

export const detail = wrap(async (req, res) => {
  res.json({ success: true, data: await getClaim(id(req)) });
});

export const document = wrap(async (req, res) => {
  const file = await documentFile({
    claimId: id(req),
    documentId: String(req.params.documentId),
    actorId: req.user!.id,
  });
  // The file itself, never a storage link (see documentFile)
  sendDocument(res, file);
});

export const decide = wrap(async (req, res) => {
  res.json({
    success: true,
    data: await decideClaim({ id: id(req), actorId: req.user!.id, input: req.body }),
  });
});

export const note = wrap(async (req, res) => {
  res.json({
    success: true,
    data: await addNote({ id: id(req), actorId: req.user!.id, note: req.body.note }),
  });
});

export const resend = wrap(async (req, res) => {
  res.json({ success: true, data: await resendLink({ id: id(req), actorId: req.user!.id }) });
});

export const registry = wrap(async (req, res) => {
  res.json({ success: true, data: await registryForClaim(id(req), req.body?.force === true) });
});
