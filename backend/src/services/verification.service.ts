import crypto from 'crypto';
import path from 'path';
import {
  AccountType,
  CompanyClaimRelationship,
  Prisma,
  Role,
  TeamMemberStatus,
  VerificationDocumentKind,
  VerificationStatus,
  VerificationType,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import {
  deleteFileFromR2,
  downloadFileFromR2,
  extractR2KeyFromUrl,
  putBufferToR2,
  uploadFileToR2,
} from './storage.service';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { checkGstin, gstinProblem, normalizeGstin } from '../utils/gstin';
import { inspectDocument, forensicsOf, type DocumentForensics } from '../utils/document-forensics';
import {
  PAN_PATTERN,
  legalIdentityChecks,
  normalizeLegalCode,
  panTypeProblem,
  registeredEntitySuffix,
  type IdentityCheck,
} from '../utils/legal-identity';
import { isIdentityBlocked } from './company-identity.service';
import { listOrderBy, type ListSort } from '../utils/list-sort';
import { settleWorkItem, workItem } from './staff-work-items';
import {
  REGISTRY_OVERRIDE_MIN_NOTE,
  autoLookupGstin,
  cachedGstinLookup,
  registryChecks,
  registryConfigured,
  registryRedFlag,
  type RegistryRecord,
} from './legal-registry.service';

/**
 * Verification requests: a candidate proving who they are or where they
 * worked, an employer proving the company (GST) or, for an individual
 * account, the person behind it (identity).
 *
 *   PENDING ──approve──▶ APPROVED ──revoke──▶ REJECTED (revokedAt set)
 *      │  ▲                  (employer GST/identity: the company badge)
 *      │  └──resubmit── REQUESTED_CHANGES
 *      └──reject──▶ REJECTED
 *
 * Every step is a VerificationEvent, so reviewers see the whole history and
 * the requester sees theirs. Evidence is stored under a private R2 key that
 * never leaves the server (the API sends the file itself); each submission
 * gets a review deadline (SLA) that the SLA worker escalates when it passes.
 */

const { GST, IDENTITY, EMPLOYMENT } = VerificationType;
const { PENDING, APPROVED, REJECTED, REQUESTED_CHANGES } = VerificationStatus;

/** What each role may ask to have verified. */
export const ALLOWED_TYPES: Partial<Record<Role, VerificationType[]>> = {
  [Role.EMPLOYER]: [GST, IDENTITY],
  [Role.CANDIDATE]: [IDENTITY, EMPLOYMENT],
};

/** An employer's GST or identity approval is what verifies the company. */
export const COMPANY_TYPES: VerificationType[] = [GST, IDENTITY];

/** Requests a reviewer can still decide. */
export const OPEN_STATUSES: VerificationStatus[] = [PENDING, REQUESTED_CHANGES];

/** Hours a reviewer has to decide, counted from submission or resubmission. */
export const SLA_HOURS: Record<VerificationType, number> = {
  GST: 48,
  IDENTITY: 48,
  // Often waits on a previous employer's answer
  EMPLOYMENT: 120,
};

/** These need a document; employment can be confirmed with the previous employer instead. */
// An employment check needs proof too (10 Nov 2026): employers see "Employment
// verified at …", so a job is never verified on the candidate's word
const DOCUMENT_REQUIRED: VerificationType[] = [GST, IDENTITY, EMPLOYMENT];
/** A candidate's employment checks open at once (one per company). */
const MAX_OPEN_EMPLOYMENT_CHECKS = 3;

/** A company's Verified badge lasts this long, then it verifies again (verification-maintenance.ts). */
export const VERIFICATION_VALID_DAYS = 730;
/** A renewal request may be made this many days before the badge runs out. */
export const RENEWAL_OPENS_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/** When a badge granted at `verifiedAt` runs out (null: no date on record). */
export function badgeExpiresAt(verifiedAt: Date | null | undefined): Date | null {
  return verifiedAt ? new Date(verifiedAt.getTime() + VERIFICATION_VALID_DAYS * DAY_MS) : null;
}

/** A verified company within its renewal window may ask for verification again. */
function renewalOpen(profile: { isVerified: boolean; verifiedAt: Date | null } | null): boolean {
  const expires = profile?.isVerified ? badgeExpiresAt(profile.verifiedAt) : null;
  return Boolean(expires && Date.now() >= expires.getTime() - RENEWAL_OPENS_DAYS * DAY_MS);
}

const { COMPANY_PAN, REGISTRATION_CERTIFICATE, AUTHORISATION_LETTER } = VerificationDocumentKind;

/**
 * The company's papers on a company account's identity request, by upload
 * field (see companyProofRules). The request's own document, the person's
 * ID, stays on the request.
 */
export const COMPANY_DOCUMENT_FIELDS = [
  { field: 'companyPan', kind: COMPANY_PAN },
  { field: 'registrationDocument', kind: REGISTRATION_CERTIFICATE },
  { field: 'authorisationLetter', kind: AUTHORISATION_LETTER },
] as const;

/** Papers a government body issues: their forensics are judged more strictly (as for a claim). */
const OFFICIAL_KINDS: VerificationDocumentKind[] = [COMPANY_PAN, REGISTRATION_CERTIFICATE];

/**
 * All of a request's files together, as for a company claim: each file may
 * be 5 MB (the upload route), and the four on a company's identity request
 * would otherwise come to 20 MB, the most the web proxies accept.
 */
const MAX_TOTAL_BYTES = 15 * 1024 * 1024;
export type CompanyDocumentField = (typeof COMPANY_DOCUMENT_FIELDS)[number]['field'];
/** The company's papers as uploaded, by field. */
export type CompanyDocumentFiles = Partial<Record<CompanyDocumentField, Express.Multer.File>>;

/** The requester's role at the company: the same choices as a company claim. */
const COMPANY_ROLES: string[] = Object.values(CompanyClaimRelationship);
/** Roles that must show a letter authorising them to act for the company. */
const NEEDS_AUTHORISATION: string[] = [
  CompanyClaimRelationship.AUTHORISED_SIGNATORY,
  CompanyClaimRelationship.HR_TALENT,
  CompanyClaimRelationship.EMPLOYEE,
];
/** Whether a role needs the authorisation letter (an unknown one does). */
const needsAuthorisation = (role: unknown): boolean =>
  typeof role !== 'string' || !COMPANY_ROLES.includes(role) || NEEDS_AUTHORISATION.includes(role);

const DOCUMENT_FOLDER = 'verification-docs';
/** How long a previous employer's confirm/deny link works. */
const EMPLOYER_LINK_DAYS = 14;

export const ID_DOCUMENT_TYPES = [
  'PAN',
  'AADHAAR',
  'PASSPORT',
  'DRIVING_LICENCE',
  'VOTER_ID',
  'OTHER',
] as const;

export const VERIFICATION_EVENT = {
  SUBMITTED: 'SUBMITTED',
  RESUBMITTED: 'RESUBMITTED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CHANGES_REQUESTED: 'CHANGES_REQUESTED',
  REVOKED: 'REVOKED',
  ESCALATED: 'ESCALATED',
  AUTO_ESCALATED: 'AUTO_ESCALATED',
  SLA_SET: 'SLA_SET',
  CHAIN_SET: 'CHAIN_SET',
  CHAIN_CLEARED: 'CHAIN_CLEARED',
  LEVEL_APPROVED: 'LEVEL_APPROVED',
  EMPLOYER_CONTACTED: 'EMPLOYER_CONTACTED',
  EMPLOYER_CONFIRMED: 'EMPLOYER_CONFIRMED',
  EMPLOYER_DENIED: 'EMPLOYER_DENIED',
  DOCUMENT_VIEWED: 'DOCUMENT_VIEWED',
  /** The files were deleted under the retention rule (verification-maintenance.ts) */
  DOCUMENTS_PURGED: 'DOCUMENTS_PURGED',
} as const;

const E = VERIFICATION_EVENT;

/** The steps a requester sees in their own history. */
const REQUESTER_EVENTS = new Set<string>([
  E.SUBMITTED,
  E.RESUBMITTED,
  E.APPROVED,
  E.REJECTED,
  E.CHANGES_REQUESTED,
  E.REVOKED,
  E.EMPLOYER_CONTACTED,
  E.EMPLOYER_CONFIRMED,
  E.EMPLOYER_DENIED,
  E.DOCUMENTS_PURGED,
]);

/** Steps whose comments are written for the requester. */
const DECISION_EVENTS = new Set<string>([E.APPROVED, E.REJECTED, E.CHANGES_REQUESTED, E.REVOKED]);

const DECISION_EVENT: Record<string, string> = {
  [APPROVED]: E.APPROVED,
  [REJECTED]: E.REJECTED,
  [REQUESTED_CHANGES]: E.CHANGES_REQUESTED,
};

/** What the requester is told, per decision. */
type Outcome = 'approved' | 'rejected' | 'changes_requested' | 'revoked';

const OUTCOME: Record<string, Outcome> = {
  [APPROVED]: 'approved',
  [REJECTED]: 'rejected',
  [REQUESTED_CHANGES]: 'changes_requested',
};

/** Keys a requester may send for each type, with their maximum length. */
const DATA_FIELDS: Record<VerificationType, Record<string, number>> = {
  GST: { gstNumber: 20, legalName: 200, notes: 1000 },
  // role: their role at the company, on a company account's request
  IDENTITY: { documentType: 30, fullName: 200, role: 40, notes: 1000 },
  EMPLOYMENT: {
    companyName: 200,
    designation: 200,
    startDate: 20,
    endDate: 20,
    hrEmail: 200,
    notes: 1000,
  },
};

/** What a reviewer may see, worked out by the controller from their grants. */
export interface ReviewerScope {
  /** Roles whose requests they may see; undefined for a super-admin (all). */
  subjects?: Role[];
  canSeeDocuments: boolean;
}

// ── Helpers ─────────────────────────────────────────────────────────────

/**
 * `data` as an object. Requests before Oct 2026 stored it JSON-encoded a
 * second time (a string), which every reader then spread character by
 * character.
 */
export function requestData(raw: unknown): Record<string, unknown> {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** The fields this type accepts, trimmed, without markup and within length. */
function cleanSubmissionData(type: VerificationType, raw: unknown): Record<string, string> {
  const input = requestData(raw);
  const out: Record<string, string> = {};
  for (const [key, max] of Object.entries(DATA_FIELDS[type])) {
    const value = input[key];
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    const text = String(value).replace(/[<>]/g, '').trim().slice(0, max);
    if (text) out[key] = text;
  }
  if (out.gstNumber) out.gstNumber = normalizeGstin(out.gstNumber) ?? '';
  if (out.documentType && !(ID_DOCUMENT_TYPES as readonly string[]).includes(out.documentType)) {
    out.documentType = 'OTHER';
  }
  if (out.role && !COMPANY_ROLES.includes(out.role)) delete out.role;
  if (out.hrEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.hrEmail)) delete out.hrEmail;
  return out;
}

const sha256 = (input: crypto.BinaryLike) =>
  crypto.createHash('sha256').update(input).digest('hex');

const slaFrom = (start: Date, type: VerificationType) =>
  new Date(start.getTime() + SLA_HOURS[type] * 60 * 60 * 1000);

/** The type to serve a legacy file with (new ones keep the type they were uploaded with). */
function mimeTypeOf(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return 'application/octet-stream';
}

interface ChainStep {
  level: number;
  approverId: string;
  approvedAt?: string;
  comments?: string;
}

/** A request's approval chain (none: an empty list), lowest level first. */
function chainSteps(raw: unknown): ChainStep[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (s): s is ChainStep =>
        !!s &&
        typeof s === 'object' &&
        typeof (s as ChainStep).level === 'number' &&
        typeof (s as ChainStep).approverId === 'string'
    )
    .sort((a, b) => a.level - b.level);
}

/**
 * Company pages, the directory and job cards show the badge: make their
 * caches stale now. (The search sync bumps the same tags within seconds; the
 * company claim does this too.)
 */
async function bumpCompanyCaches(slug: string | null | undefined): Promise<void> {
  try {
    const { SEARCH_TAGS, bumpTags, companySlugTag } = await import('./cache-tags');
    await bumpTags([
      SEARCH_TAGS.employers,
      SEARCH_TAGS.jobs,
      ...(slug ? [companySlugTag(slug)] : []),
    ]);
  } catch {
    /* the search sync bumps them anyway */
  }
}

/** A display-safe file name (the original, without paths or control characters). */
function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'document';
  const cleaned = Array.from(base)
    .filter((ch) => ch.charCodeAt(0) >= 32 && !'<>"\'`'.includes(ch))
    .join('')
    .trim();
  return (cleaned || 'document').slice(0, 150);
}

interface StoredDocument {
  documentKey: string;
  documentName: string;
  documentMimeType: string;
  documentSize: number;
  documentSha256: string;
  documentForensics: Prisma.InputJsonValue;
}

/**
 * Store the evidence under a private key (it is scanned on the way in), with
 * what the file says about itself (utils/document-forensics.ts). `official`:
 * a government-issued document (a GST certificate), judged more strictly.
 */
async function storeDocument(file: Express.Multer.File, official = false): Promise<StoredDocument> {
  const forensics = await inspectDocument(file.buffer, file.mimetype, { official });
  try {
    const { key } = await uploadFileToR2(
      file.buffer,
      file.originalname,
      DOCUMENT_FOLDER,
      file.mimetype
    );
    return {
      documentKey: key,
      documentName: cleanFileName(file.originalname),
      documentMimeType: file.mimetype,
      documentSize: file.size,
      documentSha256: sha256(file.buffer),
      documentForensics: forensics as unknown as Prisma.InputJsonValue,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.error('Verification document not stored', {
      err: err instanceof Error ? err.message : err,
    });
    throw new AppError(
      "We couldn't store your document. Please try again in a moment.",
      503,
      'DOCUMENT_STORE_FAILED'
    );
  }
}

/** Best effort: a file nobody points at any more is deleted, a failure only logged. */
async function discardDocument(key: string | null | undefined): Promise<void> {
  if (!key) return;
  await deleteFileFromR2(key).catch((err) =>
    logger.warn('Verification document not deleted', {
      key,
      err: err instanceof Error ? err.message : err,
    })
  );
}

/** The R2 key of a request's evidence: the private key, or the one inside a legacy public URL. */
function documentKeyOf(row: { documentKey: string | null; documentUrl: string | null }) {
  return row.documentKey ?? (row.documentUrl ? extractR2KeyFromUrl(row.documentUrl) : null);
}

// ── Proving the company ─────────────────────────────────────────────────

/** The company profile fields the rules below read. */
interface ProofProfile {
  accountType: AccountType | null;
  gstNumber: string | null;
  panNumber: string | null;
  cinNumber: string | null;
  llpinNumber: string | null;
}

/**
 * How an employer proves their company, from its profile:
 *  - an individual or proprietor: identity (a personal ID), or GST;
 *  - a company with a GSTIN on its profile: GST only (the REG-06
 *    certificate proves the business, not just the person);
 *  - a company without one: GST, or identity with the company's PAN card,
 *    its registration certificate and, unless the requester owns or directs
 *    it, a letter authorising them (the rules a company claim follows too).
 * An account type never chosen counts as a company. Identity also needs a
 * PAN on the profile that fits the account (identityPanProblem). An
 * individual account named like a registered company is flagged to the
 * reviewer (identityProof.registeredName), not refused.
 */
export function companyProofRules(profile: Pick<ProofProfile, 'accountType' | 'gstNumber'> | null) {
  const company = profile?.accountType !== AccountType.INDIVIDUAL;
  const gstin = normalizeGstin(profile?.gstNumber);
  const hasGstin = Boolean(gstin) && !gstinProblem(gstin);
  return {
    company,
    /** identity is not offered: the company has a GSTIN */
    gstRequired: company && hasGstin,
    /** identity needs the company's papers besides the person's ID */
    companyDocuments: company && !hasGstin,
  };
}

/**
 * Why the profile's PAN stops an identity verification, or null. Identity
 * verifies the PAN on the profile (one legal entity, one verified company),
 * so it must be there, valid, and fit the account (panTypeProblem). Worded
 * for either side: callers add what the reader should do.
 */
function identityPanProblem(profile: ProofProfile): { code: string; message: string } | null {
  const pan = normalizeLegalCode(profile.panNumber);
  if (!pan) {
    return {
      code: 'PAN_REQUIRED',
      message: 'The company profile has no PAN, which identity verification checks.',
    };
  }
  if (!PAN_PATTERN.test(pan)) {
    return { code: 'PAN_INVALID', message: "The PAN on the company profile isn't a valid PAN." };
  }
  const type = panTypeProblem({
    pan,
    accountType: profile.accountType,
    cin: profile.cinNumber,
    llpin: profile.llpinNumber,
  });
  return type ? { code: 'PAN_TYPE_MISMATCH', message: type.message } : null;
}

/** A 400 the form shows next to the field. */
function fieldError(field: string, message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field, message, code: 'custom' }];
  return err;
}

/**
 * What a company account's identity request still lacks for the requester to
 * send it: their role at the company, and the company's papers it would then
 * hold (`present`: kinds already on the request plus this upload).
 */
function assertCompanyDocuments(role: unknown, present: Set<VerificationDocumentKind>): void {
  if (typeof role !== 'string' || !COMPANY_ROLES.includes(role)) {
    throw fieldError('role', 'Choose your role at the company.');
  }
  if (!present.has(COMPANY_PAN)) {
    throw fieldError(
      'companyPan',
      "Attach the company's PAN card (the proprietor's, for a sole proprietorship)."
    );
  }
  if (!present.has(REGISTRATION_CERTIFICATE)) {
    throw fieldError(
      'registrationDocument',
      "Attach the company's certificate of incorporation or registration."
    );
  }
  if (needsAuthorisation(role) && !present.has(AUTHORISATION_LETTER)) {
    throw fieldError(
      'authorisationLetter',
      'Attach a letter on company letterhead, signed by a director, partner or the owner, authorising you to act for the company.'
    );
  }
}

/** The company papers a reviewer would still need before approving, or none. */
function missingCompanyDocuments(role: unknown, present: Set<VerificationDocumentKind>): string[] {
  const missing: string[] = [];
  if (!present.has(COMPANY_PAN)) missing.push("the company's PAN card");
  if (!present.has(REGISTRATION_CERTIFICATE)) {
    missing.push("the company's certificate of incorporation or registration");
  }
  if (needsAuthorisation(role) && !present.has(AUTHORISATION_LETTER)) {
    missing.push(
      typeof role === 'string' && COMPANY_ROLES.includes(role)
        ? 'a letter authorising the requester to act for the company'
        : 'their role at the company (and, unless they own or direct it, a letter authorising them)'
    );
  }
  return missing;
}

/** All of a request's files together within MAX_TOTAL_BYTES. */
function assertTotalSize(files: Array<Express.Multer.File | undefined>): void {
  const total = files.reduce((sum, f) => sum + (f?.size ?? 0), 0);
  if (total > MAX_TOTAL_BYTES) {
    throw fieldError(
      'documents',
      `Your documents add up to ${(total / 1024 / 1024).toFixed(1)} MB; together they can be at most ${MAX_TOTAL_BYTES / 1024 / 1024} MB. Use smaller files (a scan at 150 to 200 dpi is enough).`
    );
  }
}

interface StoredCompanyDocument {
  kind: VerificationDocumentKind;
  doc: StoredDocument;
}

/**
 * Store the company's papers (scanned on the way in, like the request's own
 * document); if one fails, the ones already stored are deleted.
 */
async function storeCompanyDocuments(
  files: CompanyDocumentFiles
): Promise<StoredCompanyDocument[]> {
  const stored: StoredCompanyDocument[] = [];
  try {
    for (const { field, kind } of COMPANY_DOCUMENT_FIELDS) {
      const file = files[field];
      if (file) {
        stored.push({ kind, doc: await storeDocument(file, OFFICIAL_KINDS.includes(kind)) });
      }
    }
    return stored;
  } catch (err) {
    await Promise.all(stored.map((s) => discardDocument(s.doc.documentKey)));
    throw err;
  }
}

/** A stored company paper as its VerificationDocument row. */
function companyDocumentRow({ kind, doc }: StoredCompanyDocument) {
  return {
    kind,
    storageKey: doc.documentKey,
    fileName: doc.documentName,
    mimeType: doc.documentMimeType,
    sizeBytes: doc.documentSize,
    sha256: doc.documentSha256,
    forensics: doc.documentForensics,
  };
}

/**
 * A request's company papers for the requester's view. The storage key is
 * read only to tell whether the file still exists (toRequesterRow sends
 * `available`, never the key); the hash isn't read at all.
 */
const REQUESTER_DOCUMENT_SELECT = {
  kind: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
  storageKey: true,
} satisfies Prisma.VerificationDocumentSelect;

/** `data` for reviewers: everything but the previous employer's link token. */
export function reviewerData(raw: unknown): Record<string, unknown> {
  const data = requestData(raw);
  const contact = data.employmentContact;
  if (contact && typeof contact === 'object' && !Array.isArray(contact)) {
    const { token: _token, tokenHash: _hash, ...rest } = contact as Record<string, unknown>;
    return { ...data, employmentContact: rest };
  }
  return data;
}

/** `data` for the requester: what they sent, not our contact with their previous employer. */
function requesterData(raw: unknown): Record<string, unknown> {
  const { employmentContact: _contact, ...rest } = requestData(raw);
  return rest;
}

/** A non-empty trimmed string, else null. */
const plainText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/** A name compared without case, spacing or punctuation ("Ravi  Kumar." is "ravi kumar"). */
const nameKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The full name on a user account (their email when they gave none). */
const accountNameOf = (user: {
  firstName: string | null;
  lastName: string | null;
  email: string;
}) => [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email;

/**
 * A candidate's identity request: the name the ID has to carry is the
 * account's, which employers see beside "ID verified" (and which, changed,
 * withdraws the approval: revokeCandidateIdentity).
 */
function candidateIdentitySignal(request: SignalsSource): VerificationSignals['candidateIdentity'] {
  const accountName = accountNameOf(request.user);
  const typed = plainText(requestData(request.data).fullName);
  return {
    accountName,
    nameOnDocument: typed,
    nameDiffers: typed ? nameKey(typed) !== nameKey(accountName) : false,
  };
}

type DocumentColumns = {
  documentUrl: string | null;
  documentKey: string | null;
  documentName: string | null;
  documentSha256: string | null;
  data: Prisma.JsonValue | null;
};

/**
 * A request as reviewers receive it. The evidence is never in a list or
 * detail payload — it opens through GET /verifications/:id/document, which
 * checks `verifications.documents.view` and sends the file itself.
 * `documentRedacted` tells a reviewer without that grant that a file exists.
 */
function toReviewerRow<T extends DocumentColumns>(row: T, canSeeDocuments: boolean) {
  const { documentUrl, documentKey, documentSha256: _sha, documentName, data, ...rest } = row;
  const hasDocument = Boolean(documentKey || documentUrl);
  return {
    ...rest,
    data: reviewerData(data),
    documentUrl: null,
    documentName: canSeeDocuments ? documentName : null,
    hasDocument,
    documentRedacted: hasDocument && !canSeeDocuments,
  };
}

/** A row an admin just changed, as the API returns it: without the storage key. */
function withoutStorage<
  T extends {
    documentUrl: string | null;
    documentKey: string | null;
    documentSha256: string | null;
  },
>(row: T) {
  const { documentUrl, documentKey, documentSha256: _sha, ...rest } = row;
  return { ...rest, documentUrl: null, hasDocument: Boolean(documentKey || documentUrl) };
}

type RequesterSource = DocumentColumns & {
  id: string;
  userId: string;
  type: VerificationType;
  status: VerificationStatus;
  adminComments: string | null;
  reviewedAt: Date | null;
  slaDeadline: Date | null;
  documentMimeType: string | null;
  documentSize: number | null;
  revokedAt: Date | null;
  revocationReason: string | null;
  resubmittedAt: Date | null;
  resubmissionCount: number;
  createdAt: Date;
  updatedAt: Date;
  events?: Array<{ id: string; type: string; comments: string | null; createdAt: Date }>;
  /** The company's papers (REQUESTER_DOCUMENT_SELECT) */
  documents?: Array<{
    kind: VerificationDocumentKind;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: Date;
    storageKey: string | null;
  }>;
  documentsPurgedAt: Date | null;
};

/** A request as its requester receives it: no internal fields, no reviewer identity. */
function toRequesterRow(row: RequesterSource) {
  return {
    id: row.id,
    userId: row.userId,
    type: row.type,
    status: row.status,
    data: requesterData(row.data),
    adminComments: row.adminComments,
    reviewedAt: row.reviewedAt,
    slaDeadline: row.slaDeadline,
    documentUrl: null,
    hasDocument: Boolean(row.documentKey || row.documentUrl),
    documentName: row.documentName,
    documentMimeType: row.documentMimeType,
    documentSize: row.documentSize,
    // Each opens through GET /verifications/:id/document?kind=…
    documents: (row.documents ?? []).map((d) => ({
      kind: d.kind,
      fileName: d.fileName,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      createdAt: d.createdAt,
      // false once the retention rule deleted the file
      available: Boolean(d.storageKey),
    })),
    documentsPurgedAt: row.documentsPurgedAt,
    revokedAt: row.revokedAt,
    revocationReason: row.revocationReason,
    resubmittedAt: row.resubmittedAt,
    resubmissionCount: row.resubmissionCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    events: (row.events ?? [])
      .filter((e) => REQUESTER_EVENTS.has(e.type))
      .map((e) => ({
        id: e.id,
        type: e.type,
        createdAt: e.createdAt,
        comments: DECISION_EVENTS.has(e.type) ? e.comments : null,
      })),
  };
}

const REVIEWER_USER_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  avatar: true,
  role: true,
  companyProfile: {
    select: {
      id: true,
      companyName: true,
      slug: true,
      logo: true,
      gstNumber: true,
      isVerified: true,
      // A company or an individual, and hiring for itself or for clients
      accountType: true,
      hiringType: true,
    },
  },
  candidateProfile: { select: { id: true, profileImage: true } },
} satisfies Prisma.UserSelect;

const REVIEWER_LIST_INCLUDE = {
  user: { select: REVIEWER_USER_SELECT },
  reviewer: { select: { id: true, email: true, firstName: true, lastName: true } },
} satisfies Prisma.VerificationRequestInclude;

function typeNotAllowed(role: Role, type: VerificationType): AppError {
  if (role === Role.EMPLOYER && type === EMPLOYMENT) {
    return new AppError(
      "Employment verification is for candidates' past jobs. To verify your company, choose GST verification, or identity verification for an individual account.",
      400,
      'VERIFICATION_TYPE_NOT_ALLOWED'
    );
  }
  if (role === Role.CANDIDATE && type === GST) {
    return new AppError(
      'GST verification is for employers. Candidates can verify their identity or a past job.',
      400,
      'VERIFICATION_TYPE_NOT_ALLOWED'
    );
  }
  return new AppError(
    'Verification requests are for candidates and employers.',
    400,
    'VERIFICATION_TYPE_NOT_ALLOWED'
  );
}

function notifyRequester(
  userId: string,
  // COMPANY: the company's badge as a whole (a revocation can cover several requests)
  type: VerificationType | 'COMPANY',
  outcome: Outcome,
  comments?: string | null
): void {
  void import('./notification.service')
    .then(({ notificationService }) =>
      notificationService.notifyVerificationReviewed(userId, type, outcome, comments || undefined)
    )
    .catch((err) =>
      logger.warn('Verification decision notification failed', {
        userId,
        err: err instanceof Error ? err.message : err,
      })
    );
}

function notifyReviewers(
  userId: string,
  type: VerificationType,
  requestId: string,
  resubmitted: boolean
): void {
  void import('./notification.service')
    .then(({ notificationService }) =>
      notificationService.notifyAdminsNewVerification(userId, type, requestId, {
        resubmitted,
        reviewHours: SLA_HOURS[type],
      })
    )
    .catch((err) =>
      logger.warn('Verification reviewer notification failed', {
        requestId,
        err: err instanceof Error ? err.message : err,
      })
    );
}

/**
 * Active admins who may review requests from these roles: every super-admin,
 * and admins granted `verifications.candidate.view` / `.employer.view`.
 */
export async function verificationReviewers(subjects: Role[]) {
  const admins = await prisma.user.findMany({
    where: { role: { in: [Role.ADMIN, Role.SUPER_ADMIN] }, isActive: true, isSuspended: false },
    select: {
      id: true,
      role: true,
      email: true,
      mobileNumber: true,
      whatsappNumber: true,
      isEmailVerified: true,
      isWhatsappVerified: true,
    },
  });
  const { permissionService } = await import('./permission.service');
  const keys = subjects.map((r) =>
    r === Role.EMPLOYER ? 'verifications.employer.view' : 'verifications.candidate.view'
  );
  const out: typeof admins = [];
  for (const admin of admins) {
    for (const key of keys) {
      const allowed = await permissionService.can(admin.id, admin.role, key).catch(() => false);
      if (allowed) {
        out.push(admin);
        break;
      }
    }
  }
  return out;
}

export interface VerificationSignals {
  /** false for a type the role can't use (an employer's employment request) */
  typeAllowedForRole: boolean;
  gstin: {
    value: string | null;
    problem: string | null;
    pan: string | null;
    /** null when the profile has none to compare */
    matchesProfileGstin: boolean | null;
    matchesProfilePan: boolean | null;
    /** another company on Hire Adda that already holds this GSTIN */
    heldBy: { companyName: string; slug: string | null; owned: boolean } | null;
    /** open or approved requests from other accounts with the same GSTIN */
    sameGstinElsewhere: number;
  } | null;
  /** requests from other accounts that attached the very same file */
  sameDocumentElsewhere: number;
  account: {
    ageDays: number;
    emailVerified: boolean;
    mobileVerified: boolean;
  };
  /** Company integrity, for an employer's company request (null otherwise) */
  identity: {
    /** What the company's numbers (and the registry, when asked) say */
    checks: IdentityCheck[];
    /** Other companies sharing its GSTIN, PAN, domain or name */
    duplicates: Array<{
      id: string;
      companyName: string;
      slug: string | null;
      isVerified: boolean;
      integrityStatus: string;
      reasons: string[];
    }>;
    /** A verified company with the same PAN: approving is refused */
    panHeldBy: { companyName: string; slug: string | null } | null;
    integrity: {
      status: string;
      reason: string | null;
      openCases: Array<{ id: string; reference: string; kind: string; severity: string }>;
    };
    /** Unclaimed pages (from public listings) that match: mergeable on approval */
    unclaimedMatches: Array<{
      id: string;
      matchedBy: string;
      employerConfirmed: boolean;
      company: { id: string; companyName: string; slug: string | null };
    }>;
    registry: RegistryRecord | null;
    registryConfigured: boolean;
  } | null;
  /** What the attached file says about itself */
  forensics: DocumentForensics | null;
  /** An employer's identity request: what it needs to prove (companyProofRules); null otherwise */
  identityProof: {
    /** A company account (not an individual or proprietor) */
    company: boolean;
    /** The company has a GSTIN on its profile: it is verified with GST, not identity */
    gstRequired: boolean;
    /** The company's papers are needed (a company without a GSTIN) */
    documentsRequired: boolean;
    /** Their role at the company, as they gave it */
    role: string | null;
    /** What an approval would still lack (empty: nothing) */
    missing: string[];
    /** Why the profile's PAN stops an approval (null: it doesn't) */
    panProblem: string | null;
    /**
     * An individual or proprietor account whose name ends like a registered
     * company's or LLP's ("Pvt Ltd", "LLP"): the ending, else null. Identity
     * for an individual checks only a personal ID, so a company could pass
     * as one; the reviewer is warned (registeredEntitySuffix).
     */
    registeredName: string | null;
  } | null;
  /** The company's papers: what each file says, and whether other accounts sent the same file */
  documents: Array<{
    kind: VerificationDocumentKind;
    forensics: DocumentForensics | null;
    sameFileElsewhere: number;
  }>;
  /**
   * An employer's company request: whether a verified work email ties the
   * account to the company's own website domain (null otherwise). A mailbox on
   * the domain is something only someone inside the company holds.
   */
  workEmail: {
    /** The requester's email domain */
    domain: string | null;
    verified: boolean;
    freeMail: boolean;
    disposable: boolean;
    /** The website's domain on the company profile (null: no website) */
    websiteDomain: string | null;
    /** The requester's own address is on the website's domain (null: nothing to compare) */
    matchesWebsite: boolean | null;
    /** A verified address of the owner or a teammate is on the website's domain */
    teamMatch: boolean;
  } | null;
  /** A candidate's identity request: whose name the ID has to carry (null otherwise) */
  candidateIdentity: {
    accountName: string;
    /** What they typed as the name on the document (null: not given) */
    nameOnDocument: string | null;
    /** That typed name isn't the account's (case and spacing aside) */
    nameDiffers: boolean;
  } | null;
  /** A candidate's employment request: what proves the job (null otherwise) */
  employment: EmploymentSignal | null;
}

/** What proves a candidate's past job (signalsFor → employmentSignal). */
export interface EmploymentSignal {
  companyName: string | null;
  designation: string | null;
  hasDocument: boolean;
  /** The former employer our team wrote to, and their reply */
  contact: {
    email: string;
    domain: string | null;
    freeMail: boolean;
    disposable: boolean;
    /** One of the candidate's own addresses */
    candidatesOwn: boolean;
    sentAt: string | null;
    response: 'confirm' | 'deny' | null;
    respondedAt: string | null;
    comments: string | null;
  } | null;
  /** A company on Hire Adda by that name, with its website's domain */
  companyOnSite: { companyName: string; slug: string | null; websiteDomain: string | null } | null;
  /** The HR address is on that company's website domain (null: nothing to compare) */
  contactMatchesCompany: boolean | null;
  /** The jobs the candidate's own profile lists, to compare with */
  profileExperience: Array<{
    company: string | null;
    role: string | null;
    from: string | null;
    to: string | null;
  }>;
  /** The claimed company is among them (null: no company claimed, or none listed) */
  onProfile: boolean | null;
}

/** What signalsFor reads from a request (getVerificationDetail's query). */
interface SignalsSource {
  id: string;
  userId: string;
  type: VerificationType;
  data: Prisma.JsonValue | null;
  documentKey: string | null;
  documentUrl: string | null;
  documentSha256: string | null;
  documentForensics: Prisma.JsonValue | null;
  documents: Array<{
    kind: VerificationDocumentKind;
    sha256: string;
    forensics: Prisma.JsonValue | null;
  }>;
  user: {
    role: Role;
    email: string;
    firstName: string | null;
    lastName: string | null;
    createdAt: Date;
    isEmailVerified: boolean;
    isMobileVerified: boolean;
    companyProfile: {
      id: string;
      companyName: string;
      website: string | null;
      gstNumber: string | null;
      panNumber: string | null;
      cinNumber: string | null;
      llpinNumber: string | null;
      accountType: AccountType | null;
      state: string | null;
      foundedYear: number | null;
      integrityStatus: string;
      integrityReason: string | null;
    } | null;
  };
}

/** How a reviewer's approval treats company integrity (see reviewVerification). */
export interface ReviewOptions {
  viaChain?: boolean;
  integrityConfirmed?: boolean;
  mergeUnclaimedIds?: string[];
  /** Approve although the GST registry says the GSTIN was never issued or isn't active */
  registryOverride?: boolean;
  /** Why (kept in the request's history), at least REGISTRY_OVERRIDE_MIN_NOTE long */
  registryOverrideNote?: string | null;
}

// ── Service ─────────────────────────────────────────────────────────────

export class VerificationService {
  /**
   * Request Verification (Candidate or Employer)
   */
  async requestVerification(
    userId: string,
    type: VerificationType,
    file?: Express.Multer.File,
    data?: unknown,
    /** A company account's identity request: the company's papers */
    companyFiles: CompanyDocumentFiles = {}
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        companyProfile: {
          select: {
            id: true,
            isVerified: true,
            verifiedAt: true,
            integrityStatus: true,
            companyName: true,
            accountType: true,
            gstNumber: true,
            panNumber: true,
            cinNumber: true,
            llpinNumber: true,
          },
        },
      },
    });
    if (!user) throw new AppError('User not found', 404);

    if (!(ALLOWED_TYPES[user.role] ?? []).includes(type)) throw typeNotAllowed(user.role, type);

    const companyRequest = user.role === Role.EMPLOYER && COMPANY_TYPES.includes(type);
    if (user.role === Role.EMPLOYER && !user.companyProfile) {
      const seat = await prisma.employerTeamMember.findFirst({
        where: { userId, status: TeamMemberStatus.ACTIVE },
        select: { id: true },
      });
      if (seat) {
        throw new AppError(
          "Your company's account owner asks for verification; team members can't.",
          403,
          'TEAM_MEMBER'
        );
      }
      throw new AppError(
        'Complete your company profile before asking for verification.',
        400,
        'NO_COMPANY_PROFILE'
      );
    }
    // A verified company asks again only to renew, in its badge's last
    // RENEWAL_OPENS_DAYS (the approval then starts a new two years)
    if (companyRequest && user.companyProfile?.isVerified && !renewalOpen(user.companyProfile)) {
      throw new AppError('Your company is already verified.', 409, 'ALREADY_VERIFIED');
    }
    if (companyRequest && user.companyProfile?.integrityStatus === 'RESTRICTED') {
      throw new AppError(
        'Your company is restricted by our integrity team, so it can’t be verified right now. Write to support@hireadda.in to resolve it.',
        403,
        'COMPANY_RESTRICTED'
      );
    }

    const cleaned = cleanSubmissionData(type, data);
    const employmentCheck = user.role === Role.CANDIDATE && type === EMPLOYMENT;

    // An employment check proves a job at a company, which employers then
    // see: it has to name it
    if (employmentCheck && !plainText(cleaned.companyName)) {
      throw fieldError('companyName', 'Name the company you worked at.');
    }

    // A candidate's ID check stands until it is revoked: a second proves nothing new
    if (user.role === Role.CANDIDATE && type === IDENTITY) {
      const standing = await prisma.verificationRequest.findFirst({
        where: { userId, type: IDENTITY, status: APPROVED, revokedAt: null },
        select: { id: true },
      });
      if (standing) {
        throw new AppError('Your ID is already verified.', 409, 'ALREADY_VERIFIED');
      }
    }

    // One open request per type, and for an employer one company verification
    // at a time (GST or identity). A candidate's jobs are each their own
    // check: up to MAX_OPEN_EMPLOYMENT_CHECKS at once, one per company.
    const open = await prisma.verificationRequest.findMany({
      where: {
        userId,
        type: { in: companyRequest ? COMPANY_TYPES : [type] },
        status: { in: OPEN_STATUSES },
      },
      select: { status: true, data: true },
    });
    if (open.length > 0 && employmentCheck) {
      const company = nameKey(plainText(cleaned.companyName) ?? '');
      if (open.some((o) => nameKey(plainText(requestData(o.data).companyName) ?? '') === company)) {
        throw new AppError(
          'A check for this company is already with our team. Update that request instead of starting a new one.',
          409,
          'OPEN_REQUEST_EXISTS'
        );
      }
      if (open.length >= MAX_OPEN_EMPLOYMENT_CHECKS) {
        throw new AppError(
          `You have ${open.length} employment checks with our team already. Add another once one of them is decided.`,
          409,
          'OPEN_REQUEST_EXISTS'
        );
      }
    } else if (open.length > 0) {
      throw new AppError(
        open.some((o) => o.status === REQUESTED_CHANGES)
          ? 'Your earlier request is waiting for the changes our team asked for. Update that request instead of starting a new one.'
          : 'A request like this is already being reviewed. We will let you know as soon as it is decided.',
        409,
        'OPEN_REQUEST_EXISTS'
      );
    }

    // An employer's identity request proves what the profile says the
    // employer is (companyProofRules): a company with a GSTIN is verified
    // with GST; a company without one sends its papers too; and the PAN on
    // the profile, which identity verifies, must be there and fit.
    const profile = user.companyProfile;
    const identityRequest = companyRequest && type === IDENTITY && profile !== null;
    const rules = identityRequest ? companyProofRules(profile) : null;
    if (rules?.gstRequired) {
      throw new AppError(
        'Your company profile has a GSTIN, so your company is verified with GST: choose GST verification and attach the GST registration certificate (REG-06). If the GSTIN on your profile is wrong, correct it first.',
        400,
        'GST_VERIFICATION_REQUIRED'
      );
    }
    if (identityRequest && profile) {
      const panProblem = identityPanProblem(profile);
      if (panProblem) {
        throw new AppError(
          `${panProblem.message} Update your company profile (Legal & Financial), then try again.`,
          400,
          panProblem.code
        );
      }
    }
    // Only a company account's identity request has a role and papers
    if (!rules?.companyDocuments) delete cleaned.role;
    const papers: CompanyDocumentFiles = rules?.companyDocuments ? companyFiles : {};

    if (type === GST) await this.assertGstinUsable(userId, cleaned.gstNumber ?? null);
    if (DOCUMENT_REQUIRED.includes(type) && !file) {
      throw new AppError(
        type === GST
          ? 'Attach your GST registration certificate.'
          : type === EMPLOYMENT
            ? 'Attach a document that proves the job: an offer letter, experience or relieving letter, or a payslip.'
            : 'Attach a government-issued photo ID.',
        400,
        'DOCUMENT_REQUIRED'
      );
    }
    if (rules?.companyDocuments) {
      assertCompanyDocuments(
        cleaned.role,
        new Set(COMPANY_DOCUMENT_FIELDS.filter((f) => papers[f.field]).map((f) => f.kind))
      );
    }
    assertTotalSize([file, ...COMPANY_DOCUMENT_FIELDS.map((f) => papers[f.field])]);

    const stored = file ? await storeDocument(file, type === GST) : null;
    let storedPapers: StoredCompanyDocument[] = [];
    try {
      storedPapers = await storeCompanyDocuments(papers);
    } catch (err) {
      await discardDocument(stored?.documentKey);
      throw err;
    }
    const now = new Date();
    let request;
    try {
      request = await prisma.$transaction(async (tx) => {
        const created = await tx.verificationRequest.create({
          data: {
            userId,
            type,
            status: PENDING,
            data: cleaned,
            slaDeadline: slaFrom(now, type),
            ...(stored ?? {}),
            ...(storedPapers.length > 0
              ? { documents: { create: storedPapers.map(companyDocumentRow) } }
              : {}),
          },
          include: { documents: { select: REQUESTER_DOCUMENT_SELECT } },
        });
        await tx.verificationEvent.create({
          data: {
            requestId: created.id,
            actorId: userId,
            type: E.SUBMITTED,
            metadata: stored
              ? {
                  documentName: stored.documentName,
                  ...(storedPapers.length > 0
                    ? {
                        companyDocuments: storedPapers.map((p) => ({
                          kind: p.kind,
                          fileName: p.doc.documentName,
                        })),
                      }
                    : {}),
                }
              : undefined,
          },
        });
        return created;
      });
    } catch (err) {
      await Promise.all([
        discardDocument(stored?.documentKey),
        ...storedPapers.map((p) => discardDocument(p.doc.documentKey)),
      ]);
      throw err;
    }

    void import('./notification.service')
      .then(({ notificationService }) =>
        notificationService.notifyVerificationSubmitted(userId, type, {
          reviewHours: SLA_HOURS[type],
        })
      )
      .catch(() => {});
    notifyReviewers(userId, type, request.id, false);

    publishEvent(KafkaTopics.VERIFICATION_SUBMITTED, userId, {
      userId,
      requestId: request.id,
      type,
    }).catch(() => {});

    // The GST registry's own answer, ready when a reviewer opens the request
    if (type === GST && cleaned.gstNumber) {
      void autoLookupGstin(cleaned.gstNumber, user.companyProfile?.companyName ?? null);
    }

    return toRequesterRow({ ...request, events: [] });
  }

  /**
   * The requester answers "changes requested": new details and/or a new
   * document, and the request goes back to the queue with a fresh deadline.
   */
  async resubmitVerification(
    userId: string,
    requestId: string,
    file?: Express.Multer.File,
    data?: unknown,
    /** A company account's identity request: new company papers (each replaces its kind) */
    companyFiles: CompanyDocumentFiles = {}
  ) {
    const request = await prisma.verificationRequest.findUnique({
      where: { id: requestId },
      include: {
        user: {
          select: {
            role: true,
            companyProfile: {
              select: {
                isVerified: true,
                verifiedAt: true,
                accountType: true,
                gstNumber: true,
                panNumber: true,
                cinNumber: true,
                llpinNumber: true,
              },
            },
          },
        },
        documents: { select: { kind: true, storageKey: true } },
      },
    });
    if (!request || request.userId !== userId) {
      throw new AppError('Verification request not found', 404);
    }
    if (request.status !== REQUESTED_CHANGES) {
      throw new AppError(
        'Only a request our team returned for changes can be updated.',
        409,
        'NOT_AWAITING_CHANGES'
      );
    }
    const hasCompanyFiles = COMPANY_DOCUMENT_FIELDS.some((f) => companyFiles[f.field]);
    if (!file && data === undefined && !hasCompanyFiles) {
      throw new AppError('Attach a new document or update the details.', 400, 'NOTHING_TO_UPDATE');
    }
    const companyRequest =
      request.user.role === Role.EMPLOYER && COMPANY_TYPES.includes(request.type);
    if (
      companyRequest &&
      request.user.companyProfile?.isVerified &&
      !renewalOpen(request.user.companyProfile)
    ) {
      throw new AppError('Your company is already verified.', 409, 'ALREADY_VERIFIED');
    }

    // An employer's identity request: the same rules as a new one, against
    // the profile as it is now. (A company that has since added a GSTIN can
    // still send its update; the reviewer then rejects it and the employer
    // asks for GST verification, rather than being stuck here.)
    const profile = request.user.companyProfile;
    const identityRequest = companyRequest && request.type === IDENTITY && profile !== null;
    const rules = identityRequest ? companyProofRules(profile) : null;
    if (identityRequest && profile) {
      const panProblem = identityPanProblem(profile);
      if (panProblem) {
        throw new AppError(
          `${panProblem.message} Update your company profile (Legal & Financial), then update this request.`,
          400,
          panProblem.code
        );
      }
    }
    const newDetails = data === undefined ? {} : cleanSubmissionData(request.type, data);
    if (!rules?.companyDocuments) delete newDetails.role;
    const nextData = { ...requestData(request.data), ...newDetails };
    // An employment check names the company (employers see it)
    if (request.type === EMPLOYMENT && !plainText(nextData.companyName)) {
      throw fieldError('companyName', 'Name the company you worked at.');
    }
    const papers: CompanyDocumentFiles = rules?.companyDocuments ? companyFiles : {};
    if (rules?.companyDocuments) {
      assertCompanyDocuments(
        nextData.role,
        new Set([
          ...request.documents.map((d) => d.kind),
          ...COMPANY_DOCUMENT_FIELDS.filter((f) => papers[f.field]).map((f) => f.kind),
        ])
      );
    }
    if (request.type === GST) {
      await this.assertGstinUsable(userId, normalizeGstin(nextData.gstNumber));
    }
    assertTotalSize([file, ...COMPANY_DOCUMENT_FIELDS.map((f) => papers[f.field])]);

    const stored = file ? await storeDocument(file, request.type === GST) : null;
    let storedPapers: StoredCompanyDocument[] = [];
    try {
      storedPapers = await storeCompanyDocuments(papers);
    } catch (err) {
      await discardDocument(stored?.documentKey);
      throw err;
    }
    const previousKey = stored ? documentKeyOf(request) : null;
    // The papers these replace (one of each kind per request)
    const replacedPaperKeys = request.documents
      .filter((d) => storedPapers.some((p) => p.kind === d.kind))
      .map((d) => d.storageKey);
    // Approvals already given in a chain were for the old details: start over
    const steps = chainSteps(request.approvalChain);
    const now = new Date();
    try {
      await prisma.$transaction(async (tx) => {
        const res = await tx.verificationRequest.updateMany({
          where: { id: requestId, userId, status: REQUESTED_CHANGES },
          data: {
            ...(steps.length > 0
              ? {
                  approvalChain: steps.map(({ level, approverId }) => ({ level, approverId })),
                  currentApprovalLevel: 1,
                }
              : {}),
            status: PENDING,
            data: nextData as Prisma.InputJsonValue,
            resubmittedAt: now,
            resubmissionCount: { increment: 1 },
            slaDeadline: slaFrom(now, request.type),
            autoEscalated: false,
            // The decision being answered stays in the history (its event)
            reviewedBy: null,
            reviewedAt: null,
            adminComments: null,
            ...(stored ? { ...stored, documentUrl: null } : {}),
          },
        });
        if (res.count === 0) {
          throw new AppError('This request was updated a moment ago.', 409, 'NOT_AWAITING_CHANGES');
        }
        // Each new paper takes the place of the one of its kind
        for (const paper of storedPapers) {
          const row = companyDocumentRow(paper);
          await tx.verificationDocument.upsert({
            where: { requestId_kind: { requestId, kind: paper.kind } },
            create: { requestId, ...row },
            update: { ...row, createdAt: now },
          });
        }
        await tx.verificationEvent.create({
          data: {
            requestId,
            actorId: userId,
            type: E.RESUBMITTED,
            metadata: {
              newDocument: Boolean(stored),
              detailsChanged: data !== undefined,
              ...(stored ? { documentName: stored.documentName } : {}),
              ...(storedPapers.length > 0
                ? {
                    newCompanyDocuments: storedPapers.map((p) => ({
                      kind: p.kind,
                      fileName: p.doc.documentName,
                    })),
                  }
                : {}),
            },
          },
        });
      });
    } catch (err) {
      await Promise.all([
        discardDocument(stored?.documentKey),
        ...storedPapers.map((p) => discardDocument(p.doc.documentKey)),
      ]);
      throw err;
    }
    // The replaced files are no longer evidence for anything
    await Promise.all([discardDocument(previousKey), ...replacedPaperKeys.map(discardDocument)]);

    notifyReviewers(userId, request.type, requestId, true);

    const updated = await prisma.verificationRequest.findUniqueOrThrow({
      where: { id: requestId },
      include: {
        events: { orderBy: { createdAt: 'asc' } },
        documents: { select: REQUESTER_DOCUMENT_SELECT },
      },
    });
    return toRequesterRow(updated);
  }

  /**
   * A GSTIN that is well formed and not already another company's. Another
   * company holding it is either a second account for the same business or
   * someone else's number; either way support sorts it out, not the badge.
   */
  private async assertGstinUsable(userId: string, gstin: string | null): Promise<void> {
    const problem = gstinProblem(gstin);
    if (problem) {
      const err = new AppError(problem, 400, 'VALIDATION_ERROR') as AppError & {
        details?: unknown;
      };
      err.details = [{ field: 'gstNumber', message: problem, code: 'custom' }];
      throw err;
    }
    const holder = await this.gstinHolder(userId, gstin!);
    if (holder) {
      throw new AppError(
        holder.userId
          ? 'This GSTIN is already registered to another company account on Hire Adda. If it is yours, write to support@hireadda.in.'
          : `This GSTIN belongs to ${holder.companyName}, a company page already listed on Hire Adda. Write to support@hireadda.in and we will link it to your account.`,
        409,
        'GSTIN_IN_USE'
      );
    }
    const pan = gstin!.slice(2, 12);
    if (
      await isIdentityBlocked([
        { type: 'GSTIN', value: gstin! },
        { type: 'PAN', value: pan },
      ])
    ) {
      throw new AppError(
        "This GSTIN can't be verified on Hire Adda. If you think that's wrong, write to support@hireadda.in.",
        403,
        'IDENTITY_BLOCKED'
      );
    }
    const panHolder = await this.verifiedPanHolder(userId, pan);
    if (panHolder) {
      throw new AppError(
        `This GSTIN's PAN belongs to ${panHolder.companyName}, which is already verified on Hire Adda. One business has one company profile: ask its admin to add you to their team, or write to support@hireadda.in if yours is a separate business.`,
        409,
        'PAN_IN_USE'
      );
    }
  }

  /**
   * A verified company, other than this account's, with this PAN: the same
   * legal entity (company integrity: one entity, one profile). Null when the
   * setting is off.
   */
  private async verifiedPanHolder(userId: string, pan: string | null) {
    if (!pan) return null;
    const { getIntegritySettings } = await import('./company-integrity-settings.service');
    if (!(await getIntegritySettings()).enforcement.blockVerifiedPanReuse) return null;
    return prisma.companyProfile.findFirst({
      where: {
        isVerified: true,
        integrityStatus: { not: 'RESTRICTED' },
        OR: [{ userId: null }, { NOT: { userId } }],
        AND: [
          {
            OR: [
              { panNumber: { equals: pan, mode: 'insensitive' } },
              { gstNumber: { contains: pan, mode: 'insensitive' } },
            ],
          },
        ],
      },
      select: { id: true, companyName: true, slug: true },
    });
  }

  /** Another company profile holding this GSTIN (an unowned one included). */
  private gstinHolder(userId: string, gstin: string) {
    return prisma.companyProfile.findFirst({
      where: {
        // Profile GSTINs are typed by hand and not always upper-case
        gstNumber: { equals: gstin, mode: 'insensitive' },
        // NOT ("userId" = $1) is NULL for unowned rows, so they need their own branch
        OR: [{ userId: null }, { NOT: { userId } }],
      },
      select: { id: true, userId: true, companyName: true, slug: true },
    });
  }

  /**
   * Get all pending verifications (Admin)
   *
   * @param subjects Roles the CALLER may review, derived from their
   *   verifications.candidate.view / .employer.view grants. Omitted for
   *   super-admins. Without it a candidate-scoped reviewer was served every
   *   company GST submission — including the uploaded evidence — which is
   *   the split the registry advertises but nothing enforced.
   */
  async getPendingVerifications(
    pageParam = 1,
    limit = 10,
    subjects?: Role[],
    canSeeDocuments = false
  ) {
    // A non-numeric query value arrives as NaN
    const page = Number.isFinite(pageParam) && pageParam >= 1 ? Math.floor(pageParam) : 1;
    const take = Number.isFinite(limit) ? Math.min(Math.max(Math.floor(limit), 1), 100) : 10;
    const skip = (page - 1) * take;
    const where: Prisma.VerificationRequestWhereInput = {
      status: PENDING,
      ...(subjects ? { user: { role: { in: subjects } } } : {}),
    };

    const [items, total] = await prisma.$transaction([
      prisma.verificationRequest.findMany({
        where,
        include: REVIEWER_LIST_INCLUDE,
        skip,
        take,
        // Closest deadline first, then the oldest
        orderBy: [{ slaDeadline: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      }),
      prisma.verificationRequest.count({ where }),
    ]);

    const totalPages = Math.ceil(total / take) || 1;
    return {
      items: items.map((row) => toReviewerRow(row, canSeeDocuments)),
      total,
      page,
      limit: take,
      totalPages,
      hasMore: page < totalPages,
    };
  }

  /**
   * Review Verification (Admin): approve, reject or ask for changes.
   *
   * The claim on the request, the company badge and the history entry are
   * one transaction: either the decision and its effect both land, or
   * neither does. A request returned for changes can be decided again
   * (an answer sent by email, say) without waiting for the requester.
   */
  async reviewVerification(
    requestId: string,
    adminId: string,
    status: VerificationStatus,
    comments?: string,
    /**
     * `viaChain`: the last level of the request's approval chain is deciding.
     * `integrityConfirmed`: the reviewer checked that a company held for an
     * identity check is the business it says it is (company integrity).
     * `mergeUnclaimedIds`: unclaimed pages (registration matches) to merge
     * into the company once it is verified.
     * `registryOverride` + `registryOverrideNote`: approve although the GST
     * registry says the GSTIN was never issued or isn't active, and why.
     */
    opts: ReviewOptions = {}
  ) {
    if (status === PENDING) {
      throw new AppError('Cannot update status to PENDING', 400);
    }
    const note = comments?.trim() || null;
    if (status !== APPROVED && !note) {
      throw new AppError(
        'Add a comment saying why, so the user knows what to do next.',
        400,
        'COMMENT_REQUIRED'
      );
    }

    const request = await prisma.verificationRequest.findUnique({
      where: { id: requestId },
      include: {
        user: {
          select: {
            role: true,
            companyProfile: {
              select: {
                id: true,
                panNumber: true,
                gstNumber: true,
                cinNumber: true,
                llpinNumber: true,
                accountType: true,
                slug: true,
                integrityStatus: true,
                integrityReason: true,
                companyName: true,
              },
            },
          },
        },
        documents: { select: { kind: true } },
      },
    });
    if (!request) {
      throw new AppError('Verification request not found', 404);
    }
    if (!OPEN_STATUSES.includes(request.status)) {
      throw new AppError(
        'This verification request has already been reviewed by someone else.',
        409,
        'ALREADY_REVIEWED'
      );
    }
    // ── An approval chain decides approvals ──
    // Once a chain is set the request is approved level by level
    // (approveAtLevel); a direct approval would skip the other approvers.
    // Rejecting or asking for changes stays open to any reviewer.
    if (status === APPROVED && !opts.viaChain) {
      const next = chainSteps(request.approvalChain).find((step) => !step.approvedAt);
      if (next) {
        throw new AppError(
          `This request has an approval chain, so it is approved level by level (next: level ${next.level}). Approve through the chain, or remove the chain first.`,
          409,
          'APPROVAL_CHAIN_REQUIRED'
        );
      }
    }
    if (status === APPROVED && !(ALLOWED_TYPES[request.user.role] ?? []).includes(request.type)) {
      throw new AppError(
        'This kind of verification proves nothing for this account (employment verification is for candidates), so it cannot be approved. Reject it and ask for GST or identity verification instead.',
        400,
        'VERIFICATION_TYPE_NOT_ALLOWED'
      );
    }
    // An employer's identity request proves what its profile says the
    // employer is (companyProofRules), checked against the profile as it is
    // now: requests from before these rules, or a profile changed since,
    // can't slip through.
    const companyProfile = request.user.companyProfile;
    const identityRules =
      request.user.role === Role.EMPLOYER && request.type === IDENTITY && companyProfile
        ? companyProofRules(companyProfile)
        : null;
    if (identityRules?.gstRequired && status !== REJECTED) {
      throw new AppError(
        status === APPROVED
          ? 'This company has a GSTIN on its profile, so it is verified with GST, not identity. Reject this request: the employer can then ask for GST verification.'
          : "This company has a GSTIN on its profile, so it is verified with GST, and changes to this identity request can't fix that. Reject it instead: the employer can then ask for GST verification.",
        409,
        'GST_VERIFICATION_REQUIRED'
      );
    }
    if (identityRules && companyProfile && status === APPROVED) {
      const panProblem = identityPanProblem(companyProfile);
      if (panProblem) {
        throw new AppError(
          `${panProblem.message} Ask the employer for changes: they can correct their company profile and update this request.`,
          409,
          panProblem.code
        );
      }
      if (identityRules.companyDocuments) {
        const missing = missingCompanyDocuments(
          requestData(request.data).role,
          new Set(request.documents.map((d) => d.kind))
        );
        if (missing.length > 0) {
          throw new AppError(
            `A company account's identity verification also proves the company, and this request lacks ${missing.join(' and ')}. Ask the employer for changes: they can add ${missing.length > 1 ? 'them' : 'it'} to this request.`,
            409,
            'COMPANY_DOCUMENTS_REQUIRED'
          );
        }
      }
    }

    // ── What approving changes on the company ──
    // Checked before the claim, so a refusal leaves the request PENDING with
    // an error the reviewer can act on. (A missing profile used to throw
    // P2025 after the claim had flipped the request to APPROVED, stuck with
    // no badge granted and every retry refused with 409.)
    const grantsBadge =
      status === APPROVED &&
      request.user.role === Role.EMPLOYER &&
      COMPANY_TYPES.includes(request.type);
    let companyUpdate: Prisma.CompanyProfileUpdateInput | null = null;
    let registryOverride: {
      code: string;
      gstin: string;
      status: string | null;
      reason: string;
    } | null = null;
    if (grantsBadge) {
      if (!request.user.companyProfile) {
        throw new AppError(
          'This employer has no company profile yet, so the verified badge cannot be granted. Ask them to complete their company profile first.',
          400,
          'NO_COMPANY_PROFILE'
        );
      }
      // Company integrity: a restricted company is never verified; one held
      // for an identity check needs the reviewer to say they checked it is
      // the business it says it is; one legal entity (PAN) is verified once.
      const integrityStatus = request.user.companyProfile.integrityStatus;
      if (integrityStatus === 'RESTRICTED') {
        throw new AppError(
          'This company is restricted by the integrity team. Lift the restriction (Company Integrity) before verifying it.',
          409,
          'COMPANY_RESTRICTED'
        );
      }
      if (integrityStatus === 'UNDER_REVIEW' && !opts.integrityConfirmed) {
        const reason =
          request.user.companyProfile.integrityReason ??
          'Its name is like that of a company already verified on Hire Adda.';
        throw new AppError(
          `This company is held for an identity check. ${reason} Check it is the business it says it is (its registry name, documents and website), tick that you did, then approve.`,
          409,
          'INTEGRITY_CONFIRMATION_REQUIRED'
        );
      }
      const panToVerify =
        request.type === GST
          ? (normalizeGstin(requestData(request.data).gstNumber)?.slice(2, 12) ?? null)
          : request.user.companyProfile.panNumber?.trim().toUpperCase() || null;
      const panHolder = await this.verifiedPanHolder(request.userId, panToVerify);
      if (panHolder) {
        throw new AppError(
          `${panHolder.companyName} is already verified on Hire Adda with the same PAN (the same legal entity). Resolve the duplicate first (Company Integrity).`,
          409,
          'PAN_IN_USE'
        );
      }
      // The badge, and its two years, start now (a renewal starts them again)
      const badge = { isVerified: true, verifiedAt: new Date(), reverifyRemindedAt: null };
      companyUpdate = badge;
      if (request.type === GST) {
        const gstin = normalizeGstin(requestData(request.data).gstNumber);
        const problem = gstinProblem(gstin);
        if (problem) {
          throw new AppError(
            `The GSTIN on this request can't be approved: ${problem} Ask for changes instead.`,
            400,
            'INVALID_GSTIN'
          );
        }
        const holder = await this.gstinHolder(request.userId, gstin!);
        if (holder) {
          throw new AppError(
            `${holder.companyName} already holds this GSTIN on Hire Adda, so it can't be verified for a second company. Resolve the duplicate first.`,
            409,
            'GSTIN_IN_USE'
          );
        }
        const pan = gstin!.slice(2, 12);
        const profilePan = request.user.companyProfile.panNumber?.trim().toUpperCase() || null;
        if (profilePan && profilePan !== pan) {
          throw new AppError(
            "The PAN on this employer's company profile isn't the one inside the GSTIN (characters 3–12). Correct the profile, or ask the employer for changes, then approve.",
            409,
            'PAN_MISMATCH'
          );
        }
        // The verified GSTIN becomes the company's; a missing PAN is the GSTIN's
        companyUpdate = {
          ...badge,
          gstNumber: gstin,
          ...(profilePan ? {} : { panNumber: pan }),
        };
      }

      // The GST registry against it (never issued, or not active): approving
      // takes the reviewer's explicit override and reason, kept in the history
      const registryGstin =
        request.type === GST
          ? normalizeGstin(requestData(request.data).gstNumber)
          : normalizeGstin(request.user.companyProfile.gstNumber);
      const flag = await registryRedFlag(registryGstin, request.user.companyProfile.companyName);
      if (flag) {
        const reason = opts.registryOverrideNote?.trim() ?? '';
        if (!opts.registryOverride || reason.length < REGISTRY_OVERRIDE_MIN_NOTE) {
          throw new AppError(flag.message, 409, flag.code);
        }
        registryOverride = { code: flag.code, gstin: flag.gstin, status: flag.status, reason };
      }
    }

    // ── Claim the review atomically ──
    // The queue is shared, so two admins can open the same request and both
    // decide. Only one `updateMany` can match an open status; the other is
    // told why, and an approve-then-reject race can no longer leave the
    // badge on a request that reads REJECTED.
    try {
      await prisma.$transaction(async (tx) => {
        const claimed = await tx.verificationRequest.updateMany({
          where: { id: requestId, status: { in: OPEN_STATUSES } },
          data: {
            status,
            reviewedBy: adminId,
            reviewedAt: new Date(),
            adminComments: note,
          },
        });
        if (claimed.count === 0) {
          throw new AppError(
            'This verification request has already been reviewed by someone else.',
            409,
            'ALREADY_REVIEWED'
          );
        }
        if (companyUpdate) {
          await tx.companyProfile.update({
            where: { userId: request.userId },
            data: companyUpdate,
          });
        }
        await tx.verificationEvent.create({
          data: {
            requestId,
            actorId: adminId,
            type: DECISION_EVENT[status],
            comments: note,
            ...(registryOverride ? { metadata: { registryOverride } } : {}),
          },
        });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError(
          'Another company took this GSTIN a moment ago. Resolve the duplicate first.',
          409,
          'GSTIN_IN_USE'
        );
      }
      throw err;
    }

    if (grantsBadge) {
      await bumpCompanyCaches(request.user.companyProfile?.slug);
      publishEvent(KafkaTopics.COMPANY_VERIFIED, request.userId, {
        userId: request.userId,
        requestId,
        type: request.type,
      }).catch(() => {});
      await this.afterCompanyVerified(request.user.companyProfile!.id, adminId, opts);
    }

    notifyRequester(request.userId, request.type, OUTCOME[status], note);
    // The other reviewers' notifications about it are done
    settleWorkItem('verification', requestId);

    publishEvent(
      status === APPROVED ? KafkaTopics.VERIFICATION_APPROVED : KafkaTopics.VERIFICATION_REJECTED,
      request.userId,
      { userId: request.userId, requestId, status, type: request.type }
    ).catch(() => {});

    return withoutStorage(
      await prisma.verificationRequest.findUniqueOrThrow({ where: { id: requestId } })
    );
  }

  /** The GST registry's answer for a request's GSTIN (a GST request, or the company's). */
  async registryLookup(requestId: string, force: boolean) {
    if (!registryConfigured()) {
      throw new AppError(
        'No GST registry is configured. Check the GSTIN by hand on https://services.gst.gov.in/services/searchtp.',
        409,
        'REGISTRY_NOT_CONFIGURED'
      );
    }
    const request = await prisma.verificationRequest.findUnique({
      where: { id: requestId },
      select: {
        type: true,
        data: true,
        user: { select: { companyProfile: { select: { gstNumber: true, companyName: true } } } },
      },
    });
    if (!request) throw new AppError('Verification request not found', 404);
    const gstin =
      (request.type === GST ? normalizeGstin(requestData(request.data).gstNumber) : null) ??
      normalizeGstin(request.user.companyProfile?.gstNumber);
    if (!gstin) throw new AppError('This request has no GSTIN to look up.', 400, 'NO_GSTIN');
    const { lookupGstin } = await import('./legal-registry.service');
    const record = await lookupGstin(gstin, {
      force,
      businessName: request.user.companyProfile?.companyName ?? null,
    });
    if (!record) throw new AppError('The GSTIN is not in a valid format.', 400, 'INVALID_GSTIN');
    return record;
  }

  /**
   * Company integrity once a company is verified: its review hold clears and
   * the duplicate or impersonation cases about it close as a distinct,
   * verified business; the unclaimed pages the reviewer picked are merged
   * into it. Never throws: the approval stands.
   */
  private async afterCompanyVerified(
    companyId: string,
    adminId: string,
    opts: ReviewOptions
  ): Promise<void> {
    try {
      const { clearReviewHold } = await import('./company-integrity.service');
      await clearReviewHold({
        companyId,
        actorId: adminId,
        note: 'The company was verified.',
        resolution: 'VERIFIED_DISTINCT',
        viaVerification: true,
      });
    } catch (err) {
      logger.warn('Integrity hold not cleared after verification', {
        companyId,
        err: err instanceof Error ? err.message : err,
      });
    }
    // A verified company's jobs go live without review: the ones it has
    // waiting go live now (job-review.service.ts). Never throws.
    const { releaseJobsAwaitingReview } = await import('./job-review.service');
    await releaseJobsAwaitingReview(companyId);
    for (const unclaimedId of opts.mergeUnclaimedIds ?? []) {
      try {
        const match = await prisma.companyRegistrationMatch.findFirst({
          where: { companyId, unclaimedCompanyId: unclaimedId, status: 'OPEN' },
          select: { id: true },
        });
        if (!match) continue;
        const { decideRegistrationMatch } = await import('../ingest/admin/companies');
        await decideRegistrationMatch(
          match.id,
          { decision: 'merge', attachJobs: false, note: 'Merged when the company was verified' },
          adminId
        );
      } catch (err) {
        logger.warn('Unclaimed page not merged after verification', {
          companyId,
          unclaimedId,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
  }

  /**
   * Withdraw an approval. For an employer's company verification this takes
   * the badge off and revokes every approval that granted it.
   */
  async revokeVerification(requestId: string, adminId: string, reason: string) {
    const note = reason?.trim();
    if (!note) {
      throw new AppError('Give a reason for revoking the verification.', 400, 'REASON_REQUIRED');
    }
    const request = await prisma.verificationRequest.findUnique({
      where: { id: requestId },
      include: { user: { select: { role: true } } },
    });
    if (!request) throw new AppError('Verification request not found', 404);
    if (request.status !== APPROVED || request.revokedAt) {
      throw new AppError('Only an approved verification can be revoked.', 409, 'NOT_APPROVED');
    }

    if (request.user.role === Role.EMPLOYER && COMPANY_TYPES.includes(request.type)) {
      await this.revokeCompanyVerification(request.userId, adminId, note);
    } else {
      await prisma.$transaction(async (tx) => {
        const res = await tx.verificationRequest.updateMany({
          where: { id: requestId, status: APPROVED, revokedAt: null },
          data: {
            status: REJECTED,
            revokedAt: new Date(),
            revokedBy: adminId,
            revocationReason: note,
          },
        });
        if (res.count === 0) {
          throw new AppError('Only an approved verification can be revoked.', 409, 'NOT_APPROVED');
        }
        await tx.verificationEvent.create({
          data: { requestId, actorId: adminId, type: E.REVOKED, comments: note },
        });
      });
      notifyRequester(request.userId, request.type, 'revoked', note);
      publishEvent(KafkaTopics.VERIFICATION_REJECTED, request.userId, {
        userId: request.userId,
        requestId,
        status: REJECTED,
        type: request.type,
        revoked: true,
      }).catch(() => {});
    }

    return withoutStorage(
      await prisma.verificationRequest.findUniqueOrThrow({ where: { id: requestId } })
    );
  }

  /**
   * Take a company's verified badge off: every active GST/identity approval
   * is revoked with it, so the history says why. Works for a company verified
   * through a company claim too (it has no approval to revoke).
   *
   * `adminId` null is the automatic case — the employer changed the GSTIN or
   * PAN that was checked — which is quiet when nothing is left to revoke.
   * `badgeAlreadyRemoved`: the caller took the badge off in its own write
   * (the profile save), so the employer is told even with no approval left.
   */
  async revokeCompanyVerification(
    employerUserId: string,
    adminId: string | null,
    reason: string,
    opts: { badgeAlreadyRemoved?: boolean } = {}
  ) {
    const note = reason?.trim();
    if (!note) {
      throw new AppError('Give a reason for revoking the verification.', 400, 'REASON_REQUIRED');
    }
    const automatic = adminId === null;
    const user = await prisma.user.findUnique({
      where: { id: employerUserId },
      select: { role: true, companyProfile: { select: { isVerified: true, slug: true } } },
    });
    if (!user || user.role !== Role.EMPLOYER || !user.companyProfile) {
      throw new AppError('Company not found', 404);
    }

    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const active = await tx.verificationRequest.findMany({
        where: {
          userId: employerUserId,
          type: { in: COMPANY_TYPES },
          status: APPROVED,
          revokedAt: null,
        },
        select: { id: true, type: true },
      });
      const profile = await tx.companyProfile.findUnique({
        where: { userId: employerUserId },
        select: { isVerified: true },
      });
      if (active.length === 0 && !profile?.isVerified) {
        if (automatic) return { revoked: active, wasVerified: false };
        throw new AppError('This company is not verified.', 409, 'NOT_VERIFIED');
      }
      if (active.length > 0) {
        await tx.verificationRequest.updateMany({
          where: { id: { in: active.map((r) => r.id) }, status: APPROVED, revokedAt: null },
          data: { status: REJECTED, revokedAt: now, revokedBy: adminId, revocationReason: note },
        });
        await tx.verificationEvent.createMany({
          data: active.map((r) => ({
            requestId: r.id,
            actorId: adminId,
            type: E.REVOKED,
            comments: note,
            metadata: automatic ? { automatic: true } : undefined,
          })),
        });
      }
      if (profile?.isVerified) {
        await tx.companyProfile.update({
          where: { userId: employerUserId },
          data: { isVerified: false },
        });
      }
      return { revoked: active, wasVerified: Boolean(profile?.isVerified) };
    });

    if (result.wasVerified || opts.badgeAlreadyRemoved) {
      await bumpCompanyCaches(user.companyProfile.slug);
    }
    if (result.revoked.length > 0 || result.wasVerified || opts.badgeAlreadyRemoved) {
      notifyRequester(employerUserId, 'COMPANY', 'revoked', note);
      for (const r of result.revoked) {
        publishEvent(KafkaTopics.VERIFICATION_REJECTED, employerUserId, {
          userId: employerUserId,
          requestId: r.id,
          status: REJECTED,
          type: r.type,
          revoked: true,
        }).catch(() => {});
      }
    }
    return {
      revokedRequestIds: result.revoked.map((r) => r.id),
      companyWasVerified: result.wasVerified,
    };
  }

  /**
   * Get user's own verification requests
   */
  async getUserVerifications(userId: string) {
    const rows = await prisma.verificationRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        events: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, type: true, comments: true, createdAt: true },
        },
        documents: { orderBy: { kind: 'asc' }, select: REQUESTER_DOCUMENT_SELECT },
      },
    });
    return rows.map(toRequesterRow);
  }

  /**
   * Whether a verified company's badge proves the company itself, so it can
   * stay when an individual or proprietor account becomes a company: granted
   * by GST, by identity with the company's papers, or by a company claim (no
   * approved request at all). An individual's identity verification proves
   * the person only (employer.service removes the badge on that switch).
   */
  async badgeProvesCompany(ownerUserId: string): Promise<boolean> {
    const approvals = await prisma.verificationRequest.findMany({
      where: {
        userId: ownerUserId,
        type: { in: COMPANY_TYPES },
        status: APPROVED,
        revokedAt: null,
      },
      select: { type: true, data: true, documents: { select: { kind: true } } },
    });
    if (approvals.length === 0) return true;
    return approvals.some(
      (a) =>
        a.type === GST ||
        missingCompanyDocuments(requestData(a.data).role, new Set(a.documents.map((d) => d.kind)))
          .length === 0
    );
  }

  /** What the verification page needs besides the list: which types, and the company's state. */
  async getVerificationSummary(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        companyProfile: {
          select: {
            companyName: true,
            accountType: true,
            gstNumber: true,
            panNumber: true,
            cinNumber: true,
            llpinNumber: true,
            isVerified: true,
            verifiedAt: true,
          },
        },
      },
    });
    if (!user) throw new AppError('User not found', 404);

    let company = null;
    let teamSeat = false;
    if (user.role === Role.EMPLOYER) {
      let profile = user.companyProfile;
      let ownerId = userId;
      if (!profile) {
        // A team member works for the owner's company: its state, read-only
        const seat = await prisma.employerTeamMember.findFirst({
          where: { userId, status: TeamMemberStatus.ACTIVE },
          select: {
            company: {
              select: {
                userId: true,
                companyName: true,
                accountType: true,
                gstNumber: true,
                panNumber: true,
                cinNumber: true,
                llpinNumber: true,
                isVerified: true,
                verifiedAt: true,
              },
            },
          },
        });
        if (seat?.company?.userId) {
          const { userId: owner, ...rest } = seat.company;
          profile = rest;
          ownerId = owner;
          teamSeat = true;
        }
      }
      const approval = profile?.isVerified
        ? await prisma.verificationRequest.findFirst({
            where: {
              userId: ownerId,
              type: { in: COMPANY_TYPES },
              status: APPROVED,
              revokedAt: null,
            },
            orderBy: { reviewedAt: 'desc' },
            select: { type: true, reviewedAt: true },
          })
        : null;
      const rules = companyProofRules(profile);
      company = {
        hasProfile: Boolean(profile),
        companyName: profile?.companyName ?? null,
        accountType: profile?.accountType ?? null,
        gstNumber: profile?.gstNumber ?? null,
        isVerified: Boolean(profile?.isVerified),
        // null on a verified company: it was verified through a company claim
        verifiedBy: approval ? { type: approval.type, at: approval.reviewedAt } : null,
        // A team member's view: the owner asks for verification
        teamSeat,
        // A verified company: whether its badge proves the company itself, so
        // it would survive a switch from Individual to Company (null: not verified)
        badgeProvesCompany: profile?.isVerified ? await this.badgeProvesCompany(ownerId) : null,
        // The badge lasts two years: when it was granted, when it runs out,
        // and whether a renewal request can be made now
        verifiedAt: profile?.isVerified ? (profile.verifiedAt ?? null) : null,
        expiresAt: profile?.isVerified ? badgeExpiresAt(profile.verifiedAt) : null,
        renewalOpen: !teamSeat && renewalOpen(profile ?? null),
        // What proving the company takes (companyProofRules): the form offers
        // only what can be approved, and asks for what it needs
        proof: {
          /** identity is not offered: the company has a GSTIN */
          gstRequired: rules.gstRequired,
          /** identity also needs the company's papers */
          companyDocuments: rules.companyDocuments,
          /** why the profile's PAN stops identity verification (null: it doesn't) */
          identityPanProblem: profile ? (identityPanProblem(profile)?.message ?? null) : null,
        },
      };
    }
    return {
      role: user.role,
      allowedTypes: teamSeat ? [] : (ALLOWED_TYPES[user.role] ?? []),
      documentRequired: DOCUMENT_REQUIRED,
      slaHours: SLA_HOURS,
      company,
    };
  }

  /**
   * Get all verifications with filters (Admin)
   *
   * @param subjects see `getPendingVerifications`.
   */
  async getAllVerifications(
    filters: {
      type?: string;
      status?: string;
      priority?: string;
      subject?: string;
      search?: string;
      overdue?: boolean;
      page?: number;
      limit?: number;
      sort?: ListSort;
    },
    subjects?: Role[],
    canSeeDocuments = false
  ) {
    const page = Math.max(filters.page || 1, 1);
    const limit = Math.min(Math.max(filters.limit || 20, 1), 100);
    const skip = (page - 1) * limit;
    const where: Prisma.VerificationRequestWhereInput = {};
    const and: Prisma.VerificationRequestWhereInput[] = [];

    if (filters.type && (Object.values(VerificationType) as string[]).includes(filters.type)) {
      where.type = filters.type as VerificationType;
    }
    if (filters.status === 'REVOKED') {
      where.revokedAt = { not: null };
    } else if (
      filters.status &&
      (Object.values(VerificationStatus) as string[]).includes(filters.status)
    ) {
      where.status = filters.status as VerificationStatus;
      // "Rejected" means refused; a revoked approval has its own filter
      if (filters.status === REJECTED) where.revokedAt = null;
    }
    if (filters.priority) where.priority = filters.priority;
    if (filters.overdue) {
      where.status = PENDING;
      where.slaDeadline = { lt: new Date() };
    }

    // Same subject narrowing as the pending queue — this endpoint returns the
    // identical company payload, just unfiltered by status.
    const roles =
      filters.subject === Role.CANDIDATE || filters.subject === Role.EMPLOYER
        ? (subjects ?? [filters.subject]).filter((r) => r === filters.subject)
        : subjects;
    if (roles) and.push({ user: { role: { in: roles } } });

    const q = filters.search?.trim().slice(0, 100);
    if (q) {
      and.push({
        OR: [
          { user: { email: { contains: q, mode: 'insensitive' } } },
          { user: { firstName: { contains: q, mode: 'insensitive' } } },
          { user: { lastName: { contains: q, mode: 'insensitive' } } },
          { user: { companyProfile: { companyName: { contains: q, mode: 'insensitive' } } } },
          { data: { path: ['gstNumber'], string_contains: q.toUpperCase() } },
        ],
      });
    }
    if (and.length) where.AND = and;

    const [requests, total] = await prisma.$transaction([
      prisma.verificationRequest.findMany({
        where,
        include: REVIEWER_LIST_INCLUDE,
        skip,
        take: limit,
        orderBy: listOrderBy<Prisma.VerificationRequestOrderByWithRelationInput>(
          filters.sort,
          {
            user: (o) => [{ user: { firstName: o } }, { user: { lastName: o } }],
            type: (o) => ({ type: o }),
            status: (o) => ({ status: o }),
            priority: (o) => ({ priority: { sort: o, nulls: 'last' } }),
            sla: (o) => ({ slaDeadline: { sort: o, nulls: 'last' } }),
            createdAt: (o) => ({ createdAt: o }),
            reviewedAt: (o) => ({ reviewedAt: { sort: o, nulls: 'last' } }),
          },
          { createdAt: 'desc' },
          (o) => ({ id: o })
        ),
      }),
      prisma.verificationRequest.count({ where }),
    ]);

    const totalPages = Math.ceil(total / limit) || 1;
    return {
      items: requests.map((row) => toReviewerRow(row, canSeeDocuments)),
      total,
      page,
      limit,
      totalPages,
      hasMore: page < totalPages,
    };
  }

  /**
   * One request with everything a reviewer needs to decide: the account and
   * company, the history, the account's other requests, and the checks we
   * can run for them (GSTIN shape and check digit, duplicates elsewhere).
   */
  async getVerificationDetail(requestId: string, scope: ReviewerScope) {
    const request = await prisma.verificationRequest.findUnique({
      where: { id: requestId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            avatar: true,
            role: true,
            createdAt: true,
            isActive: true,
            isSuspended: true,
            isEmailVerified: true,
            isMobileVerified: true,
            companyProfile: {
              select: {
                id: true,
                companyName: true,
                slug: true,
                logo: true,
                gstNumber: true,
                panNumber: true,
                cinNumber: true,
                llpinNumber: true,
                accountType: true,
                hiringType: true,
                website: true,
                city: true,
                state: true,
                isVerified: true,
                claimStatus: true,
                createdAt: true,
                foundedYear: true,
                integrityStatus: true,
                integrityReason: true,
              },
            },
            candidateProfile: {
              select: { id: true, headline: true, currentCompany: true, profileImage: true },
            },
          },
        },
        reviewer: { select: { id: true, email: true, firstName: true, lastName: true } },
        events: {
          orderBy: { createdAt: 'asc' },
          include: {
            actor: {
              select: { id: true, firstName: true, lastName: true, email: true, role: true },
            },
          },
        },
        // The company's papers. The storage key is read only to tell whether
        // the file still exists; it never reaches the response.
        documents: {
          orderBy: { kind: 'asc' },
          select: {
            kind: true,
            fileName: true,
            mimeType: true,
            sizeBytes: true,
            sha256: true,
            forensics: true,
            createdAt: true,
            storageKey: true,
          },
        },
      },
    });
    if (!request) throw new AppError('Verification request not found', 404);
    if (scope.subjects && !scope.subjects.includes(request.user.role)) {
      throw new AppError('You may not review this kind of verification.', 403, 'FORBIDDEN');
    }

    const steps = chainSteps(request.approvalChain);
    const [otherRequests, signals, chainApprovers] = await Promise.all([
      prisma.verificationRequest.findMany({
        where: { userId: request.userId, NOT: { id: requestId } },
        select: {
          id: true,
          type: true,
          status: true,
          createdAt: true,
          reviewedAt: true,
          revokedAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.signalsFor(request),
      steps.length > 0
        ? prisma.user.findMany({
            where: { id: { in: steps.map((step) => step.approverId) } },
            select: { id: true, firstName: true, lastName: true, email: true },
          })
        : Promise.resolve([]),
    ]);

    const { events, user, documents, ...rest } = request;
    const { panNumber, ...company } = user.companyProfile ?? { panNumber: null };
    return {
      request: {
        ...toReviewerRow(rest, scope.canSeeDocuments),
        // Each opens through GET /verifications/:id/document?kind=…, which
        // checks the Documents grant (the name is withheld without it)
        documents: documents.map((d) => ({
          kind: d.kind,
          fileName: scope.canSeeDocuments ? d.fileName : null,
          mimeType: d.mimeType,
          sizeBytes: d.sizeBytes,
          createdAt: d.createdAt,
          redacted: !scope.canSeeDocuments,
          // false once the retention rule deleted the file
          available: Boolean(d.storageKey),
        })),
      },
      user: {
        ...user,
        // The PAN itself stays in the profile; reviewers get its last four
        companyProfile: user.companyProfile
          ? { ...company, panLast4: panNumber ? panNumber.slice(-4) : null }
          : null,
      },
      events: events.map((e) => ({
        id: e.id,
        type: e.type,
        comments: e.comments,
        metadata: e.metadata,
        createdAt: e.createdAt,
        actor: e.actor,
      })),
      otherRequests,
      signals,
      // The approval chain with who each level is (empty: decided by one reviewer)
      chain: steps.map((step) => ({
        ...step,
        approver: chainApprovers.find((a) => a.id === step.approverId) ?? null,
      })),
    };
  }

  private async signalsFor(request: SignalsSource): Promise<VerificationSignals> {
    let gstin: VerificationSignals['gstin'] = null;
    if (request.type === GST) {
      const value = normalizeGstin(requestData(request.data).gstNumber);
      const check = value ? checkGstin(value) : null;
      const profile = request.user.companyProfile;
      const [holder, sameGstinElsewhere] = value
        ? await Promise.all([
            this.gstinHolder(request.userId, value),
            prisma.verificationRequest.count({
              where: {
                type: GST,
                NOT: { userId: request.userId },
                status: { in: [...OPEN_STATUSES, APPROVED] },
                revokedAt: null,
                data: { path: ['gstNumber'], equals: value },
              },
            }),
          ])
        : [null, 0];
      gstin = {
        value,
        problem: gstinProblem(value),
        pan: check?.pan ?? null,
        matchesProfileGstin: profile?.gstNumber
          ? normalizeGstin(profile.gstNumber) === value
          : null,
        matchesProfilePan:
          profile?.panNumber && check?.pan
            ? profile.panNumber.trim().toUpperCase() === check.pan
            : null,
        heldBy: holder
          ? { companyName: holder.companyName, slug: holder.slug, owned: Boolean(holder.userId) }
          : null,
        sameGstinElsewhere,
      };
    }

    const sameDocumentElsewhere = request.documentSha256
      ? await prisma.verificationRequest.count({
          where: { documentSha256: request.documentSha256, NOT: { userId: request.userId } },
        })
      : 0;

    // The company's papers: what each says, and whether another account sent it
    const documents = await Promise.all(
      request.documents.map(async (d) => ({
        kind: d.kind,
        forensics: forensicsOf(d.forensics),
        sameFileElsewhere: await prisma.verificationDocument.count({
          where: { sha256: d.sha256, request: { NOT: { userId: request.userId } } },
        }),
      }))
    );

    // An employer's identity request: what it has to prove, and what an
    // approval would still lack (the same rules reviewVerification enforces)
    const profile = request.user.companyProfile;
    let identityProof: VerificationSignals['identityProof'] = null;
    if (request.user.role === Role.EMPLOYER && request.type === IDENTITY && profile) {
      const rules = companyProofRules(profile);
      const role = requestData(request.data).role;
      identityProof = {
        company: rules.company,
        gstRequired: rules.gstRequired,
        documentsRequired: rules.companyDocuments,
        role: typeof role === 'string' ? role : null,
        missing: rules.companyDocuments
          ? missingCompanyDocuments(role, new Set(request.documents.map((d) => d.kind)))
          : [],
        panProblem: identityPanProblem(profile)?.message ?? null,
        registeredName: rules.company ? null : registeredEntitySuffix(profile.companyName),
      };
    }

    const workEmail =
      request.user.role === Role.EMPLOYER && profile && COMPANY_TYPES.includes(request.type)
        ? await this.workEmailSignal(request.user, profile).catch(() => null)
        : null;

    // A candidate's: the name the ID has to carry, and what proves a job
    const candidate = request.user.role === Role.CANDIDATE;
    const candidateIdentity =
      candidate && request.type === IDENTITY ? candidateIdentitySignal(request) : null;
    const employment =
      candidate && request.type === EMPLOYMENT
        ? await this.employmentSignal(request).catch((err) => {
            logger.warn('Verification employment signal failed', {
              requestId: request.id,
              err: err instanceof Error ? err.message : err,
            });
            return null;
          })
        : null;

    return {
      typeAllowedForRole: (ALLOWED_TYPES[request.user.role] ?? []).includes(request.type),
      gstin,
      sameDocumentElsewhere,
      identityProof,
      documents,
      workEmail,
      candidateIdentity,
      employment,
      account: {
        ageDays: Math.floor((Date.now() - request.user.createdAt.getTime()) / 86_400_000),
        emailVerified: request.user.isEmailVerified,
        mobileVerified: request.user.isMobileVerified,
      },
      identity: await this.identitySignals(request).catch((err) => {
        logger.warn('Verification identity signals failed', {
          requestId: request.id,
          err: err instanceof Error ? err.message : err,
        });
        return null;
      }),
      forensics: forensicsOf(request.documentForensics),
    };
  }

  /**
   * Whether a verified work email ties the account to the company's website:
   * the requester's own address, or a verified one of the owner or a
   * teammate (the domains "Connect your ATS" trusts, connect-ownership.ts).
   */
  private async workEmailSignal(
    user: { email: string; isEmailVerified: boolean },
    profile: { id: string; website: string | null }
  ): Promise<VerificationSignals['workEmail']> {
    const { emailDomainOf, isDisposableDomain, isFreeMailDomain } =
      await import('../utils/email-domain');
    const { companyDomainOf } = await import('../ingest/companies/resolve');
    const { verifiedDomainsOf } = await import('../ingest/connect-ownership');
    const domain = emailDomainOf(user.email);
    const websiteDomain = companyDomainOf(profile.website);
    // Registrable domains on both sides ("mail.acme.com" is acme.com)
    const site = (d: string | null) => (d ? companyDomainOf(`https://${d}`) : null);
    const teamDomains = websiteDomain ? await verifiedDomainsOf(profile.id) : [];
    return {
      domain,
      verified: user.isEmailVerified,
      freeMail: isFreeMailDomain(domain),
      disposable: isDisposableDomain(domain),
      websiteDomain,
      matchesWebsite: websiteDomain && domain ? site(domain) === websiteDomain : null,
      teamMatch: teamDomains.some((d) => site(d) === websiteDomain),
    };
  }

  /**
   * What proves a candidate's past job: the document, the former employer's
   * reply and the address it came from, the company if it has a page on
   * Hire Adda, and the jobs their own profile lists. Reviewers weigh these;
   * the reply alone never decides (processEmployerResponse).
   */
  private async employmentSignal(request: SignalsSource): Promise<EmploymentSignal> {
    const data = requestData(request.data);
    const companyName = plainText(data.companyName);
    const contactRaw =
      data.employmentContact && typeof data.employmentContact === 'object'
        ? (data.employmentContact as Record<string, unknown>)
        : null;
    const { emailDomainOf, isDisposableDomain, isFreeMailDomain } =
      await import('../utils/email-domain');
    const { companyDomainOf } = await import('../ingest/companies/resolve');
    const profile = await prisma.candidateProfile.findUnique({
      where: { userId: request.userId },
      select: { experience: true, alternateEmail: true },
    });
    const own = [request.user.email, profile?.alternateEmail]
      .filter((e): e is string => Boolean(e))
      .map((e) => e.trim().toLowerCase());

    let contact: EmploymentSignal['contact'] = null;
    const contactEmail = plainText(contactRaw?.contactEmail);
    if (contactRaw && contactEmail) {
      const domain = emailDomainOf(contactEmail);
      const action = contactRaw.responseAction;
      contact = {
        email: contactEmail,
        domain,
        freeMail: isFreeMailDomain(domain),
        disposable: isDisposableDomain(domain),
        candidatesOwn: own.includes(contactEmail.toLowerCase()),
        sentAt: plainText(contactRaw.sentAt),
        response:
          contactRaw.responded === true && (action === 'confirm' || action === 'deny')
            ? action
            : null,
        respondedAt: plainText(contactRaw.respondedAt),
        comments: plainText(contactRaw.responseComments),
      };
    }

    // The company, if a page by that name is on Hire Adda, and its website's domain
    const onSite = companyName
      ? await prisma.companyProfile.findFirst({
          where: { companyName: { equals: companyName, mode: 'insensitive' }, mergedIntoId: null },
          select: { companyName: true, slug: true, website: true },
        })
      : null;
    const websiteDomain = onSite ? companyDomainOf(onSite.website) : null;
    // Registrable domains on both sides ("mail.acme.com" is acme.com)
    const site = (d: string) => companyDomainOf(`https://${d}`);

    const listed: unknown[] = Array.isArray(profile?.experience) ? profile.experience : [];
    const profileExperience = listed
      .filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object')
      .slice(0, 20)
      .map((e) => ({
        company: plainText(e.company),
        role: plainText(e.role),
        from: plainText(e.startDate),
        to: e.isCurrent === true ? 'Present' : plainText(e.endDate),
      }));
    const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const target = companyName ? squash(companyName) : '';
    const onProfile =
      target && profileExperience.length > 0
        ? profileExperience.some((e) => {
            const listed = e.company ? squash(e.company) : '';
            return Boolean(listed) && (listed.includes(target) || target.includes(listed));
          })
        : null;

    return {
      companyName,
      designation: plainText(data.designation),
      // A file was sent (the hash outlives the file under the retention rule)
      hasDocument: Boolean(request.documentKey || request.documentUrl || request.documentSha256),
      contact,
      companyOnSite: onSite
        ? { companyName: onSite.companyName, slug: onSite.slug, websiteDomain }
        : null,
      contactMatchesCompany:
        contact?.domain && websiteDomain ? site(contact.domain) === websiteDomain : null,
      profileExperience,
      onProfile,
    };
  }

  /** Company integrity signals for an employer's company request. */
  private async identitySignals(request: SignalsSource): Promise<VerificationSignals['identity']> {
    const company = request.user.companyProfile;
    if (request.user.role !== Role.EMPLOYER || !company || !COMPANY_TYPES.includes(request.type)) {
      return null;
    }
    const requestGstin =
      request.type === GST ? normalizeGstin(requestData(request.data).gstNumber) : null;
    const gstin = requestGstin ?? normalizeGstin(company.gstNumber);
    const pan = gstin?.slice(2, 12) ?? (company.panNumber?.trim().toUpperCase() || null);
    const { evaluateIdentity } = await import('./company-identity.service');
    const [verdict, openCases, unclaimed, registry, panHolder] = await Promise.all([
      evaluateIdentity(
        {
          companyName: company.companyName,
          website: company.website,
          gstNumber: gstin,
          panNumber: company.panNumber,
          cinNumber: company.cinNumber,
          llpinNumber: company.llpinNumber,
        },
        { excludeCompanyId: company.id }
      ).catch(() => null),
      prisma.companyIdentityCase.findMany({
        where: { subjectCompanyId: company.id, status: 'OPEN' },
        select: { id: true, reference: true, kind: true, severity: true },
        take: 10,
      }),
      prisma.companyRegistrationMatch.findMany({
        where: { companyId: company.id, status: 'OPEN' },
        select: {
          id: true,
          matchedBy: true,
          employerConfirmedAt: true,
          unclaimedCompany: { select: { id: true, companyName: true, slug: true } },
        },
        take: 10,
      }),
      cachedGstinLookup(gstin),
      this.verifiedPanHolder(request.userId, pan),
    ]);
    const checks = [
      ...legalIdentityChecks({
        legalName: company.companyName,
        gstin,
        pan: company.panNumber,
        cin: company.cinNumber,
        llpin: company.llpinNumber,
        state: company.state,
        accountType: company.accountType,
        foundedYear: company.foundedYear,
        personSurname: company.accountType === 'INDIVIDUAL' ? request.user.lastName : null,
      }),
      ...(await registryChecks(registry, { name: company.companyName, state: company.state })),
    ];
    return {
      checks,
      duplicates: (verdict?.matches ?? []).map((m) => ({
        id: m.company.id,
        companyName: m.company.companyName,
        slug: m.company.slug,
        isVerified: m.company.isVerified,
        integrityStatus: m.company.integrityStatus,
        reasons: m.reasons,
      })),
      panHeldBy: panHolder ? { companyName: panHolder.companyName, slug: panHolder.slug } : null,
      integrity: {
        status: company.integrityStatus,
        reason: company.integrityReason,
        openCases,
      },
      unclaimedMatches: unclaimed.map((u) => ({
        id: u.id,
        matchedBy: u.matchedBy,
        employerConfirmed: Boolean(u.employerConfirmedAt),
        company: u.unclaimedCompany,
      })),
      registry,
      registryConfigured: registryConfigured(),
    };
  }

  /**
   * A request's evidence, read from R2 and sent by the API itself.
   *
   * Not a signed link: the bucket is also served publicly (R2_PUBLIC_URL),
   * and a signed URL carries the object's key in its path, so anyone who
   * ever held one could rebuild a permanent public address from it. Here
   * the key never leaves the server. The requester may open their own; a
   * reviewer needs the subject's view grant and `verifications.documents.view`
   * (checked by the controller, passed in as `scope`), and each opening is
   * recorded in the request's history.
   */
  async getDocumentFile(
    requestId: string,
    viewer: { id: string; role: Role },
    scope: ReviewerScope | null,
    /** One of the company's papers instead of the request's own document */
    kind?: VerificationDocumentKind
  ) {
    const request = await prisma.verificationRequest.findUnique({
      where: { id: requestId },
      select: {
        id: true,
        userId: true,
        documentKey: true,
        documentUrl: true,
        documentName: true,
        documentMimeType: true,
        documentsPurgedAt: true,
        user: { select: { role: true } },
        documents: kind
          ? { where: { kind }, select: { storageKey: true, fileName: true, mimeType: true } }
          : false,
      },
    });
    if (!request) throw new AppError('Verification request not found', 404);

    const isOwner = request.userId === viewer.id;
    if (!isOwner) {
      if (!scope) throw new AppError('Verification request not found', 404);
      if (scope.subjects && !scope.subjects.includes(request.user.role)) {
        throw new AppError('You may not review this kind of verification.', 403, 'FORBIDDEN');
      }
      if (!scope.canSeeDocuments) {
        throw new AppError(
          'Opening verification documents needs the Documents permission.',
          403,
          'FORBIDDEN'
        );
      }
    }

    const paper = kind ? (request.documents?.[0] ?? null) : null;
    if (kind && !paper) {
      throw new AppError('This request has no such document.', 404, 'NO_DOCUMENT');
    }
    const key = paper ? paper.storageKey : documentKeyOf(request);
    if (!key && request.documentsPurgedAt) {
      throw new AppError(
        `This document was deleted on ${request.documentsPurgedAt.toISOString().slice(0, 10)} under our retention rule: verification files are kept only as long as they are needed.`,
        410,
        'DOCUMENTS_PURGED'
      );
    }
    if (!key) throw new AppError('This request has no document.', 404, 'NO_DOCUMENT');
    let buffer: Buffer;
    try {
      buffer = await downloadFileFromR2(key);
    } catch {
      throw new AppError(
        "The document couldn't be loaded. Please try again in a moment.",
        503,
        'DOCUMENT_UNAVAILABLE'
      );
    }

    if (paper) {
      if (!isOwner) {
        await prisma.verificationEvent
          .create({
            data: { requestId, actorId: viewer.id, type: E.DOCUMENT_VIEWED, metadata: { kind } },
          })
          .catch(() => {});
      }
      return { buffer, fileName: paper.fileName, mimeType: paper.mimeType };
    }

    const fileName =
      request.documentName ?? cleanFileName(key.split('/').pop() ?? 'verification-document');
    const mimeType = request.documentMimeType ?? mimeTypeOf(fileName);

    // A request from before Oct 2026 kept its file at a public URL that was
    // handed to reviewers. The first time it is opened it moves to a fresh
    // key, so the old address stops working.
    if (!request.documentKey && request.documentUrl) {
      await this.moveLegacyDocument(request.id, key, buffer, fileName, mimeType);
    }

    if (!isOwner) {
      await prisma.verificationEvent
        .create({ data: { requestId, actorId: viewer.id, type: E.DOCUMENT_VIEWED } })
        .catch(() => {});
    }
    return { buffer, fileName, mimeType };
  }

  private async moveLegacyDocument(
    requestId: string,
    oldKey: string,
    buffer: Buffer,
    fileName: string,
    mimeType: string
  ): Promise<void> {
    const ext = path.extname(oldKey);
    const newKey = `${DOCUMENT_FOLDER}/${crypto.randomUUID()}${ext}`;
    try {
      // The bytes were scanned when they were first uploaded
      await putBufferToR2(buffer, newKey, mimeType);
      const forensics = await inspectDocument(buffer, mimeType);
      const moved = await prisma.verificationRequest.updateMany({
        where: { id: requestId, documentKey: null },
        data: {
          documentKey: newKey,
          documentUrl: null,
          documentName: fileName,
          documentMimeType: mimeType,
          documentSize: buffer.length,
          documentSha256: sha256(buffer),
          documentForensics: forensics as unknown as Prisma.InputJsonValue,
        },
      });
      if (moved.count === 0) {
        await discardDocument(newKey);
        return;
      }
      await discardDocument(oldKey);
    } catch (err) {
      logger.warn('Legacy verification document not moved', {
        requestId,
        err: err instanceof Error ? err.message : err,
      });
      await discardDocument(newKey);
    }
  }

  /**
   * Get verification statistics (Admin)
   *
   * @param subjects see `getPendingVerifications` — counts of the subjects
   *   the caller may see, not the whole queue.
   */
  async getVerificationStats(subjects?: Role[]) {
    const scoped: Prisma.VerificationRequestWhereInput = subjects
      ? { user: { role: { in: subjects } } }
      : {};
    const now = new Date();
    const [byStatus, byType, overdue, revoked] = await prisma.$transaction([
      prisma.verificationRequest.groupBy({
        by: ['status'],
        where: scoped,
        orderBy: { status: 'asc' },
        _count: true,
      }),
      prisma.verificationRequest.groupBy({
        by: ['type'],
        where: scoped,
        orderBy: { type: 'asc' },
        _count: true,
      }),
      prisma.verificationRequest.count({
        where: { ...scoped, status: PENDING, slaDeadline: { lt: now } },
      }),
      prisma.verificationRequest.count({ where: { ...scoped, revokedAt: { not: null } } }),
    ]);

    const counts: Record<string, number> = Object.fromEntries(
      byStatus.map((s) => [s.status, s._count as number])
    );
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return {
      byStatus: counts,
      byType: Object.fromEntries(byType.map((s) => [s.type, s._count as number])),
      pending: counts[PENDING] ?? 0,
      approved: counts[APPROVED] ?? 0,
      // Refused requests; revoked approvals are counted on their own
      rejected: Math.max((counts[REJECTED] ?? 0) - revoked, 0),
      requestedChanges: counts[REQUESTED_CHANGES] ?? 0,
      revoked,
      overdue,
      total,
    };
  }

  /**
   * Escalate verification request (Admin)
   */
  async escalateVerification(requestId: string, adminId: string, reason: string) {
    const note = reason?.trim();
    if (!note) throw new AppError('Give a reason for escalating.', 400, 'REASON_REQUIRED');
    const request = await prisma.verificationRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new AppError('Verification request not found', 404);
    if (!OPEN_STATUSES.includes(request.status)) {
      throw new AppError('Only an open request can be escalated.', 409, 'NOT_OPEN');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.verificationRequest.update({
        where: { id: requestId },
        data: {
          escalatedAt: new Date(),
          escalatedBy: adminId,
          escalationReason: note,
          // Never lower an URGENT (SLA-breached) request
          priority: request.priority === 'URGENT' ? 'URGENT' : 'HIGH',
        },
      });
      await tx.verificationEvent.create({
        data: { requestId, actorId: adminId, type: E.ESCALATED, comments: note },
      });
      return row;
    });
    // "Higher-level review" means the super-admins: escalating used to tell no one
    void this.notifyEscalation(request.id, request.userId, request.type, adminId, note).catch(
      (err) =>
        logger.warn('Verification escalation notification failed', {
          requestId,
          err: err instanceof Error ? err.message : err,
        })
    );
    return withoutStorage(updated);
  }

  private async notifyEscalation(
    requestId: string,
    userId: string,
    type: VerificationType,
    adminId: string,
    reason: string
  ): Promise<void> {
    const [requester, escalator, superAdmins] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          firstName: true,
          lastName: true,
          email: true,
          role: true,
          companyProfile: { select: { companyName: true } },
        },
      }),
      prisma.user.findUnique({
        where: { id: adminId },
        select: { firstName: true, lastName: true, email: true },
      }),
      prisma.user.findMany({
        where: {
          role: Role.SUPER_ADMIN,
          isActive: true,
          isSuspended: false,
          NOT: { id: adminId },
        },
        select: { id: true, email: true, isEmailVerified: true },
      }),
    ]);
    if (!requester || superAdmins.length === 0) return;
    const name = (u: { firstName: string | null; lastName: string | null; email: string }) =>
      `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email;
    const userName = name(requester);
    const userRole = requester.role === Role.EMPLOYER ? 'Employer' : 'Candidate';
    const companyInfo = requester.companyProfile?.companyName
      ? ` from ${requester.companyProfile.companyName}`
      : '';
    const by = escalator ? name(escalator) : 'An admin';
    const { notificationService } = await import('./notification.service');
    const { verificationRequestReceivedEmailTemplate } =
      await import('../templates/email/admin-verification');
    const email = verificationRequestReceivedEmailTemplate(type, userName, userRole, companyInfo, {
      requestId,
      escalation: { by, reason },
    });
    for (const admin of superAdmins) {
      await notificationService
        .send({
          userId: admin.id,
          title: 'Verification Escalated',
          message: `${by} escalated ${userRole} ${userName}${companyInfo}'s ${type} verification: ${reason}`,
          type: 'WARNING',
          category: 'admin',
          link: `/admin/verifications?request=${requestId}`,
          metadata: {
            requestId,
            verificationType: type,
            submitterId: userId,
            ...workItem('verification', requestId),
          },
          channels: [
            'in_app',
            'fcm',
            'web_push',
            ...(admin.isEmailVerified ? ['email' as const] : []),
          ],
          emailOptions: admin.isEmailVerified
            ? { to: admin.email, subject: email.subject, html: email.html, text: email.text }
            : undefined,
        })
        .catch(() => {});
    }
  }

  /**
   * Withdraw a candidate's identity approvals that stand, automatically:
   * the name on the account changed, so the ID checked no longer proves it
   * (as a GSTIN or PAN change does for a company). Employers stop seeing
   * "ID verified" and the Verified badge; the candidate is told why and can
   * verify again. Returns how many were withdrawn.
   */
  async revokeCandidateIdentity(userId: string, reason: string): Promise<number> {
    const active = await prisma.verificationRequest.findMany({
      where: {
        userId,
        type: IDENTITY,
        status: APPROVED,
        revokedAt: null,
        user: { role: Role.CANDIDATE },
      },
      select: { id: true },
    });
    if (active.length === 0) return 0;
    const now = new Date();
    await prisma.$transaction([
      prisma.verificationRequest.updateMany({
        where: { id: { in: active.map((r) => r.id) }, status: APPROVED, revokedAt: null },
        data: { status: REJECTED, revokedAt: now, revokedBy: null, revocationReason: reason },
      }),
      prisma.verificationEvent.createMany({
        data: active.map((r) => ({
          requestId: r.id,
          actorId: null,
          type: E.REVOKED,
          comments: reason,
          metadata: { automatic: true },
        })),
      }),
    ]);
    notifyRequester(userId, IDENTITY, 'revoked', reason);
    for (const r of active) {
      publishEvent(KafkaTopics.VERIFICATION_REJECTED, userId, {
        userId,
        requestId: r.id,
        status: REJECTED,
        type: IDENTITY,
        revoked: true,
      }).catch(() => {});
    }
    return active.length;
  }

  /**
   * Send employment verification contact email
   */
  async sendEmploymentVerificationContact(
    requestId: string,
    adminId: string,
    contactData: {
      contactName: string;
      contactEmail: string;
      companyName: string;
      candidateName: string;
      employmentPeriod: string;
      role: string;
    }
  ) {
    const request = await prisma.verificationRequest.findUnique({
      where: { id: requestId },
      include: {
        user: {
          select: {
            role: true,
            email: true,
            candidateProfile: { select: { alternateEmail: true } },
          },
        },
      },
    });
    if (!request) throw new AppError('Verification request not found', 404);
    if (request.type !== EMPLOYMENT || request.user.role !== Role.CANDIDATE) {
      throw new AppError(
        "This action is only available for candidates' employment verifications",
        400
      );
    }
    if (!OPEN_STATUSES.includes(request.status)) {
      throw new AppError('This request has already been decided.', 409, 'NOT_OPEN');
    }

    // The candidate gives the HR address, so it may be one they control: never
    // their own, nor a throwaway one. A personal mailbox is allowed (small
    // firms use them) and flagged to reviewers (employmentSignal).
    const { emailDomainOf, isDisposableDomain } = await import('../utils/email-domain');
    const to = contactData.contactEmail.trim().toLowerCase();
    const own = [request.user.email, request.user.candidateProfile?.alternateEmail]
      .filter((e): e is string => Boolean(e))
      .map((e) => e.trim().toLowerCase());
    if (own.includes(to)) {
      throw new AppError(
        "That is the candidate's own email address. Write to the company's HR, at an address the company controls.",
        400,
        'CONTACT_IS_CANDIDATE'
      );
    }
    if (isDisposableDomain(emailDomainOf(to))) {
      throw new AppError(
        "That is a throwaway email address. Write to the company's HR, at an address the company controls.",
        400,
        'DISPOSABLE_EMAIL'
      );
    }

    // Only the token's hash is stored: the link in the email is the only copy
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const frontendUrl = process.env.FRONTEND_URL || 'https://hireadda.in';
    const confirmUrl = `${frontendUrl}/verify-employment/${token}?action=confirm`;
    const denyUrl = `${frontendUrl}/verify-employment/${token}?action=deny`;

    await prisma.$transaction([
      prisma.verificationRequest.update({
        where: { id: requestId },
        data: {
          data: {
            ...requestData(request.data),
            employmentContact: {
              ...contactData,
              tokenHash: sha256(token),
              sentAt: now.toISOString(),
              expiresAt: new Date(
                now.getTime() + EMPLOYER_LINK_DAYS * 24 * 60 * 60 * 1000
              ).toISOString(),
              sentBy: adminId,
            },
          } as Prisma.InputJsonValue,
        },
      }),
      prisma.verificationEvent.create({
        data: {
          requestId,
          actorId: adminId,
          type: E.EMPLOYER_CONTACTED,
          metadata: {
            companyName: contactData.companyName,
            contactName: contactData.contactName,
            contactEmail: contactData.contactEmail,
          },
        },
      }),
    ]);

    // Send email
    const { employmentVerificationRequest: emailTemplate } =
      await import('../templates/email/employment-verification');
    const template = emailTemplate(
      contactData.contactName,
      contactData.candidateName,
      contactData.companyName,
      contactData.role,
      contactData.employmentPeriod,
      confirmUrl,
      denyUrl
    );

    const { emailService } = await import('./email.service');
    await emailService.sendEmail({
      to: contactData.contactEmail,
      subject: template.subject,
      html: template.html,
      text: template.text,
    });

    return { message: 'Verification contact email sent' };
  }

  /**
   * Process employer response to employment verification
   */
  async processEmployerResponse(token: string, action: 'confirm' | 'deny', comments?: string) {
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      throw new AppError('Invalid or expired verification token', 404);
    }
    // Links sent before Oct 2026 carry the token itself in `data`
    const request = await prisma.verificationRequest.findFirst({
      where: {
        type: EMPLOYMENT,
        OR: [
          { data: { path: ['employmentContact', 'tokenHash'], equals: sha256(token) } },
          { data: { path: ['employmentContact', 'token'], equals: token } },
        ],
      },
    });
    if (!request) throw new AppError('Invalid or expired verification token', 404);

    const data = requestData(request.data);
    const contact = (data.employmentContact ?? {}) as Record<string, unknown>;
    if (contact.responded) {
      throw new AppError('This verification has already been responded to', 400);
    }
    if (typeof contact.expiresAt === 'string' && Date.parse(contact.expiresAt) < Date.now()) {
      throw new AppError('This verification link has expired.', 410, 'LINK_EXPIRED');
    }
    if (!OPEN_STATUSES.includes(request.status)) {
      throw new AppError(
        'Our team has already completed this verification. Thank you.',
        409,
        'NOT_OPEN'
      );
    }

    const note = comments?.trim().slice(0, 2000) || null;
    const now = new Date();
    const companyName = typeof contact.companyName === 'string' ? contact.companyName : null;

    // The reply is evidence, not the decision (10 Nov 2026): the address it
    // went to came from the candidate, so a reviewer weighs it with the
    // documents and decides. The request stays open; reviewers are told.
    await prisma.$transaction(async (tx) => {
      const res = await tx.verificationRequest.updateMany({
        where: {
          id: request.id,
          status: { in: OPEN_STATUSES },
          NOT: { data: { path: ['employmentContact', 'responded'], equals: true } },
        },
        data: {
          data: {
            ...data,
            employmentContact: {
              ...contact,
              responded: true,
              responseAction: action,
              responseComments: note,
              respondedAt: now.toISOString(),
            },
          } as Prisma.InputJsonValue,
        },
      });
      if (res.count === 0) {
        throw new AppError('This verification has already been responded to', 400);
      }
      await tx.verificationEvent.create({
        data: {
          requestId: request.id,
          type: action === 'confirm' ? E.EMPLOYER_CONFIRMED : E.EMPLOYER_DENIED,
          comments: note,
          metadata: {
            companyName,
            contactEmail: typeof contact.contactEmail === 'string' ? contact.contactEmail : null,
          },
        },
      });
    });

    void import('./notification.service')
      .then(({ notificationService }) =>
        notificationService.notifyReviewersEmployerResponded(
          request.userId,
          request.id,
          action,
          companyName
        )
      )
      .catch((err) =>
        logger.warn('Employer response notification failed', {
          requestId: request.id,
          err: err instanceof Error ? err.message : err,
        })
      );

    return { action, status: request.status };
  }

  /**
   * Set SLA deadline for a verification request
   */
  async setSlaDeadline(requestId: string, adminId: string, deadline: string) {
    const at = new Date(deadline);
    if (Number.isNaN(at.getTime())) throw new AppError('Invalid deadline', 400);
    if (at.getTime() <= Date.now()) {
      throw new AppError('Pick a deadline in the future.', 400, 'DEADLINE_IN_PAST');
    }
    const request = await prisma.verificationRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new AppError('Verification request not found', 404);
    if (!OPEN_STATUSES.includes(request.status)) {
      throw new AppError('Only an open request has a deadline.', 409, 'NOT_OPEN');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.verificationRequest.update({
        where: { id: requestId },
        // A new deadline can be breached (and escalated) again
        data: { slaDeadline: at, autoEscalated: false },
      });
      await tx.verificationEvent.create({
        data: {
          requestId,
          actorId: adminId,
          type: E.SLA_SET,
          metadata: {
            deadline: at.toISOString(),
            previous: request.slaDeadline?.toISOString() ?? null,
          },
        },
      });
      return row;
    });
    return withoutStorage(updated);
  }

  /**
   * Set approval chain for a verification request
   *
   * Levels run 1, 2, 3… and every approver must be an active admin who may
   * approve this kind of request — otherwise the chain could never finish.
   */
  async setApprovalChain(
    requestId: string,
    chain: Array<{ level: number; approverId: string }>,
    adminId?: string,
    actorRole?: Role
  ) {
    const request = await prisma.verificationRequest.findUnique({
      where: { id: requestId },
      include: { user: { select: { role: true } } },
    });
    if (!request) throw new AppError('Verification request not found', 404);
    if (request.status !== PENDING) {
      throw new AppError('Only a pending request can get an approval chain.', 409, 'NOT_OPEN');
    }

    // Replacing a chain discards the approvals it already has: only a
    // super-admin may, or one admin could reset everyone else's sign-off
    if (
      chainSteps(request.approvalChain).some((step) => step.approvedAt) &&
      actorRole !== Role.SUPER_ADMIN
    ) {
      throw new AppError(
        'Some levels have already approved. Only a super-admin can change this approval chain.',
        403,
        'CHAIN_IN_PROGRESS'
      );
    }
    const steps = [...chain].sort((a, b) => a.level - b.level);
    if (steps.some((s, i) => s.level !== i + 1)) {
      throw new AppError('Approval levels must run 1, 2, 3… without gaps.', 400, 'INVALID_CHAIN');
    }
    const approverIds = [...new Set(steps.map((s) => s.approverId))];
    // A chain is several people signing off; one person at two levels is one sign-off
    if (approverIds.length !== steps.length) {
      throw new AppError('Each level needs a different approver.', 400, 'INVALID_CHAIN');
    }
    const approvers = await prisma.user.findMany({
      where: {
        id: { in: approverIds },
        role: { in: [Role.ADMIN, Role.SUPER_ADMIN] },
        isActive: true,
        isSuspended: false,
      },
      select: { id: true, role: true },
    });
    if (approvers.length !== approverIds.length) {
      throw new AppError('Every approver must be an active admin.', 400, 'INVALID_CHAIN');
    }
    const { permissionService } = await import('./permission.service');
    const key =
      request.user.role === Role.EMPLOYER
        ? 'verifications.employer.approve'
        : 'verifications.candidate.approve';
    for (const approver of approvers) {
      if (!(await permissionService.can(approver.id, approver.role, key).catch(() => false))) {
        throw new AppError(
          'Every approver must be allowed to approve this kind of verification.',
          400,
          'INVALID_CHAIN'
        );
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.verificationRequest.update({
        where: { id: requestId },
        data: {
          approvalChain: steps.map((s) => ({ level: s.level, approverId: s.approverId })),
          currentApprovalLevel: 1,
        },
      });
      await tx.verificationEvent.create({
        data: {
          requestId,
          actorId: adminId ?? null,
          type: E.CHAIN_SET,
          metadata: { levels: steps.length },
        },
      });
      return row;
    });
    return withoutStorage(updated);
  }

  /**
   * Approve at current level in approval chain
   *
   * The last level decides through `reviewVerification`, so a chain approval
   * grants the badge, notifies and is claimed exactly like a direct one.
   */
  async approveAtLevel(
    requestId: string,
    adminId: string,
    comments?: string,
    opts: Omit<ReviewOptions, 'viaChain'> = {}
  ) {
    const request = await prisma.verificationRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new AppError('Verification request not found', 404);
    if (request.status !== PENDING) {
      throw new AppError('This request has already been decided.', 409, 'NOT_OPEN');
    }

    /* eslint-disable @typescript-eslint/no-explicit-any */
    const chain = (request.approvalChain as any[]) || [];
    const currentLevel = request.currentApprovalLevel || 1;
    const currentStep = chain.find((s: any) => s.level === currentLevel);

    if (!currentStep) throw new AppError('No approval step found for current level', 400);
    if (currentStep.approverId !== adminId) {
      throw new AppError('You are not the designated approver for this level', 403);
    }

    // Mark current level as approved
    const updatedChain = chain.map((s: any) =>
      s.level === currentLevel ? { ...s, approvedAt: new Date().toISOString(), comments } : s
    );
    /* eslint-enable @typescript-eslint/no-explicit-any */

    const maxLevel = Math.max(...chain.map((s: { level: number }) => s.level));
    const isLastLevel = currentLevel >= maxLevel;

    if (isLastLevel) {
      // Final approval — the same decision path as a direct review
      await this.reviewVerification(
        requestId,
        adminId,
        APPROVED,
        comments || 'Approved through approval chain',
        { ...opts, viaChain: true }
      );
      return withoutStorage(
        await prisma.verificationRequest.update({
          where: { id: requestId },
          data: { approvalChain: updatedChain },
        })
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Only while the request is still at this level: a second click (or a
      // chain changed meanwhile) matches nothing
      const res = await tx.verificationRequest.updateMany({
        where: { id: requestId, status: PENDING, currentApprovalLevel: currentLevel },
        data: { approvalChain: updatedChain, currentApprovalLevel: currentLevel + 1 },
      });
      if (res.count === 0) {
        throw new AppError(
          'This level was approved or changed a moment ago.',
          409,
          'LEVEL_ALREADY_APPROVED'
        );
      }
      await tx.verificationEvent.create({
        data: {
          requestId,
          actorId: adminId,
          type: E.LEVEL_APPROVED,
          comments: comments?.trim() || null,
          metadata: { level: currentLevel },
        },
      });
      return tx.verificationRequest.findUniqueOrThrow({ where: { id: requestId } });
    });
    return withoutStorage(updated);
  }

  /**
   * Who can be put in this request's approval chain: active admins allowed to
   * approve its kind of request (every super-admin among them).
   */
  async eligibleApprovers(requestId: string) {
    const request = await prisma.verificationRequest.findUnique({
      where: { id: requestId },
      select: { user: { select: { role: true } } },
    });
    if (!request) throw new AppError('Verification request not found', 404);
    const key =
      request.user.role === Role.EMPLOYER
        ? 'verifications.employer.approve'
        : 'verifications.candidate.approve';
    const admins = await prisma.user.findMany({
      where: { role: { in: [Role.ADMIN, Role.SUPER_ADMIN] }, isActive: true, isSuspended: false },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
      orderBy: [{ firstName: 'asc' }, { email: 'asc' }],
    });
    const { permissionService } = await import('./permission.service');
    const eligible: typeof admins = [];
    for (const admin of admins) {
      if (await permissionService.can(admin.id, admin.role, key).catch(() => false)) {
        eligible.push(admin);
      }
    }
    return eligible;
  }

  /**
   * Remove a request's approval chain, so it is decided directly again. Once
   * a level has approved only a super-admin may (see setApprovalChain).
   */
  async clearApprovalChain(requestId: string, actor: { id: string; role: Role }) {
    const request = await prisma.verificationRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new AppError('Verification request not found', 404);
    if (request.status !== PENDING) {
      throw new AppError(
        'Only a pending request has an approval chain to remove.',
        409,
        'NOT_OPEN'
      );
    }
    const steps = chainSteps(request.approvalChain);
    if (steps.length === 0) {
      throw new AppError('This request has no approval chain.', 409, 'NO_CHAIN');
    }
    const approved = steps.filter((step) => step.approvedAt).length;
    if (approved > 0 && actor.role !== Role.SUPER_ADMIN) {
      throw new AppError(
        'Some levels have already approved. Only a super-admin can remove this approval chain.',
        403,
        'CHAIN_IN_PROGRESS'
      );
    }
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.verificationRequest.update({
        where: { id: requestId },
        data: { approvalChain: Prisma.DbNull, currentApprovalLevel: 1 },
      });
      await tx.verificationEvent.create({
        data: {
          requestId,
          actorId: actor.id,
          type: E.CHAIN_CLEARED,
          metadata: { levels: steps.length, approvedLevels: approved },
        },
      });
      return row;
    });
    return withoutStorage(updated);
  }

  /**
   * Check SLA breaches and auto-escalate (called by worker)
   *
   * Pending requests from before deadlines were set automatically get one
   * first (submission + the type's SLA hours). Only PENDING ones count: a
   * request returned for changes waits on the requester, not on us.
   */
  async checkSlaBreaches() {
    const undated = await prisma.verificationRequest.findMany({
      where: { status: PENDING, slaDeadline: null },
      select: { id: true, type: true, createdAt: true, resubmittedAt: true },
      take: 500,
    });
    for (const r of undated) {
      await prisma.verificationRequest.update({
        where: { id: r.id },
        data: { slaDeadline: slaFrom(r.resubmittedAt ?? r.createdAt, r.type) },
      });
    }

    const breached = await prisma.verificationRequest.findMany({
      where: {
        status: PENDING,
        slaDeadline: { lt: new Date() },
        autoEscalated: false,
      },
      select: { id: true },
    });

    if (breached.length > 0) {
      const ids = breached.map((r) => r.id);
      await prisma.$transaction([
        prisma.verificationRequest.updateMany({
          where: { id: { in: ids }, autoEscalated: false },
          data: { autoEscalated: true, priority: 'URGENT' },
        }),
        prisma.verificationEvent.createMany({
          data: ids.map((requestId) => ({ requestId, type: E.AUTO_ESCALATED })),
        }),
      ]);
    }

    return { escalated: breached.length, deadlinesSet: undated.length };
  }
}

export const verificationService = new VerificationService();
