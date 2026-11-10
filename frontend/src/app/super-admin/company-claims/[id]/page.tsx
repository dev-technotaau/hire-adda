'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  Building2,
  CheckCircle2,
  ExternalLink,
  FileText,
  MessageSquarePlus,
  Plus,
  RotateCw,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { openDocumentInNewTab } from '@/lib/open-document';
import { confirmDialog } from '@/components/ui/dialog-service';
import {
  ErrorBox,
  Field,
  KV,
  Loading,
  Notice,
  Section,
  T,
  XjPage,
  errMsg,
  fmtBytes,
  fmtDateTime,
  inputCls,
  textareaCls,
} from '@/components/super-admin/external-jobs/ui';
import ClaimStatusBadge from '@/components/company-claim/ClaimStatusBadge';
import IdentityChecks, {
  ForensicsSummary,
  RegistryOverrideField,
  RegistryPanel,
  registryOverrideMissing,
  type RegistryOverride,
} from '@/components/company-integrity/admin/IdentityChecks';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { superAdminCompanyClaimsService } from '@/services/company-claim.service';
import {
  CLAIM_DOCUMENT_LABEL,
  CLAIM_RELATIONSHIP_LABEL,
  CLAIM_SUBJECT_LABEL,
  type ClaimDecision,
  type ClaimDetail,
  type ClaimEvent,
} from '@/types/company-claim';
import { REGISTRY_FLAG_CODES, registryRedFlagOf } from '@/types/company-integrity';
import AuditHistoryLink from '@/components/audit/AuditHistoryLink';

/**
 * One company claim: what the claimant declared next to what the company
 * has on file, the documents (each opening is logged), every signal a
 * reviewer weighs, the timeline, and the decisions.
 */

const EVENT_LABEL: Record<ClaimEvent['type'], string> = {
  SUBMITTED: 'Claim submitted',
  INFO_REQUESTED: 'More information requested',
  RESUBMITTED: 'Claimant sent the information',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  LINK_RESENT: 'Link sent again',
  ONBOARDING_OTP_SENT: 'Account set-up: code emailed',
  COMPLETED: 'Account set up — company handed over',
  NOTE: 'Note',
  DOCUMENT_VIEWED: 'Document opened',
};

export default function CompanyClaimPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = usePermissions();
  const canDecide = can(PERM.COMPANY_CLAIMS_DECIDE);
  const canDocs = can(PERM.COMPANY_CLAIMS_DOCUMENTS);
  const qc = useQueryClient();
  const [modal, setModal] = useState<'approve' | 'reject' | 'info' | 'note' | null>(null);
  const [resending, setResending] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['company-claims', 'detail', id],
    queryFn: () => superAdminCompanyClaimsService.detail(id),
    enabled: Boolean(id),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['company-claims'] });

  const back = { href: ROUTES.SUPER_ADMIN.COMPANY_CLAIMS, label: 'Company Claims' };
  if (isLoading) {
    return (
      <XjPage title="Company claim" permission={PERM.COMPANY_CLAIMS_VIEW} back={back}>
        <Loading />
      </XjPage>
    );
  }
  if (error || !data) {
    return (
      <XjPage title="Company claim" permission={PERM.COMPANY_CLAIMS_VIEW} back={back}>
        <ErrorBox error={error} onRetry={() => refetch()} />
      </XjPage>
    );
  }

  const { claim, company, owner, ownerStats, documents, events, otherClaims } = data;
  const reviewable = claim.status === 'SUBMITTED' || claim.status === 'RESUBMITTED';
  const rejectable = reviewable || claim.status === 'INFO_REQUESTED' || claim.status === 'APPROVED';
  const linkToResend = claim.status === 'INFO_REQUESTED' || claim.status === 'APPROVED';

  const resend = async () => {
    const ok = await confirmDialog({
      title:
        claim.status === 'APPROVED'
          ? 'Send the set-up link again'
          : 'Send the information link again',
      message: `A new link goes to ${claim.email}; the old one stops working.`,
      confirmLabel: 'Send',
    });
    if (!ok) return;
    setResending(true);
    try {
      await superAdminCompanyClaimsService.resendLink(claim.id);
      showToast.success('Link sent');
      await refresh();
    } catch (e) {
      showToast.error(errMsg(e));
    } finally {
      setResending(false);
    }
  };

  return (
    <XjPage
      title={
        <span className="flex flex-wrap items-center gap-2">
          Claim <span className="font-mono">{claim.reference}</span>
          <ClaimStatusBadge status={claim.status} />
          <AuditHistoryLink kind="record" id={claim.id} entity="CompanyClaim" />
        </span>
      }
      description={`${company.companyName} · ${CLAIM_SUBJECT_LABEL[claim.subject]} · submitted ${fmtDateTime(claim.createdAt)}`}
      permission={PERM.COMPANY_CLAIMS_VIEW}
      back={back}
      actions={
        canDecide && (
          <>
            {reviewable && (
              <>
                <Button
                  size="sm"
                  leftIcon={<CheckCircle2 className="h-4 w-4" />}
                  onClick={() => setModal('approve')}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Send className="h-4 w-4" />}
                  onClick={() => setModal('info')}
                >
                  Ask for more
                </Button>
              </>
            )}
            {rejectable && (
              <Button
                size="sm"
                variant="destructive"
                leftIcon={<XCircle className="h-4 w-4" />}
                onClick={() => setModal('reject')}
              >
                {claim.status === 'APPROVED' ? 'Withdraw approval' : 'Reject'}
              </Button>
            )}
            {linkToResend && (
              <Button
                size="sm"
                variant="outline"
                isLoading={resending}
                leftIcon={<RotateCw className="h-4 w-4" />}
                onClick={resend}
              >
                Resend link
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<MessageSquarePlus className="h-4 w-4" />}
              onClick={() => setModal('note')}
            >
              Note
            </Button>
          </>
        )
      }
    >
      <Signals data={data} />
      <IntegritySection data={data} />

      {claim.status === 'APPROVED' && (
        <Notice tone="info">
          Approved {fmtDateTime(claim.approvedAt)} by {claim.reviewerName ?? 'a reviewer'}. The
          claimant&apos;s set-up link{' '}
          {claim.onboardLinkActive
            ? `works until ${fmtDateTime(claim.onboardTokenExpiresAt)}`
            : 'has expired — send it again'}
          .{claim.accountSetupStarted ? ` They started the set-up with ${claim.pendingEmail}.` : ''}
        </Notice>
      )}
      {claim.status === 'INFO_REQUESTED' && (
        <Notice tone="info">
          Waiting for the claimant. Their link{' '}
          {claim.infoLinkActive
            ? `works until ${fmtDateTime(claim.infoTokenExpiresAt)}`
            : 'has expired — send it again'}
          .
        </Notice>
      )}
      {(claim.status === 'REJECTED' || claim.status === 'CANCELLED') && claim.decisionMessage && (
        <Notice tone="error">
          <span className="font-medium">Told the claimant:</span> {claim.decisionMessage}
        </Notice>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Claimant">
          <KV
            cols={2}
            items={[
              ['Name', `${claim.firstName} ${claim.lastName}`],
              [
                'Email',
                <span key="e" className="flex items-center gap-1">
                  {claim.email}
                  {claim.emailDomainMatch && (
                    <BadgeCheck
                      className="h-4 w-4 text-emerald-600"
                      aria-label="On the company's domain"
                    />
                  )}
                </span>,
              ],
              ['Mobile', claim.mobileNumber],
              ['Designation', claim.designation],
              ['Role', CLAIM_RELATIONSHIP_LABEL[claim.relationship]],
              [
                'LinkedIn',
                claim.linkedinUrl ? (
                  <a
                    href={claim.linkedinUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className={T.link}
                  >
                    Profile <ExternalLink className="inline h-3 w-3" />
                  </a>
                ) : (
                  '—'
                ),
              ],
            ]}
          />
          {claim.message && (
            <div className="mt-4 rounded-lg bg-[var(--bg-secondary)] p-3 text-sm whitespace-pre-line text-[var(--text)]">
              {claim.message}
            </div>
          )}
        </Section>

        <Section
          title="Company"
          actions={
            <div className="flex gap-3 text-xs">
              {company.slug && (
                <Link
                  href={ROUTES.PUBLIC.COMPANY_PUBLIC(company.slug)}
                  target="_blank"
                  className={T.link}
                >
                  Public page <ExternalLink className="inline h-3 w-3" />
                </Link>
              )}
              {company.origin === 'EXTERNAL' && (
                <Link href={`${ROUTES.SUPER_ADMIN.XJ_COMPANIES}/${company.id}`} className={T.link}>
                  In External Jobs
                </Link>
              )}
            </div>
          }
        >
          <div className="mb-3 flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--bg-secondary)]">
              {company.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={company.logo} alt="" className="h-full w-full object-contain" />
              ) : (
                <Building2 className="h-5 w-5 text-[var(--text-muted)]" />
              )}
            </span>
            <div>
              <div className="font-semibold text-[var(--text)]">{company.companyName}</div>
              <div className="text-xs text-[var(--text-muted)]">
                {company.claimStatus === 'UNCLAIMED' ? 'Unclaimed profile' : 'Registered'} ·{' '}
                {company.isVerified ? 'verified' : 'not verified'}
                {company.website ? ` · ${company.website}` : ''}
              </div>
            </div>
          </div>
          <CompareTable
            rows={[
              ['Name', claim.legalName, company.companyName],
              [
                'GSTIN',
                claim.hasGst ? claim.gstNumber : `None — ${claim.noGstReason ?? ''}`,
                company.gstNumber,
              ],
              ['PAN', claim.panNumber, company.panNumber],
              ['CIN', claim.cinNumber, company.cinNumber],
              ['LLPIN', claim.llpinNumber, null],
              ['Website', claim.website, company.website],
              [
                'Address',
                [claim.addressLine1, claim.addressLine2, claim.city, claim.state, claim.pincode]
                  .filter(Boolean)
                  .join(', '),
                [company.city, company.state].filter(Boolean).join(', ') || null,
              ],
            ]}
          />
        </Section>
      </div>

      {owner && (
        <Section
          title="The company's current account"
          description="A completed claim hands this account to the claimant: new email, mobile and password; every session, passkey, MFA setting, social sign-in and webhook of the current holder is removed."
        >
          <KV
            cols={3}
            items={[
              ['Holder', `${owner.firstName ?? ''} ${owner.lastName ?? ''}`.trim() || '—'],
              ['Email', `${owner.email}${owner.isEmailVerified ? '' : ' (unverified)'}`],
              ['Mobile', owner.mobileNumber ?? '—'],
              ['Registered', fmtDateTime(owner.createdAt)],
              ['Last sign-in', fmtDateTime(owner.lastLoginAt)],
              [
                'State',
                owner.isSuspended ? 'Suspended' : owner.isActive ? 'Active' : 'Deactivated',
              ],
              ['Team seats and invites', String(ownerStats?.teamSeats ?? 0)],
              ['Jobs posted', String(ownerStats?.nativeJobs ?? 0)],
              ['Pending verification requests', String(ownerStats?.pendingVerifications ?? 0)],
            ]}
          />
        </Section>
      )}

      <Section
        title="Documents"
        description={
          canDocs
            ? 'Each opening is logged on the timeline. Links work for 5 minutes.'
            : "You don't have permission to open documents."
        }
      >
        {documents.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">No documents.</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <FileText className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--text)]">
                      {d.label ?? CLAIM_DOCUMENT_LABEL[d.kind]}
                      {d.round > 0 && (
                        <span className="ml-2 text-xs font-normal text-[var(--text-muted)]">
                          information round {d.round}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-xs text-[var(--text-muted)]">
                      {d.fileName} · {fmtBytes(d.sizeBytes)} · {fmtDateTime(d.createdAt)}
                    </div>
                    {d.sameFileElsewhere &&
                      d.sameFileElsewhere.claims + d.sameFileElsewhere.verifications > 0 && (
                        <div className="text-xs font-medium text-red-700">
                          The same file was sent with{' '}
                          {[
                            d.sameFileElsewhere.claims
                              ? `${d.sameFileElsewhere.claims} other claim(s)`
                              : null,
                            d.sameFileElsewhere.verifications
                              ? `${d.sameFileElsewhere.verifications} verification request(s)`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' and ')}
                          .
                        </div>
                      )}
                    <ForensicsSummary forensics={d.forensics ?? null} />
                  </div>
                </div>
                {canDocs && (
                  <OpenDocument claimId={claim.id} documentId={d.id} onOpened={refresh} />
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {claim.requestedItems.length > 0 && (
        <Section
          title={`Information round ${claim.infoRound}`}
          description={claim.decisionMessage ?? undefined}
        >
          <ul className="space-y-3 text-sm">
            {claim.requestedItems.map((item) => {
              const answer = claim.infoResponses?.[item.id];
              const doc = documents.find((d) => d.requestItemId === item.id);
              return (
                <li key={item.id} className="rounded-lg border border-[var(--border)] p-3">
                  <div className="font-medium text-[var(--text)]">
                    {item.label}{' '}
                    <span className="text-xs font-normal text-[var(--text-muted)]">
                      ({item.type === 'DOCUMENT' ? 'document' : 'answer'})
                    </span>
                  </div>
                  {item.hint && <div className="text-xs text-[var(--text-muted)]">{item.hint}</div>}
                  <div className="mt-1 text-[var(--text-secondary)]">
                    {item.type === 'TEXT' ? (
                      (answer ?? <span className="text-[var(--text-muted)]">Not answered yet</span>)
                    ) : doc ? (
                      `Sent: ${doc.fileName}`
                    ) : (
                      <span className="text-[var(--text-muted)]">Not sent yet</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Timeline">
          <ol className="space-y-3">
            {events.map((e) => (
              <li key={e.id} className="text-sm">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium text-[var(--text)]">{EVENT_LABEL[e.type]}</span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {fmtDateTime(e.createdAt)}
                    {e.actorName ? ` · ${e.actorName}` : ''}
                  </span>
                </div>
                {e.type === 'DOCUMENT_VIEWED' && typeof e.data?.fileName === 'string' && (
                  <div className="text-xs text-[var(--text-muted)]">{e.data.fileName}</div>
                )}
                {e.message && (
                  <div className="mt-0.5 whitespace-pre-line text-[var(--text-secondary)]">
                    {e.message}
                  </div>
                )}
                {e.note && (
                  <div className="mt-0.5 rounded bg-amber-50 px-2 py-1 text-xs whitespace-pre-line text-amber-900">
                    Internal: {e.note}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </Section>
        <Section title="Other claims for this company">
          {otherClaims.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">None.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {otherClaims.map((o) => (
                <li
                  key={o.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                >
                  <div>
                    <Link
                      href={ROUTES.SUPER_ADMIN.COMPANY_CLAIM(o.id)}
                      className={`${T.link} font-mono`}
                    >
                      {o.reference}
                    </Link>{' '}
                    <span className="text-[var(--text-secondary)]">
                      {o.firstName} {o.lastName} · {o.email}
                    </span>
                  </div>
                  <ClaimStatusBadge status={o.status} />
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {modal === 'approve' && (
        <ApproveModal data={data} onClose={() => setModal(null)} onDone={refresh} />
      )}
      {modal === 'reject' && (
        <RejectModal data={data} onClose={() => setModal(null)} onDone={refresh} />
      )}
      {modal === 'info' && (
        <InfoModal data={data} onClose={() => setModal(null)} onDone={refresh} />
      )}
      {modal === 'note' && (
        <NoteModal claimId={claim.id} onClose={() => setModal(null)} onDone={refresh} />
      )}
    </XjPage>
  );
}

function Signals({ data }: { data: ClaimDetail }) {
  const { signals, claim, otherClaims } = data;
  const open = otherClaims.filter((o) =>
    ['SUBMITTED', 'INFO_REQUESTED', 'RESUBMITTED', 'APPROVED'].includes(o.status),
  );
  const items: Array<{ tone: 'error' | 'warning' | 'success' | 'info'; text: ReactNode }> = [];
  const active = !['COMPLETED', 'REJECTED', 'EXPIRED', 'CANCELLED'].includes(claim.status);
  if (active && !signals.claimable && signals.claimBlock) {
    items.push({ tone: 'error', text: `Can't be approved: ${signals.claimBlock}` });
  }
  if (active && signals.ownerChanged) {
    items.push({
      tone: 'error',
      text: "The company's owner account changed after this claim was made. Reject it and ask for a new claim.",
    });
  }
  for (const clash of signals.legalClashes) {
    items.push({
      tone: 'error',
      text: (
        <>
          {clash.gstNumber === claim.gstNumber
            ? `GSTIN ${clash.gstNumber}`
            : `CIN ${clash.cinNumber}`}{' '}
          is on another company:{' '}
          {clash.slug ? (
            <Link
              href={ROUTES.PUBLIC.COMPANY_PUBLIC(clash.slug)}
              target="_blank"
              className="underline"
            >
              {clash.companyName}
            </Link>
          ) : (
            clash.companyName
          )}
          . Resolve that before approving.
        </>
      ),
    });
  }
  if (signals.currentGstMismatch) {
    items.push({
      tone: 'warning',
      text: "The company's profile lists a different GSTIN. Approving replaces it with the claim's.",
    });
  }
  if (open.length) {
    items.push({
      tone: 'warning',
      text: `${open.length} other open claim(s) for this company. Completing one cancels the rest.`,
    });
  }
  if (signals.sameEmailOtherCompanies > 0) {
    items.push({
      tone: 'warning',
      text: `This email has claimed ${signals.sameEmailOtherCompanies} other compan${signals.sameEmailOtherCompanies === 1 ? 'y' : 'ies'}.`,
    });
  }
  items.push(
    signals.emailDomainMatch
      ? { tone: 'success', text: "The claimant's email is on the company's own domain." }
      : {
          tone: 'info',
          text: "The claimant's email isn't on the company's domain: check the authorisation.",
        },
  );
  return (
    <div className="space-y-2">
      {items.map((s, i) => (
        <Notice key={i} tone={s.tone}>
          {s.text}
        </Notice>
      ))}
    </div>
  );
}

/** Company integrity: what the numbers, the registry and the claimant's details say. */
function IntegritySection({ data }: { data: ClaimDetail }) {
  const qc = useQueryClient();
  const { signals, claim } = data;
  if (!signals.identityChecks) return null;
  const items: Array<{ tone: 'error' | 'warning' | 'success' | 'info'; text: ReactNode }> = [];
  for (const p of signals.panClashes ?? []) {
    items.push({
      tone: p.isVerified ? 'error' : 'warning',
      text: (
        <>
          The PAN is also on{' '}
          {p.slug ? (
            <Link href={ROUTES.PUBLIC.COMPANY_PUBLIC(p.slug)} target="_blank" className="underline">
              {p.companyName}
            </Link>
          ) : (
            p.companyName
          )}
          {p.isVerified
            ? ', which is verified (the same legal entity): approving is refused.'
            : ' (the same legal entity): one of them is a duplicate.'}
        </>
      ),
    });
  }
  if (signals.emailRisk?.disposable) {
    items.push({ tone: 'error', text: 'The claimant used a throwaway email address.' });
  } else if (signals.emailRisk?.freeMail) {
    items.push({
      tone: 'info',
      text: `The claimant used a personal email (${signals.emailRisk.domain}), not one on a company domain.`,
    });
  }
  if ((signals.ipReuse ?? 0) > 0) {
    items.push({
      tone: 'warning',
      text: `${signals.ipReuse} other claim(s) in 90 days came from the same connection with other email addresses.`,
    });
  }
  if (typeof signals.legalNameMatch === 'number' && signals.legalNameMatch < 60) {
    items.push({
      tone: 'warning',
      text: `The registered name "${claim.legalName}" is only ${signals.legalNameMatch}% like the company's name: check it is the same business.`,
    });
  }
  if (signals.domain) {
    if (signals.domain.resolves === false) {
      items.push({
        tone: 'warning',
        text: `The company domain ${signals.domain.domain} doesn't resolve: there is no website or service on it.`,
      });
    } else if (signals.domain.hasMail === false) {
      items.push({
        tone: 'info',
        text: `The company domain ${signals.domain.domain} has no mail servers.`,
      });
    }
  }
  if (signals.integrityStatus && signals.integrityStatus !== 'CLEAR') {
    items.push({
      tone: signals.integrityStatus === 'RESTRICTED' ? 'error' : 'warning',
      text:
        signals.integrityStatus === 'RESTRICTED'
          ? 'The company is restricted by the integrity team.'
          : 'The company is held for an identity check (its jobs paused, its page hidden). Completing this claim clears the hold.',
    });
  }
  for (const c of signals.openCases ?? []) {
    items.push({
      tone: 'warning',
      text: (
        <>
          Open integrity case{' '}
          <Link
            href={ROUTES.SUPER_ADMIN.COMPANY_INTEGRITY_CASE(c.id)}
            target="_blank"
            className="font-mono underline"
          >
            {c.reference}
          </Link>{' '}
          ({c.kind.toLowerCase().replace(/_/g, ' ')}, {c.severity.toLowerCase()}).
        </>
      ),
    });
  }
  return (
    <Section
      title="Company integrity"
      description="What the numbers, the GST registry and the claimant's details say."
    >
      {items.length > 0 && (
        <div className="mb-4 space-y-2">
          {items.map((s, i) => (
            <Notice key={i} tone={s.tone}>
              {s.text}
            </Notice>
          ))}
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <IdentityChecks checks={signals.identityChecks} />
        {claim.gstNumber && (
          <RegistryPanel
            gstin={claim.gstNumber}
            record={signals.registry ?? null}
            configured={Boolean(signals.registryConfigured)}
            onCheck={async (force) => {
              const record = await superAdminCompanyClaimsService.registry(claim.id, force);
              // The approve dialog reads the claim: a red flag shows there too
              void qc.invalidateQueries({ queryKey: ['company-claims', 'detail', claim.id] });
              return record;
            }}
          />
        )}
      </div>
    </Section>
  );
}

function CompareTable({ rows }: { rows: Array<[string, string | null, string | null]> }) {
  return (
    <div className="overflow-x-auto">
      {/* Scrolls sideways on a phone instead of running off the page */}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-[var(--text-secondary)]">
            <th className="py-1 pr-3 font-medium" />
            <th className="py-1 pr-3 font-medium">Declared in the claim</th>
            <th className="py-1 font-medium">On the company now</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, declared, current]) => {
            const differs = Boolean(
              declared && current && declared.toLowerCase() !== current.toLowerCase(),
            );
            return (
              <tr key={label} className="border-t border-[var(--border)] align-top">
                <td className="py-1.5 pr-3 text-xs text-[var(--text-secondary)]">{label}</td>
                <td className="py-1.5 pr-3 break-words text-[var(--text)]">{declared || '—'}</td>
                <td
                  className={`py-1.5 break-words ${differs ? 'text-amber-700' : 'text-[var(--text-muted)]'}`}
                >
                  {current || '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function OpenDocument({
  claimId,
  documentId,
  onOpened,
}: {
  claimId: string;
  documentId: string;
  onOpened: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      // The API sends the file itself; there is no storage link to hand out
      await openDocumentInNewTab(() =>
        superAdminCompanyClaimsService.documentBlob(claimId, documentId),
      );
      onOpened();
    } catch (e) {
      showToast.error(errMsg(e, "The document couldn't be opened"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      size="sm"
      variant="outline"
      isLoading={busy}
      leftIcon={<ExternalLink className="h-4 w-4" />}
      onClick={open}
    >
      Open
    </Button>
  );
}

function useDecide(claimId: string, onDone: () => void, onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const decide = async (body: ClaimDecision, success: string, onFail?: (e: unknown) => void) => {
    setBusy(true);
    try {
      await superAdminCompanyClaimsService.decide(claimId, body);
      showToast.success(success);
      onDone();
      onClose();
    } catch (e) {
      onFail?.(e);
      showToast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, decide };
}

function ApproveModal({
  data,
  onClose,
  onDone,
}: {
  data: ClaimDetail;
  onClose: () => void;
  onDone: () => void;
}) {
  const { claim, company, ownerStats } = data;
  const takeover = claim.subject === 'REGISTERED_ACCOUNT';
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const [removeTeam, setRemoveTeam] = useState(true);
  // A GST registry red flag: approving takes an explicit override and reason
  const [serverFlag, setServerFlag] = useState<string | null>(null);
  const [registry, setRegistry] = useState<RegistryOverride>({ override: false, note: '' });
  const registryFlag = registryRedFlagOf(data.signals.registry) ?? serverFlag;
  const { busy, decide } = useDecide(claim.id, onDone, onClose);
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`Approve the claim for ${company.companyName}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy}
            disabled={registryOverrideMissing(registryFlag, registry)}
            leftIcon={<CheckCircle2 className="h-4 w-4" />}
            onClick={() =>
              decide(
                {
                  decision: 'APPROVE',
                  message: message.trim() || undefined,
                  removeTeamMembers: removeTeam,
                  note: note.trim() || undefined,
                  ...(registryFlag && registry.override
                    ? { registryOverride: true, registryOverrideNote: registry.note.trim() }
                    : {}),
                },
                'Approved: the claimant was emailed the set-up link',
                (e) => {
                  // The registry answered against it just now: show the override
                  const code = (e as { code?: string }).code;
                  if (code && REGISTRY_FLAG_CODES.includes(code)) setServerFlag(errMsg(e));
                },
              )
            }
          >
            Approve
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {registryFlag && (
          <RegistryOverrideField flag={registryFlag} value={registry} onChange={setRegistry} />
        )}
        <Notice tone={takeover ? 'warning' : 'info'}>
          {takeover
            ? `${claim.firstName} ${claim.lastName} gets a link to set up the company's sign-in. When they finish, the company's existing account takes their email, mobile and password, everyone signed in to it is signed out, and the company is verified.`
            : `${claim.firstName} ${claim.lastName} gets a link to set up the company's account. When they finish, the company is theirs and verified.`}{' '}
          The link works for 7 days and can be sent again.
        </Notice>
        {takeover && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-primary mt-0.5 h-4 w-4"
              checked={removeTeam}
              onChange={(e) => setRemoveTeam(e.target.checked)}
            />
            <span>
              Remove the company&apos;s current team seats and invites ({ownerStats?.teamSeats ?? 0}
              )
              <span className="block text-xs text-[var(--text-muted)]">
                Recommended: the new owner can invite their own team.
              </span>
            </span>
          </label>
        )}
        <Field label="Message to the claimant (optional, in the approval email)">
          <textarea
            rows={3}
            maxLength={1000}
            className={textareaCls}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </Field>
        <Field label="Internal note (optional)">
          <textarea
            rows={2}
            maxLength={2000}
            className={textareaCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

function RejectModal({
  data,
  onClose,
  onDone,
}: {
  data: ClaimDetail;
  onClose: () => void;
  onDone: () => void;
}) {
  const { claim } = data;
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const { busy, decide } = useDecide(claim.id, onDone, onClose);
  const ok = message.trim().length >= 10;
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={claim.status === 'APPROVED' ? 'Withdraw the approval' : 'Reject the claim'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            isLoading={busy}
            disabled={!ok}
            onClick={() =>
              decide(
                { decision: 'REJECT', message: message.trim(), note: note.trim() || undefined },
                'Rejected: the claimant was emailed',
              )
            }
          >
            Reject
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {claim.status === 'APPROVED' && (
          <Notice tone="warning">The set-up link stops working at once.</Notice>
        )}
        <Field
          label="Reason (sent to the claimant)"
          hint="At least 10 characters. Be specific about what didn't check out."
        >
          <textarea
            rows={4}
            maxLength={1000}
            className={textareaCls}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </Field>
        <Field label="Internal note (optional)">
          <textarea
            rows={2}
            maxLength={2000}
            className={textareaCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

interface DraftItem {
  type: 'DOCUMENT' | 'TEXT';
  label: string;
  hint: string;
}

const ITEM_PRESETS: DraftItem[] = [
  {
    type: 'DOCUMENT',
    label: 'Authorisation letter on company letterhead',
    hint: 'Signed by a director, partner or the owner, naming you.',
  },
  { type: 'DOCUMENT', label: 'Clearer copy of the GST certificate', hint: 'All pages, readable.' },
  { type: 'DOCUMENT', label: 'Board resolution or partnership authority', hint: '' },
  {
    type: 'TEXT',
    label: 'Your work email on the company domain',
    hint: 'We may send a code to confirm it.',
  },
];

function InfoModal({
  data,
  onClose,
  onDone,
}: {
  data: ClaimDetail;
  onClose: () => void;
  onDone: () => void;
}) {
  const { claim } = data;
  const [message, setMessage] = useState('');
  const [note, setNote] = useState('');
  const [items, setItems] = useState<DraftItem[]>([{ type: 'DOCUMENT', label: '', hint: '' }]);
  const { busy, decide } = useDecide(claim.id, onDone, onClose);
  const valid =
    message.trim().length >= 10 &&
    items.length > 0 &&
    items.every((i) => i.label.trim().length >= 3 && !/[<>]/.test(i.label + i.hint));
  const update = (index: number, patch: Partial<DraftItem>) =>
    setItems((list) => list.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="xl"
      title="Ask the claimant for more"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy}
            disabled={!valid}
            leftIcon={<Send className="h-4 w-4" />}
            onClick={() =>
              decide(
                {
                  decision: 'REQUEST_INFO',
                  message: message.trim(),
                  items: items.map((i) => ({
                    type: i.type,
                    label: i.label.trim(),
                    hint: i.hint.trim() || undefined,
                  })),
                  note: note.trim() || undefined,
                },
                'Sent: the claimant was emailed a link',
              )
            }
          >
            Send request
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field
          label="Message to the claimant"
          hint="At least 10 characters. Explain what's missing and why."
        >
          <textarea
            rows={3}
            maxLength={1000}
            className={textareaCls}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </Field>
        <div>
          <p className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
            What they must send (each is required; they get 14 days)
          </p>
          <div className="space-y-3">
            {items.map((item, i) => (
              <div
                key={i}
                className="grid gap-2 rounded-lg border border-[var(--border)] p-3 sm:grid-cols-[150px_1fr_auto]"
              >
                <Select
                  size="sm"
                  value={item.type}
                  onChange={(v) => update(i, { type: v === 'TEXT' ? 'TEXT' : 'DOCUMENT' })}
                  options={[
                    { value: 'DOCUMENT', label: 'A document' },
                    { value: 'TEXT', label: 'An answer' },
                  ]}
                />
                <div className="space-y-2">
                  <input
                    className={inputCls}
                    placeholder="What you need, e.g. Authorisation letter"
                    maxLength={120}
                    value={item.label}
                    onChange={(e) => update(i, { label: e.target.value })}
                  />
                  <input
                    className={inputCls}
                    placeholder="A hint for the claimant (optional)"
                    maxLength={300}
                    value={item.hint}
                    onChange={(e) => update(i, { hint: e.target.value })}
                  />
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Remove"
                  disabled={items.length === 1}
                  onClick={() => setItems((list) => list.filter((_, idx) => idx !== i))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-4 w-4" />}
              disabled={items.length >= 10}
              onClick={() =>
                setItems((list) => [...list, { type: 'DOCUMENT', label: '', hint: '' }])
              }
            >
              Add
            </Button>
            {ITEM_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                disabled={items.length >= 10}
                className="rounded-full border border-[var(--border)] px-3 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] disabled:opacity-50"
                onClick={() =>
                  setItems((list) => {
                    const blank = list.findIndex((x) => !x.label.trim());
                    if (blank >= 0) return list.map((x, idx) => (idx === blank ? { ...p } : x));
                    return [...list, { ...p }];
                  })
                }
              >
                + {p.label}
              </button>
            ))}
          </div>
        </div>
        <Field label="Internal note (optional)">
          <textarea
            rows={2}
            maxLength={2000}
            className={textareaCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

function NoteModal({
  claimId,
  onClose,
  onDone,
}: {
  claimId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await superAdminCompanyClaimsService.note(claimId, note.trim());
      showToast.success('Note added');
      onDone();
      onClose();
    } catch (e) {
      showToast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Internal note"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy} disabled={note.trim().length < 2} onClick={save}>
            Add note
          </Button>
        </div>
      }
    >
      <Field label="Only reviewers see notes">
        <textarea
          rows={4}
          maxLength={2000}
          className={textareaCls}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </Modal>
  );
}
