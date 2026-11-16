'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { ArrowLeft, ClipboardList, MessageSquare, X } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import DateRangeFilter from '@/components/ui/DateRangeFilter';
import { DataTable } from '@/components/ui/data-table';
import { useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import Pagination from '@/components/ui/Pagination';
import Spinner from '@/components/ui/Spinner';
import FlowAnswerList from '@/components/super-admin/whatsapp/FlowAnswerList';
import { ROUTES } from '@/constants/routes';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaFlowSubmission } from '@/types/whatsapp';
import Tooltip from '@/components/ui/Tooltip';
import Card from '@/components/ui/Card';

function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString([], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Who sent it: their name, else their number. */
function sender(row: WaFlowSubmission): string {
  if (!row.contact) return 'Unknown contact';
  if (!row.contact.phone) return 'Erased contact';
  return row.contact.name || row.contact.phone;
}

/**
 * Every WhatsApp Flow submission, readable.
 *
 * The Flows page could only show the ten newest as raw JSON: no way to see one
 * flow's answers, page back, or get from an answer to the person who gave it.
 * Here each answer reads under the label its form gave it (option titles, not
 * ids), any flow can be picked, and every row opens its chat.
 */
export default function FlowSubmissionsPage() {
  // Filters and page live in the address: a flow's "Submissions" link lands
  // here already filtered, and coming back from a chat finds the list as it was
  const [flow, setFlow] = useUrlParam('flow', '');
  const [from, setFrom] = useUrlParam('from', '');
  const [to, setTo] = useUrlParam('to', '');
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 20);

  const { data: flowsData } = useQuery({ queryKey: ['wa-flows'], queryFn: () => svc.listFlows() });
  const flows = flowsData?.data ?? [];
  const flowOptions = [
    { value: '', label: 'All flows' },
    ...flows.map((f) => ({
      value: f.id,
      label: f.status === 'PUBLISHED' ? f.name : `${f.name} (${f.status.toLowerCase()})`,
    })),
    { value: 'none', label: 'Not matched to a flow' },
  ];

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['wa-flow-submissions', flow, from, to, page, limit],
    queryFn: () =>
      svc.listFlowSubmissions({
        flow: flow || undefined,
        // Day-precision pickers: widen to the whole day at both ends
        from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
        to: to ? new Date(`${to}T23:59:59.999`).toISOString() : undefined,
        page,
        limit,
      }),
    // New answers arrive by webhook while the page is open
    refetchInterval: 60_000,
  });

  const rows = data?.data?.items ?? [];
  const total = data?.data?.total ?? 0;
  const totalPages = data?.data?.totalPages ?? 1;
  const filtersActive = !!flow || !!from || !!to;

  const clearFilters = () => {
    setFlow('');
    setFrom('');
    setTo('');
    setPage(1);
  };

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="whatsapp.automation.flows"
    >
      <div className="space-y-4">
        <div>
          <Link
            href={ROUTES.SUPER_ADMIN.WHATSAPP_FLOWS}
            className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Flows
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <ClipboardList className="h-6 w-6 text-emerald-600" aria-hidden="true" /> Flow
            submissions
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            What customers entered in your WhatsApp Flows, newest first. Each answer shows under the
            label its form gave it; open the chat to reply.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[var(--border)] bg-white p-3">
          <div className="w-full sm:w-64">
            <Select
              label="Flow"
              options={flowOptions}
              value={flow}
              onChange={(v) => {
                setFlow(v);
                setPage(1);
              }}
              clearable={false}
            />
          </div>
          <DateRangeFilter
            label="Submitted"
            from={from}
            to={to}
            onFromChange={(v) => {
              setFrom(v);
              setPage(1);
            }}
            onToChange={(v) => {
              setTo(v);
              setPage(1);
            }}
            inputSize="md"
          />
          {filtersActive && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-primary inline-flex h-10 items-center gap-1 text-xs hover:underline"
            >
              <X className="h-3 w-3" aria-hidden="true" /> Clear filters
            </button>
          )}
        </div>

        {/* The shared card, padded like every admin table's: its toolbar sat
          against the border, and the Export button was clipped */}
        <Card padding="sm">
          {isLoading && (
            <div className="flex justify-center p-10">
              <Spinner />
            </div>
          )}

          {!isLoading && isError && (
            <div className="p-8 text-center">
              <p className="text-sm text-[var(--error)]">Could not load the submissions.</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
                Retry
              </Button>
            </div>
          )}

          {!isLoading && !isError && rows.length === 0 && (
            <p className="p-8 text-center text-sm text-[var(--text-muted)]">
              {filtersActive
                ? 'No submissions match these filters.'
                : 'No submissions yet. They appear here as customers complete your Flows.'}
            </p>
          )}

          {rows.length > 0 && (
            // One page (newest first; the filters above are the server's)
            <DataTable
              id="sa-wa-flow-submissions"
              mode="server"
              data={rows}
              rowKey={(row) => row.id}
              exportCsv="whatsapp-flow-submissions"
              tableClassName="w-full text-sm"
              headClassName="bg-[var(--bg-secondary)] text-left text-xs text-[var(--text-muted)]"
              bodyClassName="divide-y divide-[var(--border)]"
              rowClassName="align-top hover:bg-[var(--bg-secondary)]"
              columns={[
                {
                  id: 'submittedAt',
                  header: 'Submitted',
                  type: 'date',
                  value: (row) => row.submittedAt,
                  headerClassName: 'px-4 py-2 font-medium',
                  cellClassName: 'px-4 py-2 whitespace-nowrap text-[var(--text-secondary)]',
                  cell: (row) => fmtDateTime(row.submittedAt),
                },
                {
                  id: 'from',
                  header: 'From',
                  value: (row) => sender(row),
                  headerClassName: 'px-4 py-2 font-medium',
                  cellClassName: 'px-4 py-2',
                  cell: (row) => (
                    <>
                      <Link
                        href={ROUTES.SUPER_ADMIN.WHATSAPP_CONVERSATION(row.conversationId)}
                        className="text-primary hover:underline"
                      >
                        {sender(row)}
                      </Link>
                      {row.contact?.name && row.contact.phone && (
                        <p className="text-xs text-[var(--text-muted)]">{row.contact.phone}</p>
                      )}
                    </>
                  ),
                },
                {
                  id: 'flow',
                  header: 'Flow',
                  value: (row) => row.flow?.name ?? 'Not matched to a flow',
                  headerClassName: 'px-4 py-2 font-medium',
                  cellClassName: 'px-4 py-2',
                  cell: (row) =>
                    row.flow ? (
                      <span className="text-[var(--text)]">{row.flow.name}</span>
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">Not matched</span>
                    ),
                },
                {
                  id: 'answers',
                  header: 'Answers',
                  // The export gets every answer as "Label: value"
                  value: (row) => row.fields.map((f) => `${f.label}: ${f.value}`).join('; '),
                  headerClassName: 'px-4 py-2 font-medium',
                  cellClassName: 'min-w-[16rem] max-w-xl px-4 py-2',
                  cell: (row) => <FlowAnswerList fields={row.fields} answers={row.answers} />,
                },
                {
                  id: 'actions',
                  header: 'Actions',
                  pin: 'end',
                  exportable: false,
                  headerClassName: 'px-4 py-2 text-right font-medium',
                  cellClassName: 'px-4 py-2 text-right',
                  cell: (row) => (
                    <Tooltip content="Open chat" inline>
                      <Link
                        href={ROUTES.SUPER_ADMIN.WHATSAPP_CONVERSATION(row.conversationId)}
                        aria-label={`Open the chat with ${sender(row)}`}
                        className="inline-flex rounded-md p-2 text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]"
                      >
                        <MessageSquare className="h-4 w-4" />
                      </Link>
                    </Tooltip>
                  ),
                },
              ]}
            />
          )}

          {rows.length > 0 && (
            <div className="px-4 py-3">
              <Pagination
                currentPage={page}
                totalPages={totalPages}
                onPageChange={setPage}
                totalItems={total}
                pageSize={limit}
                onPageSizeChange={(n) => {
                  setLimit(n);
                  setPage(1);
                }}
              />
            </div>
          )}
        </Card>
      </div>
    </DashboardLayout>
  );
}
