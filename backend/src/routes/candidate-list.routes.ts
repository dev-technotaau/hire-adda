import { Router } from 'express';
import * as candidateListController from '../controllers/candidate-list.controller';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireTeamPermission } from '../middleware/team-permission';
import { validate } from '../validators/validate';
import {
  createListSchema,
  updateListSchema,
  addCandidatesToListSchema,
  updateMemberNotesSchema,
} from '../schemas/candidate-list.schema';
import { Role } from '@prisma/client';
import { audit } from '../middleware/audit';

const router = Router();

// All routes require authentication and EMPLOYER role
router.use(protect, restrictTo(Role.EMPLOYER));
// The company's lists, shared by its team (members need to search the CV database)
router.use(requireTeamPermission('candidates.search'));

// List CRUD
router.post(
  '/',
  validate({ body: createListSchema }),
  audit('CANDIDATE_LIST_CREATE', 'CandidateList'),
  candidateListController.createList
);
router.get('/', candidateListController.getLists);
router.get('/:listId', candidateListController.getList);
router.put(
  '/:listId',
  validate({ body: updateListSchema }),
  audit('CANDIDATE_LIST_UPDATE', 'CandidateList'),
  candidateListController.updateList
);
router.delete(
  '/:listId',
  audit('CANDIDATE_LIST_DELETE', 'CandidateList'),
  candidateListController.deleteList
);

// List member management
router.post(
  '/:listId/candidates',
  validate({ body: addCandidatesToListSchema }),
  audit('CANDIDATE_LIST_ADD', 'CandidateList', { idParam: 'listId' }),
  candidateListController.addCandidatesToList
);
router.delete(
  '/:listId/candidates/:candidateId',
  audit('CANDIDATE_LIST_REMOVE', 'CandidateList', { idParam: 'listId' }),
  candidateListController.removeCandidateFromList
);
router.patch(
  '/:listId/candidates/:candidateId/notes',
  validate({ body: updateMemberNotesSchema }),
  audit('CANDIDATE_LIST_NOTES_UPDATE', 'CandidateList', { idParam: 'listId' }),
  candidateListController.updateMemberNotes
);

export default router;
