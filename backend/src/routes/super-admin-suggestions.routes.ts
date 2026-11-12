import { Router } from 'express';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { audit } from '../middleware/audit';
import { validate } from '../validators/validate';
import * as ctrl from '../controllers/suggestions-admin.controller';
import {
  bulkSchema,
  createEntrySchema,
  entryListQuerySchema,
  entryUsesQuerySchema,
  importEntriesSchema,
  mergeSchema,
  reviewSchema,
  setGroupSchema,
  updateEntrySchema,
} from '../services/suggestions/admin';

/**
 * /api/v1/super-admin/suggestions: the suggestion lists behind every typed
 * field, and the contextual lists the forms show first
 * (services/suggestions, 11 Nov 2026).
 *
 * Admins and super admins with MFA:
 *  - `suggestions.view`    every list, entry, use and history;
 *  - `suggestions.review`  approve, reject, send back to review;
 *  - `suggestions.edit`    add, rename, pin, merge, unmerge, contextual lists;
 *  - `suggestions.delete`  delete entries nothing uses;
 *  - `suggestions.records` also change a spelling in the records that hold it;
 *  - `suggestions.rebuild` read every record and rebuild the lists now.
 * Bulk actions check the permission of the action they carry.
 */
const router = Router();
router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
router.use(trackAdminActivity);

const ENTITY = 'SuggestionEntry';
const view = requirePermission('suggestions.view');
const review = requirePermission('suggestions.review');
const edit = requirePermission('suggestions.edit');

const idParams = z.object({ id: z.string().uuid() });
const groupParams = z.object({
  key: z
    .string()
    .max(120)
    .regex(/^[A-Za-z0-9_.-]+$/),
});

router.get('/overview', view, ctrl.overview);

router.get('/entries', view, validate({ query: entryListQuerySchema }), ctrl.list);
router.post(
  '/entries',
  edit,
  validate({ body: createEntrySchema }),
  audit('SUGGESTION_CREATE', ENTITY),
  ctrl.create
);
router.post(
  '/entries/import',
  edit,
  validate({ body: importEntriesSchema }),
  audit('SUGGESTION_IMPORT', ENTITY),
  ctrl.importMany
);
// The action's own permission is checked in the handler
router.post(
  '/entries/bulk',
  view,
  validate({ body: bulkSchema }),
  audit('SUGGESTION_BULK', ENTITY),
  ctrl.bulk
);

router.get('/entries/:id', view, validate({ params: idParams }), ctrl.detail);
router.get(
  '/entries/:id/uses',
  view,
  validate({ params: idParams, query: entryUsesQuerySchema }),
  ctrl.uses
);
router.get('/entries/:id/history', view, validate({ params: idParams }), ctrl.history);
router.patch(
  '/entries/:id',
  edit,
  validate({ params: idParams, body: updateEntrySchema }),
  audit('SUGGESTION_UPDATE', ENTITY),
  ctrl.update
);
router.post(
  '/entries/:id/approve',
  review,
  validate({ params: idParams, body: reviewSchema }),
  audit('SUGGESTION_APPROVE', ENTITY),
  ctrl.approve
);
router.post(
  '/entries/:id/reject',
  review,
  validate({ params: idParams, body: reviewSchema }),
  audit('SUGGESTION_REJECT', ENTITY),
  ctrl.reject
);
router.post(
  '/entries/:id/review',
  review,
  validate({ params: idParams, body: reviewSchema }),
  audit('SUGGESTION_SEND_TO_REVIEW', ENTITY),
  ctrl.sendToReview
);
router.post(
  '/entries/:id/merge',
  edit,
  validate({ params: idParams, body: mergeSchema }),
  audit('SUGGESTION_MERGE', ENTITY),
  ctrl.merge
);
router.post(
  '/entries/:id/unmerge',
  edit,
  validate({ params: idParams }),
  audit('SUGGESTION_UNMERGE', ENTITY),
  ctrl.unmergeOne
);
router.post(
  '/entries/:id/pin',
  edit,
  validate({ params: idParams }),
  audit('SUGGESTION_PIN', ENTITY),
  ctrl.pin
);
router.post(
  '/entries/:id/unpin',
  edit,
  validate({ params: idParams }),
  audit('SUGGESTION_UNPIN', ENTITY),
  ctrl.unpin
);
router.delete(
  '/entries/:id',
  requirePermission('suggestions.delete'),
  validate({ params: idParams }),
  audit('SUGGESTION_DELETE', ENTITY),
  ctrl.remove
);

router.get('/groups', view, ctrl.groups);
router.get('/groups/:key', view, validate({ params: groupParams }), ctrl.group);
router.put(
  '/groups/:key',
  edit,
  validate({ params: groupParams, body: setGroupSchema }),
  audit('SUGGESTION_GROUP_UPDATE', 'SuggestionGroup', { idParam: 'key' }),
  ctrl.setGroup
);

router.get('/rebuild', view, ctrl.rebuild);
router.post(
  '/rebuild',
  requirePermission('suggestions.rebuild'),
  audit('SUGGESTION_REBUILD', ENTITY),
  ctrl.startRebuild
);

export default router;
