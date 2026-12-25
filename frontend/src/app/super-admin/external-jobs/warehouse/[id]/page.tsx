'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import DOMPurify from 'isomorphic-dompurify';
import {
  Building2,
  Check,
  EyeOff,
  Lock,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Unlock,
  ShieldCheck,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { useUrlNumber, useUrlParam } from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import { DataTable } from '@/components/ui/data-table';
import type { EditableField, RecordDetail, RecordVersion } from '@/types/external-jobs';
import {
  CountTabs,
  DiffTable,
  ErrorBox,
  Field,
  JsonBlock,
  KV,
  Loading,
  Notice,
  Section,
  StatusBadge,
  T,
  XJ,
  XjPage,
  fmtAgo,
  fmtDate,
  fmtDateTime,
  fmtNum,
  humanise,
  inputCls,
  jobHref,
  useAct,
  useCan,
} from '@/components/super-admin/external-jobs/ui';
import { FieldPolicyEditor } from '@/components/super-admin/external-jobs/PolicyEditor';
import {
  FIELD_SPECS,
  FieldInput,
  fieldText,
  fieldValue,
} from '@/components/super-admin/external-jobs/RecordFields';
import { CompanyPicker } from '@/components/super-admin/external-jobs/RecordsPanel';
import {
  CHANGE_TYPE_LABEL,
  MATCH_TYPE_LABEL,
  SEO_MODE_LABEL,
  STAGED_REASON_LABEL,
} from '@/components/super-admin/external-jobs/labels';
import DatePicker from '@/components/ui/DatePicker';
import Tooltip from '@/components/ui/Tooltip';
import { DescriptionReadingSection } from '@/components/super-admin/external-jobs/DescriptionReading';

const R = ROUTES.SUPER_ADMIN;

type Tab = 'job' | 'edit' | 'versions' | 'decisions' | 'raw';
const TABS: readonly Tab[] = ['job', 'edit', 'versions', 'decisions', 'raw'];

/** One warehouse record: raw item, normalised job, versions, decisions, the live job (free-routes §3.14). */
export default function RecordPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [XJ, 'record', id],
    queryFn: () => xjService.record(id),
  });
  const [tab, setTab] = useUrlParam<Tab>('tab', 'job', TABS);
  const [moving, setMoving] = useState(false);
  const [pinning, setPinning] = useState(false);
  const { act, busy } = useAct();
  const { can } = useCan();

  if (isLoading) {
    return (
      <XjPage title="Record" permission={PERM.EXTERNAL_JOBS_WAREHOUSE_VIEW}>
        <Loading />
      </XjPage>
    );
  }
  if (error || !data) {
    return (
      <XjPage
        title="Record"
        permission={PERM.EXTERNAL_JOBS_WAREHOUSE_VIEW}
        back={{ href: R.XJ_WAREHOUSE, label: 'Warehouse' }}
      >
        <ErrorBox error={error ?? new Error('Record not found')} onRetry={() => refetch()} />
      </XjPage>
    );
  }

  const d: RecordDetail = data;
  const r = d.record;
  const live = r.state === 'ACTIVE' || r.state === 'HIDDEN_TEMP';
  const canPublish = can(PERM.EXTERNAL_JOBS_WAREHOUSE_PUBLISH);
  const decisions = (r.decisions ?? {}) as {
    stagedReason?: string;
    reason?: string;
    scamRules?: Array<{ rule: string; score: number; evidence?: string }>;
    keywordTerms?: string[];
    dedupe?: Array<{ kind: string; key: string; matchType: string; state?: string }>;
    companyReview?: Array<{ id: string; companyName: string; score?: number }>;
    decidedAt?: string;
  };

  async function withNote(
    action: 'hold' | 'reject' | 'close',
    title: string,
    message: string,
    required = false,
  ) {
    const note = await promptDialog({
      title,
      message,
      label: 'Note',
      confirmLabel: humanise(action === 'close' ? 'hide' : action),
      required,
      multiline: true,
    });
    if (note === null) return;
    await act(action, () => xjService.recordAction(id, { action, note: note || undefined }), {
      success: action === 'close' ? 'Hidden' : action === 'hold' ? 'Held' : 'Rejected',
    });
  }

  return (
    <XjPage
      title={
        <span className="flex flex-wrap items-center gap-3">
          {r.displayTitle ?? r.title} <StatusBadge value={r.state} />
        </span>
      }
      description={
        <span>
          {r.company?.companyName ?? r.companyName} ·{' '}
          {r.isRemote ? 'Remote' : (r.locationText ?? '—')} ·{' '}
          <Link href={R.XJ_SOURCE(r.source.id)} className="underline">
            {r.source.displayName}
          </Link>
          {r.board ? ` / ${r.board.displayName ?? r.board.boardKey}` : ''} ·{' '}
          <span className="font-mono">{r.externalId}</span> · version {r.version}
          {/* What the source sent, when the title is shown differently. */}
          {r.displayTitle && r.displayTitle !== r.title && (
            <span className="mt-1 block text-xs">
              Source title: <span className="font-mono">{r.title}</span>
            </span>
          )}
        </span>
      }
      permission={PERM.EXTERNAL_JOBS_WAREHOUSE_VIEW}
      back={{ href: R.XJ_WAREHOUSE, label: 'Warehouse' }}
      actions={
        <>
          {canPublish && (r.state === 'STAGED' || r.state === 'HELD') && (
            <Button
              size="sm"
              leftIcon={<Check className="h-4 w-4" />}
              isLoading={busy === 'publish'}
              onClick={() =>
                act('publish', () => xjService.recordAction(id, { action: 'publish' }), {
                  success: 'Published',
                })
              }
            >
              Publish
            </Button>
          )}
          {canPublish && r.state === 'STAGED' && (
            <Button
              size="sm"
              variant="outline"
              isLoading={busy === 'hold'}
              onClick={() =>
                withNote(
                  'hold',
                  'Hold this record',
                  'It stays out of the site until someone publishes or restores it.',
                )
              }
            >
              Hold
            </Button>
          )}
          {canPublish && !['REJECTED', 'PURGED'].includes(r.state) && !live && (
            <Button
              size="sm"
              variant="outline"
              isLoading={busy === 'reject'}
              onClick={() =>
                withNote(
                  'reject',
                  'Reject this record',
                  'It is never published, and later runs do not bring it back.',
                )
              }
            >
              Reject
            </Button>
          )}
          {canPublish &&
            (r.state === 'HELD' || r.state === 'REJECTED' || r.state === 'SUPPRESSED') && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<RotateCcw className="h-4 w-4" />}
                isLoading={busy === 'restore'}
                onClick={() =>
                  act('restore', () => xjService.recordAction(id, { action: 'restore' }), {
                    success: 'Restored to staged',
                  })
                }
              >
                Restore
              </Button>
            )}
          {can(PERM.EXTERNAL_JOBS_JOBS_HIDE) && live && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<EyeOff className="h-4 w-4" />}
              isLoading={busy === 'close'}
              onClick={() =>
                withNote(
                  'close',
                  'Hide this job',
                  'The job leaves the site and stays hidden: syncs do not bring it back.',
                  true,
                )
              }
            >
              Hide
            </Button>
          )}
          {can(PERM.EXTERNAL_JOBS_JOBS_PIN) &&
            live &&
            (r.pinned ? (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<PinOff className="h-4 w-4" />}
                isLoading={busy === 'unpin'}
                onClick={() =>
                  act('unpin', () => xjService.recordAction(id, { action: 'unpin' }), {
                    success: 'Unpinned',
                  })
                }
              >
                Unpin
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Pin className="h-4 w-4" />}
                onClick={() => setPinning(true)}
              >
                Pin
              </Button>
            ))}
          {can(PERM.EXTERNAL_JOBS_JOBS_RECHECK) && r.jobPostId && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              isLoading={busy === 'recheck'}
              onClick={() =>
                act('recheck', () => xjService.recordAction(id, { action: 'recheck' }), {
                  success: 'Liveness check queued',
                })
              }
            >
              Re-check link
            </Button>
          )}
          {can(PERM.EXTERNAL_JOBS_WAREHOUSE_EDIT) && (
            <>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<ShieldCheck className="h-4 w-4" />}
                isLoading={busy === 'remoderate'}
                onClick={() =>
                  act('remoderate', () => xjService.recordAction(id, { action: 'remoderate' }), {
                    success: 'Queued to run through mapping and moderation again',
                  })
                }
              >
                Re-moderate
              </Button>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Building2 className="h-4 w-4" />}
                onClick={() => setMoving(true)}
              >
                Move company
              </Button>
            </>
          )}
          {can(PERM.EXTERNAL_JOBS_SOURCES_PURGE) && r.state !== 'PURGED' && (
            <Button
              size="sm"
              variant="destructive"
              leftIcon={<Trash2 className="h-4 w-4" />}
              isLoading={busy === 'purge'}
              onClick={() =>
                act('purge', () => xjService.recordAction(id, { action: 'purge' }), {
                  confirm: {
                    title: 'Purge this record',
                    message:
                      'The job is closed and its description dropped. This cannot be undone.',
                    confirmLabel: 'Purge',
                    variant: 'danger',
                  },
                  success: 'Purged',
                })
              }
            >
              Purge
            </Button>
          )}
        </>
      }
    >
      {r.pendingRunId && (
        <Notice tone="warning">
          A suspect run holds changes to this record.{' '}
          <Link href={R.XJ_RUN(r.pendingRunId)} className="font-medium underline">
            Decide on the run
          </Link>
        </Notice>
      )}
      {r.state === 'STAGED' && decisions.stagedReason && (
        <Notice tone="info">
          Staged: {STAGED_REASON_LABEL[decisions.stagedReason] ?? decisions.stagedReason}.
        </Notice>
      )}
      {r.rejectCode && (
        <Notice tone="error">
          Rejected: {r.rejectCode}
          {r.decisionNote ? ` — ${r.decisionNote}` : ''}
        </Notice>
      )}
      {r.hiddenReason && <Notice tone="warning">Hidden: {r.hiddenReason}</Notice>}
      {r.closedAt && (
        <Notice tone="info">
          Closed {fmtDateTime(r.closedAt)}
          {r.closedReason ? ` (${humanise(r.closedReason)})` : ''}.
        </Notice>
      )}

      <CountTabs
        tabs={[
          { key: 'job', label: 'Job' },
          { key: 'edit', label: 'Edit and lock' },
          { key: 'versions', label: 'Versions', count: r.versions.length },
          { key: 'decisions', label: 'Decisions' },
          { key: 'raw', label: 'Raw and normalised' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'job' && <JobTab d={d} />}
      {tab === 'edit' && (
        <EditTab
          d={d}
          canEdit={can(PERM.EXTERNAL_JOBS_WAREHOUSE_EDIT)}
          canLock={can(PERM.EXTERNAL_JOBS_JOBS_OVERRIDE)}
        />
      )}
      {tab === 'versions' && <VersionsTab d={d} />}
      {tab === 'decisions' && (
        <div className="space-y-4">
          <Section title="Moderation">
            <KV
              cols={4}
              items={[
                ['Quality score', String(r.qualityScore)],
                ['Scam score', String(r.scamScore)],
                ['Flags', r.flags.join(', ') || 'None'],
                ['Decided', fmtDateTime(decisions.decidedAt ?? null)],
                ['Reason', decisions.reason ?? '—'],
                ['Keywords', decisions.keywordTerms?.join(', ') || '—'],
                [
                  'Liveness',
                  `${humanise(r.livenessStatus)}${r.lastLivenessAt ? ` (${fmtAgo(r.lastLivenessAt)})` : ''}`,
                ],
                ['Missing from runs', fmtNum(r.missingRuns)],
              ]}
            />
            {decisions.scamRules && decisions.scamRules.length > 0 && (
              <div className="mt-4">
                <DataTable
                  id="xj-record-scam-rules"
                  data={decisions.scamRules}
                  rowKey={(_h, i) => String(i)}
                  exportCsv="scam-rules"
                  search={false}
                  tableClassName={T.table}
                  headClassName={T.head}
                  rowClassName={T.row}
                  columns={[
                    {
                      id: 'rule',
                      header: 'Scam rule',
                      value: (h) => h.rule,
                      headerClassName: T.th,
                      cellClassName: `${T.td} font-mono text-xs`,
                      cell: (h) => h.rule,
                    },
                    {
                      id: 'score',
                      header: 'Score',
                      type: 'number',
                      value: (h) => h.score,
                      headerClassName: T.th,
                      cellClassName: T.td,
                      cell: (h) => h.score,
                    },
                    {
                      id: 'evidence',
                      header: 'Evidence',
                      value: (h) => h.evidence,
                      headerClassName: T.th,
                      cellClassName: `${T.td} text-xs`,
                      cell: (h) => h.evidence ?? '—',
                    },
                  ]}
                />
              </div>
            )}
          </Section>
          <Section title="Deduplication">
            {r.cluster ? (
              <p className="mb-3 text-sm">
                In a {MATCH_TYPE_LABEL[r.cluster.matchType]} cluster ({r.cluster.confidence}%
                confidence, {humanise(r.cluster.status)}).{' '}
                <Link href={R.XJ_DUPLICATE(r.cluster.id)} className="text-primary underline">
                  Open the cluster
                </Link>
              </p>
            ) : (
              <p className="mb-3 text-sm text-[var(--text-muted)]">Not in a duplicate cluster.</p>
            )}
            {d.duplicateOf && (
              <p className="mb-3 text-sm">
                A duplicate of the {d.duplicateOf.origin === 'NATIVE' ? 'native' : 'external'} job{' '}
                <a
                  href={jobHref(d.duplicateOf.slug, d.duplicateOf.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline"
                >
                  {d.duplicateOf.title}
                </a>
                .
              </p>
            )}
            {d.clusterMembers.length > 0 && (
              <ul className="space-y-1 text-sm">
                {d.clusterMembers.map((m) => (
                  <li key={m.id} className="flex items-center gap-2">
                    <StatusBadge value={m.state} />
                    <Tooltip
                      content={m.displayTitle && m.displayTitle !== m.title ? m.title : undefined}
                      inline
                    >
                      <Link
                        href={R.XJ_RECORD(m.id)}
                        className={m.id === r.id ? 'font-semibold' : 'hover:underline'}
                      >
                        {m.displayTitle ?? m.title}
                      </Link>
                    </Tooltip>
                    <span className="text-xs text-[var(--text-muted)]">{m.source.key}</span>
                  </li>
                ))}
              </ul>
            )}
            {decisions.dedupe && decisions.dedupe.length > 0 && (
              <div className="mt-3">
                <JsonBlock value={decisions.dedupe} maxHeight={200} />
              </div>
            )}
          </Section>
          {decisions.companyReview && decisions.companyReview.length > 0 && (
            <Section title="Company candidates" description="Resolve on the Review page.">
              <JsonBlock value={decisions.companyReview} maxHeight={220} />
            </Section>
          )}
        </div>
      )}
      {tab === 'raw' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Section
            title="Raw item"
            description={
              r.rawDroppedAt
                ? `Dropped ${fmtDate(r.rawDroppedAt)} (retention).`
                : 'As fetched, with the fields the connector read.'
            }
          >
            <JsonBlock value={r.rawPayload} maxHeight={640} />
          </Section>
          <Section title="Normalised job">
            <JsonBlock value={r.normalised} maxHeight={640} />
          </Section>
        </div>
      )}

      {moving && (
        <MoveModal
          onClose={() => setMoving(false)}
          busy={busy === 'move'}
          onApply={async (companyId) => {
            const done = await act(
              'move',
              () => xjService.recordAction(id, { action: 'move-company', companyId }),
              { success: 'Moved' },
            );
            if (done) setMoving(false);
          }}
        />
      )}
      {pinning && (
        <PinRecordModal
          onClose={() => setPinning(false)}
          busy={busy === 'pin'}
          onApply={async (weight, until) => {
            const done = await act(
              'pin',
              () => xjService.recordAction(id, { action: 'pin', weight, until }),
              { success: 'Pinned' },
            );
            if (done) setPinning(false);
          }}
        />
      )}
    </XjPage>
  );
}

function JobTab({ d }: { d: RecordDetail }) {
  const r = d.record;
  const j = r.jobPost;
  const p = d.preview as Record<string, unknown> | null;
  return (
    <div className="space-y-4">
      <Section title="The live job" description={j ? undefined : 'Not published.'}>
        {j ? (
          <KV
            cols={4}
            items={[
              [
                'Page',
                <a
                  key="p"
                  href={jobHref(j.slug, j.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline"
                >
                  Open the job
                </a>,
              ],
              ['Status', <StatusBadge key="s" value={j.status} />],
              ['SEO', SEO_MODE_LABEL[j.seoMode]],
              ['Published', fmtDateTime(j.publishedAt)],
              ['Visits', fmtNum(j.views)],
              ['Apply clicks', fmtNum(j._count.outboundClicks)],
              ['Saves', fmtNum(j._count.savedBy)],
              ['Shares', fmtNum(j._count.shares ?? 0)],
              [
                'Reports',
                j._count.reports > 0 ? (
                  <Link
                    key="r"
                    href={`${R.XJ_REPORTS}?jobPostId=${j.id}`}
                    className="hover:underline"
                  >
                    {fmtNum(j._count.reports)}
                  </Link>
                ) : (
                  '0'
                ),
              ],
              ['Posted at the source', fmtDate(j.sourcePostedAt)],
              ['Expires', fmtDate(j.expiresAt)],
              [
                'Apply URL',
                j.externalApplyUrl ? (
                  <span key="a" className="font-mono text-xs break-all">
                    {j.externalApplyUrl}
                  </span>
                ) : (
                  '—'
                ),
              ],
              [
                'Closed',
                j.closedAt
                  ? `${fmtDateTime(j.closedAt)}${j.closedReason ? ` (${j.closedReason})` : ''}`
                  : '—',
              ],
            ]}
          />
        ) : (
          <p className="text-sm text-[var(--text-muted)]">This record has no job on the site.</p>
        )}
      </Section>
      <Section
        title="What the post shows"
        description="The normalised job with this record's edits and the field publish policy applied."
      >
        {p ? (
          <div className="space-y-3">
            <KV
              cols={4}
              items={[
                ['Title', String(p.title ?? '—')],
                ['Location', String(p.location ?? '—')],
                ['Job type', String(p.type ?? '—')],
                ['Work mode', String(p.workMode ?? '—')],
                [
                  'Salary',
                  p.salaryMin || p.salaryMax
                    ? `${p.salaryMin ?? '?'}–${p.salaryMax ?? '?'} ${p.currency ?? ''} (${p.salaryType ?? ''})`
                    : 'Not shown',
                ],
                [
                  'Experience',
                  p.experienceKnown
                    ? `${p.experienceMin ?? 0}–${p.experienceMax ?? '?'} years`
                    : 'Not shown',
                ],
                ['Category', String(p.functionalArea ?? '—')],
                [
                  'Skills',
                  Array.isArray(p.skillsRequired) && p.skillsRequired.length
                    ? (p.skillsRequired as string[]).join(', ')
                    : '—',
                ],
              ]}
            />
            <div
              className="prose prose-sm max-w-none rounded-lg border border-[var(--border)] p-4"
              dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(String(p.description ?? '')) }}
            />
          </div>
        ) : (
          <p className="text-sm text-[var(--text-muted)]">
            No normalised job (the raw item could not be read).
          </p>
        )}
      </Section>
      <DescriptionReadingSection d={d} />
      <Section title="Record">
        <KV
          cols={4}
          items={[
            ['First seen', fmtDateTime(r.firstSeenAt)],
            ['Last seen', fmtDateTime(r.lastSeenAt)],
            ['Last changed', fmtDateTime(r.lastChangedAt)],
            ['Change', CHANGE_TYPE_LABEL[r.changeType]],
            ['Posted at the source', fmtDate(r.sourcePostedAt)],
            ['Source expiry', fmtDate(r.sourceExpiresAt)],
            ['Time-to-live ends', fmtDate(r.ttlExpiresAt)],
            ['Reopened', `${fmtNum(r.reopenCount)} time(s)`],
            [
              'Source URL',
              <span key="s" className="font-mono text-xs break-all">
                {r.sourceUrl}
              </span>,
            ],
            ['Apply host', r.applyHost],
            [
              'Pinned',
              r.pinned
                ? `Yes${r.pinWeight ? `, weight ${r.pinWeight}` : ''}${r.pinExpiresAt ? ` until ${fmtDate(r.pinExpiresAt)}` : ''}`
                : 'No',
            ],
            ['Locked fields', r.lockedFields.join(', ') || 'None'],
          ]}
        />
      </Section>
    </div>
  );
}

function EditTab({ d, canEdit, canLock }: { d: RecordDetail; canEdit: boolean; canLock: boolean }) {
  const r = d.record;
  const { act, busy } = useAct();
  // Keyed on the query's data (a stable object until it refetches).
  const initial = useMemo(() => {
    const preview = (d.preview ?? {}) as Record<string, unknown>;
    const normalised = (d.record.normalised ?? {}) as Record<string, unknown>;
    const values = d.overrides.values ?? {};
    const out: Partial<Record<EditableField, string>> = {};
    for (const f of d.editableFields) {
      const v =
        f in values
          ? values[f]
          : f === 'description'
            ? (normalised.descriptionHtml ?? preview.description)
            : preview[f];
      out[f] = fieldText(f, v);
    }
    return out;
  }, [d]);
  const [texts, setTexts] = useState(initial);
  const [base, setBase] = useState(initial);
  if (base !== initial) {
    setBase(initial);
    setTexts(initial);
  }
  const changed = d.editableFields.filter((f) => (texts[f] ?? '') !== (initial[f] ?? ''));
  const [lockSel, setLockSel] = useState<string[]>([]);

  async function save() {
    const patch: Partial<Record<EditableField, unknown>> = {};
    for (const f of changed) {
      const v = fieldValue(f, texts[f] ?? '');
      if (v !== undefined) patch[f] = v;
    }
    await act('edit', () => xjService.editRecord(r.id, { values: patch }), {
      success: `${Object.keys(patch).length} field(s) saved and locked`,
    });
  }

  return (
    <div className="space-y-4">
      <Section
        title="Edit"
        description="An edited field is locked: syncs never overwrite it. Edits reach the live job at once."
        actions={
          canEdit ? (
            <Button
              size="sm"
              leftIcon={<Save className="h-4 w-4" />}
              disabled={!changed.length}
              isLoading={busy === 'edit'}
              onClick={save}
            >
              Save {changed.length ? `${changed.length} field(s)` : ''}
            </Button>
          ) : null
        }
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {d.editableFields
            .filter((f) => FIELD_SPECS[f])
            .map((f) => (
              <Field
                key={f}
                label={
                  <span className="flex items-center gap-1">
                    {FIELD_SPECS[f].label}
                    {r.lockedFields.includes(f) && (
                      <Lock className="h-3 w-3 text-[var(--text-muted)]" aria-label="Locked" />
                    )}
                  </span>
                }
                className={
                  FIELD_SPECS[f].kind === 'longtext' || FIELD_SPECS[f].kind === 'enumlist'
                    ? 'md:col-span-2 lg:col-span-3'
                    : undefined
                }
              >
                <FieldInput
                  field={f}
                  text={texts[f] ?? ''}
                  disabled={!canEdit}
                  onChange={(t) => setTexts((x) => ({ ...x, [f]: t }))}
                />
              </Field>
            ))}
        </div>
      </Section>

      <Section
        title="Lock and unlock"
        description="A locked field keeps its value however the source changes it. Unlock to follow the source again."
      >
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[min(280px,100%)] flex-1">
            <Select
              multiple
              value={lockSel}
              onChange={setLockSel}
              options={d.editableFields.map((f) => ({
                value: f,
                label: `${FIELD_SPECS[f].label}${r.lockedFields.includes(f) ? ' (locked)' : ''}`,
              }))}
              placeholder="Choose fields"
              disabled={!canLock}
            />
          </div>
          {canLock && (
            <>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Lock className="h-4 w-4" />}
                disabled={!lockSel.length}
                isLoading={busy === 'lock'}
                onClick={async () => {
                  const done = await act(
                    'lock',
                    () => xjService.recordAction(r.id, { action: 'lock', fields: lockSel }),
                    { success: 'Locked' },
                  );
                  if (done) setLockSel([]);
                }}
              >
                Lock
              </Button>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Unlock className="h-4 w-4" />}
                disabled={!lockSel.length}
                isLoading={busy === 'unlock'}
                onClick={async () => {
                  const done = await act(
                    'unlock',
                    () => xjService.recordAction(r.id, { action: 'unlock', fields: lockSel }),
                    { success: 'Unlocked' },
                  );
                  if (done) setLockSel([]);
                }}
              >
                Unlock
              </Button>
            </>
          )}
        </div>
      </Section>

      <Section
        title="Fields in this post"
        description="Overrides the source's field publish policy for this record only, within its licence."
      >
        <FieldPolicyEditor
          value={d.overrides.fields}
          effective={d.effectiveFields}
          disabled={!canEdit}
          saving={busy === 'fields'}
          saveLabel="Save for this record"
          onSave={(fields) =>
            act('fields', () => xjService.editRecord(r.id, { fields }), {
              success: 'Saved for this record',
            })
          }
        />
      </Section>
    </div>
  );
}

function VersionsTab({ d }: { d: RecordDetail }) {
  // Kept in the address, so a reload stays on the same page of versions
  const [page, setPage] = useUrlNumber('versions.page', 1);
  const more = useQuery({
    queryKey: [XJ, 'record-versions', d.record.id, page],
    queryFn: () => xjService.recordVersions(d.record.id, { page, limit: 100 }),
    enabled: page > 1,
  });
  const versions: RecordVersion[] = page > 1 ? (more.data?.items ?? []) : d.record.versions;
  return (
    <div className="space-y-3">
      {d.record.changes.length > 0 && (
        <Section title="Automatic changes to the live job" bodyClassName="p-0">
          <ul className="divide-y divide-[var(--border)] text-sm">
            {d.record.changes.map((c) => (
              <li key={c.id} className="px-4 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={c.status} />
                  <span>{c.kinds.map(humanise).join(', ')}</span>
                  <span className="ml-auto text-xs text-[var(--text-muted)]">
                    {fmtDateTime(c.createdAt)}
                  </span>
                </div>
                <div className="mt-1">
                  <DiffTable diff={c.changes} />
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {versions.map((v) => (
        <div key={v.id} className="rounded-xl border border-[var(--border)] bg-white p-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">Version {v.version}</span>
            <span className="text-[var(--text-secondary)]">{CHANGE_TYPE_LABEL[v.changeType]}</span>
            {v.action !== 'NONE' && (
              <StatusBadge
                value={v.action === 'PUBLISHED' ? 'ACTIVE' : v.action}
                label={humanise(v.action)}
              />
            )}
            {v.runId && (
              <Link href={R.XJ_RUN(v.runId)} className="text-primary text-xs hover:underline">
                Run
              </Link>
            )}
            {v.actorId && <span className="text-xs text-[var(--text-muted)]">by a person</span>}
            <span className="ml-auto text-xs text-[var(--text-muted)]">
              {fmtDateTime(v.createdAt)}
            </span>
          </div>
          {v.note && <p className="mt-1 text-sm text-[var(--text-secondary)]">{v.note}</p>}
          {v.diff && Object.keys(v.diff).length > 0 && (
            <div className="mt-2">
              <DiffTable diff={v.diff} />
            </div>
          )}
        </div>
      ))}
      {(d.record.versions.length >= 100 || page > 1) && (
        <div className="flex justify-center gap-2">
          {page > 1 && (
            <Button size="sm" variant="outline" onClick={() => setPage((p) => p - 1)}>
              Newer
            </Button>
          )}
          {(page === 1 ? d.record.versions.length >= 100 : (more.data?.pages ?? 1) > page) && (
            <Button size="sm" variant="outline" onClick={() => setPage((p) => p + 1)}>
              Older
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function MoveModal({
  onClose,
  onApply,
  busy,
}: {
  onClose: () => void;
  onApply: (companyId: string) => void;
  busy: boolean;
}) {
  const [companyId, setCompanyId] = useState('');
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Move to a company"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy}
            disabled={!/^[0-9a-f-]{36}$/i.test(companyId)}
            onClick={() => onApply(companyId)}
          >
            Move
          </Button>
        </div>
      }
    >
      <CompanyPicker value={companyId} onChange={setCompanyId} />
    </Modal>
  );
}

function PinRecordModal({
  onClose,
  onApply,
  busy,
}: {
  onClose: () => void;
  onApply: (weight?: number, until?: string) => void;
  busy: boolean;
}) {
  const [weight, setWeight] = useState('');
  const [until, setUntil] = useState('');
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Pin this job"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy}
            onClick={() =>
              onApply(
                weight ? Number(weight) : undefined,
                until ? new Date(`${until}T23:59:59+05:30`).toISOString() : undefined,
              )
            }
          >
            Pin
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          A pinned job is never trimmed by a cap and ranks with the weight below.
        </p>
        <Field label="Search weight (0.1–5)" hint="Empty: the source's weight.">
          <input
            type="number"
            min={0.1}
            max={5}
            step={0.1}
            className={inputCls}
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
          />
        </Field>
        <Field label="Pinned until" hint="Empty: until unpinned.">
          <DatePicker
            value={until}
            onChange={setUntil}
            clearable
            ariaLabel="Pinned until"
            placeholder="Until unpinned"
            inputSize="sm"
            className="h-9"
          />
        </Field>
      </div>
    </Modal>
  );
}
