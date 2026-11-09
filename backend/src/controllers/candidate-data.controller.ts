/**
 * The candidate data desk (candidate-data/desk.ts): thin handlers. The
 * permission per route, MFA, validation, rate limits and the audit entries
 * are on the router (routes/super-admin-candidate-data.routes.ts).
 */
import type { NextFunction, Request, Response } from 'express';
import { hasPermission } from '../middleware/require-permission';
import { cvBundle, deskOptions, exportCandidates, searchCandidates } from '../candidate-data/desk';
import { cvBundleBodySchema, exportBodySchema, searchQuerySchema } from '../candidate-data/schemas';

type H = (req: Request, res: Response, next: NextFunction) => Promise<void>;

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>): H =>
  async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (e) {
      next(e);
    }
  };

const ok = (res: Response, data: unknown) => res.status(200).json({ success: true, data });

const canPrivate = (req: Request) => hasPermission(req, 'candidate_data.private');

function sendFile(res: Response, file: { buffer: Buffer; mime: string; filename: string }) {
  res.setHeader('Content-Type', file.mime);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(file.buffer);
}

/** The fields, ready-made sets, filter choices, limits and what this admin may do. */
export const options = wrap(async (req, res) => {
  const can = {
    private: await hasPermission(req, 'candidate_data.private'),
    export: await hasPermission(req, 'candidate_data.export'),
    cvs: await hasPermission(req, 'candidate_data.cvs'),
  };
  ok(res, deskOptions(can));
});

/** One page of the candidates matching the filters. */
export const search = wrap(async (req, res) => {
  // Validated on the router; parsed again here for the typed values
  const { sort, page, limit, ...filter } = searchQuerySchema.parse(req.query);
  ok(
    res,
    await searchCandidates({
      filter,
      sort,
      page: page ?? 1,
      limit: limit ?? 25,
      canPrivate: await canPrivate(req),
    })
  );
});

/** A data file (CSV, Excel, JSON or PDF) of the candidates and fields chosen. */
export const exportFile = wrap(async (req, res) => {
  const body = exportBodySchema.parse(req.body);
  const result = await exportCandidates(
    {
      filter: body.filters,
      ids: body.ids,
      sort: body.sort,
      fields: body.fields,
      format: body.format,
      limit: body.limit,
    },
    { canPrivate: await canPrivate(req) }
  );
  // What the file held, in its audit entry (CANDIDATE_DATA_EXPORTED)
  res.locals.auditDetails = {
    format: body.format,
    rows: result.rows,
    matched: result.matched,
    truncated: result.truncated,
    pickedByHand: body.ids?.length ?? 0,
    fields: result.fields,
    privateFields: result.privateFields,
  };
  sendFile(res, result.file);
});

/** The chosen candidates' CVs in one ZIP, with a sheet of them and a README. */
export const cvs = wrap(async (req, res) => {
  const body = cvBundleBodySchema.parse(req.body);
  const result = await cvBundle(
    {
      filter: body.filters,
      ids: body.ids,
      sort: body.sort,
      limit: body.limit,
      cv: body.cv,
      watermark: body.watermark,
      sheet: body.sheet,
      fields: body.fields,
    },
    { canPrivate: await canPrivate(req), adminId: req.user!.id }
  );
  // What the bundle held, in its audit entry (CANDIDATE_DATA_CVS_EXPORTED)
  res.locals.auditDetails = {
    candidates: result.candidates,
    matched: result.matched,
    cvs: result.cvs,
    failed: result.failed,
    leftOut: result.leftOut,
    watermark: body.watermark,
    cvKind: body.cv,
    sheet: body.sheet,
    pickedByHand: body.ids?.length ?? 0,
    fields: result.fields,
    privateFields: result.privateFields,
  };
  sendFile(res, result.file);
});
