'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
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
import VerificationDocumentButton from '@/components/verification/VerificationDocumentButton';
import VerificationTimeline from '@/components/verification/VerificationTimeline';
import { verificationService } from '@/services/verification.service';
import { QUERY_KEYS, FILE_LIMITS } from '@/constants/config';
import { formatDate } from '@/lib/utils';
import { ID_DOCUMENT_OPTIONS, displayStatus, isOpen, type DisplayStatus } from '@/lib/verification';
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
      'Verify your identity with a government-issued ID such as Aadhaar card, PAN card, passport, or driving license.',
    documents: 'Accepted: Aadhaar, PAN, Passport, Driving License (PDF, JPG, PNG, WebP)',
    icon: Fingerprint,
  },
  EMPLOYMENT: {
    description:
      'Verify your employment history with an offer letter, experience letter, or payslip from your employer.',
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

export default function CandidateVerificationPage() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  /** The request being updated after "changes requested"; null for a new one */
  const [updating, setUpdating] = useState<VerificationRequest | null>(null);
  const [selectedType, setSelectedType] = useState<VerificationType>('IDENTITY');
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [documentType, setDocumentType] = useState<IdDocumentType>('AADHAAR');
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

  const verifications = data?.data || [];

  const resetForm = () => {
    setShowForm(false);
    setUpdating(null);
    setDocumentFile(null);
    setEmployment({ companyName: '', designation: '', startDate: '', endDate: '', hrEmail: '' });
  };

  const details = (): Record<string, unknown> =>
    selectedType === 'IDENTITY'
      ? { documentType }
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
  const blocked = !updating && hasOpenOfType(selectedType);

  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Document Verification</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Submit identity and employment documents for verification by our team.
            </p>
          </div>
          {!showForm && (
            <Button
              onClick={() => setShowForm(true)}
              leftIcon={<ShieldCheck className="h-4 w-4" />}
              tooltip="Submit a new verification request"
            >
              New Request
            </Button>
          )}
        </div>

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

              {blocked && (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--warning)]/30 bg-[var(--warning-light)] p-3">
                  <Clock className="h-4 w-4 text-[var(--warning)]" />
                  <p className="text-sm text-[var(--warning)]">
                    You already have an open {getTypeLabel(selectedType).toLowerCase()} request.
                  </p>
                </div>
              )}

              {selectedType === 'IDENTITY' ? (
                <Select
                  label="ID you are uploading"
                  options={ID_DOCUMENT_OPTIONS}
                  value={documentType}
                  onChange={(val) => setDocumentType(val as IdDocumentType)}
                />
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Company (optional)"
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
                Up to 5 MB. Your document is stored privately and only our verification team can
                open it.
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
                  onClick={() => setShowForm(true)}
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
