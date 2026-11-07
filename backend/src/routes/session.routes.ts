import { Router } from 'express';
import { protect } from '../middleware/auth';
import { mfaLimiter } from '../middleware/rate-limit';
import { validate } from '../validators/validate';
import { revokeOtherSessionsSchema } from '../schemas/session.schema';
import * as sessionController from '../controllers/session.controller';
import { audit } from '../middleware/audit';

const router = Router();
router.use(protect);

router.get('/', sessionController.listSessions);
router.get('/reauth', sessionController.getReauthMethods);
router.post(
  '/reauth/email-code',
  mfaLimiter,
  audit('AUTH_REAUTH_CODE_SEND', 'User'),
  sessionController.sendReauthCode
);
router.delete('/:id', audit('SESSION_REVOKE', 'Session'), sessionController.revokeSession);
// Revoke all other sessions: takes the password or a verification code.
router.delete(
  '/',
  mfaLimiter,
  validate(revokeOtherSessionsSchema),
  audit('SESSIONS_REVOKE_ALL', 'User'),
  sessionController.revokeAllSessions
);

export default router;
