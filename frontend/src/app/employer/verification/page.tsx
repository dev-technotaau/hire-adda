'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ShieldCheck,
  Upload,
  Clock,
  CheckCircle,
  XCircle,
  AlertCircle,
  FileText,
  BadgeCheck,
  Building2,
  Fingerprint,
  History,
  Lock,
  PencilLine,
  RefreshCw,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import IntegrityBanner from '@/components/company-integrity/IntegrityBanner';
import OwnerAlertsPanel from '@/components/company-integrity/OwnerAlertsPanel';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import RadioGroup from '@/components/ui/Radio';
import GstinInput from '@/components/ui/GstinInput';
import FileUpload from '@/components/ui/FileUpload';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import { showToast } from '@/components/ui/Toast';
import VerificationDocumentButton from '@/components/verification/VerificationDocumentButton';
import VerificationTimeline from '@/components/verification/VerificationTimeline';
import { verificationService } from '@/services/verification.service';
import { QUERY_KEYS, FILE_LIMITS } from '@/constants/config';
import { formatDate } from '@/lib/utils';
import { gstinProblem } from '@/lib/legal-ids';
import {
  COMPANY_DOCUMENT_LABEL,
  ID_DOCUMENT_OPTIONS,
  RETENTION_SENTENCE,
  STATUS_META,
  VERIFICATION_TYPE_LABELS,
  displayStatus,
  isOpen,
  type DisplayStatus,
} from '@/lib/verification';
import MaskedAadhaarNote from '@/components/verification/MaskedAadhaarNote';
import type {
  IdDocumentType,
  VerificationRequest,
  VerificationSummary,
  VerificationType,
} from '@/types/verification';
import { CLAIM_RELATIONSHIP_LABEL, type ClaimRelationship } from '@/types/company-claim';
import type { ApiError } from '@/types/api';

/**
 * Company verification. GST verification for a registered business, or
 * identity verification for an individual employer; an approval puts the
 * Verified badge on the company page and every job the company posts.
 */

const DOCUMENT_ACCEPT = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

/**
 * All of a request's files together: the API's limit (as for a company
 * claim); four 5 MB files would reach the 20 MB the web proxies accept.
 */
const MAX_TOTAL_BYTES = 15 * 1024 * 1024;

/** The two kinds that verify a company. */
const COMPANY_TYPES: VerificationType[] = ['GST', 'IDENTITY'];

const STATUS_ICON: Record<DisplayStatus, typeof CheckCircle> = {
  PENDING: Clock,
  APPROVED: CheckCircle,
  REJECTED: XCircle,
  REQUESTED_CHANGES: AlertCircle,
  REVOKED: XCircle,
};

/**
 * The ways to verify, as the company's profile allows (the API's
 * companyProofRules): GST for any business; identity for an individual or
 * proprietor, or, with the company's papers, for a company without a GSTIN.
 * A company with a GSTIN is verified with GST only.
 */
function typeOptionsFor(company: VerificationSummary['company']) {
  const individual = company?.accountType === 'INDIVIDUAL';
  return [
    {
      value: 'GST',
      label: 'GST registration',
      description:
        'For a GST-registered business. You need your GSTIN and the GST registration certificate (REG-06).',
    },
    ...(company?.proof?.gstRequired
      ? []
      : [
          individual
            ? {
                value: 'IDENTITY',
                label: 'Identity (individuals and proprietors)',
                description:
                  'For an individual or proprietor without GST registration. You need a government-issued photo ID, such as your PAN card.',
              }
            : {
                value: 'IDENTITY',
                label: 'Identity and company documents',
                description:
                  "For a company without GST registration. You need your government-issued photo ID, the company's PAN card, its certificate of incorporation or registration and, unless you're its founder, owner, director or partner, a letter authorising you.",
              },
        ]),
  ];
}

/** Your role at the company: the same choices as a company claim. */
const ROLE_OPTIONS = (Object.keys(CLAIM_RELATIONSHIP_LABEL) as ClaimRelationship[]).map(
  (value) => ({ value, label: CLAIM_RELATIONSHIP_LABEL[value] }),
);
/** Roles that must show a letter authorising them to act for the company. */
const NEEDS_AUTHORISATION: string[] = ['AUTHORISED_SIGNATORY', 'HR_TALENT', 'EMPLOYEE'];

type FormState = { mode: 'new' } | { mode: 'resubmit'; request: VerificationRequest };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export default function VerificationPage() {
  const [form, setForm] = useState<FormState | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.VERIFICATIONS.MINE,
    queryFn: () => verificationService.getMyVerifications(),
  });

  const verifications = data?.data || [];
  const summary = data?.summary;
  const company = summary?.company ?? null;
  const openRequest = verifications.find((v) => COMPANY_TYPES.includes(v.type) && isOpen(v));
  // The badge lasts two years; from 60 days before it runs out, a verified
  // company can renew (the API's renewalOpen, never for a team seat)
  const renewing = Boolean(company?.isVerified && company.renewalOpen);
  // A team member sees the owner's company; the owner asks for verification
  const canStart = Boolean(
    company?.hasProfile && !company.teamSeat && (!company.isVerified || renewing) && !openRequest,
  );
  const startLabel = renewing ? 'Renew verification' : 'Get verified';

  const startUpdate = (request: VerificationRequest) => {
    setForm({ mode: 'resubmit', request });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <IntegrityBanner show={['status']} />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Company verification</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Verified companies show a Verified badge on their company page and every job they
              post, and their jobs go live as soon as they&apos;re posted. Until then, our team
              checks each job before it goes live.
            </p>
          </div>
          {!form && canStart && (
            <Button
              onClick={() => setForm({ mode: 'new' })}
              leftIcon={
                renewing ? <RefreshCw className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />
              }
              tooltip={
                renewing
                  ? 'Send a renewal request to keep the Verified badge'
                  : 'Submit a new verification request'
              }
            >
              {startLabel}
            </Button>
          )}
        </div>

        {isLoading ? (
          <Skeleton variant="rect" height={120} />
        ) : (
          <CompanyStatusCard
            company={company}
            openRequest={openRequest}
            showStart={!form && canStart}
            onStart={() => setForm({ mode: 'new' })}
            onUpdate={startUpdate}
          />
        )}

        {form && summary && (
          <VerificationForm
            key={form.mode === 'resubmit' ? form.request.id : 'new'}
            form={form}
            summary={summary}
            renewing={renewing}
            onDone={() => setForm(null)}
          />
        )}

        {/* Verification Requests List */}
        <Card>
          <h2 className="mb-4 text-lg font-semibold text-[var(--text)]">
            Your verification requests
          </h2>
          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} variant="rect" height={80} />
              ))}
            </div>
          ) : verifications.length > 0 ? (
            <div className="divide-y divide-[var(--border)]">
              {verifications.map((v) => (
                <RequestRow
                  key={v.id}
                  request={v}
                  canUpdate={!company?.isVerified || renewing}
                  onUpdate={startUpdate}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={ShieldCheck}
              title="No verification requests"
              description="Verify your company to show candidates that it is genuine."
              action={
                canStart ? (
                  <Button
                    onClick={() => setForm({ mode: 'new' })}
                    size="sm"
                    tooltip="Submit a new verification request"
                  >
                    {startLabel}
                  </Button>
                ) : undefined
              }
            />
          )}
        </Card>

        {/* Company integrity: "is this you?" alerts for a verified company */}
        <Suspense fallback={null}>
          <OwnerAlertsPanel />
        </Suspense>
      </div>
    </DashboardLayout>
  );
}

function CompanyStatusCard({
  company,
  openRequest,
  showStart,
  onStart,
  onUpdate,
}: {
  company: VerificationSummary['company'];
  openRequest: VerificationRequest | undefined;
  showStart: boolean;
  onStart: () => void;
  onUpdate: (request: VerificationRequest) => void;
}) {
  // "Now" for the badge's end date, fixed for the render (React purity)
  const [renderedAt] = useState(() => Date.now());

  if (company && !company.hasProfile) {
    return (
      <Card>
        <div className="flex items-start gap-3">
          <Building2 className="mt-0.5 h-6 w-6 shrink-0 text-[var(--warning)]" />
          <div className="flex-1">
            <p className="font-semibold text-[var(--text)]">Complete your company profile first</p>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Verification checks the company on your profile, so set it up before you ask for
              verification.
            </p>
            <Link href="/employer/profile" className="mt-3 inline-block">
              <Button size="sm" tooltip="Open your company profile">
                Set up company profile
              </Button>
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  if (company?.teamSeat && !company.isVerified) {
    return (
      <Card>
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-[var(--text-muted)]" />
          <div>
            <p className="font-semibold text-[var(--text)]">
              {company.companyName || 'Your company'} is not verified yet
            </p>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              The company&apos;s account owner can ask for GST or identity verification from their
              own account. Once approved, the Verified badge shows on the company page and every job
              your team posts.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  if (company?.isVerified) {
    const via = company.verifiedBy;
    const on = company.verifiedAt ?? via?.at ?? null;
    const expiresAt = company.expiresAt ?? null;
    const ranOut = expiresAt ? new Date(expiresAt).getTime() <= renderedAt : false;
    return (
      <Card>
        <div className="flex items-start gap-3">
          <BadgeCheck className="mt-0.5 h-7 w-7 shrink-0 text-[var(--success)]" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-[var(--text)]">
              {company.companyName || 'Your company'} is verified
            </p>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              {via
                ? `Verified through ${via.type === 'GST' ? 'GST' : 'identity'} verification`
                : 'Verified by Hire Adda'}
              {on ? ` on ${formatDate(on)}` : ''}. The Verified badge shows on your company page and
              on every job you post.
            </p>
            {expiresAt && (
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                <span className="font-medium">
                  {ranOut ? 'Ran out on' : 'Valid until'} {formatDate(expiresAt)}.
                </span>{' '}
                Verified companies verify again every two years, and can renew from 60 days before
                the badge runs out.
              </p>
            )}

            {company.renewalOpen && (
              <RenewalState
                expiresAt={expiresAt}
                ranOut={ranOut}
                openRequest={openRequest}
                showStart={showStart}
                onStart={onStart}
                onUpdate={onUpdate}
              />
            )}

            <p className="mt-2 flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Changing the GSTIN or PAN on your company profile takes the badge off until the new
              details are verified.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  if (openRequest?.status === 'REQUESTED_CHANGES') {
    return (
      <Card>
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-6 w-6 shrink-0 text-[var(--info)]" />
          <div className="flex-1">
            <p className="font-semibold text-[var(--text)]">Our team asked for a few changes</p>
            {openRequest.adminComments && (
              <p className="mt-2 rounded-md bg-[var(--bg-secondary)] p-2.5 text-sm whitespace-pre-line text-[var(--text-secondary)]">
                {openRequest.adminComments}
              </p>
            )}
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              Update your request and it goes straight back to our team, with no need to start over.
            </p>
            <Button
              size="sm"
              className="mt-3"
              leftIcon={<PencilLine className="h-4 w-4" />}
              onClick={() => onUpdate(openRequest)}
              tooltip="Make the requested changes and resubmit"
            >
              Update request
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  if (openRequest?.status === 'PENDING') {
    return (
      <Card>
        <div className="flex items-start gap-3">
          <Clock className="mt-0.5 h-6 w-6 shrink-0 text-[var(--warning)]" />
          <div>
            <p className="font-semibold text-[var(--text)]">Your verification is under review</p>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              {openRequest.slaDeadline
                ? `We aim to decide by ${formatDate(openRequest.slaDeadline, 'MMM dd, yyyy, h:mm a')}. `
                : ''}
              We will email you as soon as it is decided.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-[var(--text-muted)]" />
        <div className="flex-1">
          <p className="font-semibold text-[var(--text)]">Your company is not verified yet</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--text-muted)]">
            <li>A Verified badge on your company page and every job you post</li>
            <li>
              Your jobs go live as soon as you post them, with no review by our team, and you can
              schedule them
            </li>
            <li>Candidates trust verified employers and apply with more confidence</li>
            <li>Usually decided within 2 days</li>
          </ul>
          {showStart && (
            <Button
              size="sm"
              className="mt-3"
              leftIcon={<ShieldCheck className="h-4 w-4" />}
              onClick={onStart}
              tooltip="Submit a new verification request"
            >
              Get verified
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

/**
 * A verified company within 60 days of its badge running out (or past it,
 * while the daily check hasn't taken it off yet): where its renewal stands.
 */
function RenewalState({
  expiresAt,
  ranOut,
  openRequest,
  showStart,
  onStart,
  onUpdate,
}: {
  expiresAt: string | null;
  ranOut: boolean;
  openRequest: VerificationRequest | undefined;
  showStart: boolean;
  onStart: () => void;
  onUpdate: (request: VerificationRequest) => void;
}) {
  if (openRequest?.status === 'PENDING') {
    return (
      <div className="mt-3 flex items-start gap-2 rounded-md border border-[var(--border)] bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text-secondary)]">
        <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" />
        <p>
          Your renewal is with our team
          {openRequest.slaDeadline
            ? `, and we aim to decide by ${formatDate(openRequest.slaDeadline, 'MMM dd, yyyy, h:mm a')}`
            : ''}
          . The badge stays on while we review it.
        </p>
      </div>
    );
  }

  if (openRequest?.status === 'REQUESTED_CHANGES') {
    return (
      <div className="mt-3 rounded-md border border-[var(--info)]/30 bg-[var(--info-light)] p-3 text-sm">
        <p className="font-medium text-[var(--text)]">
          Our team asked for a few changes to your renewal
        </p>
        {openRequest.adminComments && (
          <p className="mt-1 whitespace-pre-line text-[var(--text-secondary)]">
            {openRequest.adminComments}
          </p>
        )}
        <Button
          size="sm"
          className="mt-2"
          leftIcon={<PencilLine className="h-4 w-4" />}
          onClick={() => onUpdate(openRequest)}
          tooltip="Make the requested changes and resubmit"
        >
          Update request
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-md border border-[var(--warning)]/30 bg-[var(--warning-light)] p-3 text-sm text-[var(--warning-dark)]">
      <p className="font-medium">
        {ranOut
          ? 'Your verification has run out'
          : `Renew your verification before ${expiresAt ? formatDate(expiresAt) : 'it runs out'}`}
      </p>
      <p className="mt-1">
        {ranOut
          ? 'Send a renewal now to keep the badge: it stays on while we review it. Without one, it comes off in the next few days.'
          : `Send a renewal with current documents, the same way you verified. The badge stays on while we review it; without a renewal it comes off after ${expiresAt ? formatDate(expiresAt) : 'that date'}.`}
      </p>
      {showStart && (
        <Button
          size="sm"
          className="mt-2"
          leftIcon={<RefreshCw className="h-4 w-4" />}
          onClick={onStart}
          tooltip="Send a renewal request to keep the Verified badge"
        >
          Renew verification
        </Button>
      )}
    </div>
  );
}

function VerificationForm({
  form,
  summary,
  renewing,
  onDone,
}: {
  form: FormState;
  summary: VerificationSummary;
  /** A verified company renewing its badge (two-yearly) */
  renewing: boolean;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const existing = form.mode === 'resubmit' ? form.request : null;
  const existingData = existing?.data ?? {};
  const company = summary.company;

  const proof = company?.proof;
  const [type, setType] = useState<VerificationType>(
    existing?.type ??
      (!proof?.gstRequired && company?.accountType === 'INDIVIDUAL' ? 'IDENTITY' : 'GST'),
  );
  const [gstNumber, setGstNumber] = useState(
    text(existingData.gstNumber) || company?.gstNumber || '',
  );
  const [legalName, setLegalName] = useState(text(existingData.legalName));
  const [documentType, setDocumentType] = useState<IdDocumentType>(
    (text(existingData.documentType) as IdDocumentType) || 'PAN',
  );
  const [fullName, setFullName] = useState(text(existingData.fullName));
  const [notes, setNotes] = useState(text(existingData.notes));
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [gstError, setGstError] = useState<string | undefined>();
  // A company account's identity request: their role, and the company's papers
  const [role, setRole] = useState(text(existingData.role));
  const [companyPanFile, setCompanyPanFile] = useState<File | null>(null);
  const [registrationFile, setRegistrationFile] = useState<File | null>(null);
  const [letterFile, setLetterFile] = useState<File | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const gstLive = gstNumber.length === 15 ? (gstinProblem(gstNumber) ?? undefined) : undefined;
  const papersNeeded = type === 'IDENTITY' && Boolean(proof?.companyDocuments);
  // Unknown role: the letter may be needed (as the API decides)
  const letterNeeded = papersNeeded && (!role || NEEDS_AUTHORISATION.includes(role));
  const attached = new Set((existing?.documents ?? []).map((d) => d.kind));
  // Identity verifies the PAN on the profile: it has to be there and fit
  const panBlocked = type === 'IDENTITY' ? (proof?.identityPanProblem ?? null) : null;
  const clearFieldError = (field: string) =>
    setFieldErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });

  const submitMutation = useMutation({
    mutationFn: () => {
      const details: Record<string, unknown> =
        type === 'GST'
          ? { gstNumber, legalName: legalName.trim() || undefined }
          : {
              documentType,
              fullName: fullName.trim() || undefined,
              ...(papersNeeded ? { role } : {}),
            };
      if (notes.trim()) details.notes = notes.trim();
      const papers = papersNeeded
        ? {
            companyPan: companyPanFile ?? undefined,
            registrationDocument: registrationFile ?? undefined,
            authorisationLetter: letterFile ?? undefined,
          }
        : undefined;
      return existing
        ? verificationService.resubmitVerification(
            existing.id,
            details,
            documentFile || undefined,
            papers,
          )
        : verificationService.requestVerification(type, details, documentFile || undefined, papers);
    },
    onSuccess: () => {
      showToast.success(
        existing ? 'Request updated and sent back for review' : 'Verification request submitted',
      );
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.VERIFICATIONS.MINE });
      onDone();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      const fieldErrors = Array.isArray(error.details)
        ? (error.details as Array<{ field?: string; message?: string }>)
        : [];
      const gstField = fieldErrors.find((d) => d.field === 'gstNumber');
      if (gstField?.message) setGstError(gstField.message);
      // The role and the files: shown under their fields
      const shown: Record<string, string> = {};
      for (const d of fieldErrors) {
        if (d.field && d.message && d.field !== 'gstNumber') shown[d.field] = d.message;
      }
      if (Object.keys(shown).length > 0) setFieldErrors(shown);
      showToast.error(error.message || 'Failed to submit verification request');
    },
  });

  const handleSubmit = () => {
    if (type === 'GST') {
      const problem = gstinProblem(gstNumber);
      if (problem) {
        setGstError(problem);
        showToast.error(problem);
        return;
      }
    }
    if (panBlocked) {
      showToast.error(panBlocked);
      return;
    }
    if (!existing && !documentFile) {
      const message =
        type === 'GST'
          ? 'Attach your GST registration certificate'
          : 'Attach a government-issued photo ID';
      setFieldErrors({ document: message });
      showToast.error(message);
      return;
    }
    if (papersNeeded) {
      const problems: Record<string, string> = {};
      if (!role) problems.role = 'Choose your role at the company';
      if (!companyPanFile && !attached.has('COMPANY_PAN')) {
        problems.companyPan = "Attach the company's PAN card";
      }
      if (!registrationFile && !attached.has('REGISTRATION_CERTIFICATE')) {
        problems.registrationDocument =
          "Attach the company's certificate of incorporation or registration";
      }
      if (letterNeeded && role && !letterFile && !attached.has('AUTHORISATION_LETTER')) {
        problems.authorisationLetter = 'Attach the letter authorising you to act for the company';
      }
      const first = Object.values(problems)[0];
      if (first) {
        setFieldErrors(problems);
        showToast.error(first);
        return;
      }
    }
    // All the files together, as the API allows (the web proxies stop at 20 MB)
    const total = [
      documentFile,
      ...(papersNeeded ? [companyPanFile, registrationFile, letterFile] : []),
    ]
      .filter((f): f is File => Boolean(f))
      .reduce((sum, f) => sum + f.size, 0);
    if (total > MAX_TOTAL_BYTES) {
      const message = `Your documents add up to ${(total / 1024 / 1024).toFixed(1)} MB; together they can be at most ${MAX_TOTAL_BYTES / 1024 / 1024} MB. Use smaller files (a scan at 150 to 200 dpi is enough).`;
      setFieldErrors({ documents: message });
      showToast.error(message);
      return;
    }
    submitMutation.mutate();
  };

  return (
    <Card>
      <h2 className="mb-1 text-lg font-semibold text-[var(--text)]">
        {existing
          ? 'Update your verification request'
          : renewing
            ? 'Renew your verification'
            : 'Verify your company'}
      </h2>
      {renewing && !existing && (
        <p className="text-sm text-[var(--text-muted)]">
          Send current documents, the same way you verified. Your Verified badge stays on while we
          review the renewal, and its approval starts a new two years.
        </p>
      )}
      {existing?.adminComments && (
        <p className="mb-4 rounded-md bg-[var(--bg-secondary)] p-2.5 text-sm whitespace-pre-line text-[var(--text-secondary)]">
          <span className="font-medium">What our team asked for: </span>
          {existing.adminComments}
        </p>
      )}
      <div className="mt-4 space-y-4">
        {existing ? (
          <p className="text-sm text-[var(--text-muted)]">
            {VERIFICATION_TYPE_LABELS[existing.type]}
          </p>
        ) : (
          <>
            {proof?.gstRequired && (
              <p className="text-sm text-[var(--text-muted)]">
                Your company profile has a GSTIN, so your company is verified with GST: the GST
                certificate proves the business itself.
              </p>
            )}
            <RadioGroup
              name="verification-type"
              options={typeOptionsFor(company).filter((o) =>
                summary.allowedTypes.includes(o.value as VerificationType),
              )}
              value={type}
              onChange={(val) => {
                setType(val as VerificationType);
                setDocumentFile(null);
                setCompanyPanFile(null);
                setRegistrationFile(null);
                setLetterFile(null);
                setFieldErrors({});
              }}
            />
          </>
        )}

        {existing?.type === 'IDENTITY' && proof?.gstRequired && (
          <p className="flex items-start gap-1.5 rounded-md border border-[var(--warning)]/30 bg-[var(--warning-light)] p-2.5 text-sm text-[var(--warning-dark)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            Your company profile now has a GSTIN, so your company is verified with GST rather than
            identity. Our team will close this request when they see your update, and you can then
            ask for GST verification.
          </p>
        )}

        {panBlocked && (
          <div className="flex items-start gap-2 rounded-md border border-[var(--warning)]/30 bg-[var(--warning-light)] p-3 text-sm text-[var(--warning-dark)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p>{panBlocked} Identity verification checks the PAN on your company profile.</p>
              <Link
                href="/employer/profile?section=legal"
                className="mt-1 inline-block font-medium underline underline-offset-2"
              >
                Update your company profile
              </Link>
            </div>
          </div>
        )}

        {type === 'GST' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <GstinInput
              value={gstNumber}
              onChange={(v) => {
                setGstNumber(v);
                setGstError(undefined);
              }}
              error={gstError ?? gstLive}
              required
            />
            <Input
              label="Legal name on the certificate (optional)"
              placeholder="e.g. Acme Technologies Private Limited"
              value={legalName}
              maxLength={200}
              onChange={(e) => setLegalName(e.target.value)}
            />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Document"
              options={ID_DOCUMENT_OPTIONS}
              value={documentType}
              onChange={(val) => setDocumentType(val as IdDocumentType)}
            />
            <Input
              label="Name as on the document (optional)"
              value={fullName}
              maxLength={200}
              onChange={(e) => setFullName(e.target.value)}
            />
            {documentType === 'AADHAAR' && <MaskedAadhaarNote className="sm:col-span-2" />}
          </div>
        )}

        <FileUpload
          label={
            existing
              ? papersNeeded
                ? 'New photo ID (optional if it was fine)'
                : 'New document (optional if the details above were the problem)'
              : type === 'GST'
                ? 'GST registration certificate'
                : papersNeeded
                  ? 'Your photo ID'
                  : 'Photo ID'
          }
          accept={DOCUMENT_ACCEPT}
          maxSize={FILE_LIMITS.RESUME_MAX_SIZE}
          onDrop={(files) => {
            setDocumentFile(files[0] || null);
            clearFieldError('document');
          }}
          files={documentFile ? [documentFile] : []}
          onRemove={() => setDocumentFile(null)}
          error={fieldErrors.document}
        />

        {papersNeeded && (
          <div className="space-y-4 rounded-lg border border-[var(--border)] p-4">
            <div>
              <p className="text-sm font-semibold text-[var(--text)]">The company</p>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Identity verification for a company proves the company as well as you, the same way
                as claiming a company page.
              </p>
            </div>
            <Select
              label="Your role at the company"
              required
              placeholder="Choose your role"
              options={ROLE_OPTIONS}
              value={role}
              error={fieldErrors.role}
              onChange={(val) => {
                setRole(val);
                clearFieldError('role');
                clearFieldError('authorisationLetter');
              }}
            />
            <div>
              <FileUpload
                label={
                  attached.has('COMPANY_PAN')
                    ? 'New company PAN card (optional if it was fine)'
                    : "The company's PAN card"
                }
                accept={DOCUMENT_ACCEPT}
                maxSize={FILE_LIMITS.RESUME_MAX_SIZE}
                onDrop={(files) => {
                  setCompanyPanFile(files[0] || null);
                  clearFieldError('companyPan');
                  clearFieldError('documents');
                }}
                files={companyPanFile ? [companyPanFile] : []}
                onRemove={() => setCompanyPanFile(null)}
                error={fieldErrors.companyPan}
              />
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                The PAN on your company profile, on the company&apos;s card (the proprietor&apos;s,
                for a sole proprietorship).
              </p>
            </div>
            <div>
              <FileUpload
                label={
                  attached.has('REGISTRATION_CERTIFICATE')
                    ? 'New certificate of incorporation or registration (optional if it was fine)'
                    : 'Certificate of incorporation or registration'
                }
                accept={DOCUMENT_ACCEPT}
                maxSize={FILE_LIMITS.RESUME_MAX_SIZE}
                onDrop={(files) => {
                  setRegistrationFile(files[0] || null);
                  clearFieldError('registrationDocument');
                }}
                files={registrationFile ? [registrationFile] : []}
                onRemove={() => setRegistrationFile(null)}
                error={fieldErrors.registrationDocument}
              />
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                The MCA certificate of incorporation, an LLP certificate, a partnership deed, or a
                Udyam or shop and establishment registration.
              </p>
            </div>
            {(letterNeeded || attached.has('AUTHORISATION_LETTER')) && (
              <div>
                <FileUpload
                  label={
                    attached.has('AUTHORISATION_LETTER')
                      ? 'New authorisation letter (optional if it was fine)'
                      : 'Authorisation letter'
                  }
                  accept={DOCUMENT_ACCEPT}
                  maxSize={FILE_LIMITS.RESUME_MAX_SIZE}
                  onDrop={(files) => {
                    setLetterFile(files[0] || null);
                    clearFieldError('authorisationLetter');
                  }}
                  files={letterFile ? [letterFile] : []}
                  onRemove={() => setLetterFile(null)}
                  error={fieldErrors.authorisationLetter}
                />
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  On company letterhead, signed by a director, partner or the owner, naming you and
                  saying you may act for the company on Hire Adda. Not needed if you are its
                  founder, owner, director or partner.
                </p>
              </div>
            )}
          </div>
        )}

        <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            PDF, JPG, PNG or WebP, up to 5 MB each{papersNeeded ? ' and 15 MB in all' : ''}. Your
            documents are stored privately and only our verification team can open them.{' '}
            {RETENTION_SENTENCE}
          </span>
        </p>
        {fieldErrors.documents && (
          <p className="text-xs text-[var(--error)]" role="alert">
            {fieldErrors.documents}
          </p>
        )}

        <Textarea
          label="Anything our reviewers should know (optional)"
          value={notes}
          maxLength={1000}
          rows={2}
          onChange={(e) => setNotes(e.target.value)}
        />

        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onDone} tooltip="Cancel verification request">
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            isLoading={submitMutation.isPending}
            leftIcon={<Upload className="h-4 w-4" />}
            tooltip="Submit verification request for review"
          >
            {existing ? 'Resubmit' : 'Submit'}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function RequestRow({
  request: v,
  canUpdate,
  onUpdate,
}: {
  request: VerificationRequest;
  /** False once the company is verified (a company claim, say): nothing left to update */
  canUpdate: boolean;
  onUpdate: (request: VerificationRequest) => void;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const status = displayStatus(v);
  const meta = STATUS_META[status];
  const StatusIcon = STATUS_ICON[status];
  const TypeIcon = v.type === 'IDENTITY' ? Fingerprint : FileText;
  const documentLabel = ID_DOCUMENT_OPTIONS.find(
    (o) => o.value === text(v.data?.documentType),
  )?.label;

  return (
    <div className="py-4 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 rounded-lg bg-[var(--bg-secondary)] p-2">
            <TypeIcon className="h-5 w-5 text-[var(--text-secondary)]" />
          </div>
          <div className="min-w-0">
            <p className="font-medium text-[var(--text)]">{VERIFICATION_TYPE_LABELS[v.type]}</p>
            {v.type === 'GST' && text(v.data?.gstNumber) && (
              <p className="text-sm text-[var(--text-muted)]">GSTIN: {text(v.data?.gstNumber)}</p>
            )}
            {v.type === 'IDENTITY' && documentLabel && (
              <p className="text-sm text-[var(--text-muted)]">{documentLabel}</p>
            )}
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Submitted {formatDate(v.createdAt)}
              {v.resubmittedAt ? ` · updated ${formatDate(v.resubmittedAt)}` : ''}
              {v.reviewedAt ? ` · reviewed ${formatDate(v.reviewedAt)}` : ''}
            </p>
            {v.status === 'PENDING' && v.slaDeadline && (
              <p className="text-xs text-[var(--text-muted)]">
                Expected decision by {formatDate(v.slaDeadline, 'MMM dd, yyyy, h:mm a')}
              </p>
            )}
            {v.type === 'EMPLOYMENT' && (
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                Employment verification is for candidates and does not verify a company. Use GST or
                identity verification instead.
              </p>
            )}
            {v.adminComments && status !== 'REQUESTED_CHANGES' && (
              <p className="mt-2 rounded-md bg-[var(--bg-secondary)] p-2 text-sm whitespace-pre-line text-[var(--text-secondary)]">
                <span className="font-medium">Reviewer: </span>
                {v.adminComments}
              </p>
            )}
            {status === 'REVOKED' && v.revocationReason && (
              <p className="mt-2 rounded-md bg-[var(--bg-secondary)] p-2 text-sm whitespace-pre-line text-[var(--text-secondary)]">
                <span className="font-medium">
                  Revoked{v.revokedAt ? ` on ${formatDate(v.revokedAt)}` : ''}:{' '}
                </span>
                {v.revocationReason}
              </p>
            )}
            {v.documentsPurgedAt && (
              <p className="mt-2 flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Its files were deleted on {formatDate(v.documentsPurgedAt)}: we keep verification
                files only while they&apos;re needed. The request and its history stay.
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {v.status === 'REQUESTED_CHANGES' && canUpdate && (
                <Button
                  size="sm"
                  leftIcon={<PencilLine className="h-3.5 w-3.5" />}
                  onClick={() => onUpdate(v)}
                  tooltip="Make the requested changes and resubmit"
                >
                  Update request
                </Button>
              )}
              {v.hasDocument && (
                <VerificationDocumentButton
                  requestId={v.id}
                  label={(v.documents?.length ?? 0) > 0 ? 'Photo ID' : 'View document'}
                />
              )}
              {/* A company's papers on an identity request (gone once deleted) */}
              {(v.documents ?? [])
                .filter((d) => d.available !== false)
                .map((d) => (
                  <VerificationDocumentButton
                    key={d.kind}
                    requestId={v.id}
                    kind={d.kind}
                    label={COMPANY_DOCUMENT_LABEL[d.kind]}
                  />
                ))}
              {(v.events?.length ?? 0) > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<History className="h-3.5 w-3.5" />}
                  onClick={() => setShowHistory((s) => !s)}
                  tooltip="Show what happened to this request"
                >
                  {showHistory ? 'Hide history' : 'History'}
                </Button>
              )}
            </div>
            {showHistory && v.events && (
              <div className="mt-3">
                <VerificationTimeline events={v.events} />
              </div>
            )}
          </div>
        </div>
        <Badge variant={meta.variant} size="sm">
          <StatusIcon className="mr-1 h-3 w-3" />
          {meta.label}
        </Badge>
      </div>
    </div>
  );
}
