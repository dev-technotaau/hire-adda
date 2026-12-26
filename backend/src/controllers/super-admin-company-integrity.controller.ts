import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../middleware/error';
import {
  addBlock,
  blockFromCase,
  clearHoldFromCase,
  createManualCase,
  decideCase,
  decideUnclaimedMatch,
  getCase,
  holdFromCase,
  integrityOverview,
  liftFromCase,
  listBlocks,
  listCaseGroups,
  listCases,
  listUnclaimedMatches,
  mergeFromCase,
  noteCase,
  registryCheck,
  removeBlock,
  restrictFromCase,
  setCaseSeverity,
  suspendOwnerFromCase,
} from '../services/company-integrity-admin.service';
import {
  getIntegritySettings,
  updateIntegritySettings,
} from '../services/company-integrity-settings.service';
import { runIntegritySweep } from '../services/company-integrity-sweep';
import type { ListCasesQuery } from '../schemas/company-integrity.schema';
import { readListSort } from '../utils/list-sort';

/** Super Admin → Company Integrity: cases, the after-bypass actions, the blocklist, settings. */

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
const actor = (req: Request) => req.user!.id;

export const overview = wrap(async (_req, res) => {
  res.json({ success: true, data: await integrityOverview() });
});

export const cases = wrap(async (req, res) => {
  const query = req.query as unknown as ListCasesQuery;
  const list = query.grouped ? listCaseGroups : listCases;
  res.json({ success: true, data: await list(query, readListSort(req.query)) });
});

export const caseDetail = wrap(async (req, res) => {
  res.json({ success: true, data: await getCase(id(req)) });
});

export const createCase = wrap(async (req, res) => {
  res.status(201).json({ success: true, data: await createManualCase(req.body, actor(req)) });
});

export const decide = wrap(async (req, res) => {
  res.json({ success: true, data: await decideCase(id(req), req.body, actor(req)) });
});

export const note = wrap(async (req, res) => {
  res.json({ success: true, data: await noteCase(id(req), actor(req), req.body.note) });
});

export const severity = wrap(async (req, res) => {
  res.json({ success: true, data: await setCaseSeverity(id(req), actor(req), req.body.severity) });
});

export const hold = wrap(async (req, res) => {
  res.json({ success: true, data: await holdFromCase(id(req), actor(req), req.body.note) });
});

export const clearHold = wrap(async (req, res) => {
  res.json({ success: true, data: await clearHoldFromCase(id(req), actor(req), req.body.note) });
});

export const restrict = wrap(async (req, res) => {
  res.json({ success: true, data: await restrictFromCase(id(req), actor(req), req.body) });
});

export const lift = wrap(async (req, res) => {
  res.json({ success: true, data: await liftFromCase(id(req), actor(req), req.body.note) });
});

export const suspendOwner = wrap(async (req, res) => {
  const result = await suspendOwnerFromCase(
    id(req),
    { id: req.user!.id, role: req.user!.role },
    req.body.reason
  );
  res.json({ success: true, data: result });
});

export const merge = wrap(async (req, res) => {
  res.json({ success: true, data: await mergeFromCase(id(req), actor(req), req.body) });
});

export const block = wrap(async (req, res) => {
  res.json({ success: true, data: await blockFromCase(id(req), actor(req), req.body) });
});

export const blocks = wrap(async (req, res) => {
  res.json({
    success: true,
    data: await listBlocks(
      req.query as unknown as Parameters<typeof listBlocks>[0],
      readListSort(req.query)
    ),
  });
});

export const createBlock = wrap(async (req, res) => {
  res.status(201).json({ success: true, data: await addBlock(req.body, actor(req)) });
});

export const deleteBlock = wrap(async (req, res) => {
  res.json({ success: true, data: await removeBlock(id(req)) });
});

export const matches = wrap(async (req, res) => {
  res.json({
    success: true,
    data: await listUnclaimedMatches(
      req.query as unknown as Parameters<typeof listUnclaimedMatches>[0],
      readListSort(req.query)
    ),
  });
});

export const decideMatch = wrap(async (req, res) => {
  res.json({ success: true, data: await decideUnclaimedMatch(id(req), req.body, actor(req)) });
});

export const settings = wrap(async (_req, res) => {
  res.json({ success: true, data: await getIntegritySettings({ fresh: true }) });
});

export const updateSettings = wrap(async (req, res) => {
  try {
    res.json({ success: true, data: await updateIntegritySettings(req.body, actor(req)) });
  } catch (error) {
    if (error instanceof ZodError) {
      const err = new AppError(
        'Some settings are not valid',
        400,
        'VALIDATION_ERROR'
      ) as AppError & {
        details?: unknown;
      };
      err.details = error.issues.map((i) => ({
        field: i.path.join('.'),
        message: i.message,
        code: i.code,
      }));
      throw err;
    }
    throw error;
  }
});

export const registry = wrap(async (req, res) => {
  res.json({ success: true, data: await registryCheck(req.body) });
});

export const sweep = wrap(async (_req, res) => {
  res.json({ success: true, data: await runIntegritySweep() });
});
