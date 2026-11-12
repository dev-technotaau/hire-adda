'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  ShieldCheck,
  Upload,
  Clock,
  CheckCircle,
  XCircle,
  AlertCircle,
  FileText,
  Fingerprint,
  Briefcase,
  History,
  Lock,
  PencilLine,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import FileUpload from '@/components/ui/FileUpload';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import { showToast } from '@/components/ui/Toast';
import MaskedAadhaarNote from '@/components/verification/MaskedAadhaarNote';
import VerificationDocumentButton from '@/components/verification/VerificationDocumentButton';
import VerificationTimeline from '@/components/verification/VerificationTimeline';
import { verificationService } from '@/services/verification.service';
import { useCandidateBadge } from '@/hooks/use-candidate-badge';
import { useAuthStore } from '@/store/auth.store';
import { QUERY_KEYS, FILE_LIMITS } from '@/constants/config';
import { formatDate } from '@/lib/utils';
import {
  ID_DOCUMENT_OPTIONS,
  RETENTION_SENTENCE,
  displayStatus,
  isOpen,
  type DisplayStatus,
} from '@/lib/verification';
import type { IdDocumentType, VerificationRequest, VerificationType } from '@/types/verification';
import type { ApiError } from '@/types/api';

type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral';

const typeOptions = [
  { value: 'IDENTITY', label: 'Identity Verification' },
  { value: 'EMPLOYMENT', label: 'Employment Verification' },
];

const typeDescriptions: Record<
  string,
  { description: string; documents: string; icon: typeof Fingerprint }
> = {
  IDENTITY: {
    description:
      'Verify your identity with a government-issued ID such as a masked Aadhaar card, PAN card, passport, or driving licence. Once approved, employers see “ID verified” on your profile, and with Candidate Premium, the Verified badge.',
    documents:
      'Accepted: masked Aadhaar, PAN, Passport, Driving Licence, Voter ID (PDF, JPG, PNG, WebP)',
    icon: Fingerprint,
  },
  EMPLOYMENT: {
    description:
      'Verify your employment history with an offer letter, experience letter, or payslip from your employer. Once approved, employers see this job marked as verified on your profile.',
    documents: 'Accepted: Offer Letter, Experience Letter, Payslip (PDF, JPG, PNG, WebP)',
    icon: Briefcase,
  },
};

const statusConfig: Record<
  DisplayStatus,
  { label: string; variant: BadgeVariant; icon: typeof CheckCircle }
> = {
  PENDING: { label: 'Pending Review', variant: 'warning', icon: Clock },
  APPROVED: { label: 'Verified', variant: 'success', icon: CheckCircle },
  REJECTED: { label: 'Rejected', variant: 'error', icon: XCircle },
  REQUESTED_CHANGES: { label: 'Changes Requested', variant: 'info', icon: AlertCircle },
  REVOKED: { label: 'Revoked', variant: 'neutral', icon: XCircle },
};

const DOCUMENT_ACCEPT = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Employment checks with our team at once, one per company (the API's limit). */
const MAX_OPEN_EMPLOYMENT_CHECKS = 3;

export default function CandidateVerificationPage() {
  const queryClient = useQueryClient();
  // From a "verify your ID" prompt (?start=IDENTITY): open on the identity
  // form (the type the form starts with)
  const search = useSearchParams();
  const [showForm, setShowForm] = useState(() => search?.get('start') === 'IDENTITY');
  /** The request being updated after "changes requested"; null for a new one */
  const [updating, setUpdating] = useState<VerificationRequest | null>(null);
  const [selectedType, setSelectedType] = useState<VerificationType>('IDENTITY');
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [documentType, setDocumentType] = useState<IdDocumentType>('AADHAAR');
  /** The name as printed on the ID (reviewers compare it with the account's) */
  const [fullName, setFullName] = useState('');
  const [employment, setEmployment] = useState({
    companyName: '',
    designation: '',
    startDate: '',
    endDate: '',
    hrEmail: '',
  });

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.VERIFICATIONS.MINE,
    queryFn: () => verificationService.getMyVerifications(),
  });
  // Candidate Premium's Verified badge waits on the ID check (lib/candidate-badge.ts)
  const badge = useCandidateBadge();
  const user = useAuthStore((s) => s.user);

  const verifications = data?.data || [];

  const resetForm = () => {
    setShowForm(false);
    setUpdating(null);
    setDocumentFile(null);
    setFullName('');
    setEmployment({ companyName: '', designation: '', startDate: '', endDate: '', hrEmail: '' });
  };

  const details = (): Record<string, unknown> =>
    selectedType === 'IDENTITY'
      ? { documentType, ...(fullName.trim() ? { fullName: fullName.trim() } : {}) }
      : Object.fromEntries(Object.entries(employment).filter(([, v]) => v.trim()));

  const submitMutation = useMutation({
    mutationFn: () =>
      updating
        ? verificationService.resubmitVerification(
            updating.id,
            details(),
            documentFile || undefined,
          )
        : verificationService.requestVerification(
            selectedType,
            details(),
            documentFile || undefined,
          ),
    onSuccess: () => {
      showToast.success(
        updating
          ? 'Request updated and sent back for review'
          : 'Verification request submitted successfully',
      );
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.VERIFICATIONS.MINE });
      resetForm();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to submit verification request');
    },
  });

  const handleSubmit = () => {
    // An employment check proves a job at a company, which employers then see
    if (selectedType === 'EMPLOYMENT' && !employment.companyName.trim()) {
      showToast.error('Name the company you worked at');
      return;
    }
    if (!documentFile && (!updating || selectedType === 'IDENTITY')) {
      showToast.error('Please upload a supporting document');
      return;
    }
    submitMutation.mutate();
  };

  const startUpdate = (v: VerificationRequest) => {
    setUpdating(v);
    setSelectedType(v.type);
    setDocumentFile(null);
    setDocumentType((text(v.data?.documentType) as IdDocumentType) || 'AADHAAR');
    setFullName(text(v.data?.fullName));
    setEmployment({
      companyName: text(v.data?.companyName),
      designation: text(v.data?.designation),
      startDate: text(v.data?.startDate),
      endDate: text(v.data?.endDate),
      hrEmail: text(v.data?.hrEmail),
    });
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const hasOpenOfType = (type: string) =>
    verifications.some((v: VerificationRequest) => v.type === type && isOpen(v));

  const getTypeIcon = (type: VerificationType) => {
    const config = typeDescriptions[type];
    return config ? config.icon : FileText;
  };

  const getTypeLabel = (type: VerificationType) =>
    typeOptions.find((o) => o.value === type)?.label || type;

  const typeInfo = typeDescriptions[selectedType];
  // A verified ID stands until revoked; jobs are checked up to three at once
  const idVerified = verifications.some(
    (v: VerificationRequest) => v.type === 'IDENTITY' && v.status === 'APPROVED' && !v.revokedAt,
  );
  const openEmployment = verifications.filter(
    (v: VerificationRequest) => v.type === 'EMPLOYMENT' && isOpen(v),
  ).length;
  const blockedReason = updating
    ? null
    : selectedType === 'IDENTITY'
      ? idVerified
        ? 'Your ID is already verified.'
        : hasOpenOfType('IDENTITY')
          ? 'You already have an open identity verification request.'
          : null
      : openEmployment >= MAX_OPEN_EMPLOYMENT_CHECKS
        ? `You have ${openEmployment} employment checks with our team already. Add another once one of them is decided.`
        : null;
  const blocked = Boolean(blockedReason);
  const accountName = [user?.firstName, user?.lastName].filter(Boolean).join(' ');

  /** A new request: on a job when the ID is already verified, else on the ID */
  const openNewRequest = () => {
    setSelectedType(idVerified ? 'EMPLOYMENT' : 'IDENTITY');
    setShowForm(true);
  };

  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Document Verification</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Verifying is free. Once our team approves a check, employers see it on your profile:
              “ID verified”, and each job whose employment we verified. With Candidate Premium, a
              verified ID also shows the Verified badge.
            </p>
          </div>
          {!showForm && (
            <Button
              onClick={openNewRequest}
              leftIcon={<ShieldCheck className="h-4 w-4" />}
              tooltip="Submit a new verification request"
            >
              New Request
            </Button>
          )}
        </div>

        {/* On Candidate Premium: where the Verified badge stands */}
        {badge.premium && !badge.isLoading && (
          <p className="flex items-start gap-2 rounded-lg border border-[var(--primary)]/30 bg-[var(--primary)]/5 p-3 text-sm text-[var(--text-secondary)]">
            <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
            {badge.showsBadge
              ? 'Your ID is verified, so your Verified badge is showing to employers.'
              : badge.idCheck === 'in_review'
                ? 'Candidate Premium is active: your Verified badge shows as soon as our team approves your ID check.'
                : badge.idCheck === 'changes_requested'
                  ? 'Candidate Premium is active: update your ID check below, and your Verified badge shows once it is approved.'
                  : 'Candidate Premium is active: verify your ID, and your Verified badge shows once it is approved.'}
          </p>
        )}

        {/* Request Form */}
        {showForm && (
          <Card>
            <h2 className="mb-4 text-lg font-semibold text-[var(--text)]">
              {updating ? 'Update Verification Request' : 'Submit Verification Request'}
            </h2>
            <div className="space-y-4">
              {updating?.adminComments && (
                <p className="rounded-md bg-[var(--bg-secondary)] p-2.5 text-sm whitespace-pre-line text-[var(--text-secondary)]">
                  <span className="font-medium">What our team asked for: </span>
                  {updating.adminComments}
                </p>
              )}
              {!updating && (
                <Select
                  label="Document Type"
                  options={typeOptions}
                  value={selectedType}
                  onChange={(val) => {
                    setSelectedType(val as VerificationType);
                    setDocumentFile(null);
                  }}
                />
              )}

              {/* Type-specific info */}
              {typeInfo && (
                <div className="flex items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
                  <typeInfo.icon className="text-primary mt-0.5 h-5 w-5 shrink-0" />
                  <div>
                    <p className="text-sm text-[var(--text-secondary)]">{typeInfo.description}</p>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">{typeInfo.documents}</p>
                  </div>
                </div>
              )}

              {blockedReason && (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--warning)]/30 bg-[var(--warning-light)] p-3">
                  <Clock className="h-4 w-4 shrink-0 text-[var(--warning)]" />
                  <p className="text-sm text-[var(--warning-dark)]">{blockedReason}</p>
                </div>
              )}

              {selectedType === 'IDENTITY' ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Select
                      label="ID you are uploading"
                      options={ID_DOCUMENT_OPTIONS}
                      value={documentType}
                      onChange={(val) => setDocumentType(val as IdDocumentType)}
                    />
                    <Input
                      label="Name as on the ID (optional)"
                      value={fullName}
                      maxLength={200}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                  {/* The ID proves the account's name, which employers see */}
                  {accountName && (
                    <p className="text-xs text-[var(--text-muted)]">
                      The ID must show the name on your account,{' '}
                      <strong className="text-[var(--text)]">{accountName}</strong>. Employers see
                      &ldquo;ID verified&rdquo; beside it, and changing your name later removes it
                      until you verify again.
                    </p>
                  )}
                  {documentType === 'AADHAAR' && <MaskedAadhaarNote />}
                </>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Company"
                    required
                    value={employment.companyName}
                    maxLength={200}
                    onChange={(e) => setEmployment((f) => ({ ...f, companyName: e.target.value }))}
                  />
                  <Input
                    label="Your designation (optional)"
                    value={employment.designation}
                    maxLength={200}
                    onChange={(e) => setEmployment((f) => ({ ...f, designation: e.target.value }))}
                  />
                  <Input
                    label="From (optional)"
                    placeholder="e.g. Jan 2022"
                    value={employment.startDate}
                    maxLength={20}
                    onChange={(e) => setEmployment((f) => ({ ...f, startDate: e.target.value }))}
                  />
                  <Input
                    label="To (optional)"
                    placeholder="e.g. Mar 2025"
                    value={employment.endDate}
                    maxLength={20}
                    onChange={(e) => setEmployment((f) => ({ ...f, endDate: e.target.value }))}
                  />
                  <Input
                    label="HR email at that company (optional)"
                    type="email"
                    placeholder="hr@company.com"
                    value={employment.hrEmail}
                    maxLength={200}
                    onChange={(e) => setEmployment((f) => ({ ...f, hrEmail: e.target.value }))}
                  />
                </div>
              )}

              <FileUpload
                label={updating ? 'New document' : 'Upload Document'}
                accept={DOCUMENT_ACCEPT}
                maxSize={FILE_LIMITS.RESUME_MAX_SIZE}
                onDrop={(files) => setDocumentFile(files[0] || null)}
                files={documentFile ? [documentFile] : []}
                onRemove={() => setDocumentFile(null)}
              />
              <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Up to 5 MB. Your document is stored privately and only our verification team can
                  open it. {RETENTION_SENTENCE}
                </span>
              </p>

              <div className="flex justify-end gap-3">
                <Button variant="outline" onClick={resetForm} tooltip="Cancel verification request">
                  Cancel
                </Button>
                <Button
                  onClick={handleSubmit}
                  isLoading={submitMutation.isPending}
                  disabled={blocked}
                  leftIcon={<Upload className="h-4 w-4" />}
                  tooltip="Submit verification request"
                >
                  {updating ? 'Resubmit' : 'Submit'}
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* Verification Requests List */}
        <Card>
          <h2 className="mb-4 text-lg font-semibold text-[var(--text)]">
            Your Verification Requests
          </h2>
          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} variant="rect" height={80} />
              ))}
            </div>
          ) : verifications.length > 0 ? (
            <div className="divide-y divide-[var(--border)]">
              {verifications.map((v: VerificationRequest) => (
                <CandidateRequestRow
                  key={v.id}
                  request={v}
                  label={getTypeLabel(v.type)}
                  TypeIcon={getTypeIcon(v.type)}
                  onUpdate={startUpdate}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={ShieldCheck}
              title="No verification requests"
              description="Submit your identity or employment documents for verification."
              action={
                <Button
                  onClick={openNewRequest}
                  size="sm"
                  tooltip="Submit a new verification request"
                >
                  Submit Request
                </Button>
              }
            />
          )}
        </Card>
      </div>
    </DashboardLayout>
  );
}

function CandidateRequestRow({
  request: v,
  label,
  TypeIcon,
  onUpdate,
}: {
  request: VerificationRequest;
  label: string;
  TypeIcon: typeof FileText;
  onUpdate: (v: VerificationRequest) => void;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const status = displayStatus(v);
  const config = statusConfig[status];
  const StatusIcon = config.icon;
  return (
    <div className="flex items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 rounded-lg bg-[var(--bg-secondary)] p-2">
          <TypeIcon className="h-5 w-5 text-[var(--text-secondary)]" />
        </div>
        <div className="min-w-0">
          <p className="font-medium text-[var(--text)]">{label}</p>
          {v.type === 'EMPLOYMENT' && text(v.data?.companyName) && (
            <p className="text-sm text-[var(--text-muted)]">{text(v.data?.companyName)}</p>
          )}
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Submitted {formatDate(v.createdAt)}
            {v.resubmittedAt ? ` · updated ${formatDate(v.resubmittedAt)}` : ''}
          </p>
          {v.reviewedAt && (
            <p className="text-xs text-[var(--text-muted)]">Reviewed {formatDate(v.reviewedAt)}</p>
          )}
          {v.status === 'PENDING' && v.slaDeadline && (
            <p className="text-xs text-[var(--text-muted)]">
              Expected decision by {formatDate(v.slaDeadline, 'MMM dd, yyyy, h:mm a')}
            </p>
          )}
          {v.adminComments && (
            <div className="mt-2 rounded-md bg-[var(--bg-secondary)] p-2.5 text-sm whitespace-pre-line text-[var(--text-secondary)]">
              <span className="font-medium">Reviewer feedback: </span>
              {v.adminComments}
            </div>
          )}
          {status === 'REVOKED' && v.revocationReason && (
            <div className="mt-2 rounded-md bg-[var(--bg-secondary)] p-2.5 text-sm whitespace-pre-line text-[var(--text-secondary)]">
              <span className="font-medium">Revoked: </span>
              {v.revocationReason}
            </div>
          )}
          {v.documentsPurgedAt && (
            <p className="mt-2 flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Its document was deleted on {formatDate(v.documentsPurgedAt)}: we keep verification
              files only while they&apos;re needed. The request and its history stay.
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {v.status === 'REQUESTED_CHANGES' && (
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
              <VerificationDocumentButton requestId={v.id} label="View uploaded document" />
            )}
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
      <Badge variant={config.variant} size="sm">
        <StatusIcon className="mr-1 h-3 w-3" />
        {config.label}
      </Badge>
    </div>
  );
}
