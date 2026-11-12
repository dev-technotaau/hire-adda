import type { Request, Response, NextFunction } from 'express';
import {
  verificationService,
  type CompanyDocumentFiles,
  type ReviewerScope,
} from '../services/verification.service';
import { AppError } from '../middleware/error';
import { assertPermission, hasPermission } from '../middleware/require-permission';
import prisma from '../config/prisma';
import {
  Role,
  VerificationDocumentKind,
  VerificationStatus,
  VerificationType,
} from '@prisma/client';
import { AuditService } from '../services/audit.service';
import { sendDocument } from '../utils/send-document';
import { readListSort } from '../utils/list-sort';
/**
 * Which subjects the caller may review.
 *
 * Returns undefined for a super-admin (no narrowing). For an admin it maps
 * their verifications.candidate.view / .employer.view grants onto the target
 * user roles, so the queue only ever contains requests they are permitted to
 * act on.
 */
async function reviewableSubjects(req: Request): Promise<Role[] | undefined> {
  if (req.user?.role === Role.SUPER_ADMIN) return undefined;
  const subjects: Role[] = [];
  if (await hasPermission(req, 'verifications.candidate.view')) subjects.push(Role.CANDIDATE);
  if (await hasPermission(req, 'verifications.employer.view')) subjects.push(Role.EMPLOYER);
  return subjects;
}

/**
 * True when the caller may receive the uploaded evidence at all.
 *
 * `verifications.documents.view` is the registry's most sensitive
 * verification key — the documents are passports, PAN cards, GST
 * certificates and payslips. Without it, payloads carry `documentRedacted`
 * instead of the file's name, and the document endpoint refuses, so the UI
 * can say "you do not have access to the document" rather than silently
 * render a request that appears to have no attachment.
 */
async function canSeeDocuments(req: Request): Promise<boolean> {
  if (req.user?.role === Role.SUPER_ADMIN) return true;
  return hasPermission(req, 'verifications.documents.view');
}

async function reviewerScope(req: Request): Promise<ReviewerScope> {
  return { subjects: await reviewableSubjects(req), canSeeDocuments: await canSeeDocuments(req) };
}

/**
 * The caller's grant for `action` on the subject of this request (whose
 * request it is). The routes admit either subject's key; this is what makes
 * "employer verifications only" mean something for each action.
 */
async function assertOnRequest(
  req: Request,
  requestId: string,
  action: 'view' | 'approve' | 'reject' | 'revoke'
): Promise<Role> {
  const target = await prisma.verificationRequest.findUnique({
    where: { id: requestId },
    select: { user: { select: { role: true } } },
  });
  if (!target) throw new AppError('Verification request not found', 404);
  const subject = target.user.role === Role.EMPLOYER ? 'employer' : 'candidate';
  await assertPermission(req, `verifications.${subject}.${action}`);
  return target.user.role;
}

function auditVerification(
  req: Request,
  action: string,
  entityId: string,
  details: Record<string, unknown>
): void {
  AuditService.log({
    action,
    entity: 'Verification',
    entityId,
    performedBy: req.user!.id,
    details: { method: req.method, url: req.originalUrl, ...details },
    ipAddress: req.ip || req.socket.remoteAddress,
    userAgent: req.get('User-Agent'),
  }).catch(() => {});
}

const paramId = (req: Request): string => {
  const id = req.params.id;
  if (typeof id !== 'string') throw new AppError('Invalid request ID', 400);
  return id;
};

/**
 * Whose verification this is: an employer's company verification belongs to
 * the company's account (its owner), whoever on the team files or follows
 * it (company.verification, checked by the route); anyone else's is their own.
 */
async function requesterId(req: Request): Promise<string> {
  if (req.user!.role !== Role.EMPLOYER) return req.user!.id;
  const { companyOwnerIdOf } = await import('../services/employer-context.service');
  return companyOwnerIdOf(req.employerContext ?? null, req.user!.id);
}

/**
 * Request Verification
 */
/**
 * The uploads by field (the route's `documentUpload`): the request's own
 * document, and a company account's papers for an identity request.
 */
function uploadedFiles(req: Request): {
  document?: Express.Multer.File;
  company: CompanyDocumentFiles;
} {
  const files = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>;
  return {
    document: files.document?.[0],
    company: {
      companyPan: files.companyPan?.[0],
      registrationDocument: files.registrationDocument?.[0],
      authorisationLetter: files.authorisationLetter?.[0],
    },
  };
}

export const requestVerification = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const { type, data } = req.body;

    if (!Object.values(VerificationType).includes(type)) {
      throw new AppError('Invalid verification type', 400);
    }

    const files = uploadedFiles(req);
    const request = await verificationService.requestVerification(
      await requesterId(req),
      type as VerificationType,
      files.document,
      data,
      files.company
    );

    res.status(201).json({
      status: 'success',
      data: { request },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Answer "changes requested": new details and/or a new document (the requester)
 */
export const resubmitVerification = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const files = uploadedFiles(req);
    const request = await verificationService.resubmitVerification(
      await requesterId(req),
      paramId(req),
      files.document,
      req.body?.data,
      files.company
    );
    res.status(200).json({ status: 'success', data: { request } });
  } catch (error) {
    next(error);
  }
};

/**
 * Get Pending Verifications (Admin)
 */
export const getPendingVerifications = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const page = req.query.page ? Number(req.query.page) : 1;
    const limit = req.query.limit ? Number(req.query.limit) : 10;

    // Narrow the queue to the subjects this reviewer holds. The route admits
    // either key, so without this a candidate-scoped reviewer was served
    // every company's GST submission — company name, GST number and the
    // uploaded evidence.
    const scope = await reviewerScope(req);
    const result = await verificationService.getPendingVerifications(
      page,
      limit,
      scope.subjects,
      scope.canSeeDocuments
    );

    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

/**
 * Review Verification Request (Admin)
 */
export const reviewVerification = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const { status, comments } = req.body;
    const requestId = paramId(req);

    if (
      ![
        VerificationStatus.APPROVED,
        VerificationStatus.REJECTED,
        VerificationStatus.REQUESTED_CHANGES,
      ].includes(status)
    ) {
      throw new AppError('Invalid status', 400);
    }

    // ── Per-subject, per-action permission ──
    // Two defects this closes:
    //   1. The route gates on the CANDIDATE key regardless of who submitted
    //      the request, so an admin scoped to candidates could approve a
    //      company's GST verification — the platform's highest-trust signal
    //      — while an admin scoped to employers could not review their own
    //      domain at all.
    //   2. `.approve` covered rejection too, leaving
    //      `verifications.{candidate,employer}.reject` enforcing nothing.
    await assertOnRequest(
      req,
      requestId,
      status === VerificationStatus.REJECTED ? 'reject' : 'approve'
    );

    const updatedRequest = await verificationService.reviewVerification(
      requestId,
      req.user.id,
      status as VerificationStatus,
      comments,
      {
        integrityConfirmed: req.body.integrityConfirmed === true,
        mergeUnclaimedIds: req.body.mergeUnclaimedIds,
        registryOverride: req.body.registryOverride === true,
        registryOverrideNote: req.body.registryOverrideNote ?? null,
      }
    );

    // Dynamic audit: log the specific action (approve/reject/request_changes)
    const auditAction =
      status === VerificationStatus.APPROVED
        ? 'VERIFICATION_APPROVE'
        : status === VerificationStatus.REJECTED
          ? 'VERIFICATION_REJECT'
          : 'VERIFICATION_REQUEST_CHANGES';
    auditVerification(req, auditAction, requestId, {
      status,
      comments,
      // Approved over a GST registry red flag (the reason is in the request's history)
      ...(req.body.registryOverride === true ? { registryOverride: true } : {}),
    });

    res.status(200).json({
      status: 'success',
      data: { request: updatedRequest },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Withdraw an approval (Admin). An employer's company verification takes the badge with it.
 */
export const revokeVerification = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const requestId = paramId(req);
    await assertOnRequest(req, requestId, 'revoke');
    const request = await verificationService.revokeVerification(
      requestId,
      req.user.id,
      req.body.reason
    );
    auditVerification(req, 'VERIFICATION_REVOKE', requestId, { reason: req.body.reason });
    res.status(200).json({ status: 'success', data: { request } });
  } catch (error) {
    next(error);
  }
};

/**
 * Take a company's verified badge off (Admin), however it was granted —
 * a GST/identity approval or a completed company claim.
 */
export const revokeCompanyVerification = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await assertPermission(req, 'verifications.employer.revoke');
    const userId = req.params.userId as string;
    const result = await verificationService.revokeCompanyVerification(
      userId,
      req.user.id,
      req.body.reason
    );
    auditVerification(req, 'VERIFICATION_REVOKE', userId, {
      scope: 'company',
      reason: req.body.reason,
      revokedRequestIds: result.revokedRequestIds,
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

/**
 * Get user's own verifications
 */
export const getMyVerifications = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const subjectId = await requesterId(req);
    const [verifications, summary] = await Promise.all([
      verificationService.getUserVerifications(subjectId),
      verificationService.getVerificationSummary(subjectId),
    ]);
    res.status(200).json({ status: 'success', data: { verifications, summary } });
  } catch (error) {
    next(error);
  }
};

/**
 * Get all verifications with filters (Admin)
 */
export const getAllVerifications = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const filters = {
      type: req.query.type as string | undefined,
      status: req.query.status as string | undefined,
      priority: req.query.priority as string | undefined,
      subject: req.query.subject as string | undefined,
      search: req.query.search as string | undefined,
      overdue: req.query.overdue === 'true',
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      sort: readListSort(req.query),
    };
    const scope = await reviewerScope(req);
    const result = await verificationService.getAllVerifications(
      filters,
      scope.subjects,
      scope.canSeeDocuments
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

/**
 * One request with its history, the account's other requests and the checks (Admin)
 */
export const getVerificationDetail = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const requestId = paramId(req);
    await assertOnRequest(req, requestId, 'view');
    const detail = await verificationService.getVerificationDetail(
      requestId,
      await reviewerScope(req)
    );
    res.status(200).json({ status: 'success', data: detail });
  } catch (error) {
    next(error);
  }
};

/**
 * The evidence itself, sent by the API (the requester's own, or a reviewer
 * with the subject's view grant and `verifications.documents.view`).
 */
export const getVerificationDocument = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const requestId = paramId(req);
    const isAdmin = req.user.role === Role.ADMIN || req.user.role === Role.SUPER_ADMIN;
    // One of the company's papers (validated by verificationDocumentSchema)
    const kind =
      typeof req.query.kind === 'string' &&
      (Object.values(VerificationDocumentKind) as string[]).includes(req.query.kind)
        ? (req.query.kind as VerificationDocumentKind)
        : undefined;
    const file = await verificationService.getDocumentFile(
      requestId,
      { id: isAdmin ? req.user.id : await requesterId(req), role: req.user.role as Role },
      isAdmin ? await reviewerScope(req) : null,
      kind
    );
    if (isAdmin) {
      auditVerification(req, 'VERIFICATION_DOCUMENT_VIEW', requestId, kind ? { kind } : {});
    }
    sendDocument(res, file);
  } catch (error) {
    next(error);
  }
};

/** The company a GST re-check route is about (validated as a UUID by the route's schema). */
const companyParam = (req: Request): string => {
  const id = req.params.companyId;
  if (typeof id !== 'string') throw new AppError('Invalid company ID', 400);
  return id;
};

/**
 * Super admin: verified companies due a GSTIN re-check, with the registry's
 * stored answer for each. Nothing is looked up here.
 */
export const getGstRechecks = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const { listGstRechecksDue, GST_RECHECK_DAYS } =
      await import('../services/gst-recheck.service');
    const { registryConfigured, GST_PORTAL_SEARCH_URL } =
      await import('../services/legal-registry.service');
    const items = await listGstRechecksDue();
    res.status(200).json({
      status: 'success',
      data: {
        items,
        recheckDays: GST_RECHECK_DAYS,
        registryConfigured: registryConfigured(),
        portalUrl: GST_PORTAL_SEARCH_URL,
      },
    });
  } catch (error) {
    next(error);
  }
};

/** Super admin: re-check one company's GSTIN with the registry (one paid lookup). */
export const gstRecheckRegistry = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { recheckWithRegistry } = await import('../services/gst-recheck.service');
    const result = await recheckWithRegistry(companyParam(req), req.user.id);
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

/** Super admin: record a GSTIN re-check done by hand on the GST portal. */
export const gstRecheckManual = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { recordManualRecheck } = await import('../services/gst-recheck.service');
    const recheck = await recordManualRecheck(companyParam(req), req.user.id, {
      status: req.body.status,
      note: req.body.note,
    });
    res.status(201).json({ status: 'success', data: { recheck } });
  } catch (error) {
    next(error);
  }
};

/**
 * Get verification statistics (Admin)
 */
export const getVerificationStats = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const stats = await verificationService.getVerificationStats(await reviewableSubjects(req));
    res.status(200).json({ status: 'success', data: stats });
  } catch (error) {
    next(error);
  }
};

/**
 * Escalate verification (Admin)
 */
export const escalateVerification = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const requestId = paramId(req);
    await assertOnRequest(req, requestId, 'approve');
    const { reason } = req.body;
    const result = await verificationService.escalateVerification(requestId, req.user.id, reason);
    res.status(200).json({ status: 'success', data: { request: result } });
  } catch (error) {
    next(error);
  }
};

/**
 * Send employment verification contact email (Admin)
 */
export const sendEmploymentContact = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { contactName, contactEmail, companyName, candidateName, employmentPeriod, role } =
      req.body;
    if (
      !contactName ||
      !contactEmail ||
      !companyName ||
      !candidateName ||
      !employmentPeriod ||
      !role
    ) {
      throw new AppError('All contact fields are required', 400);
    }
    const requestId = paramId(req);
    await assertOnRequest(req, requestId, 'approve');
    const result = await verificationService.sendEmploymentVerificationContact(
      requestId,
      req.user.id,
      { contactName, contactEmail, companyName, candidateName, employmentPeriod, role }
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

/**
 * Process employer response to employment verification (Public)
 */
export const processEmploymentResponse = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { token } = req.params;
    const { action, comments } = req.body;
    if (!token) throw new AppError('Token is required', 400);
    if (!['confirm', 'deny'].includes(action)) {
      throw new AppError('Action must be confirm or deny', 400);
    }
    const result = await verificationService.processEmployerResponse(
      token as string,
      action,
      comments
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

/**
 * Set SLA deadline (Admin)
 */
export const setSlaDeadline = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { deadline } = req.body;
    if (!deadline) throw new AppError('Deadline is required', 400);
    const requestId = paramId(req);
    await assertOnRequest(req, requestId, 'approve');
    const result = await verificationService.setSlaDeadline(requestId, req.user.id, deadline);
    auditVerification(req, 'VERIFICATION_SLA_SET', requestId, { deadline });
    res.status(200).json({ status: 'success', data: { request: result } });
  } catch (error) {
    next(error);
  }
};

/**
 * Set approval chain (Admin)
 */
export const setApprovalChain = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { chain } = req.body;
    if (!Array.isArray(chain) || chain.length === 0) {
      throw new AppError('Approval chain is required', 400);
    }
    const requestId = paramId(req);
    await assertOnRequest(req, requestId, 'approve');
    const result = await verificationService.setApprovalChain(
      requestId,
      chain,
      req.user.id,
      req.user.role as Role
    );
    auditVerification(req, 'VERIFICATION_CHAIN_SET', requestId, { levels: chain.length });
    res.status(200).json({ status: 'success', data: { request: result } });
  } catch (error) {
    next(error);
  }
};

/**
 * Remove the approval chain, so the request is decided directly (Admin)
 */
export const clearApprovalChain = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const requestId = paramId(req);
    await assertOnRequest(req, requestId, 'approve');
    const result = await verificationService.clearApprovalChain(requestId, {
      id: req.user.id,
      role: req.user.role as Role,
    });
    auditVerification(req, 'VERIFICATION_CHAIN_CLEAR', requestId, {});
    res.status(200).json({ status: 'success', data: { request: result } });
  } catch (error) {
    next(error);
  }
};

/**
 * Admins who can be put in this request's approval chain (Admin)
 */
export const getEligibleApprovers = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const requestId = paramId(req);
    await assertOnRequest(req, requestId, 'approve');
    const approvers = await verificationService.eligibleApprovers(requestId);
    res.status(200).json({ status: 'success', data: { approvers } });
  } catch (error) {
    next(error);
  }
};

/**
 * Approve at current level (Admin)
 */
export const approveAtLevel = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const { comments } = req.body;
    const requestId = paramId(req);
    // The last level grants the badge: the same grant a direct approval needs
    await assertOnRequest(req, requestId, 'approve');
    const result = await verificationService.approveAtLevel(requestId, req.user.id, comments, {
      integrityConfirmed: req.body.integrityConfirmed === true,
      mergeUnclaimedIds: req.body.mergeUnclaimedIds,
      registryOverride: req.body.registryOverride === true,
      registryOverrideNote: req.body.registryOverrideNote ?? null,
    });
    res.status(200).json({ status: 'success', data: { request: result } });
  } catch (error) {
    next(error);
  }
};

/**
 * The GST registry's answer for a request's GSTIN (company integrity): the
 * stored one, or a fresh lookup with `force`.
 */
export const registryLookup = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const requestId = paramId(req);
    await assertOnRequest(req, requestId, 'view');
    const result = await verificationService.registryLookup(requestId, req.body?.force === true);
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};
