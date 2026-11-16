'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useUrlNumber, useUrlParam, useUrlSearch, useUrlServerSort } from '@/hooks/use-url-state';
import { useQuery } from '@tanstack/react-query';
import { FlaskConical, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import {
  EDUCATION_LEVEL_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  FUNCTIONAL_AREA_LABELS,
  JOB_TYPE_LABELS,
  WORK_MODE_LABELS,
} from '@/constants/enums';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type {
  BlocklistInput,
  BlocklistType,
  MappingField,
  MappingRule,
  MappingRuleInput,
  MappingTarget,
  MatchMode,
  RuleField,
  RuleTestResult,
  UnmappedValue,
} from '@/types/external-jobs';
import { RULE_FIELD_FOR_UNMAPPED } from '@/types/external-jobs';
import {
  CountTabs,
  Field,
  FilterSelect,
  Notice,
  Pager,
  SearchBox,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtDate,
  fmtNum,
  inputCls,
  textareaCls,
  useAct,
  useCan,
  useSourceOptions,
} from '@/components/super-admin/external-jobs/ui';
import {
  BLOCKLIST_TYPE_LABEL,
  MAPPING_FIELD_LABEL,
} from '@/components/super-admin/external-jobs/labels';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import DatePicker from '@/components/ui/DatePicker';
import Tooltip from '@/components/ui/Tooltip';

type Tab = 'mapping' | 'unmapped' | 'blocklist';
const TABS: readonly Tab[] = ['mapping', 'unmapped', 'blocklist'];

const RULE_FIELDS: Array<{ value: RuleField; label: string }> = [
  { value: 'functionalArea', label: 'Functional area' },
  { value: 'jobType', label: 'Job type' },
  { value: 'workMode', label: 'Work mode' },
  { value: 'experienceLevel', label: 'Experience level' },
  { value: 'education', label: 'Education' },
  { value: 'location', label: 'Location' },
];

/** The value a rule on each field sets (the pipeline's vocabulary). */
const TARGET_OPTIONS: Partial<Record<RuleField, { key: string; labels: Record<string, string> }>> =
  {
    functionalArea: { key: 'functionalArea', labels: FUNCTIONAL_AREA_LABELS },
    jobType: { key: 'jobType', labels: JOB_TYPE_LABELS },
    workMode: { key: 'workMode', labels: WORK_MODE_LABELS },
    experienceLevel: { key: 'experienceLevel', labels: EXPERIENCE_LEVEL_LABELS },
    education: { key: 'education', labels: EDUCATION_LEVEL_LABELS },
  };

function targetText(field: string, target: MappingTarget): string {
  const spec = TARGET_OPTIONS[field as RuleField];
  if (spec) {
    const v = String(target[spec.key] ?? '');
    const extra =
      field === 'functionalArea'
        ? [target.department, target.roleCategory].filter(Boolean).join(' / ')
        : '';
    return `${spec.labels[v] ?? v}${extra ? ` (${extra})` : ''}`;
  }
  if (field === 'location') return [target.city, target.state].filter(Boolean).join(', ');
  return JSON.stringify(target);
}

/** Mapping rules, unmapped values and blocklists (master §9.5–§9.6). */
export default function RulesPage() {
  const params = useSearchParams();
  const [tab, setTab] = useUrlParam<Tab>('tab', 'mapping', TABS);
  const prefillField = params.get('field') as MappingField | null;
  const prefill =
    prefillField && params.get('pattern')
      ? {
          field: RULE_FIELD_FOR_UNMAPPED[prefillField] ?? (prefillField as RuleField),
          pattern: params.get('pattern') ?? '',
          unmappedKey: prefillField,
        }
      : null;
  return (
    <XjPage
      title="Rules"
      description="Mapping rules turn a source's words into Hire Adda's categories, job types and places; blocklists keep employers, hosts and keywords out entirely."
      permission={PERM.EXTERNAL_JOBS_RULES_VIEW}
    >
      <CountTabs
        tabs={[
          { key: 'mapping', label: 'Mapping rules' },
          { key: 'unmapped', label: 'Unmapped values' },
          { key: 'blocklist', label: 'Blocklists' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'mapping' && <MappingTab prefill={prefill} />}
      {tab === 'unmapped' && <UnmappedTab />}
      {tab === 'blocklist' && <BlocklistTab />}
    </XjPage>
  );
}

// ── Mapping ──────────────────────────────────────────────────────────────

interface Prefill {
  field: RuleField;
  pattern: string;
  unmappedKey?: MappingField;
}

function MappingTab({ prefill }: { prefill: Prefill | null }) {
  // Kept in the address under "mapping." (each tab has its own), so a reload
  // or coming back finds the list as it was left
  const [field, setField] = useUrlParam('mapping.field', '', [
    '',
    ...RULE_FIELDS.map((f) => f.value),
  ]);
  const [scope, setScope] = useUrlParam('mapping.scope', '', ['', 'global', 'source']);
  const [sourceId, setSourceId] = useUrlParam('mapping.source', '');
  const [enabled, setEnabled] = useUrlParam('mapping.enabled', '', ['', 'yes', 'no']);
  const [q, setQ, query] = useUrlSearch('mapping.q', { delay: 350 });
  const [page, setPage] = useUrlNumber('mapping.page', 1);
  const [sort, setSort] = useUrlServerSort('mapping.sort');
  const [editing, setEditing] = useState<MappingRule | 'new' | null>(prefill ? 'new' : null);
  const sourceOptions = useSourceOptions();
  const { act, busy } = useAct();
  const { can } = useCan();
  const canEdit = can(PERM.EXTERNAL_JOBS_RULES_EDIT);
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'rules', field, scope, sourceId, enabled, query, page, sort],
    queryFn: () =>
      xjService.rules({
        field: (field || undefined) as MappingField | undefined,
        scope: (scope || undefined) as 'global' | 'source' | undefined,
        sourceId: sourceId || undefined,
        enabled: (enabled || undefined) as 'yes' | 'no' | undefined,
        q: query || undefined,
        page,
        limit: 100,
        ...sortParams(sort),
      }),
  });
  const rows = data?.items ?? [];
  const reset = () => setPage(1);
  const columns: DataTableColumn<MappingRule>[] = [
    {
      id: 'field',
      header: 'Field',
      type: 'enum',
      sortKey: 'field',
      value: (r) => MAPPING_FIELD_LABEL[r.field] ?? r.field,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => MAPPING_FIELD_LABEL[r.field] ?? r.field,
    },
    {
      id: 'match',
      header: 'Match',
      sortKey: 'match',
      value: (r) => r.pattern,
      searchText: (r) => r.description,
      exportValue: (r) => `${r.matchType.toLowerCase()} ${r.pattern}`,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <span className="text-xs text-[var(--text-muted)]">{r.matchType.toLowerCase()}</span>{' '}
          <span className="font-mono text-xs break-all">{r.pattern}</span>
          {r.description && (
            <div className="text-xs text-[var(--text-secondary)]">{r.description}</div>
          )}
        </>
      ),
    },
    {
      id: 'sets',
      header: 'Sets',
      value: (r) => targetText(r.field, r.target),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => targetText(r.field, r.target),
    },
    {
      id: 'scope',
      header: 'Scope',
      sortKey: 'scope',
      value: (r) => (r.source ? r.source.displayName : 'Global'),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          {r.source ? r.source.displayName : 'Global'}
          {r.seeded && <div className="text-xs text-[var(--text-muted)]">Seeded</div>}
        </>
      ),
    },
    {
      id: 'priority',
      header: 'Priority',
      type: 'number',
      sortKey: 'priority',
      sortDescFirst: false,
      value: (r) => r.priority,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => r.priority,
    },
    {
      id: 'hits',
      header: 'Hits',
      type: 'number',
      sortKey: 'hits',
      value: (r) => r.hits,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => fmtNum(r.hits),
    },
    {
      id: 'enabled',
      header: 'On',
      label: 'Enabled',
      type: 'boolean',
      sortKey: 'enabled',
      value: (r) => r.enabled,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) =>
        canEdit ? (
          <input
            type="checkbox"
            aria-label={r.enabled ? 'Disable' : 'Enable'}
            checked={r.enabled}
            disabled={busy === `toggle-${r.id}`}
            onChange={(e) =>
              act(`toggle-${r.id}`, () => xjService.updateRule(r.id, { enabled: e.target.checked }))
            }
            className="accent-primary h-4 w-4"
          />
        ) : r.enabled ? (
          'Yes'
        ) : (
          'No'
        ),
    },
    {
      id: 'actions',
      header: '',
      label: 'Actions',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right whitespace-nowrap`,
      cell: (r) =>
        canEdit && (
          <div className="flex justify-end gap-1">
            <Tooltip content="Edit" inline>
              <button
                type="button"
                aria-label="Edit"
                className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
                onClick={() => setEditing(r)}
              >
                <Pencil className="h-4 w-4" />
              </button>
            </Tooltip>
            <Tooltip content="Delete" inline>
              <button
                type="button"
                aria-label="Delete"
                className="rounded p-1.5 text-red-600 hover:bg-[var(--bg-tertiary)]"
                disabled={busy === `del-${r.id}`}
                onClick={() =>
                  act(`del-${r.id}`, () => xjService.deleteRule(r.id), {
                    confirm: {
                      title: 'Delete this rule',
                      message:
                        'Records it mapped keep their values until they are processed again.',
                      confirmLabel: 'Delete',
                      variant: 'danger',
                    },
                    success: 'Deleted',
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
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            reset();
          }}
          placeholder="Pattern or description…"
          className="w-56"
        />
        <FilterSelect
          value={field}
          onChange={(v) => {
            setField(v);
            reset();
          }}
          options={RULE_FIELDS}
          placeholder="All fields"
          className="w-44"
        />
        <FilterSelect
          value={scope}
          onChange={(v) => {
            setScope(v);
            reset();
          }}
          options={[
            { value: 'global', label: 'Global rules' },
            { value: 'source', label: 'Source rules' },
          ]}
          placeholder="Any scope"
          className="w-40"
        />
        <FilterSelect
          value={sourceId}
          onChange={(v) => {
            setSourceId(v);
            reset();
          }}
          options={sourceOptions}
          placeholder="Any source"
          className="w-56"
        />
        <FilterSelect
          value={enabled}
          onChange={(v) => {
            setEnabled(v);
            reset();
          }}
          options={[
            { value: 'yes', label: 'Enabled' },
            { value: 'no', label: 'Disabled' },
          ]}
          placeholder="On or off"
          className="w-36"
        />
        {canEdit && (
          <Button
            size="sm"
            className="ml-auto"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setEditing('new')}
          >
            Add rule
          </Button>
        )}
      </div>
      <p className="text-xs text-[var(--text-muted)]">
        Rules run in priority order (lower first; a source&apos;s own rule before a global one at
        the same priority). The first match per field wins. Hits count how often each rule matched.
      </p>
      <DataTable
        id="xj-mapping-rules"
        mode="server"
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        serverSort={{
          value: sort,
          onChange: (next) => {
            setSort(next);
            setPage(1);
          },
        }}
        exportCsv="mapping-rules"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[1000px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No rules match."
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
      {editing && (
        <RuleModal
          rule={editing === 'new' ? null : editing}
          prefill={editing === 'new' ? prefill : null}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function RuleModal({
  rule,
  prefill,
  onClose,
}: {
  rule: MappingRule | null;
  prefill: Prefill | null;
  onClose: () => void;
}) {
  const { act, busy } = useAct();
  const sourceOptions = useSourceOptions();
  const [field, setField] = useState<RuleField>(
    (rule?.field as RuleField) ?? prefill?.field ?? 'functionalArea',
  );
  const [matchType, setMatchType] = useState<MatchMode>(rule?.matchType ?? 'EXACT');
  const [pattern, setPattern] = useState(rule?.pattern ?? prefill?.pattern ?? '');
  const [target, setTarget] = useState<MappingTarget>(rule?.target ?? {});
  const [priority, setPriority] = useState(String(rule?.priority ?? 100));
  const [enabled, setEnabled] = useState(rule?.enabled ?? true);
  const [description, setDescription] = useState(rule?.description ?? '');
  const [sourceId, setSourceId] = useState(rule?.sourceId ?? '');
  const [testValues, setTestValues] = useState(prefill?.pattern ?? '');
  const [result, setResult] = useState<RuleTestResult | null>(null);
  const [saved, setSaved] = useState(false);

  const spec = TARGET_OPTIONS[field];
  const targetOk =
    field === 'location' ? Boolean(target.city || target.state) : Boolean(spec && target[spec.key]);
  const base = { sourceId: sourceId || null, field, matchType, pattern: pattern.trim(), target };

  async function test() {
    const values = testValues
      .split('\n')
      .map((v) => v.trim())
      .filter(Boolean);
    const res = await act(
      'test',
      () => xjService.testRule(base, values.length ? values : undefined),
      { refresh: false },
    );
    if (res) setResult(res);
  }

  async function save() {
    const body: MappingRuleInput = {
      ...base,
      priority: Number(priority) || 100,
      enabled,
      description: description.trim() || undefined,
    };
    const res = await act(
      'save',
      () => (rule ? xjService.updateRule(rule.id, body) : xjService.createRule(body)),
      { success: rule ? 'Rule saved' : 'Rule added' },
    );
    if (res) {
      if (prefill?.unmappedKey && !rule) setSaved(true);
      else onClose();
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="xl"
      title={rule ? 'Edit mapping rule' : 'Add a mapping rule'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {saved ? 'Close' : 'Cancel'}
          </Button>
          <Button
            variant="outline"
            leftIcon={<FlaskConical className="h-4 w-4" />}
            disabled={!pattern.trim() || !targetOk}
            isLoading={busy === 'test'}
            onClick={test}
          >
            Test
          </Button>
          {!saved && (
            <Button
              disabled={!pattern.trim() || !targetOk}
              isLoading={busy === 'save'}
              onClick={save}
            >
              Save rule
            </Button>
          )}
        </div>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Field">
          <Select
            value={field}
            onChange={(v) => {
              setField(v as RuleField);
              // A new field takes a different target: start it empty.
              setTarget({});
              setResult(null);
            }}
            options={RULE_FIELDS}
            disabled={Boolean(rule)}
          />
        </Field>
        <Field
          label="Scope"
          hint="A source's own rule wins over a global one at the same priority."
        >
          <Select
            value={sourceId}
            onChange={setSourceId}
            options={[{ value: '', label: 'Global (every source)' }, ...sourceOptions]}
            searchable
          />
        </Field>
        <Field label="Match">
          <Select
            value={matchType}
            onChange={(v) => setMatchType(v as MatchMode)}
            options={[
              { value: 'EXACT', label: 'Exactly (ignoring case and punctuation)' },
              { value: 'CONTAINS', label: 'Contains' },
              { value: 'REGEX', label: 'Regular expression' },
            ]}
          />
        </Field>
        <Field label="Pattern">
          <input
            className={`${inputCls} font-mono`}
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
          />
        </Field>
        {spec ? (
          <Field label={`Sets ${MAPPING_FIELD_LABEL[field].toLowerCase()} to`}>
            <Select
              value={String(target[spec.key] ?? '')}
              onChange={(v) => setTarget((t) => ({ ...t, [spec.key]: v }))}
              options={Object.entries(spec.labels).map(([value, label]) => ({ value, label }))}
              placeholder="Choose"
              searchable
            />
          </Field>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Field label="City">
              <input
                className={inputCls}
                value={String(target.city ?? '')}
                onChange={(e) => setTarget((t) => ({ ...t, city: e.target.value }))}
              />
            </Field>
            <Field label="State">
              <input
                className={inputCls}
                value={String(target.state ?? '')}
                onChange={(e) => setTarget((t) => ({ ...t, state: e.target.value }))}
              />
            </Field>
          </div>
        )}
        {field === 'functionalArea' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Department (optional)">
              <input
                className={inputCls}
                value={String(target.department ?? '')}
                onChange={(e) => setTarget((t) => ({ ...t, department: e.target.value }))}
              />
            </Field>
            <Field label="Role category (optional)">
              <input
                className={inputCls}
                value={String(target.roleCategory ?? '')}
                onChange={(e) => setTarget((t) => ({ ...t, roleCategory: e.target.value }))}
              />
            </Field>
          </div>
        )}
        <Field label="Priority" hint="Lower runs first.">
          <input
            type="number"
            min={0}
            max={10000}
            className={inputCls}
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          />
        </Field>
        <Field label="Description">
          <input
            className={inputCls}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="accent-primary h-4 w-4"
          />
          Enabled
        </label>
        <Field label="Try it on values (one per line)" className="md:col-span-2">
          <textarea
            rows={3}
            className={`${textareaCls} font-mono text-xs`}
            value={testValues}
            onChange={(e) => setTestValues(e.target.value)}
          />
        </Field>
      </div>
      {result && (
        <div className="mt-4 space-y-3">
          {result.typed.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {result.typed.map((t, i) => (
                <span
                  key={i}
                  className={`rounded-full px-2 py-0.5 ${t.matched ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}
                >
                  {t.value}: {t.matched ? 'matches' : 'no match'}
                </span>
              ))}
            </div>
          )}
          <Notice tone="info">
            Among the values no rule covers yet, it would map {fmtNum(result.wouldMap.length)}{' '}
            value(s) on {fmtNum(result.wouldMapRecords)} record(s).
          </Notice>
          {result.wouldMap.length > 0 && (
            <ul className="max-h-40 overflow-auto text-xs">
              {result.wouldMap.map((u) => (
                <li key={u.value}>
                  <span className="font-mono">{u.value}</span> — {fmtNum(u.count)} record(s) (
                  {u.sources.join(', ')})
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {saved && prefill?.unmappedKey && (
        <ReprocessPrompt field={prefill.unmappedKey} value={prefill.pattern} onDone={onClose} />
      )}
    </Modal>
  );
}

/** After writing a rule for an unmapped value: process the records carrying it again. */
function ReprocessPrompt({
  field,
  value,
  onDone,
}: {
  field: MappingField;
  value: string;
  onDone: () => void;
}) {
  const { act, busy } = useAct();
  return (
    <div className="mt-4">
      <Notice tone="success">
        Rule saved. The records already carrying “{value}” keep their old values until they are
        processed again.
        <div className="mt-2">
          <Button
            size="sm"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            isLoading={busy === 'reprocess'}
            onClick={async () => {
              const res = await act('reprocess', () => xjService.reprocessUnmapped(field, value), {
                success: (r) =>
                  r.total
                    ? `${fmtNum(r.total)} record(s) queued to process again`
                    : 'No records carry that value now',
              });
              if (res) onDone();
            }}
          >
            Process them again
          </Button>
        </div>
      </Notice>
    </div>
  );
}

// ── Unmapped ─────────────────────────────────────────────────────────────

function UnmappedTab() {
  const [field, setField] = useUrlParam('unmapped.field', '', [
    '',
    'category',
    'jobType',
    'workMode',
    'experienceLevel',
  ]);
  const [sourceId, setSourceId] = useUrlParam('unmapped.source', '');
  const [days, setDays] = useUrlParam('unmapped.days', '14', ['7', '14', '30', '60']);
  const [writing, setWriting] = useState<UnmappedValue | null>(null);
  const sourceOptions = useSourceOptions();
  const { act, busy } = useAct();
  const { can } = useCan();
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'rules-unmapped', field, sourceId, days],
    queryFn: () =>
      xjService.unmapped({
        field: field || undefined,
        sourceId: sourceId || undefined,
        days: Number(days),
      }),
  });
  const rows = data ?? [];
  const fieldName = (u: UnmappedValue) =>
    u.field === 'category' ? 'Category' : (MAPPING_FIELD_LABEL[u.field as MappingField] ?? u.field);
  const unmappedColumns: DataTableColumn<UnmappedValue>[] = [
    {
      id: 'field',
      header: 'Field',
      type: 'enum',
      filter: true,
      value: (u) => fieldName(u),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (u) => fieldName(u),
    },
    {
      id: 'value',
      header: 'Value',
      value: (u) => u.value,
      headerClassName: T.th,
      cellClassName: `${T.td} font-mono text-xs`,
      cell: (u) => u.value,
    },
    {
      id: 'records',
      header: 'Records',
      type: 'number',
      filter: true,
      value: (u) => u.count,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (u) => fmtNum(u.count),
    },
    {
      id: 'sources',
      header: 'Sources',
      value: (u) => u.sources.join(', '),
      headerClassName: T.th,
      cellClassName: `${T.td} text-xs`,
      cell: (u) => u.sources.join(', '),
    },
    {
      id: 'actions',
      header: '',
      label: 'Actions',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right whitespace-nowrap`,
      cell: (u) =>
        can(PERM.EXTERNAL_JOBS_RULES_EDIT) && (
          <div className="flex justify-end gap-1">
            {RULE_FIELD_FOR_UNMAPPED[u.field as MappingField] && (
              <Button size="sm" variant="outline" onClick={() => setWriting(u)}>
                Write a rule
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              isLoading={busy === `rp-${u.field}-${u.value}`}
              onClick={() =>
                act(
                  `rp-${u.field}-${u.value}`,
                  () => xjService.reprocessUnmapped(u.field as MappingField, u.value),
                  {
                    success: (r) =>
                      r.total ? `${fmtNum(r.total)} record(s) queued` : 'Nothing to process',
                  },
                )
              }
            >
              Process again
            </Button>
          </div>
        ),
    },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect
          value={field}
          onChange={setField}
          options={(['category', 'jobType', 'workMode', 'experienceLevel'] as MappingField[]).map(
            (f) => ({
              value: f,
              label: f === 'category' ? 'Category (functional area)' : MAPPING_FIELD_LABEL[f],
            }),
          )}
          placeholder="All fields"
          className="w-56"
        />
        <FilterSelect
          value={sourceId}
          onChange={setSourceId}
          options={sourceOptions}
          placeholder="All sources"
          className="w-56"
        />
        <div className="w-36">
          <Select
            size="sm"
            value={days}
            onChange={setDays}
            options={['7', '14', '30', '60'].map((d) => ({ value: d, label: `Last ${d} days` }))}
          />
        </div>
      </div>
      <DataTable
        id="xj-unmapped-values"
        data={rows}
        columns={unmappedColumns}
        rowKey={(u) => `${u.field}-${u.value}`}
        exportCsv="unmapped-values"
        searchPlaceholder="Search values…"
        pageSize={50}
        {...T_DATA_TABLE}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="Every value is mapped."
            />
          )
        }
      />
      {writing && (
        <RuleModal
          rule={null}
          prefill={{
            field: RULE_FIELD_FOR_UNMAPPED[writing.field as MappingField] ?? 'functionalArea',
            pattern: writing.value,
            unmappedKey: writing.field as MappingField,
          }}
          onClose={() => setWriting(null)}
        />
      )}
    </div>
  );
}

// ── Blocklists ───────────────────────────────────────────────────────────

const BLOCKABLE: Array<Exclude<BlocklistType, 'EMPLOYER_OPT_OUT'>> = [
  'COMPANY_NAME',
  'COMPANY_DOMAIN',
  'APPLY_HOST',
  'KEYWORD',
  'EXTERNAL_ID',
  'BOARD',
];

function BlocklistTab() {
  const [type, setType] = useUrlParam<BlocklistType | 'ALL'>('blocklist.type', 'ALL', [
    'ALL',
    ...(Object.keys(BLOCKLIST_TYPE_LABEL) as BlocklistType[]),
  ]);
  const [scope, setScope] = useUrlParam('blocklist.scope', '');
  const [q, setQ, query] = useUrlSearch('blocklist.q', { delay: 350 });
  const [page, setPage] = useUrlNumber('blocklist.page', 1);
  const [sort, setSort] = useUrlServerSort('blocklist.sort');
  const [adding, setAdding] = useState(false);
  const sourceOptions = useSourceOptions();
  const { act, busy } = useAct();
  const { can } = useCan();
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'blocklist', type, scope, query, page, sort],
    queryFn: () =>
      xjService.blocklist({
        type: type === 'ALL' ? undefined : [type],
        scope: scope || undefined,
        q: query || undefined,
        page,
        limit: 100,
        ...sortParams(sort),
      }),
  });
  const rows = data?.items ?? [];
  const sourceName = (id: string) => sourceOptions.find((s) => s.value === id)?.label ?? id;
  const blockColumns: DataTableColumn<(typeof rows)[number]>[] = [
    {
      id: 'type',
      header: 'Type',
      type: 'enum',
      sortKey: 'type',
      value: (b) => BLOCKLIST_TYPE_LABEL[b.type],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => (
        <StatusBadge
          value={b.type === 'EMPLOYER_OPT_OUT' ? 'OPTED_OUT' : 'PAUSED'}
          label={BLOCKLIST_TYPE_LABEL[b.type]}
        />
      ),
    },
    {
      id: 'value',
      header: 'Value',
      sortKey: 'value',
      value: (b) => b.value,
      headerClassName: T.th,
      cellClassName: `${T.td} font-mono text-xs break-all`,
      cell: (b) => b.value,
    },
    {
      id: 'scope',
      header: 'Scope',
      sortKey: 'scope',
      value: (b) => (b.scope === '*' ? 'Every source' : sourceName(b.scope)),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => (b.scope === '*' ? 'Every source' : sourceName(b.scope)),
    },
    {
      id: 'reason',
      header: 'Reason',
      sortKey: 'reason',
      value: (b) => b.reason,
      headerClassName: T.th,
      cellClassName: `${T.td} max-w-xs text-xs`,
      cell: (b) => b.reason,
    },
    {
      id: 'expires',
      header: 'Expires',
      type: 'date',
      sortKey: 'expiresAt',
      value: (b) => b.expiresAt,
      exportValue: (b) => b.expiresAt ?? 'Never',
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => (b.expiresAt ? fmtDate(b.expiresAt) : 'Never'),
    },
    {
      id: 'added',
      header: 'Added',
      type: 'date',
      sortKey: 'createdAt',
      value: (b) => b.createdAt,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (b) => fmtDate(b.createdAt),
    },
    {
      id: 'remove',
      header: '',
      label: 'Remove',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right`,
      cell: (b) =>
        can(PERM.EXTERNAL_JOBS_RULES_EDIT) &&
        b.type !== 'EMPLOYER_OPT_OUT' && (
          <Tooltip content="Remove" inline>
            <button
              type="button"
              aria-label="Remove"
              className="rounded p-1.5 text-red-600 hover:bg-[var(--bg-tertiary)]"
              disabled={busy === `del-${b.id}`}
              onClick={() =>
                act(`del-${b.id}`, () => xjService.deleteBlocklistEntry(b.id), {
                  confirm: {
                    title: 'Remove this entry',
                    message:
                      'New jobs it would have blocked are admitted again. Records it closed stay closed.',
                    confirmLabel: 'Remove',
                  },
                  success: 'Removed',
                })
              }
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </Tooltip>
        ),
    },
  ];
  const counts = data?.typeCounts ?? {};
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <CountTabs
          tabs={[
            { key: 'ALL' as const, label: 'All' },
            ...(Object.keys(BLOCKLIST_TYPE_LABEL) as BlocklistType[]).map((t) => ({
              key: t,
              label: BLOCKLIST_TYPE_LABEL[t],
              count: counts[t] ?? 0,
            })),
          ]}
          value={type}
          onChange={(k) => {
            setType(k);
            setPage(1);
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Value…"
          className="w-56"
        />
        <FilterSelect
          value={scope}
          onChange={(v) => {
            setScope(v);
            setPage(1);
          }}
          options={[{ value: '*', label: 'Every source' }, ...sourceOptions]}
          placeholder="Any scope"
          className="w-56"
        />
        {can(PERM.EXTERNAL_JOBS_RULES_EDIT) && (
          <Button
            size="sm"
            className="ml-auto"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setAdding(true)}
          >
            Add entry
          </Button>
        )}
      </div>
      <DataTable
        id="xj-ingest-blocklist"
        mode="server"
        data={rows}
        columns={blockColumns}
        rowKey={(b) => b.id}
        serverSort={{
          value: sort,
          onChange: (next) => {
            setSort(next);
            setPage(1);
          },
        }}
        exportCsv="ingest-blocklist"
        {...T_DATA_TABLE}
        tableClassName={`${T.table} min-w-[900px]`}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No entries."
            />
          )
        }
      />
      <p className="text-xs text-[var(--text-muted)]">
        Employer opt-outs are recorded and lifted on the Employer notices page (by recording
        consent).
      </p>
      {data && (
        <Pager
          page={data.page}
          pages={data.pages}
          total={data.total}
          limit={data.limit}
          onPage={setPage}
        />
      )}
      {adding && <BlocklistModal onClose={() => setAdding(false)} />}
    </div>
  );
}

function BlocklistModal({ onClose }: { onClose: () => void }) {
  const { act, busy } = useAct();
  const sourceOptions = useSourceOptions();
  const [form, setForm] = useState<BlocklistInput>({
    type: 'COMPANY_DOMAIN',
    value: '',
    scope: '*',
    reason: '',
    applyNow: true,
  });
  const [expires, setExpires] = useState('');
  async function save() {
    const res = await act(
      'save',
      () =>
        xjService.createBlocklistEntry({
          ...form,
          value: form.value.trim(),
          reason: form.reason.trim(),
          expiresAt: expires ? new Date(`${expires}T23:59:59+05:30`).toISOString() : null,
        }),
      {
        success: (r) =>
          `Added${r.applied ? `; ${fmtNum(r.applied)} record(s) closed or rejected` : ''}`,
      },
    );
    if (res) onClose();
  }
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Add a blocklist entry"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy === 'save'}
            disabled={form.value.trim().length < 2 || form.reason.trim().length < 3}
            onClick={save}
          >
            Add
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Type">
          <Select
            value={form.type}
            onChange={(v) => setForm((f) => ({ ...f, type: v as BlocklistInput['type'] }))}
            options={BLOCKABLE.map((t) => ({ value: t, label: BLOCKLIST_TYPE_LABEL[t] }))}
          />
        </Field>
        <Field
          label="Value"
          hint={
            form.type === 'KEYWORD'
              ? 'Matched in the title and description.'
              : form.type === 'APPLY_HOST' || form.type === 'COMPANY_DOMAIN'
                ? 'A host or domain, e.g. scam-jobs.example'
                : undefined
          }
        >
          <input
            className={inputCls}
            value={form.value}
            onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))}
          />
        </Field>
        <Field label="Scope">
          <Select
            value={form.scope ?? '*'}
            onChange={(v) => setForm((f) => ({ ...f, scope: v }))}
            options={[{ value: '*', label: 'Every source' }, ...sourceOptions]}
            searchable
          />
        </Field>
        <Field label="Reason">
          <input
            className={inputCls}
            value={form.reason}
            onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
          />
        </Field>
        <Field label="Expires (optional)">
          <DatePicker
            value={expires}
            onChange={setExpires}
            clearable
            ariaLabel="Expires"
            placeholder="Never"
            inputSize="sm"
            className="h-9"
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.applyNow ?? true}
            onChange={(e) => setForm((f) => ({ ...f, applyNow: e.target.checked }))}
            className="accent-primary h-4 w-4"
          />
          Also close or reject the records already in the warehouse that it matches
        </label>
      </div>
    </Modal>
  );
}
