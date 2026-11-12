import { Router } from 'express';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireTeamPermission } from '../middleware/team-permission';
import * as savedCandidateController from '../controllers/saved-candidate.controller';
import { Role } from '@prisma/client';
import { audit } from '../middleware/audit';
import { validate } from '../validators/validate';
import {
  bulkRemoveSavedCandidatesSchema,
  bulkSaveCandidatesSchema,
} from '../schemas/saved-candidate.schema';

const router = Router();

router.use(protect);
router.use(restrictTo(Role.EMPLOYER));
// Each person's own saved candidates; team members need to search the CV database
router.use(requireTeamPermission('candidates.search'));

router.post(
  '/:id/toggle',
  audit('SAVED_CANDIDATE_TOGGLE', 'CandidateProfile'),
  savedCandidateController.toggleSave
);
// Save only (never removes, as toggling one already saved would)
router.post(
  '/bulk-save',
  validate(bulkSaveCandidatesSchema),
  audit('SAVED_CANDIDATES_BULK_SAVE', 'CandidateProfile'),
  savedCandidateController.bulkSave
);
// Remove only (never re-saves, as toggling one already gone would)
router.post(
  '/bulk-remove',
  validate(bulkRemoveSavedCandidatesSchema),
  audit('SAVED_CANDIDATES_BULK_REMOVE', 'CandidateProfile'),
  savedCandidateController.bulkRemove
);
router.get('/', savedCandidateController.listSaved);
router.patch(
  '/:id/notes',
  audit('SAVED_CANDIDATE_NOTES_UPDATE', 'CandidateProfile'),
  savedCandidateController.updateNotes
);

export default router;
