'use client';

/**
 * "My tickets" in the candidate and employer help centres: the new-ticket
 * form (the shared SupportRequestForm, with this audience's topics), the
 * ticket list with its tabs, and pagination. Employers can switch the form
 * to a hiring enquiry; candidates never see that option.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, MessageSquare, Paperclip, Plus, Reply, Tag, X } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Pagination from '@/components/ui/Pagination';
import Spinner from '@/components/ui/Spinner';
import EmptyState from '@/components/ui/EmptyState';
import SupportRequestForm from './SupportRequestForm';
import { ticketService } from '@/services/ticket.service';
import { QUERY_KEYS, PAGINATION } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import { TICKET_CATEGORY_LABELS } from '@/constants/support-categories';
import { formatRelativeDate, cn } from '@/lib/utils';
import { TICKET_STATUS_COLORS, TICKET_STATUS_LABELS } from '@/types/ticket';
import type { SupportTicket, TicketCategory, TicketStatus } from '@/types/ticket';

type TabKey = 'all' | 'active' | 'waiting' | 'resolved' | 'closed';

const TABS: { key: TabKey; label: string; status?: TicketStatus | 'ACTIVE' }[] = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Open', status: 'ACTIVE' },
  { key: 'waiting', label: 'Waiting for you', status: 'AWAITING_REPLY' },
  { key: 'resolved', label: 'Resolved', status: 'RESOLVED' },
  { key: 'closed', label: 'Closed', status: 'CLOSED' },
];
const TAB_KEYS = TABS.map((t) => t.key);

export default function HelpCenterTickets({
  role,
  defaultCategory = 'GENERAL',
}: {
  role: 'candidate' | 'employer';
  defaultCategory?: TicketCategory;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  // The tab and page live in the address, so coming back from a ticket keeps them
  const [activeTab, setActiveTab] = useUrlParam<TabKey>('tab', 'all', TAB_KEYS);
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.DEFAULT_LIMIT);
  const [showForm, setShowForm] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const status = TABS.find((t) => t.key === activeTab)?.status;
  const { data, isLoading } = useQuery({
    queryKey: [...QUERY_KEYS.TICKETS.MY_LIST, activeTab, page, pageSize],
    queryFn: () => ticketService.getMyTickets(page, pageSize, status as TicketStatus | undefined),
  });
  const tickets: SupportTicket[] = data?.data?.items ?? [];
  const totalPages = data?.data?.totalPages ?? 1;
  const totalItems = data?.data?.total ?? 0;
  const detail =
    role === 'employer' ? ROUTES.EMPLOYER.TICKET_DETAIL : ROUTES.CANDIDATE.TICKET_DETAIL;

  return (
    <section>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-[var(--text)]">My Tickets</h2>
        <Button
          size="sm"
          leftIcon={showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          variant={showForm ? 'outline' : 'primary'}
          onClick={() => {
            setShowForm(!showForm);
            setFormKey((k) => k + 1);
          }}
          tooltip={showForm ? 'Cancel creating ticket' : 'Create a new support ticket'}
        >
          {showForm ? 'Cancel' : 'Create New Ticket'}
        </Button>
      </div>

      {showForm && (
        <Card variant="bordered" className="mb-6">
          <h3 className="mb-4 text-base font-semibold text-[var(--text)]">New Support Ticket</h3>
          <SupportRequestForm
            key={formKey}
            surface="help-center"
            pageContext={`help-center-${role}`}
            audience={role}
            defaultCategory={defaultCategory}
            allowHiringEnquiry={role === 'employer'}
            onSubmitted={(r) => {
              queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.MY_LIST });
              if (r.ticketId) router.push(detail(r.ticketId));
            }}
            onClose={() => setShowForm(false)}
          />
        </Card>
      )}

      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-[var(--border)]">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setActiveTab(tab.key);
              setPage(1);
            }}
            className={cn(
              '-mb-px border-b-2 px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-200',
              activeTab === tab.key
                ? 'border-primary text-primary'
                : 'border-transparent text-[var(--text-muted)] hover:border-[var(--border)] hover:text-[var(--text)]',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Spinner size="lg" />
        </div>
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No tickets found"
          description={
            activeTab === 'all'
              ? 'You have not created any support tickets yet.'
              : `No ${TABS.find((t) => t.key === activeTab)?.label.toLowerCase()} tickets.`
          }
          action={
            !showForm ? (
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  setShowForm(true);
                  setFormKey((k) => k + 1);
                }}
                tooltip="Create a new support ticket"
              >
                Create New Ticket
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {tickets.map((ticket) => {
            const waiting = ticket.status === 'AWAITING_REPLY';
            return (
              <Card
                key={ticket.id}
                variant="bordered"
                padding="sm"
                onClick={() => router.push(detail(ticket.id))}
                className={cn(
                  'hover:border-primary/40 cursor-pointer',
                  waiting && 'border-l-primary border-l-4',
                )}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[var(--text-muted)]">
                        {ticket.ticketNumber}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TICKET_STATUS_COLORS[ticket.status]}`}
                      >
                        {waiting ? 'Waiting for your reply' : TICKET_STATUS_LABELS[ticket.status]}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-[var(--bg-secondary)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                        <Tag className="mr-1 h-3 w-3" />
                        {TICKET_CATEGORY_LABELS[ticket.category] ?? ticket.category}
                      </span>
                    </div>
                    <p className="truncate text-sm font-medium text-[var(--text)]">
                      {ticket.subject}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-4 text-xs text-[var(--text-muted)]">
                    {waiting && (
                      <span className="text-primary flex items-center gap-1 font-medium">
                        <Reply className="h-3.5 w-3.5" /> Reply needed
                      </span>
                    )}
                    {!!ticket._count?.attachments && (
                      <span className="flex items-center gap-1">
                        <Paperclip className="h-3.5 w-3.5" />
                        {ticket._count.attachments}
                      </span>
                    )}
                    {ticket._count?.messages !== undefined && (
                      <span className="flex items-center gap-1">
                        <MessageSquare className="h-3.5 w-3.5" />
                        {ticket._count.messages}
                      </span>
                    )}
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {formatRelativeDate(ticket.updatedAt)}
                    </span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {totalItems > 0 && (
        <div className="mt-6">
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
            totalItems={totalItems}
            pageSize={pageSize}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        </div>
      )}
    </section>
  );
}
