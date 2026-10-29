'use client';

/**
 * One ticket, as its requester sees it (candidate and employer help
 * centres): the conversation with attachments, a reply box that takes
 * screenshots and files, close / reopen, and the rating once it's resolved.
 * New replies appear without reloading (the page re-checks every 30 s).
 */

import { useRef, useState } from 'react';
import Link from 'next/link';
import { isFuture } from 'date-fns';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clock, GitMerge, Lock, Reply, RotateCcw, Send } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/Textarea';
import Spinner from '@/components/ui/Spinner';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import RequesterConversation from './RequesterConversation';
import SupportAttachmentInput, { SIGNED_IN_ATTACHMENT_LIMITS } from './SupportAttachmentInput';
import SatisfactionPicker, { SATISFACTION_OPTIONS } from './SatisfactionPicker';
import { ticketService } from '@/services/ticket.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { TICKET_CATEGORY_LABELS } from '@/constants/support-categories';
import { formatDate, formatRelativeDate } from '@/lib/utils';
import { useListHref } from '@/hooks/use-url-state';
import {
  TICKET_PRIORITY_COLORS,
  TICKET_PRIORITY_LABELS,
  TICKET_STATUS_COLORS,
  TICKET_STATUS_LABELS,
} from '@/types/ticket';
import type { PendingAttachment, SupportTicket, TicketSatisfaction } from '@/types/ticket';
import type { ApiError } from '@/types/api';

export default function RequesterTicketView({
  ticketId,
  role,
}: {
  ticketId: string;
  role: 'candidate' | 'employer';
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const [reply, setReply] = useState('');
  const [files, setFiles] = useState<PendingAttachment[]>([]);
  const [rating, setRating] = useState<TicketSatisfaction | null>(null);
  const [comment, setComment] = useState('');

  const requiredRole = role === 'employer' ? (['EMPLOYER'] as const) : (['CANDIDATE'] as const);
  // "Back to Help" returns to the tickets as they were left (tab, page)
  const helpHref = useListHref(role === 'employer' ? ROUTES.EMPLOYER.HELP : ROUTES.CANDIDATE.HELP);
  const detailHref =
    role === 'employer' ? ROUTES.EMPLOYER.TICKET_DETAIL : ROUTES.CANDIDATE.TICKET_DETAIL;

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.DETAIL(ticketId),
    queryFn: () => ticketService.getTicket(ticketId),
    enabled: !!ticketId,
    refetchInterval: 30_000,
  });
  const ticket: SupportTicket | undefined = data?.data;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.DETAIL(ticketId) });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.MY_LIST });
  };
  const onError = (fallback: string) => (err: unknown) =>
    showToast.error((err as ApiError)?.message || fallback);

  const send = useMutation({
    mutationFn: () =>
      ticketService.addMessage(ticketId, reply.trim(), false, undefined, { attachments: files }),
    onSuccess: () => {
      showToast.success('Reply sent');
      setReply('');
      setFiles([]);
      refresh();
    },
    onError: onError("Your reply couldn't be sent"),
  });
  const close = useMutation({
    mutationFn: () => ticketService.closeTicket(ticketId),
    onSuccess: () => {
      showToast.success('Ticket closed');
      refresh();
    },
    onError: onError("The ticket couldn't be closed"),
  });
  const reopen = useMutation({
    mutationFn: () => ticketService.reopenTicket(ticketId),
    onSuccess: () => {
      showToast.success('Ticket reopened');
      refresh();
    },
    onError: onError("The ticket couldn't be reopened"),
  });
  const rate = useMutation({
    mutationFn: () =>
      ticketService.submitSatisfaction(ticketId, rating!, comment.trim() || undefined),
    onSuccess: () => {
      showToast.success('Thank you for your feedback');
      setRating(null);
      setComment('');
      refresh();
    },
    onError: onError("Your feedback couldn't be saved"),
  });

  if (isLoading) {
    return (
      <DashboardLayout requiredRole={[...requiredRole]}>
        <div className="flex items-center justify-center py-32">
          <Spinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }
  if (!ticket) {
    return (
      <DashboardLayout requiredRole={[...requiredRole]}>
        <div className="py-32 text-center">
          <p className="text-[var(--text-muted)]">Ticket not found.</p>
          <Button
            variant="link"
            className="mt-4"
            onClick={() => router.push(helpHref)}
            tooltip="Return to help center"
          >
            Back to Help
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  const status = ticket.status;
  const isClosed = status === 'CLOSED';
  const done = status === 'RESOLVED' || isClosed;
  const canClose = status === 'OPEN' || status === 'IN_PROGRESS' || status === 'AWAITING_REPLY';
  const canReopen = done && !ticket.mergedInto;
  const canRate = done && !ticket.mergedInto;
  const waiting = status === 'AWAITING_REPLY';
  // A review counts for the current resolution unless the ticket was reopened
  // after it (ratings from before 25 Oct 2026 carry no date)
  const ratedNow =
    ticket.satisfaction &&
    (!ticket.reopenedAt ||
      (ticket.satisfactionAt && new Date(ticket.satisfactionAt) > new Date(ticket.reopenedAt)))
      ? ticket.satisfaction
      : null;
  const rated = ratedNow ? SATISFACTION_OPTIONS.find((o) => o.value === ratedNow) : null;
  const ratedBefore =
    !ratedNow && ticket.satisfaction
      ? SATISFACTION_OPTIONS.find((o) => o.value === ticket.satisfaction)
      : null;

  return (
    <DashboardLayout requiredRole={[...requiredRole]}>
      <div className="space-y-6">
        <div>
          <Tooltip content="Back to help center">
            <button
              type="button"
              onClick={() => router.push(helpHref)}
              className="hover:text-primary mb-4 inline-flex cursor-pointer items-center gap-1.5 text-sm text-[var(--text-muted)] transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Help
            </button>
          </Tooltip>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <p className="font-mono text-xs text-[var(--text-muted)]">{ticket.ticketNumber}</p>
              <h1 className="text-xl font-bold text-[var(--text)]">{ticket.subject}</h1>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${TICKET_STATUS_COLORS[status]}`}
                >
                  {waiting ? 'Waiting for your reply' : TICKET_STATUS_LABELS[status]}
                </span>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${TICKET_PRIORITY_COLORS[ticket.priority]}`}
                >
                  {TICKET_PRIORITY_LABELS[ticket.priority]}
                </span>
                <span className="inline-flex items-center rounded-full bg-[var(--bg-secondary)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]">
                  {TICKET_CATEGORY_LABELS[ticket.category] ?? ticket.category}
                </span>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              {canClose && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => close.mutate()}
                  isLoading={close.isPending}
                  leftIcon={<Lock className="h-4 w-4" />}
                  tooltip="Close this ticket"
                >
                  Close Ticket
                </Button>
              )}
              {canReopen && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => reopen.mutate()}
                  isLoading={reopen.isPending}
                  leftIcon={<RotateCcw className="h-4 w-4" />}
                  tooltip="Reopen this ticket"
                >
                  Reopen Ticket
                </Button>
              )}
            </div>
          </div>
        </div>

        {ticket.mergedInto && (
          <Card variant="bordered" className="flex items-center gap-3 text-sm">
            <GitMerge className="text-primary h-4 w-4 shrink-0" />
            <span className="text-[var(--text-secondary)]">
              We joined this ticket to{' '}
              <Link
                href={detailHref(ticket.mergedInto.id)}
                className="text-primary font-medium hover:underline"
              >
                {ticket.mergedInto.ticketNumber}
              </Link>
              . The conversation continues there.
            </span>
          </Card>
        )}

        {waiting && (
          <div className="border-primary/30 bg-primary-light/40 flex items-center gap-3 rounded-lg border px-4 py-3 text-sm">
            <Reply className="text-primary h-4 w-4 shrink-0" />
            <span className="text-[var(--text-secondary)]">
              Our team replied and is waiting for you. Answer below to keep the ticket moving.
            </span>
          </div>
        )}
        {(status === 'OPEN' || status === 'IN_PROGRESS') && !ticket.firstResponseAt && (
          <div className="flex items-center gap-3 rounded-lg bg-[var(--bg-secondary)] px-4 py-3 text-sm text-[var(--text-secondary)]">
            <Clock className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            {/* The target for this ticket's priority, from the help desk settings */}
            {ticket.firstResponseDueAt && isFuture(new Date(ticket.firstResponseDueAt)) ? (
              <span>
                We aim to reply by{' '}
                <strong className="text-[var(--text)]">
                  {formatDate(ticket.firstResponseDueAt, "EEE, MMM d 'at' h:mm a")}
                </strong>
                . We&apos;ll email you when we do.
              </span>
            ) : (
              <span>We&apos;ll reply as soon as we can and email you when we do.</span>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-lg bg-[var(--bg-secondary)] px-4 py-3 text-sm text-[var(--text-secondary)]">
          <span>
            <strong className="text-[var(--text)]">Created:</strong>{' '}
            {formatDate(ticket.createdAt, "MMM dd, yyyy 'at' h:mm a")}
          </span>
          <span>
            <strong className="text-[var(--text)]">Last updated:</strong>{' '}
            {formatRelativeDate(ticket.updatedAt)}
          </span>
          {ticket.assignedTo && (
            <span>
              <strong className="text-[var(--text)]">Assigned to:</strong>{' '}
              {ticket.assignedTo.firstName} {ticket.assignedTo.lastName}
            </span>
          )}
        </div>

        <Card variant="bordered">
          <h2 className="mb-4 text-base font-semibold text-[var(--text)]">Conversation</h2>
          <RequesterConversation
            messages={(ticket.messages ?? []).filter((m) => !m.isInternal)}
            loadAttachment={(attachmentId, thumb) =>
              ticketService.getAttachmentBlob(ticketId, attachmentId, thumb)
            }
          />
        </Card>

        {!ticket.mergedInto && (
          <Card variant="bordered">
            <form
              ref={formRef}
              onSubmit={(e) => {
                e.preventDefault();
                if (!reply.trim() && files.length === 0) {
                  showToast.error('Write a reply or attach a file');
                  return;
                }
                send.mutate();
              }}
              className="space-y-3"
            >
              <Textarea
                label="Reply"
                placeholder={
                  isClosed ? 'This ticket is closed. Reopen it to reply.' : 'Type your reply...'
                }
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                rows={4}
                maxLength={5000}
                disabled={isClosed}
              />
              {!isClosed && (
                <SupportAttachmentInput
                  value={files}
                  onChange={setFiles}
                  limits={SIGNED_IN_ATTACHMENT_LIMITS}
                  pasteTargetRef={formRef}
                  disabled={send.isPending}
                  compact
                />
              )}
              <div className="flex justify-end">
                <Button
                  type="submit"
                  size="sm"
                  isLoading={send.isPending}
                  disabled={isClosed || (!reply.trim() && files.length === 0)}
                  leftIcon={<Send className="h-4 w-4" />}
                  tooltip="Send your reply"
                >
                  Send Reply
                </Button>
              </div>
            </form>
          </Card>
        )}

        {canRate && (
          <Card variant="bordered" className="space-y-3">
            <div>
              <h3 className="text-base font-semibold text-[var(--text)]">
                {rated
                  ? 'Your rating'
                  : ratedBefore
                    ? 'How did we do this time?'
                    : 'How was your experience?'}
              </h3>
              <p className="text-sm text-[var(--text-secondary)]">
                {rated
                  ? 'You can change it if things have changed.'
                  : ratedBefore
                    ? `Last time you said "${ratedBefore.label}". Tell us how it went after we reopened it.`
                    : 'Your feedback helps us improve our support.'}
              </p>
            </div>
            <SatisfactionPicker
              value={rating ?? ratedNow}
              onChange={setRating}
              disabled={rate.isPending}
            />
            {ratedNow && ticket.satisfactionComment && !rating && (
              <p className="text-sm text-[var(--text-secondary)] italic">
                &ldquo;{ticket.satisfactionComment}&rdquo;
              </p>
            )}
            {rating && (
              <>
                <Textarea
                  label="Additional comments (optional)"
                  placeholder="Tell us more about your experience..."
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  rows={3}
                  maxLength={1000}
                />
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-[var(--text-muted)]">
                    {rating === 'NOT_SATISFIED'
                      ? 'Submitting reopens the ticket for a senior look.'
                      : ''}
                  </p>
                  <Button
                    size="sm"
                    onClick={() => rate.mutate()}
                    isLoading={rate.isPending}
                    tooltip="Submit your feedback"
                  >
                    Submit Feedback
                  </Button>
                </div>
              </>
            )}
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
}
