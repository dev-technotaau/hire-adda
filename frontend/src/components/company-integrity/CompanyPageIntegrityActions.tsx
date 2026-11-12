'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import ReportCompanyButton from '@/components/company-integrity/ReportCompanyButton';
import { INTEGRITY_STATUS_KEY } from '@/components/company-integrity/IntegrityBanner';
import { ROUTES } from '@/constants/routes';
import { companyIdentityService } from '@/services/company-integrity.service';
import { useAuthStore } from '@/store/auth.store';
import { useTeamContext } from '@/hooks/use-team-context';
import type { ApiError } from '@/types/api';

/**
 * Company integrity on a company's public page: "Report this company" for
 * anyone but its owner, and "Work here? Ask to join" for an employer whose
 * account has no company or team of its own yet (instead of creating a
 * second profile for the same company).
 */
export default function CompanyPageIntegrityActions({
  companyId,
  companyName,
  companyOwnerUserId,
  viewAs,
}: {
  companyId: string;
  companyName: string;
  companyOwnerUserId: string | null;
  /** Render it as a candidate sees it: the employer's own "Preview as candidate" */
  viewAs?: 'candidate';
}) {
  const user = useAuthStore((s) => s.user);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isEmployer = user?.role === 'EMPLOYER';
  const asCandidate = viewAs === 'candidate';
  const { data: status } = useQuery({
    queryKey: INTEGRITY_STATUS_KEY,
    queryFn: () => companyIdentityService.me(),
    enabled: isHydrated && isEmployer && !asCandidate,
    staleTime: 60_000,
    retry: false,
  });
  const [joining, setJoining] = useState(false);
  // Already on a team (even suspended, or waiting for a seat): one company per account
  const team = useTeamContext();

  // A candidate sees only "Report this company"
  if (asCandidate) {
    return (
      <div className="mt-2 flex flex-col items-center gap-2 sm:items-end">
        <ReportCompanyButton companyId={companyId} companyName={companyName} />
      </div>
    );
  }
  if (!isHydrated) return null;
  const isOwner = Boolean(user && companyOwnerUserId && user.id === companyOwnerUserId);
  const canAskToJoin =
    isEmployer &&
    Boolean(companyOwnerUserId) &&
    !isOwner &&
    Boolean(status) &&
    !status?.company &&
    !status?.membership &&
    !team.inCompany &&
    !status?.joinRequests.some((r) => r.status === 'PENDING');

  return (
    <div className="mt-2 flex flex-col items-center gap-2 sm:items-end">
      {canAskToJoin && (
        <Button
          size="sm"
          variant="outline"
          leftIcon={<Users className="h-4 w-4" />}
          onClick={() => setJoining(true)}
        >
          Work here? Ask to join
        </Button>
      )}
      {/* Not on your own company's page (its owner or its team) */}
      {!isOwner && team.context?.company.id !== companyId && (
        <ReportCompanyButton companyId={companyId} companyName={companyName} />
      )}
      {joining && (
        <JoinModal
          companyId={companyId}
          companyName={companyName}
          onClose={() => setJoining(false)}
        />
      )}
    </div>
  );
}

function JoinModal({
  companyId,
  companyName,
  onClose,
}: {
  companyId: string;
  companyName: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const [message, setMessage] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await companyIdentityService.requestToJoin(
        companyId,
        message.trim() || undefined,
        title.trim() || undefined,
      );
      showToast.success(`Request sent to ${companyName}`);
      await qc.invalidateQueries({ queryKey: ['company-identity'] });
      router.push(ROUTES.EMPLOYER.JOIN_REQUEST);
    } catch (err) {
      showToast.error((err as ApiError).message || 'The request could not be sent');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Ask to join ${companyName}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy} onClick={submit}>
            Send request
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-sm text-[var(--text-secondary)]">
        <p>
          {companyName}&apos;s owner and admins get your request. Once they approve it, you hire
          from your own account as part of their team.
        </p>
        <Input
          label="Your job title there (optional)"
          placeholder="e.g. HR Manager"
          value={title}
          maxLength={80}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Textarea
          label="Message (optional)"
          placeholder="e.g. I joined the HR team in the Pune office"
          value={message}
          maxLength={500}
          showCount
          rows={3}
          onChange={(e) => setMessage(e.target.value)}
        />
      </div>
    </Modal>
  );
}
