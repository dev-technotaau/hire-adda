'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  CheckCircle2,
  ExternalLink,
  GitMerge,
  Lock,
  MessageSquarePlus,
  PauseCircle,
  PlayCircle,
  ShieldOff,
  UserX,
  XCircle,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import {
  ErrorBox,
  Field,
  KV,
  Loading,
  Notice,
  Section,
  T,
  XjPage,
  fmtDateTime,
  inputCls,
  textareaCls,
  useAct,
  useCan,
} from '@/components/super-admin/external-jobs/ui';
import {
  CaseStatusBadge,
  IntegrityStatusBadge,
  SeverityBadge,
} from '@/components/company-integrity/admin/IntegrityBadges';
import IdentityChecks, { RegistryPanel } from '@/components/company-integrity/admin/IdentityChecks';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { superAdminIntegrityService } from '@/services/company-integrity.service';
import {
  CASE_KIND_LABEL,
  CASE_SOURCE_LABEL,
  reasonLabel,
  type CaseCompany,
  type CaseDetail,
  type Severity,
} from '@/types/company-integrity';
import AuditHistoryLink from '@/components/audit/AuditHistoryLink';
import {
  ACCOUNT_TYPE_STAFF_LABELS,
  HIRING_TYPE_STAFF_LABELS,
} from '@/components/employer/EmployerTypeTags';
import DatePicker from '@/components/ui/DatePicker';

/**
 * One company integrity case: the company under suspicion next to the one
 * it looks like, what matched (then and now), the people involved (reporter,
 * verified owner), the timeline, and what can be done about it.
 */

const EVENT_LABEL: Record<string, string> = {
  OPENED: 'Case opened',
  REOPENED: 'Reopened with new evidence',
  SIGNAL: 'New evidence',
  ESCALATED: 'Severity raised',
  REPORTED: 'Reported again',
  NOTE: 'Note',
  SEVERITY: 'Severity changed',
  HELD: 'Held for review',
  HOLD_CLEARED: 'Review hold cleared',
  RESTRICTED: 'Company restricted',
  LIFTED: 'Restriction lifted',
  DISMISSED: 'Dismissed: not a duplicate',
  RESOLVED: 'Resolved',
  MERGED: 'Unclaimed page merged',
  SUSPENDED: "Owner's account suspended",
  BLOCKED: 'Identifiers blocked',
  OWNER_ALERTED: 'Verified owner alerted',
  OWNER_RESPONSE: 'Verified owner answered',
};

const RESOLUTION_LABEL: Record<string, string> = {
  NOT_DUPLICATE: 'Not a duplicate',
  RESTRICTED: 'Restricted',
  SUSPENDED: 'Suspended',
  MERGED: 'Merged',
  JOINED_TEAM: 'Joined the team',
  VERIFIED_DISTINCT: 'Verified as a different business',
  CLAIMED: 'Claimed by its representative',
  RENAMED: 'Renamed',
  REMOVED: 'Removed',
  OTHER: 'Other',
};

/** Why the nightly check closed a case nobody had worked on (backend company-integrity-groups.ts). */
const CLOSED_ITSELF: Record<string, string> = {
  NO_LONGER_MATCHES: 'What the two companies shared was changed or removed',
  COVERED: 'Another case asks the same',
  NEVER_CONFIRMED: 'The account behind one of the two never confirmed its email',
};

type ModalKind =
  | 'dismiss'
  | 'resolve'
  | 'note'
  | 'severity'
  | 'hold'
  | 'clear-hold'
  | 'restrict'
  | 'lift'
  | 'suspend'
  | 'merge'
  | 'block';

export default function IntegrityCasePage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useCan();
  const [modal, setModal] = useState<ModalKind | null>(null);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['xj', 'integrity', 'case', id],
    queryFn: () => superAdminIntegrityService.detail(id),
    enabled: Boolean(id),
  });

  const back = { href: ROUTES.SUPER_ADMIN.COMPANY_INTEGRITY, label: 'Company Integrity' };
  if (isLoading) {
    return (
      <XjPage title="Integrity case" permission={PERM.COMPANY_INTEGRITY_VIEW} back={back}>
        <Loading />
      </XjPage>
    );
  }
  if (error || !data) {
    return (
      <XjPage title="Integrity case" permission={PERM.COMPANY_INTEGRITY_VIEW} back={back}>
        <ErrorBox error={error} onRetry={() => refetch()} />
      </XjPage>
    );
  }

  const c = data.case;
  const subject = data.subject;
  const open = c.status === 'OPEN';
  const closedItself = !open && !c.decidedBy && c.resolution ? CLOSED_ITSELF[c.resolution] : null;
  // Its note names the case that asks the same
  const asks = closedItself && data.related.find((r) => c.decisionNote?.includes(r.reference));
  const canDecide = can(PERM.COMPANY_INTEGRITY_DECIDE);
  const canRestrict = can(PERM.COMPANY_INTEGRITY_RESTRICT);
  const canBlock = can(PERM.COMPANY_INTEGRITY_BLOCKLIST);
  const owned = Boolean(subject.userId);
  const unclaimedSubject = !owned && subject.claimStatus === 'UNCLAIMED';

  return (
    <XjPage
      title={
        <span className="flex flex-wrap items-center gap-2">
          Case <span className="font-mono">{c.reference}</span>
          <CaseStatusBadge status={c.status} />
          <SeverityBadge severity={c.severity} />
        </span>
      }
      description={`${CASE_KIND_LABEL[c.kind]} · from ${CASE_SOURCE_LABEL[c.source].toLowerCase()} · opened ${fmtDateTime(c.createdAt)}`}
      permission={PERM.COMPANY_INTEGRITY_VIEW}
      back={back}
      actions={
        <>
          {canDecide && open && (
            <>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<XCircle className="h-4 w-4" />}
                onClick={() => setModal('dismiss')}
              >
                Not a duplicate
              </Button>
              <Button
                size="sm"
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                onClick={() => setModal('resolve')}
              >
                Resolve
              </Button>
            </>
          )}
          {canRestrict && owned && subject.integrityStatus === 'CLEAR' && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<PauseCircle className="h-4 w-4" />}
              onClick={() => setModal('hold')}
            >
              Hold for review
            </Button>
          )}
          {canRestrict && subject.integrityStatus === 'UNDER_REVIEW' && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<PlayCircle className="h-4 w-4" />}
              onClick={() => setModal('clear-hold')}
            >
              Clear the hold
            </Button>
          )}
          {canRestrict && owned && subject.integrityStatus !== 'RESTRICTED' && (
            <Button
              size="sm"
              variant="destructive"
              leftIcon={<Lock className="h-4 w-4" />}
              onClick={() => setModal('restrict')}
            >
              Restrict
            </Button>
          )}
          {canRestrict && subject.integrityStatus === 'RESTRICTED' && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<ShieldOff className="h-4 w-4" />}
              onClick={() => setModal('lift')}
            >
              Lift restriction
            </Button>
          )}
          {canRestrict && subject.user && !subject.user.isSuspended && (
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<UserX className="h-4 w-4" />}
              onClick={() => setModal('suspend')}
            >
              Suspend owner
            </Button>
          )}
          {canDecide && unclaimedSubject && data.matched && open && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<GitMerge className="h-4 w-4" />}
              onClick={() => setModal('merge')}
            >
              Merge into {data.matched.companyName}
            </Button>
          )}
          {canBlock && !subject.isVerified && owned && (
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<Ban className="h-4 w-4" />}
              onClick={() => setModal('block')}
            >
              Block identifiers
            </Button>
          )}
          {canDecide && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setModal('severity')}>
                Severity
              </Button>
              <Button
                size="sm"
                variant="ghost"
                leftIcon={<MessageSquarePlus className="h-4 w-4" />}
                onClick={() => setModal('note')}
              >
                Note
              </Button>
            </>
          )}
        </>
      }
    >
      {closedItself && (
        <Notice tone="info">
          Closed by the nightly check{c.decidedAt ? ` on ${fmtDateTime(c.decidedAt)}` : ''}.{' '}
          {closedItself}
          {asks && (
            <>
              {': '}
              <Link
                href={ROUTES.SUPER_ADMIN.COMPANY_INTEGRITY_CASE(asks.id)}
                className={`${T.link} font-mono`}
              >
                {asks.reference}
              </Link>
            </>
          )}
          . It opens again by itself if that changes.
        </Notice>
      )}
      {!open && !closedItself && (
        <Notice tone={c.status === 'RESOLVED' ? 'success' : 'info'}>
          {c.status === 'RESOLVED' ? 'Resolved' : 'Dismissed'}
          {c.resolution ? ` — ${RESOLUTION_LABEL[c.resolution] ?? c.resolution}` : ''}
          {c.decidedAt ? ` · ${fmtDateTime(c.decidedAt)}` : ''}
          {c.decidedByName ? ` by ${c.decidedByName}` : ''}
          {c.decisionNote ? `: ${c.decisionNote}` : ''}. New evidence the case hasn&apos;t seen
          reopens it.
        </Notice>
      )}
      {c.ownerResponse && (
        <Notice tone={c.ownerResponse === 'NOT_US' ? 'error' : 'success'}>
          The verified company&apos;s owner said{' '}
          <strong>{c.ownerResponse === 'NOT_US' ? '"that\'s not us"' : '"we know them"'}</strong>
          {c.ownerRespondedAt ? ` on ${fmtDateTime(c.ownerRespondedAt)}` : ''}.
        </Notice>
      )}
      {c.ownerAlertedAt && !c.ownerResponse && (
        <Notice tone="info">
          The verified company&apos;s owner was asked &quot;is this you?&quot; on{' '}
          {fmtDateTime(c.ownerAlertedAt)} and hasn&apos;t answered yet.
        </Notice>
      )}

      <Section
        title="What matched"
        description="As seen when the case got each piece of evidence; “now” is recomputed today."
      >
        <ul className="space-y-2">
          {c.signals.map((s, i) => (
            <li key={`${s.code}-${i}`} className="text-sm">
              <span className="font-medium text-[var(--text)]">{s.label}</span>
              {s.detail && <span className="text-[var(--text-secondary)]">: {s.detail}</span>}
              <span className="ml-2 text-xs text-[var(--text-muted)]">{fmtDateTime(s.at)}</span>
            </li>
          ))}
        </ul>
        {data.matched && data.sharedNow.length === 0 && (
          <p className="mt-3 text-xs text-[var(--text-secondary)]">
            Shared now: nothing. What matched has been changed or removed since.
          </p>
        )}
        {data.sharedNow.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[var(--text-secondary)]">Shared now:</span>
            {data.sharedNow.map((code) => (
              <span key={code} className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                {reasonLabel(code)}
              </span>
            ))}
          </div>
        )}
        {c.reportReason && (
          <div className="mt-4 rounded-lg bg-[var(--bg-secondary)] p-3 text-sm">
            <div className="font-medium text-[var(--text)]">
              Report: {reasonLabel(`REPORT_${c.reportReason}`)}
            </div>
            {c.reportMessage && (
              <p className="mt-1 whitespace-pre-line text-[var(--text-secondary)]">
                {c.reportMessage}
              </p>
            )}
            {c.reporterEmail && (
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                From {c.reporterEmail}
                {c.reporterUserId ? ' (signed in)' : ''}
              </p>
            )}
          </div>
        )}
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <CompanyPanel
          title="Under suspicion"
          company={subject}
          canCheckRegistry={canDecide}
          portalUrl={data.registry.portalUrl}
          registryConfigured={data.registry.configured}
        />
        {data.matched ? (
          <CompanyPanel
            title="Looks like"
            company={data.matched}
            canCheckRegistry={canDecide}
            portalUrl={data.registry.portalUrl}
            registryConfigured={data.registry.configured}
          />
        ) : (
          <Section title="Looks like">
            <p className="text-sm text-[var(--text-muted)]">
              {c.kind === 'REPORT'
                ? 'A report: no other company named.'
                : 'No company on Hire Adda (a protected name, or a reviewer opened it).'}
            </p>
          </Section>
        )}
      </div>

      {data.unclaimedMatches.length > 0 && (
        <Section
          title="Unclaimed pages that match the company"
          description="Merge them from the Unclaimed pages tab."
        >
          <ul className="space-y-1 text-sm">
            {data.unclaimedMatches.map((m) => (
              <li key={m.id}>
                {m.unclaimedCompany.slug ? (
                  <Link
                    href={ROUTES.PUBLIC.COMPANY_PUBLIC(m.unclaimedCompany.slug)}
                    target="_blank"
                    className={T.link}
                  >
                    {m.unclaimedCompany.companyName}
                  </Link>
                ) : (
                  m.unclaimedCompany.companyName
                )}{' '}
                <span className="text-xs text-[var(--text-muted)]">
                  by {m.matchedBy.toLowerCase()}
                  {m.employerConfirmedAt ? ' · the employer says it is theirs' : ''}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Timeline">
          <ol className="space-y-3">
            {data.events.map((e) => (
              <li key={e.id} className="text-sm">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium text-[var(--text)]">
                    {e.type === 'REOPENED' && e.message
                      ? 'Reopened'
                      : (EVENT_LABEL[e.type] ?? e.type)}
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {fmtDateTime(e.createdAt)}
                    {e.actorName ? ` · ${e.actorName}` : ''}
                  </span>
                </div>
                {e.type === 'OWNER_RESPONSE' && typeof e.data?.response === 'string' && (
                  <div className="text-xs text-[var(--text-secondary)]">
                    {e.data.response === 'NOT_US' ? '"That\'s not us"' : '"We know them"'}
                  </div>
                )}
                {e.message && (
                  <div className="mt-0.5 whitespace-pre-line text-[var(--text-secondary)]">
                    {e.message}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </Section>
        <Section title="Other cases about these companies">
          {data.related.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">None.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {data.related.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <Link
                      href={ROUTES.SUPER_ADMIN.COMPANY_INTEGRITY_CASE(r.id)}
                      className={`${T.link} font-mono`}
                    >
                      {r.reference}
                    </Link>{' '}
                    <span className="text-[var(--text-secondary)]">
                      {CASE_KIND_LABEL[r.kind]}: {r.subject.companyName}
                      {r.matched ? ` / ${r.matched.companyName}` : ''}
                    </span>
                  </div>
                  <div className="flex gap-1">
                    <SeverityBadge severity={r.severity} />
                    <CaseStatusBadge status={r.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {modal && <ActionModal kind={modal} data={data} onClose={() => setModal(null)} />}
    </XjPage>
  );
}

function CompanyPanel({
  title,
  company,
  canCheckRegistry,
  registryConfigured,
  portalUrl,
}: {
  title: string;
  company: CaseCompany;
  canCheckRegistry: boolean;
  registryConfigured: boolean;
  portalUrl: string;
}) {
  const owner = company.user;
  return (
    <Section
      title={title}
      actions={
        <div className="flex gap-3 text-xs">
          {company.slug && company.publicSearchable && (
            <Link
              href={ROUTES.PUBLIC.COMPANY_PUBLIC(company.slug)}
              target="_blank"
              className={T.link}
            >
              Public page <ExternalLink className="inline h-3 w-3" />
            </Link>
          )}
          {company.userId && (
            <Link href={`/super-admin/users/${company.userId}`} className={T.link}>
              Account
            </Link>
          )}
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-base font-semibold text-[var(--text)]">{company.companyName}</span>
        {company.isVerified && (
          <span className="text-xs font-medium text-emerald-700">Verified</span>
        )}
        <IntegrityStatusBadge status={company.integrityStatus} />
        <AuditHistoryLink kind="record" id={company.id} entity="CompanyProfile" />
        {!company.publicSearchable && (
          <span className="text-xs text-[var(--text-muted)]">hidden</span>
        )}
      </div>
      {company.integrityReason && (
        <p className="mb-3 text-xs text-[var(--text-secondary)]">
          Told the employer: {company.integrityReason}
        </p>
      )}
      <KV
        cols={2}
        items={[
          [
            'Kind',
            company.claimStatus === 'UNCLAIMED'
              ? 'Unclaimed page (public listings)'
              : company.origin === 'EXTERNAL'
                ? 'Claimed page'
                : 'Registered company',
          ],
          ['Created', fmtDateTime(company.createdAt)],
          ['Domain', company.domain ?? '—'],
          ['Owner email domain', company.ownerEmailDomain ?? '—'],
          ['GSTIN', company.gstNumber ?? '—'],
          ['PAN', company.panMasked ?? '—'],
          ['CIN', company.cinNumber ?? '—'],
          ['LLPIN', company.llpinNumber ?? '—'],
          ['Location', [company.city, company.state].filter(Boolean).join(', ') || '—'],
          // What the employer said in onboarding (or later in Settings);
          // a page nobody owns has neither
          [
            'Account type',
            company.accountType
              ? (ACCOUNT_TYPE_STAFF_LABELS[company.accountType] ?? company.accountType)
              : company.userId
                ? 'Not set'
                : '—',
          ],
          [
            'Hiring for',
            company.hiringType
              ? (HIRING_TYPE_STAFF_LABELS[company.hiringType] ?? company.hiringType)
              : company.userId
                ? 'Not set'
                : '—',
          ],
        ]}
      />
      {owner && (
        <div className="mt-4 rounded-lg bg-[var(--bg-secondary)] p-3 text-sm">
          <div className="font-medium text-[var(--text)]">
            {`${owner.firstName ?? ''} ${owner.lastName ?? ''}`.trim() || owner.email}
            {owner.isSuspended && <span className="ml-2 text-xs text-red-700">suspended</span>}
          </div>
          <div className="text-xs text-[var(--text-secondary)]">
            {owner.email}
            {owner.isEmailVerified ? '' : ' (email not confirmed)'} · registered{' '}
            {fmtDateTime(owner.createdAt)} · last sign-in {fmtDateTime(owner.lastLoginAt)}
            {owner.isMobileVerified ? ' · mobile verified' : ''}
          </div>
        </div>
      )}
      <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs sm:grid-cols-6">
        {[
          ['Open jobs', company.counts.openJobs],
          ['Paused', company.counts.pausedJobs],
          ['All jobs', company.counts.totalJobs],
          ['Applications', company.counts.applications],
          ['Followers', company.counts.followers],
          ['Reviews', company.counts.reviews],
        ].map(([label, value]) => (
          <div key={label as string} className="rounded-lg border border-[var(--border)] p-2">
            <div className="text-base font-semibold text-[var(--text)]">{value}</div>
            <div className="text-[var(--text-muted)]">{label}</div>
          </div>
        ))}
      </div>
      {company.verifications.length > 0 && (
        <div className="mt-4 text-xs text-[var(--text-secondary)]">
          Verification requests:{' '}
          {company.verifications
            .map(
              (v) =>
                `${v.type} ${v.revokedAt ? 'revoked' : v.status.toLowerCase()} (${fmtDateTime(v.createdAt)})`,
            )
            .join(' · ')}
        </div>
      )}
      <div className="mt-4">
        <IdentityChecks checks={company.identityChecks} />
      </div>
      {company.gstNumber && (
        <div className="mt-4">
          <RegistryPanel
            gstin={company.gstNumber}
            record={company.registry}
            configured={registryConfigured}
            portalUrl={portalUrl}
            onCheck={
              canCheckRegistry
                ? (force) => superAdminIntegrityService.registry(company.gstNumber!, force)
                : undefined
            }
          />
        </div>
      )}
    </Section>
  );
}

function ActionModal({
  kind,
  data,
  onClose,
}: {
  kind: ModalKind;
  data: CaseDetail;
  onClose: () => void;
}) {
  const { act, busy } = useAct();
  const c = data.case;
  const [text, setText] = useState('');
  const [resolution, setResolution] = useState('OTHER');
  const [severity, setSeverity] = useState<Severity>(c.severity);
  const [revokeBadge, setRevokeBadge] = useState(false);
  const [attachJobs, setAttachJobs] = useState(false);
  const [types, setTypes] = useState<string[]>([]);
  const [expiresAt, setExpiresAt] = useState('');
  const name = data.subject.companyName;

  const configs: Record<
    ModalKind,
    { title: string; label: string; min: number; button: string; danger?: boolean; help?: string }
  > = {
    dismiss: {
      title: 'Not a duplicate',
      label: 'Why (internal, optional)',
      min: 0,
      button: 'Dismiss',
      help: `The pair stays quiet unless new evidence comes. A hold on ${name} that only this case explains is cleared.`,
    },
    resolve: {
      title: 'Resolve the case',
      label: 'Note (internal, optional)',
      min: 0,
      button: 'Resolve',
    },
    note: { title: 'Add a note', label: 'Note (internal)', min: 2, button: 'Add note' },
    severity: { title: 'Change the severity', label: '', min: 0, button: 'Save' },
    hold: {
      title: `Hold ${name} for review`,
      label: 'Note (internal, optional)',
      min: 0,
      button: 'Hold',
      help: 'Its open jobs pause and it leaves search and the directory; nothing new goes live until the hold is cleared or the company is verified. The owner is told.',
    },
    'clear-hold': {
      title: 'Clear the review hold',
      label: 'Note (internal, optional)',
      min: 0,
      button: 'Clear the hold',
      help: "The company's jobs can go live: the ones the hold paused reopen (unless expired) and it is visible again. Its open duplicate and impersonation cases close as a different business.",
    },
    restrict: {
      title: `Restrict ${name}`,
      label: 'Reason (shown to the employer)',
      min: 10,
      button: 'Restrict',
      danger: true,
      help: 'Its open jobs pause, it leaves search and the directory, nothing new goes live and it can’t be verified. Lifting the restriction reopens the paused jobs.',
    },
    lift: {
      title: 'Lift the restriction',
      label: 'Note (internal, optional)',
      min: 0,
      button: 'Lift',
      help: 'Visibility comes back as it was and paused jobs that haven’t expired reopen.',
    },
    suspend: {
      title: "Suspend the owner's account",
      label: 'Reason (internal)',
      min: 5,
      button: 'Suspend',
      danger: true,
      help: 'They can’t sign in. Needs the employer-suspend grant too.',
    },
    merge: {
      title: `Merge into ${data.matched?.companyName ?? ''}`,
      label: 'Note (internal, optional)',
      min: 0,
      button: 'Merge',
      help: 'The unclaimed page’s followers, reviews and links move; its page points at the company.',
    },
    block: {
      title: 'Block identifiers',
      label: 'Reason (internal)',
      min: 5,
      button: 'Block',
      danger: true,
      help: 'No new company, claim or verification may use them. A verified company’s domain or PAN is never blocked.',
    },
  };
  const cfg = configs[kind];
  const ready = text.trim().length >= cfg.min && (kind !== 'block' || types.length > 0);

  const run = async () => {
    const note = text.trim() || undefined;
    const call: Record<ModalKind, () => Promise<unknown>> = {
      dismiss: () => superAdminIntegrityService.act(c.id, 'decision', { action: 'DISMISS', note }),
      resolve: () =>
        superAdminIntegrityService.act(c.id, 'decision', { action: 'RESOLVE', resolution, note }),
      note: () => superAdminIntegrityService.act(c.id, 'notes', { note: text.trim() }),
      severity: () => superAdminIntegrityService.act(c.id, 'severity', { severity }),
      hold: () => superAdminIntegrityService.act(c.id, 'hold', { note }),
      'clear-hold': () => superAdminIntegrityService.act(c.id, 'clear-hold', { note }),
      restrict: () =>
        superAdminIntegrityService.act(c.id, 'restrict', { reason: text.trim(), revokeBadge }),
      lift: () => superAdminIntegrityService.act(c.id, 'lift', { note }),
      suspend: () => superAdminIntegrityService.act(c.id, 'suspend-owner', { reason: text.trim() }),
      merge: () => superAdminIntegrityService.act(c.id, 'merge', { attachJobs, note }),
      block: () =>
        superAdminIntegrityService.act(c.id, 'block', {
          types,
          reason: text.trim(),
          ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}),
        }),
    };
    const res = await act(kind, call[kind], { success: 'Done' });
    if (res !== undefined) onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={cfg.title}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={cfg.danger ? 'destructive' : 'primary'}
            disabled={!ready}
            isLoading={busy === kind}
            onClick={run}
          >
            {cfg.button}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {cfg.help && <p className="text-sm text-[var(--text-secondary)]">{cfg.help}</p>}
        {kind === 'resolve' && (
          <Field label="Resolution">
            <select
              className={inputCls}
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
            >
              {['RENAMED', 'JOINED_TEAM', 'VERIFIED_DISTINCT', 'REMOVED', 'OTHER'].map((r) => (
                <option key={r} value={r}>
                  {RESOLUTION_LABEL[r]}
                </option>
              ))}
            </select>
          </Field>
        )}
        {kind === 'severity' && (
          <Field label="Severity">
            <select
              className={inputCls}
              value={severity}
              onChange={(e) => setSeverity(e.target.value as Severity)}
            >
              {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
        )}
        {kind === 'restrict' && data.subject.isVerified && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-primary mt-0.5"
              checked={revokeBadge}
              onChange={(e) => setRevokeBadge(e.target.checked)}
            />
            Also take its verified badge off (revokes its approvals)
          </label>
        )}
        {kind === 'merge' && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-primary mt-0.5"
              checked={attachJobs}
              onChange={(e) => setAttachJobs(e.target.checked)}
            />
            Keep its external jobs on the company&apos;s page (only if the employer opted in)
          </label>
        )}
        {kind === 'block' && (
          <>
            <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(['GSTIN', 'PAN', 'CIN', 'LLPIN', 'DOMAIN', 'EMAIL'] as const).map((t) => (
                <label key={t} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={types.includes(t)}
                    onChange={() =>
                      setTypes((cur) =>
                        cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t],
                      )
                    }
                  />
                  {t === 'DOMAIN' ? 'Domain' : t === 'EMAIL' ? "Owner's email" : t}
                </label>
              ))}
            </fieldset>
            <Field label="Expires (optional)">
              <DatePicker
                value={expiresAt}
                onChange={setExpiresAt}
                clearable
                ariaLabel="Expires"
                placeholder="Never"
                inputSize="sm"
                className="h-9"
              />
            </Field>
          </>
        )}
        {kind !== 'severity' && (
          <Field label={cfg.label}>
            <textarea
              className={textareaCls}
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
        )}
      </div>
    </Modal>
  );
}
