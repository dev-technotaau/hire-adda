'use client';

/**
 * Contact messages: submissions to the original POST /contact endpoint
 * (support.contact.view). The site's own forms open tickets directly; each
 * of these opens a ticket too, linked here, which is where it's answered.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Inbox, Search, Trash2 } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import Spinner from '@/components/ui/Spinner';
import EmptyState from '@/components/ui/EmptyState';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { contactService } from '@/services/contact.service';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlNumber, useUrlPageSize, useUrlParam, useUrlSearch } from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { QUERY_KEYS, PAGINATION } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { cn, formatRelativeDate } from '@/lib/utils';
import { TICKET_STATUS_COLORS, TICKET_STATUS_LABELS } from '@/types/ticket';
import type { ApiError } from '@/types/api';

export default function ContactMessagesPage() {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  // Search, filter and page live in the address (the search after a pause,
  // back to page 1), so a reload or coming back finds the list as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.DEFAULT_LIMIT);
  const [read, setRead] = useUrlParam('read', '', ['', 'true', 'false']);
  const [searchInput, setSearchInput, search] = useUrlSearch('q', { resetKeys: ['page'] });
  const [open, setOpen] = useState<string | null>(null);

  const filters = {
    page,
    limit: pageSize,
    ...(read && { isRead: read as 'true' | 'false' }),
    ...(search && { search }),
  };
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.CONTACT_MESSAGES(filters),
    queryFn: () => contactService.listMessages(filters),
  });
  const items = data?.data?.items ?? [];

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['contact-messages'] });
  const markRead = useMutation({
    mutationFn: (id: string) => contactService.markRead(id),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => contactService.deleteMessage(id),
    onSuccess: () => {
      showToast.success('Message deleted');
      refresh();
    },
    onError: (err) =>
      showToast.error((err as unknown as ApiError)?.message || "It couldn't be deleted"),
  });

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.SUPPORT_CONTACT_VIEW}
    >
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Contact Messages</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Messages sent to the contact API. Each one opened a ticket; answer it there.
          </p>
        </div>

        <Card>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input
                type="search"
                placeholder="Search name, email or subject…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                leftIcon={<Search className="h-4 w-4" />}
              />
            </div>
            <Select
              options={[
                { value: '', label: 'All messages' },
                { value: 'false', label: 'Unread' },
                { value: 'true', label: 'Read' },
              ]}
              value={read}
              onChange={(v) => {
                setRead(v);
                setPage(1);
              }}
            />
          </div>
        </Card>

        <Card padding="sm">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner size="lg" />
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="No contact messages"
              description="Nothing has come in through the contact API."
            />
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {items.map((m) => (
                <li key={m.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => {
                        setOpen(open === m.id ? null : m.id);
                        if (!m.isRead) markRead.mutate(m.id);
                      }}
                    >
                      <p
                        className={cn(
                          'truncate text-sm text-[var(--text)]',
                          !m.isRead && 'font-semibold',
                        )}
                      >
                        {m.subject}
                      </p>
                      <p className="truncate text-xs text-[var(--text-muted)]">
                        {m.name} · {m.email} · {formatRelativeDate(m.createdAt)}
                      </p>
                    </button>
                    <div className="flex shrink-0 items-center gap-2">
                      {m.ticket ? (
                        <Link
                          href={ROUTES.ADMIN.TICKET_DETAIL(m.ticket.id)}
                          className="inline-flex items-center gap-1.5 text-xs"
                        >
                          <span className="text-primary font-mono hover:underline">
                            {m.ticket.ticketNumber}
                          </span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] ${TICKET_STATUS_COLORS[m.ticket.status]}`}
                          >
                            {TICKET_STATUS_LABELS[m.ticket.status]}
                          </span>
                        </Link>
                      ) : (
                        <span className="text-xs text-[var(--text-muted)]">No ticket</span>
                      )}
                      {can(PERM.SUPPORT_CONTACT_DELETE) && (
                        <button
                          type="button"
                          aria-label="Delete"
                          className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--error)]"
                          onClick={async () => {
                            if (
                              await confirmDialog({
                                title: 'Delete this message?',
                                message: 'The ticket it opened stays. This cannot be undone.',
                                confirmLabel: 'Delete',
                              })
                            ) {
                              remove.mutate(m.id);
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  {open === m.id && (
                    <p className="mt-2 rounded-md bg-[var(--bg-secondary)] p-3 text-sm whitespace-pre-line text-[var(--text-secondary)]">
                      {m.message}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {data?.data && (
          <Pagination
            currentPage={page}
            totalPages={data.data.totalPages}
            onPageChange={setPage}
            totalItems={data.data.total}
            pageSize={pageSize}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}
      </div>
    </DashboardLayout>
  );
}
