'use client';

/**
 * Requests to connect (27 Nov 2026; docs/candidate-career-stage/STAGE-FEATURES.md
 * EP4, §9.4): employers who found an anonymous candidate in the CV database
 * and would like to see who they are. Accepting shows the company their name,
 * profile and contact details (the company spends its usual CV unlock);
 * declining keeps them anonymous to it, and the company can't ask again for
 * 30 days (backend anonymous-profile.service.ts).
 *
 * For experienced candidates: a fresher isn't led here, and sees why if they
 * open it (30 Nov 2026). Anyone with requests always sees them.
 */

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  EyeOff,
  Handshake,
  XCircle,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { isOptimisableImageHost } from '@/lib/image-host';
import { candidateService } from '@/services/candidate.service';
import type { ApiError } from '@/types/api';
import type { CandidateConnectRequest } from '@/types/anonymous-profile';

const DATE = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function CompanyMark({ company }: { company: CandidateConnectRequest['company'] }) {
  return (
    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]">
      {company.logo ? (
        <Image
          src={company.logo}
          alt={company.name}
          width={36}
          height={36}
          sizes="36px"
          unoptimized={!isOptimisableImageHost(company.logo)}
          className="h-9 w-9 rounded-md object-contain"
        />
      ) : (
        <Building2 className="h-5 w-5 text-[var(--text-muted)]" aria-hidden="true" />
      )}
    </div>
  );
}

function StatusChip({ status }: { status: CandidateConnectRequest['status'] }) {
  if (status === 'ACCEPTED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-900">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Accepted
      </span>
    );
  }
  if (status === 'DECLINED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-secondary)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-secondary)] ring-1 ring-[var(--border)]">
        <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Declined
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
      <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Waiting for you
    </span>
  );
}

function RequestRow({ request }: { request: CandidateConnectRequest }) {
  const queryClient = useQueryClient();
  const [answering, setAnswering] = useState<'accept' | 'decline' | null>(null);
  const answer = useMutation({
    mutationFn: (accept: boolean) => candidateService.answerConnectRequest(request.id, accept),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.CONNECT_REQUESTS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.ANONYMOUS });
      showToast.success(
        res.status === 'ACCEPTED'
          ? `${request.company.name} can see your profile now`
          : `Declined. ${request.company.name} still doesn’t know who you are.`,
      );
    },
    onError: (err) => {
      const e = err as unknown as ApiError;
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.CONNECT_REQUESTS });
      showToast.error(e?.message || 'Your answer wasn’t saved');
    },
    onSettled: () => setAnswering(null),
  });

  const accept = async () => {
    const ok = await confirmDialog({
      title: `Share your profile with ${request.company.name}?`,
      message:
        'They’ll see your name, photo, current company, contact details and resume, as with a company you apply to. You can’t take this back for this company.',
      confirmLabel: 'Accept',
    });
    if (!ok) return;
    setAnswering('accept');
    answer.mutate(true);
  };

  const decline = () => {
    setAnswering('decline');
    answer.mutate(false);
  };

  const pending = request.status === 'PENDING';

  return (
    <li className="rounded-xl border border-[var(--border)] bg-white p-4">
      <div className="flex flex-wrap items-start gap-3">
        <CompanyMark company={request.company} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {request.company.slug ? (
              <Link
                href={ROUTES.PUBLIC.COMPANY_PUBLIC(request.company.slug)}
                className="hover:text-primary font-semibold text-[var(--text)] hover:underline"
              >
                {request.company.name}
              </Link>
            ) : (
              <span className="font-semibold text-[var(--text)]">{request.company.name}</span>
            )}
            {request.company.isVerified && (
              <BadgeCheck className="text-primary h-4 w-4" aria-label="Verified company" />
            )}
            <StatusChip status={request.status} />
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Asked on {DATE.format(new Date(request.createdAt))}
            {request.respondedAt && ` · answered on ${DATE.format(new Date(request.respondedAt))}`}
          </p>
          {request.job && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)]">
              <Briefcase className="h-4 w-4 shrink-0" aria-hidden="true" />
              About:{' '}
              <Link
                href={ROUTES.CANDIDATE.JOB_DETAIL(request.job.id)}
                className="text-primary hover:underline"
              >
                {request.job.title}
              </Link>
            </p>
          )}
          {request.message && (
            <p className="mt-2 rounded-lg bg-[var(--bg-secondary)] px-3 py-2 text-sm whitespace-pre-wrap text-[var(--text-secondary)]">
              {request.message}
            </p>
          )}
        </div>
      </div>
      {pending && (
        <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-[var(--border)] pt-3">
          <Button
            size="sm"
            variant="outline"
            onClick={decline}
            isLoading={answering === 'decline'}
            disabled={answer.isPending}
          >
            Decline
          </Button>
          <Button
            size="sm"
            onClick={() => void accept()}
            isLoading={answering === 'accept'}
            disabled={answer.isPending}
          >
            Accept
          </Button>
        </div>
      )}
    </li>
  );
}

/** Opened by someone it isn't for (the menus don't lead them here): why. */
function NotForYou({ experienced }: { experienced: boolean }) {
  return (
    <Card>
      {experienced ? (
        <EmptyState
          icon={EyeOff}
          title="The anonymous profile isn’t available right now"
          description="You have no requests to connect."
        />
      ) : (
        <EmptyState
          icon={EyeOff}
          title="This is for experienced candidates"
          description="The anonymous profile helps people who’ve worked before look for a new job quietly. If that’s you, update your career stage in your profile."
          action={
            <Link href={`${ROUTES.CANDIDATE.PROFILE}?focus=career-stage`}>
              <Button size="sm" variant="outline">
                Update your career stage
              </Button>
            </Link>
          }
        />
      )}
    </Card>
  );
}

export default function ConnectRequestsPage() {
  const { data, isLoading: requestsLoading } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.CONNECT_REQUESTS,
    queryFn: () => candidateService.getConnectRequests(),
  });
  const { data: anonymous, isLoading: anonymousLoading } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.ANONYMOUS,
    queryFn: () => candidateService.getAnonymous(),
    staleTime: 60_000,
  });
  // Both, so a fresher never sees the page's own empty state first
  const isLoading = requestsLoading || anonymousLoading;
  const requests = data ?? [];
  const pending = requests.filter((r) => r.status === 'PENDING');
  const answered = requests.filter((r) => r.status !== 'PENDING');

  // Not theirs to use (a fresher, or the site has it off), and no requests to
  // answer or look back on
  if (anonymous && !anonymous.showRequests && requests.length === 0) {
    return (
      <DashboardLayout requiredRole={['CANDIDATE']}>
        <div className="space-y-6">
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <Handshake className="text-primary h-6 w-6" aria-hidden="true" /> Requests to connect
          </h1>
          <NotForYou experienced={anonymous.experienced} />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      <div className="space-y-6">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <Handshake className="text-primary h-6 w-6" aria-hidden="true" /> Requests to connect
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-[var(--text-secondary)]">
            Employers who found your anonymous profile and would like to see who you are. Accept,
            and they see your profile and contact details. Decline, and they still won’t know who
            you are.
          </p>
        </div>

        {anonymous && (
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
                <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                {anonymous.on ? (
                  <span>
                    You’re anonymous. Employers who can’t see you yet see you as{' '}
                    <strong className="text-[var(--text)]">{anonymous.label}</strong>.
                  </span>
                ) : (
                  <span>Your anonymous profile is off: employers see your name and profile.</span>
                )}
              </p>
              {/* Only when Settings has their switch (a fresher's doesn't, unless it's on) */}
              {anonymous.showSwitch && (
                <Link href={`${ROUTES.CANDIDATE.SETTINGS}?tab=privacy`}>
                  <Button size="sm" variant="outline">
                    {anonymous.on ? 'Anonymous profile settings' : 'Turn it on'}
                  </Button>
                </Link>
              )}
            </div>
          </Card>
        )}

        {isLoading ? (
          <div className="space-y-3">
            <Card>
              <Skeleton variant="rect" height={96} />
            </Card>
            <Card>
              <Skeleton variant="rect" height={96} />
            </Card>
          </div>
        ) : requests.length === 0 ? (
          <Card>
            <EmptyState
              icon={Handshake}
              title="No requests yet"
              description="When an employer asks to connect with your anonymous profile, it shows up here, and we email you."
            />
          </Card>
        ) : (
          <>
            {pending.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                  Waiting for you ({pending.length})
                </h2>
                <ul className="space-y-3">
                  {pending.map((r) => (
                    <RequestRow key={r.id} request={r} />
                  ))}
                </ul>
              </section>
            )}
            {answered.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                  Answered
                </h2>
                <ul className="space-y-3">
                  {answered.map((r) => (
                    <RequestRow key={r.id} request={r} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
