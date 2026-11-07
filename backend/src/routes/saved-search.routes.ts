import { Router } from 'express';
import { protect } from '../middleware/auth';
import * as savedSearchController from '../controllers/saved-search.controller';
import { validate } from '../validators/validate';
import { saveSearchSchema, updateSavedSearchSchema } from '../schemas/saved-search.schema';
import { audit } from '../middleware/audit';

const router = Router();

router.use(protect);

router.post(
  '/',
  validate(saveSearchSchema),
  audit('SAVED_SEARCH_CREATE', 'SavedSearch'),
  savedSearchController.saveSearch
);
router.get('/', savedSearchController.listSavedSearches);
router.put(
  '/:id',
  validate(updateSavedSearchSchema),
  audit('SAVED_SEARCH_UPDATE', 'SavedSearch'),
  savedSearchController.updateSavedSearch
);
router.delete(
  '/:id',
  audit('SAVED_SEARCH_DELETE', 'SavedSearch'),
  savedSearchController.deleteSavedSearch
);

export default router;
