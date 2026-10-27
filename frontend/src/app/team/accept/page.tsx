'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/Textarea';
import Logo from '@/components/common/Logo';
import { showToast } from '@/components/ui/Toast';
import RoleBadge from '@/components/team/RoleBadge';
import { teamService } from '@/services/team.service';
import { useAuth } from '@/hooks/use-auth';
import { TEAM_CONTEXT_KEY } from '@/hooks/use-team-context';
import { ROUTES } from '@/constants/routes';
import type { InvitationPreview } from '@/types/team';
import type { ApiError } from '@/types/api';

/**
 * The page a team invitation links to (`/team/accept?token=…`). Anyone with
 * the link sees what it is: the company, who invited them, the role and
 * what it allows, the note, and until when it's open. They accept once
 * signed in with the invited address (or create an employer account with
 * it: the seat is theirs once the email is confirmed), or decline, signed
 * in or not. Lives outside /employer so a signed-out visitor can open it.
 */
export default function TeamAcceptInvitePage() {
  return (
    <div className="flex min-h-screen items-start justify-center bg-[var(--bg-secondary)] px-4 py-10 sm:items-center">
      <div className="w-full max-w-xl">
        <div className="mb-6 flex justify-center">
          <Logo size="md" href="/" />
        </div>
        <Suspense fallback={<LoadingCard />}>
          <InvitationView />
        </Suspense>
      </div>
    </div>
  );
}

function LoadingCard() {
  return (
    <Card padding="lg" className="flex justify-center py-12">
      <Loader2 className="h-8 w-8 animate-spin text-[var(--text-muted)]" />
    </Card>
  );
}

const fmt = (v: string | null) =>
  v
    ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
    : '';

function InvitationView() {
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const token = (params.get('token') ?? '').trim();
  const { user, isAuthenticated, isLoading: authLoading, logout } = useAuth();
  const [declining, setDeclining] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [outcome, setOutcome] = useState<'ACCEPTED' | 'DECLINED' | null>(null);

  const preview = useQuery<InvitationPreview, ApiError>({
    queryKey: ['team-invitation', token, isAuthenticated ? user?.id : null],
    queryFn: () => teamService.previewInvitation(token),
    enabled: Boolean(token) && !authLoading,
    retry: false,
  });

  const accept = useMutation({
    mutationFn: () => teamService.acceptInvitation(token),
    onSuccess: () => {
      setOutcome('ACCEPTED');
      qc.invalidateQueries({ queryKey: TEAM_CONTEXT_KEY });
      qc.invalidateQueries({ queryKey: ['employers'] });
      qc.invalidateQueries({ queryKey: ['billing'] });
    },
  });
  const decline = useMutation({
    mutationFn: () => teamService.declineInvitation(token, declineReason.trim() || undefined),
    onSuccess: () => {
      setOutcome('DECLINED');
      showToast.success('Invitation declined', 'The company was told.');
    },
    onError: (err) => showToast.error((err as unknown as ApiError).message || 'Not declined'),
  });

  const here = `/team/accept?token=${encodeURIComponent(token)}`;
  const loginUrl = `${ROUTES.AUTH.LOGIN_EMPLOYER}?redirect=${encodeURIComponent(here)}`;
  const registerUrl = `${ROUTES.AUTH.REGISTER_EMPLOYER}?invite=${encodeURIComponent(token)}&redirect=${encodeURIComponent(here)}`;

  const switchAccount = async () => {
    await logout();
    router.replace(loginUrl);
  };

  if (!token) {
    return (
      <Problem
        title="This link is incomplete"
        body="Open the link from your invitation email again, or ask the company to send a new invitation."
      />
    );
  }
  if (authLoading || preview.isLoading) return <LoadingCard />;
  if (preview.error || !preview.data) {
    return (
      <Problem
        title="This invitation link doesn't work"
        body={
          preview.error?.message ||
          'It may have been replaced by a newer invitation: check your latest email from Hire Adda.'
        }
      />
    );
  }

  const inv = preview.data;
  const company = inv.company;

  if (outcome === 'ACCEPTED' || accept.data) {
    return (
      <Card padding="lg" className="text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
          <CheckCircle2 className="h-7 w-7" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-[var(--text)]">Welcome to {company.name}</h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          You&apos;re on the team as{' '}
          <span className="inline-flex align-middle">
            <RoleBadge role={inv.role} />
          </span>
          . The company&apos;s jobs, applicants and plan are yours to work with, as your role
          allows.
        </p>
        <Button
          className="mt-6 w-full"
          onClick={() => window.location.assign(ROUTES.EMPLOYER.DASHBOARD)}
        >
          Go to the dashboard <ArrowRight className="ml-1.5 h-4 w-4" />
        </Button>
      </Card>
    );
  }
  if (outcome === 'DECLINED') {
    return (
      <Problem
        tone="neutral"
        title="You declined the invitation"
        body={`${company.name} was told. If you change your mind, ask them to invite you again.`}
      />
    );
  }

  const signedInAs = isAuthenticated ? user : null;
  const wrongAccount = Boolean(signedInAs) && inv.isRecipient === false;
  const notEmployer = Boolean(signedInAs) && signedInAs?.role !== 'EMPLOYER';
  const acceptError = accept.error as unknown as ApiError | null;

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-sm">
      {/* The company */}
      <div className="border-b border-[var(--border)] bg-gradient-to-br from-[var(--bg-secondary)] to-white p-6">
        <div className="flex items-start gap-4">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-white">
            {company.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={company.logo} alt="" className="h-full w-full object-contain" />
            ) : (
              <Building2 className="h-7 w-7 text-[var(--text-muted)]" />
            )}
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
              Invitation to join a team
            </p>
            <h1 className="mt-1 flex flex-wrap items-center gap-2 text-xl font-bold text-[var(--text)]">
              {company.name}
              {company.verified && (
                <BadgeCheck className="h-5 w-5 text-emerald-600" aria-label="Verified company" />
              )}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--text-muted)]">
              {company.industry && <span>{company.industry}</span>}
              {company.city && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" /> {company.city}
                </span>
              )}
              {company.slug && (
                <Link
                  href={`/companies/${company.slug}`}
                  className="text-primary hover:underline"
                  target="_blank"
                >
                  Company page
                </Link>
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-5 p-6">
        <StatusLine inv={inv} />

        <div>
          <p className="text-sm text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text)]">{inv.inviterName}</span> invited{' '}
            <span className="font-medium text-[var(--text)]">{inv.emailMasked}</span> to join as
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <RoleBadge role={inv.role} size="md" />
            {inv.title && <span className="text-sm text-[var(--text-secondary)]">{inv.title}</span>}
          </div>
          <p className="mt-2 text-sm text-[var(--text-muted)]">{inv.roleDescription}</p>
        </div>

        {inv.message && (
          <blockquote className="border-primary/40 rounded-r-lg border-l-4 bg-[var(--bg-secondary)] px-4 py-3 text-sm text-[var(--text-secondary)] italic">
            “{inv.message}”
            <span className="mt-1 block text-xs text-[var(--text-muted)] not-italic">
              — {inv.inviterName}
            </span>
          </blockquote>
        )}

        <div>
          <p className="text-sm font-medium text-[var(--text)]">You&apos;ll be able to</p>
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {inv.permissions.map((p) => (
              <li
                key={p.key}
                className="flex items-start gap-2 text-sm text-[var(--text-secondary)]"
              >
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                {p.label}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-[var(--text-muted)]">
            You work in the company&apos;s jobs, applicants and plan; the company pays for credits
            you use. One account works in one company at a time.
          </p>
        </div>

        {inv.status === 'PENDING' && (
          <div className="space-y-3 border-t border-[var(--border)] pt-5">
            {acceptError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                {acceptError.message}
                {acceptError.code === 'HAS_OWN_COMPANY' && (
                  <p className="mt-1 text-xs">
                    Hand your company over to someone on its team first (Team → Members), or accept
                    with another account.
                  </p>
                )}
              </div>
            )}

            {!signedInAs ? (
              <>
                <p className="text-sm text-[var(--text-secondary)]">
                  {inv.hasAccount
                    ? `Sign in with ${inv.emailMasked} to accept.`
                    : `Create your employer account with ${inv.emailMasked} to accept: you join the team as soon as you confirm the email.`}
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {inv.hasAccount ? (
                    <>
                      <Link href={loginUrl} className="flex-1">
                        <Button className="w-full">
                          <LogIn className="mr-1.5 h-4 w-4" /> Sign in to accept
                        </Button>
                      </Link>
                      <Link href={registerUrl} className="flex-1">
                        <Button variant="outline" className="w-full">
                          Create an account instead
                        </Button>
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link href={registerUrl} className="flex-1">
                        <Button className="w-full">
                          <UserPlus className="mr-1.5 h-4 w-4" /> Create account and join
                        </Button>
                      </Link>
                      <Link href={loginUrl} className="flex-1">
                        <Button variant="outline" className="w-full">
                          I have an account
                        </Button>
                      </Link>
                    </>
                  )}
                </div>
              </>
            ) : notEmployer || wrongAccount ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <p className="font-medium">
                  {notEmployer
                    ? 'Team seats are for employer accounts.'
                    : `This invitation was sent to ${inv.emailMasked}.`}
                </p>
                <p className="mt-1">
                  You&apos;re signed in as {signedInAs?.email}. Sign out, then sign in (or create an
                  employer account) with {inv.emailMasked}.
                </p>
                <Button size="sm" variant="outline" className="mt-3" onClick={switchAccount}>
                  <LogOut className="mr-1.5 h-4 w-4" /> Sign out and switch account
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  className="flex-1"
                  isLoading={accept.isPending}
                  onClick={() => accept.mutate()}
                >
                  <Check className="mr-1.5 h-4 w-4" /> Accept and join {company.name}
                </Button>
              </div>
            )}

            {!declining ? (
              <button
                type="button"
                onClick={() => setDeclining(true)}
                className="text-sm text-[var(--text-muted)] underline-offset-2 hover:text-[var(--text)] hover:underline"
              >
                Not for you? Decline the invitation
              </button>
            ) : (
              <div className="space-y-3 rounded-lg border border-[var(--border)] p-4">
                <Textarea
                  label="Tell them why (optional)"
                  placeholder="e.g. I've joined another company"
                  value={declineReason}
                  maxLength={500}
                  showCount
                  rows={2}
                  onChange={(e) => setDeclineReason(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button
                    variant="destructive"
                    size="sm"
                    isLoading={decline.isPending}
                    onClick={() => decline.mutate()}
                  >
                    <X className="mr-1.5 h-4 w-4" /> Decline
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setDeclining(false)}>
                    Keep it
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {inv.status === 'ACCEPTED' && (
          <div className="border-t border-[var(--border)] pt-5">
            {signedInAs && inv.isRecipient ? (
              <Button
                className="w-full"
                onClick={() => window.location.assign(ROUTES.EMPLOYER.DASHBOARD)}
              >
                Go to the dashboard <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            ) : (
              <Link href={loginUrl}>
                <Button variant="outline" className="w-full">
                  <LogIn className="mr-1.5 h-4 w-4" /> Sign in
                </Button>
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function StatusLine({ inv }: { inv: InvitationPreview }) {
  if (inv.status === 'PENDING') {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <CalendarClock className="h-4 w-4 shrink-0" />
        Open until {fmt(inv.expiresAt)} · sent to <Mail className="h-3.5 w-3.5" /> {inv.emailMasked}
      </p>
    );
  }
  const copy: Record<string, { text: string; icon: typeof Clock; tone: string }> = {
    ACCEPTED: {
      text: 'This invitation was accepted.',
      icon: CheckCircle2,
      tone: 'bg-emerald-50 text-emerald-900',
    },
    DECLINED: {
      text: 'This invitation was declined.',
      icon: XCircle,
      tone: 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
    },
    EXPIRED: {
      text: 'This invitation expired. Ask the company to send a new one.',
      icon: Clock,
      tone: 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
    },
    REVOKED: {
      text: 'The company withdrew this invitation.',
      icon: XCircle,
      tone: 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]',
    },
  };
  const c = copy[inv.status];
  const Icon = c.icon;
  return (
    <p className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${c.tone}`}>
      <Icon className="h-4 w-4 shrink-0" /> {c.text}
    </p>
  );
}

function Problem({
  title,
  body,
  tone = 'error',
}: {
  title: string;
  body: string;
  tone?: 'error' | 'neutral';
}) {
  return (
    <Card padding="lg" className="text-center">
      <div
        className={
          tone === 'error'
            ? 'mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-700'
            : 'mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-tertiary)] text-[var(--text-secondary)]'
        }
      >
        <XCircle className="h-6 w-6" />
      </div>
      <h1 className="mt-4 text-xl font-bold text-[var(--text)]">{title}</h1>
      <p className="mt-2 text-sm text-[var(--text-secondary)]">{body}</p>
      <div className="mt-6 flex flex-col gap-2">
        <Link href="/">
          <Button variant="outline" className="w-full">
            Go to Hire Adda
          </Button>
        </Link>
        <a
          href="mailto:support@hireadda.in"
          className="text-sm text-[var(--text-muted)] hover:underline"
        >
          Need help? support@hireadda.in
        </a>
      </div>
    </Card>
  );
}
