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

const router = Router();

// All routes require authentication and EMPLOYER role
router.use(protect, restrictTo(Role.EMPLOYER));
// The company's lists, shared by its team (members need to search the CV database)
router.use(requireTeamPermission('candidates.search'));

// List CRUD
router.post('/', validate({ body: createListSchema }), candidateListController.createList);
router.get('/', candidateListController.getLists);
router.get('/:listId', candidateListController.getList);
router.put('/:listId', validate({ body: updateListSchema }), candidateListController.updateList);
router.delete('/:listId', candidateListController.deleteList);

// List member management
router.post(
  '/:listId/candidates',
  validate({ body: addCandidatesToListSchema }),
  candidateListController.addCandidatesToList
);
router.delete('/:listId/candidates/:candidateId', candidateListController.removeCandidateFromList);
router.patch(
  '/:listId/candidates/:candidateId/notes',
  validate({ body: updateMemberNotesSchema }),
  candidateListController.updateMemberNotes
);

export default router;
