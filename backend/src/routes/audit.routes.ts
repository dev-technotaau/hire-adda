import { Role } from '@prisma/client';
import { Router } from 'express';
import * as ctrl from '../controllers/audit.controller';
import { audit } from '../middleware/audit';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import { requireAnyPermission, requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';

/**
 * The audit page's API: /api/v1/admin/audit (controllers/audit.controller.ts).
 * The older /api/v1/admin/audit-logs stays for the pages that call it.
 */
const router = Router();

router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
router.use(trackAdminActivity);

const view = requirePermission('platform.audit_logs.view');
const exporting = requirePermission('platform.audit_logs.export');
const manage = requirePermission('platform.audit_logs.manage');

// Reading
router.get('/meta', view, ctrl.meta);
router.get('/entries', view, ctrl.entries);
router.get('/entries/:id', view, ctrl.entry);
router.get('/history/:entityId', view, ctrl.history);
// A candidate's or employer's activity is also open to their own activity keys
router.get(
  '/people/:userId',
  requireAnyPermission(
    'platform.audit_logs.view',
    'users.candidates.activity.audit',
    'users.employers.activity.audit'
  ),
  ctrl.person
);
router.get('/dashboard', view, ctrl.dashboard);
router.get('/live', view, ctrl.live);
router.post('/verify', view, audit('AUDIT_LOG_VERIFIED', 'AuditLog'), ctrl.verify);

// Saved views
router.get('/views', view, ctrl.views);
router.post(
  '/views',
  view,
  audit('AUDIT_SAVED_VIEW_CREATE', 'AuditSavedView'),
  ctrl.createSavedView
);
router.patch(
  '/views/:id',
  view,
  audit('AUDIT_SAVED_VIEW_UPDATE', 'AuditSavedView'),
  ctrl.updateSavedView
);
router.delete(
  '/views/:id',
  view,
  audit('AUDIT_SAVED_VIEW_DELETE', 'AuditSavedView'),
  ctrl.deleteSavedView
);

// Exports (the service writes AUDIT_LOG_EXPORTED and AUDIT_LOG_EXPORT_DOWNLOADED)
router.get('/exports', exporting, ctrl.exportsList);
router.post(
  '/exports',
  exporting,
  audit('AUDIT_LOG_EXPORTED', 'AuditExport', { failuresOnly: true }),
  ctrl.createExport
);
router.get('/exports/:id/download', exporting, ctrl.downloadExport);
// Any staff table downloaded in the browser (its own view key already let them see it)
router.post('/client-export', audit('DATA_EXPORTED', 'DataTable'), ctrl.clientExport);

// Retention, legal holds and archives
router.get('/retention', view, ctrl.retention);
router.put(
  '/retention',
  manage,
  audit('AUDIT_RETENTION_UPDATE', 'SystemConfig'),
  ctrl.updateRetention
);
router.get('/holds', view, ctrl.holds);
router.post(
  '/holds',
  manage,
  audit('AUDIT_LEGAL_HOLD_CREATE', 'AuditLegalHold'),
  ctrl.createLegalHold
);
router.post(
  '/holds/:id/release',
  manage,
  audit('AUDIT_LEGAL_HOLD_RELEASE', 'AuditLegalHold'),
  ctrl.releaseLegalHold
);
router.get('/archives', view, ctrl.archives);
router.post(
  '/archives/:id/restore',
  manage,
  audit('AUDIT_ARCHIVE_RESTORED', 'AuditArchive'),
  ctrl.restore
);

// Integrity
router.get('/integrity', view, ctrl.integrity);
router.post(
  '/integrity/run',
  manage,
  audit('AUDIT_INTEGRITY_CHECK_STARTED', 'AuditIntegrityRun'),
  ctrl.runIntegrity
);

// Alerts and streaming
router.get('/settings', manage, ctrl.settings);
router.put(
  '/settings',
  manage,
  audit('AUDIT_SETTINGS_UPDATE', 'SystemConfig'),
  ctrl.updateSettings
);
router.post('/settings/test', manage, audit('AUDIT_STREAM_TEST', 'SystemConfig'), ctrl.test);

export default router;
