'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  ArrowLeft,
  Briefcase,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  FileText,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Receipt,
  Send,
  StickyNote,
  UserRound,
  Video,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import PhoneInput from '@/components/ui/PhoneInput';
import DatePicker from '@/components/ui/DatePicker';
import Modal from '@/components/ui/Modal';
import Spinner from '@/components/ui/Spinner';
import Badge from '@/components/ui/Badge';
import EmptyState from '@/components/ui/EmptyState';
import ServerAutoSuggest from '@/components/ui/ServerAutoSuggest';
import ServerSuggestionInput from '@/components/ui/ServerSuggestionInput';
import { showToast } from '@/components/ui/Toast';
import { promptDialog } from '@/components/ui/dialog-service';
import EventFeed from '@/components/assisted-hiring/EventFeed';
import { ExportButtons, RolesCard } from '@/components/assisted-hiring/EmployerRoles';
import {
  AssistedStatusBadge,
  FEEDBACK_META,
  FeedbackBadge,
  Field,
  ProgressSteps,
  StarRating,
  fmtDate,
  fmtDateTime,
  googleCalendarLink,
} from '@/components/assisted-hiring/shared';
import {
  assistedHiringService,
  openBlob,
  type AssistedEmployerProfile,
  type AssistedEmployerRequest,
  type AssistedProfileFeedback,
} from '@/services/assisted-hiring.service';
import {
  ASSISTED_LIST_KEY,
  ASSISTED_SUMMARY_KEY,
  assistedRequestKey,
} from '@/hooks/use-assisted-hiring';
import { useTeamContext } from '@/hooks/use-team-context';
import { ROUTES } from '@/constants/routes';
import { saveErrorMessage } from '@/lib/form-fields';

/**
 * One Assisted Hiring request, as the company sees it: where it stands, the
 * call, its roles (27 Nov 2026: one or more, each with its vacancies, level,
 * the candidates promised and its own brief), the delivered candidates by
 * role with their CVs and the company's feedback on each, exports, the
 * conversation with the specialist, asking for more per role, closing and
 * rating. Anyone on the team with hiring services works it.
 */

type Apply = (next: AssistedEmployerRequest) => void;

const OPEN: AssistedEmployerRequest['status'][] = ['PENDING', 'CALL_SCHEDULED', 'IN_PROGRESS'];

const cvFileName = (name: string, blob: Blob) => {
  const ext = blob.type.includes('pdf')
    ? 'pdf'
    : blob.type.includes('openxml')
      ? 'docx'
      : blob.type.includes('msword')
        ? 'doc'
        : 'pdf';
  return `${name.replace(/[^\w .-]+/g, '').trim() || 'Candidate'} CV.${ext}`;
};

export default function EmployerAssistedHiringRequestPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const searchParams = useSearchParams();
  const qc = useQueryClient();
  const team = useTeamContext();
  const key = assistedRequestKey(id);

  const {
    data: req,
    isLoading,
    isError,
  } = useQuery({
    queryKey: key,
    queryFn: () => assistedHiringService.get(id),
    enabled: Boolean(id),
    retry: false,
  });

  /** Show what the server sent back; refresh the list and the dashboard card. */
  const apply: Apply = (next) => {
    qc.setQueryData(key, next);
    qc.invalidateQueries({ queryKey: ASSISTED_LIST_KEY });
    qc.invalidateQueries({ queryKey: ASSISTED_SUMMARY_KEY });
  };

  // The role an ask for more is for ('' until one is chosen)
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreRole, setMoreRole] = useState('');
  const openMore = (roleId = '') => {
    setMoreRole(roleId);
    setMoreOpen(true);
  };
  const [closeOpen, setCloseOpen] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);
  // The completion email links here with ?rate=1
  const [rateLinkDismissed, setRateLinkDismissed] = useState(false);
  const showRate =
    rateOpen || (searchParams.get('rate') === '1' && !rateLinkDismissed && Boolean(req?.can.rate));
  const closeRate = () => {
    setRateOpen(false);
    setRateLinkDismissed(true);
  };

  const canViewProfiles = team.canAny('candidates.search', 'applications.view');

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <Link
          href={ROUTES.EMPLOYER.ASSISTED_HIRING}
          className="inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-4 w-4" />
          All requests
        </Link>

        {isLoading && (
          <Card padding="lg">
            <div className="flex justify-center py-10">
              <Spinner />
            </div>
          </Card>
        )}

        {isError && (
          <Card padding="lg">
            <EmptyState
              icon={ClipboardList}
              title="Request not found"
              description="It may belong to another company, or the link is incomplete."
            />
          </Card>
        )}

        {req && (
          <>
            <HeaderCard
              req={req}
              onMore={() => openMore()}
              onClose={() => setCloseOpen(true)}
              onRate={() => setRateOpen(true)}
            />

            <div className="grid gap-6 lg:grid-cols-3">
              <div className="space-y-6 lg:col-span-2">
                {req.profiles.length > 0 && (
                  <ProfilesCard
                    req={req}
                    onChange={apply}
                    canViewProfiles={canViewProfiles}
                    onMore={() => openMore()}
                    onClose={() => setCloseOpen(true)}
                  />
                )}
                {req.roles.length > 0 ? (
                  <RolesCard req={req} onSaved={apply} onMore={(roleId) => openMore(roleId)} />
                ) : (
                  <BriefCard req={req} onSaved={apply} />
                )}
                <ConversationCard req={req} onSent={apply} />
              </div>
              <div className="space-y-6">
                <SpecialistCard req={req} />
                <CallCard req={req} onSaved={apply} />
                {req.status === 'COMPLETED' && (
                  <RatingCard req={req} onRate={() => setRateOpen(true)} />
                )}
                <LinksCard
                  req={req}
                  canBilling={team.can('billing.view')}
                  canJobs={team.can('jobs.view')}
                />
              </div>
            </div>

            <MoreModal
              key={`${moreOpen}-${moreRole}`}
              req={req}
              open={moreOpen}
              roleId={moreRole}
              onClose={() => setMoreOpen(false)}
              onDone={apply}
            />
            <CloseModal
              req={req}
              open={closeOpen}
              onClose={() => setCloseOpen(false)}
              onDone={apply}
            />
            <RateModal req={req} open={showRate} onClose={closeRate} onDone={apply} />
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

// ── Header and next step ──────────────────────────────────────────────

function HeaderCard({
  req,
  onMore,
  onClose,
  onRate,
}: {
  req: AssistedEmployerRequest;
  onMore: () => void;
  onClose: () => void;
  onRate: () => void;
}) {
  const open = OPEN.includes(req.status);
  return (
    <Card padding="lg">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-[var(--text)]">
              {req.roleTitle || 'Your Assisted Hiring request'}
            </h1>
            <AssistedStatusBadge status={req.status} audience="employer" />
          </div>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {[
              req.reference,
              req.company?.name,
              req.roles.length > 1
                ? `${req.roles.length} roles, ${req.totals.vacancies} vacancies`
                : null,
              `Opened ${fmtDate(req.createdAt)}`,
              req.expiresAt
                ? `${req.expired ? 'Validity ended' : 'Valid until'} ${fmtDate(req.expiresAt)}`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>

      <div className="mt-6">
        <ProgressSteps
          audience="employer"
          input={{
            status: req.status,
            createdAt: req.createdAt,
            briefAt: req.requirementSubmittedAt,
            call: req.call,
            sourcingStartedAt: req.sourcingStartedAt,
            deliveredAt: req.deliveredAt,
            completedAt: req.completedAt,
            cancelledAt: req.cancelledAt,
            cancelReason: req.cancelReason,
          }}
        />
      </div>

      {req.status !== 'CANCELLED' && (
        <NextStep req={req} onMore={onMore} onClose={onClose} onRate={onRate} />
      )}

      {open && req.expired && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The plan&apos;s validity ended on {fmtDate(req.expiresAt)}. Your specialist is still
          working on this request and will deliver your{' '}
          {req.deliveryCount > 0 ? 'extra profiles' : 'profiles'}.
        </p>
      )}
      {req.hireConfirmedAt && (
        <p className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4" /> You hired through this request on{' '}
          {fmtDate(req.hireConfirmedAt)}. Congratulations!
        </p>
      )}
    </Card>
  );
}

function NextStep({
  req,
  onMore,
  onClose,
  onRate,
}: {
  req: AssistedEmployerRequest;
  onMore: () => void;
  onClose: () => void;
  onRate: () => void;
}) {
  let title: string;
  let text: string;
  let actions: ReactNode = null;
  const delivered = req.profiles.length;

  switch (req.status) {
    case 'PENDING':
      if (!req.requirementSubmittedAt) {
        title = req.roles.length > 1 ? 'Tell us about each role' : 'Tell us about the role';
        text =
          req.roles.length > 1
            ? 'Fill in the brief for every role below. The more we know about each, the better the matches.'
            : 'Fill in the brief below. The more we know about the role, the better the matches.';
        actions = (
          <a href={req.roles.length ? '#roles' : '#brief'}>
            <Button size="sm">Write the brief</Button>
          </a>
        );
      } else {
        title = 'Pick times for your call';
        text =
          'Your specialist will call to go over the role. Suggest up to three times that suit you.';
        actions = (
          <a href="#call">
            <Button size="sm">Suggest times</Button>
          </a>
        );
      }
      break;
    case 'CALL_SCHEDULED':
      title = req.call?.outcome === 'NO_SHOW' ? 'We missed you on the call' : 'Your call is booked';
      text =
        req.call?.outcome === 'NO_SHOW'
          ? 'Suggest a few new times and your specialist will book another call.'
          : `Your specialist will call on ${fmtDateTime(req.call?.at)}.`;
      actions = (
        <a href="#call">
          <Button size="sm" variant="outline">
            Call details
          </Button>
        </a>
      );
      break;
    case 'IN_PROGRESS':
      title = delivered > 0 ? 'We are finding more candidates' : 'We are finding candidates';
      text =
        delivered > 0
          ? `${delivered} of ${req.totals.profilesCommitted} candidates are delivered so far: review them below while your specialist finds the rest. You will get an email and a WhatsApp message with each batch.`
          : 'Your specialist is sourcing and screening profiles. You will get an email and a WhatsApp message as soon as they are ready.';
      if (delivered > 0) {
        actions = (
          <div className="flex flex-wrap gap-2">
            {req.can.requestMore && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={onMore}
              >
                Ask for more
              </Button>
            )}
            {req.can.close && (
              <Button size="sm" variant="outline" onClick={onClose}>
                Close request
              </Button>
            )}
          </div>
        );
      }
      break;
    case 'DELIVERED':
      title = `${delivered} profile${delivered === 1 ? ' is' : 's are'} ready`;
      text =
        'Review them below and tell us what you think of each. Close the request when you are done; it also closes by itself a few days after delivery.';
      actions = (
        <div className="flex flex-wrap gap-2">
          {req.can.requestMore && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={onMore}
            >
              Ask for more
            </Button>
          )}
          {req.can.close && (
            <Button size="sm" leftIcon={<CheckCircle2 className="h-4 w-4" />} onClick={onClose}>
              Close request
            </Button>
          )}
        </div>
      );
      break;
    case 'COMPLETED':
      title = req.ratedAt ? 'Thank you for your feedback' : 'How did we do?';
      text = req.ratedAt
        ? 'This request is complete. The profiles and their CVs stay available here.'
        : 'This request is complete. A quick rating helps us improve.';
      if (req.can.rate) {
        actions = (
          <Button size="sm" onClick={onRate}>
            Rate the service
          </Button>
        );
      }
      break;
    default:
      return null;
  }

  return (
    <div className="mt-6 flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-sm font-semibold text-[var(--text)]">{title}</p>
        <p className="mt-0.5 text-sm text-[var(--text-muted)]">{text}</p>
      </div>
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
  );
}

// ── Delivered profiles ────────────────────────────────────────────────

function ProfilesCard({
  req,
  onChange,
  canViewProfiles,
  onMore,
  onClose,
}: {
  req: AssistedEmployerRequest;
  onChange: Apply;
  canViewProfiles: boolean;
  onMore: () => void;
  onClose: () => void;
}) {
  // By role (27 Nov 2026), then by batch within each
  const several = req.roles.length > 1;
  const groups = several
    ? req.roles
        .map((role) => ({
          role,
          profiles: req.profiles.filter((p) => (p.roleId ?? req.roles[0]?.id) === role.id),
        }))
        .filter((g) => g.profiles.length > 0)
    : [{ role: req.roles[0] ?? null, profiles: req.profiles }];
  const byBatch = (list: AssistedEmployerProfile[]) => {
    const batches = new Map<number, AssistedEmployerProfile[]>();
    for (const p of list) {
      const b = p.deliveryBatch ?? 1;
      batches.set(b, [...(batches.get(b) ?? []), p]);
    }
    return [...batches.entries()].sort((a, b) => a[0] - b[0]);
  };

  return (
    <Card padding="lg">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text)]">
            Your profiles ({req.profiles.length})
          </h2>
          <p className="mt-0.5 text-sm text-[var(--text-muted)]">
            CVs carry a Hire Adda mark. Contact details of Hire Adda candidates are unlocked for
            your company.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExportButtons req={req} />
          {req.can.requestMore && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={onMore}
            >
              Ask for more
            </Button>
          )}
          {req.can.close && (
            <Button size="sm" variant="outline" onClick={onClose}>
              Close request
            </Button>
          )}
        </div>
      </div>
      {req.roles.length === 0 &&
        req.moreRequestedAt &&
        req.status !== 'COMPLETED' &&
        req.status !== 'CANCELLED' && (
          <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
            You asked for more profiles on {fmtDate(req.moreRequestedAt)}.
            {req.status === 'DELIVERED' ? '' : ' Your specialist is on it.'}
          </p>
        )}

      <div className="mt-4 space-y-8">
        {groups.map(({ role, profiles: list }) => {
          const ordered = byBatch(list);
          return (
            <div key={role?.id ?? 'all'}>
              {several && role && (
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border)] pb-2">
                  <h3 className="text-base font-semibold text-[var(--text)]">
                    {role.title || 'Role'}{' '}
                    <span className="text-sm font-normal text-[var(--text-muted)]">
                      · {list.length} of {role.profilesCommitted}
                    </span>
                  </h3>
                  <a href={`#role-${role.id}`} className="text-primary text-xs hover:underline">
                    The brief
                  </a>
                </div>
              )}
              <div className="space-y-6">
                {ordered.map(([batch, profiles]) => (
                  <section key={batch}>
                    {ordered.length > 1 && (
                      <h4 className="mb-2 text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                        {batch === 1 ? 'First batch' : `Batch ${batch}`} ·{' '}
                        {fmtDate(profiles[0]?.deliveredAt)}
                      </h4>
                    )}
                    <ul className="grid gap-3 md:grid-cols-2">
                      {profiles.map((p) => (
                        <ProfileCard
                          key={p.id}
                          req={req}
                          profile={p}
                          onChange={onChange}
                          canViewProfile={canViewProfiles}
                        />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function ProfileCard({
  req,
  profile: p,
  onChange,
  canViewProfile,
}: {
  req: AssistedEmployerRequest;
  profile: AssistedEmployerProfile;
  onChange: Apply;
  canViewProfile: boolean;
}) {
  const [downloading, setDownloading] = useState(false);

  const feedback = useMutation({
    mutationFn: (v: { status: AssistedProfileFeedback | null; note: string | null }) =>
      assistedHiringService.setFeedback(req.id, p.id, v.status, v.note),
    onSuccess: (next, v) => {
      onChange(next);
      if (v.status === 'HIRED') showToast.success('Congratulations on the hire!');
    },
    onError: (err) => showToast.error(saveErrorMessage(err, 'Your feedback was not saved')),
  });

  const downloadCv = async () => {
    setDownloading(true);
    try {
      const blob = await assistedHiringService.downloadCv(req.id, p.id);
      openBlob(blob, cvFileName(p.candidateName, blob));
    } catch (err) {
      showToast.error(saveErrorMessage(err, 'The CV could not be opened'));
    } finally {
      setDownloading(false);
    }
  };

  const editNote = async () => {
    const note = await promptDialog({
      title: `Note on ${p.candidateName}`,
      label: 'Your note (your specialist sees it)',
      defaultValue: p.employerNote ?? '',
      multiline: true,
      confirmLabel: 'Save note',
    });
    if (note === null) return;
    feedback.mutate({ status: p.employerStatus, note: note.trim() || null });
  };

  const facts = [
    p.candidateExperience,
    p.candidateLocation,
    p.currentCompany ? `At ${p.currentCompany}` : null,
    p.currentCtc ? `Earns ${p.currentCtc}` : null,
    p.expectedCtc ? `Expects ${p.expectedCtc}` : null,
    p.noticePeriod ? `Notice: ${p.noticePeriod}` : null,
  ].filter(Boolean) as string[];

  return (
    <li className="flex flex-col rounded-xl border border-[var(--border)] bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--text)]">{p.candidateName}</p>
          {p.candidateHeadline && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">{p.candidateHeadline}</p>
          )}
          {p.qualification && (
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{p.qualification}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <FeedbackBadge status={p.employerStatus} />
          <Badge variant={p.origin === 'HIRE_ADDA' ? 'info' : 'neutral'} size="sm">
            {p.origin === 'HIRE_ADDA' ? 'On Hire Adda' : 'Sourced for you'}
          </Badge>
        </div>
      </div>

      {facts.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {facts.map((f) => (
            <Badge key={f} variant="neutral" size="sm">
              {f}
            </Badge>
          ))}
        </div>
      )}
      {p.candidateSkills.length > 0 && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          <span className="font-medium text-[var(--text-secondary)]">Skills:</span>{' '}
          {p.candidateSkills.join(', ')}
        </p>
      )}
      {(p.candidateEmail || p.candidatePhone) && (
        <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {p.candidateEmail && (
            <a
              className="text-primary inline-flex items-center gap-1 hover:underline"
              href={`mailto:${p.candidateEmail}`}
            >
              <Mail className="h-3.5 w-3.5" /> {p.candidateEmail}
            </a>
          )}
          {p.candidatePhone && (
            <a
              className="text-primary inline-flex items-center gap-1 hover:underline"
              href={`tel:${p.candidatePhone}`}
            >
              <Phone className="h-3.5 w-3.5" /> {p.candidatePhone}
            </a>
          )}
        </p>
      )}
      {p.screening.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-emerald-700">
          {p.screening.map((step) => (
            <li key={step} className="inline-flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> {step}
            </li>
          ))}
        </ul>
      )}
      {p.notes && (
        <p className="mt-2 rounded-lg bg-[var(--bg-secondary)] px-3 py-2 text-xs whitespace-pre-wrap text-[var(--text-secondary)]">
          <span className="font-medium">Why we picked them:</span> {p.notes}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {p.cvAvailable && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Download className="h-4 w-4" />}
            onClick={downloadCv}
            isLoading={downloading}
          >
            CV
          </Button>
        )}
        {p.cvLink && (
          <a href={p.cvLink} target="_blank" rel="noopener noreferrer">
            <Button size="sm" variant="outline" leftIcon={<ExternalLink className="h-4 w-4" />}>
              Open CV
            </Button>
          </a>
        )}
        {p.candidateUserId && canViewProfile && (
          <Link href={ROUTES.EMPLOYER.CANDIDATE_DETAIL(p.candidateUserId)}>
            <Button size="sm" variant="ghost" leftIcon={<UserRound className="h-4 w-4" />}>
              Profile
            </Button>
          </Link>
        )}
      </div>

      {req.can.feedback && (
        <div className="mt-auto pt-3">
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-3">
            {(Object.keys(FEEDBACK_META) as AssistedProfileFeedback[]).map((s) => {
              const active = p.employerStatus === s;
              return (
                <button
                  key={s}
                  type="button"
                  disabled={feedback.isPending}
                  aria-pressed={active}
                  onClick={() =>
                    feedback.mutate({ status: active ? null : s, note: p.employerNote })
                  }
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                    active
                      ? 'border-primary bg-primary text-white'
                      : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'
                  }`}
                >
                  {FEEDBACK_META[s].label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={editNote}
              disabled={feedback.isPending}
              className="ml-auto inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              <StickyNote className="h-3.5 w-3.5" /> {p.employerNote ? 'Edit note' : 'Add note'}
            </button>
          </div>
          {p.employerNote && (
            <p className="mt-2 text-xs whitespace-pre-wrap text-[var(--text-muted)]">
              Your note: {p.employerNote}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

// ── The brief ─────────────────────────────────────────────────────────

function BriefCard({ req, onSaved }: { req: AssistedEmployerRequest; onSaved: Apply }) {
  const formKey = JSON.stringify([
    req.roleTitle,
    req.requirementText,
    req.preferredSkills,
    req.preferredLocation,
    req.budgetRange,
    req.noticePeriod,
    req.contactPhone,
  ]);
  return (
    <Card padding="lg" id="brief" className="scroll-mt-24">
      <h2 className="text-lg font-semibold text-[var(--text)]">The brief</h2>
      <p className="mt-0.5 text-sm text-[var(--text-muted)]">
        {req.can.editBrief
          ? 'What your specialist looks for. You can change it until the profiles are delivered.'
          : 'What your specialist worked from.'}
      </p>
      {req.can.editBrief ? (
        <BriefForm key={formKey} req={req} onSaved={onSaved} />
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Field label="Role">{req.roleTitle || '—'}</Field>
          <Field label="Location">{req.preferredLocation || '—'}</Field>
          <Field label="What to look for" multiline className="md:col-span-2">
            {req.requirementText || '—'}
          </Field>
          <Field label="Skills">
            {req.preferredSkills.length ? req.preferredSkills.join(', ') : '—'}
          </Field>
          <Field label="Budget">{req.budgetRange || '—'}</Field>
          <Field label="Notice period">{req.noticePeriod || '—'}</Field>
          <Field label="Phone for the call">{req.contactPhone || '—'}</Field>
        </div>
      )}
    </Card>
  );
}

function BriefForm({ req, onSaved }: { req: AssistedEmployerRequest; onSaved: Apply }) {
  const [form, setForm] = useState({
    roleTitle: req.roleTitle,
    requirementText: req.requirementText,
    preferredSkills: req.preferredSkills,
    preferredLocation: req.preferredLocation ?? '',
    budgetRange: req.budgetRange ?? '',
    noticePeriod: req.noticePeriod ?? '',
    contactPhone: req.contactPhone ?? '',
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const save = useMutation({
    mutationFn: () =>
      assistedHiringService.updateRequirement(req.id, {
        roleTitle: form.roleTitle.trim() || null,
        requirementText: form.requirementText.trim() || null,
        preferredSkills: form.preferredSkills,
        preferredLocation: form.preferredLocation.trim() || null,
        budgetRange: form.budgetRange.trim() || null,
        noticePeriod: form.noticePeriod.trim() || null,
        contactPhone: form.contactPhone.trim() || null,
      }),
    onSuccess: (next) => {
      onSaved(next);
      showToast.success(
        req.requirementSubmittedAt ? 'Brief updated' : 'Brief sent',
        'Your specialist works from the latest version.',
      );
    },
    onError: (err) => showToast.error(saveErrorMessage(err, 'The brief was not saved')),
  });

  const submit = () => {
    if (form.roleTitle.trim().length < 2)
      return showToast.error('Enter the role you are hiring for');
    if (form.requirementText.trim().length < 20) {
      return showToast.error('Describe the role in a few sentences (at least 20 characters)');
    }
    save.mutate();
  };

  return (
    <div className="mt-4 grid gap-4">
      <ServerSuggestionInput
        category="job_title"
        label="Role"
        required
        value={form.roleTitle}
        onChange={(v) => set('roleTitle', v)}
        placeholder="e.g. Senior React Developer"
      />
      <Textarea
        label="What we should look for"
        required
        rows={6}
        maxLength={5000}
        showCount
        value={form.requirementText}
        onChange={(e) => set('requirementText', e.target.value)}
        placeholder="Responsibilities, experience you need, must-have skills, industry, working hours, anything that rules a candidate out…"
      />
      <ServerAutoSuggest
        label="Skills"
        multiple
        allowCreate
        maxSelections={30}
        category="skill"
        value={form.preferredSkills}
        onChange={(v) => set('preferredSkills', v as string[])}
      />
      <div className="grid gap-4 md:grid-cols-2">
        <ServerAutoSuggest
          label="Location"
          category="location"
          allowCreate
          value={form.preferredLocation}
          onChange={(v) => set('preferredLocation', v as string)}
        />
        <Input
          label="Budget (CTC)"
          maxLength={80}
          value={form.budgetRange}
          onChange={(e) => set('budgetRange', e.target.value)}
          placeholder="e.g. ₹12–18 LPA"
        />
        <Input
          label="Notice period"
          maxLength={60}
          value={form.noticePeriod}
          onChange={(e) => set('noticePeriod', e.target.value)}
          placeholder="e.g. Immediate to 30 days"
        />
        <PhoneInput
          label="Phone for the call"
          value={form.contactPhone}
          onValueChange={(v) => set('contactPhone', v)}
          placeholder="98765 43210"
        />
      </div>
      <div className="flex justify-end">
        <Button onClick={submit} isLoading={save.isPending}>
          {req.requirementSubmittedAt ? 'Save changes' : 'Send the brief'}
        </Button>
      </div>
    </div>
  );
}

// ── The call ──────────────────────────────────────────────────────────

function CallCard({ req, onSaved }: { req: AssistedEmployerRequest; onSaved: Apply }) {
  const call = req.call;
  const [ics, setIcs] = useState(false);
  const downloadIcs = async () => {
    setIcs(true);
    try {
      const blob = await assistedHiringService.downloadCalendar(req.id);
      openBlob(blob, `${req.reference ?? 'assisted-hiring'}-call.ics`);
    } catch (err) {
      showToast.error(saveErrorMessage(err, 'The calendar file could not be downloaded'));
    } finally {
      setIcs(false);
    }
  };
  const upcoming = call && call.outcome === null;
  const timesKey = JSON.stringify([req.preferredCallTimes, req.callPreferenceNote]);

  return (
    <Card padding="lg" id="call" className="scroll-mt-24">
      <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
        <Phone className="h-4 w-4" /> Requirement call
      </h2>
      {call ? (
        <div className="mt-3 space-y-3">
          <div>
            <p className="text-sm font-medium text-[var(--text)]">{fmtDateTime(call.at)}</p>
            <p className="text-xs text-[var(--text-muted)]">
              {call.durationMinutes ?? 30} minutes
              {call.outcome === 'HELD' && ' · held'}
              {call.outcome === 'NO_SHOW' && ' · missed'}
            </p>
          </div>
          {upcoming && (
            <div className="flex flex-wrap gap-2">
              {call.meetingLink && (
                <a href={call.meetingLink} target="_blank" rel="noopener noreferrer">
                  <Button size="sm" leftIcon={<Video className="h-4 w-4" />}>
                    Join
                  </Button>
                </a>
              )}
              <a
                href={googleCalendarLink(
                  call,
                  `Hire Adda: requirement call${req.roleTitle ? ` (${req.roleTitle})` : ''}`,
                  `Assisted Hiring ${req.reference ?? ''}: your specialist goes over the role with you.`,
                )}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Button size="sm" variant="outline" leftIcon={<CalendarPlus className="h-4 w-4" />}>
                  Google Calendar
                </Button>
              </a>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Download className="h-4 w-4" />}
                onClick={downloadIcs}
                isLoading={ics}
              >
                .ics
              </Button>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-2 text-sm text-[var(--text-muted)]">
          Not booked yet. Your specialist books it after reading your brief.
        </p>
      )}

      {req.can.callPreferences ? (
        <CallTimesForm key={timesKey} req={req} onSaved={onSaved} />
      ) : (
        req.preferredCallTimes.length > 0 &&
        !call && (
          <div className="mt-4">
            <p className="text-xs font-medium text-[var(--text-muted)] uppercase">
              Times you suggested
            </p>
            <ul className="mt-1 space-y-0.5 text-sm text-[var(--text)]">
              {req.preferredCallTimes.map((t) => (
                <li key={t}>{fmtDateTime(t)}</li>
              ))}
            </ul>
          </div>
        )
      )}
    </Card>
  );
}

const toPicker = (iso: string) => format(new Date(iso), "yyyy-MM-dd'T'HH:mm");

function CallTimesForm({ req, onSaved }: { req: AssistedEmployerRequest; onSaved: Apply }) {
  const initial = req.preferredCallTimes.map(toPicker);
  const [times, setTimes] = useState<string[]>([0, 1, 2].map((i) => initial[i] ?? ''));
  const [note, setNote] = useState(req.callPreferenceNote ?? '');
  const [editing, setEditing] = useState(req.preferredCallTimes.length === 0 && !req.call);

  const save = useMutation({
    mutationFn: () =>
      assistedHiringService.setCallPreferences(
        req.id,
        times.filter(Boolean).map((t) => new Date(t).toISOString()),
        note.trim() || null,
      ),
    onSuccess: (next) => {
      onSaved(next);
      showToast.success('Times sent', 'Your specialist will confirm one of them.');
    },
    onError: (err) => showToast.error(saveErrorMessage(err, 'The times were not saved')),
  });

  const submit = () => {
    const chosen = times.filter(Boolean);
    if (chosen.some((t) => new Date(t).getTime() < Date.now())) {
      return showToast.error('Choose times that are still to come');
    }
    if (chosen.length === 0 && !note.trim()) return showToast.error('Choose at least one time');
    save.mutate();
  };

  if (!editing) {
    return (
      <div className="mt-4 border-t border-[var(--border)] pt-4">
        {req.preferredCallTimes.length > 0 ? (
          <>
            <p className="text-xs font-medium text-[var(--text-muted)] uppercase">
              Times you suggested
            </p>
            <ul className="mt-1 space-y-0.5 text-sm text-[var(--text)]">
              {req.preferredCallTimes.map((t) => (
                <li key={t}>{fmtDateTime(t)}</li>
              ))}
            </ul>
            {req.callPreferenceNote && (
              <p className="mt-1 text-xs whitespace-pre-wrap text-[var(--text-muted)]">
                {req.callPreferenceNote}
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-[var(--text-muted)]">Need a different time?</p>
        )}
        <Button size="sm" variant="link" className="mt-1" onClick={() => setEditing(true)}>
          {req.preferredCallTimes.length ? 'Change the times' : 'Suggest times'}
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
      <p className="text-sm text-[var(--text-muted)]">
        {req.call ? 'Need a different time? ' : ''}Suggest up to three times that suit you.
      </p>
      {times.map((t, i) => (
        <DatePicker
          key={i}
          label={`Option ${i + 1}`}
          mode="datetime"
          value={t}
          minDate={new Date()}
          onChange={(v) => setTimes((all) => all.map((x, j) => (j === i ? v : x)))}
        />
      ))}
      <Textarea
        label="Anything else (optional)"
        rows={2}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="e.g. Afternoons work best; call on my mobile"
      />
      <div className="flex justify-end gap-2">
        {(req.preferredCallTimes.length > 0 || req.call) && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        )}
        <Button size="sm" onClick={submit} isLoading={save.isPending}>
          Send times
        </Button>
      </div>
    </div>
  );
}

// ── Side cards ────────────────────────────────────────────────────────

function SpecialistCard({ req }: { req: AssistedEmployerRequest }) {
  return (
    <Card padding="lg">
      <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
        <UserRound className="h-4 w-4" /> Your specialist
      </h2>
      {req.specialist ? (
        <div className="mt-3">
          <p className="text-sm font-medium text-[var(--text)]">{req.specialist.name}</p>
          <a
            href={`mailto:${req.specialist.email}`}
            className="text-primary text-sm hover:underline"
          >
            {req.specialist.email}
          </a>
          {req.can.message && (
            <a href="#conversation" className="mt-3 block">
              <Button size="sm" variant="outline" leftIcon={<MessageSquare className="h-4 w-4" />}>
                Send a message
              </Button>
            </a>
          )}
        </div>
      ) : (
        <p className="mt-2 text-sm text-[var(--text-muted)]">
          {req.status === 'CANCELLED'
            ? 'No specialist was assigned.'
            : 'A specialist will take your request shortly and introduce themselves by email.'}
        </p>
      )}
    </Card>
  );
}

function RatingCard({ req, onRate }: { req: AssistedEmployerRequest; onRate: () => void }) {
  return (
    <Card padding="lg">
      <h2 className="text-base font-semibold text-[var(--text)]">Your rating</h2>
      {req.employerRating ? (
        <div className="mt-2">
          <StarRating value={req.employerRating} size="sm" />
          {req.employerFeedback && (
            <p className="mt-2 text-sm whitespace-pre-wrap text-[var(--text-secondary)]">
              {req.employerFeedback}
            </p>
          )}
        </div>
      ) : req.can.rate ? (
        <div className="mt-2">
          <p className="text-sm text-[var(--text-muted)]">How was working with your specialist?</p>
          <Button size="sm" className="mt-3" onClick={onRate}>
            Rate the service
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-sm text-[var(--text-muted)]">Not rated.</p>
      )}
    </Card>
  );
}

function LinksCard({
  req,
  canBilling,
  canJobs,
}: {
  req: AssistedEmployerRequest;
  canBilling: boolean;
  canJobs: boolean;
}) {
  const showOrder = req.order && canBilling;
  const showJob = req.jobPost && canJobs && req.roles.every((r) => !r.jobPost);
  const showQuote = req.quoteRequestId && canBilling;
  if (!showOrder && !showJob && !showQuote && req.source !== 'MANUAL') return null;
  return (
    <Card padding="lg">
      <h2 className="text-base font-semibold text-[var(--text)]">Details</h2>
      <ul className="mt-3 space-y-2 text-sm">
        {showJob && req.jobPost && (
          <li className="flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-[var(--text-muted)]" />
            <Link
              href={ROUTES.EMPLOYER.JOB_DETAIL(req.jobPost.id)}
              className="text-primary hover:underline"
            >
              {req.jobPost.title}
            </Link>
          </li>
        )}
        {showQuote && (
          <li className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[var(--text-muted)]" />
            <Link
              href={`/billing/quote/${req.quoteRequestId}`}
              className="text-primary hover:underline"
            >
              Your quote and offer
            </Link>
          </li>
        )}
        {showOrder && req.order && (
          <li className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-[var(--text-muted)]" />
            <Link
              href={ROUTES.BILLING.ORDER_DETAIL(req.order.id)}
              className="text-primary hover:underline"
            >
              Order {req.order.receiptNumber}
            </Link>
          </li>
        )}
        {req.source === 'MANUAL' && (
          <li className="flex items-center gap-2 text-[var(--text-muted)]">
            <FileText className="h-4 w-4" /> Opened by Hire Adda for your company
          </li>
        )}
      </ul>
    </Card>
  );
}

// ── The conversation ──────────────────────────────────────────────────

function ConversationCard({ req, onSent }: { req: AssistedEmployerRequest; onSent: Apply }) {
  const [body, setBody] = useState('');
  const send = useMutation({
    mutationFn: () => assistedHiringService.sendMessage(req.id, body.trim()),
    onSuccess: (next) => {
      onSent(next);
      setBody('');
    },
    onError: (err) => showToast.error(saveErrorMessage(err, 'Your message was not sent')),
  });

  return (
    <Card padding="lg" id="conversation" className="scroll-mt-24">
      <h2 className="text-lg font-semibold text-[var(--text)]">Messages and history</h2>
      <p className="mt-0.5 text-sm text-[var(--text-muted)]">
        Everything about this request, with your messages to your specialist.
      </p>
      <div className="mt-4">
        <EventFeed events={req.events} audience="employer" />
      </div>
      {req.can.message && (
        <div className="mt-4 border-t border-[var(--border)] pt-4">
          <Textarea
            label="Message your specialist"
            rows={3}
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Ask a question or add something about the role…"
          />
          <div className="mt-2 flex justify-end">
            <Button
              leftIcon={<Send className="h-4 w-4" />}
              onClick={() => send.mutate()}
              disabled={!body.trim()}
              isLoading={send.isPending}
            >
              Send
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ── Asking for more, closing, rating ──────────────────────────────────

function MoreModal({
  req,
  open,
  roleId: chosen,
  onClose,
  onDone,
}: {
  req: AssistedEmployerRequest;
  open: boolean;
  /** The role it is for; '' lets them pick one that can still ask */
  roleId: string;
  onClose: () => void;
  onDone: Apply;
}) {
  const [note, setNote] = useState('');
  // Roles that may still ask (27 Nov 2026: once per role)
  const askable = req.roles.filter((r) => req.can.roles[r.id]?.requestMore);
  const [roleId, setRoleId] = useState(chosen || (askable.length === 1 ? askable[0].id : ''));
  const role = req.roles.find((r) => r.id === roleId);
  const ask = useMutation({
    mutationFn: () =>
      assistedHiringService.requestMore(req.id, note.trim() || null, roleId || undefined),
    onSuccess: (next) => {
      onDone(next);
      onClose();
      setNote('');
      showToast.success('Request sent', 'Your specialist will send more profiles.');
    },
    onError: (err) => showToast.error(saveErrorMessage(err, 'Your request was not sent')),
  });
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Ask for more profiles"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => ask.mutate()}
            isLoading={ask.isPending}
            disabled={req.roles.length > 1 && !roleId}
          >
            Ask for more
          </Button>
        </>
      }
    >
      <p className="text-sm text-[var(--text-muted)]">
        {req.roles.length > 1
          ? 'You can ask once for each role, once its promised candidates are delivered and while the request is valid.'
          : 'You can ask once while the request is valid.'}{' '}
        Tell your specialist what to change so the next profiles fit better.
      </p>
      {req.roles.length > 1 && (
        <div className="mt-3 space-y-2">
          <p className="text-sm font-medium text-[var(--text)]">Which role?</p>
          {askable.length === 0 && (
            <p className="text-sm text-[var(--text-muted)]">No role can ask for more right now.</p>
          )}
          {askable.map((r) => (
            <label
              key={r.id}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${
                roleId === r.id
                  ? 'border-primary bg-primary/5'
                  : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]'
              }`}
            >
              <span className="flex items-center gap-2">
                <input
                  type="radio"
                  name="more-role"
                  className="accent-primary"
                  checked={roleId === r.id}
                  onChange={() => setRoleId(r.id)}
                />
                {r.title || 'Role'}
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {r.progress.delivered} delivered
              </span>
            </label>
          ))}
        </div>
      )}
      {role && req.roles.length === 1 && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">For {role.title || 'the role'}.</p>
      )}
      {/* The space above goes outside the field: a Textarea's className is its box's */}
      <div className="mt-3">
        <Textarea
          label="What should be different? (optional)"
          rows={4}
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. More hands-on backend experience; Pune or remote; notice under 30 days"
        />
      </div>
    </Modal>
  );
}

function CloseModal({
  req,
  open,
  onClose,
  onDone,
}: {
  req: AssistedEmployerRequest;
  open: boolean;
  onClose: () => void;
  onDone: Apply;
}) {
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const close = useMutation({
    mutationFn: () => assistedHiringService.close(req.id, rating || null, feedback.trim() || null),
    onSuccess: (next) => {
      onDone(next);
      onClose();
      showToast.success('Request closed', 'Thank you for working with us.');
    },
    onError: (err) => showToast.error(saveErrorMessage(err, 'The request was not closed')),
  });
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Close this request"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Not yet
          </Button>
          <Button onClick={() => close.mutate()} isLoading={close.isPending}>
            Close request
          </Button>
        </>
      }
    >
      <p className="text-sm text-[var(--text-muted)]">
        Closing tells your specialist you are done
        {req.status === 'IN_PROGRESS'
          ? ', and stops the search for the candidates not delivered yet'
          : ''}
        . The profiles, their CVs and this history stay here.
      </p>
      <div className="mt-4">
        <p className="text-sm font-medium text-[var(--text)]">How did we do? (optional)</p>
        <div className="mt-1">
          <StarRating value={rating} onChange={setRating} />
        </div>
      </div>
      <div className="mt-3">
        <Textarea
          label="Anything to tell us? (optional)"
          rows={3}
          maxLength={2000}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
        />
      </div>
    </Modal>
  );
}

function RateModal({
  req,
  open,
  onClose,
  onDone,
}: {
  req: AssistedEmployerRequest;
  open: boolean;
  onClose: () => void;
  onDone: Apply;
}) {
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const rate = useMutation({
    mutationFn: () => assistedHiringService.rate(req.id, rating, feedback.trim() || null),
    onSuccess: (next) => {
      onDone(next);
      onClose();
      showToast.success('Thank you for rating us');
    },
    onError: (err) => showToast.error(saveErrorMessage(err, 'Your rating was not saved')),
  });
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Rate the service"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Later
          </Button>
          <Button onClick={() => rate.mutate()} disabled={!rating} isLoading={rate.isPending}>
            Send rating
          </Button>
        </>
      }
    >
      <p className="text-sm text-[var(--text-muted)]">
        How was working with {req.specialist?.name ?? 'your specialist'}
        {req.roleTitle ? ` on the ${req.roleTitle} role` : ''}?
      </p>
      <div className="mt-3">
        <StarRating value={rating} onChange={setRating} />
      </div>
      <div className="mt-3">
        <Textarea
          label="What went well, and what could be better? (optional)"
          rows={3}
          maxLength={2000}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
        />
      </div>
    </Modal>
  );
}
