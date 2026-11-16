'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, RotateCw } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import {
  DataTable,
  STANDARD_TABLE,
  standardColumns,
  type DataTableColumn,
  type ServerSort,
} from '@/components/ui/data-table';
import { formatRelativeDate } from '@/lib/utils';
import type { PaginatedData } from '@/types/api';
import type { WebhookDelivery, WebhookDeliveryDetail } from '@/types/webhook';
import { DELIVERY_STATUS_LABEL, JsonBlock, deliveryStatusOf, errorText, formatMs } from './shared';
import Tooltip from '@/components/ui/Tooltip';

/**
 * A webhook URL's deliveries (11 Nov 2026): what was sent, when, how it went
 * and what happens next, with the message itself and a way to send one
 * again. The employer settings and Super Admin → Webhooks both use it.
 */

export interface DeliveriesSource {
  /** Query key prefix, unique to the URL */
  queryKey: readonly unknown[];
  list: (
    page: number,
    params: {
      limit: number;
      status?: string;
      event?: string;
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
    },
  ) => Promise<PaginatedData<WebhookDelivery>>;
  detail: (deliveryId: string) => Promise<WebhookDeliveryDetail>;
  /** Not given: no Resend button */
  resend?: (deliveryId: string) => Promise<unknown>;
  /** Whether a message of this event may be sent again by the person looking (default: yes) */
  resendable?: (event: string) => boolean;
}

const STATUS_OPTIONS = [
  { value: '', label: 'Every status' },
  { value: 'SUCCEEDED', label: 'Delivered' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'RETRYING', label: 'Retrying' },
  { value: 'PENDING', label: 'Waiting' },
  { value: 'CANCELLED', label: 'Not sent' },
];

export default function DeliveriesPanel({
  source,
  events,
  tableId,
}: {
  source: DeliveriesSource;
  /** The events to filter by (the URL's own) */
  events: string[];
  tableId: string;
}) {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [status, setStatus] = useState('');
  const [event, setEvent] = useState('');
  const [sort, setSort] = useState<ServerSort | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [resending, setResending] = useState<string | null>(null);

  const query = useQuery({
    queryKey: [...source.queryKey, 'deliveries', page, pageSize, status, event, sort],
    queryFn: () =>
      source.list(page, {
        limit: pageSize,
        status: status || undefined,
        event: event || undefined,
        ...(sort ? { sortBy: sort.sortBy, sortOrder: sort.sortOrder } : {}),
      }),
    placeholderData: keepPreviousData,
    // While something waits or retries, watch it
    refetchInterval: (q) =>
      q.state.data?.items.some((d) => {
        const s = deliveryStatusOf(d);
        return s === 'PENDING' || s === 'RETRYING';
      })
        ? 10_000
        : false,
  });
  const rows = query.data?.items ?? [];
  const total = query.data?.total ?? 0;

  const resend = async (deliveryId: string) => {
    if (!source.resend) return;
    setResending(deliveryId);
    try {
      await source.resend(deliveryId);
      showToast.success('Queued to send again');
      qc.invalidateQueries({ queryKey: [...source.queryKey, 'deliveries'] });
    } catch (err) {
      showToast.error(errorText(err, 'Couldn’t send it again'));
    } finally {
      setResending(null);
    }
  };

  const columns: DataTableColumn<WebhookDelivery>[] = [
    {
      id: 'createdAt',
      header: 'When',
      sortKey: 'createdAt',
      type: 'date',
      value: (d) => new Date(d.createdAt),
      cell: (d) => (
        <Tooltip content={new Date(d.createdAt).toLocaleString('en-IN')} inline>
          <span>{formatRelativeDate(d.createdAt)}</span>
        </Tooltip>
      ),
      cellClassName: 'whitespace-nowrap',
    },
    {
      id: 'event',
      header: 'Event',
      sortKey: 'event',
      value: (d) => d.event,
      cell: (d) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <code className="text-xs">{d.event}</code>
          {d.isTest && (
            <Badge variant="info" size="sm">
              Test
            </Badge>
          )}
          {d.resendOfId && (
            <Badge variant="neutral" size="sm">
              Resent
            </Badge>
          )}
        </span>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      sortKey: 'status',
      value: (d) => deliveryStatusOf(d),
      cell: (d) => {
        const s = DELIVERY_STATUS_LABEL[deliveryStatusOf(d)];
        return (
          <Badge variant={s.tone} size="sm">
            {s.label}
          </Badge>
        );
      },
    },
    {
      id: 'statusCode',
      header: 'HTTP',
      sortKey: 'statusCode',
      type: 'number',
      value: (d) => d.statusCode,
      cell: (d) => d.statusCode ?? '—',
    },
    {
      id: 'attempts',
      header: 'Attempts',
      sortKey: 'attempts',
      type: 'number',
      value: (d) => d.attempts ?? d.attempt ?? 0,
      cell: (d) => (
        <span>
          {d.attempts ?? d.attempt ?? 0}
          {deliveryStatusOf(d) === 'RETRYING' && d.nextAttemptAt && (
            <span className="block text-xs text-[var(--text-muted)]">
              next {formatRelativeDate(d.nextAttemptAt)}
            </span>
          )}
        </span>
      ),
    },
    {
      id: 'durationMs',
      header: 'Time taken',
      sortKey: 'durationMs',
      type: 'number',
      value: (d) => d.durationMs ?? null,
      cell: (d) => formatMs(d.durationMs),
      defaultHidden: true,
    },
    {
      id: 'error',
      header: 'Error',
      value: (d) => d.error ?? '',
      cell: (d) =>
        d.error ? (
          <Tooltip content={d.error}>
            <span className="line-clamp-2 max-w-xs text-xs text-[var(--error)]">{d.error}</span>
          </Tooltip>
        ) : (
          <span className="text-[var(--text-muted)]">—</span>
        ),
    },
    {
      id: 'actions',
      header: '',
      pin: 'end',
      exportable: false,
      cell: (d) => (
        <span className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            tooltip="See what was sent"
            onClick={(e) => {
              e.stopPropagation();
              setOpenId(d.id);
            }}
          >
            <Eye className="h-4 w-4" />
          </Button>
          {source.resend && !d.isTest && (source.resendable?.(d.event) ?? true) && (
            <Button
              variant="ghost"
              size="sm"
              tooltip="Send it again"
              isLoading={resending === d.id}
              onClick={(e) => {
                e.stopPropagation();
                void resend(d.id);
              }}
            >
              <RotateCw className="h-4 w-4" />
            </Button>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-48">
          <Select
            label="Status"
            options={STATUS_OPTIONS}
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            clearable={false}
            size="sm"
          />
        </div>
        <div className="w-full sm:w-64">
          <Select
            label="Event"
            options={[
              { value: '', label: 'Every event' },
              ...events.map((e) => ({ value: e, label: e })),
              { value: 'test', label: 'test' },
            ]}
            value={event}
            onChange={(v) => {
              setEvent(v);
              setPage(1);
            }}
            clearable={false}
            size="sm"
          />
        </div>
      </div>

      <DataTable<WebhookDelivery>
        id={tableId}
        mode="server"
        data={rows}
        columns={standardColumns(columns)}
        rowKey={(d) => d.id}
        {...STANDARD_TABLE}
        onRowClick={(d) => setOpenId(d.id)}
        serverSort={{
          value: sort,
          onChange: (next) => {
            setSort(next);
            setPage(1);
          },
        }}
        exportCsv="webhook-deliveries"
        renderBodyState={(colSpan) =>
          query.isLoading ? (
            <tr>
              <td colSpan={colSpan} className="px-4 py-8 text-center text-[var(--text-muted)]">
                Loading deliveries…
              </td>
            </tr>
          ) : query.isError ? (
            <tr>
              <td colSpan={colSpan} className="px-4 py-8 text-center text-[var(--error)]">
                The deliveries couldn’t be loaded.
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={colSpan} className="px-4 py-8 text-center text-[var(--text-muted)]">
                {status || event ? 'No deliveries match these filters.' : 'No deliveries yet.'}
              </td>
            </tr>
          ) : null
        }
      />
      {total > pageSize && (
        <Pagination
          currentPage={page}
          totalPages={Math.max(1, Math.ceil(total / pageSize))}
          onPageChange={setPage}
          totalItems={total}
          pageSize={pageSize}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(1);
          }}
        />
      )}

      <DeliveryDetailModal
        deliveryId={openId}
        source={source}
        onClose={() => setOpenId(null)}
        onResend={source.resend ? resend : undefined}
      />
    </div>
  );
}

function DeliveryDetailModal({
  deliveryId,
  source,
  onClose,
  onResend,
}: {
  deliveryId: string | null;
  source: DeliveriesSource;
  onClose: () => void;
  onResend?: (id: string) => Promise<void>;
}) {
  const detail = useQuery({
    queryKey: [...source.queryKey, 'delivery', deliveryId],
    queryFn: () => source.detail(deliveryId as string),
    enabled: !!deliveryId,
  });
  const d = detail.data;
  const status = d ? DELIVERY_STATUS_LABEL[deliveryStatusOf(d)] : null;

  return (
    <Modal
      isOpen={!!deliveryId}
      onClose={onClose}
      title="Delivery"
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          {onResend && d && !d.isTest && (source.resendable?.(d.event) ?? true) && (
            <Button
              variant="outline"
              leftIcon={<RotateCw className="h-4 w-4" />}
              onClick={async () => {
                await onResend(d.id);
                onClose();
              }}
            >
              Send again
            </Button>
          )}
          <Button onClick={onClose}>Close</Button>
        </div>
      }
    >
      {detail.isLoading || !d ? (
        <p className="text-sm text-[var(--text-muted)]">
          {detail.isError ? 'This delivery couldn’t be loaded.' : 'Loading…'}
        </p>
      ) : (
        <div className="space-y-4 text-sm">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[var(--text-muted)]">Event</dt>
              <dd className="font-mono text-xs">{d.event}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--text-muted)]">Status</dt>
              <dd>
                {status && (
                  <Badge variant={status.tone} size="sm">
                    {status.label}
                  </Badge>
                )}
                {d.statusCode ? <span className="ml-2">HTTP {d.statusCode}</span> : null}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--text-muted)]">Delivery id</dt>
              <dd className="font-mono text-xs break-all">{d.id}</dd>
            </div>
            {d.eventId && (
              <div>
                <dt className="text-xs text-[var(--text-muted)]">Event id</dt>
                <dd className="font-mono text-xs break-all">{d.eventId}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-[var(--text-muted)]">Made</dt>
              <dd>{new Date(d.createdAt).toLocaleString('en-IN')}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--text-muted)]">Attempts</dt>
              <dd>
                {d.attempts ?? d.attempt ?? 0}
                {d.lastAttemptAt && (
                  <span className="text-[var(--text-muted)]">
                    {' '}
                    · last {formatRelativeDate(d.lastAttemptAt)}
                  </span>
                )}
                {d.nextAttemptAt && deliveryStatusOf(d) === 'RETRYING' && (
                  <span className="text-[var(--text-muted)]">
                    {' '}
                    · next {formatRelativeDate(d.nextAttemptAt)}
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--text-muted)]">Time taken</dt>
              <dd>{formatMs(d.durationMs)}</dd>
            </div>
          </dl>
          {d.error && (
            <p className="rounded-lg bg-[var(--error-light,#fef2f2)] p-3 text-xs text-[var(--error)]">
              {d.error}
            </p>
          )}
          <div>
            <p className="mb-1 text-xs font-medium text-[var(--text-secondary)]">
              Request: {d.request.method} {d.request.url}
            </p>
            <JsonBlock value={d.request.headers} maxHeight="max-h-48" />
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-[var(--text-secondary)]">Body</p>
            {d.request.body ? (
              <JsonBlock value={d.request.body} />
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                {d.payloadHidden
                  ? (d.payloadHiddenReason ??
                    'What was sent is hidden: it can hold candidates’ contact details, and seeing it needs its own permission.')
                  : 'Not kept.'}
              </p>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
