import {
  CompanyClaimEventType,
  CompanyClaimRequestStatus,
  CompanyClaimSubject,
  Prisma,
  TeamMemberStatus,
  VerificationStatus,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { listOrderBy, type ListSort } from '../utils/list-sort';
import crypto from 'crypto';
import path from 'path';
import { downloadFileFromR2, putBufferToR2 } from './storage.service';
import type { DecideClaimInput, ListClaimsQuery } from '../schemas/company-claim.schema';
import {
  CLAIM_TARGET_SELECT,
  DOCUMENT_FOLDER,
  INFO_LINK_DAYS,
  ONBOARD_LINK_DAYS,
  claimabilityOf,
  verifiedPanHolder,
  daysFromNow,
  discardFiles,
  newLinkToken,
  requestedItemsOf,
  type RequestedItem,
} from './company-claim.service';
import {
  claimApprovedEmail,
  claimExpiredEmail,
  claimInfoRequestedEmail,
  claimRejectedEmail,
} from '../templates/email/company-claim';
import { frontendUrl, sendClaimEmail } from './company-claim-notify';
import { forensicsOf } from '../utils/document-forensics';
import { emailDomainOf, isDisposableDomain, isFreeMailDomain } from '../utils/email-domain';
import { domainHealth } from '../utils/domain-health';
import { legalIdentityChecks } from '../utils/legal-identity';
import { companyDomainOf, nameSimilarity } from '../ingest/companies/resolve';
import { isIdentityBlocked, likeNameKey } from './company-identity.service';
import {
  REGISTRY_OVERRIDE_MIN_NOTE,
  cachedGstinLookup,
  registryChecks,
  registryConfigured,
  registryRedFlag,
} from './legal-registry.service';

/**
 * Company claims: the reviewers' side (Super Admin → Company Claims)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The queue, a claim with everything a reviewer weighs (the company, its
 * current owner account for a registered company, other claims, clashes of
 * GSTIN or CIN with other companies), the documents (sent by the API; each
 * opening is logged), and the three decisions. Each decision changes
 * the claim only from the states it allows, in one conditional update, so two
 * reviewers deciding at once can't both win.
 */

const S = CompanyClaimRequestStatus;
const REVIEWABLE: CompanyClaimRequestStatus[] = [S.SUBMITTED, S.RESUBMITTED];
const REJECTABLE: CompanyClaimRequestStatus[] = [
  S.SUBMITTED,
  S.RESUBMITTED,
  S.INFO_REQUESTED,
  S.APPROVED,
];
/** An approved claim not set up within this many days expires. */
export const ONBOARD_WINDOW_DAYS = 30;
/** Documents of a closed (rejected, expired, cancelled) claim are deleted after this many days. */
export const CLOSED_DOCUMENT_RETENTION_DAYS = 90;

const fullName = (first: string, last: string) => `${first} ${last}`.trim();

const LIST_SELECT = {
  id: true,
  reference: true,
  status: true,
  subject: true,
  firstName: true,
  lastName: true,
  email: true,
  designation: true,
  relationship: true,
  legalName: true,
  gstNumber: true,
  hasGst: true,
  emailDomainMatch: true,
  createdAt: true,
  updatedAt: true,
  reviewedAt: true,
  company: {
    select: { id: true, companyName: true, slug: true, logo: true, isVerified: true },
  },
  _count: { select: { documents: true } },
} satisfies Prisma.CompanyClaimSelect;

/** `columnSort`: a column picked in the table header; it wins over `q.sort`. */
export async function listClaims(q: ListClaimsQuery, columnSort?: ListSort) {
  const term = q.q?.trim();
  const where: Prisma.CompanyClaimWhereInput = {
    ...(q.status?.length ? { status: { in: q.status } } : {}),
    ...(q.subject ? { subject: q.subject } : {}),
    ...(q.companyId ? { companyId: q.companyId } : {}),
    ...(term
      ? {
          OR: [
            { reference: { equals: term.toUpperCase() } },
            { email: { contains: term.toLowerCase() } },
            { gstNumber: { equals: term.toUpperCase() } },
            { panNumber: { equals: term.toUpperCase() } },
            { legalName: { contains: term, mode: 'insensitive' } },
            { company: { companyName: { contains: term, mode: 'insensitive' } } },
            { firstName: { contains: term, mode: 'insensitive' } },
            { lastName: { contains: term, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [items, total, byStatus] = await Promise.all([
    prisma.companyClaim.findMany({
      where,
      select: LIST_SELECT,
      orderBy: listOrderBy<Prisma.CompanyClaimOrderByWithRelationInput>(
        columnSort,
        {
          reference: (o) => ({ reference: o }),
          company: (o) => ({ company: { companyName: o } }),
          claimant: (o) => [{ firstName: o }, { lastName: o }],
          subject: (o) => ({ subject: o }),
          status: (o) => ({ status: o }),
          documents: (o) => ({ documents: { _count: o } }),
          createdAt: (o) => ({ createdAt: o }),
          updatedAt: (o) => ({ updatedAt: o }),
        },
        { createdAt: q.sort === 'newest' ? 'desc' : 'asc' },
        (o) => ({ id: o })
      ),
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    }),
    prisma.companyClaim.count({ where }),
    prisma.companyClaim.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  const statusCounts = Object.fromEntries(byStatus.map((r) => [r.status, r._count._all]));
  return {
    items: items.map(({ _count, ...rest }) => ({ ...rest, documents: _count.documents })),
    total,
    page: q.page,
    limit: q.limit,
    totalPages: Math.max(1, Math.ceil(total / q.limit)),
    statusCounts,
  };
}

/** Admins' display names, for the timeline. */
async function namesOf(ids: Array<string | null | undefined>): Promise<Record<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!unique.length) return {};
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  return Object.fromEntries(
    users.map((u) => [u.id, `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email])
  );
}

export async function getClaim(id: string) {
  const claim = await prisma.companyClaim.findUnique({
    where: { id },
    include: {
      company: {
        select: {
          ...CLAIM_TARGET_SELECT,
          integrityStatus: true,
          panNumber: true,
          addressLine1: true,
          addressLine2: true,
          pincode: true,
          origin: true,
          createdAt: true,
          contactEmail: true,
          user: {
            select: {
              id: true,
              role: true,
              email: true,
              firstName: true,
              lastName: true,
              mobileNumber: true,
              isActive: true,
              isSuspended: true,
              isEmailVerified: true,
              mfaEnabled: true,
              createdAt: true,
              lastLoginAt: true,
            },
          },
        },
      },
      documents: {
        select: {
          id: true,
          kind: true,
          label: true,
          requestItemId: true,
          fileName: true,
          mimeType: true,
          sizeBytes: true,
          round: true,
          createdAt: true,
          sha256: true,
          forensics: true,
        },
        orderBy: [{ round: 'asc' }, { createdAt: 'asc' }],
      },
      events: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!claim) throw new AppError('Claim not found', 404);

  const [otherClaims, sameEmailOpen, legalClashes, ownerStats] = await Promise.all([
    prisma.companyClaim.findMany({
      where: { companyId: claim.companyId, id: { not: claim.id } },
      select: {
        id: true,
        reference: true,
        status: true,
        firstName: true,
        lastName: true,
        email: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
    prisma.companyClaim.count({
      where: {
        email: claim.email,
        id: { not: claim.id },
        companyId: { not: claim.companyId },
      },
    }),
    claim.gstNumber || claim.cinNumber
      ? prisma.companyProfile.findMany({
          where: {
            id: { not: claim.companyId },
            OR: [
              ...(claim.gstNumber ? [{ gstNumber: claim.gstNumber }] : []),
              ...(claim.cinNumber ? [{ cinNumber: claim.cinNumber }] : []),
            ],
          },
          select: { id: true, companyName: true, slug: true, gstNumber: true, cinNumber: true },
          take: 5,
        })
      : Promise.resolve([]),
    claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT && claim.company.userId
      ? Promise.all([
          prisma.employerTeamMember.count({
            where: {
              companyId: claim.companyId,
              status: { in: [TeamMemberStatus.ACTIVE, TeamMemberStatus.PENDING] },
            },
          }),
          prisma.jobPost.count({ where: { companyId: claim.companyId, origin: 'NATIVE' } }),
          prisma.verificationRequest.count({
            where: { userId: claim.company.userId, status: VerificationStatus.PENDING },
          }),
        ])
      : Promise.resolve(null),
  ]);
  const names = await namesOf([claim.reviewedBy, ...claim.events.map((e) => e.actorId)]);
  const integrity = await integritySignals(claim);
  const verdict = claimabilityOf(claim.company);
  const { user: owner, ...company } = claim.company;
  const ownerChanged =
    claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT &&
    company.userId !== claim.subjectUserId;

  return {
    claim: {
      ...omitSecrets(claim),
      requestedItems: requestedItemsOf(claim.requestedItems),
      reviewerName: claim.reviewedBy ? (names[claim.reviewedBy] ?? null) : null,
      onboardLinkActive: Boolean(
        claim.status === S.APPROVED &&
        claim.onboardTokenExpiresAt &&
        claim.onboardTokenExpiresAt.getTime() > Date.now()
      ),
      infoLinkActive: Boolean(
        claim.status === S.INFO_REQUESTED &&
        claim.infoTokenExpiresAt &&
        claim.infoTokenExpiresAt.getTime() > Date.now()
      ),
      accountSetupStarted: Boolean(claim.pendingEmail),
    },
    company,
    owner: claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT ? owner : null,
    ownerStats: ownerStats
      ? { teamSeats: ownerStats[0], nativeJobs: ownerStats[1], pendingVerifications: ownerStats[2] }
      : null,
    documents: claim.documents.map(({ sha256, forensics, ...d }) => ({
      ...d,
      forensics: forensicsOf(forensics),
      // The same file elsewhere: another claim, or a verification request
      sameFileElsewhere: integrity.duplicateFiles[sha256] ?? { claims: 0, verifications: 0 },
    })),
    events: claim.events.map((e) => ({
      ...e,
      actorName: e.actorId ? (names[e.actorId] ?? 'Admin') : null,
    })),
    otherClaims,
    signals: {
      emailDomainMatch: claim.emailDomainMatch,
      claimable: verdict.claimable,
      claimBlock: verdict.claimable ? null : verdict.message,
      ownerChanged,
      legalClashes,
      sameEmailOtherCompanies: sameEmailOpen,
      currentGstMismatch: Boolean(
        claim.gstNumber && company.gstNumber && company.gstNumber !== claim.gstNumber
      ),
      // Company integrity
      identityChecks: integrity.identityChecks,
      registry: integrity.registry,
      registryConfigured: registryConfigured(),
      panClashes: integrity.panClashes,
      legalNameMatch: integrity.legalNameMatch,
      ipReuse: integrity.ipReuse,
      emailRisk: integrity.emailRisk,
      domain: integrity.domain,
      openCases: integrity.openCases,
      integrityStatus: claim.company.integrityStatus,
    },
  };
}

/** What company integrity knows about a claim, for the reviewer. */
async function integritySignals(claim: {
  id: string;
  companyId: string;
  email: string;
  ipHash: string | null;
  legalName: string;
  relationship: string;
  lastName: string;
  gstNumber: string | null;
  panNumber: string;
  cinNumber: string | null;
  llpinNumber: string | null;
  website: string | null;
  state: string;
  company: { companyName: string; website: string | null; primaryDomain: string | null };
  documents: Array<{ sha256: string }>;
}) {
  const hashes = [...new Set(claim.documents.map((d) => d.sha256))];
  const domain =
    companyDomainOf(claim.website) ??
    claim.company.primaryDomain ??
    companyDomainOf(claim.company.website);
  const emailDomain = emailDomainOf(claim.email);
  const [claimDocs, verificationDocs, ipReuse, panClashes, registry, openCases, health] =
    await Promise.all([
      hashes.length
        ? prisma.companyClaimDocument.findMany({
            where: { sha256: { in: hashes }, claimId: { not: claim.id } },
            select: { sha256: true },
          })
        : Promise.resolve([]),
      hashes.length
        ? prisma.verificationRequest.findMany({
            where: { documentSha256: { in: hashes } },
            select: { documentSha256: true },
          })
        : Promise.resolve([]),
      claim.ipHash
        ? prisma.companyClaim.count({
            where: {
              ipHash: claim.ipHash,
              id: { not: claim.id },
              email: { not: claim.email },
              createdAt: { gte: new Date(Date.now() - 90 * 86_400_000) },
            },
          })
        : Promise.resolve(0),
      prisma.companyProfile.findMany({
        where: {
          id: { not: claim.companyId },
          mergedIntoId: null,
          OR: [
            { panNumber: { equals: claim.panNumber, mode: 'insensitive' } },
            { gstNumber: { contains: claim.panNumber, mode: 'insensitive' } },
          ],
        },
        select: { id: true, companyName: true, slug: true, isVerified: true },
        take: 5,
      }),
      cachedGstinLookup(claim.gstNumber),
      prisma.companyIdentityCase.findMany({
        where: {
          status: 'OPEN',
          OR: [{ subjectCompanyId: claim.companyId }, { matchedCompanyId: claim.companyId }],
        },
        select: { id: true, reference: true, kind: true, severity: true },
        take: 10,
      }),
      domainHealth(domain),
    ]);
  const duplicateFiles: Record<string, { claims: number; verifications: number }> = {};
  for (const h of hashes) {
    duplicateFiles[h] = {
      claims: claimDocs.filter((d) => d.sha256 === h).length,
      verifications: verificationDocs.filter((d) => d.documentSha256 === h).length,
    };
  }
  const legalKey = likeNameKey(claim.legalName);
  const companyKey = likeNameKey(claim.company.companyName);
  return {
    duplicateFiles,
    identityChecks: [
      ...legalIdentityChecks({
        legalName: claim.legalName,
        gstin: claim.gstNumber,
        pan: claim.panNumber,
        cin: claim.cinNumber,
        llpin: claim.llpinNumber,
        state: claim.state,
        personSurname: claim.relationship === 'FOUNDER_OWNER' ? claim.lastName : null,
      }),
      ...(await registryChecks(registry, { name: claim.legalName, state: claim.state })),
    ],
    registry,
    panClashes,
    legalNameMatch:
      legalKey && companyKey ? Math.round(nameSimilarity(legalKey, companyKey) * 100) : null,
    ipReuse,
    emailRisk: {
      domain: emailDomain,
      freeMail: isFreeMailDomain(emailDomain),
      disposable: isDisposableDomain(emailDomain),
    },
    domain: health,
    openCases,
  };
}

/** Never send token hashes, the held password hash or the OTP hash to the console. */
function omitSecrets<T extends Record<string, unknown>>(claim: T) {
  const {
    infoTokenHash: _a,
    onboardTokenHash: _b,
    pendingPasswordHash: _c,
    otpHash: _d,
    ipHash: _e,
    company: _f,
    documents: _g,
    events: _h,
    ...rest
  } = claim as Record<string, unknown>;
  void _a;
  void _b;
  void _c;
  void _d;
  void _e;
  void _f;
  void _g;
  void _h;
  return rest;
}

/**
 * One document's bytes, for the API to send; every opening is on the claim's
 * timeline.
 *
 * Not a signed link: the bucket is also served publicly (R2_PUBLIC_URL) and
 * a presigned URL carries the object key, so whoever held one — a reviewer's
 * browser history, a forwarded link — could rebuild a permanent public
 * address. Here the key never leaves the server.
 */
export async function documentFile(args: { claimId: string; documentId: string; actorId: string }) {
  const doc = await prisma.companyClaimDocument.findFirst({
    where: { id: args.documentId, claimId: args.claimId },
    select: { id: true, storageKey: true, fileName: true, mimeType: true, kind: true },
  });
  if (!doc) throw new AppError('Document not found', 404);
  let buffer: Buffer;
  try {
    buffer = await downloadFileFromR2(doc.storageKey);
  } catch {
    throw new AppError("The document couldn't be opened right now. Try again.", 503);
  }
  // Stored before Oct 2026 and opened through signed links: give it a key
  // nobody has seen
  if (!doc.storageKey.startsWith(`${DOCUMENT_FOLDER}/`)) {
    await moveToPrivateFolder(doc, buffer);
  }
  await prisma.companyClaimEvent.create({
    data: {
      claimId: args.claimId,
      type: CompanyClaimEventType.DOCUMENT_VIEWED,
      actorId: args.actorId,
      data: { documentId: doc.id, kind: doc.kind, fileName: doc.fileName },
    },
  });
  return { buffer, fileName: doc.fileName, mimeType: doc.mimeType };
}

/** Copy a document to a fresh key in the private folder, then delete the old object. */
async function moveToPrivateFolder(
  doc: { id: string; storageKey: string; mimeType: string },
  buffer: Buffer
): Promise<void> {
  const newKey = `${DOCUMENT_FOLDER}/${crypto.randomUUID()}${path.extname(doc.storageKey)}`;
  try {
    // The bytes were scanned when they were uploaded
    await putBufferToR2(buffer, newKey, doc.mimeType);
    const moved = await prisma.companyClaimDocument.updateMany({
      where: { id: doc.id, storageKey: doc.storageKey },
      data: { storageKey: newKey },
    });
    // Moved by a second opening at the same moment: keep theirs
    await discardFiles([moved.count === 0 ? newKey : doc.storageKey]);
  } catch (err) {
    logger.warn('Company claim document not moved to the private folder', {
      documentId: doc.id,
      err: err instanceof Error ? err.message : err,
    });
    await discardFiles([newKey]);
  }
}

const CHANGED = () =>
  new AppError(
    'This claim changed while you were looking at it. Reload to see its current state.',
    409,
    'CLAIM_STATE_CHANGED'
  );

/** Approve, reject, or ask the claimant for more. */
export async function decideClaim(args: { id: string; actorId: string; input: DecideClaimInput }) {
  const { input } = args;
  const claim = await prisma.companyClaim.findUnique({
    where: { id: args.id },
    include: { company: { select: CLAIM_TARGET_SELECT } },
  });
  if (!claim) throw new AppError('Claim not found', 404);
  const now = new Date();
  const name = fullName(claim.firstName, claim.lastName);
  const companyName = claim.company.companyName;

  if (input.decision === 'APPROVE') {
    if (!REVIEWABLE.includes(claim.status)) {
      throw new AppError(
        'Only a claim waiting for review can be approved.',
        409,
        'CLAIM_STATE_CHANGED'
      );
    }
    const verdict = claimabilityOf(claim.company);
    if (!verdict.claimable) throw new AppError(verdict.message, 409, verdict.code);
    if (verdict.subject !== claim.subject) {
      throw new AppError(
        'The company changed since this claim was made (it was registered or claimed). Reject this claim and ask for a new one.',
        409,
        'CLAIM_TARGET_CHANGED'
      );
    }
    if (
      claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT &&
      claim.company.userId !== claim.subjectUserId
    ) {
      throw new AppError(
        "The company's owner account changed since this claim was made. Reject this claim and ask for a new one.",
        409,
        'CLAIM_TARGET_CHANGED'
      );
    }
    const approvedElsewhere = await prisma.companyClaim.findFirst({
      where: { companyId: claim.companyId, status: S.APPROVED, id: { not: claim.id } },
      select: { reference: true },
    });
    if (approvedElsewhere) {
      throw new AppError(
        `Claim ${approvedElsewhere.reference} for this company is already approved. Reject one of them first.`,
        409,
        'CLAIM_ALREADY_APPROVED'
      );
    }
    if (claim.gstNumber || claim.cinNumber) {
      const clash = await prisma.companyProfile.findFirst({
        where: {
          id: { not: claim.companyId },
          OR: [
            ...(claim.gstNumber ? [{ gstNumber: claim.gstNumber }] : []),
            ...(claim.cinNumber ? [{ cinNumber: claim.cinNumber }] : []),
          ],
        },
        select: { companyName: true },
      });
      if (clash) {
        throw new AppError(
          `This GSTIN or CIN is on another company on Hire Adda (${clash.companyName}). Sort that out first.`,
          409,
          'CLAIM_LEGAL_ID_TAKEN'
        );
      }
    }
    const panHolder = await verifiedPanHolder(claim.panNumber, claim.companyId);
    if (panHolder) {
      throw new AppError(
        `${panHolder.companyName} is already verified on Hire Adda with this PAN (the same legal entity). Merge or link the page instead of approving a second company.`,
        409,
        'CLAIM_LEGAL_ID_TAKEN'
      );
    }
    if (
      await isIdentityBlocked([
        { type: 'GSTIN', value: claim.gstNumber },
        { type: 'PAN', value: claim.panNumber },
        { type: 'CIN', value: claim.cinNumber },
        { type: 'LLPIN', value: claim.llpinNumber },
        { type: 'EMAIL', value: claim.email },
        { type: 'DOMAIN', value: emailDomainOf(claim.email) },
      ])
    ) {
      throw new AppError(
        'One of these details is on the integrity blocklist. Check Company Integrity before approving.',
        409,
        'CLAIM_BLOCKED'
      );
    }
    // The GST registry against the claim's GSTIN (never issued, or not
    // active): approving takes the reviewer's explicit override and reason
    let registryOverride: {
      code: string;
      gstin: string;
      status: string | null;
      reason: string;
    } | null = null;
    const flag = await registryRedFlag(claim.gstNumber, claim.legalName);
    if (flag) {
      const reason = input.registryOverrideNote?.trim() ?? '';
      if (!input.registryOverride || reason.length < REGISTRY_OVERRIDE_MIN_NOTE) {
        throw new AppError(flag.message, 409, flag.code);
      }
      registryOverride = { code: flag.code, gstin: flag.gstin, status: flag.status, reason };
    }
    const link = newLinkToken();
    const expiresAt = daysFromNow(ONBOARD_LINK_DAYS);
    await prisma.$transaction(async (tx) => {
      const won = await tx.companyClaim.updateMany({
        where: { id: claim.id, status: { in: REVIEWABLE } },
        data: {
          status: S.APPROVED,
          reviewedBy: args.actorId,
          reviewedAt: now,
          approvedAt: now,
          decisionMessage: input.message ?? null,
          approvalOptions:
            claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT
              ? { removeTeamMembers: input.removeTeamMembers }
              : Prisma.DbNull,
          onboardTokenHash: link.hash,
          onboardTokenExpiresAt: expiresAt,
        },
      });
      if (won.count === 0) throw CHANGED();
      const eventData = {
        ...(claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT
          ? { removeTeamMembers: input.removeTeamMembers }
          : {}),
        ...(registryOverride ? { registryOverride } : {}),
      };
      await tx.companyClaimEvent.create({
        data: {
          claimId: claim.id,
          type: CompanyClaimEventType.APPROVED,
          actorId: args.actorId,
          message: input.message ?? null,
          note: input.note ?? null,
          data: Object.keys(eventData).length ? eventData : undefined,
        },
      });
    });
    await sendClaimEmail(
      claim.email,
      claimApprovedEmail({
        name,
        companyName,
        reference: claim.reference,
        link: frontendUrl(`/company-claim/onboard/${link.raw}`),
        expiresAt,
        message: input.message,
        takeover: claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT,
      })
    );
    return { status: S.APPROVED };
  }

  if (input.decision === 'REJECT') {
    if (!REJECTABLE.includes(claim.status)) {
      throw new AppError('This claim is already closed.', 409, 'CLAIM_STATE_CHANGED');
    }
    await prisma.$transaction(async (tx) => {
      const won = await tx.companyClaim.updateMany({
        where: { id: claim.id, status: { in: REJECTABLE } },
        data: {
          status: S.REJECTED,
          reviewedBy: args.actorId,
          reviewedAt: now,
          closedAt: now,
          decisionMessage: input.message,
          infoTokenHash: null,
          infoTokenExpiresAt: null,
          onboardTokenHash: null,
          onboardTokenExpiresAt: null,
          pendingPasswordHash: null,
          otpHash: null,
          otpExpiresAt: null,
        },
      });
      if (won.count === 0) throw CHANGED();
      await tx.companyClaimEvent.create({
        data: {
          claimId: claim.id,
          type: CompanyClaimEventType.REJECTED,
          actorId: args.actorId,
          message: input.message,
          note: input.note ?? null,
          data: { from: claim.status },
        },
      });
    });
    await sendClaimEmail(
      claim.email,
      claimRejectedEmail({ name, companyName, reference: claim.reference, reason: input.message })
    );
    return { status: S.REJECTED };
  }

  // REQUEST_INFO
  if (!REVIEWABLE.includes(claim.status)) {
    throw new AppError(
      'You can ask for more only while the claim waits for review.',
      409,
      'CLAIM_STATE_CHANGED'
    );
  }
  const round = claim.infoRound + 1;
  const items: RequestedItem[] = input.items.map((item, i) => ({
    id: `r${round}i${i + 1}`,
    type: item.type,
    label: item.label,
    hint: item.hint ?? null,
  }));
  const link = newLinkToken();
  const expiresAt = daysFromNow(INFO_LINK_DAYS);
  await prisma.$transaction(async (tx) => {
    const won = await tx.companyClaim.updateMany({
      where: { id: claim.id, status: { in: REVIEWABLE } },
      data: {
        status: S.INFO_REQUESTED,
        reviewedBy: args.actorId,
        reviewedAt: now,
        decisionMessage: input.message,
        requestedItems: items as unknown as Prisma.InputJsonValue,
        infoRound: round,
        infoTokenHash: link.hash,
        infoTokenExpiresAt: expiresAt,
      },
    });
    if (won.count === 0) throw CHANGED();
    await tx.companyClaimEvent.create({
      data: {
        claimId: claim.id,
        type: CompanyClaimEventType.INFO_REQUESTED,
        actorId: args.actorId,
        message: input.message,
        note: input.note ?? null,
        data: { round, items } as unknown as Prisma.InputJsonValue,
      },
    });
  });
  await sendClaimEmail(
    claim.email,
    claimInfoRequestedEmail({
      name,
      companyName,
      reference: claim.reference,
      message: input.message,
      items,
      link: frontendUrl(`/company-claim/info/${link.raw}`),
      expiresAt,
    })
  );
  return { status: S.INFO_REQUESTED };
}

export async function addNote(args: { id: string; actorId: string; note: string }) {
  const exists = await prisma.companyClaim.findUnique({
    where: { id: args.id },
    select: { id: true },
  });
  if (!exists) throw new AppError('Claim not found', 404);
  await prisma.companyClaimEvent.create({
    data: {
      claimId: args.id,
      type: CompanyClaimEventType.NOTE,
      actorId: args.actorId,
      note: args.note,
    },
  });
  return { ok: true };
}

/**
 * Send the claimant's link again with a fresh token (the old one stops
 * working): the information form, or the account set-up.
 */
export async function resendLink(args: { id: string; actorId: string }) {
  const claim = await prisma.companyClaim.findUnique({
    where: { id: args.id },
    include: { company: { select: { companyName: true } } },
  });
  if (!claim) throw new AppError('Claim not found', 404);
  const name = fullName(claim.firstName, claim.lastName);
  const link = newLinkToken();

  if (claim.status === S.INFO_REQUESTED) {
    const expiresAt = daysFromNow(INFO_LINK_DAYS);
    const won = await prisma.companyClaim.updateMany({
      where: { id: claim.id, status: S.INFO_REQUESTED },
      data: { infoTokenHash: link.hash, infoTokenExpiresAt: expiresAt },
    });
    if (won.count === 0) throw CHANGED();
    await prisma.companyClaimEvent.create({
      data: {
        claimId: claim.id,
        type: CompanyClaimEventType.LINK_RESENT,
        actorId: args.actorId,
        data: { link: 'info' },
      },
    });
    await sendClaimEmail(
      claim.email,
      claimInfoRequestedEmail({
        name,
        companyName: claim.company.companyName,
        reference: claim.reference,
        message: claim.decisionMessage ?? 'We need a little more information to check your claim.',
        items: requestedItemsOf(claim.requestedItems),
        link: frontendUrl(`/company-claim/info/${link.raw}`),
        expiresAt,
      })
    );
    return { link: 'info' as const, expiresAt };
  }
  if (claim.status === S.APPROVED) {
    const expiresAt = daysFromNow(ONBOARD_LINK_DAYS);
    const won = await prisma.companyClaim.updateMany({
      where: { id: claim.id, status: S.APPROVED },
      data: { onboardTokenHash: link.hash, onboardTokenExpiresAt: expiresAt },
    });
    if (won.count === 0) throw CHANGED();
    await prisma.companyClaimEvent.create({
      data: {
        claimId: claim.id,
        type: CompanyClaimEventType.LINK_RESENT,
        actorId: args.actorId,
        data: { link: 'onboarding' },
      },
    });
    await sendClaimEmail(
      claim.email,
      claimApprovedEmail({
        name,
        companyName: claim.company.companyName,
        reference: claim.reference,
        link: frontendUrl(`/company-claim/onboard/${link.raw}`),
        expiresAt,
        message: claim.decisionMessage,
        takeover: claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT,
      })
    );
    return { link: 'onboarding' as const, expiresAt };
  }
  throw new AppError(
    'Only a claim waiting for information or account set-up has a link to send.',
    409,
    'CLAIM_STATE_CHANGED'
  );
}

// ── Daily upkeep ────────────────────────────────────────────────────────

/**
 * Daily: information requests past their link expire the claim; approved
 * claims not set up within 30 days expire; account details held for a code
 * nobody entered are dropped after a day; documents of claims closed for 90
 * days are deleted from R2 (the claim and its timeline stay).
 */
export async function runClaimMaintenance(): Promise<{
  expiredInfo: number;
  expiredOnboarding: number;
  heldCleared: number;
  documentsDeleted: number;
}> {
  const now = new Date();

  const expire = async (
    where: Prisma.CompanyClaimWhereInput,
    stage: 'info' | 'onboarding'
  ): Promise<number> => {
    const due = await prisma.companyClaim.findMany({
      where,
      select: {
        id: true,
        status: true,
        email: true,
        firstName: true,
        lastName: true,
        reference: true,
        company: { select: { companyName: true } },
      },
      take: 500,
    });
    let n = 0;
    for (const claim of due) {
      const won = await prisma.companyClaim.updateMany({
        where: { id: claim.id, status: claim.status },
        data: {
          status: S.EXPIRED,
          closedAt: now,
          infoTokenHash: null,
          infoTokenExpiresAt: null,
          onboardTokenHash: null,
          onboardTokenExpiresAt: null,
          pendingPasswordHash: null,
          otpHash: null,
          otpExpiresAt: null,
        },
      });
      if (won.count === 0) continue;
      await prisma.companyClaimEvent.create({
        data: { claimId: claim.id, type: CompanyClaimEventType.EXPIRED, data: { stage } },
      });
      await sendClaimEmail(
        claim.email,
        claimExpiredEmail({
          name: fullName(claim.firstName, claim.lastName),
          companyName: claim.company.companyName,
          reference: claim.reference,
          stage,
        })
      );
      n++;
    }
    return n;
  };

  const expiredInfo = await expire(
    { status: S.INFO_REQUESTED, infoTokenExpiresAt: { lt: now } },
    'info'
  );
  const expiredOnboarding = await expire(
    {
      status: S.APPROVED,
      approvedAt: { lt: new Date(now.getTime() - ONBOARD_WINDOW_DAYS * 86_400_000) },
    },
    'onboarding'
  );

  const held = await prisma.companyClaim.updateMany({
    where: {
      pendingPasswordHash: { not: null },
      otpExpiresAt: { lt: new Date(now.getTime() - 86_400_000) },
    },
    data: { pendingPasswordHash: null, otpHash: null, otpExpiresAt: null },
  });

  let documentsDeleted = 0;
  const old = await prisma.companyClaimDocument.findMany({
    where: {
      claim: {
        status: { in: [S.REJECTED, S.EXPIRED, S.CANCELLED] },
        closedAt: { lt: new Date(now.getTime() - CLOSED_DOCUMENT_RETENTION_DAYS * 86_400_000) },
      },
    },
    select: { id: true, storageKey: true },
    take: 1000,
  });
  if (old.length) {
    await discardFiles(old.map((d) => d.storageKey));
    const res = await prisma.companyClaimDocument.deleteMany({
      where: { id: { in: old.map((d) => d.id) } },
    });
    documentsDeleted = res.count;
  }

  const summary = {
    expiredInfo,
    expiredOnboarding,
    heldCleared: held.count,
    documentsDeleted,
  };
  logger.info('Company claim upkeep', summary);
  return summary;
}

/** The GST registry's answer for a claim's GSTIN (company integrity); `force` asks again. */
export async function registryForClaim(id: string, force: boolean) {
  if (!registryConfigured()) {
    throw new AppError(
      'No GST registry is configured. Check the GSTIN by hand on https://services.gst.gov.in/services/searchtp.',
      409,
      'REGISTRY_NOT_CONFIGURED'
    );
  }
  const claim = await prisma.companyClaim.findUnique({
    where: { id },
    select: { gstNumber: true, legalName: true },
  });
  if (!claim) throw new AppError('Claim not found', 404);
  if (!claim.gstNumber) throw new AppError('This claim has no GSTIN.', 400, 'NO_GSTIN');
  const { lookupGstin } = await import('./legal-registry.service');
  const record = await lookupGstin(claim.gstNumber, { force, businessName: claim.legalName });
  if (!record) throw new AppError('The GSTIN is not in a valid format.', 400, 'INVALID_GSTIN');
  return record;
}
