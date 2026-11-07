'use client';

import { useRef, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { Calendar, Clock, CheckCircle, XCircle, MessageSquare, RotateCcw } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import LockBanner from '@/components/admin/LockBanner';
import { useResourceLock } from '@/hooks/use-resource-lock';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Spinner from '@/components/ui/Spinner';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import AgentConversation from '@/components/admin/tickets/AgentConversation';
import ReplyComposer, { type ReplyComposerHandle } from '@/components/admin/tickets/ReplyComposer';
import ReplyAssistPanel from '@/components/admin/tickets/ReplyAssistPanel';
import {
  RequesterCard,
  CompanyCard,
  HistoryCard,
} from '@/components/admin/tickets/TicketInsightCards';
import {
  SourcePanel,
  TriagePanel,
  SlaPanel,
  SatisfactionPanel,
  MoreActionsPanel,
} from '@/components/admin/tickets/TicketSidePanels';
import MessageBody from '@/components/support/MessageBody';
import { ticketService } from '@/services/ticket.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { TICKET_CATEGORY_LABELS } from '@/constants/support-categories';
import { formatDate } from '@/lib/utils';
import type { TicketStatus } from '@/types/ticket';
import type { ApiError } from '@/types/api';
import {
  TICKET_STATUS_LABELS,
  TICKET_STATUS_COLORS,
  TICKET_PRIORITY_LABELS,
  TICKET_PRIORITY_COLORS,
} from '@/types/ticket';
import { useAuthStore } from '@/store/auth.store';
import { useListHref } from '@/hooks/use-url-state';
import AuditHistoryLink from '@/components/audit/AuditHistoryLink';

const statusOptions = Object.entries(TICKET_STATUS_LABELS).map(([value, label]) => ({
  value,
  label,
}));

export default function AdminTicketDetailPage() {
  const params = useParams();
  const id = params.id as string;
  // "Back to tickets" returns to the list as it was left
  const ticketsHref = useListHref(ROUTES.ADMIN.TICKETS);

  // Presence for the shared help-desk queue — see the LockBanner comment in
  // the render for why this never escalates to an edit lock.
  const presence = useResourceLock('SupportTicket', id);
  const { can } = usePermissions();
  const role = useAuthStore((s) => s.user?.role);
  const queryClient = useQueryClient();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<ReplyComposerHandle>(null);

  const canReply = can(PERM.SUPPORT_TICKETS_REPLY);
  const canNotes = can(PERM.SUPPORT_TICKETS_NOTES);
  const canStatus = can(PERM.SUPPORT_TICKETS_STATUS);
  const canAssign = can(PERM.SUPPORT_TICKETS_ASSIGN);

  // ── Ticket (re-checked every 30 s, so replies and the subject keep up) ──
  const { data: ticketData, isLoading } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.DETAIL(id),
    queryFn: () => ticketService.getTicket(id),
    enabled: !!id,
    refetchInterval: 30_000,
  });
  const ticket = ticketData?.data;

  const { data: insightsData, isLoading: insightsLoading } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.INSIGHTS(id),
    queryFn: () => ticketService.getInsights(id),
    enabled: !!id && !!ticket,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const insights = insightsData?.data;

  const { data: assistData, isLoading: assistLoading } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.REPLY_ASSIST(id),
    queryFn: () => ticketService.getReplyAssist(id),
    enabled: !!id && !!ticket && canReply,
    staleTime: 60 * 1000,
  });
  const assist = assistData?.data;

  /**
   * Assignee options.
   *
   * Sourced from the purpose-built `/tickets/agents` endpoint, NOT from
   * `/admin/users?role=ADMIN` — that route deliberately refuses to enumerate
   * admin accounts. Only fetched when the caller can actually assign.
   */
  const { data: agentsData } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.AGENTS,
    queryFn: () => ticketService.listAgents(),
    enabled: canAssign,
    staleTime: 5 * 60 * 1000,
  });
  const assigneeOptions = [
    { value: '', label: 'Unassigned' },
    ...(agentsData?.data ?? []).map((a) => ({
      value: a.id,
      label: `${a.firstName || ''} ${a.lastName || ''}`.trim() || a.email,
    })),
  ];

  const messageCount = ticket?.messages?.length ?? 0;
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messageCount]);

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.DETAIL(id) });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.ALL_LIST });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.STATS });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.REPLY_ASSIST(id) });
  }, [queryClient, id]);

  const updateStatusMutation = useMutation({
    mutationFn: (status: TicketStatus) => ticketService.updateStatus(id, status),
    onSuccess: () => {
      showToast.success('Status updated');
      refresh();
    },
    onError: (err) =>
      showToast.error((err as unknown as ApiError).message || 'Failed to update status'),
  });

  const assignMutation = useMutation({
    mutationFn: (assignedToId: string) => ticketService.assignTicket(id, assignedToId || null),
    onSuccess: () => {
      showToast.success('Ticket reassigned');
      refresh();
    },
    onError: (err) =>
      showToast.error((err as unknown as ApiError).message || 'Failed to assign ticket'),
  });

  const onInsert = useCallback((html: string, macroId?: string) => {
    composerRef.current?.insert(html, macroId);
  }, []);

  const layout = (children: React.ReactNode) => (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[PERM.SUPPORT_TICKETS_VIEW, PERM.SUPPORT_TICKETS_VIEW_ALL]}
    >
      {children}
    </DashboardLayout>
  );

  if (isLoading) {
    return layout(
      <div className="flex items-center justify-center py-20">
        <Spinner size="lg" />
      </div>,
    );
  }

  if (!ticket) {
    return layout(
      <div className="py-20 text-center">
        <p className="text-[var(--text-muted)]">Ticket not found.</p>
        <Tooltip content="Return to tickets list">
          <Link href={ticketsHref} className="text-primary mt-4 inline-block hover:underline">
            Back to tickets
          </Link>
        </Tooltip>
      </div>,
    );
  }

  const messages = ticket.messages || [];
  const userDetailHref =
    role === 'SUPER_ADMIN' ? ROUTES.SUPER_ADMIN.USER_DETAIL : ROUTES.ADMIN.USER_DETAIL;
  const done = ticket.status === 'RESOLVED' || ticket.status === 'CLOSED';

  return layout(
    <div className="space-y-6">
      {/* The classic help-desk collision: two agents open the same ticket
          and both reply. Presence makes that visible before either starts
          typing. Deliberately presence-only — replies are append-only, so
          there is no overwrite to prevent and an edit lock would just
          stop a legitimate second responder. */}
      <LockBanner lock={presence} entityLabel="ticket" />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-[var(--text)]">{ticket.ticketNumber}</h1>
            <AuditHistoryLink kind="record" id={id} entity="SupportTicket" />
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TICKET_STATUS_COLORS[ticket.status]}`}
            >
              {TICKET_STATUS_LABELS[ticket.status]}
            </span>
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TICKET_PRIORITY_COLORS[ticket.priority]}`}
            >
              {TICKET_PRIORITY_LABELS[ticket.priority]}
            </span>
            <span className="inline-flex items-center rounded-full bg-[var(--bg-secondary)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
              {TICKET_CATEGORY_LABELS[ticket.category] ?? ticket.category}
            </span>
            {ticket.isSpam && (
              <span className="rounded-full bg-[var(--error-light)] px-2 py-0.5 text-xs font-medium text-[var(--error)]">
                Spam
              </span>
            )}
          </div>
          <p className="mt-1 text-lg text-[var(--text-secondary)]">{ticket.subject}</p>
        </div>
        <Tooltip content="Return to tickets list">
          <Link
            href={ticketsHref}
            className="text-primary text-sm whitespace-nowrap hover:underline"
          >
            Back to all tickets
          </Link>
        </Tooltip>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left — conversation and reply */}
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <div className="mb-3 flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[var(--text-muted)]" />
              <h3 className="text-sm font-medium text-[var(--text-secondary)]">
                Conversation ({messages.length})
              </h3>
            </div>
            <div data-lenis-prevent className="max-h-[560px] overflow-y-auto pr-1">
              <AgentConversation
                messages={messages}
                loadAttachment={(attachmentId, thumb) =>
                  ticketService.getAttachmentBlob(id, attachmentId, thumb)
                }
              />
              <div ref={messagesEndRef} />
            </div>
          </Card>

          {canReply ? (
            <Card>
              <ReplyComposer
                key={ticket.id}
                ref={composerRef}
                ticket={ticket}
                macros={assist?.macros ?? []}
                canNotes={canNotes}
                canSetStatus={canStatus}
                onSent={refresh}
              />
              {ticket.status === 'CLOSED' && canStatus && (
                <div className="mt-3 flex justify-end">
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<RotateCcw className="h-4 w-4" />}
                    onClick={() => updateStatusMutation.mutate('OPEN')}
                    isLoading={updateStatusMutation.isPending}
                  >
                    Reopen to reply
                  </Button>
                </div>
              )}
            </Card>
          ) : (
            <Card>
              <p className="text-sm text-[var(--text-muted)]">
                You can read this ticket but not reply to it.
              </p>
            </Card>
          )}

          {canReply && (
            <ReplyAssistPanel
              ticket={ticket}
              assist={assist}
              loading={assistLoading}
              onInsert={onInsert}
            />
          )}

          {/* The original description, for reference beside the thread */}
          <Card>
            <h3 className="mb-2 text-sm font-medium text-[var(--text-secondary)]">
              Original request
            </h3>
            <MessageBody
              html={messages[0]?.body || ticket.description}
              className="text-sm text-[var(--text)]"
            />
          </Card>
        </div>

        {/* Right — who, where, and controls */}
        <div className="space-y-4">
          <RequesterCard
            ticket={ticket}
            insights={insights}
            loading={insightsLoading}
            userDetailHref={userDetailHref}
          />
          <CompanyCard insights={insights} loading={insightsLoading} />

          {canAssign && (
            <Card>
              <h3 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">Assigned To</h3>
              <Select
                options={assigneeOptions}
                value={ticket.assignedToId || ''}
                onChange={(v) => v !== (ticket.assignedToId || '') && assignMutation.mutate(v)}
                placeholder="Select admin..."
                disabled={assignMutation.isPending}
                searchable
              />
            </Card>
          )}

          <Card>
            <h3 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">Status</h3>
            <Select
              options={statusOptions}
              value={ticket.status}
              onChange={(v) =>
                v && v !== ticket.status && updateStatusMutation.mutate(v as TicketStatus)
              }
              disabled={!canStatus || updateStatusMutation.isPending}
              clearable={false}
            />
            {canStatus && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  tooltip="Mark this ticket as resolved"
                  onClick={() => updateStatusMutation.mutate('RESOLVED')}
                  disabled={done || updateStatusMutation.isPending}
                  className="justify-center"
                >
                  <CheckCircle className="mr-1.5 h-4 w-4" />
                  Resolve
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  tooltip="Close this ticket"
                  onClick={() => updateStatusMutation.mutate('CLOSED')}
                  disabled={ticket.status === 'CLOSED' || updateStatusMutation.isPending}
                  className="justify-center"
                >
                  <XCircle className="mr-1.5 h-4 w-4" />
                  Close
                </Button>
              </div>
            )}
          </Card>

          <TriagePanel
            ticket={ticket}
            canTriage={can(PERM.SUPPORT_TICKETS_TRIAGE)}
            onChanged={refresh}
          />
          <SlaPanel ticket={ticket} />
          <SourcePanel ticket={ticket} />
          <SatisfactionPanel ticket={ticket} />
          <HistoryCard insights={insights} />
          <MoreActionsPanel
            ticket={ticket}
            canMerge={can(PERM.SUPPORT_TICKETS_MERGE)}
            canSpam={can(PERM.SUPPORT_TICKETS_SPAM)}
            canConvert={can(PERM.SUPPORT_ENQUIRIES_MANAGE)}
            onChanged={refresh}
          />

          <Card>
            <h3 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">Timestamps</h3>
            <div className="space-y-2 text-sm">
              {[
                { label: 'Created', icon: Calendar, at: ticket.createdAt },
                { label: 'First Response', icon: Clock, at: ticket.firstResponseAt },
                { label: 'Resolved', icon: CheckCircle, at: ticket.resolvedAt },
                { label: 'Closed', icon: XCircle, at: ticket.closedAt },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--text-muted)]">
                    <row.icon className="h-3.5 w-3.5" /> {row.label}
                  </span>
                  <span className="text-[var(--text)]">
                    {row.at ? formatDate(row.at, 'MMM dd, yyyy HH:mm') : '--'}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>,
  );
}
