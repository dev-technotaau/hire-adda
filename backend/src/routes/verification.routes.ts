import { requireTeamPermission } from '../middleware/team-permission';
import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import multer from 'multer';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaForAdmins } from '../middleware/require-mfa';
import { trackAdminActivity } from '../middleware/admin-activity';
import { requireAnyPermission } from '../middleware/require-permission';
import { employmentResponseLimiter, verificationSubmitLimiter } from '../middleware/rate-limit';
import { AppError } from '../middleware/error';
import * as verificationController from '../controllers/verification.controller';
import { Role } from '@prisma/client';
import { validate } from '../validators/validate';
import {
  requestVerificationSchema,
  resubmitVerificationSchema,
  reviewVerificationSchema,
  escalateVerificationSchema,
  revokeVerificationSchema,
  revokeCompanyVerificationSchema,
  verificationIdSchema,
  verificationDocumentSchema,
  gstRecheckRegistrySchema,
  gstRecheckManualSchema,
  setSlaDeadlineSchema,
  setApprovalChainSchema,
  approveAtLevelSchema,
  employmentContactSchema,
  employmentResponseSchema,
  listVerificationsSchema,
} from '../schemas/verification.schema';
import { audit } from '../middleware/audit';

const router = Router();

// Records admin mutations for the control centre's activity feed. The
// middleware resolves the caller's role at RESPONSE time, so it is safe
// here even though this router applies `protect` per-route.
router.use(trackAdminActivity);

// Configure Multer
const storage = multer.memoryStorage();
const ALLOWED_DOCUMENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
];

class UnsupportedFile extends Error {
  constructor(readonly field: string) {
    super('Unsupported file type');
  }
}

/**
 * The file fields: the request's own document (a GST certificate or a
 * person's ID), and a company account's papers on an identity request.
 */
const DOCUMENT_FIELDS = [
  { name: 'document', maxCount: 1 },
  { name: 'companyPan', maxCount: 1 },
  { name: 'registrationDocument', maxCount: 1 },
  { name: 'authorisationLetter', maxCount: 1 },
];

const upload = multer({
  storage,
  // 5 MB a file, one file a field
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: DOCUMENT_FIELDS.length,
    fields: 10,
    fieldSize: 16 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_DOCUMENT_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new UnsupportedFile(file.fieldname));
    }
  },
});

/** A 400 the form shows next to the file field. */
function documentError(message: string, field = 'document'): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field, message, code: 'custom' }];
  return err;
}

/** The document uploads, with upload errors turned into messages people can act on. */
const documentUpload: RequestHandler = (req: Request, res: Response, next: NextFunction) =>
  upload.fields(DOCUMENT_FIELDS)(req, res, (err?: unknown) => {
    if (!err) return next();
    if (err instanceof UnsupportedFile) {
      return next(documentError('Upload a PDF, JPG, PNG or WebP file', err.field));
    }
    if (err instanceof multer.MulterError) {
      const field = DOCUMENT_FIELDS.some((f) => f.name === err.field) ? err.field : undefined;
      return next(
        documentError(
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Each document must be 5 MB or smaller'
            : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
              ? 'Attach one file for each document'
              : 'The upload could not be read. Please try again.',
          field
        )
      );
    }
    return next(err);
  });

const ADMINS = restrictTo(Role.ADMIN, Role.SUPER_ADMIN);
const CAN_VIEW = requireAnyPermission(
  'verifications.candidate.view',
  'verifications.employer.view'
);
const CAN_APPROVE = requireAnyPermission(
  'verifications.candidate.approve',
  'verifications.employer.approve'
);

// Public: Employer response to employment verification (no auth required)
router.post(
  '/employment-response/:token',
  employmentResponseLimiter,
  validate(employmentResponseSchema),
  audit('VERIFICATION_EMPLOYMENT_RESPONSE', 'Verification', { anonymous: true }),
  verificationController.processEmploymentResponse
);

router.use(protect);
// Admins need MFA here too; candidates and employers are unaffected.
router.use(requireMfaForAdmins);

// User: Request Verification
router.post(
  '/request',
  requireTeamPermission('company.verification'),
  verificationSubmitLimiter,
  documentUpload,
  validate(requestVerificationSchema),
  audit('VERIFICATION_REQUEST', 'Verification'),
  verificationController.requestVerification
);

// User: answer "changes requested" with new details and/or a new document
router.post(
  '/:id/resubmit',
  requireTeamPermission('company.verification'),
  verificationSubmitLimiter,
  documentUpload,
  validate(resubmitVerificationSchema),
  audit('VERIFICATION_RESUBMIT', 'Verification'),
  verificationController.resubmitVerification
);

// Admin: Get Pending
router.get('/pending', ADMINS, CAN_VIEW, verificationController.getPendingVerifications);

// Admin: Review Request
router.post(
  '/:id/review',
  ADMINS,
  CAN_APPROVE,
  validate(reviewVerificationSchema),
  audit('VERIFICATION_REVIEW', 'Verification', { failuresOnly: true }),
  verificationController.reviewVerification
);

// Admin: withdraw an approval (an employer's takes the company badge with it)
router.post(
  '/:id/revoke',
  ADMINS,
  requireAnyPermission('verifications.candidate.revoke', 'verifications.employer.revoke'),
  validate(revokeVerificationSchema),
  audit('VERIFICATION_REVOKE', 'Verification', { failuresOnly: true }),
  verificationController.revokeVerification
);

// Admin: take a company's verified badge off, however it was granted
router.post(
  '/company/:userId/revoke',
  ADMINS,
  requireAnyPermission('verifications.employer.revoke'),
  validate(revokeCompanyVerificationSchema),
  audit('VERIFICATION_REVOKE', 'Verification', { failuresOnly: true }),
  verificationController.revokeCompanyVerification
);

// User: Get my verifications
router.get(
  '/mine',
  requireTeamPermission('company.verification'),
  verificationController.getMyVerifications
);

// Admin: Get all verifications (not just pending)
router.get(
  '/all',
  ADMINS,
  CAN_VIEW,
  validate(listVerificationsSchema),
  verificationController.getAllVerifications
);

// Admin: Verification stats
router.get('/stats', ADMINS, CAN_VIEW, verificationController.getVerificationStats);

// Admin: Escalate verification
router.post(
  '/:id/escalate',
  ADMINS,
  CAN_APPROVE,
  validate(escalateVerificationSchema),
  audit('VERIFICATION_ESCALATE', 'Verification'),
  verificationController.escalateVerification
);

// Admin: Send employment verification contact email
router.post(
  '/:id/employment-contact',
  ADMINS,
  CAN_APPROVE,
  validate(employmentContactSchema),
  audit('EMPLOYMENT_VERIFICATION_CONTACT', 'Verification'),
  verificationController.sendEmploymentContact
);

// Admin: SLA & Approval Chain
router.patch(
  '/:id/sla',
  ADMINS,
  CAN_APPROVE,
  validate(setSlaDeadlineSchema),
  audit('VERIFICATION_SLA_SET', 'Verification', { failuresOnly: true }),
  verificationController.setSlaDeadline
);
router.post(
  '/:id/approval-chain',
  ADMINS,
  CAN_APPROVE,
  validate(setApprovalChainSchema),
  audit('VERIFICATION_CHAIN_SET', 'Verification', { failuresOnly: true }),
  verificationController.setApprovalChain
);
router.delete(
  '/:id/approval-chain',
  ADMINS,
  CAN_APPROVE,
  validate(verificationIdSchema),
  audit('VERIFICATION_CHAIN_CLEAR', 'Verification', { failuresOnly: true }),
  verificationController.clearApprovalChain
);
router.get(
  '/:id/approvers',
  ADMINS,
  CAN_APPROVE,
  validate(verificationIdSchema),
  verificationController.getEligibleApprovers
);
router.post(
  '/:id/approve-level',
  ADMINS,
  CAN_APPROVE,
  validate(approveAtLevelSchema),
  audit('VERIFICATION_LEVEL_APPROVE', 'Verification'),
  verificationController.approveAtLevel
);

// Ask the GST registry about the request's GSTIN (company integrity). A paid
// lookup when a provider is configured: kept, so it isn't repeated.
router.post(
  '/:id/registry',
  ADMINS,
  requireAnyPermission('verifications.employer.approve', 'verifications.employer.view'),
  validate(verificationIdSchema),
  audit('VERIFICATION_REGISTRY_LOOKUP', 'Verification'),
  verificationController.registryLookup
);

// Super admins: verified companies due a GSTIN re-check, and the two ways to
// check one. The schedule only lists and alerts; the registry (a paid lookup)
// is asked only when a super admin chooses it. Before the `:id` routes.
const SUPER_ADMINS = restrictTo(Role.SUPER_ADMIN);
router.get('/gst-rechecks', SUPER_ADMINS, verificationController.getGstRechecks);
router.post(
  '/gst-rechecks/:companyId/registry',
  SUPER_ADMINS,
  validate(gstRecheckRegistrySchema),
  audit('GST_RECHECK_REGISTRY', 'CompanyProfile'),
  verificationController.gstRecheckRegistry
);
router.post(
  '/gst-rechecks/:companyId/manual',
  SUPER_ADMINS,
  validate(gstRecheckManualSchema),
  audit('GST_RECHECK_MANUAL', 'CompanyProfile'),
  verificationController.gstRecheckManual
);

// The evidence: the requester's own, or a reviewer with the Documents grant
// (?kind=… for one of a company's papers). After the static GETs above, so
// `/mine`, `/all`… never match `:id`.
router.get(
  '/:id/document',
  requireTeamPermission('company.verification'),
  validate(verificationDocumentSchema),
  verificationController.getVerificationDocument
);

// Admin: one request with its history and checks
router.get(
  '/:id',
  ADMINS,
  CAN_VIEW,
  validate(verificationIdSchema),
  verificationController.getVerificationDetail
);

export default router;
