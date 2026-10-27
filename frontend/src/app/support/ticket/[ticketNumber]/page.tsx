'use client';

/**
 * /support/ticket/[ticketNumber]?t=<token> — a ticket from someone without
 * an account, opened from the link in our emails. They can read the
 * conversation, reply with files, reopen it and rate it. For a ticket that
 * belongs to an account the link only shows the status: the conversation
 * is in that account's help centre.
 */

import { Suspense, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogIn, RotateCcw, Send } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/Textarea';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import RequesterConversation from '@/components/support/RequesterConversation';
import SupportAttachmentInput, {
  GUEST_ATTACHMENT_LIMITS,
} from '@/components/support/SupportAttachmentInput';
import SatisfactionPicker from '@/components/support/SatisfactionPicker';
import { ticketService } from '@/services/ticket.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { TICKET_CATEGORY_LABELS } from '@/constants/support-categories';
import { TICKET_STATUS_COLORS, TICKET_STATUS_LABELS } from '@/types/ticket';
import { formatDate } from '@/lib/utils';
import type { PendingAttachment, TicketSatisfaction } from '@/types/ticket';
import type { ApiError } from '@/types/api';

function GuestTicket() {
  const params = useParams();
  const search = useSearchParams();
  const ticketNumber = String(params.ticketNumber || '').toUpperCase();
  const token = search.get('t') || '';
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const [reply, setReply] = useState('');
  const [files, setFiles] = useState<PendingAttachment[]>([]);
  const [rating, setRating] = useState<TicketSatisfaction | null>(null);
  const [comment, setComment] = useState('');

  const key = QUERY_KEYS.TICKETS.PUBLIC(ticketNumber);
  const { data, isLoading, error } = useQuery({
    queryKey: key,
    queryFn: () => ticketService.getPublicTicket(ticketNumber, token),
    enabled: !!ticketNumber && token.length === 32,
    refetchInterval: 60_000,
    retry: false,
  });
  const ticket = data?.data;

  const send = useMutation({
    mutationFn: () => ticketService.addPublicMessage(ticketNumber, token, reply, files),
    onSuccess: () => {
      setReply('');
      setFiles([]);
      showToast.success('Reply sent');
      queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (e) =>
      showToast.error((e as unknown as ApiError)?.message || "Your reply couldn't be sent"),
  });
  const reopen = useMutation({
    mutationFn: () => ticketService.reopenPublicTicket(ticketNumber, token),
    onSuccess: () => {
      showToast.success('Ticket reopened');
      queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (e) =>
      showToast.error((e as unknown as ApiError)?.message || "The ticket couldn't be reopened"),
  });
  const rate = useMutation({
    mutationFn: () => ticketService.ratePublicTicket(ticketNumber, token, rating!, comment),
    onSuccess: () => {
      showToast.success('Thanks for the feedback');
      queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (e) =>
      showToast.error((e as unknown as ApiError)?.message || "Your rating couldn't be saved"),
  });

  if (token.length !== 32 || error) {
    return (
      <Card className="mx-auto max-w-xl text-center">
        <h1 className="text-xl font-semibold text-[var(--text)]">This link isn&apos;t valid</h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          It may be incomplete or out of date. Use the link in the latest email about your ticket,
          or contact us and quote your ticket number.
        </p>
        <Link
          href={ROUTES.PUBLIC.CONTACT}
          className="text-primary mt-4 inline-block text-sm hover:underline"
        >
          Contact support
        </Link>
      </Card>
    );
  }
  if (isLoading || !ticket) {
    return (
      <div className="flex justify-center py-20">
        <Spinner size="lg" />
      </div>
    );
  }

  const closed = ticket.status === 'CLOSED' || ticket.status === 'RESOLVED';

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono text-xl font-bold text-[var(--text)]">{ticket.ticketNumber}</h1>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${TICKET_STATUS_COLORS[ticket.status]}`}
          >
            {TICKET_STATUS_LABELS[ticket.status]}
          </span>
        </div>
        <p className="mt-1 text-lg text-[var(--text-secondary)]">{ticket.subject}</p>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          {TICKET_CATEGORY_LABELS[ticket.category]} · opened{' '}
          {formatDate(ticket.createdAt, 'dd MMM yyyy')}
        </p>
      </div>

      {ticket.mergedInto && (
        <Card className="text-sm text-[var(--text-secondary)]">
          This ticket was joined to{' '}
          <span className="font-mono font-semibold">{ticket.mergedInto.ticketNumber}</span>; the
          conversation continues there. Use the link in the email about that ticket.
        </Card>
      )}

      {ticket.requiresSignIn ? (
        <Card className="space-y-3">
          <p className="text-sm text-[var(--text-secondary)]">
            This ticket belongs to a Hire Adda account. Sign in to read and answer the conversation.
          </p>
          {ticket.signInUrl && (
            <a href={ticket.signInUrl}>
              <Button leftIcon={<LogIn className="h-4 w-4" />}>Sign in to view</Button>
            </a>
          )}
        </Card>
      ) : (
        <Card>
          <RequesterConversation
            messages={ticket.messages}
            loadAttachment={(id, thumb) =>
              ticketService.getPublicAttachmentBlob(ticketNumber, token, id, thumb)
            }
          />
        </Card>
      )}

      {ticket.canRate && (
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            {ticket.satisfaction
              ? 'Your rating'
              : ticket.previousSatisfaction
                ? 'How did we do this time?'
                : 'How did we do?'}
          </h2>
          <SatisfactionPicker
            value={rating ?? ticket.satisfaction}
            onChange={setRating}
            disabled={rate.isPending}
          />
          {(rating || ticket.satisfaction) && (
            <Textarea
              rows={2}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={
                ticket.satisfactionComment || 'Anything you would like to add? (optional)'
              }
              maxLength={1000}
            />
          )}
          {rating && (
            <div className="flex justify-end">
              <Button size="sm" onClick={() => rate.mutate()} isLoading={rate.isPending}>
                Save rating
              </Button>
            </div>
          )}
        </Card>
      )}

      {!ticket.requiresSignIn &&
        !ticket.mergedInto &&
        (closed ? (
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--text-secondary)]">
              Still need help with this? Reopen the ticket and reply.
            </p>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => reopen.mutate()}
              isLoading={reopen.isPending}
            >
              Reopen ticket
            </Button>
          </Card>
        ) : (
          <Card>
            <form
              ref={formRef}
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!reply.trim() && files.length === 0) return;
                send.mutate();
              }}
            >
              <Textarea
                label="Reply"
                rows={4}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Write your reply…"
                maxLength={5000}
              />
              <SupportAttachmentInput
                value={files}
                onChange={setFiles}
                limits={GUEST_ATTACHMENT_LIMITS}
                pasteTargetRef={formRef}
                disabled={send.isPending}
                compact
              />
              <div className="flex justify-end">
                <Button
                  type="submit"
                  isLoading={send.isPending}
                  leftIcon={<Send className="h-4 w-4" />}
                  disabled={!reply.trim() && files.length === 0}
                >
                  Send reply
                </Button>
              </div>
            </form>
          </Card>
        ))}
    </div>
  );
}

export default function GuestTicketPage() {
  return (
    <PublicLayout>
      <div className="under-public-header bg-[var(--bg-secondary)]">
        <div className="px-4 py-10 sm:px-6 lg:px-8">
          <Suspense
            fallback={
              <div className="flex justify-center py-20">
                <Spinner size="lg" />
              </div>
            }
          >
            <GuestTicket />
          </Suspense>
        </div>
      </div>
    </PublicLayout>
  );
}
