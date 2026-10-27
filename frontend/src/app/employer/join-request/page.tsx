'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Building2, Check, Clock, Mail, Search, UserPlus, X } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog, promptDialog } from '@/components/ui/dialog-service';
import RoleBadge from '@/components/team/RoleBadge';
import { teamService } from '@/services/team.service';
import { TEAM_CONTEXT_KEY } from '@/hooks/use-team-context';
import type { MyInvitation } from '@/types/team';
import { INTEGRITY_STATUS_KEY } from '@/components/company-integrity/IntegrityBanner';
import { ROUTES } from '@/constants/routes';
import { companyIdentityService } from '@/services/company-integrity.service';
import type { ApiError } from '@/types/api';
import type { JoinRequestStatus, MyJoinRequest } from '@/types/company-integrity';

/**
 * Joining a company that's already on Hire Adda: invitations companies sent
 * to this account's email (accept or decline here), the request to join
 * waiting for an answer, and what to do after a decline or expiry — ask
 * another company, or set up their own.
 */

const STATUS: Record<
  JoinRequestStatus,
  { label: string; variant: 'success' | 'warning' | 'neutral' | 'error' }
> = {
  PENDING: { label: 'Waiting for an answer', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'success' },
  DECLINED: { label: 'Declined', variant: 'error' },
  CANCELLED: { label: 'Withdrawn', variant: 'neutral' },
  EXPIRED: { label: 'Expired', variant: 'neutral' },
};

const fmt = (v: string | null) =>
  v
    ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
    : '—';

export default function JoinRequestPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: INTEGRITY_STATUS_KEY,
    queryFn: () => companyIdentityService.me(),
  });
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [answering, setAnswering] = useState<string | null>(null);
  const invitations = useQuery({
    queryKey: ['employer', 'team', 'my-invitations'],
    queryFn: () => teamService.myInvitations(),
  });

  const acceptInvitation = async (inv: MyInvitation) => {
    const ok = await confirmDialog({
      title: `Join ${inv.company.companyName}?`,
      message: `You'll work in its jobs, applicants and plan as ${inv.roleLabel}. One account works in one company at a time${pending ? ', so your waiting request to join is withdrawn' : ''}.`,
      confirmLabel: 'Accept and join',
    });
    if (!ok) return;
    setAnswering(inv.id);
    try {
      await teamService.acceptMyInvitation(inv.id);
      showToast.success(`You joined ${inv.company.companyName}`);
      await qc.invalidateQueries({ queryKey: TEAM_CONTEXT_KEY });
      window.location.assign(ROUTES.EMPLOYER.DASHBOARD);
    } catch (err) {
      showToast.error((err as ApiError).message || 'The invitation could not be accepted');
      setAnswering(null);
    }
  };

  const declineInvitation = async (inv: MyInvitation) => {
    const reason = await promptDialog({
      title: `Decline the invitation from ${inv.company.companyName}?`,
      label: 'Tell them why (optional)',
      placeholder: "e.g. I've joined another company",
      multiline: true,
      confirmLabel: 'Decline',
    });
    if (reason === null) return;
    setAnswering(inv.id);
    try {
      await teamService.declineMyInvitation(inv.id, reason.trim() || undefined);
      showToast.success('Invitation declined', 'The company was told.');
      await qc.invalidateQueries({ queryKey: ['employer', 'team', 'my-invitations'] });
    } catch (err) {
      showToast.error((err as ApiError).message || 'The invitation could not be declined');
    } finally {
      setAnswering(null);
    }
  };

  const cancel = async (r: MyJoinRequest) => {
    const ok = await confirmDialog({
      title: 'Withdraw your request',
      message: `${r.company.companyName} won't see your request any more.`,
      confirmLabel: 'Withdraw',
    });
    if (!ok) return;
    setCancelling(r.id);
    try {
      await companyIdentityService.cancelJoinRequest(r.id);
      showToast.success('Request withdrawn');
      await qc.invalidateQueries({ queryKey: ['company-identity'] });
    } catch (err) {
      showToast.error((err as ApiError).message || 'Something went wrong');
    } finally {
      setCancelling(null);
    }
  };

  const requests = data?.joinRequests ?? [];
  const pending = requests.find((r) => r.status === 'PENDING');
  const onTeam = data?.membership;

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="mx-auto max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Join your company on Hire Adda</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Your company already has a profile here, so you hire as part of its team instead of
            creating a second one.
          </p>
        </div>

        {!onTeam && (invitations.data?.length ?? 0) > 0 && (
          <section className="space-y-3" aria-labelledby="invitations-heading">
            <h2 id="invitations-heading" className="text-sm font-semibold text-[var(--text)]">
              Invitations for you
            </h2>
            {invitations.data!.map((inv) => (
              <div
                key={inv.id}
                className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--bg-secondary)]">
                    {inv.company.logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={inv.company.logo} alt="" className="h-full w-full object-contain" />
                    ) : (
                      <Building2 className="h-5 w-5 text-[var(--text-muted)]" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--text)]">
                        {inv.company.companyName}
                      </span>
                      {inv.company.isVerified && (
                        <BadgeCheck className="h-4 w-4 text-emerald-600" aria-label="Verified" />
                      )}
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
                      <Mail className="h-4 w-4" /> {inv.inviterName} invited you as
                      <RoleBadge role={inv.role} size="xs" />
                      {inv.title && <span>({inv.title})</span>}
                    </p>
                    {inv.message && (
                      <p className="mt-2 text-sm text-[var(--text-secondary)] italic">
                        “{inv.message}”
                      </p>
                    )}
                    {inv.permissions.length > 0 && (
                      <p className="mt-2 text-xs text-[var(--text-muted)]">
                        You&apos;d be able to: {inv.permissions.join(', ')}
                      </p>
                    )}
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                      <Clock className="h-3.5 w-3.5" /> Open until {fmt(inv.expiresAt)}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        isLoading={answering === inv.id}
                        onClick={() => acceptInvitation(inv)}
                      >
                        <Check className="mr-1.5 h-4 w-4" /> Accept and join
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={answering === inv.id}
                        onClick={() => declineInvitation(inv)}
                      >
                        <X className="mr-1.5 h-4 w-4" /> Decline
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </section>
        )}

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner size="lg" />
          </div>
        ) : onTeam ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900">
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              You&apos;re on {onTeam.company.companyName}&apos;s team
              <RoleBadge role={onTeam.role} size="xs" />
            </p>
            <Link
              href={ROUTES.EMPLOYER.DASHBOARD}
              className="mt-2 inline-block font-medium underline"
            >
              Go to your dashboard
            </Link>
          </div>
        ) : (
          <>
            {pending ? (
              <div className="rounded-xl border border-[var(--border)] bg-white p-5">
                <div className="flex items-start gap-3">
                  <CompanyLogo request={pending} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--text)]">
                        {pending.company.companyName}
                      </span>
                      {pending.company.isVerified && (
                        <BadgeCheck className="h-4 w-4 text-emerald-600" aria-label="Verified" />
                      )}
                      <Badge variant="warning" size="sm">
                        Waiting for an answer
                      </Badge>
                    </div>
                    <p className="mt-2 flex items-center gap-1.5 text-sm text-[var(--text-secondary)]">
                      <Clock className="h-4 w-4" /> Sent {fmt(pending.createdAt)}. The company can
                      answer until {fmt(pending.expiresAt)}.
                    </p>
                    {pending.title && (
                      <p className="mt-2 text-sm text-[var(--text-secondary)]">
                        As: {pending.title}
                      </p>
                    )}
                    {pending.message && (
                      <p className="mt-2 text-sm text-[var(--text-secondary)] italic">
                        “{pending.message}”
                      </p>
                    )}
                    <p className="mt-3 text-sm text-[var(--text-secondary)]">
                      Its owner and admins were told by email. We&apos;ll email you as soon as they
                      answer. You can ask your manager to approve it from their Team page.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        isLoading={cancelling === pending.id}
                        onClick={() => cancel(pending)}
                      >
                        Withdraw request
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--border)] bg-white p-5 text-sm text-[var(--text-secondary)]">
                You have no request waiting.
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Link
                href={ROUTES.PUBLIC.COMPANIES}
                className="rounded-xl border border-[var(--border)] bg-white p-4 transition-colors hover:bg-[var(--bg-secondary)]"
              >
                <Search className="text-primary mb-2 h-5 w-5" />
                <div className="font-medium text-[var(--text)]">Find another company</div>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  Open its page and choose &ldquo;Work here? Ask to join&rdquo;.
                </p>
              </Link>
              <Link
                href={ROUTES.EMPLOYER.ONBOARDING}
                className="rounded-xl border border-[var(--border)] bg-white p-4 transition-colors hover:bg-[var(--bg-secondary)]"
              >
                <UserPlus className="text-primary mb-2 h-5 w-5" />
                <div className="font-medium text-[var(--text)]">Set up your own company</div>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  If you hire for a different business.
                  {pending ? ' Your waiting request is withdrawn.' : ''}
                </p>
              </Link>
            </div>

            {requests.filter((r) => r.status !== 'PENDING').length > 0 && (
              <div>
                <h2 className="mb-2 text-sm font-semibold text-[var(--text)]">Earlier requests</h2>
                <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-white">
                  {requests
                    .filter((r) => r.status !== 'PENDING')
                    .map((r) => (
                      <li
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-3"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text)]">
                            {r.company.companyName}
                          </div>
                          <div className="text-xs text-[var(--text-muted)]">
                            Sent {fmt(r.createdAt)}
                            {r.decisionNote ? ` · “${r.decisionNote}”` : ''}
                          </div>
                        </div>
                        <Badge variant={STATUS[r.status].variant} size="sm">
                          {STATUS[r.status].label}
                        </Badge>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

function CompanyLogo({ request }: { request: MyJoinRequest }) {
  return (
    <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--bg-secondary)]">
      {request.company.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={request.company.logo} alt="" className="h-full w-full object-contain" />
      ) : (
        <Building2 className="h-5 w-5 text-[var(--text-muted)]" />
      )}
    </span>
  );
}
