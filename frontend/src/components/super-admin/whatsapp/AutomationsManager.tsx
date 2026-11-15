'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, History, Pencil, Plus, Trash2, X, Zap } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { LIFECYCLE_STAGES } from '@/lib/wa-lifecycle';
import { OPEN_CONV_PARAM } from '@/lib/wa-open-conv';
import {
  ACTION_OPTIONS,
  TRIGGER_GROUPS,
  actionLabel,
  describeAction,
  describeTrigger,
} from '@/lib/wa-automations';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import ReplyContentEditor from '@/components/super-admin/whatsapp/ReplyContentEditor';
import SegmentRulesBuilder, {
  usableRules,
} from '@/components/super-admin/whatsapp/SegmentRulesBuilder';
import type {
  WaAutomation,
  WaAutomationAction,
  WaAutomationActionType,
  WaAutomationRun,
  WaSegmentRule,
} from '@/types/whatsapp';

/** Where a chat opens in the inbox */
const INBOX_PATH = '/super-admin/whatsapp';

const RATING_OPTIONS = [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }));
const UNITS = [
  { value: '1', label: 'minutes' },
  { value: '60', label: 'hours' },
  { value: '1440', label: 'days' },
];
const HOURS = Array.from({ length: 24 }, (_, h) => ({
  value: String(h),
  label: `${String(h).padStart(2, '0')}:00`,
}));

const RUN_STATUS: Record<string, { label: string; className: string }> = {
  running: { label: 'Running', className: 'bg-sky-100 text-sky-800' },
  waiting: { label: 'Waiting', className: 'bg-amber-100 text-amber-800' },
  done: { label: 'Done', className: 'bg-emerald-100 text-emerald-800' },
  failed: { label: 'Failed', className: 'bg-red-100 text-red-800' },
  skipped: { label: 'Skipped', className: 'bg-gray-100 text-gray-700' },
  cancelled: { label: 'Stopped', className: 'bg-gray-100 text-gray-700' },
};

const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

/**
 * Automations: when something happens to a contact (or time passes), and the
 * contact matches some conditions, run steps — tag them, set a field, send a
 * message, start a bot, put them on a drip, assign the chat, tell someone,
 * call a webhook, wait and carry on.
 */
export default function AutomationsManager() {
  const { can } = usePermissions();
  const canEdit = can(PERM.WA_AUTOMATIONS);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['wa-automations'],
    queryFn: () => svc.listAutomations(),
  });
  const list = data?.data ?? [];
  const [editing, setEditing] = useState<WaAutomation | 'new' | null>(null);
  const [runsOf, setRunsOf] = useState<WaAutomation | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['wa-automations'] });

  const toggle = useMutation({
    mutationFn: (a: WaAutomation) => svc.updateAutomation(a.id, { isActive: !a.isActive }),
    onSuccess: (res) => {
      showToast.success(res.data.isActive ? 'Automation on' : 'Automation off');
      refresh();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The automation could not be changed')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => svc.deleteAutomation(id),
    onSuccess: () => {
      showToast.success('Automation deleted');
      refresh();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The automation could not be deleted')),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <Zap className="h-6 w-6 text-emerald-600" aria-hidden="true" /> Automations
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            When something happens to a contact, and they match your conditions, these steps run: a
            follow-up when nobody replied, a tag and a heads-up when a form comes in, a drip when a
            link is opened.
          </p>
        </div>
        {canEdit && (
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
            New automation
          </Button>
        )}
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-white">
        {isLoading ? (
          <p className="p-4 text-sm text-[var(--text-muted)]">Loading automations…</p>
        ) : list.length === 0 ? (
          <p className="p-6 text-center text-sm text-[var(--text-muted)]">No automations yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {list.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-[var(--text)]">
                    {a.name}
                    {!a.isActive && (
                      <Badge variant="neutral" size="sm">
                        off
                      </Badge>
                    )}
                    {a.oncePerContact && (
                      <Badge variant="neutral" size="sm">
                        once per contact
                      </Badge>
                    )}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    <span className="font-medium">When</span> {describeTrigger(a).toLowerCase()}
                    {a.conditions?.rules?.length
                      ? ` · if ${a.conditions.rules.length} condition${a.conditions.rules.length === 1 ? '' : 's'}`
                      : ''}
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    <span className="font-medium">Then</span>{' '}
                    {a.actions.map((s) => describeAction(s)).join(' → ')}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {a.runCount.toLocaleString('en-IN')} run{a.runCount === 1 ? '' : 's'}
                    {a.lastRunAt ? ` · last ${fmt(a.lastRunAt)}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button variant="ghost" size="icon" tooltip="Runs" onClick={() => setRunsOf(a)}>
                    <History className="h-4 w-4" />
                  </Button>
                  {canEdit && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        isLoading={toggle.isPending && toggle.variables?.id === a.id}
                        onClick={() => toggle.mutate(a)}
                      >
                        {a.isActive ? 'Turn off' : 'Turn on'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        tooltip="Edit"
                        onClick={() => setEditing(a)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        tooltip="Delete"
                        isLoading={remove.isPending && remove.variables === a.id}
                        onClick={async () => {
                          const ok = await confirmDialog({
                            title: `Delete "${a.name}"?`,
                            message: 'Runs waiting in it stop. What it already did stays done.',
                            confirmLabel: 'Delete',
                            variant: 'danger',
                          });
                          if (ok) remove.mutate(a.id);
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-red-600" />
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {editing && (
        <AutomationEditor
          automation={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      {runsOf && (
        <RunsModal automation={runsOf} canEdit={canEdit} onClose={() => setRunsOf(null)} />
      )}
    </div>
  );
}

/* ── Durations ── */

function DurationInput({
  label,
  minutes,
  onChange,
}: {
  label: string;
  minutes: number;
  onChange: (minutes: number) => void;
}) {
  const unit = minutes % 1440 === 0 ? 1440 : minutes % 60 === 0 ? 60 : 1;
  const [count, setCount] = useState(String(minutes / unit));
  const [u, setU] = useState(String(unit));
  const apply = (c: string, uu: string) => {
    const n = parseInt(c, 10);
    if (Number.isFinite(n) && n > 0) onChange(n * Number(uu));
  };
  return (
    <div className="grid grid-cols-[1fr_8rem] items-end gap-2">
      <Input
        label={label}
        type="number"
        min={1}
        value={count}
        onChange={(e) => {
          setCount(e.target.value);
          apply(e.target.value, u);
        }}
      />
      <Select
        options={UNITS}
        value={u}
        clearable={false}
        onChange={(v) => {
          setU(v);
          apply(count, v);
        }}
      />
    </div>
  );
}

/* ── The editor ── */

function AutomationEditor({
  automation,
  onClose,
  onSaved,
}: {
  automation: WaAutomation | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(automation?.name ?? '');
  const [description, setDescription] = useState(automation?.description ?? '');
  const [trigger, setTrigger] = useState(automation?.trigger ?? 'message_received');
  const [config, setConfig] = useState<Record<string, unknown>>(automation?.triggerConfig ?? {});
  const [rules, setRules] = useState<WaSegmentRule[]>(automation?.conditions?.rules ?? []);
  const [op, setOp] = useState<'and' | 'or'>(automation?.conditions?.op ?? 'and');
  const [steps, setSteps] = useState<WaAutomationAction[]>(
    automation?.actions ?? [{ type: 'add_tag', tag: '' }],
  );
  const [stepErrors, setStepErrors] = useState<Record<number, string | null>>({});
  const [once, setOnce] = useState(automation?.oncePerContact ?? false);
  const [cooldown, setCooldown] = useState(
    automation?.cooldownMinutes ? String(automation.cooldownMinutes) : '',
  );
  const [active, setActive] = useState(automation?.isActive ?? true);
  const set = (patch: Record<string, unknown>) => setConfig((c) => ({ ...c, ...patch }));

  // What the pickers offer
  const needs = (types: string[]) =>
    types.includes(trigger) || steps.some((s) => types.includes(s.type));
  const { data: links } = useQuery({
    queryKey: ['wa-link-options'],
    queryFn: () => svc.listLinkOptions(),
    enabled: trigger === 'link_clicked',
  });
  const { data: flows } = useQuery({
    queryKey: ['wa-flows'],
    queryFn: () => svc.listFlows(),
    enabled: trigger === 'flow_submitted',
  });
  const { data: campaigns } = useQuery({
    queryKey: ['wa-campaigns', 'automation'],
    queryFn: () => svc.listCampaigns({ limit: 100 }),
    enabled: needs(['campaign_replied', 'enroll_sequence']) || rules.length > 0,
  });
  const { data: fields } = useQuery({
    queryKey: ['wa-contact-fields'],
    queryFn: () => svc.listContactFields(),
  });
  const { data: agents } = useQuery({
    queryKey: ['wa-routing-agents'],
    queryFn: () => svc.listRoutingAgents(),
    enabled: needs(['assign', 'notify']),
  });
  const { data: bots } = useQuery({
    queryKey: ['wa-bot-flows'],
    queryFn: () => svc.listBotFlows(),
    enabled: needs(['start_bot']),
  });
  const fieldList = fields?.data ?? [];
  const campaignList = campaigns?.data?.items ?? [];
  const agentOptions = (agents?.data ?? []).map((a) => ({ value: a.key, label: a.name }));
  // A team: the agents with a skill (the labels they take)
  const teamOptions = [
    ...new Set((agents?.data ?? []).flatMap((a) => a.skills.map((s) => s.toLowerCase()))),
  ]
    .sort()
    .map((s) => ({ value: `skill:${s}`, label: `The “${s}” team (agents with that skill)` }));

  const updateStep = (i: number, patch: Partial<WaAutomationAction>) =>
    setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const moveStep = (i: number, d: -1 | 1) =>
    setSteps((s) => {
      const next = [...s];
      const [x] = next.splice(i, 1);
      next.splice(i + d, 0, x);
      return next;
    });

  const anyStepError = Object.values(stepErrors).some(Boolean);
  const save = useMutation({
    mutationFn: () => {
      const cooldownN = parseInt(cooldown, 10);
      const body = {
        name: name.trim(),
        description: description.trim() || null,
        isActive: active,
        trigger,
        triggerConfig: Object.keys(config).length ? config : null,
        conditions: usableRules(rules).length ? { op, rules: usableRules(rules) } : null,
        actions: steps,
        oncePerContact: once,
        cooldownMinutes: !once && Number.isFinite(cooldownN) && cooldownN > 0 ? cooldownN : null,
      };
      return automation ? svc.updateAutomation(automation.id, body) : svc.createAutomation(body);
    },
    onSuccess: () => {
      showToast.success(automation ? 'Automation saved' : 'Automation made');
      onSaved();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The automation could not be saved')),
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={automation ? `Edit "${automation.name}"` : 'New automation'}
      size="xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Checkbox
            id="wa-automation-active"
            label="On"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
          />
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              isLoading={save.isPending}
              disabled={!name.trim() || steps.length === 0 || anyStepError}
              onClick={() => save.mutate()}
            >
              Save
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Name"
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            placeholder="Follow up when nobody replied"
          />
          <Input
            label="Description (optional)"
            value={description}
            maxLength={500}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        {/* ── When ── */}
        <section className="space-y-3 rounded-lg border border-[var(--border)] p-3">
          <p className="text-sm font-semibold text-[var(--text)]">When</p>
          <Select
            options={TRIGGER_GROUPS.flatMap((g) =>
              g.options.map((o) => ({ value: o.value, label: `${g.label}: ${o.label}` })),
            )}
            value={trigger}
            onChange={(v) => {
              setTrigger(v);
              setConfig(
                v === 'no_reply'
                  ? { minutes: 1440 }
                  : v === 'quiet'
                    ? { days: 30 }
                    : v === 'field_date'
                      ? { key: '', days: 0, hour: 9 }
                      : v === 'score_changed'
                        ? { reaches: 50 }
                        : {},
              );
            }}
            clearable={false}
            searchable
          />
          {trigger === 'message_received' && (
            <Input
              label="Only when the message contains (optional)"
              value={String(config.text ?? '')}
              maxLength={200}
              onChange={(e) => set({ text: e.target.value || undefined })}
              placeholder="refund"
            />
          )}
          {trigger === 'flow_submitted' && (
            <Select
              label="Which form (optional)"
              options={(flows?.data ?? []).map((f) => ({ value: f.id, label: f.name }))}
              value={String(config.flowId ?? '')}
              onChange={(v) => set({ flowId: v || undefined })}
              placeholder="Any form"
              searchable
            />
          )}
          {trigger === 'link_clicked' && (
            <Select
              label="Which link (optional)"
              options={(links?.data ?? []).map((l) => ({ value: l.id, label: l.name || l.code }))}
              value={String(config.linkId ?? '')}
              onChange={(v) => set({ linkId: v || undefined })}
              placeholder="Any tracked link"
              searchable
            />
          )}
          {trigger === 'campaign_replied' && (
            <Select
              label="Which campaign (optional)"
              options={campaignList.map((c) => ({ value: c.id, label: c.name }))}
              value={String(config.campaignId ?? '')}
              onChange={(v) => set({ campaignId: v || undefined })}
              placeholder="Any campaign"
              searchable
            />
          )}
          {trigger === 'rated' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="Rating at most (optional)"
                options={RATING_OPTIONS}
                value={config.maxScore ? String(config.maxScore) : ''}
                onChange={(v) => set({ maxScore: v ? Number(v) : undefined })}
                placeholder="Any"
              />
              <Select
                label="Rating at least (optional)"
                options={RATING_OPTIONS}
                value={config.minScore ? String(config.minScore) : ''}
                onChange={(v) => set({ minScore: v ? Number(v) : undefined })}
                placeholder="Any"
              />
            </div>
          )}
          {(trigger === 'tag_added' || trigger === 'tag_removed') && (
            <Input
              label="Which tag (optional)"
              value={String(config.tag ?? '')}
              maxLength={100}
              onChange={(e) => set({ tag: e.target.value || undefined })}
              placeholder="webinar"
            />
          )}
          {trigger === 'field_changed' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="Which field (optional)"
                options={fieldList.map((f) => ({ value: f.key, label: f.label }))}
                value={String(config.key ?? '')}
                onChange={(v) => set({ key: v || undefined })}
                placeholder="Any field"
                searchable
              />
              <Input
                label="Set to (optional)"
                value={String(config.value ?? '')}
                disabled={!config.key}
                onChange={(e) => set({ value: e.target.value || undefined })}
              />
            </div>
          )}
          {trigger === 'lifecycle_changed' && (
            <Select
              label="Which stage (optional)"
              options={LIFECYCLE_STAGES.map((s) => ({ value: s.value, label: s.label }))}
              value={String(config.stage ?? '')}
              onChange={(v) => set({ stage: v || undefined })}
              placeholder="Any stage"
            />
          )}
          {trigger === 'score_changed' && (
            <Input
              label="When the score reaches"
              type="number"
              value={String(config.reaches ?? '')}
              onChange={(e) => set({ reaches: Number(e.target.value) || 0 })}
              helperText="Once, as it goes from below to at or above this."
            />
          )}
          {trigger === 'no_reply' && (
            <DurationInput
              label="No reply to our last message for"
              minutes={Number(config.minutes) || 1440}
              onChange={(m) => set({ minutes: Math.max(5, m) })}
            />
          )}
          {trigger === 'no_reply' && (
            <p className="text-xs text-[var(--text-muted)]">
              Once per silence: they are caught again only after they write and go quiet again. More
              than 24 hours after their last message, only a template can be sent.
            </p>
          )}
          {trigger === 'quiet' && (
            <Input
              label="Days since they last wrote"
              type="number"
              min={1}
              max={365}
              value={String(config.days ?? '')}
              onChange={(e) => set({ days: Number(e.target.value) || 1 })}
            />
          )}
          {trigger === 'field_date' && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                label="Date field"
                options={fieldList
                  .filter((f) => f.type === 'DATE')
                  .map((f) => ({ value: f.key, label: f.label }))}
                value={String(config.key ?? '')}
                onChange={(v) => set({ key: v })}
                placeholder="Pick a date field"
              />
              <Input
                label="Days before it (− after)"
                type="number"
                min={-365}
                max={365}
                value={String(config.days ?? 0)}
                onChange={(e) => set({ days: Number(e.target.value) || 0 })}
              />
              <Select
                label="From"
                options={HOURS}
                value={String(config.hour ?? 9)}
                onChange={(v) => set({ hour: Number(v) })}
                clearable={false}
              />
            </div>
          )}
        </section>

        {/* ── If ── */}
        <section className="space-y-2 rounded-lg border border-[var(--border)] p-3">
          <p className="text-sm font-semibold text-[var(--text)]">If (optional)</p>
          <p className="text-xs text-[var(--text-muted)]">
            The contact must match these at that moment, as a campaign&apos;s audience does.
          </p>
          <SegmentRulesBuilder
            rules={rules}
            op={op}
            onChange={setRules}
            onOpChange={setOp}
            campaignOptions={campaignList.map((c) => ({ value: c.id, label: c.name }))}
          />
        </section>

        {/* ── Then ── */}
        <section className="space-y-3 rounded-lg border border-[var(--border)] p-3">
          <p className="text-sm font-semibold text-[var(--text)]">Then</p>
          {steps.map((step, i) => (
            <div
              key={i}
              className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3"
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text-muted)]">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <Select
                    options={[...ACTION_OPTIONS]}
                    value={step.type}
                    onChange={(v) => {
                      setStepErrors((e) => ({ ...e, [i]: null }));
                      updateStep(i, { type: v as WaAutomationActionType });
                    }}
                    clearable={false}
                    size="sm"
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  tooltip="Up"
                  disabled={i === 0}
                  onClick={() => moveStep(i, -1)}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  tooltip="Down"
                  disabled={i === steps.length - 1}
                  onClick={() => moveStep(i, 1)}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  tooltip="Remove"
                  onClick={() => {
                    setStepErrors({});
                    setSteps((s) => s.filter((_, j) => j !== i));
                  }}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <StepFields
                step={step}
                index={i}
                onChange={(patch) => updateStep(i, patch)}
                onError={(err) => setStepErrors((e) => ({ ...e, [i]: err }))}
                fields={fieldList.map((f) => ({ value: f.key, label: f.label }))}
                agents={agentOptions}
                teams={teamOptions}
                bots={(bots?.data ?? []).map((b) => ({ value: b.id, label: b.name }))}
                drips={campaignList
                  .filter((c) => c.type === 'SEQUENCE')
                  .map((c) => ({ value: c.id, label: `${c.name} (${c.status.toLowerCase()})` }))}
              />
              {stepErrors[i] && <p className="text-xs text-[var(--error)]">{stepErrors[i]}</p>}
            </div>
          ))}
          {steps.length < 20 && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setSteps((s) => [...s, { type: 'add_tag', tag: '' }])}
            >
              Add a step
            </Button>
          )}
          <p className="text-[11px] text-[var(--text-muted)]">
            Texts can use {'{{name}}'}, {'{{phone}}'}, {'{{attr.key}}'}, {'{{score}}'}, {'{{text}}'}{' '}
            (what they wrote) and {'{{answers.field}}'} (a form&apos;s answers), with a fallback
            after a pipe: {'{{name|there}}'}. A failed step stops the run.
          </p>
        </section>

        {/* ── How often ── */}
        <section className="grid items-end gap-3 sm:grid-cols-2">
          <Checkbox
            id="wa-automation-once"
            label="Only once per contact, ever"
            checked={once}
            onChange={(e) => setOnce(e.target.checked)}
          />
          <Input
            label="Otherwise at most once every (minutes)"
            type="number"
            min={1}
            value={cooldown}
            disabled={once}
            onChange={(e) => setCooldown(e.target.value)}
            placeholder="Every time"
          />
        </section>
      </div>
    </Modal>
  );
}

function StepFields({
  step,
  index,
  onChange,
  onError,
  fields,
  agents,
  teams,
  bots,
  drips,
}: {
  step: WaAutomationAction;
  index: number;
  onChange: (patch: Partial<WaAutomationAction>) => void;
  onError: (error: string | null) => void;
  fields: Array<{ value: string; label: string }>;
  agents: Array<{ value: string; label: string }>;
  teams: Array<{ value: string; label: string }>;
  bots: Array<{ value: string; label: string }>;
  drips: Array<{ value: string; label: string }>;
}) {
  switch (step.type) {
    case 'send_message':
      return (
        <ReplyContentEditor
          id={`wa-automation-step-${index}`}
          area="automations"
          value={step.content ?? null}
          onChange={({ content, error }) => {
            onError(error);
            if (content) onChange({ content });
          }}
          placeholder="Hi {{name|there}}, just checking in…"
          hint="Within 24 hours of their last message any message can go; after that, a template."
        />
      );
    case 'add_tag':
    case 'remove_tag':
      return (
        <Input
          value={step.tag ?? ''}
          maxLength={100}
          onChange={(e) => onChange({ tag: e.target.value })}
          placeholder="Tag"
        />
      );
    case 'set_field':
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          {fields.length > 0 ? (
            <Select
              options={fields}
              value={step.key ?? ''}
              onChange={(v) => onChange({ key: v })}
              placeholder="Contact field"
              searchable
            />
          ) : (
            <Input
              value={step.key ?? ''}
              onChange={(e) => onChange({ key: e.target.value })}
              placeholder="Attribute key"
            />
          )}
          <Input
            value={step.value ?? ''}
            maxLength={1000}
            onChange={(e) => onChange({ value: e.target.value })}
            placeholder="Value, or {{answers.city}}"
          />
        </div>
      );
    case 'set_stage':
      return (
        <Select
          options={LIFECYCLE_STAGES.map((s) => ({ value: s.value, label: s.label }))}
          value={step.stage ?? ''}
          onChange={(v) => onChange({ stage: v })}
          placeholder="Stage"
          clearable={false}
        />
      );
    case 'add_score':
      return (
        <Input
          type="number"
          value={String(step.points ?? '')}
          onChange={(e) => onChange({ points: parseInt(e.target.value, 10) || 0 })}
          placeholder="10 (or -10)"
        />
      );
    case 'add_label':
    case 'remove_label':
      return (
        <Input
          value={step.label ?? ''}
          maxLength={60}
          onChange={(e) => onChange({ label: e.target.value })}
          placeholder="Label"
        />
      );
    case 'assign':
      return (
        <Select
          options={[{ value: 'auto', label: 'Routing (the next free agent)' }, ...agents]}
          value={step.to ?? ''}
          onChange={(v) => onChange({ to: v })}
          placeholder="Assign to"
          searchable
        />
      );
    case 'start_bot':
      return (
        <Select
          options={bots}
          value={step.flowId ?? ''}
          onChange={(v) => onChange({ flowId: v })}
          placeholder={bots.length ? 'Bot flow' : 'No bot flows yet'}
          searchable
        />
      );
    case 'enroll_sequence':
      return (
        <Select
          options={drips}
          value={step.campaignId ?? ''}
          onChange={(v) => onChange({ campaignId: v })}
          placeholder={drips.length ? 'Drip campaign' : 'No drip campaigns yet'}
          searchable
        />
      );
    case 'notify':
      return (
        <div className="space-y-2">
          <Select
            options={[
              { value: 'assignee', label: 'The conversation’s assignee' },
              { value: 'managers', label: 'The managers' },
              { value: 'everyone', label: 'Every agent' },
              ...teams,
              ...agents,
            ]}
            value={step.notify ?? ''}
            onChange={(v) => onChange({ notify: v })}
            placeholder="Whom"
            searchable
          />
          <Textarea
            value={step.message ?? ''}
            rows={2}
            maxLength={1000}
            onChange={(e) => onChange({ message: e.target.value })}
            placeholder="{{name}} submitted the form: {{answers.need}}"
          />
        </div>
      );
    case 'webhook':
      return (
        <Input
          value={step.url ?? ''}
          maxLength={2048}
          onChange={(e) => onChange({ url: e.target.value })}
          placeholder="https://example.com/hooks/whatsapp"
          helperText="POSTed as JSON: the automation, the contact (fields, tags, score) and what happened. HTTPS, public hosts only."
        />
      );
    case 'wait':
      return (
        <DurationInput
          label="Wait for"
          minutes={step.minutes ?? 60}
          onChange={(m) => onChange({ minutes: m })}
        />
      );
    default:
      return null;
  }
}

/* ── Runs ── */

function RunsModal({
  automation,
  canEdit,
  onClose,
}: {
  automation: WaAutomation;
  canEdit: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ['wa-automation-runs', automation.id, status],
    queryFn: () => svc.listAutomationRuns(automation.id, status || undefined),
    refetchInterval: 15_000,
  });
  const runs = data?.data ?? [];
  const cancel = useMutation({
    mutationFn: (runId: string) => svc.cancelAutomationRun(runId),
    onSuccess: () => {
      showToast.success('Run stopped');
      qc.invalidateQueries({ queryKey: ['wa-automation-runs', automation.id] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The run could not be stopped')),
  });
  const contactName = (r: WaAutomationRun) =>
    r.contact.name || r.contact.profileName || r.contact.phone || 'Contact';

  return (
    <Modal isOpen onClose={onClose} title={`Runs: ${automation.name}`} size="lg">
      <div className="space-y-3">
        <div className="w-48">
          <Select
            options={[
              { value: '', label: 'Every run' },
              ...Object.entries(RUN_STATUS).map(([value, s]) => ({ value, label: s.label })),
            ]}
            value={status}
            onChange={setStatus}
            clearable={false}
            size="sm"
          />
        </div>
        {isLoading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading runs…</p>
        ) : runs.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">No runs yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {runs.map((r) => {
              const s = RUN_STATUS[r.status] ?? RUN_STATUS.done;
              return (
                <li key={r.id} className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                        s.className,
                      )}
                    >
                      {s.label}
                    </span>
                    {r.conversationId ? (
                      <Link
                        href={`${INBOX_PATH}?${OPEN_CONV_PARAM}=${encodeURIComponent(r.conversationId)}`}
                        className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--text)] hover:underline"
                      >
                        {contactName(r)}
                      </Link>
                    ) : (
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--text)]">
                        {contactName(r)}
                      </span>
                    )}
                    <span className="text-xs text-[var(--text-muted)]">{fmt(r.createdAt)}</span>
                    {r.status === 'waiting' && (
                      <span className="text-xs text-amber-700">until {fmt(r.resumeAt)}</span>
                    )}
                    {r.log && r.log.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setOpen(open === r.id ? null : r.id)}
                        className="text-xs font-medium text-[var(--primary)] hover:underline"
                      >
                        {open === r.id ? 'Hide steps' : 'Steps'}
                      </button>
                    )}
                    {canEdit && (r.status === 'waiting' || r.status === 'running') && (
                      <Button
                        variant="ghost"
                        size="sm"
                        isLoading={cancel.isPending && cancel.variables === r.id}
                        onClick={() => cancel.mutate(r.id)}
                      >
                        Stop
                      </Button>
                    )}
                  </div>
                  {r.error && <p className="mt-1 text-xs text-[var(--error)]">{r.error}</p>}
                  {open === r.id && r.log && (
                    <ol className="mt-1 space-y-0.5 text-xs">
                      {r.log.map((l, i) => (
                        <li
                          key={i}
                          className={l.ok ? 'text-[var(--text-secondary)]' : 'text-[var(--error)]'}
                        >
                          {l.step + 1}. {actionLabel(l.type)}
                          {l.note ? `: ${l.note}` : ''}
                        </li>
                      ))}
                    </ol>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-[11px] text-[var(--text-muted)]">Runs are kept for 90 days.</p>
      </div>
    </Modal>
  );
}
