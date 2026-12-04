'use client';

import { Plus, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import TimePicker from '@/components/ui/TimePicker';
import { cn } from '@/lib/utils';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaBotApiConfig, WaBotBranch, WaBotBranchRule, WaBotStep } from '@/types/whatsapp';
import Tooltip from '@/components/ui/Tooltip';

/** The new step kinds' own settings, kept by the step editor */
export interface BotStepExtrasValue {
  branches: WaBotBranch[];
  apiConfig: WaBotApiConfig;
  failStepKey: string;
  waitMinutes: number;
  targetFlowId: string;
  action: 'add' | 'remove';
}

export function extrasFrom(step: WaBotStep): BotStepExtrasValue {
  return {
    branches: step.branches ?? [],
    apiConfig: step.apiConfig ?? { method: 'GET', url: '', headers: [], map: [] },
    failStepKey: step.failStepKey ?? '',
    waitMinutes: step.waitMinutes ?? 60,
    targetFlowId: step.targetFlowId ?? '',
    action: step.action === 'remove' ? 'remove' : 'add',
  };
}

/** What stops the new kinds from saving, in a sentence (null when fine) */
export function extrasProblem(kind: string, v: BotStepExtrasValue, value: string): string | null {
  if (kind === 'condition') {
    if (v.branches.length === 0) return 'Add a branch';
    const bad = v.branches.findIndex(
      (b) => !b.next || b.rules.length === 0 || b.rules.some((r) => !r.subject),
    );
    return bad >= 0 ? `Branch ${bad + 1} needs a rule and a step to go to` : null;
  }
  if (kind === 'api_call')
    return v.apiConfig.url.trim().startsWith('https://')
      ? null
      : 'The URL must start with https://';
  if (kind === 'wait') return v.waitMinutes >= 1 ? null : 'How long to wait';
  if (kind === 'label' || kind === 'tag') return value.trim() ? null : `Which ${kind}?`;
  if (kind === 'go_to_flow') return v.targetFlowId ? null : 'Which flow to go to';
  return null;
}

/** The step's settings for the save, by kind (null for the kinds that don't use them) */
export function extrasPayload(kind: string, v: BotStepExtrasValue) {
  return {
    branches: kind === 'condition' ? v.branches : null,
    apiConfig:
      kind === 'api_call'
        ? {
            ...v.apiConfig,
            url: v.apiConfig.url.trim(),
            headers: (v.apiConfig.headers ?? []).filter((h) => h.name.trim()),
            map: (v.apiConfig.map ?? []).filter((m) => m.path.trim() && m.slot.trim()),
          }
        : null,
    failStepKey: kind === 'api_call' ? v.failStepKey || null : null,
    waitMinutes: kind === 'wait' ? v.waitMinutes : null,
    targetFlowId: kind === 'go_to_flow' ? v.targetFlowId || null : null,
    action: kind === 'label' || kind === 'tag' ? v.action : null,
  };
}

const SUBJECTS = [
  { value: 'slot', label: 'An answer' },
  { value: 'attr', label: 'A contact field' },
  { value: 'tag', label: 'A contact tag' },
  { value: 'label', label: 'A conversation label' },
  { value: 'score', label: 'The lead score' },
  { value: 'stage', label: 'The lifecycle stage' },
  { value: 'business_hours', label: 'Business hours' },
  { value: 'time', label: 'The time of day' },
  { value: 'weekday', label: 'The day of the week' },
];

const VALUE_OPS = [
  { value: 'equals', label: 'is' },
  { value: 'not', label: 'is not' },
  { value: 'contains', label: 'contains' },
  { value: 'in', label: 'is one of (a, b)' },
  { value: 'gt', label: '>' },
  { value: 'gte', label: '≥' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '≤' },
  { value: 'exists', label: 'is set' },
  { value: 'notExists', label: 'is not set' },
  { value: 'isTrue', label: 'is yes' },
  { value: 'isFalse', label: 'is no' },
];
const HAS_OPS = [
  { value: 'has', label: 'has' },
  { value: 'notHas', label: 'does not have' },
];
const HOURS_OPS = [
  { value: 'isTrue', label: 'open now' },
  { value: 'isFalse', label: 'closed now' },
];
const TIME_OPS = [
  { value: 'between', label: 'is between' },
  { value: 'notBetween', label: 'is not between' },
];
const DAY_OPS = [
  { value: 'in', label: 'is' },
  { value: 'notIn', label: 'is not' },
];
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => ({ value: m, label: m }));
const WAIT_UNITS = [
  { value: '1', label: 'minutes' },
  { value: '60', label: 'hours' },
  { value: '1440', label: 'days' },
];

/** subject "slot:size" → ["slot", "size"] */
const splitSubject = (s: string): [string, string] => {
  const i = s.indexOf(':');
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)];
};

/**
 * A window of the day as two pickers, "09:00-18:00"; an evening-to-morning one
 * (22:00 to 06:00) wraps midnight. In the business-hours time zone (UTC when
 * none is set).
 */
function TimeWindow({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [from = '', to = ''] = value.split('-');
  return (
    <Tooltip content="In your business-hours time zone (UTC when none is set)">
      <div className="flex items-center gap-1">
        <div className="w-24">
          <TimePicker inputSize="sm" value={from} onChange={(v) => onChange(`${v}-${to}`)} />
        </div>
        <span className="text-xs text-[var(--text-muted)]">to</span>
        <div className="w-24">
          <TimePicker inputSize="sm" value={to} onChange={(v) => onChange(`${from}-${v}`)} />
        </div>
      </div>
    </Tooltip>
  );
}

/** The days as toggles, "sat,sun" */
function WeekdayToggles({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const on = new Set(
    value
      .split(',')
      .map((d) => d.trim().toLowerCase().slice(0, 3))
      .filter(Boolean),
  );
  const toggle = (day: string) => {
    const next = new Set(on);
    if (next.has(day)) next.delete(day);
    else next.add(day);
    onChange(DAYS.filter((d) => next.has(d)).join(','));
  };
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Days">
      {DAYS.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={on.has(d)}
          onClick={() => toggle(d)}
          className={cn(
            'rounded border px-1.5 py-0.5 text-xs capitalize',
            on.has(d)
              ? 'border-emerald-700 bg-emerald-700 text-white'
              : 'border-[var(--border)] bg-white text-[var(--text-secondary)]',
          )}
        >
          {d}
        </button>
      ))}
    </div>
  );
}

function RuleRow({
  rule,
  onChange,
  onRemove,
  fields,
}: {
  rule: WaBotBranchRule;
  onChange: (r: WaBotBranchRule) => void;
  onRemove: () => void;
  fields: Array<{ value: string; label: string }>;
}) {
  const [kind, name] = splitSubject(rule.subject);
  const ops =
    kind === 'tag' || kind === 'label'
      ? HAS_OPS
      : kind === 'business_hours'
        ? HOURS_OPS
        : kind === 'time'
          ? TIME_OPS
          : kind === 'weekday'
            ? DAY_OPS
            : VALUE_OPS;
  const needsValue = !['exists', 'notExists', 'isTrue', 'isFalse'].includes(rule.operator);
  return (
    <div className="flex flex-wrap items-end gap-1.5">
      <div className="w-40">
        <Select
          size="sm"
          options={SUBJECTS}
          value={kind}
          clearable={false}
          onChange={(k) =>
            onChange({
              subject: k === 'slot' || k === 'attr' ? `${k}:` : k,
              operator:
                k === 'tag' || k === 'label'
                  ? 'has'
                  : k === 'business_hours'
                    ? 'isTrue'
                    : k === 'time'
                      ? 'between'
                      : k === 'weekday'
                        ? 'in'
                        : 'equals',
              value: k === 'time' ? '09:00-18:00' : k === 'weekday' ? 'sat,sun' : '',
            })
          }
        />
      </div>
      {kind === 'slot' && (
        <div className="w-28">
          <Input
            inputSize="sm"
            value={name}
            placeholder="answer"
            onChange={(e) => onChange({ ...rule, subject: `slot:${e.target.value.trim()}` })}
          />
        </div>
      )}
      {kind === 'attr' && (
        <div className="w-36">
          {fields.length ? (
            <Select
              size="sm"
              options={fields}
              value={name}
              onChange={(v) => onChange({ ...rule, subject: `attr:${v}` })}
              placeholder="Field"
              searchable
            />
          ) : (
            <Input
              inputSize="sm"
              value={name}
              placeholder="key"
              onChange={(e) => onChange({ ...rule, subject: `attr:${e.target.value.trim()}` })}
            />
          )}
        </div>
      )}
      <div className="w-36">
        <Select
          size="sm"
          options={ops}
          value={rule.operator}
          clearable={false}
          onChange={(op) => onChange({ ...rule, operator: op })}
        />
      </div>
      {kind === 'time' && (
        <TimeWindow value={rule.value ?? ''} onChange={(v) => onChange({ ...rule, value: v })} />
      )}
      {kind === 'weekday' && (
        <WeekdayToggles
          value={rule.value ?? ''}
          onChange={(v) => onChange({ ...rule, value: v })}
        />
      )}
      {needsValue && kind !== 'business_hours' && kind !== 'time' && kind !== 'weekday' && (
        <div className="min-w-[6rem] flex-1">
          <Input
            inputSize="sm"
            value={rule.value ?? ''}
            onChange={(e) => onChange({ ...rule, value: e.target.value })}
          />
        </div>
      )}
      <button
        type="button"
        aria-label="Remove rule"
        onClick={onRemove}
        className="mb-1 rounded p-1 text-[var(--text-muted)] hover:bg-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/**
 * The settings of the newer step kinds: a condition's branches, a wait, an API
 * call, a label or tag, another flow to go to.
 */
export default function BotStepExtras({
  kind,
  flowId,
  value,
  onChange,
  tagOrLabel,
  onTagOrLabel,
  stepOptions,
}: {
  kind: string;
  flowId: string;
  value: BotStepExtrasValue;
  onChange: (next: BotStepExtrasValue) => void;
  /** label / tag: which one ({{answers}} allowed) */
  tagOrLabel: string;
  onTagOrLabel: (v: string) => void;
  /** The flow's steps, to go to */
  stepOptions: Array<{ value: string; label: string }>;
}) {
  const set = (patch: Partial<BotStepExtrasValue>) => onChange({ ...value, ...patch });
  const { data: fieldsData } = useQuery({
    queryKey: ['wa-contact-fields'],
    queryFn: () => svc.listContactFields(),
    enabled: kind === 'condition',
  });
  const fields = (fieldsData?.data ?? []).map((f) => ({ value: f.key, label: f.label }));
  const { data: flowsData } = useQuery({
    queryKey: ['wa-bot-flows'],
    queryFn: () => svc.listBotFlows(),
    enabled: kind === 'go_to_flow',
  });

  if (kind === 'condition') {
    const branches = value.branches;
    const setBranch = (i: number, b: WaBotBranch) =>
      set({ branches: branches.map((x, j) => (j === i ? b : x)) });
    return (
      <div className="space-y-2">
        <p className="text-xs text-[var(--text-muted)]">
          The first branch whose rules hold is taken; when none does, &ldquo;Then go to&rdquo;
          below.
        </p>
        {branches.map((b, i) => (
          <div
            key={i}
            className="space-y-1.5 rounded-md border border-[var(--border)] bg-white p-2"
          >
            <div className="flex flex-wrap items-end gap-1.5">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Branch {i + 1}
              </span>
              <div className="w-28">
                <Select
                  size="sm"
                  options={[
                    { value: 'and', label: 'all hold' },
                    { value: 'or', label: 'any holds' },
                  ]}
                  value={b.op ?? 'and'}
                  clearable={false}
                  onChange={(op) => setBranch(i, { ...b, op: op === 'or' ? 'or' : 'and' })}
                />
              </div>
              <div className="w-44">
                <Select
                  size="sm"
                  options={stepOptions}
                  value={b.next}
                  onChange={(next) => setBranch(i, { ...b, next })}
                  placeholder="Go to step"
                  searchable
                />
              </div>
              <div className="w-32">
                <Input
                  inputSize="sm"
                  value={b.label ?? ''}
                  placeholder="Name (optional)"
                  maxLength={60}
                  onChange={(e) => setBranch(i, { ...b, label: e.target.value })}
                />
              </div>
              <button
                type="button"
                aria-label={`Remove branch ${i + 1}`}
                onClick={() => set({ branches: branches.filter((_, j) => j !== i) })}
                className="mb-1 ml-auto rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {b.rules.map((r, k) => (
              <RuleRow
                key={k}
                rule={r}
                fields={fields}
                onChange={(nr) =>
                  setBranch(i, { ...b, rules: b.rules.map((x, z) => (z === k ? nr : x)) })
                }
                onRemove={() => setBranch(i, { ...b, rules: b.rules.filter((_, z) => z !== k) })}
              />
            ))}
            {b.rules.length < 10 && (
              <button
                type="button"
                className="text-xs font-medium text-[var(--primary)] hover:underline"
                onClick={() =>
                  setBranch(i, {
                    ...b,
                    rules: [...b.rules, { subject: 'slot:', operator: 'equals', value: '' }],
                  })
                }
              >
                + Rule
              </button>
            )}
          </div>
        ))}
        {branches.length < 10 && (
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() =>
              set({
                branches: [
                  ...branches,
                  {
                    op: 'and',
                    rules: [{ subject: 'slot:', operator: 'equals', value: '' }],
                    next: '',
                  },
                ],
              })
            }
          >
            Add a branch
          </Button>
        )}
      </div>
    );
  }

  if (kind === 'wait') {
    const unit = value.waitMinutes % 1440 === 0 ? 1440 : value.waitMinutes % 60 === 0 ? 60 : 1;
    return (
      <div className="grid max-w-sm grid-cols-[1fr_8rem] items-end gap-2">
        <Input
          label="Wait for"
          type="number"
          min={1}
          value={String(value.waitMinutes / unit)}
          onChange={(e) => {
            const n = parseInt(e.target.value, 10);
            if (n > 0) set({ waitMinutes: n * unit });
          }}
          helperText="What they write meanwhile goes to the inbox."
        />
        <Select
          options={WAIT_UNITS}
          value={String(unit)}
          clearable={false}
          onChange={(u) =>
            set({ waitMinutes: Math.max(1, Math.round(value.waitMinutes / unit)) * Number(u) })
          }
        />
      </div>
    );
  }

  if (kind === 'api_call') {
    const c = value.apiConfig;
    const setC = (patch: Partial<WaBotApiConfig>) => set({ apiConfig: { ...c, ...patch } });
    return (
      <div className="space-y-2">
        <div className="grid gap-2 sm:grid-cols-[7rem_1fr]">
          <Select
            label="Method"
            options={METHODS}
            value={c.method}
            clearable={false}
            onChange={(m) => setC({ method: m as WaBotApiConfig['method'] })}
          />
          <Input
            label="URL"
            value={c.url}
            maxLength={2048}
            onChange={(e) => setC({ url: e.target.value })}
            placeholder="https://api.example.com/orders/{{order_id}}"
            helperText="HTTPS, a public host. Answers fill in as {{name}}."
          />
        </div>
        {(c.headers ?? []).map((h, i) => (
          <div key={i} className="grid grid-cols-[1fr_2fr_auto] items-end gap-2">
            <Input
              inputSize="sm"
              value={h.name}
              placeholder="Header"
              onChange={(e) =>
                setC({
                  headers: (c.headers ?? []).map((x, j) =>
                    j === i ? { ...x, name: e.target.value } : x,
                  ),
                })
              }
            />
            <Input
              inputSize="sm"
              value={h.value}
              placeholder="Value"
              onChange={(e) =>
                setC({
                  headers: (c.headers ?? []).map((x, j) =>
                    j === i ? { ...x, value: e.target.value } : x,
                  ),
                })
              }
            />
            <button
              type="button"
              aria-label="Remove header"
              onClick={() => setC({ headers: (c.headers ?? []).filter((_, j) => j !== i) })}
              className="mb-1 rounded p-1 text-[var(--text-muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {(c.headers?.length ?? 0) < 10 && (
          <button
            type="button"
            className="text-xs font-medium text-[var(--primary)] hover:underline"
            onClick={() => setC({ headers: [...(c.headers ?? []), { name: '', value: '' }] })}
          >
            + Header (an API key, say)
          </button>
        )}
        {c.method !== 'GET' && c.method !== 'DELETE' && (
          <Textarea
            label="Body"
            rows={3}
            value={c.body ?? ''}
            onChange={(e) => setC({ body: e.target.value })}
            placeholder={'{"phone": "{{phone}}", "size": "{{size}}"}'}
          />
        )}
        <p className="text-xs font-semibold text-[var(--text-secondary)]">Keep from the answer</p>
        {(c.map ?? []).map((m, i) => (
          <div key={i} className="grid grid-cols-[2fr_1fr_auto] items-end gap-2">
            <Input
              inputSize="sm"
              value={m.path}
              placeholder="data.status"
              onChange={(e) =>
                setC({
                  map: (c.map ?? []).map((x, j) => (j === i ? { ...x, path: e.target.value } : x)),
                })
              }
            />
            <Input
              inputSize="sm"
              value={m.slot}
              placeholder="as {{order_status}}"
              onChange={(e) =>
                setC({
                  map: (c.map ?? []).map((x, j) =>
                    j === i ? { ...x, slot: e.target.value.trim() } : x,
                  ),
                })
              }
            />
            <button
              type="button"
              aria-label="Remove"
              onClick={() => setC({ map: (c.map ?? []).filter((_, j) => j !== i) })}
              className="mb-1 rounded p-1 text-[var(--text-muted)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {(c.map?.length ?? 0) < 20 && (
          <button
            type="button"
            className="text-xs font-medium text-[var(--primary)] hover:underline"
            onClick={() => setC({ map: [...(c.map ?? []), { path: '', slot: '' }] })}
          >
            + Keep a value
          </button>
        )}
        <div className="max-w-xs">
          <Select
            label="If the call fails, go to"
            options={stepOptions}
            value={value.failStepKey}
            onChange={(v) => set({ failStepKey: v })}
            placeholder="The next step, as on success"
            searchable
          />
        </div>
      </div>
    );
  }

  if (kind === 'label' || kind === 'tag') {
    return (
      <div className="grid max-w-md grid-cols-[8rem_1fr] items-end gap-2">
        <Select
          label={kind === 'tag' ? 'Contact tag' : 'Label'}
          options={[
            { value: 'add', label: 'Add' },
            { value: 'remove', label: 'Remove' },
          ]}
          value={value.action}
          clearable={false}
          onChange={(a) => set({ action: a === 'remove' ? 'remove' : 'add' })}
        />
        <Input
          value={tagOrLabel}
          maxLength={100}
          onChange={(e) => onTagOrLabel(e.target.value)}
          placeholder={kind === 'tag' ? 'interested' : 'sales'}
        />
      </div>
    );
  }

  if (kind === 'go_to_flow') {
    return (
      <div className="max-w-sm">
        <Select
          label="Carry on in"
          options={(flowsData?.data ?? [])
            .filter((f) => f.id !== flowId)
            .map((f) => ({ value: f.id, label: `${f.name}${f.isActive ? '' : ' (off)'}` }))}
          value={value.targetFlowId}
          onChange={(v) => set({ targetFlowId: v })}
          placeholder="Another flow"
          searchable
        />
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          From its first step, with the answers so far. This flow ends there.
        </p>
      </div>
    );
  }
  return null;
}
