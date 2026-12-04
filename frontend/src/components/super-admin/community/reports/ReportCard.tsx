'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Eye, Gavel, Mail } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button, { buttonVariants } from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { NAV_COUNTERS_KEY } from '@/hooks/use-nav-counters';
import { usePermissions } from '@/hooks/use-permissions';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import { dateTimeLabel } from '@/lib/community/india-time';
import { cn } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import type { ReportOutcome, StaffReport } from '@/types/community-admin';
import { LISTS } from '../BackToList';
import { COMMUNITY_KEYS } from '../keys';
import { OUTCOMES, outcomesFor, REASON_NAMES } from './names';
import RemovalDialog from './RemovalDialog';

/** A visitor's report, and what staff decide about it (docs/community-feed/PLAN.md 6.9). */

const reportsCount = (n: number) => `${n} ${n === 1 ? 'report' : 'reports'}`;

function HandleDialog({ report, onClose }: { report: StaffReport; onClose: () => void }) {
  const client = useQueryClient();
  const { can } = usePermissions();
  const choices = outcomesFor(report, can);
  const removal = report.reason === 'REMOVE_DETAILS';
  const [outcome, setOutcome] = useState<ReportOutcome | null>(
    removal && choices.includes('DETAILS_REMOVED') ? 'DETAILS_REMOVED' : null,
  );
  const [note, setNote] = useState('');
  const [all, setAll] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const others = (report.post?.open ?? 1) - 1;

  const save = async (decided: ReportOutcome): Promise<void> => {
    const { handled } = await communityAdmin.handleReport(report.id, {
      outcome: decided,
      note: note.trim(),
      all,
    });
    void client.invalidateQueries({ queryKey: COMMUNITY_KEYS.all });
    void client.invalidateQueries({ queryKey: NAV_COUNTERS_KEY });
    showToast.success(`${reportsCount(handled)} handled`, OUTCOMES[decided].done);
  };

  const submit = async () => {
    if (!outcome) {
      setProblem('Choose what to do.');
      return;
    }
    if (note.trim().length < 3) {
      setProblem('Say why, in a few words.');
      return;
    }
    setProblem(null);
    if (outcome === 'DETAILS_REMOVED') {
      setRemoving(true);
      return;
    }
    setBusy(true);
    try {
      await save(outcome);
      onClose();
    } catch (err) {
      setProblem(errorMessage(err, 'It couldn’t be saved. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (removing && report.post) {
    return (
      <RemovalDialog
        postId={report.post.id}
        number={report.postNumber}
        reportId={report.id}
        reason={note.trim()}
        // Only once they've gone is the report handled
        onRemoved={() => save('DETAILS_REMOVED')}
        onClose={onClose}
      />
    );
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`What should happen to ${postNumber(report.postNumber)}?`}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy} onClick={() => void submit()}>
            {outcome === 'DETAILS_REMOVED' ? 'Next' : 'Save'}
          </Button>
        </div>
      }
    >
      <div className="space-y-5 text-sm text-[var(--text)]">
        <fieldset className="space-y-1">
          <legend className="sr-only">What to do</legend>
          {choices.map((choice) => {
            const { label, about } = OUTCOMES[choice];
            return (
              <label
                key={choice}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-lg border p-3',
                  outcome === choice
                    ? 'border-primary bg-blue-50'
                    : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]',
                )}
              >
                <input
                  type="radio"
                  name="outcome"
                  checked={outcome === choice}
                  onChange={() => {
                    setOutcome(choice);
                    setProblem(null);
                  }}
                  className="accent-primary mt-0.5 h-4 w-4 shrink-0"
                />
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="block text-[var(--text-secondary)]">{about}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
        <Textarea
          label="Why?"
          required
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          helperText="This stays with the report and in the audit log, so don’t write anyone’s details here."
        />
        {others > 0 && (
          <Checkbox
            checked={all}
            onChange={(e) => setAll(e.target.checked)}
            label={`Also use this for its ${others} other open ${others === 1 ? 'report' : 'reports'}`}
            description="Read them first: someone may have asked for something else."
          />
        )}
        <p role="alert" className="text-error empty:hidden">
          {problem}
        </p>
      </div>
    </Modal>
  );
}

export default function ReportCard({
  report,
  withPost = true,
}: {
  report: StaffReport;
  /** Left out on the post's own page */
  withPost?: boolean;
}) {
  const { can } = usePermissions();
  const [handling, setHandling] = useState(false);
  const { post } = report;
  const open = report.status === 'OPEN';
  const number = postNumber(report.postNumber);
  const link = cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'min-h-11 sm:min-h-9');

  return (
    <article
      aria-label={`${REASON_NAMES[report.reason]}: ${number}`}
      className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-4 text-sm shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge size="sm" variant={report.reason === 'REMOVE_DETAILS' ? 'secondary' : 'error'}>
          {REASON_NAMES[report.reason]}
        </Badge>
        {!open && (
          <Badge size="sm" variant="success">
            Handled
          </Badge>
        )}
        {withPost && post && (
          <>
            <Badge size="sm">{LISTS[post.status].name}</Badge>
            {post.closed && <Badge size="sm">Closed</Badge>}
            {open && post.open > 1 && (
              <Badge size="sm" variant="warning">
                {`${post.open} open reports`}
              </Badge>
            )}
          </>
        )}
        {post?.hidden && (
          <Badge size="sm" variant="error">
            Hidden from visitors
          </Badge>
        )}
      </div>

      {withPost && (
        <h2
          dir="auto"
          className="text-base font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
        >
          {number}: {report.postHeadline}
        </h2>
      )}
      {report.details && (
        <p
          dir="auto"
          className="rounded-lg bg-[var(--bg-secondary)] px-3 py-2 [overflow-wrap:anywhere] whitespace-pre-line text-[var(--text)]"
        >
          {report.details}
        </p>
      )}
      {report.email ? (
        <p className="flex items-center gap-1.5">
          <Mail className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
          <a
            href={`mailto:${report.email}?subject=${encodeURIComponent(
              `Your request about ${number} on Hire Adda`,
            )}`}
            className="text-primary focus-visible:ring-primary/50 rounded-sm [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            {report.email}
          </a>
        </p>
      ) : (
        report.hasEmail && (
          <p className="text-[var(--text-secondary)]">
            They left an email address. Only staff who can act on reports can see it.
          </p>
        )
      )}
      <p className="text-xs text-[var(--text-secondary)]">
        Reported {dateTimeLabel(report.createdAt)}
      </p>

      {!open && (
        <div className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-950">
          <p className="font-medium">
            {report.outcome ? OUTCOMES[report.outcome].done : 'Handled'}
          </p>
          {report.note && (
            <p dir="auto" className="[overflow-wrap:anywhere]">
              {report.note}
            </p>
          )}
          <p className="text-xs">
            {report.handledAt ? dateTimeLabel(report.handledAt) : ''}
            {report.handledBy ? `, ${report.handledBy.name}` : ''}
          </p>
        </div>
      )}
      {withPost && !post && (
        <p className="text-[var(--text-secondary)]">This post has been deleted for good.</p>
      )}

      <div className="flex flex-wrap gap-2 empty:hidden">
        {open && can(PERM.COMMUNITY_REPORTS_RESOLVE) && (
          <Button
            size="sm"
            className="min-h-11 sm:min-h-9"
            leftIcon={<Gavel className="h-4 w-4" aria-hidden="true" />}
            onClick={() => setHandling(true)}
          >
            Handle<span className="sr-only"> this report</span>
          </Button>
        )}
        {withPost && post && can(PERM.COMMUNITY_POSTS_VIEW) && (
          <Link href={ROUTES.SUPER_ADMIN.COMMUNITY.POST(post.id)} className={link}>
            <Eye className="h-4 w-4 shrink-0" aria-hidden="true" /> Post details
            <span className="sr-only"> of {number}</span>
          </Link>
        )}
        {withPost && post?.url && (
          <a href={post.url} target="_blank" rel="noopener noreferrer" className={link}>
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" /> View
            <span className="sr-only"> {number} on the site (opens in a new tab)</span>
          </a>
        )}
      </div>
      {handling && <HandleDialog report={report} onClose={() => setHandling(false)} />}
    </article>
  );
}
