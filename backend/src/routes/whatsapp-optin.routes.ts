import { Router } from 'express';
import { protect } from '../middleware/auth';
import * as optinCtrl from '../controllers/whatsapp-optin.controller';
import { audit } from '../middleware/audit';

const router = Router();

// Logged-in user self-serve WhatsApp opt-in/out for THEIR OWN number.
// No SUPER_ADMIN gate — this acts only on the caller's own contact record.
router.use(protect);

// Their own choice, so Settings can show the switch as it is
router.get('/', optinCtrl.getOptIn);
router.post('/', audit('WHATSAPP_OPT_IN_SET', 'User'), optinCtrl.setOptIn);

export default router;
