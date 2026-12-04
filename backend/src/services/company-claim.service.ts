import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { getDomain } from 'tldts';
import {
  CompanyClaimDocumentKind,
  CompanyClaimEventType,
  CompanyClaimRelationship,
  CompanyClaimRequestStatus,
  CompanyClaimStatus,
  CompanyClaimSubject,
  CompanyMatchStatus,
  type Prisma,
  Role,
  TeamMemberStatus,
  VerificationStatus,
  VerificationType,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { getOtpExpiryMinutes, getOtpMaxResendAttempts, getOtpResendCooldown } from '../config/env';
import { AppError } from '../middleware/error';
import { generateSecureToken, hashToken } from '../utils/crypto';
import { codeMatches, issueCode, subjectOf } from '../utils/one-time-code';
import { checkOtpAttempts, resetOtpAttempts } from '../utils/otp-rate-limit';
import { checkPasswordBreach, validatePasswordStrength } from '../utils/breach-detection';
import { deleteFileFromR2, uploadFileToR2 } from './storage.service';
import type { StartOnboardingInput, SubmitClaimInput } from '../schemas/company-claim.schema';
import {
  claimAccountTakenOverEmail,
  claimCancelledEmail,
  claimCompletedEmail,
  claimOtpEmail,
  claimReceivedEmail,
  claimResubmittedEmail,
} from '../templates/email/company-claim';
import {
  frontendUrl,
  notifyReviewers,
  sendClaimEmail,
  tellReviewers,
} from './company-claim-notify';
import { employerDomainOf } from '../ingest/notices/optout-requests';
import { gstinProblem } from '../utils/gstin';
import { inspectDocument } from '../utils/document-forensics';
import { isUniqueViolation } from '../utils/prisma-errors';
import { emailDomainOf, isDisposableDomain } from '../utils/email-domain';
import { isIdentityBlocked } from './company-identity.service';
import { getIntegritySettings } from './company-integrity-settings.service';

/**
 * Company claims: the claimant's side
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   claim form ─► SUBMITTED ─► (reviewer) ─► INFO_REQUESTED ─► RESUBMITTED ─┐
 *                     │                                                      │
 *                     └──────────────► APPROVED ◄─────────────────────────────┘
 *                                          │ the claimant sets up the account
 *                                          ▼ (email confirmed by OTP)
 *                                      COMPLETED: the company is theirs, verified
 *
 * Who may claim: only someone signed out (a signed-in person already has an
 * account, as a candidate or for another company). What may be claimed: an
 * unclaimed profile the external jobs engine created, or a registered company
 * whose account was never verified; a verified company never.
 *
 * Documents go to R2 under private keys and reach reviewers only through the
 * API, which sends the file itself (never a link: the bucket is also served
 * publicly, and a signed URL carries the key). The claimant's links
 * (information round, account set-up) carry a random token; only its
 * SHA-256 is stored.
 */

export const CLAIM_LIMITS = {
  maxFileBytes: 5 * 1024 * 1024,
  maxTotalBytes: 15 * 1024 * 1024,
  maxFiles: 8,
  mimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
} as const;

/** The claim form's file fields and what each holds. */
export const CLAIM_FILE_FIELDS: ReadonlyArray<{
  name: string;
  maxCount: number;
  kind: CompanyClaimDocumentKind;
}> = [
  { name: 'gstCertificate', maxCount: 1, kind: CompanyClaimDocumentKind.GST_CERTIFICATE },
  { name: 'companyPan', maxCount: 1, kind: CompanyClaimDocumentKind.COMPANY_PAN },
  {
    name: 'authorisationLetter',
    maxCount: 1,
    kind: CompanyClaimDocumentKind.AUTHORISATION_LETTER,
  },
  { name: 'idProof', maxCount: 1, kind: CompanyClaimDocumentKind.ID_PROOF },
  {
    name: 'incorporationCertificate',
    maxCount: 1,
    kind: CompanyClaimDocumentKind.INCORPORATION_CERTIFICATE,
  },
  { name: 'otherDocuments', maxCount: 2, kind: CompanyClaimDocumentKind.OTHER },
];

/** Roles that must show a letter authorising them to act for the company. */
const NEEDS_AUTHORISATION: CompanyClaimRelationship[] = [
  CompanyClaimRelationship.AUTHORISED_SIGNATORY,
  CompanyClaimRelationship.HR_TALENT,
  CompanyClaimRelationship.EMPLOYEE,
];

const S = CompanyClaimRequestStatus;
/** Claims still in play: they block a duplicate from the same person. */
export const OPEN_STATUSES: CompanyClaimRequestStatus[] = [
  S.SUBMITTED,
  S.INFO_REQUESTED,
  S.RESUBMITTED,
  S.APPROVED,
];
export const INFO_LINK_DAYS = 14;
export const ONBOARD_LINK_DAYS = 7;
const MAX_OPEN_CLAIMS_PER_EMAIL = 3;
/**
 * Where claim documents are stored. The API sends them to reviewers itself;
 * their keys never leave the server. Until Oct 2026 they were stored one
 * level up and opened through signed links, which carry the key — such a
 * file moves here the first time it is opened (company-claim-admin.service).
 */
export const DOCUMENT_FOLDER = 'company-claim-docs/private';
const SALT_ROUNDS = 12;

// ── Errors ──────────────────────────────────────────────────────────────

/** A 400 the claim form shows next to the field it names. */
export function fieldError(field: string, message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field, message, code: 'custom' }];
  return err;
}

// ── What can be claimed ─────────────────────────────────────────────────

export const CLAIM_TARGET_SELECT = {
  id: true,
  companyName: true,
  slug: true,
  logo: true,
  website: true,
  primaryDomain: true,
  industry: true,
  city: true,
  state: true,
  userId: true,
  claimStatus: true,
  isVerified: true,
  mergedIntoId: true,
  publicSearchable: true,
  integrityStatus: true,
  integrityPrevPublic: true,
  gstNumber: true,
  cinNumber: true,
  user: {
    select: {
      id: true,
      role: true,
      email: true,
      firstName: true,
      lastName: true,
      isActive: true,
      isSuspended: true,
    },
  },
} satisfies Prisma.CompanyProfileSelect;

export type ClaimTarget = Prisma.CompanyProfileGetPayload<{ select: typeof CLAIM_TARGET_SELECT }>;

export type ClaimBlockCode =
  | 'CLAIM_COMPANY_NOT_FOUND'
  | 'CLAIM_COMPANY_MOVED'
  | 'CLAIM_COMPANY_VERIFIED'
  | 'CLAIM_NOT_AVAILABLE'
  | 'CLAIM_IN_PROGRESS';

export type Claimability =
  | { claimable: true; subject: CompanyClaimSubject }
  | { claimable: false; code: ClaimBlockCode; message: string };

const SUPPORT = 'support@hireadda.in';

/** Whether the company can be claimed, and as what. Pure: the caller loads the company. */
export function claimabilityOf(company: ClaimTarget | null): Claimability {
  if (!company) {
    return { claimable: false, code: 'CLAIM_COMPANY_NOT_FOUND', message: 'Company not found' };
  }
  if (company.mergedIntoId) {
    return {
      claimable: false,
      code: 'CLAIM_COMPANY_MOVED',
      message: "This company's page moved. Claim the company it now points to.",
    };
  }
  // Hidden only while an identity hold checks it: a claim is the strongest
  // check there is, so it can still be claimed (a restriction can't)
  const hiddenByHold =
    company.integrityStatus === 'UNDER_REVIEW' && company.integrityPrevPublic === true;
  if (!company.publicSearchable && !hiddenByHold) {
    return {
      claimable: false,
      code: 'CLAIM_NOT_AVAILABLE',
      message: `This company can't be claimed online. Write to ${SUPPORT}.`,
    };
  }
  if (company.isVerified) {
    return {
      claimable: false,
      code: 'CLAIM_COMPANY_VERIFIED',
      message: 'This company is already verified on Hire Adda.',
    };
  }
  if (!company.userId) {
    return company.claimStatus === CompanyClaimStatus.UNCLAIMED
      ? { claimable: true, subject: CompanyClaimSubject.UNCLAIMED_PROFILE }
      : {
          claimable: false,
          code: 'CLAIM_NOT_AVAILABLE',
          message: `This company can't be claimed online. Write to ${SUPPORT}.`,
        };
  }
  const owner = company.user;
  if (!owner || owner.role !== Role.EMPLOYER || !owner.isActive || owner.isSuspended) {
    return {
      claimable: false,
      code: 'CLAIM_NOT_AVAILABLE',
      message: `This company can't be claimed online. Write to ${SUPPORT}.`,
    };
  }
  return { claimable: true, subject: CompanyClaimSubject.REGISTERED_ACCOUNT };
}

/**
 * A verified company (other than the one claimed) whose PAN, or GSTIN, is
 * this PAN: the same legal entity already verified (company integrity: one
 * entity, one profile). Null when the setting is off.
 */
export async function verifiedPanHolder(
  pan: string | null | undefined,
  exceptCompanyId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma
): Promise<{ id: string; companyName: string } | null> {
  const value = pan?.trim().toUpperCase();
  if (!value) return null;
  if (!(await getIntegritySettings()).enforcement.blockVerifiedPanReuse) return null;
  return client.companyProfile.findFirst({
    where: {
      id: { not: exceptCompanyId },
      isVerified: true,
      integrityStatus: { not: 'RESTRICTED' },
      OR: [
        { panNumber: { equals: value, mode: 'insensitive' } },
        { gstNumber: { contains: value, mode: 'insensitive' } },
      ],
    },
    select: { id: true, companyName: true },
  });
}

/** An approved claim waits for its account set-up: no new claims until it is done or closed. */
async function approvedClaimFor(companyId: string) {
  return prisma.companyClaim.findFirst({
    where: { companyId, status: S.APPROVED },
    select: { id: true, reference: true },
  });
}

/** The claim page's view of a company, by its slug. Never names the owner. */
export async function claimContextBySlug(slug: string) {
  const company = await prisma.companyProfile.findFirst({
    where: { slug },
    select: CLAIM_TARGET_SELECT,
  });
  let verdict = claimabilityOf(company);
  if (verdict.claimable && company && (await approvedClaimFor(company.id))) {
    verdict = {
      claimable: false,
      code: 'CLAIM_IN_PROGRESS',
      message: 'A claim for this company has been approved and is being completed.',
    };
  }
  if (!company) throw new AppError('Company not found', 404, 'CLAIM_COMPANY_NOT_FOUND');
  return {
    company: {
      id: company.id,
      companyName: company.companyName,
      slug: company.slug,
      logo: company.logo,
      website: company.website,
      industry: company.industry,
      city: company.city,
      state: company.state,
      isVerified: company.isVerified,
      unclaimed: company.claimStatus === CompanyClaimStatus.UNCLAIMED,
    },
    claimable: verdict.claimable,
    subject: verdict.claimable ? verdict.subject : null,
    reason: verdict.claimable ? null : verdict.message,
    code: verdict.claimable ? null : verdict.code,
    limits: {
      maxFileBytes: CLAIM_LIMITS.maxFileBytes,
      maxTotalBytes: CLAIM_LIMITS.maxTotalBytes,
      mimeTypes: CLAIM_LIMITS.mimeTypes,
    },
  };
}

// ── Helpers ─────────────────────────────────────────────────────────────

const REFERENCE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** "CLM-" and 8 characters without look-alikes (no 0/O, 1/I/L). */
export function newReference(): string {
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += REFERENCE_ALPHABET[crypto.randomInt(REFERENCE_ALPHABET.length)];
  }
  return `CLM-${out}`;
}

/** A link token: the raw value goes in the email, only its hash is stored. */
export function newLinkToken(): { raw: string; hash: string } {
  const raw = generateSecureToken(32);
  return { raw, hash: hashToken(raw) };
}

export const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000);

function domainOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return (
      (getDomain(/^https?:\/\//i.test(url) ? url : `https://${url}`) ?? null)?.toLowerCase() ?? null
    );
  } catch {
    return null;
  }
}

/** The claimant's email is on the company's own domain (never a free-mail one). */
export function emailMatchesCompany(
  email: string,
  domains: Array<string | null | undefined>
): boolean {
  const own = employerDomainOf(email);
  if (!own) return false;
  return domains.some((d) => d && d.toLowerCase() === own);
}

const fullName = (first: string, last: string) => `${first} ${last}`.trim();

interface StoredFile {
  kind: CompanyClaimDocumentKind;
  requestItemId?: string | null;
  label?: string | null;
  storageKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  /** What the file says about itself (utils/document-forensics.ts) */
  forensics: Prisma.InputJsonValue;
}

/** Documents a government body issues: judged more strictly by the forensics. */
const OFFICIAL_KINDS: CompanyClaimDocumentKind[] = [
  CompanyClaimDocumentKind.GST_CERTIFICATE,
  CompanyClaimDocumentKind.COMPANY_PAN,
  CompanyClaimDocumentKind.INCORPORATION_CERTIFICATE,
];

/** A display-safe file name (the original, without paths or control characters). */
function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'document';
  const cleaned = Array.from(base)
    .filter((ch) => ch.charCodeAt(0) >= 32 && !'<>"\'`'.includes(ch))
    .join('')
    .trim();
  return (cleaned || 'document').slice(0, 150);
}

/**
 * Store uploads in R2 (each is scanned on the way in). On any failure the
 * ones already stored are deleted, so a refused claim leaves nothing behind.
 */
async function storeFiles(
  files: Array<{
    file: Express.Multer.File;
    kind: CompanyClaimDocumentKind;
    requestItemId?: string | null;
    label?: string | null;
  }>
): Promise<StoredFile[]> {
  const stored: StoredFile[] = [];
  try {
    for (const { file, kind, requestItemId, label } of files) {
      const forensics = await inspectDocument(file.buffer, file.mimetype, {
        official: OFFICIAL_KINDS.includes(kind),
      });
      const { key } = await uploadFileToR2(
        file.buffer,
        file.originalname,
        DOCUMENT_FOLDER,
        file.mimetype
      );
      stored.push({
        kind,
        requestItemId: requestItemId ?? null,
        label: label ?? null,
        storageKey: key,
        fileName: cleanFileName(file.originalname),
        mimeType: file.mimetype,
        sizeBytes: file.size,
        sha256: crypto.createHash('sha256').update(file.buffer).digest('hex'),
        forensics: forensics as unknown as Prisma.InputJsonValue,
      });
    }
    return stored;
  } catch (err) {
    await discardFiles(stored.map((s) => s.storageKey));
    if (err instanceof AppError) throw err;
    logger.error('Company claim documents not stored', {
      err: err instanceof Error ? err.message : err,
    });
    throw new AppError(
      "We couldn't store your documents. Please try again in a moment.",
      503,
      'CLAIM_STORAGE_FAILED'
    );
  }
}

export async function discardFiles(keys: string[]): Promise<void> {
  for (const key of keys) {
    await deleteFileFromR2(key).catch((err) =>
      logger.warn('Company claim document not deleted from R2', {
        key,
        err: err instanceof Error ? err.message : err,
      })
    );
  }
}

/** Size and type checks the upload limits can't express (the total across files). */
function checkTotalSize(files: Express.Multer.File[]): void {
  const total = files.reduce((sum, f) => sum + f.size, 0);
  if (total > CLAIM_LIMITS.maxTotalBytes) {
    throw fieldError(
      'documents',
      `Your documents add up to ${(total / 1024 / 1024).toFixed(1)} MB; the limit is ${CLAIM_LIMITS.maxTotalBytes / 1024 / 1024} MB in all`
    );
  }
  for (const f of files) {
    if (!(CLAIM_LIMITS.mimeTypes as readonly string[]).includes(f.mimetype)) {
      throw fieldError(f.fieldname, 'Upload a PDF, JPG, PNG or WebP file');
    }
    if (f.size === 0) throw fieldError(f.fieldname, 'This file is empty');
  }
}

async function addEvent(
  tx: Prisma.TransactionClient,
  claimId: string,
  type: CompanyClaimEventType,
  extra: {
    actorId?: string | null;
    message?: string | null;
    note?: string | null;
    data?: unknown;
  } = {}
): Promise<void> {
  await tx.companyClaimEvent.create({
    data: {
      claimId,
      type,
      actorId: extra.actorId ?? null,
      message: extra.message ?? null,
      note: extra.note ?? null,
      data: (extra.data ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

// ── Submit a claim ──────────────────────────────────────────────────────

export async function submitClaim(args: {
  input: SubmitClaimInput;
  files: Record<string, Express.Multer.File[] | undefined>;
  signedIn: boolean;
  ipHash: string | null;
  userAgent: string | null;
}): Promise<{ id: string; reference: string; email: string }> {
  const { input } = args;
  if (args.signedIn) {
    throw new AppError(
      'Sign out to claim a company: a claim sets up the company’s own account.',
      403,
      'CLAIM_SIGNED_IN'
    );
  }

  const company = await prisma.companyProfile.findUnique({
    where: { id: input.companyId },
    select: CLAIM_TARGET_SELECT,
  });
  const verdict = claimabilityOf(company);
  if (!verdict.claimable || !company) {
    const v = verdict as Extract<Claimability, { claimable: false }>;
    throw new AppError(v.message, v.code === 'CLAIM_COMPANY_NOT_FOUND' ? 404 : 409, v.code);
  }
  if (await approvedClaimFor(company.id)) {
    throw new AppError(
      'A claim for this company has been approved and is being completed.',
      409,
      'CLAIM_IN_PROGRESS'
    );
  }

  // One open claim per person and company; a few at most per person.
  const mine = await prisma.companyClaim.findMany({
    where: { email: input.email, status: { in: OPEN_STATUSES } },
    select: { companyId: true, reference: true },
  });
  const same = mine.find((c) => c.companyId === company.id);
  if (same) {
    throw new AppError(
      `You already have a claim for this company in progress (${same.reference}). We'll email you about it.`,
      409,
      'CLAIM_ALREADY_OPEN'
    );
  }
  if (mine.length >= MAX_OPEN_CLAIMS_PER_EMAIL) {
    throw new AppError(
      'You have several claims in progress. Wait for a decision on those first.',
      429,
      'CLAIM_TOO_MANY'
    );
  }

  // ── Company integrity, before any file is stored ──
  if (input.gstNumber) {
    const problem = gstinProblem(input.gstNumber);
    if (problem) throw fieldError('gstNumber', problem);
  }
  const settings = await getIntegritySettings();
  const emailDomain = emailDomainOf(input.email);
  if (settings.claims.blockDisposableEmail && isDisposableDomain(emailDomain)) {
    throw fieldError(
      'email',
      "Use a permanent email address: a throwaway inbox can't be used to claim a company."
    );
  }
  if (
    await isIdentityBlocked([
      { type: 'GSTIN', value: input.gstNumber },
      { type: 'PAN', value: input.panNumber },
      { type: 'CIN', value: input.cinNumber },
      { type: 'LLPIN', value: input.llpinNumber },
      { type: 'EMAIL', value: input.email },
      { type: 'DOMAIN', value: emailDomain },
    ])
  ) {
    throw new AppError(
      `We can't accept a claim with these details. If you think that's wrong, write to ${SUPPORT}.`,
      403,
      'CLAIM_BLOCKED'
    );
  }
  const panHolder = await verifiedPanHolder(input.panNumber, company.id);
  if (panHolder) {
    throw fieldError(
      'panNumber',
      `This PAN belongs to ${panHolder.companyName}, which is already verified on Hire Adda (the same legal entity). Ask its admin to add you to their team, or write to ${SUPPORT} to link this page to it.`
    );
  }

  // The documents each case needs.
  const first = (name: string) => args.files[name]?.[0];
  if (!first('companyPan')) throw fieldError('companyPan', "Upload the company's PAN card");
  if (!first('idProof')) throw fieldError('idProof', 'Upload your proof of identity');
  if (input.hasGst && !first('gstCertificate')) {
    throw fieldError('gstCertificate', 'Upload the GST registration certificate');
  }
  if (!input.hasGst && !first('incorporationCertificate')) {
    throw fieldError(
      'incorporationCertificate',
      'Upload the certificate of incorporation or registration'
    );
  }
  if (NEEDS_AUTHORISATION.includes(input.relationship) && !first('authorisationLetter')) {
    throw fieldError(
      'authorisationLetter',
      'Upload a letter on company letterhead, signed by a director or the owner, authorising you'
    );
  }
  const uploads = CLAIM_FILE_FIELDS.flatMap((field) =>
    (args.files[field.name] ?? [])
      .slice(0, field.maxCount)
      .map((file) => ({ file, kind: field.kind }))
  );
  checkTotalSize(uploads.map((u) => u.file));

  const stored = await storeFiles(uploads);
  const companyDomains = [
    company.primaryDomain,
    domainOf(company.website),
    domainOf(input.website),
  ];
  const subject = verdict.subject;

  let created: { id: string; reference: string } | null = null;
  try {
    for (let attempt = 0; attempt < 3 && !created; attempt++) {
      try {
        created = await prisma.$transaction(async (tx) => {
          const claim = await tx.companyClaim.create({
            data: {
              reference: newReference(),
              companyId: company.id,
              subject,
              subjectUserId:
                subject === CompanyClaimSubject.REGISTERED_ACCOUNT ? company.userId : null,
              firstName: input.firstName,
              lastName: input.lastName,
              email: input.email,
              mobileNumber: input.mobileNumber,
              designation: input.designation,
              relationship: input.relationship,
              linkedinUrl: input.linkedinUrl ?? null,
              legalName: input.legalName,
              hasGst: input.hasGst,
              gstNumber: input.gstNumber ?? null,
              noGstReason: input.noGstReason ?? null,
              panNumber: input.panNumber,
              cinNumber: input.cinNumber ?? null,
              llpinNumber: input.llpinNumber ?? null,
              website: input.website ?? null,
              addressLine1: input.addressLine1,
              addressLine2: input.addressLine2 ?? null,
              city: input.city,
              state: input.state,
              pincode: input.pincode,
              message: input.message ?? null,
              emailDomainMatch: emailMatchesCompany(input.email, companyDomains),
              ipHash: args.ipHash,
              userAgent: args.userAgent?.slice(0, 300) ?? null,
              documents: { create: stored.map((d) => ({ ...d, round: 0 })) },
            },
            select: { id: true, reference: true },
          });
          await addEvent(tx, claim.id, CompanyClaimEventType.SUBMITTED, {
            data: { documents: stored.length, subject },
          });
          return claim;
        });
      } catch (err) {
        if (!isUniqueViolation(err, 'reference') || attempt === 2) throw err;
      }
    }
  } catch (err) {
    await discardFiles(stored.map((s) => s.storageKey));
    throw err;
  }
  if (!created) throw new AppError('The claim could not be saved. Please try again.', 500);

  const name = fullName(input.firstName, input.lastName);
  await sendClaimEmail(
    input.email,
    claimReceivedEmail({ name, companyName: company.companyName, reference: created.reference })
  );
  // The GST registry's own answer, ready when a reviewer opens the claim
  if (input.gstNumber) {
    void import('./legal-registry.service')
      .then(({ autoLookupGstin }) => autoLookupGstin(input.gstNumber, input.legalName))
      .catch(() => {});
  }
  void notifyReviewers({
    claimId: created.id,
    reference: created.reference,
    companyName: company.companyName,
    claimantName: name,
    resubmission: false,
  });
  logger.info(`Company claim ${created.reference} submitted for ${company.id} (${subject})`);
  return { ...created, email: input.email };
}

// ── The information round ───────────────────────────────────────────────

export interface RequestedItem {
  id: string;
  type: 'DOCUMENT' | 'TEXT';
  label: string;
  hint?: string | null;
}

export function requestedItemsOf(value: unknown): RequestedItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (i): i is RequestedItem =>
      !!i &&
      typeof i === 'object' &&
      typeof (i as RequestedItem).id === 'string' &&
      ((i as RequestedItem).type === 'DOCUMENT' || (i as RequestedItem).type === 'TEXT') &&
      typeof (i as RequestedItem).label === 'string'
  );
}

const LINK_INVALID = () =>
  new AppError(
    'This link is no longer valid. If you need help, write to support@hireadda.in.',
    404,
    'CLAIM_LINK_INVALID'
  );
const LINK_EXPIRED = () =>
  new AppError(
    'This link has expired. Write to support@hireadda.in with your claim reference.',
    410,
    'CLAIM_LINK_EXPIRED'
  );

async function claimForInfo(token: string) {
  const claim = await prisma.companyClaim.findUnique({
    where: { infoTokenHash: hashToken(token) },
    include: { company: { select: { companyName: true, logo: true, slug: true } } },
  });
  if (!claim || claim.status !== S.INFO_REQUESTED) throw LINK_INVALID();
  if (!claim.infoTokenExpiresAt || claim.infoTokenExpiresAt.getTime() < Date.now()) {
    throw LINK_EXPIRED();
  }
  return claim;
}

/** What the reviewer asked for, for the claimant's form. */
export async function infoRequest(token: string) {
  const claim = await claimForInfo(token);
  return {
    reference: claim.reference,
    company: claim.company,
    firstName: claim.firstName,
    message: claim.decisionMessage,
    items: requestedItemsOf(claim.requestedItems).map(({ id, type, label, hint }) => ({
      id,
      type,
      label,
      hint: hint ?? null,
    })),
    expiresAt: claim.infoTokenExpiresAt,
    limits: {
      maxFileBytes: CLAIM_LIMITS.maxFileBytes,
      maxTotalBytes: CLAIM_LIMITS.maxTotalBytes,
      mimeTypes: CLAIM_LIMITS.mimeTypes,
    },
  };
}

/** The claimant answers: a file for each document item, text for each text item. */
export async function submitInfo(args: {
  token: string;
  responses: Record<string, string>;
  files: Express.Multer.File[];
}): Promise<{ reference: string }> {
  const claim = await claimForInfo(args.token);
  const items = requestedItemsOf(claim.requestedItems);
  if (items.length === 0) throw LINK_INVALID();

  const byField = new Map<string, Express.Multer.File>();
  for (const file of args.files) {
    if (byField.has(file.fieldname)) throw fieldError(file.fieldname, 'Upload one file here');
    byField.set(file.fieldname, file);
  }
  const answers: Record<string, string> = {};
  const uploads: Array<{
    file: Express.Multer.File;
    kind: CompanyClaimDocumentKind;
    requestItemId: string;
    label: string;
  }> = [];
  for (const item of items) {
    if (item.type === 'TEXT') {
      const answer = (args.responses[item.id] ?? '').trim();
      if (answer.length < 2) throw fieldError(`responses.${item.id}`, `Answer: ${item.label}`);
      answers[item.id] = answer;
    } else {
      const file = byField.get(`item_${item.id}`);
      if (!file) throw fieldError(`item_${item.id}`, `Upload: ${item.label}`);
      uploads.push({
        file,
        kind: CompanyClaimDocumentKind.OTHER,
        requestItemId: item.id,
        label: item.label,
      });
    }
  }
  const expected = new Set(items.filter((i) => i.type === 'DOCUMENT').map((i) => `item_${i.id}`));
  for (const name of byField.keys()) {
    if (!expected.has(name)) throw fieldError(name, 'Unexpected file');
  }
  checkTotalSize(uploads.map((u) => u.file));

  const stored = await storeFiles(uploads);
  try {
    await prisma.$transaction(async (tx) => {
      // Only one answer per request: the link is spent once this lands.
      const won = await tx.companyClaim.updateMany({
        where: { id: claim.id, status: S.INFO_REQUESTED, infoTokenHash: claim.infoTokenHash },
        data: {
          status: S.RESUBMITTED,
          infoTokenHash: null,
          infoTokenExpiresAt: null,
          infoResponses: {
            ...((claim.infoResponses as Record<string, unknown> | null) ?? {}),
            ...answers,
          } as Prisma.InputJsonValue,
        },
      });
      if (won.count === 0) throw LINK_INVALID();
      if (stored.length) {
        await tx.companyClaimDocument.createMany({
          data: stored.map((d) => ({ ...d, claimId: claim.id, round: claim.infoRound })),
        });
      }
      await addEvent(tx, claim.id, CompanyClaimEventType.RESUBMITTED, {
        data: { round: claim.infoRound, documents: stored.length, answers: Object.keys(answers) },
      });
    });
  } catch (err) {
    await discardFiles(stored.map((s) => s.storageKey));
    throw err;
  }

  const name = fullName(claim.firstName, claim.lastName);
  await sendClaimEmail(
    claim.email,
    claimResubmittedEmail({
      name,
      companyName: claim.company.companyName,
      reference: claim.reference,
    })
  );
  void notifyReviewers({
    claimId: claim.id,
    reference: claim.reference,
    companyName: claim.company.companyName,
    claimantName: name,
    resubmission: true,
  });
  return { reference: claim.reference };
}

// ── Account set-up ──────────────────────────────────────────────────────

async function claimForOnboarding(token: string) {
  const claim = await prisma.companyClaim.findUnique({
    where: { onboardTokenHash: hashToken(token) },
    include: { company: { select: CLAIM_TARGET_SELECT } },
  });
  if (!claim || claim.status !== S.APPROVED) throw LINK_INVALID();
  if (!claim.onboardTokenExpiresAt || claim.onboardTokenExpiresAt.getTime() < Date.now()) {
    throw LINK_EXPIRED();
  }
  return claim;
}

/** The claim and its company as the set-up page shows them; the form is pre-filled from the claim. */
export async function onboardingContext(token: string) {
  const claim = await claimForOnboarding(token);
  const otpPending = Boolean(
    claim.pendingEmail &&
    claim.otpHash &&
    claim.otpExpiresAt &&
    claim.otpExpiresAt.getTime() > Date.now()
  );
  return {
    reference: claim.reference,
    subject: claim.subject,
    company: {
      companyName: claim.company.companyName,
      logo: claim.company.logo,
      slug: claim.company.slug,
    },
    prefill: {
      firstName: claim.pendingFirstName ?? claim.firstName,
      lastName: claim.pendingLastName ?? claim.lastName,
      email: claim.pendingEmail ?? claim.email,
      mobileNumber: claim.pendingMobile ?? claim.mobileNumber,
    },
    otpPending,
    pendingEmail: otpPending ? claim.pendingEmail : null,
    expiresAt: claim.onboardTokenExpiresAt,
  };
}

/**
 * Is this email (or mobile number) free for the claimed company's account?
 * Taking over a registered company, its own current values are of course free.
 */
async function assertCredentialsFree(
  client: Prisma.TransactionClient | typeof prisma,
  args: { email: string; mobileNumber?: string | null; ownUserId: string | null }
): Promise<void> {
  const byEmail = await client.user.findUnique({
    where: { email: args.email },
    select: { id: true },
  });
  if (byEmail && byEmail.id !== args.ownUserId) {
    throw fieldError(
      'email',
      'This email already has a Hire Adda account. Use another email for the company.'
    );
  }
  const pendingElsewhere = await client.user.findFirst({
    where: { pendingEmail: args.email, ...(args.ownUserId ? { id: { not: args.ownUserId } } : {}) },
    select: { id: true },
  });
  if (pendingElsewhere) {
    throw fieldError(
      'email',
      'This email is being added to another Hire Adda account. Use another email.'
    );
  }
  if (args.mobileNumber) {
    const byMobile = await client.user.findUnique({
      where: { mobileNumber: args.mobileNumber },
      select: { id: true },
    });
    if (byMobile && byMobile.id !== args.ownUserId) {
      throw fieldError(
        'mobileNumber',
        'This mobile number is on another Hire Adda account. Use another number or leave it empty.'
      );
    }
  }
}

/** Send (or re-send) the email code, within the resend limits. */
async function sendOtp(
  claimId: string,
  email: string,
  companyName: string,
  resend: boolean
): Promise<{ resendCooldown: number }> {
  const { code: otp, hash } = await issueCode('company-claim', subjectOf(claimId, email));
  const minutes = getOtpExpiryMinutes();
  const now = new Date();
  await prisma.companyClaim.update({
    where: { id: claimId },
    data: {
      otpHash: hash,
      otpExpiresAt: new Date(now.getTime() + minutes * 60_000),
      otpSentAt: now,
      otpResendCount: resend ? { increment: 1 } : 0,
    },
  });
  await sendClaimEmail(email, claimOtpEmail({ otp, companyName, minutes }));
  await prisma.companyClaimEvent.create({
    data: { claimId, type: CompanyClaimEventType.ONBOARDING_OTP_SENT, data: { resend } },
  });
  return { resendCooldown: getOtpResendCooldown() };
}

function assertCooldown(sentAt: Date | null): void {
  if (!sentAt) return;
  const elapsed = (Date.now() - sentAt.getTime()) / 1000;
  const cooldown = getOtpResendCooldown();
  if (elapsed < cooldown) {
    throw new AppError(
      `Please wait ${Math.ceil(cooldown - elapsed)} seconds before requesting another code`,
      429,
      'OTP_COOLDOWN'
    );
  }
}

/** The set-up form: check the details, hold them, and email a code to confirm the address. */
export async function startOnboarding(args: {
  token: string;
  input: StartOnboardingInput;
}): Promise<{ email: string; resendCooldown: number; breachWarning?: string }> {
  const claim = await claimForOnboarding(args.token);
  const { input } = args;
  const ownUserId =
    claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT ? claim.subjectUserId : null;
  await assertCredentialsFree(prisma, {
    email: input.email,
    mobileNumber: input.mobileNumber ?? null,
    ownUserId,
  });
  const strength = validatePasswordStrength(input.password);
  if (!strength.isValid) throw fieldError('password', strength.errors.join('. '));
  const breach = await checkPasswordBreach(input.password);
  assertCooldown(claim.otpSentAt);

  await prisma.companyClaim.update({
    where: { id: claim.id },
    data: {
      pendingEmail: input.email,
      pendingFirstName: input.firstName,
      pendingLastName: input.lastName,
      pendingMobile: input.mobileNumber ?? null,
      pendingPasswordHash: await bcrypt.hash(input.password, SALT_ROUNDS),
    },
  });
  const sent = await sendOtp(claim.id, input.email, claim.company.companyName, false);
  return { email: input.email, resendCooldown: sent.resendCooldown, breachWarning: breach.warning };
}

export async function resendOnboardingOtp(token: string): Promise<{ resendCooldown: number }> {
  const claim = await claimForOnboarding(token);
  if (!claim.pendingEmail || !claim.pendingPasswordHash) {
    throw new AppError('Enter your details first.', 400, 'CLAIM_OTP_NOT_SENT');
  }
  if (claim.otpResendCount >= getOtpMaxResendAttempts()) {
    throw new AppError(
      'Maximum resend attempts reached. Please try again later.',
      429,
      'OTP_MAX_RESEND'
    );
  }
  assertCooldown(claim.otpSentAt);
  return sendOtp(claim.id, claim.pendingEmail, claim.company.companyName, true);
}

interface Completion {
  userId: string;
  created: boolean;
  /** The previous holder's sessions, ended in the hand-over */
  endedSessions: string[];
  previous: { email: string; firstName: string | null } | null;
  cancelled: Array<{ email: string; firstName: string; lastName: string; reference: string }>;
  company: { id: string; companyName: string; slug: string | null };
}

/** Grant the free employer plan, as registration does (best-effort). */
async function grantFreePlan(userId: string): Promise<void> {
  try {
    const freePlan = await prisma.plan.findUnique({ where: { code: 'EMP_FREE' } });
    if (!freePlan) {
      logger.warn('EMP_FREE plan not found — claim auto-grant skipped', { userId });
      return;
    }
    const { manuallyGrantEntitlement } = await import('./entitlement.service');
    await manuallyGrantEntitlement({
      userId,
      planId: freePlan.id,
      validityDays: freePlan.validityDays ?? 7,
      source: 'BONUS',
      notes: 'Auto-granted on company claim',
      createdBy: null,
    });
  } catch (err) {
    logger.error('Claim EMP_FREE grant failed (non-fatal)', err);
  }
}

/**
 * Confirm the email code and hand the company over, in one transaction:
 *   - an unclaimed profile gets a new employer account (the claimant's);
 *   - a registered company's existing account takes the claimant's email,
 *     mobile number, password and name, and loses every way back in for the
 *     previous holder: sessions, passkeys, MFA, social sign-in, push devices,
 *     webhooks and (if the reviewer chose) team seats;
 *   - the company becomes verified with the claim's GST and PAN details, and
 *     a verification record says how.
 * Then signs the claimant in.
 */
export async function completeOnboarding(args: {
  token: string;
  otp: string;
  userAgent?: string;
  ipAddress?: string;
}) {
  const claim = await claimForOnboarding(args.token);
  await checkOtpAttempts(`claim:${claim.id}`);
  if (!claim.pendingEmail || !claim.pendingPasswordHash || !claim.otpHash || !claim.otpExpiresAt) {
    throw new AppError('Enter your details to get a code first.', 400, 'CLAIM_OTP_NOT_SENT');
  }
  if (claim.otpExpiresAt.getTime() < Date.now()) {
    throw new AppError('This code has expired. Send a new one.', 400, 'CLAIM_OTP_EXPIRED');
  }
  // checkOtpAttempts (above) counts the tries here, right or wrong
  if (
    !codeMatches('company-claim', subjectOf(claim.id, claim.pendingEmail), args.otp, claim.otpHash)
  ) {
    throw new AppError(
      'That code is not right. Check the email and try again.',
      400,
      'CLAIM_OTP_INVALID'
    );
  }

  const now = new Date();
  const removeTeam =
    claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT &&
    (claim.approvalOptions as { removeTeamMembers?: boolean } | null)?.removeTeamMembers !== false;

  const { releaseHoldEffects } = await import('./company-integrity.service');
  let done: Completion;
  try {
    done = await prisma.$transaction(
      async (tx) => {
        const company = await tx.companyProfile.findUnique({
          where: { id: claim.companyId },
          select: CLAIM_TARGET_SELECT,
        });
        const verdict = claimabilityOf(company);
        if (!company || !verdict.claimable || verdict.subject !== claim.subject) {
          throw new AppError(
            `This company can no longer be claimed this way. Write to support@hireadda.in quoting ${claim.reference}.`,
            409,
            'CLAIM_TARGET_CHANGED'
          );
        }
        if (
          claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT &&
          company.userId !== claim.subjectUserId
        ) {
          throw new AppError(
            `The company's account changed after the claim was made. Write to support@hireadda.in quoting ${claim.reference}.`,
            409,
            'CLAIM_TARGET_CHANGED'
          );
        }
        const ownUserId =
          claim.subject === CompanyClaimSubject.REGISTERED_ACCOUNT ? company.userId : null;
        await assertCredentialsFree(tx, {
          email: claim.pendingEmail!,
          mobileNumber: claim.pendingMobile,
          ownUserId,
        });
        const legalClash = await tx.companyProfile.findFirst({
          where: {
            id: { not: company.id },
            OR: [
              ...(claim.gstNumber ? [{ gstNumber: claim.gstNumber }] : []),
              ...(claim.cinNumber ? [{ cinNumber: claim.cinNumber }] : []),
            ],
          },
          select: { id: true },
        });
        if ((claim.gstNumber || claim.cinNumber) && legalClash) {
          throw new AppError(
            `The company's GSTIN or CIN is on another company on Hire Adda. Write to support@hireadda.in quoting ${claim.reference}.`,
            409,
            'CLAIM_LEGAL_ID_TAKEN'
          );
        }
        if (await verifiedPanHolder(claim.panNumber, company.id, tx)) {
          throw new AppError(
            `A company with the same PAN was verified on Hire Adda meanwhile. Write to support@hireadda.in quoting ${claim.reference}.`,
            409,
            'CLAIM_LEGAL_ID_TAKEN'
          );
        }

        // The claim is spent first, so a second, concurrent confirmation fails here.
        const won = await tx.companyClaim.updateMany({
          where: { id: claim.id, status: S.APPROVED, onboardTokenHash: claim.onboardTokenHash },
          data: {
            status: S.COMPLETED,
            completedAt: now,
            closedAt: now,
            onboardTokenHash: null,
            onboardTokenExpiresAt: null,
            otpHash: null,
            otpExpiresAt: null,
            pendingPasswordHash: null,
          },
        });
        if (won.count === 0) throw LINK_INVALID();

        const firstName = claim.pendingFirstName ?? claim.firstName;
        const lastName = claim.pendingLastName ?? claim.lastName;
        const email = claim.pendingEmail!;
        let userId: string;
        let previous: Completion['previous'] = null;
        let endedSessions: string[] = [];

        if (claim.subject === CompanyClaimSubject.UNCLAIMED_PROFILE) {
          const user = await tx.user.create({
            data: {
              email,
              password: claim.pendingPasswordHash,
              firstName,
              lastName,
              role: Role.EMPLOYER,
              mobileNumber: claim.pendingMobile,
              isEmailVerified: true,
              lastLoginAt: now,
              lastLoginIp: args.ipAddress,
            },
            select: { id: true },
          });
          userId = user.id;
        } else {
          const owner = await tx.user.findUniqueOrThrow({
            where: { id: company.userId! },
            select: { id: true, email: true, firstName: true, mobileNumber: true },
          });
          previous = { email: owner.email, firstName: owner.firstName };
          userId = owner.id;
          await tx.user.update({
            where: { id: owner.id },
            data: {
              email,
              password: claim.pendingPasswordHash,
              firstName,
              lastName,
              mobileNumber: claim.pendingMobile,
              isMobileVerified:
                claim.pendingMobile !== null && claim.pendingMobile === owner.mobileNumber
                  ? undefined
                  : false,
              isEmailVerified: true,
              // Every way the previous holder could get back in.
              googleId: null,
              linkedinId: null,
              mfaEnabled: false,
              mfaSecret: null,
              mfaBackupCodes: [],
              mfaRecoveryToken: null,
              mfaRecoveryExpires: null,
              passwordResetToken: null,
              passwordResetExpires: null,
              emailVerificationToken: null,
              emailVerificationExpires: null,
              mobileVerificationToken: null,
              mobileVerificationExpires: null,
              whatsappNumber: null,
              isWhatsappVerified: false,
              whatsappVerificationToken: null,
              whatsappVerificationExpires: null,
              pendingEmail: null,
              pendingMobileNumber: null,
              emailOtpResendCount: 0,
              emailOtpLastSentAt: null,
              mobileOtpResendCount: 0,
              mobileOtpLastSentAt: null,
              loginAttempts: 0,
              lockUntil: null,
              lastLoginAt: now,
              lastLoginIp: args.ipAddress,
            },
          });
          // Signed out everywhere, in the same transaction as the hand-over.
          endedSessions = (
            await tx.session.findMany({ where: { userId, isActive: true }, select: { id: true } })
          ).map((x) => x.id);
          await tx.session.updateMany({
            where: { userId, isActive: true },
            data: { isActive: false },
          });
          await tx.refreshToken.updateMany({
            where: { userId, isRevoked: false },
            data: { isRevoked: true },
          });
          await tx.webAuthnCredential.deleteMany({ where: { userId } });
          await tx.mfaTrustedDevice.deleteMany({ where: { userId } });
          await tx.knownDevice.deleteMany({ where: { userId } });
          await tx.pushSubscription.deleteMany({ where: { userId } });
          await tx.deviceToken.deleteMany({ where: { userId } });
          await tx.webhookEndpoint.updateMany({ where: { userId }, data: { isActive: false } });
          if (removeTeam) {
            await tx.employerTeamMember.updateMany({
              where: {
                companyId: company.id,
                status: { in: [TeamMemberStatus.PENDING, TeamMemberStatus.ACTIVE] },
              },
              data: {
                status: TeamMemberStatus.REVOKED,
                revokedAt: now,
                inviteToken: null,
                inviteExpiresAt: null,
              },
            });
          }
          // Requests the previous holder left open (waiting for review or for
          // their changes) are moot now.
          await tx.verificationRequest.updateMany({
            where: {
              userId,
              status: { in: [VerificationStatus.PENDING, VerificationStatus.REQUESTED_CHANGES] },
            },
            data: {
              status: VerificationStatus.REJECTED,
              reviewedAt: now,
              adminComments: `Closed: the company was verified through company claim ${claim.reference}`,
            },
          });
        }

        // Only while the company is still as it was checked: a second claim
        // completing at the same moment waits on this row, then matches nothing.
        const handedOver = await tx.companyProfile.updateMany({
          where: {
            id: company.id,
            isVerified: false,
            mergedIntoId: null,
            ...(claim.subject === CompanyClaimSubject.UNCLAIMED_PROFILE
              ? { userId: null, claimStatus: CompanyClaimStatus.UNCLAIMED }
              : { userId: claim.subjectUserId }),
          },
          data: {
            ...(claim.subject === CompanyClaimSubject.UNCLAIMED_PROFILE
              ? { userId, claimStatus: CompanyClaimStatus.OWNED, seoIndexable: true }
              : {}),
            isVerified: true,
            // The badge's two years start now (verification-maintenance.ts)
            verifiedAt: now,
            reverifyRemindedAt: null,
            // Proven by the claim: any identity hold ends with it
            integrityStatus: 'CLEAR',
            integrityReason: null,
            integrityUpdatedAt: now,
            integrityUpdatedBy: claim.reviewedBy,
            gstNumber: claim.gstNumber ?? undefined,
            panNumber: claim.panNumber,
            cinNumber: claim.cinNumber ?? undefined,
            llpinNumber: claim.llpinNumber ?? undefined,
            addressLine1: claim.addressLine1,
            addressLine2: claim.addressLine2,
            city: claim.city,
            state: claim.state,
            pincode: claim.pincode,
            country: 'India',
            ...(company.website ? {} : claim.website ? { website: claim.website } : {}),
            contactEmail: email,
            contactPhone: claim.pendingMobile ?? undefined,
            contactPersonName: `${firstName} ${lastName}`.trim(),
            contactPersonDesignation: claim.designation,
          },
        });
        if (handedOver.count === 0) {
          throw new AppError(
            `This company was claimed or changed a moment ago. Write to support@hireadda.in quoting ${claim.reference}.`,
            409,
            'CLAIM_TARGET_CHANGED'
          );
        }
        // What an identity hold took down comes back with it: the jobs it
        // paused and the company's visibility
        if (company.integrityStatus === 'UNDER_REVIEW') {
          await releaseHoldEffects(
            tx,
            { id: company.id, integrityPrevPublic: company.integrityPrevPublic },
            now
          );
        }
        await tx.verificationRequest.create({
          data: {
            userId,
            type: claim.hasGst ? VerificationType.GST : VerificationType.IDENTITY,
            status: VerificationStatus.APPROVED,
            reviewedBy: claim.reviewedBy,
            reviewedAt: claim.reviewedAt ?? now,
            adminComments: `Verified through company claim ${claim.reference}`,
            data: {
              source: 'company_claim',
              claimId: claim.id,
              reference: claim.reference,
              gstNumber: claim.gstNumber,
              panNumber: claim.panNumber,
            },
          },
        });

        // Other claims for this company end here.
        const others = await tx.companyClaim.findMany({
          where: { companyId: company.id, id: { not: claim.id }, status: { in: OPEN_STATUSES } },
          select: { id: true, email: true, firstName: true, lastName: true, reference: true },
        });
        if (others.length) {
          await tx.companyClaim.updateMany({
            where: { id: { in: others.map((o) => o.id) } },
            data: {
              status: S.CANCELLED,
              closedAt: now,
              infoTokenHash: null,
              infoTokenExpiresAt: null,
              onboardTokenHash: null,
              onboardTokenExpiresAt: null,
              pendingPasswordHash: null,
              otpHash: null,
              otpExpiresAt: null,
              decisionMessage: 'The company was claimed and verified by its representative.',
            },
          });
          await tx.companyClaimEvent.createMany({
            data: others.map((o) => ({
              claimId: o.id,
              type: CompanyClaimEventType.CANCELLED,
              message: 'The company was claimed and verified by its representative.',
              data: { completedClaim: claim.reference } as Prisma.InputJsonValue,
            })),
          });
        }
        if (claim.subject === CompanyClaimSubject.UNCLAIMED_PROFILE) {
          await tx.companyRegistrationMatch.updateMany({
            where: { unclaimedCompanyId: company.id, status: CompanyMatchStatus.OPEN },
            data: {
              status: CompanyMatchStatus.DISMISSED,
              decidedAt: now,
              note: `Claimed by its representative (${claim.reference})`,
            },
          });
        }
        await addEvent(tx, claim.id, CompanyClaimEventType.COMPLETED, {
          data: { userId, subject: claim.subject, teamRemoved: removeTeam },
        });
        await tx.companyClaim.update({ where: { id: claim.id }, data: { userId } });

        return {
          userId,
          created: claim.subject === CompanyClaimSubject.UNCLAIMED_PROFILE,
          endedSessions,
          previous,
          cancelled: others,
          company: { id: company.id, companyName: company.companyName, slug: company.slug },
        };
      },
      { timeout: 30_000, maxWait: 10_000 }
    );
  } catch (err) {
    if (isUniqueViolation(err)) {
      if (isUniqueViolation(err, 'email')) {
        throw fieldError('email', 'This email already has a Hire Adda account. Use another email.');
      }
      if (isUniqueViolation(err, 'mobileNumber')) {
        throw fieldError('mobileNumber', 'This mobile number is on another Hire Adda account.');
      }
      throw new AppError(
        `The company's details clash with another company on Hire Adda. Write to support@hireadda.in quoting ${claim.reference}.`,
        409,
        'CLAIM_LEGAL_ID_TAKEN'
      );
    }
    throw err;
  }

  await resetOtpAttempts(`claim:${claim.id}`);
  // Verified by the claim: jobs the company had waiting for review go live
  // (job-review.service.ts). Never throws.
  void import('./job-review.service')
    .then(({ releaseJobsAwaitingReview }) => releaseJobsAwaitingReview(done.company.id))
    .catch(() => {});
  if (!done.created) {
    // The previous holder's sessions ended in the transaction; this clears
    // the cached session and token state and tells their open tabs why, by
    // session id, so the claimant's new session (opened next) is never caught.
    try {
      const { sessionService } = await import('./session.service');
      const { revokeAllUserTokens } = await import('./token.service');
      await sessionService.endSessions(done.endedSessions);
      await revokeAllUserTokens(done.userId);
      await sessionService.announceEnded({ sessionIds: done.endedSessions }, 'account_claimed');
    } catch (err) {
      logger.error('Claim: cached session state not cleared', {
        userId: done.userId,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: done.userId },
    select: {
      id: true,
      email: true,
      role: true,
      firstName: true,
      lastName: true,
      avatar: true,
      mobileNumber: true,
      isMobileVerified: true,
      isWhatsappVerified: true,
      whatsappNumber: true,
      isActive: true,
      isSuspended: true,
      isEmailVerified: true,
      mfaEnabled: true,
      lastLoginAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  const { generateTokens } = await import('./auth.service');
  const tokens = await generateTokens(user, args.userAgent, args.ipAddress);

  void afterCompletion(claim.id, claim.reference, user, done);
  return { user, ...tokens };
}

/** Everything after the hand-over that must not hold up the claimant's sign-in. */
async function afterCompletion(
  claimId: string,
  reference: string,
  user: {
    id: string;
    email: string;
    role: Role;
    firstName: string | null;
    lastName: string | null;
  },
  done: Completion
): Promise<void> {
  try {
    const name = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || 'there';
    await sendClaimEmail(
      user.email,
      claimCompletedEmail({
        name,
        companyName: done.company.companyName,
        dashboardUrl: frontendUrl('/employer'),
        companyUrl: done.company.slug ? frontendUrl(`/companies/${done.company.slug}`) : null,
      })
    );
    if (done.previous && done.previous.email.toLowerCase() !== user.email.toLowerCase()) {
      await sendClaimEmail(
        done.previous.email,
        claimAccountTakenOverEmail({
          name: done.previous.firstName ?? 'there',
          companyName: done.company.companyName,
          reference,
        })
      );
    }
    for (const other of done.cancelled) {
      await sendClaimEmail(
        other.email,
        claimCancelledEmail({
          name: fullName(other.firstName, other.lastName),
          companyName: done.company.companyName,
          reference: other.reference,
        })
      );
    }
    if (done.created) await grantFreePlan(user.id);
    // Duplicate and impersonation cases about the company close: its
    // representative proved it (company integrity)
    try {
      const { clearReviewHold } = await import('./company-integrity.service');
      await clearReviewHold({
        companyId: done.company.id,
        actorId: null,
        note: `Claimed by its representative (${reference})`,
        resolution: 'CLAIMED',
        viaVerification: true,
      });
    } catch (err) {
      logger.warn('Integrity cases not closed after a claim', {
        claimId,
        err: err instanceof Error ? err.message : err,
      });
    }

    const { publishEvent } = await import('../kafka/producer');
    const { KafkaTopics } = await import('../kafka/topics');
    if (done.created) {
      publishEvent(KafkaTopics.USER_REGISTERED, user.id, {
        userId: user.id,
        email: user.email,
        role: user.role,
        // The producer sets `source` itself: this says how the account came to be.
        via: 'company_claim',
      }).catch(() => {});
    }
    publishEvent(KafkaTopics.COMPANY_VERIFIED, user.id, {
      userId: user.id,
      companyId: done.company.id,
      via: 'company_claim',
    }).catch(() => {});

    const { AuditService } = await import('./audit.service');
    await AuditService.log({
      action: done.created ? 'COMPANY_CLAIM_COMPLETED' : 'COMPANY_CLAIM_ACCOUNT_TAKEN_OVER',
      entity: 'CompanyClaim',
      entityId: claimId,
      performedBy: user.id,
      details: {
        reference,
        companyId: done.company.id,
        newAccount: done.created,
        claimsCancelled: done.cancelled.length,
      },
    });

    const { SEARCH_TAGS, bumpTags, companySlugTag } = await import('./cache-tags');
    await bumpTags([
      SEARCH_TAGS.employers,
      SEARCH_TAGS.jobs,
      ...(done.company.slug ? [companySlugTag(done.company.slug)] : []),
    ]);
    await tellReviewers({
      claimId,
      title: `Claim ${reference} completed`,
      message: `${done.company.companyName} is now ${done.created ? 'owned' : 'held'} by its verified representative.`,
    });
    const { trackServerEvent } = await import('../tracking/ingest');
    if (done.created) {
      void trackServerEvent(
        user.id,
        { name: 'sign_up', params: { method: 'company_claim', role: user.role } },
        { role: user.role, dedupeKey: `sign_up:${user.id}` }
      );
    }
  } catch (err) {
    logger.error('Company claim follow-up failed', {
      claimId,
      err: err instanceof Error ? err.message : err,
    });
  }
}
