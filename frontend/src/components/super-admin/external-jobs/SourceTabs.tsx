'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Copy, KeyRound, Pencil, Save } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { ROUTES } from '@/constants/routes';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type {
  LegalBasis,
  OperationRow,
  PublishMode,
  SourceCategory,
  SourceDetail,
} from '@/types/external-jobs';
import {
  Field,
  JsonBlock,
  KV,
  Notice,
  StatusBadge,
  T,
  XJ,
  fmtAgo,
  fmtDateTime,
  fmtDuration,
  fmtNum,
  inputCls,
  textareaCls,
  useAct,
} from './ui';
import { ConfigEditor, parseConfig } from './SourceConfig';
import { OperationEditModal, scheduleText } from './OperationEditor';
import { DataTable } from '@/components/ui/data-table';
import {
  CATEGORY_LABEL,
  LEGAL_BASIS_LABEL,
  OPERATION_HINT,
  OPERATION_LABEL,
  PUBLISH_MODE_HINT,
  PUBLISH_MODE_LABEL,
  TRIGGER_LABEL,
  optionsOf,
} from './labels';
import DatePicker from '@/components/ui/DatePicker';

const R = ROUTES.SUPER_ADMIN;

const isoDay = (v: string | null) =>
  v ? new Date(new Date(v).getTime() + 330 * 60_000).toISOString().slice(0, 10) : '';

// ── Connection ───────────────────────────────────────────────────────────

export function ConnectionTab({ detail, canEdit }: { detail: SourceDetail; canEdit: boolean }) {
  const s = detail.source;
  const { act, busy } = useAct();
  const { data: routes } = useQuery({
    queryKey: [XJ, 'routes'],
    queryFn: () => xjService.routes(),
    enabled: canEdit,
  });
  const { data: kinds } = useQuery({
    queryKey: [XJ, 'source-kinds'],
    queryFn: () => xjService.sourceKinds(),
    staleTime: 5 * 60_000,
  });
  const schema = kinds?.find((k) => k.kind === s.kind)?.configSchema;
  const [displayName, setDisplayName] = useState(s.displayName);
  const [routeId, setRouteId] = useState(s.routeId);
  const [category, setCategory] = useState<SourceCategory>(s.category);
  const [publishMode, setPublishMode] = useState<PublishMode | ''>(s.publishMode ?? '');
  const [configText, setConfigText] = useState(JSON.stringify(s.config ?? {}, null, 2));
  // The saved source comes back as a new object: start the form from it.
  const [base, setBase] = useState(s);
  if (base !== s) {
    setBase(s);
    setDisplayName(s.displayName);
    setRouteId(s.routeId);
    setCategory(s.category);
    setPublishMode(s.publishMode ?? '');
    setConfigText(JSON.stringify(s.config ?? {}, null, 2));
  }

  const config = parseConfig(configText);
  const configChanged = JSON.stringify(config.value) !== JSON.stringify(s.config ?? {});
  const dirty =
    displayName !== s.displayName ||
    routeId !== s.routeId ||
    category !== s.category ||
    (publishMode || null) !== s.publishMode ||
    configChanged;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Field label="Display name">
          <input
            className={inputCls}
            disabled={!canEdit}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </Field>
        <Field label="Route">
          <Select
            disabled={!canEdit}
            value={routeId}
            onChange={setRouteId}
            options={(
              routes ?? [
                { ...s.route, sources: 0, sourcesByStatus: {}, live: 0, fieldPolicy: null },
              ]
            ).map((r) => ({
              value: r.id,
              label: `${r.key} — ${r.name}`,
            }))}
          />
        </Field>
        <Field label="Category">
          <Select
            disabled={!canEdit}
            value={category}
            onChange={(v) => setCategory(v as SourceCategory)}
            options={optionsOf(CATEGORY_LABEL)}
          />
        </Field>
        <Field
          label="Publish mode"
          hint={PUBLISH_MODE_HINT[(publishMode || s.route.publishMode) as PublishMode]}
        >
          <Select
            disabled={!canEdit}
            value={publishMode}
            onChange={(v) => setPublishMode(v as PublishMode | '')}
            options={[
              { value: '', label: `The route's (${PUBLISH_MODE_LABEL[s.route.publishMode]})` },
              ...optionsOf(PUBLISH_MODE_LABEL),
            ]}
          />
        </Field>
      </div>
      <div>
        <h3 className="mb-2 text-sm font-semibold">Configuration</h3>
        <ConfigEditor
          text={configText}
          onChange={setConfigText}
          schema={schema}
          disabled={!canEdit}
        />
      </div>
      {canEdit && (
        <div className="flex justify-end">
          <Button
            size="sm"
            leftIcon={<Save className="h-4 w-4" />}
            disabled={!dirty || Boolean(config.error) || displayName.trim().length < 2}
            isLoading={busy === 'save'}
            onClick={() =>
              act(
                'save',
                () =>
                  xjService.updateSource(s.id, {
                    displayName: displayName.trim(),
                    routeId,
                    category,
                    publishMode: publishMode || null,
                    ...(configChanged && config.value ? { config: config.value } : {}),
                  }),
                {
                  success: configChanged
                    ? 'Saved; test the connection again before the next run'
                    : 'Saved',
                },
              )
            }
          >
            Save connection
          </Button>
        </div>
      )}
    </div>
  );
}

// ── Credentials and the push key ─────────────────────────────────────────

export function CredentialsTab({
  detail,
  canManage,
}: {
  detail: SourceDetail;
  canManage: boolean;
}) {
  const s = detail.source;
  const { act, busy } = useAct();
  const fields = detail.connector.credentialFields;
  const [values, setValues] = useState<Record<string, string>>({});
  const [newKey, setNewKey] = useState<string | null>(null);
  const [ipList, setIpList] = useState(s.pushIpAllowList.join('\n'));
  const [rate, setRate] = useState(s.pushRateLimitPerMin?.toString() ?? '');

  async function save() {
    const res = await act('creds', () => xjService.setCredentials(s.id, values), {
      success: (r) =>
        r.configured ? `Stored ${r.keys.length} credential(s), encrypted` : 'Credentials cleared',
    });
    if (res) setValues({});
  }

  async function issueKey() {
    const ipAllowList = ipList
      .split(/[\n,]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const res = await act(
      'push-key',
      () =>
        xjService.issuePushKey(s.id, {
          ipAllowList,
          rateLimitPerMin: rate.trim() ? Number(rate) : null,
        }),
      {
        confirm: s.pushKey.configured
          ? {
              title: 'Rotate the partner key',
              message:
                'The current key stops working at once. The partner needs the new key before its next push.',
              confirmLabel: 'Rotate key',
              variant: 'warning',
            }
          : undefined,
      },
    );
    if (res) setNewKey(res.key);
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="text-sm font-semibold">Credentials</h3>
        <p className="text-sm text-[var(--text-secondary)]">
          Stored encrypted and never shown again. Leave a field empty to remove it; saving replaces
          the whole set.
        </p>
        <KV
          items={[
            [
              'Stored',
              s.credentials.configured
                ? `${s.credentials.keys.length} field(s): ${s.credentials.keys.join(', ')}`
                : 'None',
            ],
            ['Updated', fmtDateTime(s.credentials.updatedAt)],
          ]}
          cols={2}
        />
        {fields.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">This connector needs no credentials.</p>
        ) : !canManage ? (
          <Notice tone="info">
            Only a super-admin with the credentials permission can change these.
          </Notice>
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              {fields.map((f) => (
                <Field key={f.key} label={f.label}>
                  <input
                    type={f.secret ? 'password' : 'text'}
                    autoComplete="off"
                    className={inputCls}
                    placeholder={
                      s.credentials.keys.includes(f.key) ? '•••••• (stored; type to replace)' : ''
                    }
                    value={values[f.key] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  />
                </Field>
              ))}
            </div>
            <Notice tone="warning">
              Saving replaces every stored field: fill in all the ones this source needs, including
              those already stored.
            </Notice>
            <div className="flex justify-end">
              <Button
                size="sm"
                leftIcon={<KeyRound className="h-4 w-4" />}
                isLoading={busy === 'creds'}
                onClick={save}
              >
                Store credentials
              </Button>
            </div>
          </>
        )}
      </section>

      {s.medium === 'PUSH_API' && (
        <section className="space-y-3 border-t border-[var(--border)] pt-5">
          <h3 className="text-sm font-semibold">Partner key (push API)</h3>
          <p className="text-sm text-[var(--text-secondary)]">
            The partner sends jobs to <span className="font-mono">POST /api/v1/partner/jobs</span>{' '}
            with this key in the <span className="font-mono">Authorization: Bearer</span> header.
            The key is shown once; only its hash is kept. The partner docs are at{' '}
            <a
              href="/employers/feeds"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline"
            >
              /employers/feeds
            </a>
            .
          </p>
          <KV
            items={[
              [
                'Key',
                s.pushKey.configured ? (
                  <span className="font-mono">{s.pushKey.prefix}…</span>
                ) : (
                  'None issued'
                ),
              ],
              ['Issued', fmtDateTime(s.pushKey.createdAt)],
              [
                'IP allow-list',
                s.pushIpAllowList.length ? s.pushIpAllowList.join(', ') : 'Any address',
              ],
              [
                'Rate limit',
                s.pushRateLimitPerMin
                  ? `${s.pushRateLimitPerMin} requests a minute`
                  : 'The source default',
              ],
            ]}
            cols={2}
          />
          {canManage ? (
            <div className="grid gap-3 md:grid-cols-2">
              <Field
                label="IP allow-list"
                hint="Addresses or IPv4 CIDR ranges, one per line. Empty: any address."
              >
                <textarea
                  rows={3}
                  className={`${textareaCls} font-mono text-xs`}
                  value={ipList}
                  onChange={(e) => setIpList(e.target.value)}
                />
              </Field>
              <Field label="Requests a minute" hint="Empty: the source default (120).">
                <input
                  type="number"
                  min={1}
                  max={10000}
                  className={inputCls}
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
              </Field>
              <div className="flex justify-end md:col-span-2">
                <Button
                  size="sm"
                  leftIcon={<KeyRound className="h-4 w-4" />}
                  isLoading={busy === 'push-key'}
                  onClick={issueKey}
                >
                  {s.pushKey.configured ? 'Rotate key and save' : 'Issue key'}
                </Button>
              </div>
            </div>
          ) : (
            <Notice tone="info">
              Only a super-admin with the credentials permission can issue keys.
            </Notice>
          )}
        </section>
      )}

      {newKey && (
        <Modal
          isOpen
          onClose={() => setNewKey(null)}
          title="The partner's key"
          footer={
            <div className="flex justify-end">
              <Button onClick={() => setNewKey(null)}>I have copied it</Button>
            </div>
          }
        >
          <Notice tone="warning">
            This is the only time the key is shown. Send it to the partner over a secure channel.
          </Notice>
          <div className="mt-3 flex items-center gap-2">
            <code className="flex-1 rounded-lg bg-[var(--bg-secondary)] p-3 font-mono text-xs break-all">
              {newKey}
            </code>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Copy className="h-4 w-4" />}
              onClick={() => {
                void navigator.clipboard.writeText(newKey).then(() => showToast.success('Copied'));
              }}
            >
              Copy
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── Licence ──────────────────────────────────────────────────────────────

export function LicenceTab({ detail, canEdit }: { detail: SourceDetail; canEdit: boolean }) {
  const s = detail.source;
  const { act, busy } = useAct();
  const [legalBasis, setLegalBasis] = useState<LegalBasis>(s.legalBasis);
  const [ref, setRef] = useState(s.licenceRef ?? '');
  const [notes, setNotes] = useState(s.licenceNotes ?? '');
  const [starts, setStarts] = useState(isoDay(s.licenceStartsAt));
  const [ends, setEnds] = useState(isoDay(s.licenceEndsAt));
  const [base, setBase] = useState(s);
  if (base !== s) {
    setBase(s);
    setLegalBasis(s.legalBasis);
    setRef(s.licenceRef ?? '');
    setNotes(s.licenceNotes ?? '');
    setStarts(isoDay(s.licenceStartsAt));
    setEnds(isoDay(s.licenceEndsAt));
  }

  return (
    <div className="space-y-4">
      {detail.legalGate && <Notice tone="warning">Runs are blocked: {detail.legalGate}</Notice>}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Field
          label="Legal basis"
          hint="Changing it re-applies the licence caps to every live job."
        >
          <Select
            disabled={!canEdit}
            value={legalBasis}
            onChange={(v) => setLegalBasis(v as LegalBasis)}
            options={optionsOf(LEGAL_BASIS_LABEL)}
          />
        </Field>
        <Field label="Licence reference" className="lg:col-span-3">
          <input
            className={inputCls}
            disabled={!canEdit}
            value={ref}
            onChange={(e) => setRef(e.target.value)}
          />
        </Field>
        <Field label="Starts">
          <DatePicker
            value={starts}
            onChange={setStarts}
            clearable
            ariaLabel="Licence starts"
            disabled={!canEdit}
            inputSize="sm"
            className="h-9"
          />
        </Field>
        <Field label="Ends" hint="Runs stop on this date.">
          <DatePicker
            value={ends}
            onChange={setEnds}
            clearable
            ariaLabel="Licence ends"
            disabled={!canEdit}
            inputSize="sm"
            className="h-9"
          />
        </Field>
        <Field label="Notes" className="md:col-span-2">
          <textarea
            rows={3}
            className={textareaCls}
            disabled={!canEdit}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </div>
      {canEdit && (
        <div className="flex justify-end">
          <Button
            size="sm"
            leftIcon={<Save className="h-4 w-4" />}
            isLoading={busy === 'licence'}
            onClick={() =>
              act(
                'licence',
                () =>
                  xjService.updateLicence(s.id, {
                    legalBasis,
                    licenceRef: ref.trim() || null,
                    licenceNotes: notes.trim() || null,
                    licenceStartsAt: starts
                      ? new Date(`${starts}T00:00:00+05:30`).toISOString()
                      : null,
                    licenceEndsAt: ends ? new Date(`${ends}T23:59:59+05:30`).toISOString() : null,
                  }),
                { success: 'Licence saved' },
              )
            }
          >
            Save licence
          </Button>
        </div>
      )}
    </div>
  );
}

// ── Operations ───────────────────────────────────────────────────────────

export function OperationsTab({ detail, canEdit }: { detail: SourceDetail; canEdit: boolean }) {
  const [editing, setEditing] = useState<OperationRow | null>(null);
  const manual = (detail.source.publishMode ?? detail.source.route.publishMode) === 'MANUAL';
  return (
    <div className="space-y-3">
      {manual && (
        <Notice tone="info">
          This source&apos;s publish mode is Manual: nothing runs on a schedule; operations run when
          someone presses Run.
        </Notice>
      )}
      <DataTable
        id="xj-source-operations"
        data={detail.operations}
        rowKey={(op) => op.id}
        exportCsv="source-operations"
        search={false}
        tableClassName={T.table}
        headClassName={T.head}
        rowClassName={T.row}
        columns={[
          {
            id: 'operation',
            header: 'Operation',
            value: (op) => OPERATION_LABEL[op.operation],
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (op) => (
              <>
                <div className="font-medium">{OPERATION_LABEL[op.operation]}</div>
                <div className="max-w-xs text-xs text-[var(--text-muted)]">
                  {OPERATION_HINT[op.operation]}
                </div>
              </>
            ),
          },
          {
            id: 'schedule',
            header: 'Schedule',
            value: (op) => scheduleText(op),
            exportValue: (op) =>
              `${scheduleText(op)} (missed runs: ${op.missedRunPolicy === 'COLLAPSE' ? 'collapse' : 'skip'})`,
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (op) => (
              <>
                {scheduleText(op)}
                <div className="text-xs text-[var(--text-muted)]">
                  Missed runs: {op.missedRunPolicy === 'COLLAPSE' ? 'collapse' : 'skip'}
                </div>
              </>
            ),
          },
          {
            id: 'limits',
            header: 'Limits',
            value: (op) =>
              [
                op.ratePerMinute ? `${op.ratePerMinute}/min` : null,
                op.boardConcurrency ? `${op.boardConcurrency} boards at once` : null,
                op.maxItemsPerRun ? `${op.maxItemsPerRun} a run` : null,
                op.maxItemsPerDay ? `${op.maxItemsPerDay} a day` : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'Defaults',
            headerClassName: T.th,
            cellClassName: `${T.td} text-xs`,
            cell: (op) =>
              [
                op.ratePerMinute ? `${op.ratePerMinute}/min` : null,
                op.boardConcurrency ? `${op.boardConcurrency} boards at once` : null,
                op.maxItemsPerRun ? `${fmtNum(op.maxItemsPerRun)} a run` : null,
                op.maxItemsPerDay ? `${fmtNum(op.maxItemsPerDay)} a day` : null,
              ]
                .filter(Boolean)
                .join(' · ') || <span className="text-[var(--text-muted)]">Defaults</span>,
          },
          {
            id: 'nextRun',
            header: 'Next run',
            type: 'date',
            sortDescFirst: false,
            value: (op) => op.nextRunAt,
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (op) => (op.nextRunAt ? fmtDateTime(op.nextRunAt) : '—'),
          },
          {
            id: 'lastRun',
            header: 'Last run',
            type: 'date',
            value: (op) => op.lastRunAt,
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (op) => (
              <>
                {op.lastRunId ? (
                  <Link href={R.XJ_RUN(op.lastRunId)} className="hover:underline">
                    {fmtAgo(op.lastRunAt)}
                  </Link>
                ) : (
                  '—'
                )}
                {op.lastStatus && (
                  <div className="mt-0.5">
                    <StatusBadge value={op.lastStatus} />
                  </div>
                )}
              </>
            ),
          },
          {
            id: 'today',
            header: 'Today',
            type: 'number',
            value: (op) => op.itemsToday,
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (op) => fmtNum(op.itemsToday),
          },
          {
            id: 'edit',
            header: '',
            label: 'Edit',
            pin: 'end',
            headerClassName: T.th,
            cellClassName: `${T.td} text-right`,
            cell: (op) =>
              canEdit && (
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => setEditing(op)}
                >
                  Edit
                </Button>
              ),
          },
        ]}
      />
      {editing && (
        <OperationEditModal
          op={editing}
          sourceName={detail.source.displayName}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

// ── Runs ─────────────────────────────────────────────────────────────────

export function RunsTab({ detail }: { detail: SourceDetail }) {
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Link
          href={`${R.XJ_RUNS}?sourceId=${detail.source.id}`}
          className="text-primary text-sm hover:underline"
        >
          Every run of this source
        </Link>
      </div>
      <DataTable
        id="xj-source-runs"
        data={detail.lastRuns}
        rowKey={(r) => r.id}
        exportCsv="source-runs"
        searchPlaceholder="Search runs…"
        tableClassName={T.table}
        headClassName={T.head}
        rowClassName={T.row}
        emptyText="No runs yet. Test the connection, then run a dry run."
        columns={[
          {
            id: 'started',
            header: 'Started',
            type: 'date',
            value: (r) => r.startedAt,
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (r) => (
              <Link href={R.XJ_RUN(r.id)} className={T.link}>
                {fmtDateTime(r.startedAt)}
              </Link>
            ),
          },
          {
            id: 'operation',
            header: 'Operation',
            type: 'enum',
            filter: true,
            value: (r) => OPERATION_LABEL[r.operation],
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (r) => (
              <>
                {OPERATION_LABEL[r.operation]}
                {r.dryRun && (
                  <span className="ml-1 text-xs text-[var(--text-muted)]">(dry run)</span>
                )}
              </>
            ),
          },
          {
            id: 'trigger',
            header: 'Trigger',
            type: 'enum',
            filter: true,
            value: (r) => TRIGGER_LABEL[r.trigger],
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (r) => TRIGGER_LABEL[r.trigger],
          },
          {
            id: 'status',
            header: 'Status',
            type: 'enum',
            filter: true,
            value: (r) => r.status,
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (r) => <StatusBadge value={r.status} />,
          },
          {
            id: 'duration',
            header: 'Duration',
            type: 'number',
            value: (r) => r.durationMs,
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (r) => fmtDuration(r.durationMs),
          },
          ...(
            [
              ['fetched', 'Fetched'],
              ['created', 'New'],
              ['updated', 'Updated'],
              ['published', 'Published'],
              ['closed', 'Closed'],
            ] as const
          ).map(([key, label]) => ({
            id: key,
            header: label,
            type: 'number' as const,
            value: (r: (typeof detail.lastRuns)[number]) => r[key],
            headerClassName: T.th,
            cellClassName: T.td,
            cell: (r: (typeof detail.lastRuns)[number]) => fmtNum(r[key]),
          })),
          {
            id: 'errors',
            header: 'Errors',
            type: 'number',
            value: (r) => r.errors,
            headerClassName: T.th,
            cellClassName: (r) => `${T.td} ${r.errors ? 'text-red-600' : ''}`,
            cell: (r) => fmtNum(r.errors),
          },
        ]}
      />
    </div>
  );
}

// ── History ──────────────────────────────────────────────────────────────

export function HistoryTab({ sourceId }: { sourceId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: [XJ, 'source-history', sourceId],
    queryFn: () => xjService.sourceHistory(sourceId),
  });
  const [open, setOpen] = useState<string | null>(null);
  if (isLoading) return <p className="text-sm text-[var(--text-muted)]">Loading…</p>;
  const audit = data?.audit ?? [];
  return (
    <div className="space-y-2">
      {audit.length === 0 && (
        <p className="text-sm text-[var(--text-muted)]">No changes recorded yet.</p>
      )}
      {audit.map((a) => (
        <div key={a.id} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm">
          <button
            type="button"
            className="flex w-full flex-wrap items-center gap-x-3 text-left"
            onClick={() => setOpen(open === a.id ? null : a.id)}
          >
            <span className="font-mono text-xs">{a.action}</span>
            <span className="text-[var(--text-secondary)]">
              {a.user
                ? `${[a.user.firstName, a.user.lastName].filter(Boolean).join(' ') || a.user.email}`
                : (a.performedBy ?? 'system')}
            </span>
            <span className="ml-auto text-xs text-[var(--text-muted)]">
              {fmtDateTime(a.createdAt)}
            </span>
          </button>
          {open === a.id && (
            <div className="mt-2">
              <JsonBlock value={a.details} maxHeight={260} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
