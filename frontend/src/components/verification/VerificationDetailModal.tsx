'use client';

import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  ExternalLink,
  Lock,
  MinusCircle,
  XCircle,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Avatar from '@/components/ui/Avatar';
import Skeleton from '@/components/ui/Skeleton';
import EmployerTypeTags from '@/components/employer/EmployerTypeTags';
import VerificationDocumentButton from '@/components/verification/VerificationDocumentButton';
import VerificationTimeline from '@/components/verification/VerificationTimeline';
import ApprovalChainSection from '@/components/verification/ApprovalChainSection';
import IdentityChecks, {
  ForensicsSummary,
  RegistryPanel,
} from '@/components/company-integrity/admin/IdentityChecks';
import { reasonLabel } from '@/types/company-integrity';
import { verificationService } from '@/services/verification.service';
import { useAuthStore } from '@/store/auth.store';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { formatDate } from '@/lib/utils';
import {
  COMPANY_DOCUMENT_LABEL,
  ID_DOCUMENT_OPTIONS,
  STATUS_META,
  VERIFICATION_TYPE_LABELS,
  displayStatus,
  isOpen,
  slaState,
} from '@/lib/verification';
import { CLAIM_RELATIONSHIP_LABEL, type ClaimRelationship } from '@/types/company-claim';
import type { VerificationDetail, VerificationRequest } from '@/types/verification';
import type { ApiError } from '@/types/api';

/** The public GSTIN search (needs a captcha, so it's a link, not an API call). */
const GST_PORTAL_SEARCH = 'https://services.gst.gov.in/services/searchtp';

const DATA_LABELS: Record<string, string> = {
  gstNumber: 'GSTIN',
  legalName: 'Legal name (as entered)',
  documentType: 'ID document',
  fullName: 'Name on the document',
  role: 'Their role at the company',
  companyName: 'Company',
  designation: 'Designation',
  startDate: 'From',
  endDate: 'To',
  hrEmail: 'HR email',
  notes: 'Notes from the user',
};

type CheckState = 'ok' | 'warn' | 'bad' | 'na';

function Check({ state, children }: { state: CheckState; children: React.ReactNode }) {
  const Icon =
    state === 'ok'
      ? CheckCircle2
      : state === 'bad'
        ? XCircle
        : state === 'warn'
          ? AlertTriangle
          : MinusCircle;
  const color =
    state === 'ok'
      ? 'text-[var(--success)]'
      : state === 'bad'
        ? 'text-[var(--error)]'
        : state === 'warn'
          ? 'text-[var(--warning)]'
          : 'text-[var(--text-muted)]';
  return (
    <li className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} aria-hidden />
      <span>{children}</span>
    </li>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Signals({ detail }: { detail: VerificationDetail }) {
  const { signals } = detail;
  const g = signals.gstin;
  return (
    <ul className="space-y-1.5">
      {!signals.typeAllowedForRole && (
        <Check state="bad">
          This kind of verification proves nothing for this account (employment verification is for
          candidates). Reject it and ask for GST or identity verification.
        </Check>
      )}
      {g && (
        <>
          <Check state={g.problem ? 'bad' : 'ok'}>
            {g.problem ?? 'GSTIN is well formed and its check digit is right'}
          </Check>
          <Check
            state={g.matchesProfileGstin === null ? 'na' : g.matchesProfileGstin ? 'ok' : 'warn'}
          >
            {g.matchesProfileGstin === null
              ? 'The company profile has no GSTIN to compare'
              : g.matchesProfileGstin
                ? 'Matches the GSTIN on the company profile'
                : 'Differs from the GSTIN on the company profile (approval replaces it)'}
          </Check>
          <Check state={g.matchesProfilePan === null ? 'na' : g.matchesProfilePan ? 'ok' : 'bad'}>
            {g.matchesProfilePan === null
              ? 'No PAN on the profile to compare (approval fills it from the GSTIN)'
              : g.matchesProfilePan
                ? 'The PAN inside the GSTIN matches the profile PAN'
                : "The PAN inside the GSTIN isn't the profile PAN — approval is blocked until it's corrected"}
          </Check>
          <Check state={g.heldBy ? 'bad' : 'ok'}>
            {g.heldBy ? (
              <>
                Already held by{' '}
                {g.heldBy.slug ? (
                  <Link
                    href={`/companies/${g.heldBy.slug}`}
                    target="_blank"
                    className="text-primary hover:underline"
                  >
                    {g.heldBy.companyName}
                  </Link>
                ) : (
                  g.heldBy.companyName
                )}{' '}
                ({g.heldBy.owned ? 'a registered account' : 'an unclaimed company page'}). Resolve
                the duplicate before approving.
              </>
            ) : (
              'No other company on Hire Adda holds this GSTIN'
            )}
          </Check>
          <Check state={g.sameGstinElsewhere > 0 ? 'warn' : 'ok'}>
            {g.sameGstinElsewhere > 0
              ? `${g.sameGstinElsewhere} request(s) from other accounts use this GSTIN`
              : 'No other account has asked to verify this GSTIN'}
          </Check>
          {g.value && (
            <li className="pl-6 text-sm">
              <a
                href={GST_PORTAL_SEARCH}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary inline-flex items-center gap-1 hover:underline"
              >
                Look up {g.value} on the GST portal <ExternalLink className="h-3 w-3" />
              </a>
              <span className="text-[var(--text-muted)]">
                {' '}
                — check that the legal name and status match the certificate.
              </span>
            </li>
          )}
        </>
      )}
      <Check state={signals.sameDocumentElsewhere > 0 ? 'warn' : 'ok'}>
        {signals.sameDocumentElsewhere > 0
          ? `The same file was sent with ${signals.sameDocumentElsewhere} request(s) from other accounts`
          : 'The document was not sent from any other account'}
      </Check>
      {detail.request.type === 'IDENTITY' && detail.request.data?.documentType === 'AADHAAR' && (
        // We ask for the masked Aadhaar: the full number isn't ours to keep
        <Check state="na">
          Aadhaar: check by eye that it is masked, with only the last 4 digits of the number
          showing. If the whole number shows, ask for changes and a masked copy (the new file
          replaces this one).
        </Check>
      )}
      {signals.candidateIdentity && <CandidateIdentityCheck info={signals.candidateIdentity} />}
      {signals.employment && <EmploymentChecks e={signals.employment} />}
      {signals.identityProof && <IdentityProofChecks detail={detail} />}
      {signals.workEmail && <WorkEmailCheck workEmail={signals.workEmail} />}
      <Check state={signals.account.emailVerified ? 'ok' : 'warn'}>
        Email {signals.account.emailVerified ? 'verified' : 'not verified'}; mobile{' '}
        {signals.account.mobileVerified ? 'verified' : 'not verified'}
      </Check>
      <Check state={signals.account.ageDays < 1 ? 'warn' : 'ok'}>
        Account created{' '}
        {signals.account.ageDays === 0 ? 'today' : `${signals.account.ageDays} day(s) ago`}
      </Check>
    </ul>
  );
}

/**
 * A candidate's identity request: the ID has to carry the account's name,
 * the one employers see beside "ID verified" (a later name change withdraws
 * the approval).
 */
function CandidateIdentityCheck({
  info,
}: {
  info: NonNullable<VerificationDetail['signals']['candidateIdentity']>;
}) {
  return (
    <>
      <Check state="na">
        Check by eye that the ID shows the account&apos;s name, <strong>{info.accountName}</strong>,
        and that its photo fits the person. Employers see &ldquo;ID verified&rdquo; beside this
        name; a name change later withdraws it.
      </Check>
      {info.nameOnDocument && (
        <Check state={info.nameDiffers ? 'warn' : 'ok'}>
          {info.nameDiffers
            ? `They typed "${info.nameOnDocument}" as the name on the ID, which isn't the account's name. Ask them to correct the account name first, or reject.`
            : 'The name they typed as on the ID matches the account’s name'}
        </Check>
      )}
    </>
  );
}

/**
 * A candidate's employment request: what proves the job. The former
 * employer's reply is evidence, never the decision: the address it went to
 * came from the candidate.
 */
function EmploymentChecks({ e }: { e: NonNullable<VerificationDetail['signals']['employment']> }) {
  const c = e.contact;
  const site = e.companyOnSite;
  const shown = e.companyName
    ? `“Employment verified at ${e.companyName}”`
    : '“Employment verified”';
  return (
    <>
      {!e.hasDocument && c?.response !== 'confirm' ? (
        <Check state="bad">
          Nothing proves this job yet: no document, and the company hasn&apos;t confirmed it. Ask
          for a document, or write to the company.
        </Check>
      ) : e.hasDocument ? (
        <Check state="na">
          Check by eye that the document is in the candidate&apos;s name and from{' '}
          {e.companyName ?? 'the company they named'}
          {e.designation ? `, for ${e.designation}` : ''}. Employers will see {shown}.
        </Check>
      ) : null}
      {c && (
        <>
          {c.candidatesOwn || c.disposable ? (
            <Check state="bad">
              We wrote to {c.email},{' '}
              {c.candidatesOwn ? 'the candidate’s own address' : 'a throwaway address'}: its reply
              proves nothing.
            </Check>
          ) : (
            <Check
              state={
                c.freeMail || e.contactMatchesCompany === false
                  ? 'warn'
                  : e.contactMatchesCompany
                    ? 'ok'
                    : 'na'
              }
            >
              {c.freeMail
                ? `We wrote to a personal mailbox (${c.email}): anyone could hold it, so its reply is weak evidence.`
                : e.contactMatchesCompany && site
                  ? `We wrote to ${c.email}, on ${site.companyName}'s website domain`
                  : e.contactMatchesCompany === false && site
                    ? `We wrote to ${c.email}, which isn't on ${site.companyName}'s website domain (${site.websiteDomain})`
                    : `We wrote to ${c.email} (no company website on Hire Adda to compare its domain with)`}
            </Check>
          )}
          <Check state={c.response === 'confirm' ? 'ok' : c.response === 'deny' ? 'bad' : 'na'}>
            {c.response === 'confirm'
              ? `They confirmed the employment${c.respondedAt ? ` on ${formatDate(c.respondedAt)}` : ''}${c.comments ? `: "${c.comments}"` : ''}. The reply doesn't approve it: you decide.`
              : c.response === 'deny'
                ? `They said the candidate didn't work there as claimed${c.respondedAt ? ` (${formatDate(c.respondedAt)})` : ''}${c.comments ? `: "${c.comments}"` : ''}`
                : `No reply yet${c.sentAt ? ` (written to on ${formatDate(c.sentAt)})` : ''}`}
          </Check>
        </>
      )}
      {e.onProfile !== null && (
        <Check state={e.onProfile ? 'ok' : 'warn'}>
          {e.onProfile
            ? `Their profile lists ${e.companyName} among their jobs`
            : `Their profile doesn't list ${e.companyName} among their jobs`}
        </Check>
      )}
      {e.profileExperience.length > 0 && (
        <li className="pl-6 text-xs break-words text-[var(--text-muted)]">
          Their profile lists:{' '}
          {e.profileExperience
            .slice(0, 6)
            .map((x) =>
              [x.company, x.role, [x.from, x.to].filter(Boolean).join(' – ')]
                .filter(Boolean)
                .join(', '),
            )
            .join(' · ')}
        </li>
      )}
    </>
  );
}

/**
 * A company request: whether a verified work email ties the account to the
 * company's website domain (its owner's or a teammate's counts too). Only
 * someone inside the company holds a mailbox on its own domain. A signal to
 * weigh, not a rule: plenty of small businesses use a personal mailbox.
 */
function WorkEmailCheck({
  workEmail: w,
}: {
  workEmail: NonNullable<VerificationDetail['signals']['workEmail']>;
}) {
  const theirs = w.domain ? `@${w.domain}` : 'their address';
  if (!w.websiteDomain) {
    return (
      <Check state="na">
        No website on the company profile to compare their email domain ({theirs}) with
      </Check>
    );
  }
  if (w.matchesWebsite) {
    return w.verified ? (
      <Check state="ok">
        Their verified email is on the company website&apos;s domain ({w.websiteDomain}): only
        someone inside the company has a mailbox there
      </Check>
    ) : (
      <Check state="warn">
        Their email is on the company website&apos;s domain ({w.websiteDomain}) but isn&apos;t
        verified yet, so it proves nothing until it is
      </Check>
    );
  }
  if (w.teamMatch) {
    return (
      <Check state="ok">
        A verified address of the company&apos;s owner or a teammate is on its website&apos;s domain
        ({w.websiteDomain}); theirs is {theirs}
      </Check>
    );
  }
  if (w.disposable) {
    return (
      <Check state="bad">
        A disposable email address ({theirs}), and nobody at the company has a verified address on{' '}
        {w.websiteDomain}
      </Check>
    );
  }
  return (
    <Check state="warn">
      {w.freeMail
        ? `A personal mailbox (${theirs}), and nobody at the company has a verified address on ${w.websiteDomain}. Common for small businesses: weigh it with the documents.`
        : `Their email domain (${theirs}) isn't the website's (${w.websiteDomain}), and nobody at the company has a verified address there. Check the website really is this company's.`}
    </Check>
  );
}

/**
 * An employer's identity request: what it has to prove (the API's
 * companyProofRules, enforced on approval). A company with a GSTIN is
 * verified with GST; one without sends its papers; the PAN on the profile
 * has to be there and fit the account.
 */
function IdentityProofChecks({ detail }: { detail: VerificationDetail }) {
  const proof = detail.signals.identityProof;
  if (!proof) return null;
  const papers = detail.signals.documents ?? [];
  const company = detail.user?.companyProfile ?? null;
  const panCardAttached = (detail.request.documents ?? []).some((d) => d.kind === 'COMPANY_PAN');
  return (
    <>
      {proof.gstRequired ? (
        <Check state="bad">
          This company has a GSTIN on its profile, so it is verified with GST, not identity. Reject
          this request: the employer can then ask for GST verification.
        </Check>
      ) : proof.documentsRequired ? (
        <Check state={proof.missing.length > 0 ? 'bad' : 'ok'}>
          {proof.missing.length > 0
            ? `A company account: identity also proves the company, and this request lacks ${proof.missing.join(' and ')}. Ask for changes.`
            : 'A company account: the company’s PAN card and registration certificate are attached, and the authorisation letter where their role needs one'}
        </Check>
      ) : proof.registeredName ? (
        // Identity for an individual checks only a personal ID: a company
        // that called itself an individual would pass on that alone
        <Check state="warn">
          An individual or proprietor account, but its name
          {company?.companyName ? ` “${company.companyName}”` : ''} ends in “{proof.registeredName}
          ”, which only a registered company or LLP may use. Identity for an individual checks only
          a personal ID: unless this is a proprietor&apos;s trade name, ask them to make it a
          Company / Business account (which then needs the company&apos;s papers), or reject.
        </Check>
      ) : (
        <Check state="ok">
          An individual or proprietor account: a personal ID is what it needs
        </Check>
      )}
      {panCardAttached && (
        <Check state="na">
          Check by eye that the company PAN card shows the PAN on the profile
          {company?.panLast4 ? ` (ending ${company.panLast4})` : ''} and the company&apos;s name
        </Check>
      )}
      <Check state={proof.panProblem ? 'bad' : 'ok'}>
        {proof.panProblem
          ? `${proof.panProblem} Ask for changes: they can correct their company profile.`
          : 'The PAN on the profile fits the account'}
      </Check>
      {papers.map((p) => (
        <Check key={p.kind} state={p.sameFileElsewhere > 0 ? 'warn' : 'ok'}>
          {p.sameFileElsewhere > 0
            ? `The same ${COMPANY_DOCUMENT_LABEL[p.kind].toLowerCase()} was sent from ${p.sameFileElsewhere} other account(s)`
            : `The ${COMPANY_DOCUMENT_LABEL[p.kind].toLowerCase()} was not sent from any other account`}
        </Check>
      ))}
    </>
  );
}

/** Company integrity: duplicates, the hold, what the numbers and the registry say. */
function IntegritySignals({ detail }: { detail: VerificationDetail }) {
  const queryClient = useQueryClient();
  const identity = detail.signals.identity;
  if (!identity) return null;
  const gstin = detail.signals.gstin?.value ?? detail.user.companyProfile?.gstNumber ?? null;
  return (
    <div className="space-y-4">
      {identity.integrity.status !== 'CLEAR' && (
        <p
          className={`rounded-lg border p-3 text-sm ${identity.integrity.status === 'RESTRICTED' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}
        >
          {identity.integrity.status === 'RESTRICTED'
            ? 'Restricted by the integrity team: it can’t be verified until the restriction is lifted.'
            : `Held for an identity check. ${identity.integrity.reason ?? 'Its name is like that of a company already verified on Hire Adda.'} Meanwhile its open jobs are paused and its page is hidden. Approving needs you to confirm it is the business it says it is.`}
          {identity.integrity.openCases.length > 0 && (
            <>
              {' '}
              Cases:{' '}
              {identity.integrity.openCases.map((c, i) => (
                <span key={c.id}>
                  {i > 0 && ', '}
                  <Link
                    href={ROUTES.SUPER_ADMIN.COMPANY_INTEGRITY_CASE(c.id)}
                    target="_blank"
                    className="font-medium underline"
                  >
                    {c.reference}
                  </Link>
                </span>
              ))}
            </>
          )}
        </p>
      )}
      {identity.panHeldBy && (
        <ul>
          <Check state="bad">
            {identity.panHeldBy.companyName} is already verified with the same PAN (the same legal
            entity): approving is refused.
          </Check>
        </ul>
      )}
      <div>
        <div className="mb-1.5 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
          Other companies like it
        </div>
        {identity.duplicates.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            No other company shares its GSTIN, PAN, domain or name.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {identity.duplicates.map((d) => (
              <li key={d.id} className="text-sm">
                {d.slug ? (
                  <Link
                    href={`/companies/${d.slug}`}
                    target="_blank"
                    className="text-primary hover:underline"
                  >
                    {d.companyName}
                  </Link>
                ) : (
                  <span className="text-[var(--text)]">{d.companyName}</span>
                )}
                {d.isVerified && <span className="ml-1 text-xs text-emerald-700">verified</span>}
                <span className="ml-2 text-xs text-[var(--text-muted)]">
                  {d.reasons.map(reasonLabel).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <IdentityChecks checks={identity.checks} />
      {gstin && (
        <RegistryPanel
          gstin={gstin}
          record={identity.registry}
          configured={identity.registryConfigured}
          onCheck={async (force) => {
            const record = await verificationService.registryLookup(detail.request.id, force);
            // The approval options read the same detail: a red flag shows there too
            void queryClient.invalidateQueries({
              queryKey: QUERY_KEYS.VERIFICATIONS.DETAIL(detail.request.id),
            });
            return record;
          }}
        />
      )}
      {identity.unclaimedMatches.length > 0 && (
        <p className="text-sm text-[var(--text-secondary)]">
          {identity.unclaimedMatches.length} unclaimed page(s) match this company:{' '}
          {identity.unclaimedMatches.map((m) => m.company.companyName).join(', ')}. You can merge
          them when you approve.
        </p>
      )}
    </div>
  );
}

interface Props {
  requestId: string | null;
  onClose: () => void;
  onSelect: (id: string) => void;
  canDecide: boolean;
  canRevoke: (role: string | undefined) => boolean;
  onReview: (request: VerificationRequest) => void;
  onRevoke: (request: VerificationRequest) => void;
}

/** Everything a reviewer needs to decide one request. */
export default function VerificationDetailModal({
  requestId,
  onClose,
  onSelect,
  canDecide,
  canRevoke,
  onReview,
  onRevoke,
}: Props) {
  const viewerRole = useAuthStore((s) => s.user?.role);
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: QUERY_KEYS.VERIFICATIONS.DETAIL(requestId ?? ''),
    queryFn: () => verificationService.getVerificationDetail(requestId!),
    enabled: Boolean(requestId),
  });
  const detail = data?.data;
  const request = detail?.request;
  const user = detail?.user;
  const status = request ? displayStatus(request) : null;
  const sla = request ? slaState(request) : null;
  const company = user?.companyProfile;
  const entries = Object.entries(request?.data ?? {}).filter(
    ([key, value]) => key !== 'employmentContact' && typeof value === 'string' && value,
  ) as Array<[string, string]>;
  const contact = request?.data?.employmentContact as
    | { contactName?: string; contactEmail?: string; companyName?: string; sentAt?: string }
    | undefined;
  const accountHref = user
    ? viewerRole === 'SUPER_ADMIN'
      ? ROUTES.SUPER_ADMIN.USER_DETAIL(user.id)
      : ROUTES.ADMIN.USER_DETAIL(user.id)
    : null;
  const userForRequest = request && user ? { ...request, user: { ...user } } : null;

  return (
    <Modal
      isOpen={Boolean(requestId)}
      onClose={onClose}
      title="Verification request"
      size="xl"
      footer={
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="outline" onClick={onClose} tooltip="Close the details">
            Close
          </Button>
          {userForRequest && status === 'APPROVED' && canRevoke(user?.role) && (
            <Button
              variant="destructive"
              onClick={() => onRevoke(userForRequest as VerificationRequest)}
              tooltip="Withdraw this approval"
            >
              Revoke
            </Button>
          )}
          {userForRequest && request && isOpen(request) && canDecide && (
            <Button
              onClick={() => onReview(userForRequest as VerificationRequest)}
              tooltip="Approve, reject or ask for changes"
            >
              Review
            </Button>
          )}
        </div>
      }
    >
      {isLoading ? (
        <div className="space-y-3">
          <Skeleton variant="rect" height={80} />
          <Skeleton variant="rect" height={160} />
        </div>
      ) : isError || !detail || !request || !user ? (
        <p className="text-sm text-[var(--error)]">
          {(error as unknown as ApiError)?.message || 'This request could not be loaded.'}
        </p>
      ) : (
        <div className="space-y-6">
          {/* Who */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <Avatar
                src={user.avatar || user.candidateProfile?.profileImage || company?.logo}
                firstName={user.firstName}
                lastName={user.lastName}
                size="lg"
              />
              <div>
                <p className="font-semibold text-[var(--text)]">
                  {[user.firstName, user.lastName].filter(Boolean).join(' ') || user.email}
                </p>
                <p className="text-sm text-[var(--text-muted)]">{user.email}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge variant="neutral" size="sm">
                    {user.role === 'EMPLOYER' ? 'Employer' : 'Candidate'}
                  </Badge>
                  {/* What the employer said in onboarding (or later in Settings):
                      a company or an individual, hiring for itself or for clients */}
                  {user.role === 'EMPLOYER' && company && (
                    <EmployerTypeTags
                      accountType={company.accountType}
                      hiringType={company.hiringType}
                    />
                  )}
                  {user.isSuspended && (
                    <Badge variant="error" size="sm">
                      Suspended
                    </Badge>
                  )}
                  {!user.isActive && (
                    <Badge variant="neutral" size="sm">
                      Inactive
                    </Badge>
                  )}
                </div>
              </div>
            </div>
            {accountHref && (
              <Link href={accountHref} className="text-primary text-sm hover:underline">
                Open account
              </Link>
            )}
          </div>

          {/* The request */}
          <Section title="Request">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-[var(--text)]">
                {VERIFICATION_TYPE_LABELS[request.type]}
              </span>
              {status && (
                <Badge variant={STATUS_META[status].variant} size="sm">
                  {STATUS_META[status].label}
                </Badge>
              )}
              {request.priority && request.priority !== 'NORMAL' && (
                <Badge variant={request.priority === 'URGENT' ? 'error' : 'warning'} size="sm">
                  {request.priority}
                </Badge>
              )}
              {sla && (
                <Badge variant={sla.variant} size="sm">
                  SLA: {sla.label}
                </Badge>
              )}
            </div>
            <p className="text-sm text-[var(--text-muted)]">
              Submitted {formatDate(request.createdAt, 'MMM dd, yyyy, h:mm a')}
              {request.resubmissionCount
                ? ` · resubmitted ${request.resubmissionCount} time(s)`
                : ''}
              {request.slaDeadline && isOpen(request)
                ? ` · due ${formatDate(request.slaDeadline, 'MMM dd, yyyy, h:mm a')}`
                : ''}
            </p>
            {request.escalationReason && (
              <p className="text-sm text-[var(--text-secondary)]">
                <span className="font-medium">Escalated: </span>
                {request.escalationReason}
              </p>
            )}
            {request.adminComments && (
              <p className="text-sm text-[var(--text-secondary)]">
                <span className="font-medium">Decision comments: </span>
                {request.adminComments}
              </p>
            )}
            {request.revocationReason && (
              <p className="text-sm text-[var(--text-secondary)]">
                <span className="font-medium">Revoked: </span>
                {request.revocationReason}
              </p>
            )}
          </Section>

          <div className="grid gap-6 md:grid-cols-2">
            <Section title="What they sent">
              {entries.length > 0 ? (
                <dl className="space-y-1.5 text-sm">
                  {entries.map(([key, value]) => (
                    <div key={key}>
                      <dt className="text-xs text-[var(--text-muted)]">
                        {DATA_LABELS[key] ?? key}
                      </dt>
                      <dd className="break-words whitespace-pre-line text-[var(--text)]">
                        {key === 'documentType'
                          ? (ID_DOCUMENT_OPTIONS.find((o) => o.value === value)?.label ?? value)
                          : key === 'role'
                            ? (CLAIM_RELATIONSHIP_LABEL[value as ClaimRelationship] ?? value)
                            : value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm text-[var(--text-muted)]">No details, only a document.</p>
              )}
              <div className="pt-1">
                {request.hasDocument ? (
                  request.documentRedacted ? (
                    <p className="inline-flex items-center gap-1 text-sm text-[var(--text-muted)]">
                      <Lock className="h-3.5 w-3.5" /> A document is attached; opening it needs the
                      Documents permission.
                    </p>
                  ) : (
                    <VerificationDocumentButton
                      requestId={request.id}
                      label={
                        request.documentName ? `Open ${request.documentName}` : 'Open document'
                      }
                    />
                  )
                ) : request.documentsPurgedAt ? (
                  <p className="inline-flex items-start gap-1 text-sm text-[var(--text-muted)]">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    The files were deleted on {formatDate(request.documentsPurgedAt)} under the
                    retention rule. What the checks recorded about them (hashes, forensics) stays.
                  </p>
                ) : (
                  <p className="text-sm text-[var(--text-muted)]">No document attached.</p>
                )}
                {(request.hasDocument || request.documentsPurgedAt) && (
                  <ForensicsSummary forensics={detail.signals.forensics} />
                )}
              </div>
              {/* A company account's identity request: the company's papers */}
              {(request.documents ?? []).map((d) => (
                <div key={d.kind} className="pt-1">
                  <p className="text-xs text-[var(--text-muted)]">
                    {COMPANY_DOCUMENT_LABEL[d.kind]}
                  </p>
                  {d.available === false ? (
                    <p className="text-sm text-[var(--text-muted)]">Deleted (retention rule).</p>
                  ) : d.redacted ? (
                    <p className="inline-flex items-center gap-1 text-sm text-[var(--text-muted)]">
                      <Lock className="h-3.5 w-3.5" /> Attached; opening it needs the Documents
                      permission.
                    </p>
                  ) : (
                    <VerificationDocumentButton
                      requestId={request.id}
                      kind={d.kind}
                      label={d.fileName ? `Open ${d.fileName}` : 'Open document'}
                    />
                  )}
                  <ForensicsSummary
                    forensics={
                      detail.signals.documents?.find((s) => s.kind === d.kind)?.forensics ?? null
                    }
                  />
                </div>
              ))}
              {contact?.contactEmail && (
                <p className="text-sm text-[var(--text-secondary)]">
                  <span className="font-medium">Previous employer contacted: </span>
                  {contact.contactName} ({contact.contactEmail})
                  {contact.sentAt ? ` on ${formatDate(contact.sentAt)}` : ''}
                </p>
              )}
            </Section>

            <Section title="Checks">
              <Signals detail={detail} />
            </Section>
          </div>

          {detail.signals.identity && (
            <Section title="Company integrity">
              <IntegritySignals detail={detail} />
            </Section>
          )}

          {company && (
            <Section title="Company">
              <div className="flex items-start gap-3 rounded-lg border border-[var(--border)] p-3">
                <Avatar src={company.logo} firstName={company.companyName} size="md" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                    {company.companyName}
                    {company.isVerified && (
                      <BadgeCheck
                        className="h-4 w-4 text-[var(--primary)]"
                        aria-label="Verified company"
                      />
                    )}
                  </p>
                  {/* Not set reads as not set (it used to read as a company) */}
                  <div className="my-1">
                    <EmployerTypeTags
                      accountType={company.accountType}
                      hiringType={company.hiringType}
                    />
                  </div>
                  {(company.city || company.state) && (
                    <p className="text-[var(--text-muted)]">
                      {[company.city, company.state].filter(Boolean).join(', ')}
                    </p>
                  )}
                  <p className="text-[var(--text-muted)]">
                    GSTIN on profile: {company.gstNumber || '—'} · PAN:{' '}
                    {company.panLast4 ? `••••••${company.panLast4}` : '—'}
                    {company.cinNumber ? ` · CIN: ${company.cinNumber}` : ''}
                    {company.llpinNumber ? ` · LLPIN: ${company.llpinNumber}` : ''}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-3">
                    {company.slug && (
                      <Link
                        href={`/companies/${company.slug}`}
                        target="_blank"
                        className="text-primary inline-flex items-center gap-1 hover:underline"
                      >
                        Public page <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                    {company.website && (
                      <a
                        href={company.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary inline-flex items-center gap-1 hover:underline"
                      >
                        Website <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
                <Badge variant={company.isVerified ? 'success' : 'neutral'} size="sm">
                  {company.isVerified ? 'Verified' : 'Not verified'}
                </Badge>
              </div>
            </Section>
          )}

          {(request.status === 'PENDING' || detail.chain.length > 0) && (
            <Section title="Approval">
              <ApprovalChainSection
                detail={detail}
                canDecide={canDecide}
                onChanged={() => queryClient.invalidateQueries({ queryKey: ['verifications'] })}
              />
            </Section>
          )}

          <div className="grid gap-6 md:grid-cols-2">
            <Section title="History">
              <VerificationTimeline events={detail.events} showActors />
            </Section>
            <Section title="Other requests from this account">
              {detail.otherRequests.length > 0 ? (
                <ul className="space-y-2">
                  {detail.otherRequests.map((o) => {
                    const s = displayStatus(o);
                    return (
                      <li key={o.id} className="flex items-center justify-between gap-2 text-sm">
                        <button
                          type="button"
                          onClick={() => onSelect(o.id)}
                          className="text-primary cursor-pointer text-left hover:underline"
                        >
                          {VERIFICATION_TYPE_LABELS[o.type]} · {formatDate(o.createdAt)}
                        </button>
                        <Badge variant={STATUS_META[s].variant} size="sm">
                          {STATUS_META[s].label}
                        </Badge>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-[var(--text-muted)]">None.</p>
              )}
            </Section>
          </div>
        </div>
      )}
    </Modal>
  );
}
