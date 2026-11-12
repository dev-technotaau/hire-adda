/**
 * The suggestion lists' admin API (/super-admin/suggestions, 11 Nov 2026):
 * services/suggestions/admin.ts holds the rules, the routes the permissions
 * and the audit entries.
 */
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../middleware/error';
import { assertPermission, hasPermission } from '../middleware/require-permission';
import {
  BULK_PERMISSION,
  bulk as runBulk,
  bulkSchema,
  createEntry,
  createEntrySchema,
  deleteEntries,
  entryDetail,
  entryHistory,
  entryListQuerySchema,
  entryUses,
  entryUsesQuerySchema,
  groupDetail,
  groupsOverview,
  importEntries,
  importEntriesSchema,
  listEntries,
  listsOverview,
  mergeInto,
  mergeSchema,
  pinEntries,
  rebuildStatus,
  requestRebuild,
  reviewEntry,
  reviewSchema,
  rewriteStatus,
  setGroupItems,
  setGroupSchema,
  unmerge,
  updateEntry,
  updateEntrySchema,
} from '../services/suggestions/admin';

type Handler = (req: Request, res: Response) => Promise<void>;
const wrap =
  (fn: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (error) {
      next(error);
    }
  };

const ok = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ status: 'success', data });

const actor = (req: Request) => req.user!.id;
const idOf = (req: Request) => String(req.params.id);

/** Changing records needs its own permission besides the action's. */
async function assertRecordsPermission(req: Request, wanted: boolean | undefined) {
  if (wanted) await assertPermission(req, 'suggestions.records');
}

/** GET /overview — every list's numbers, the review queue, the last rebuild. */
export const overview = wrap(async (_req, res) => {
  ok(res, await listsOverview());
});

/** GET /entries — the entries, filtered, sorted and paged. */
export const list = wrap(async (req, res) => {
  ok(res, await listEntries(entryListQuerySchema.parse(req.query)));
});

/** GET /entries/:id — one entry: its spellings, contextual lists and use by field. */
export const detail = wrap(async (req, res) => {
  ok(res, { ...(await entryDetail(idOf(req))), rewrite: await rewriteStatus(idOf(req)) });
});

/** GET /entries/:id/uses — the records using it. */
export const uses = wrap(async (req, res) => {
  const seesCandidates = await hasPermission(req, 'users.candidates.account.view');
  ok(res, await entryUses(idOf(req), entryUsesQuerySchema.parse(req.query), seesCandidates));
});

/** GET /entries/:id/history — its audit trail. */
export const history = wrap(async (req, res) => {
  ok(res, await entryHistory(idOf(req)));
});

/** POST /entries — an admin's new entry. */
export const create = wrap(async (req, res) => {
  ok(res, await createEntry(createEntrySchema.parse(req.body), actor(req)), 201);
});

/** POST /entries/import — many entries, one per line. */
export const importMany = wrap(async (req, res) => {
  ok(res, await importEntries(importEntriesSchema.parse(req.body), actor(req)));
});

/** PATCH /entries/:id — rename, place details, pin, note. */
export const update = wrap(async (req, res) => {
  const input = updateEntrySchema.parse(req.body);
  await assertRecordsPermission(req, input.updateRecords);
  ok(res, await updateEntry(idOf(req), input, actor(req)));
});

/** POST /entries/:id/approve */
export const approve = wrap(async (req, res) => {
  const { note } = reviewSchema.parse(req.body ?? {});
  ok(res, await reviewEntry(idOf(req), 'approve', actor(req), note));
});

/** POST /entries/:id/reject */
export const reject = wrap(async (req, res) => {
  const { note } = reviewSchema.parse(req.body ?? {});
  ok(res, await reviewEntry(idOf(req), 'reject', actor(req), note));
});

/** POST /entries/:id/review — back to waiting for review. */
export const sendToReview = wrap(async (req, res) => {
  const { note } = reviewSchema.parse(req.body ?? {});
  ok(res, await reviewEntry(idOf(req), 'review', actor(req), note));
});

/** POST /entries/:id/merge — into another entry of the list. */
export const merge = wrap(async (req, res) => {
  const input = mergeSchema.parse(req.body);
  await assertRecordsPermission(req, input.updateRecords);
  ok(
    res,
    await mergeInto([idOf(req)], input.targetId, actor(req), { updateRecords: input.updateRecords })
  );
});

/** POST /entries/:id/unmerge */
export const unmergeOne = wrap(async (req, res) => {
  ok(res, await unmerge(idOf(req)));
});

/** POST /entries/:id/pin and /unpin */
export const pin = wrap(async (req, res) => {
  ok(res, await pinEntries([idOf(req)], true));
});
export const unpin = wrap(async (req, res) => {
  ok(res, await pinEntries([idOf(req)], false));
});

/** DELETE /entries/:id — only when nothing uses it. */
export const remove = wrap(async (req, res) => {
  const result = await deleteEntries([idOf(req)]);
  if (result.deleted === 0) {
    throw new AppError(
      `It can’t be deleted: ${result.kept[0]?.reason ?? 'it’s in use'}. Reject it instead.`,
      409,
      'IN_USE'
    );
  }
  ok(res, result);
});

/** POST /entries/bulk — approve, reject, review, pin, unpin, merge or delete many. */
export const bulk = wrap(async (req, res) => {
  const input = bulkSchema.parse(req.body);
  await assertPermission(req, BULK_PERMISSION[input.action]);
  if (input.action === 'merge') await assertRecordsPermission(req, input.updateRecords);
  ok(res, await runBulk(input, actor(req)));
});

/** GET /groups — the contextual lists, by kind. */
export const groups = wrap(async (_req, res) => {
  ok(res, await groupsOverview());
});

/** GET /groups/:key — one contextual list. */
export const group = wrap(async (req, res) => {
  ok(res, await groupDetail(String(req.params.key)));
});

/** PUT /groups/:key — a contextual list's entries, in order. */
export const setGroup = wrap(async (req, res) => {
  ok(res, await setGroupItems(String(req.params.key), setGroupSchema.parse(req.body), actor(req)));
});

/** GET /rebuild — the rebuild running now, and the last one. */
export const rebuild = wrap(async (_req, res) => {
  ok(res, await rebuildStatus());
});

/** POST /rebuild — read every record and rebuild the lists now. */
export const startRebuild = wrap(async (req, res) => {
  ok(res, await requestRebuild(actor(req)), 202);
});
