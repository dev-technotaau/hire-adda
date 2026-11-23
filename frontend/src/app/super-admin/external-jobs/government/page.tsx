'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, FilePlus2, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { useUrlParam } from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { CopyrightTerms, GovFlag, GovNoticeInput, GovWatch } from '@/types/external-jobs';
import {
  CountTabs,
  Field,
  Notice,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtAgo,
  fmtDateTime,
  fmtMsLeft,
  fmtNum,
  inputCls,
  textareaCls,
  useAct,
  useCan,
} from '@/components/super-admin/external-jobs/ui';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import DatePicker from '@/components/ui/DatePicker';
import Tooltip from '@/components/ui/Tooltip';

const R = ROUTES.SUPER_ADMIN;

type Tab = 'flags' | 'second-check' | 'watches';
const TABS: readonly Tab[] = ['flags', 'second-check', 'watches'];

const TERMS_LABEL: Record<CopyrightTerms, string> = {
  ACKNOWLEDGEMENT: 'Reuse with acknowledgement',
  PRIOR_PERMISSION: 'Prior permission needed',
  NONE: 'No terms stated',
};

/**
 * Government recruitment notices (free-routes §8, task 3.4): the change
 * watcher's flags (new notice links on official pages), the facts-only entry
 * form, and the second check before anything is published.
 */
export default function GovernmentPage() {
  const [tab, setTab] = useUrlParam<Tab>('tab', 'flags', TABS);
  const [entering, setEntering] = useState<{ flag?: GovFlag; linkId?: string } | null>(null);
  const { can } = useCan();
  const canEdit = can(PERM.EXTERNAL_JOBS_GOVERNMENT_EDIT);
  const { data: sources } = useQuery({
    queryKey: [XJ, 'gov-sources'],
    queryFn: async () => (await xjService.sources()).filter((s) => s.category === 'GOVERNMENT'),
  });
  const govSources = sources ?? [];

  return (
    <XjPage
      title="Government notices"
      description="Facts only: post, vacancies, eligibility, fee, key dates and the link to the official notice. No notice text or PDF is reproduced. One person enters a notice; a second person publishes it."
      permission={PERM.EXTERNAL_JOBS_GOVERNMENT_VIEW}
      actions={
        canEdit && govSources.length > 0 ? (
          <Button
            size="sm"
            leftIcon={<FilePlus2 className="h-4 w-4" />}
            onClick={() => setEntering({})}
          >
            Enter a notice
          </Button>
        ) : null
      }
    >
      {sources && govSources.length === 0 && (
        <Notice tone="warning">
          No government source exists yet. Add one under the R6 route (category Government, medium
          Manual entry) on the{' '}
          <Link href={R.XJ_SOURCE_NEW} className="font-medium underline">
            Sources page
          </Link>
          , with its official domains in its configuration.
        </Notice>
      )}
      <CountTabs
        tabs={[
          { key: 'flags', label: 'New notice links' },
          { key: 'second-check', label: 'Awaiting second check' },
          { key: 'watches', label: 'Watched pages' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'flags' && <FlagsTab canEdit={canEdit} onEnter={(flag) => setEntering({ flag })} />}
      {tab === 'second-check' && (
        <SecondCheckTab
          sourceIds={govSources.map((s) => s.id)}
          onCorrigendum={(linkId) => setEntering({ linkId })}
          canEdit={canEdit}
        />
      )}
      {tab === 'watches' && (
        <WatchesTab
          canEdit={canEdit}
          sources={govSources.map((s) => ({ value: s.id, label: s.displayName }))}
        />
      )}
      {entering && (
        <NoticeFormModal
          sources={govSources.map((s) => ({
            value: s.id,
            label: s.displayName,
            domains: (s.config as { officialDomains?: string[] }).officialDomains ?? [],
          }))}
          flag={entering.flag}
          linkId={entering.linkId}
          onClose={() => setEntering(null)}
        />
      )}
    </XjPage>
  );
}

// ── Flags ────────────────────────────────────────────────────────────────

function FlagsTab({ canEdit, onEnter }: { canEdit: boolean; onEnter: (flag: GovFlag) => void }) {
  const [status, setStatus] = useUrlParam<'OPEN' | 'ENTERED' | 'DISMISSED'>('status', 'OPEN', [
    'OPEN',
    'ENTERED',
    'DISMISSED',
  ]);
  const { act, busy } = useAct();
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'gov-flags', status],
    queryFn: () => xjService.govFlags({ status }),
    refetchInterval: 120_000,
  });
  const rows = data ?? [];
  async function dismiss(f: GovFlag) {
    const note = await promptDialog({
      title: 'Dismiss this link',
      message: 'It is not a recruitment notice (or not one we list).',
      label: 'Note',
      confirmLabel: 'Dismiss',
    });
    if (note === null) return;
    await act(`dismiss-${f.id}`, () => xjService.dismissGovFlag(f.id, note || undefined), {
      success: 'Dismissed',
    });
  }
  const flagColumns: DataTableColumn<GovFlag>[] = [
    {
      id: 'link',
      header: 'Link',
      value: (f) => f.title ?? f.url,
      searchText: (f) => f.url,
      exportValue: (f) => (f.title ? `${f.title} (${f.url})` : f.url),
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-md`,
      cell: (f) => (
        <>
          <a
            href={f.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="inline-flex items-start gap-1 font-medium hover:underline"
          >
            {f.title ?? f.url} <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          </a>
          {f.title && (
            <div className="truncate font-mono text-xs text-[var(--text-muted)]">{f.url}</div>
          )}
        </>
      ),
    },
    {
      id: 'foundOn',
      header: 'Found on',
      type: 'enum',
      filter: true,
      value: (f) => f.watch.name,
      searchText: (f) => f.watch.domain,
      exportValue: (f) =>
        `${f.watch.name} (${f.watch.domain}, ${TERMS_LABEL[f.watch.copyrightTerms]})`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (f) => (
        <>
          {f.watch.name}
          <div className="text-xs text-[var(--text-muted)]">
            {f.watch.domain} · {TERMS_LABEL[f.watch.copyrightTerms]}
          </div>
        </>
      ),
    },
    {
      id: 'due',
      header: status === 'OPEN' ? 'Due' : 'Handled',
      label: status === 'OPEN' ? 'Due' : 'Handled',
      type: status === 'OPEN' ? 'number' : 'date',
      sortDescFirst: false,
      value: (f) => (status === 'OPEN' ? f.msLeft : f.enteredAt),
      exportValue: (f) =>
        status === 'OPEN'
          ? fmtMsLeft(f.msLeft)
          : [fmtDateTime(f.enteredAt), f.externalId, f.note].filter(Boolean).join(' · '),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (f) =>
        status === 'OPEN' ? (
          <span className={f.overdue ? 'font-semibold text-red-600' : ''}>
            {fmtMsLeft(f.msLeft)}
          </span>
        ) : (
          <span className="text-xs">
            {fmtDateTime(f.enteredAt)}
            {f.externalId && (
              <div className="font-mono text-[var(--text-muted)]">{f.externalId}</div>
            )}
            {f.note && <div className="text-[var(--text-muted)]">{f.note}</div>}
          </span>
        ),
    },
    {
      id: 'actions',
      header: '',
      label: 'Actions',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right whitespace-nowrap`,
      cell: (f) =>
        status === 'OPEN' &&
        canEdit && (
          <div className="flex justify-end gap-1">
            <Button
              size="sm"
              leftIcon={<FilePlus2 className="h-3.5 w-3.5" />}
              onClick={() => onEnter(f)}
            >
              Enter
            </Button>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<X className="h-3.5 w-3.5" />}
              isLoading={busy === `dismiss-${f.id}`}
              onClick={() => dismiss(f)}
            >
              Dismiss
            </Button>
          </div>
        ),
    },
  ];
  return (
    <div className="space-y-3">
      <CountTabs
        tabs={[
          { key: 'OPEN', label: 'To enter' },
          { key: 'ENTERED', label: 'Entered' },
          { key: 'DISMISSED', label: 'Dismissed' },
        ]}
        value={status}
        onChange={setStatus}
      />
      <p className="text-sm text-[var(--text-secondary)]">
        New links the change watcher found on official pages. Each should be entered (or dismissed)
        by the next business day.
      </p>
      <DataTable
        id="xj-gov-flags"
        data={rows}
        columns={flagColumns}
        rowKey={(f) => f.id}
        exportCsv="government-flags"
        searchPlaceholder="Search links…"
        pageSize={50}
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[900px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText={status === 'OPEN' ? 'Nothing waiting.' : 'None.'}
            />
          )
        }
      />
    </div>
  );
}

// ── Second check ─────────────────────────────────────────────────────────

function SecondCheckTab({
  sourceIds,
  onCorrigendum,
  canEdit,
}: {
  sourceIds: string[];
  onCorrigendum: (linkId: string) => void;
  canEdit: boolean;
}) {
  const [state, setState] = useUrlParam<'waiting' | 'live'>('state', 'waiting', [
    'waiting',
    'live',
  ]);
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'gov-records', sourceIds, state],
    queryFn: async () => {
      const lists = await Promise.all(
        sourceIds.map((sourceId) =>
          xjService.records(
            state === 'waiting'
              ? { sourceId, state: ['STAGED'], stagedReason: 'SECOND_CHECK', limit: 200 }
              : { sourceId, state: ['ACTIVE', 'HIDDEN_TEMP'], sort: 'changed', limit: 200 },
          ),
        ),
      );
      return lists.flatMap((l) => l.items);
    },
    enabled: sourceIds.length > 0,
  });
  const rows = data ?? [];
  const noticeColumns: DataTableColumn<(typeof rows)[number]>[] = [
    {
      id: 'notice',
      header: 'Notice',
      value: (r) => r.title,
      searchText: (r) => r.companyName,
      exportValue: (r) => `${r.title} (${r.companyName})`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <Link href={R.XJ_RECORD(r.id)} className={T.link}>
            {r.title}
          </Link>
          <div className="text-xs text-[var(--text-secondary)]">{r.companyName}</div>
        </>
      ),
    },
    {
      id: 'state',
      header: 'State',
      type: 'enum',
      filter: true,
      value: (r) => r.state,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => <StatusBadge value={r.state} />,
    },
    {
      id: 'lastDate',
      header: 'Last date',
      type: 'date',
      filter: true,
      sortDescFirst: false,
      value: (r) => r.sourceExpiresAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (r.sourceExpiresAt ? fmtDateTime(r.sourceExpiresAt) : '—'),
    },
    {
      id: 'changed',
      header: 'Changed',
      type: 'date',
      value: (r) => r.lastChangedAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => fmtAgo(r.lastChangedAt),
    },
    {
      id: 'corrigendum',
      header: '',
      label: 'Corrigendum',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right`,
      cell: (r) =>
        canEdit && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Pencil className="h-3.5 w-3.5" />}
            onClick={() => onCorrigendum(r.id)}
          >
            Corrigendum
          </Button>
        ),
    },
  ];
  return (
    <div className="space-y-3">
      <CountTabs
        tabs={[
          { key: 'waiting', label: 'Waiting for a second person' },
          { key: 'live', label: 'Live notices' },
        ]}
        value={state}
        onChange={setState}
      />
      {state === 'waiting' && (
        <p className="text-sm text-[var(--text-secondary)]">
          Open a notice, check its facts against the official notice, and publish it from its
          record. The person who entered it cannot publish it.
        </p>
      )}
      <DataTable
        id="xj-gov-second-check"
        data={rows}
        columns={noticeColumns}
        rowKey={(r) => r.id}
        exportCsv="government-notices"
        searchPlaceholder="Search notices…"
        pageSize={50}
        {...T_DATA_TABLE}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="None."
            />
          )
        }
      />
    </div>
  );
}

// ── Watches ──────────────────────────────────────────────────────────────

function WatchesTab({
  canEdit,
  sources,
}: {
  canEdit: boolean;
  sources: Array<{ value: string; label: string }>;
}) {
  const { act, busy } = useAct();
  const [editing, setEditing] = useState<GovWatch | 'new' | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'gov-watches'],
    queryFn: () => xjService.govWatches(),
  });
  const rows = data ?? [];
  const watchColumns: DataTableColumn<GovWatch>[] = [
    {
      id: 'page',
      header: 'Page',
      value: (w) => w.name,
      searchText: (w) => w.url,
      exportValue: (w) => `${w.name}${w.enabled ? '' : ' (off)'} — ${w.url}`,
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-md`,
      cell: (w) => (
        <>
          <div className="font-medium">
            {w.name} {!w.enabled && <span className="text-xs text-[var(--text-muted)]">(off)</span>}
          </div>
          <a
            href={w.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="truncate font-mono text-xs text-[var(--text-muted)] hover:underline"
          >
            {w.url}
          </a>
        </>
      ),
    },
    {
      id: 'terms',
      header: 'Terms',
      type: 'enum',
      filter: true,
      value: (w) => TERMS_LABEL[w.copyrightTerms],
      exportValue: (w) =>
        w.permissionRef
          ? `${TERMS_LABEL[w.copyrightTerms]} (${w.permissionRef})`
          : TERMS_LABEL[w.copyrightTerms],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (w) => (
        <>
          {TERMS_LABEL[w.copyrightTerms]}
          {w.permissionRef && (
            <div className="text-xs text-[var(--text-muted)]">{w.permissionRef}</div>
          )}
        </>
      ),
    },
    {
      id: 'lastRead',
      header: 'Last read',
      type: 'date',
      value: (w) => w.lastCheckedAt,
      exportValue: (w) =>
        w.lastStatus ? `${w.lastCheckedAt ?? ''} (${w.lastStatus})` : w.lastCheckedAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (w) => (
        <>
          {fmtAgo(w.lastCheckedAt)}
          {w.lastStatus && <div className="text-xs text-[var(--text-muted)]">{w.lastStatus}</div>}
        </>
      ),
    },
    {
      id: 'links',
      header: 'Links',
      type: 'number',
      value: (w) => w.linksSeen,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (w) => fmtNum(w.linksSeen),
    },
    {
      id: 'openFlags',
      header: 'Open flags',
      type: 'number',
      value: (w) => w.openFlags,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (w) =>
        w.openFlags ? <span className="font-semibold text-amber-700">{w.openFlags}</span> : '0',
    },
    {
      id: 'actions',
      header: '',
      label: 'Actions',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right whitespace-nowrap`,
      cell: (w) =>
        canEdit && (
          <div className="flex justify-end gap-1">
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              isLoading={busy === `check-${w.id}`}
              onClick={() =>
                act(`check-${w.id}`, () => xjService.checkGovWatch(w.id), {
                  success: (r) =>
                    r.status === 'ok' ? `${fmtNum(r.newLinks)} new link(s)` : `Read: ${r.status}`,
                })
              }
            >
              Read now
            </Button>
            <Tooltip content="Edit" inline>
              <button
                type="button"
                aria-label="Edit"
                className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
                onClick={() => setEditing(w)}
              >
                <Pencil className="h-4 w-4" />
              </button>
            </Tooltip>
            <Tooltip content="Stop watching" inline>
              <button
                type="button"
                aria-label="Stop watching"
                className="rounded p-1.5 text-red-600 hover:bg-[var(--bg-tertiary)]"
                disabled={busy === `del-${w.id}`}
                onClick={() =>
                  act(`del-${w.id}`, () => xjService.deleteGovWatch(w.id), {
                    confirm: {
                      title: `Stop watching ${w.name}`,
                      message: 'Its flags are removed too.',
                      confirmLabel: 'Stop',
                      variant: 'danger',
                    },
                    success: 'Removed',
                  })
                }
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </Tooltip>
          </div>
        ),
    },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-secondary)]">
          Official pages that list recruitment notices. Each is read every three hours while the
          engine is running (robots-checked); new notice links become flags. Only domains in the
          source&apos;s official list can be watched.
        </p>
        {canEdit && sources.length > 0 && (
          <Button
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setEditing('new')}
          >
            Watch a page
          </Button>
        )}
      </div>
      <DataTable
        id="xj-gov-watches"
        data={rows}
        columns={watchColumns}
        rowKey={(w) => w.id}
        exportCsv="government-watches"
        searchPlaceholder="Search pages…"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[900px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No pages watched yet."
            />
          )
        }
      />
      {editing && (
        <WatchModal
          watch={editing === 'new' ? null : editing}
          sources={sources}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function WatchModal({
  watch,
  sources,
  onClose,
}: {
  watch: GovWatch | null;
  sources: Array<{ value: string; label: string }>;
  onClose: () => void;
}) {
  const { act, busy } = useAct();
  const [sourceId, setSourceId] = useState(watch?.sourceId ?? sources[0]?.value ?? '');
  const [name, setName] = useState(watch?.name ?? '');
  const [url, setUrl] = useState(watch?.url ?? '');
  const [terms, setTerms] = useState<CopyrightTerms>(watch?.copyrightTerms ?? 'ACKNOWLEDGEMENT');
  const [permissionRef, setPermissionRef] = useState(watch?.permissionRef ?? '');
  const [enabled, setEnabled] = useState(watch?.enabled ?? true);
  async function save() {
    const body = {
      name: name.trim(),
      url: url.trim(),
      copyrightTerms: terms,
      permissionRef: permissionRef.trim() || undefined,
    };
    const res = await act(
      'save',
      () =>
        watch
          ? xjService.updateGovWatch(watch.id, { ...body, enabled })
          : xjService.createGovWatch({ ...body, sourceId }),
      {
        success: watch ? 'Saved' : 'Watching; the first read records what is there now',
      },
    );
    if (res) onClose();
  }
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={watch ? `Edit ${watch.name}` : 'Watch an official page'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy === 'save'}
            disabled={
              name.trim().length < 2 ||
              !/^https?:\/\//.test(url.trim()) ||
              (terms === 'PRIOR_PERMISSION' && !permissionRef.trim())
            }
            onClick={save}
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {!watch && sources.length > 1 && (
          <Field label="Source">
            <Select value={sourceId} onChange={setSourceId} options={sources} />
          </Field>
        )}
        <Field label="Name">
          <input
            className={inputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="UPSC — active examinations"
          />
        </Field>
        <Field label="Page URL" hint="On an official domain from the source's list.">
          <input className={inputCls} value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <Field label="The site's terms for reusing its content">
          <Select
            value={terms}
            onChange={(v) => setTerms(v as CopyrightTerms)}
            options={(Object.keys(TERMS_LABEL) as CopyrightTerms[]).map((t) => ({
              value: t,
              label: TERMS_LABEL[t],
            }))}
          />
        </Field>
        {terms === 'PRIOR_PERMISSION' && (
          <Field label="Where permission was given (required)">
            <input
              className={inputCls}
              value={permissionRef}
              onChange={(e) => setPermissionRef(e.target.value)}
            />
          </Field>
        )}
        {watch && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="accent-primary h-4 w-4"
            />
            Read on schedule
          </label>
        )}
      </div>
    </Modal>
  );
}

// ── The facts-only form ──────────────────────────────────────────────────

const EMPTY: GovNoticeInput = {
  sourceId: '',
  organisation: '',
  post: '',
  eligibility: '',
  fee: { charged: false },
  locations: [],
  lastDate: '',
  noticeUrl: '',
};

function NoticeFormModal({
  sources,
  flag,
  linkId,
  onClose,
}: {
  sources: Array<{ value: string; label: string; domains: string[] }>;
  flag?: GovFlag;
  linkId?: string;
  onClose: () => void;
}) {
  const { act, busy } = useAct();
  const existing = useQuery({
    queryKey: [XJ, 'gov-notice', linkId],
    queryFn: () => xjService.govNoticeForm(linkId!),
    enabled: Boolean(linkId),
  });
  const initial = useMemo<GovNoticeInput>(() => {
    if (existing.data?.form)
      return {
        ...existing.data.form,
        sourceId: existing.data.sourceId,
        externalId: existing.data.externalId,
        flagId: undefined,
      };
    return {
      ...EMPTY,
      sourceId: flag?.watch.sourceId ?? sources[0]?.value ?? '',
      flagId: flag?.id,
      organisation: flag?.watch.name.split(/\s[—-]\s/)[0] ?? '',
      post: flag?.title ?? '',
      noticeUrl: flag?.url ?? '',
    };
  }, [existing.data, flag, sources]);
  const [form, setForm] = useState<GovNoticeInput | null>(null);
  const f = form ?? initial;
  const set = <K extends keyof GovNoticeInput>(k: K, v: GovNoticeInput[K]) =>
    setForm({ ...f, [k]: v });
  const [locationsText, setLocationsText] = useState<string | null>(null);
  const locText = locationsText ?? f.locations.join(', ');
  const domains = sources.find((s) => s.value === f.sourceId)?.domains ?? [];
  const corrigendum = Boolean(f.externalId);

  let host = '';
  try {
    host = f.noticeUrl ? new URL(f.noticeUrl).hostname.toLowerCase() : '';
  } catch {
    host = '';
  }
  const officialOk = !host || domains.some((d) => host === d || host.endsWith(`.${d}`));
  const ready =
    f.sourceId &&
    f.organisation.trim().length >= 2 &&
    f.post.trim().length >= 2 &&
    f.eligibility.trim().length >= 3 &&
    /^\d{4}-\d{2}-\d{2}$/.test(f.lastDate) &&
    /^https?:\/\//.test(f.noticeUrl) &&
    officialOk &&
    (!corrigendum || (f.corrigendumNote ?? '').trim().length > 0);

  async function save() {
    const locations = locText
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const body: GovNoticeInput = {
      ...f,
      organisation: f.organisation.trim(),
      post: f.post.trim(),
      eligibility: f.eligibility.trim(),
      locations,
      advertNo: f.advertNo?.trim() || undefined,
      ageLimit: f.ageLimit?.trim() || undefined,
      payScale: f.payScale?.trim() || undefined,
      examDate: f.examDate?.trim() || undefined,
      startDate: f.startDate || undefined,
      applyUrl: f.applyUrl?.trim() || undefined,
      corrigendumNote: f.corrigendumNote?.trim() || undefined,
      fee: { charged: f.fee.charged, details: f.fee.details?.trim() || undefined },
    };
    const res = await act('save', () => xjService.enterGovNotice(body), {
      success: (r) =>
        r.rejected.length
          ? `Not accepted: ${r.rejected.map((x) => x.message).join('; ')}`
          : `${corrigendum ? 'Corrigendum' : 'Notice'} entered; it waits for a second person to publish`,
    });
    if (res && !res.rejected.length) onClose();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="xl"
      title={corrigendum ? 'Corrigendum: update a notice' : 'Enter a government notice'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy === 'save'} disabled={!ready} onClick={save}>
            {corrigendum ? 'Save corrigendum' : 'Enter notice'}
          </Button>
        </div>
      }
    >
      {linkId && existing.isLoading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading…</p>
      ) : (
        <div className="space-y-4">
          <Notice tone="info">
            Facts only, in your own words: never paste the notice&apos;s text. The job expires at
            23:59 IST on the last date. A corrigendum keeps the same job and page.
          </Notice>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {sources.length > 1 && !corrigendum && (
              <Field label="Source">
                <Select
                  value={f.sourceId}
                  onChange={(v) => set('sourceId', v)}
                  options={sources.map((s) => ({ value: s.value, label: s.label }))}
                />
              </Field>
            )}
            <Field label="Organisation">
              <input
                className={inputCls}
                value={f.organisation}
                onChange={(e) => set('organisation', e.target.value)}
                placeholder="Union Public Service Commission"
              />
            </Field>
            <Field label="Post" className="lg:col-span-2">
              <input
                className={inputCls}
                value={f.post}
                onChange={(e) => set('post', e.target.value)}
                placeholder="Assistant Engineer (Civil)"
              />
            </Field>
            <Field label="Advertisement no.">
              <input
                className={inputCls}
                value={f.advertNo ?? ''}
                onChange={(e) => set('advertNo', e.target.value)}
              />
            </Field>
            <Field label="Vacancies">
              <input
                type="number"
                min={1}
                className={inputCls}
                value={f.vacancies ?? ''}
                onChange={(e) =>
                  set('vacancies', e.target.value ? Number(e.target.value) : undefined)
                }
              />
            </Field>
            <Field
              label="Locations (comma-separated)"
              hint="Cities or states; All India when not tied to a place."
            >
              <input
                className={inputCls}
                value={locText}
                onChange={(e) => setLocationsText(e.target.value)}
              />
            </Field>
            <Field label="Eligibility" className="md:col-span-2 lg:col-span-3">
              <textarea
                rows={3}
                className={textareaCls}
                value={f.eligibility}
                onChange={(e) => set('eligibility', e.target.value)}
                placeholder="B.E./B.Tech in Civil Engineering from a recognised university"
              />
            </Field>
            <Field label="Age limit">
              <input
                className={inputCls}
                value={f.ageLimit ?? ''}
                onChange={(e) => set('ageLimit', e.target.value)}
                placeholder="21–30 years (relaxation as per rules)"
              />
            </Field>
            <Field label="Pay scale">
              <input
                className={inputCls}
                value={f.payScale ?? ''}
                onChange={(e) => set('payScale', e.target.value)}
                placeholder="Level 10 (₹56,100–1,77,500)"
              />
            </Field>
            <Field label="Application fee">
              <Select
                value={f.fee.charged ? 'yes' : 'no'}
                onChange={(v) => set('fee', { ...f.fee, charged: v === 'yes' })}
                options={[
                  { value: 'no', label: 'No fee' },
                  { value: 'yes', label: 'A fee is charged' },
                ]}
              />
            </Field>
            {f.fee.charged && (
              <Field
                label="Fee details"
                className="md:col-span-2"
                hint="A notice that charges a fee is indexed without job markup."
              >
                <input
                  className={inputCls}
                  value={f.fee.details ?? ''}
                  onChange={(e) => set('fee', { ...f.fee, details: e.target.value })}
                  placeholder="₹200; exempt for SC/ST/PwBD/women"
                />
              </Field>
            )}
            <Field label="Applications open">
              <DatePicker
                value={f.startDate ?? ''}
                onChange={(v) => set('startDate', v)}
                clearable
                ariaLabel="Applications open"
                inputSize="sm"
                className="h-9"
              />
            </Field>
            <Field label="Last date (required)">
              <DatePicker
                value={f.lastDate}
                onChange={(v) => set('lastDate', v)}
                clearable
                ariaLabel="Last date"
                inputSize="sm"
                className="h-9"
              />
            </Field>
            <Field label="Exam date">
              <input
                className={inputCls}
                value={f.examDate ?? ''}
                onChange={(e) => set('examDate', e.target.value)}
                placeholder="To be announced"
              />
            </Field>
            <Field
              label="Official notice URL"
              className="md:col-span-2"
              hint={domains.length ? `Official domains: ${domains.join(', ')}` : undefined}
            >
              <input
                className={inputCls}
                value={f.noticeUrl}
                onChange={(e) => set('noticeUrl', e.target.value)}
              />
              {!officialOk && (
                <span className="mt-1 block text-xs text-red-600">
                  This host is not on the source&apos;s official domain list.
                </span>
              )}
            </Field>
            <Field label="Official apply page (if different)">
              <input
                className={inputCls}
                value={f.applyUrl ?? ''}
                onChange={(e) => set('applyUrl', e.target.value)}
              />
            </Field>
            {corrigendum && (
              <Field
                label="What the corrigendum changed (required)"
                className="md:col-span-2 lg:col-span-3"
              >
                <input
                  className={inputCls}
                  value={f.corrigendumNote ?? ''}
                  onChange={(e) => set('corrigendumNote', e.target.value)}
                  placeholder="Last date extended to 30 November"
                />
              </Field>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
