'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  useUrlFlag,
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Download, Eye, History, Send, ShieldCheck, ShieldX } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { useBulkSelect } from '@/hooks/use-bulk-select';
import { xjService, type NoticeFilter } from '@/services/super-admin-external-jobs.service';
import type {
  BoardStatus,
  NoticeBoardRow,
  NoticeStatus,
  OptOutRequest,
  RenderedEmail,
  RequestStatus,
} from '@/types/external-jobs';
import {
  Check,
  CountTabs,
  Field,
  FilterSelect,
  KV,
  Notice,
  Pager,
  SearchBox,
  Section,
  SelectionBar,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtDate,
  fmtDateTime,
  fmtMsLeft,
  fmtNum,
  humanise,
  inputCls,
  saveBlob,
  textareaCls,
  useAct,
  useCan,
  PAGER_SIZES,
  useRouteOptions,
  useSourceOptions,
} from '@/components/super-admin/external-jobs/ui';
import {
  BOARD_STATUS_LABEL,
  NOTICE_STATUS_LABEL,
  optionsOf,
} from '@/components/super-admin/external-jobs/labels';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import Tooltip from '@/components/ui/Tooltip';

const R = ROUTES.SUPER_ADMIN;

type Tab = 'boards' | 'requests' | 'template';
const TABS: readonly Tab[] = ['boards', 'requests', 'template'];

/** Notice, opt-out and consent per board; requests with their SLA; the notice template (free-routes §3.7). */
export default function NoticesPage() {
  const params = useSearchParams();
  const [tab, setTab] = useUrlParam<Tab>('tab', 'boards', TABS);
  return (
    <XjPage
      title="Employer notices"
      description="Before a public careers API board is listed, its employer gets a notice with one-click opt-out and consent. Opt-out and takedown requests are actioned within their SLA."
      permission={PERM.EXTERNAL_JOBS_NOTICES_VIEW}
    >
      <CountTabs
        tabs={[
          { key: 'boards', label: 'Boards' },
          { key: 'requests', label: 'Requests' },
          { key: 'template', label: 'Notice template' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'boards' && (
        <BoardsTab
          initialBoardStatus={(params.get('boardStatus') as BoardStatus | null) ?? undefined}
          boardId={params.get('boardId') ?? undefined}
          companyId={params.get('companyId') ?? undefined}
        />
      )}
      {tab === 'requests' && <RequestsTab />}
      {tab === 'template' && <TemplateTab />}
    </XjPage>
  );
}

// ── Boards ───────────────────────────────────────────────────────────────

function BoardsTab({
  initialBoardStatus,
  boardId,
  companyId,
}: {
  initialBoardStatus?: BoardStatus;
  boardId?: string;
  /** One employer's boards, from its company page */
  companyId?: string;
}) {
  // Every filter, the sort and the page live in the address (?boardStatus= is
  // linked from the overview), so a reload or coming back keeps the list
  const [boardStatus, setBoardStatus] = useUrlParam<string>(
    'boardStatus',
    initialBoardStatus ?? '',
    ['', ...Object.keys(BOARD_STATUS_LABEL)],
  );
  const [noticeStatus, setNoticeStatus] = useUrlParam('notice', '', [
    '',
    ...Object.keys(NOTICE_STATUS_LABEL),
  ]);
  const [routeId, setRouteId] = useUrlParam('routeId', '');
  const [sourceId, setSourceId] = useUrlParam('sourceId', '');
  const [consent, setConsent] = useUrlParam('consent', '', ['', 'yes', 'no']);
  const [q, setQ, query] = useUrlSearch('q', { delay: 350 });
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 50, PAGER_SIZES);
  const [sort, setSort] = useUrlServerSort();
  const routeOptions = useRouteOptions();
  const sourceOptions = useSourceOptions(routeId || undefined);
  const sel = useBulkSelect();
  const { act, busy } = useAct();
  const { can } = useCan();
  const [preview, setPreview] = useState<{
    title: string;
    rendered: RenderedEmail;
    note: string;
  } | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<{
    board: NoticeBoardRow;
    decision: 'opt-out' | 'opt-in';
  } | null>(null);

  const filter: NoticeFilter = {
    boardStatus: boardStatus ? [boardStatus as BoardStatus] : undefined,
    noticeStatus: noticeStatus ? [noticeStatus as NoticeStatus] : undefined,
    routeId: routeId || undefined,
    sourceId: sourceId || undefined,
    companyId,
    boardId,
    consent: (consent || undefined) as 'yes' | 'no' | undefined,
    q: query || undefined,
  };
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'notices', filter, page, limit, sort],
    queryFn: () => xjService.notices({ ...filter, page, limit, ...sortParams(sort) }),
  });
  const rows = data?.items ?? [];
  const pageIds = rows.map((r) => r.id);
  const reset = () => {
    setPage(1);
    sel.clear();
  };

  async function showPreview(b: NoticeBoardRow) {
    if (b.notice?.sentAt) {
      const res = await act(`prev-${b.id}`, () => xjService.previewSentNotice(b.notice!.id), {
        refresh: false,
      });
      if (res)
        setPreview({
          title: b.displayName ?? b.boardKey,
          rendered: res.rendered,
          note: res.sent
            ? `As sent (template version ${res.version}).`
            : 'The sent version is gone; this is the approved one.',
        });
    } else {
      const res = await act(`prev-${b.id}`, () => xjService.previewBoardNotice(b.id), {
        refresh: false,
      });
      if (res)
        setPreview({
          title: b.displayName ?? b.boardKey,
          rendered: res.rendered,
          note: res.approved
            ? `Template version ${res.version} (approved).`
            : `Template version ${res.version} is NOT approved yet: nothing is sent until counsel approves it.`,
        });
    }
  }

  async function resend(b: NoticeBoardRow) {
    const contact = await promptDialog({
      title: `Send the notice again to ${b.displayName ?? b.boardKey}`,
      message:
        'Change the address to send it somewhere else. It goes once the board has a live job. A board in a notice period starts it again when the notice is sent.',
      label: 'Contact email',
      defaultValue: b.noticeContact ?? b.notice?.recipient ?? '',
      confirmLabel: 'Send',
    });
    if (contact === null) return;
    await act(`resend-${b.id}`, () => xjService.resendNotice(b.id, contact.trim() || null), {
      success: 'Notice queued',
    });
  }

  async function period(b: NoticeBoardRow) {
    const days = await promptDialog({
      title: 'Change the notice period',
      message: `Ends ${fmtDateTime(b.noticePeriodEndsAt)}. Give the days to add (or a negative number to shorten it).`,
      label: 'Days (-30 to 90)',
      confirmLabel: 'Change',
      required: true,
    });
    if (days === null) return;
    const n = Number(days);
    if (!Number.isInteger(n) || n === 0 || n < -30 || n > 90) return;
    const reason = await promptDialog({ title: 'Why', label: 'Reason', confirmLabel: 'Save' });
    if (reason === null) return;
    await act(`period-${b.id}`, () => xjService.noticePeriod(b.id, n, reason || undefined), {
      success: (r) => `The period now ends ${fmtDateTime(r.noticePeriodEndsAt)}`,
    });
  }

  async function exportFile(format: 'csv' | 'xlsx') {
    const blob = await act('export', () => xjService.exportNotices(filter, format), {
      refresh: false,
    });
    if (blob) saveBlob(blob, `employer-notices.${format}`);
  }

  const columns: DataTableColumn<NoticeBoardRow>[] = [
    {
      id: 'select',
      header: (
        <Check
          label="Select page"
          checked={sel.allOnPage(pageIds)}
          indeterminate={sel.someOnPage(pageIds)}
          onChange={(on) => sel.setPage(pageIds, on)}
        />
      ),
      label: 'Select',
      pin: 'start',
      headerClassName: 'w-10 px-3 py-2.5',
      cellClassName: 'px-3 py-2.5 align-top',
      cell: (b) => (
        <Check
          label={`Select ${b.boardKey}`}
          checked={sel.isSelected(b.id)}
          onChange={() => sel.toggle(b.id)}
        />
      ),
    },
    {
      id: 'board',
      header: 'Board',
      sortKey: 'board',
      value: (b) => b.displayName ?? b.boardKey,
      searchText: (b) =>
        `${b.source.displayName} ${b.primaryDomain ?? ''} ${b.company?.companyName ?? ''}`,
      exportValue: (b) =>
        [b.displayName ?? b.boardKey, b.source.displayName, b.primaryDomain, b.company?.companyName]
          .filter(Boolean)
          .join(' · '),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => (
        <>
          <div className="font-medium">{b.displayName ?? b.boardKey}</div>
          <div className="text-xs text-[var(--text-muted)]">
            {b.source.displayName} · {b.primaryDomain ?? '—'}
          </div>
          {b.company && (
            <Link
              href={R.XJ_COMPANY(b.company.id)}
              className="text-primary text-xs hover:underline"
            >
              {b.company.companyName}
            </Link>
          )}
        </>
      ),
    },
    {
      id: 'boardStatus',
      header: 'Board status',
      type: 'enum',
      sortKey: 'status',
      value: (b) => BOARD_STATUS_LABEL[b.status],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => (
        <>
          <StatusBadge value={b.status} label={BOARD_STATUS_LABEL[b.status]} />
          {b.consentAt && (
            <div className="mt-0.5 text-xs text-emerald-700">Consented {fmtDate(b.consentAt)}</div>
          )}
          {b.optedOutAt && (
            <div className="mt-0.5 text-xs text-red-600">Opted out {fmtDate(b.optedOutAt)}</div>
          )}
        </>
      ),
    },
    {
      id: 'notice',
      header: 'Notice',
      sortKey: 'noticeSentAt',
      value: (b) => (b.notice ? NOTICE_STATUS_LABEL[b.notice.status] : null),
      exportValue: (b) =>
        b.notice
          ? `${NOTICE_STATUS_LABEL[b.notice.status]}${b.notice.sentAt ? `, sent ${fmtDate(b.notice.sentAt)}` : ''}${b.notice.bounceReason ? `: ${b.notice.bounceReason}` : ''}`
          : 'No notice',
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) =>
        b.notice ? (
          <>
            <StatusBadge value={b.notice.status} label={NOTICE_STATUS_LABEL[b.notice.status]} />
            <div className="mt-0.5 text-xs text-[var(--text-muted)]">
              {b.notice.sentAt
                ? `Sent ${fmtDate(b.notice.sentAt)}`
                : b.notice.status === 'PENDING'
                  ? 'Goes out once a job is live'
                  : 'Not sent yet'}
              {b.notice.deliveredAt ? ' · delivered' : ''}
              {b.notice.bouncedAt ? ` · bounced ${fmtDate(b.notice.bouncedAt)}` : ''}
            </div>
            {b.notice.bounceReason && (
              <div className="mt-0.5 max-w-xs text-xs text-red-600">{b.notice.bounceReason}</div>
            )}
          </>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">No notice</span>
        ),
    },
    {
      id: 'recipient',
      header: 'Recipient',
      sortKey: 'recipient',
      value: (b) => b.notice?.recipient ?? b.noticeContact,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (b) => (
        <>
          {b.notice?.recipient ?? b.noticeContact ?? (
            <span className="text-amber-700">No contact found</span>
          )}
          {b.notice?.recipientSource && (
            <div className="text-[var(--text-muted)]">{humanise(b.notice.recipientSource)}</div>
          )}
        </>
      ),
    },
    {
      id: 'periodEnds',
      header: 'Period ends',
      type: 'date',
      sortKey: 'noticePeriodEndsAt',
      sortDescFirst: false,
      value: (b) => b.noticePeriodEndsAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => (b.noticePeriodEndsAt ? fmtDateTime(b.noticePeriodEndsAt) : '—'),
    },
    {
      id: 'actions',
      header: '',
      label: 'Actions',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right whitespace-nowrap`,
      cell: (b) => (
        <div className="flex justify-end gap-1">
          <IconBtn
            title="Preview the email"
            busy={busy === `prev-${b.id}`}
            onClick={() => showPreview(b)}
          >
            <Eye className="h-4 w-4" />
          </IconBtn>
          <IconBtn title="History" onClick={() => setHistory(b.id)}>
            <History className="h-4 w-4" />
          </IconBtn>
          {can(PERM.EXTERNAL_JOBS_NOTICES_SEND) && (
            <>
              <IconBtn
                title="Send again"
                busy={busy === `resend-${b.id}`}
                onClick={() => resend(b)}
              >
                <Send className="h-4 w-4" />
              </IconBtn>
              {b.status === 'NOTICE_PERIOD' && b.noticePeriodEndsAt && (
                <IconBtn
                  title="Change the notice period"
                  busy={busy === `period-${b.id}`}
                  onClick={() => period(b)}
                >
                  <CalendarClock className="h-4 w-4" />
                </IconBtn>
              )}
            </>
          )}
          {can(PERM.EXTERNAL_JOBS_NOTICES_DECIDE) && (
            <>
              {b.status !== 'OPTED_OUT' && (
                <IconBtn
                  title="Record an opt-out"
                  onClick={() => setDeciding({ board: b, decision: 'opt-out' })}
                >
                  <ShieldX className="h-4 w-4 text-red-600" />
                </IconBtn>
              )}
              {b.legalBasis !== 'EMPLOYER_CONSENT' && (
                <IconBtn
                  title="Record consent"
                  onClick={() => setDeciding({ board: b, decision: 'opt-in' })}
                >
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                </IconBtn>
              )}
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            reset();
          }}
          placeholder="Board, employer or contact…"
          className="w-60"
        />
        <FilterSelect
          value={boardStatus}
          onChange={(v) => {
            setBoardStatus(v);
            reset();
          }}
          options={optionsOf(BOARD_STATUS_LABEL).map((o) => ({
            ...o,
            label: `${o.label}${data?.boardStatusCounts[o.value] !== undefined ? ` (${data.boardStatusCounts[o.value]})` : ''}`,
          }))}
          placeholder="Any board status"
          className="w-52"
        />
        <FilterSelect
          value={noticeStatus}
          onChange={(v) => {
            setNoticeStatus(v);
            reset();
          }}
          options={optionsOf(NOTICE_STATUS_LABEL).map((o) => ({
            ...o,
            label: `${o.label}${data?.noticeStatusCounts[o.value] !== undefined ? ` (${data.noticeStatusCounts[o.value]})` : ''}`,
          }))}
          placeholder="Any notice status"
          className="w-52"
        />
        <FilterSelect
          value={routeId}
          onChange={(v) => {
            setRouteId(v);
            setSourceId('');
            reset();
          }}
          options={routeOptions}
          placeholder="All routes"
          className="w-48"
        />
        <FilterSelect
          value={sourceId}
          onChange={(v) => {
            setSourceId(v);
            reset();
          }}
          options={sourceOptions}
          placeholder="All sources"
          className="w-56"
        />
        <FilterSelect
          value={consent}
          onChange={(v) => {
            setConsent(v);
            reset();
          }}
          options={[
            { value: 'yes', label: 'Consented' },
            { value: 'no', label: 'Not consented' },
          ]}
          placeholder="Consent: any"
          className="w-40"
        />
        <div className="ml-auto flex gap-1">
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Download className="h-4 w-4" />}
            isLoading={busy === 'export'}
            onClick={() => exportFile('csv')}
          >
            CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Download className="h-4 w-4" />}
            isLoading={busy === 'export'}
            onClick={() => exportFile('xlsx')}
          >
            XLSX
          </Button>
        </div>
      </div>
      {(boardId || companyId) && (
        <p className="text-sm text-[var(--text-secondary)]">
          {boardId ? 'One board only.' : "One employer's boards only."}{' '}
          <Link href={R.XJ_NOTICES} className="text-primary underline">
            Show every board
          </Link>
        </p>
      )}

      {sel.active && can(PERM.EXTERNAL_JOBS_NOTICES_SEND) && (
        <SelectionBar
          count={sel.count}
          allMatching={false}
          total={data?.total ?? 0}
          allOnPage={false}
          onSelectAll={() => {}}
          onClear={sel.clear}
        >
          <Button
            size="sm"
            leftIcon={<Send className="h-4 w-4" />}
            isLoading={busy === 'bulk-resend'}
            onClick={async () => {
              const res = await act('bulk-resend', () => xjService.bulkResendNotices(sel.ids), {
                confirm: {
                  title: `Send ${sel.count} notice(s) again`,
                  message:
                    'Each goes to its board’s contact; a board in a notice period starts it again when sent.',
                  confirmLabel: 'Send',
                },
                success: (r) => `${r.succeeded} queued${r.failed ? `, ${r.failed} failed` : ''}`,
              });
              if (res) sel.clear();
            }}
          >
            Send again
          </Button>
        </SelectionBar>
      )}

      <DataTable
        id="xj-notices"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(b) => b.id}
        serverSort={{
          value: sort,
          onChange: (next) => {
            setSort(next);
            setPage(1);
          },
        }}
        exportCsv="employer-notices-page"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1150px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No boards match."
            />
          )
        }
      />
      {data && (
        <Pager
          page={data.page}
          pages={data.pages}
          total={data.total}
          limit={data.limit}
          onPage={(p) => {
            setPage(p);
            sel.clear();
          }}
          onLimit={(l) => {
            setLimit(l);
            reset();
          }}
        />
      )}

      {preview && (
        <EmailPreview
          title={preview.title}
          rendered={preview.rendered}
          note={preview.note}
          onClose={() => setPreview(null)}
        />
      )}
      {history && <HistoryModal boardId={history} onClose={() => setHistory(null)} />}
      {deciding && (
        <DecisionModal
          board={deciding.board}
          decision={deciding.decision}
          onClose={() => setDeciding(null)}
        />
      )}
    </div>
  );
}

function IconBtn({
  title,
  onClick,
  busy,
  children,
}: {
  title: string;
  onClick: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip content={title} inline>
      <button
        type="button"
        aria-label={title}
        disabled={busy}
        onClick={onClick}
        className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] disabled:opacity-50"
      >
        {children}
      </button>
    </Tooltip>
  );
}

/** A rendered email, isolated in a sandboxed frame. */
function EmailPreview({
  title,
  rendered,
  note,
  onClose,
}: {
  title: string;
  rendered: RenderedEmail;
  note: string;
  onClose: () => void;
}) {
  return (
    <Modal isOpen onClose={onClose} title={`Notice to ${title}`} size="xl">
      <div className="space-y-3">
        <Notice tone="info">{note}</Notice>
        <p className="text-sm">
          <span className="text-[var(--text-secondary)]">Subject:</span>{' '}
          <strong>{rendered.subject}</strong>
        </p>
        <iframe
          title="Email preview"
          sandbox=""
          srcDoc={rendered.html}
          className="h-[520px] w-full rounded-lg border border-[var(--border)] bg-white"
        />
      </div>
    </Modal>
  );
}

function HistoryModal({ boardId, onClose }: { boardId: string; onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: [XJ, 'notice-history', boardId],
    queryFn: () => xjService.noticeHistory(boardId),
  });
  const { act } = useAct();
  const [preview, setPreview] = useState<{ rendered: RenderedEmail; note: string } | null>(null);
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Notice history${data ? ` — ${data.displayName ?? data.boardKey}` : ''}`}
      size="xl"
    >
      {isLoading && <p className="text-sm text-[var(--text-muted)]">Loading…</p>}
      {data && (
        <div className="space-y-4">
          <KV
            cols={4}
            items={[
              ['Board status', BOARD_STATUS_LABEL[data.status]],
              ['Contact', data.noticeContact ?? '—'],
              ['Consented', fmtDateTime(data.consentAt)],
              ['Opted out', fmtDateTime(data.optedOutAt)],
            ]}
          />
          <div>
            <h3 className="mb-2 text-sm font-semibold">Notices</h3>
            <ul className="space-y-1 text-sm">
              {data.notices.map((n) => (
                <li key={n.id} className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={n.status} label={NOTICE_STATUS_LABEL[n.status]} />
                  <span>{n.recipient}</span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {n.sentAt
                      ? `sent ${fmtDateTime(n.sentAt)}`
                      : `created ${fmtDateTime(n.createdAt)}`}
                    {n.templateVersion ? ` · v${n.templateVersion}` : ''}
                  </span>
                  {n.sentAt && (
                    <button
                      type="button"
                      className="text-primary text-xs hover:underline"
                      onClick={async () => {
                        const res = await act(
                          `p-${n.id}`,
                          () => xjService.previewSentNotice(n.id),
                          { refresh: false },
                        );
                        if (res)
                          setPreview({
                            rendered: res.rendered,
                            note: res.sent ? `As sent (v${res.version}).` : 'The approved version.',
                          });
                      }}
                    >
                      View
                    </button>
                  )}
                </li>
              ))}
              {data.notices.length === 0 && <li className="text-[var(--text-muted)]">None.</li>}
            </ul>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Events</h3>
            <ul className="max-h-72 space-y-1 overflow-auto text-sm">
              {data.noticeEvents.map((e) => (
                <li key={e.id} className="rounded border border-[var(--border)] px-2 py-1">
                  <span className="font-medium">{humanise(e.type)}</span>{' '}
                  <span className="text-xs text-[var(--text-muted)]">
                    via {humanise(e.channel)} · {fmtDateTime(e.createdAt)}
                  </span>
                  {e.reason && <div className="text-xs">{e.reason}</div>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {preview && (
        <EmailPreview
          title="this board"
          rendered={preview.rendered}
          note={preview.note}
          onClose={() => setPreview(null)}
        />
      )}
    </Modal>
  );
}

function DecisionModal({
  board,
  decision,
  onClose,
}: {
  board: NoticeBoardRow;
  decision: 'opt-out' | 'opt-in';
  onClose: () => void;
}) {
  const { act, busy } = useAct();
  const [reason, setReason] = useState('');
  const [forwardedEmail, setForwardedEmail] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [reference, setReference] = useState('');
  async function save() {
    const evidence = {
      ...(forwardedEmail.trim() ? { forwardedEmail: forwardedEmail.trim() } : {}),
      ...(attachmentUrl.trim() ? { attachmentUrl: attachmentUrl.trim() } : {}),
      ...(reference.trim() ? { reference: reference.trim() } : {}),
    };
    const res = await act(
      'decide',
      () =>
        xjService.noticeDecision(board.id, {
          decision,
          reason: reason.trim(),
          evidence: Object.keys(evidence).length ? evidence : undefined,
        }),
      {
        success:
          decision === 'opt-out'
            ? 'Opt-out recorded: its jobs are purged and the domain blocked'
            : 'Consent recorded: the board is live',
      },
    );
    if (res) onClose();
  }
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`${decision === 'opt-out' ? 'Record an opt-out for' : 'Record consent from'} ${board.displayName ?? board.boardKey}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={decision === 'opt-out' ? 'destructive' : 'primary'}
            isLoading={busy === 'decide'}
            disabled={reason.trim().length < 3}
            onClick={save}
          >
            {decision === 'opt-out' ? 'Record opt-out' : 'Record consent'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Notice tone={decision === 'opt-out' ? 'warning' : 'info'}>
          {decision === 'opt-out'
            ? "The board's jobs are purged at once, the employer's unclaimed company page is hidden, and its domain is blocked across every source."
            : 'The board becomes employer-consented: it goes live, and its jobs show their full descriptions with JobPosting markup (Google job search).'}
        </Notice>
        <Field label="Why (required)">
          <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field label="Evidence: the forwarded email">
          <textarea
            rows={4}
            className={textareaCls}
            value={forwardedEmail}
            onChange={(e) => setForwardedEmail(e.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Evidence: attachment URL">
            <input
              className={inputCls}
              value={attachmentUrl}
              onChange={(e) => setAttachmentUrl(e.target.value)}
            />
          </Field>
          <Field label="Evidence: reference">
            <input
              className={inputCls}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

// ── Requests ─────────────────────────────────────────────────────────────

const REQUEST_TABS: Array<{ key: RequestStatus; label: string }> = [
  { key: 'OPEN', label: 'Open' },
  { key: 'PENDING_CONFIRMATION', label: 'Awaiting email confirmation' },
  { key: 'ACTIONED', label: 'Actioned' },
  { key: 'DISMISSED', label: 'Dismissed' },
];

function RequestsTab() {
  // Kept in the address under "requests." (the boards tab has its own)
  const [status, setStatus] = useUrlParam<RequestStatus>(
    'requests.status',
    'OPEN',
    REQUEST_TABS.map((t) => t.key),
  );
  const [kind, setKind] = useUrlParam('requests.kind', '', ['', 'OPT_OUT', 'TAKEDOWN', 'CONSENT']);
  const [overdue, setOverdue] = useUrlFlag('requests.overdue');
  const [page, setPage] = useUrlNumber('requests.page', 1);
  const [deciding, setDeciding] = useState<OptOutRequest | null>(null);
  const [sort, setSort] = useUrlServerSort('requests.sort');
  const { can } = useCan();
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'notice-requests', status, kind, overdue, page, sort],
    queryFn: () =>
      xjService.noticeRequests({
        status: [status],
        kind: (kind || undefined) as 'OPT_OUT' | 'CONSENT' | 'TAKEDOWN' | undefined,
        overdue: overdue ? 'yes' : undefined,
        page,
        limit: 50,
        ...sortParams(sort),
      }),
    refetchInterval: 60_000,
  });
  const rows = data?.items ?? [];
  const requestColumns: DataTableColumn<OptOutRequest>[] = [
    {
      id: 'from',
      header: 'From',
      sortKey: 'from',
      value: (r) => r.requesterName ?? r.requesterEmail,
      searchText: (r) => `${r.requesterEmail} ${r.companyName ?? ''} ${r.domain ?? ''}`,
      exportValue: (r) =>
        [r.requesterName, r.requesterEmail, r.companyName, r.domain].filter(Boolean).join(' · '),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <div className="font-medium">{r.requesterName ?? r.requesterEmail}</div>
          <div className="text-xs text-[var(--text-muted)]">
            {r.requesterEmail}
            {r.companyName ? ` · ${r.companyName}` : ''}
            {r.domain ? ` · ${r.domain}` : ''}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {fmtDateTime(r.createdAt)} via {humanise(r.channel)}
          </div>
        </>
      ),
    },
    {
      id: 'kind',
      header: 'Kind',
      type: 'enum',
      sortKey: 'kind',
      value: (r) => humanise(r.kind),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => humanise(r.kind),
    },
    {
      id: 'message',
      header: 'Message',
      value: (r) => r.message,
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-sm text-xs whitespace-pre-line`,
      cell: (r) => (r.message ? r.message.slice(0, 500) : '—'),
    },
    {
      id: 'matches',
      header: 'Boards and companies it likely means',
      label: 'Likely boards and companies',
      value: (r) =>
        [
          ...r.matchingBoards.map((b) => b.displayName ?? b.boardKey),
          ...r.matchingCompanies.map((c) => c.companyName),
        ].join(', ') || null,
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (r) =>
        r.matchingBoards.length || r.matchingCompanies.length ? (
          <>
            {r.matchingBoards.map((b) => (
              <div key={b.id}>
                {b.displayName ?? b.boardKey}{' '}
                <span className="text-[var(--text-muted)]">
                  ({b.source.key}, {BOARD_STATUS_LABEL[b.status]})
                </span>
              </div>
            ))}
            {r.matchingCompanies.map((c) => (
              <div key={c.id}>
                {c.companyName}{' '}
                <span className="text-[var(--text-muted)]">(company, {c.openJobs} open)</span>
              </div>
            ))}
          </>
        ) : (
          <span className="text-[var(--text-muted)]">None found</span>
        ),
    },
    {
      id: 'sla',
      header: 'SLA',
      type: 'date',
      sortKey: 'dueAt',
      sortDescFirst: false,
      value: (r) => r.dueAt,
      exportValue: (r) =>
        r.status === 'OPEN'
          ? fmtMsLeft(r.msLeft)
          : `${r.handledAt ? `Handled ${fmtDateTime(r.handledAt)}` : ''} ${r.resolution ?? ''}`.trim(),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) =>
        r.status === 'OPEN' ? (
          <span
            className={r.overdue ? 'font-semibold text-red-600' : 'text-[var(--text-secondary)]'}
          >
            {fmtMsLeft(r.msLeft)}
          </span>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">
            {r.handledAt ? `Handled ${fmtDateTime(r.handledAt)}` : '—'}
            {r.resolution && <div>{r.resolution}</div>}
          </span>
        ),
    },
    {
      id: 'decide',
      header: '',
      label: 'Decide',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right`,
      cell: (r) =>
        r.status === 'OPEN' &&
        can(PERM.EXTERNAL_JOBS_NOTICES_DECIDE) && (
          <Button size="sm" onClick={() => setDeciding(r)}>
            Decide
          </Button>
        ),
    },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <CountTabs
          tabs={REQUEST_TABS.map((t) => ({ ...t, count: data?.statusCounts[t.key] ?? 0 }))}
          value={status}
          onChange={(k) => {
            setStatus(k);
            setPage(1);
          }}
        />
        <FilterSelect
          value={kind}
          onChange={(v) => {
            setKind(v);
            setPage(1);
          }}
          options={[
            { value: 'OPT_OUT', label: 'Opt-out' },
            { value: 'TAKEDOWN', label: 'Takedown' },
            { value: 'CONSENT', label: 'Consent' },
          ]}
          placeholder="Any kind"
          className="w-40"
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={overdue}
            onChange={(e) => {
              setOverdue(e.target.checked);
              setPage(1);
            }}
            className="accent-primary h-4 w-4"
          />
          Overdue only
        </label>
      </div>
      <DataTable
        id="xj-notice-requests"
        mode="server"
        data={rows}
        columns={requestColumns}
        rowKey={(r) => r.id}
        serverSort={{
          value: sort,
          onChange: (next) => {
            setSort(next);
            setPage(1);
          },
        }}
        exportCsv="opt-out-requests"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1000px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No requests here."
            />
          )
        }
      />
      {data && (
        <Pager
          page={data.page}
          pages={data.pages}
          total={data.total}
          limit={data.limit}
          onPage={setPage}
        />
      )}
      {deciding && <RequestDecisionModal request={deciding} onClose={() => setDeciding(null)} />}
    </div>
  );
}

function RequestDecisionModal({
  request,
  onClose,
}: {
  request: OptOutRequest;
  onClose: () => void;
}) {
  const { act, busy } = useAct();
  const [decision, setDecision] = useState<'ACTIONED' | 'DISMISSED'>('ACTIONED');
  const [boardIds, setBoardIds] = useState<string[]>(request.matchingBoards.map((b) => b.id));
  const [companyIds, setCompanyIds] = useState<string[]>(
    request.matchingCompanies.map((c) => c.id),
  );
  const consent = request.kind === 'CONSENT';
  const optOut = request.kind === 'OPT_OUT';
  const [blockDomain, setBlockDomain] = useState(optOut && Boolean(request.domain));
  const [resolution, setResolution] = useState('');
  const actioned = decision === 'ACTIONED';
  async function save() {
    const res = await act(
      'decide',
      () =>
        xjService.decideRequest(request.id, {
          decision,
          boardIds: actioned ? boardIds : undefined,
          companyIds: actioned && !consent ? companyIds : undefined,
          blockDomain: actioned && optOut ? blockDomain : undefined,
          resolution: resolution.trim(),
        }),
      {
        success: actioned
          ? consent
            ? 'Consent recorded'
            : 'Actioned: the employer is removed'
          : 'Dismissed',
      },
    );
    if (res) onClose();
  }
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`${humanise(request.kind)} request from ${request.requesterEmail}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy === 'decide'}
            disabled={resolution.trim().length < 3}
            onClick={save}
          >
            Save decision
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {request.message && (
          <pre className="max-h-48 overflow-auto rounded-lg bg-[var(--bg-secondary)] p-3 text-xs whitespace-pre-wrap">
            {request.message}
          </pre>
        )}
        <Field label="Decision">
          <Select
            value={decision}
            onChange={(v) => setDecision(v as 'ACTIONED' | 'DISMISSED')}
            options={[
              {
                value: 'ACTIONED',
                label: consent
                  ? 'Action: record consent on the boards below'
                  : 'Action: remove the boards and companies below',
              },
              { value: 'DISMISSED', label: 'Dismiss (not genuine, or not about our listings)' },
            ]}
          />
        </Field>
        {decision === 'ACTIONED' && (
          <div>
            <p className="mb-1 text-xs font-medium text-[var(--text-secondary)]">Boards</p>
            {request.matchingBoards.length === 0 && (
              <p className="text-sm text-[var(--text-muted)]">
                No board matched the domain. Find the employer&apos;s boards on the{' '}
                <Link href={R.XJ_BOARDS} className="text-primary underline" target="_blank">
                  Boards page
                </Link>{' '}
                if it has any{consent ? ', and record the consent there' : ''}.
              </p>
            )}
            {request.matchingBoards.map((b) => (
              <label key={b.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={boardIds.includes(b.id)}
                  onChange={(e) =>
                    setBoardIds((ids) =>
                      e.target.checked ? [...ids, b.id] : ids.filter((x) => x !== b.id),
                    )
                  }
                  className="accent-primary h-4 w-4"
                />
                {b.displayName ?? b.boardKey}{' '}
                <span className="text-xs text-[var(--text-muted)]">({b.source.key})</span>
              </label>
            ))}
          </div>
        )}
        {actioned && !consent && (
          <div>
            <p className="mb-1 text-xs font-medium text-[var(--text-secondary)]">
              Unclaimed companies (jobs purged, page hidden, blocked across every source)
            </p>
            {request.matchingCompanies.length === 0 && (
              <p className="text-sm text-[var(--text-muted)]">
                No listed company matched the request. Find it on the{' '}
                <Link href={R.XJ_COMPANIES} className="text-primary underline" target="_blank">
                  Companies page
                </Link>
                .
              </p>
            )}
            {request.matchingCompanies.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={companyIds.includes(c.id)}
                  onChange={(e) =>
                    setCompanyIds((ids) =>
                      e.target.checked ? [...ids, c.id] : ids.filter((x) => x !== c.id),
                    )
                  }
                  className="accent-primary h-4 w-4"
                />
                {c.companyName}{' '}
                <span className="text-xs text-[var(--text-muted)]">
                  ({c.primaryDomain ?? 'no domain'}, {c.openJobs} open)
                </span>
              </label>
            ))}
          </div>
        )}
        {actioned && optOut && request.domain && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={blockDomain}
              onChange={(e) => setBlockDomain(e.target.checked)}
              className="accent-primary mt-0.5 h-4 w-4"
            />
            <span>
              Everything on <span className="font-medium">{request.domain}</span>: every board and
              company on the domain, and the domain blocked across every source
            </span>
          </label>
        )}
        <Field label="Resolution (kept on the request and the boards)">
          <textarea
            rows={3}
            className={textareaCls}
            value={resolution}
            onChange={(e) => setResolution(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

// ── Template ─────────────────────────────────────────────────────────────

function TemplateTab() {
  const { data, isLoading } = useQuery({
    queryKey: [XJ, 'notice-template'],
    queryFn: () => xjService.noticeTemplate(),
  });
  const { act, busy } = useAct();
  const { can, isSuperAdmin } = useCan();
  if (isLoading || !data) return <p className="text-sm text-[var(--text-muted)]">Loading…</p>;

  async function approve() {
    const ref = await promptDialog({
      title: `Approve version ${data!.currentVersion}`,
      message:
        'Approval records that counsel approved this wording (D13). Notices are sent with the approved version only.',
      label: "Counsel's reference",
      defaultValue: data!.counselRef ?? '',
      confirmLabel: 'Approve',
      required: true,
    });
    if (ref === null) return;
    await act('approve', () => xjService.approveNoticeTemplate(ref.trim()), {
      success: 'Approved',
    });
  }

  return (
    <div className="space-y-4">
      {!data.approvedIsCurrent && (
        <Notice tone="warning">
          {data.approvedVersion
            ? `Version ${data.currentVersion} is a draft: notices still go out with the approved version ${data.approvedVersion}.`
            : 'No version is approved: no notice is sent until counsel approves the wording.'}
        </Notice>
      )}
      <Section
        title={data.template?.name ?? 'Notice template'}
        description="Edit the wording in Email → Templates; every save makes a new version that needs approval here."
        actions={
          <>
            <Link
              href={ROUTES.SUPER_ADMIN.EMAIL_TEMPLATES}
              className="text-primary text-sm hover:underline"
            >
              Open in Email templates
            </Link>
            {isSuperAdmin &&
              can(PERM.EXTERNAL_JOBS_NOTICES_TEMPLATE) &&
              !data.approvedIsCurrent && (
                <Button size="sm" isLoading={busy === 'approve'} onClick={approve}>
                  Approve version {data.currentVersion}
                </Button>
              )}
          </>
        }
      >
        <KV
          cols={4}
          items={[
            ['Current version', String(data.currentVersion ?? '—')],
            ['Approved version', String(data.approvedVersion ?? 'None')],
            ['Approved', data.approvedAt ? fmtDateTime(data.approvedAt) : '—'],
            ["Counsel's reference", data.counselRef ?? '—'],
          ]}
        />
        {data.template && (
          <div className="mt-4 space-y-2">
            <p className="text-sm">
              <span className="text-[var(--text-secondary)]">Subject:</span>{' '}
              <strong>{data.template.subject}</strong>
            </p>
            <iframe
              title="Template"
              sandbox=""
              srcDoc={data.template.htmlBody}
              className="h-[460px] w-full rounded-lg border border-[var(--border)] bg-white"
            />
          </div>
        )}
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Variables" bodyClassName="p-0">
          <div className="p-3">
            <DataTable
              id="xj-notice-variables"
              data={data.variables}
              rowKey={(v) => v.key}
              exportCsv="notice-variables"
              searchPlaceholder="Search variables…"
              {...T_DATA_TABLE}
              columns={[
                {
                  id: 'variable',
                  header: 'Variable',
                  value: (v) => v.key,
                  exportValue: (v) => `{{${v.key}}}${v.required ? ' (required)' : ''}`,
                  headerClassName: T.th,
                  cellClassName: `${T.td} font-mono text-xs`,
                  cell: (v) => (
                    <>
                      {`{{${v.key}}}`}
                      {v.required && <span className="ml-1 text-red-600">*</span>}
                    </>
                  ),
                },
                {
                  id: 'meaning',
                  header: 'Meaning',
                  value: (v) => v.label,
                  headerClassName: T.th,
                  cellClassName: T.td,
                  cell: (v) => v.label,
                },
                {
                  id: 'example',
                  header: 'Example',
                  value: (v) => v.sample,
                  headerClassName: T.th,
                  cellClassName: `${T.td} text-xs text-[var(--text-muted)]`,
                  cell: (v) => v.sample,
                },
              ]}
            />
          </div>
        </Section>
        <Section title="Versions" bodyClassName="p-0">
          <div className="p-3">
            <DataTable
              id="xj-notice-versions"
              data={data.versions}
              rowKey={(v) => String(v.version)}
              exportCsv="notice-versions"
              search={false}
              {...T_DATA_TABLE}
              columns={[
                {
                  id: 'version',
                  header: 'Version',
                  type: 'number',
                  value: (v) => v.version,
                  exportValue: (v) =>
                    v.version === data.approvedVersion ? `${v.version} (approved)` : v.version,
                  headerClassName: T.th,
                  cellClassName: T.td,
                  cell: (v) => (
                    <>
                      {v.version}
                      {v.version === data.approvedVersion && (
                        <span className="ml-2 text-xs text-emerald-700">approved</span>
                      )}
                    </>
                  ),
                },
                {
                  id: 'subject',
                  header: 'Subject',
                  value: (v) => v.subject,
                  headerClassName: T.th,
                  cellClassName: T.td,
                  cell: (v) => v.subject,
                },
                {
                  id: 'saved',
                  header: 'Saved',
                  type: 'date',
                  value: (v) => v.createdAt,
                  headerClassName: T.th,
                  cellClassName: T.td,
                  cell: (v) => fmtDateTime(v.createdAt),
                },
              ]}
            />
          </div>
        </Section>
      </div>
      <p className="text-xs text-[var(--text-muted)]">
        {fmtNum(data.versions.length)} version(s) kept.
      </p>
    </div>
  );
}
