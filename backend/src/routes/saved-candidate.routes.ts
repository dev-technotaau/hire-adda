import { Router } from 'express';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireTeamPermission } from '../middleware/team-permission';
import * as savedCandidateController from '../controllers/saved-candidate.controller';
import { Role } from '@prisma/client';

const router = Router();

router.use(protect);
router.use(restrictTo(Role.EMPLOYER));
// Each person's own saved candidates; team members need to search the CV database
router.use(requireTeamPermission('candidates.search'));

router.post('/:id/toggle', savedCandidateController.toggleSave);
router.get('/', savedCandidateController.listSaved);
router.patch('/:id/notes', savedCandidateController.updateNotes);

export default router;
