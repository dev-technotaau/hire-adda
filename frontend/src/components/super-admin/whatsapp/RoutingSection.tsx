'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Headset, Pencil, Plus, Route, Save, Timer, Trash2 } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import { WA_LANGUAGES, languageName } from '@/lib/wa-languages';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type {
  WaRoutingAgent,
  WaAgentStatus,
  WaAssignmentRule,
  WaRoutingStrategy,
  WaSettings,
} from '@/types/whatsapp';

const STATUS_OPTIONS = [
  { value: 'ONLINE', label: 'Online' },
  { value: 'AWAY', label: 'Away' },
  { value: 'OFFLINE', label: 'Offline' },
];
const TRIGGER_OPTIONS = [
  {
    value: 'needs_human',
    label: 'When a chat needs a person (nothing automatic answered it, or a hand-off)',
  },
  { value: 'new_chat', label: 'Every new chat, at once' },
];
const STRATEGY_OPTIONS = [
  { value: 'round_robin', label: 'In turn (round-robin)' },
  { value: 'least_busy', label: 'Least busy first' },
];
const STRATEGY_LABEL: Record<WaRoutingStrategy, string> = {
  round_robin: 'in turn',
  least_busy: 'least busy first',
};
const CSAT_OPTIONS = [
  { value: '', label: 'Off' },
  { value: '1', label: 'A rating of 1' },
  { value: '2', label: 'A rating of 2 or lower' },
  { value: '3', label: 'A rating of 3 or lower' },
];

const splitList = (v: string): string[] =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
const minutesOrNull = (v: string): number | null => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Agents, routing and SLAs: who takes new chats (online agents, by rules or in
 * turn, up to each one's cap), how fast a reply is due, and who hears of a
 * breach or a low rating.
 */
export default function RoutingSection() {
  const { can } = usePermissions();
  return (
    <section className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <Route className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Agents, routing and SLAs
        </h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          New chats go to an agent who is online and under their limit, by your rules or in turn.
          Each agent sets themselves online or away in the inbox, and closing the inbox sets them
          offline. Reply targets warn the assignee before a chat is overdue and tell the managers
          when it is.
        </p>
      </div>
      <RoutingSettingsCard canEdit={can(PERM.WA_SETTINGS_EDIT)} />
      <AgentsCard canManage={can(PERM.WA_INBOX_ASSIGN)} />
      <RulesCard canManage={can(PERM.WA_INBOX_ASSIGN)} />
    </section>
  );
}

/* ── Routing and SLA settings ── */

function RoutingSettingsCard({ canEdit }: { canEdit: boolean }) {
  const { data } = useQuery({ queryKey: ['wa-settings'], queryFn: () => svc.getSettings() });
  const settings = data?.data;
  if (!settings) {
    return <div className="h-40 animate-pulse rounded-xl border border-[var(--border)] bg-white" />;
  }
  // Remounted when the stored values change, so the form shows them
  const stamp = JSON.stringify([
    settings.autoAssignEnabled,
    settings.autoAssignTrigger,
    settings.autoAssignOnlineOnly,
    settings.slaFirstResponseMinutes,
    settings.slaNextResponseMinutes,
    settings.slaWarnPercent,
    settings.slaBusinessHoursOnly,
    settings.slaReassignOnBreach,
    settings.csatAlertMax,
  ]);
  return <RoutingSettingsForm key={stamp} settings={settings} canEdit={canEdit} />;
}

function RoutingSettingsForm({ settings, canEdit }: { settings: WaSettings; canEdit: boolean }) {
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(!!settings.autoAssignEnabled);
  const [trigger, setTrigger] = useState<string>(settings.autoAssignTrigger ?? 'needs_human');
  const [onlineOnly, setOnlineOnly] = useState(settings.autoAssignOnlineOnly ?? true);
  const [first, setFirst] = useState(String(settings.slaFirstResponseMinutes ?? ''));
  const [next, setNext] = useState(String(settings.slaNextResponseMinutes ?? ''));
  const [warn, setWarn] = useState(String(settings.slaWarnPercent ?? 80));
  const [hoursOnly, setHoursOnly] = useState(!!settings.slaBusinessHoursOnly);
  const [reassign, setReassign] = useState(!!settings.slaReassignOnBreach);
  const [csat, setCsat] = useState(settings.csatAlertMax ? String(settings.csatAlertMax) : '');

  const save = useMutation({
    mutationFn: () =>
      svc.updateSettings({
        autoAssignEnabled: enabled,
        autoAssignTrigger: trigger as WaSettings['autoAssignTrigger'],
        autoAssignOnlineOnly: onlineOnly,
        slaFirstResponseMinutes: minutesOrNull(first),
        slaNextResponseMinutes: minutesOrNull(next),
        slaWarnPercent: Math.min(95, Math.max(10, parseInt(warn, 10) || 80)),
        slaBusinessHoursOnly: hoursOnly,
        slaReassignOnBreach: reassign,
        csatAlertMax: csat ? Number(csat) : null,
      }),
    onSuccess: () => {
      showToast.success('Routing and SLAs saved');
      qc.invalidateQueries({ queryKey: ['wa-settings'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The settings could not be saved')),
  });

  return (
    <div className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
      <fieldset disabled={!canEdit} className="space-y-3">
        <legend className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
          <Headset className="h-4 w-4" aria-hidden="true" /> Routing
        </legend>
        <Checkbox
          id="wa-auto-assign"
          label="Give new chats to agents automatically"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="When"
            options={TRIGGER_OPTIONS}
            value={trigger}
            onChange={setTrigger}
            clearable={false}
            disabled={!enabled || !canEdit}
          />
          <div className="flex items-end pb-2">
            <Checkbox
              id="wa-auto-assign-online"
              label="Only to agents who are online"
              checked={onlineOnly}
              onChange={(e) => setOnlineOnly(e.target.checked)}
              disabled={!enabled || !canEdit}
            />
          </div>
        </div>
      </fieldset>

      <fieldset disabled={!canEdit} className="space-y-3 border-t border-[var(--border)] pt-4">
        <legend className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
          <Timer className="h-4 w-4" aria-hidden="true" /> Reply targets (SLA)
        </legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <Input
            label="First reply within (minutes)"
            type="number"
            min={1}
            max={10080}
            value={first}
            onChange={(e) => setFirst(e.target.value)}
            placeholder="No target"
          />
          <Input
            label="Later replies within (minutes)"
            type="number"
            min={1}
            max={10080}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            placeholder="No target"
          />
          <Input
            label="Warn the assignee at (%)"
            type="number"
            min={10}
            max={95}
            value={warn}
            onChange={(e) => setWarn(e.target.value)}
            helperText="Of the target"
          />
        </div>
        <Checkbox
          id="wa-sla-hours"
          label="Count only business hours"
          checked={hoursOnly}
          onChange={(e) => setHoursOnly(e.target.checked)}
        />
        <Checkbox
          id="wa-sla-reassign"
          label="Give an overdue chat to another agent"
          checked={reassign}
          onChange={(e) => setReassign(e.target.checked)}
        />
        <Select
          label="Tell the managers about a low rating"
          options={CSAT_OPTIONS}
          value={csat}
          onChange={setCsat}
          clearable={false}
          disabled={!canEdit}
          helperText="The assignee is told too. Managers are marked in the agents list below; with none marked, every agent is told."
        />
      </fieldset>

      {canEdit && (
        <div className="flex justify-end">
          <Button
            leftIcon={<Save className="h-4 w-4" />}
            isLoading={save.isPending}
            onClick={() => save.mutate()}
          >
            Save routing and SLAs
          </Button>
        </div>
      )}
    </div>
  );
}

/* ── Agents ── */

function AgentsCard({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['wa-routing-agents'],
    queryFn: () => svc.listRoutingAgents(),
  });
  const agents = data?.data ?? [];
  const update = useMutation({
    mutationFn: (vars: { id: string; patch: Parameters<typeof svc.updateRoutingAgent>[1] }) =>
      svc.updateRoutingAgent(vars.id, vars.patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['wa-routing-agents'] }),
    onError: (e) => showToast.error(errorMessage(e, 'The agent could not be changed')),
  });

  return (
    <div className="rounded-xl border border-[var(--border)] bg-white">
      <div className="border-b border-[var(--border)] px-4 py-3">
        <p className="text-sm font-semibold text-[var(--text)]">Agents</p>
        <p className="text-xs text-[var(--text-muted)]">
          Everyone chats can be assigned to. A limit of 0 means no limit; languages and labels let
          rules and routing pick the right person.
        </p>
        {agents.length > 0 && !agents.some((a) => a.isManager) && (
          <p className="mt-1 text-xs text-amber-700">
            Nobody is marked a manager, so overdue chats and low ratings are told to every agent.
          </p>
        )}
      </div>
      {isLoading ? (
        <p className="p-4 text-sm text-[var(--text-muted)]">Loading agents…</p>
      ) : agents.length === 0 ? (
        <p className="p-4 text-sm text-[var(--text-muted)]">Nobody can be assigned chats yet.</p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {agents.map((a) => (
            <AgentRow
              key={a.id}
              agent={a}
              canManage={canManage}
              onPatch={(patch) => update.mutate({ id: a.id, patch })}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function AgentRow({
  agent,
  canManage,
  onPatch,
}: {
  agent: WaRoutingAgent;
  canManage: boolean;
  onPatch: (patch: Parameters<typeof svc.updateRoutingAgent>[1]) => void;
}) {
  const [cap, setCap] = useState(String(agent.maxOpenChats));
  const [skills, setSkills] = useState(agent.skills.join(', '));
  return (
    <li className="grid gap-3 px-4 py-3 lg:grid-cols-[minmax(0,1.2fr)_9rem_6rem_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-[var(--text)]">{agent.name}</p>
        <p className="text-[11px] text-[var(--text-muted)]">
          {agent.openChats ?? 0} open
          {agent.maxOpenChats > 0 ? ` of ${agent.maxOpenChats}` : ''}
          {agent.isManager ? ' · manager' : ''}
          {!agent.isActive ? ' · out of routing' : ''}
        </p>
      </div>
      <Select
        label="Status"
        size="sm"
        options={STATUS_OPTIONS}
        value={agent.status}
        onChange={(v) => onPatch({ status: v as WaAgentStatus })}
        clearable={false}
        disabled={!canManage}
      />
      <Input
        label="Limit"
        type="number"
        inputSize="sm"
        min={0}
        max={500}
        value={cap}
        disabled={!canManage}
        onChange={(e) => setCap(e.target.value)}
        onBlur={() => {
          const n = Math.max(0, Math.min(500, parseInt(cap, 10) || 0));
          if (n !== agent.maxOpenChats) onPatch({ maxOpenChats: n });
        }}
      />
      <Select
        label="Languages"
        size="sm"
        multiple
        options={[...WA_LANGUAGES]}
        value={agent.languages}
        onChange={(v) => onPatch({ languages: v })}
        placeholder="Any"
        disabled={!canManage}
      />
      <Input
        label="Labels they handle"
        inputSize="sm"
        value={skills}
        disabled={!canManage}
        placeholder="billing, vip"
        onChange={(e) => setSkills(e.target.value)}
        onBlur={() => {
          const next = splitList(skills).map((s) => s.toLowerCase());
          if (next.join(',') !== agent.skills.join(',')) onPatch({ skills: next });
        }}
      />
      <div className="flex flex-col gap-1.5 pb-1">
        <Checkbox
          id={`agent-${agent.id}-manager`}
          label="Manager"
          checked={agent.isManager}
          disabled={!canManage}
          onChange={(e) => onPatch({ isManager: e.target.checked })}
        />
        <Checkbox
          id={`agent-${agent.id}-active`}
          label="In routing"
          checked={agent.isActive}
          disabled={!canManage}
          onChange={(e) => onPatch({ isActive: e.target.checked })}
        />
      </div>
    </li>
  );
}

/* ── Rules ── */

function RulesCard({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['wa-routing-rules'],
    queryFn: () => svc.listRoutingRules(),
    enabled: canManage,
  });
  const { data: agentsData } = useQuery({
    queryKey: ['wa-routing-agents'],
    queryFn: () => svc.listRoutingAgents(),
  });
  const agents = agentsData?.data ?? [];
  const rules = data?.data ?? [];
  const [editing, setEditing] = useState<WaAssignmentRule | 'new' | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => svc.deleteRoutingRule(id),
    onSuccess: () => {
      showToast.success('Rule deleted');
      qc.invalidateQueries({ queryKey: ['wa-routing-rules'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The rule could not be deleted')),
  });

  if (!canManage) return null;
  const agentName = new Map(agents.map((a) => [a.id, a.name]));

  return (
    <div className="rounded-xl border border-[var(--border)] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-[var(--text)]">Routing rules</p>
          <p className="text-xs text-[var(--text-muted)]">
            The first rule (highest priority) that matches a chat decides who shares it. A chat no
            rule matches goes to every agent in turn.
          </p>
        </div>
        <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
          New rule
        </Button>
      </div>
      {isLoading ? (
        <p className="p-4 text-sm text-[var(--text-muted)]">Loading rules…</p>
      ) : rules.length === 0 ? (
        <p className="p-4 text-sm text-[var(--text-muted)]">
          No rules: chats go to everyone in turn.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-[var(--text)]">
                  {r.name}
                  <Badge variant="neutral" size="sm">
                    priority {r.priority}
                  </Badge>
                  {!r.isActive && (
                    <Badge variant="neutral" size="sm">
                      off
                    </Badge>
                  )}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {[
                    r.matchLabels.length ? `labels ${r.matchLabels.join(', ')}` : null,
                    r.matchLanguages.length
                      ? `in ${r.matchLanguages.map(languageName).join(', ')}`
                      : null,
                    r.matchChannelIds.length ? `${r.matchChannelIds.length} number(s)` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Every chat'}
                  {' → '}
                  {r.agentIds.length
                    ? r.agentIds.map((id) => agentName.get(id) ?? 'someone').join(', ')
                    : 'every agent'}
                  {`, ${STRATEGY_LABEL[r.strategy] ?? r.strategy}`}
                </p>
              </div>
              <div className="flex shrink-0 gap-0.5">
                <Button variant="ghost" size="icon" tooltip="Edit" onClick={() => setEditing(r)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  tooltip="Delete"
                  isLoading={remove.isPending && remove.variables === r.id}
                  onClick={async () => {
                    const ok = await confirmDialog({
                      title: `Delete "${r.name}"?`,
                      message: 'Chats it matched go to the next rule, or to everyone in turn.',
                      confirmLabel: 'Delete',
                      variant: 'danger',
                    });
                    if (ok) remove.mutate(r.id);
                  }}
                >
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <RuleModal
          rule={editing === 'new' ? null : editing}
          agents={agents}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            qc.invalidateQueries({ queryKey: ['wa-routing-rules'] });
          }}
        />
      )}
    </div>
  );
}

function RuleModal({
  rule,
  agents,
  onClose,
  onSaved,
}: {
  rule: WaAssignmentRule | null;
  agents: WaRoutingAgent[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(rule?.name ?? '');
  const [priority, setPriority] = useState(String(rule?.priority ?? 0));
  const [active, setActive] = useState(rule?.isActive ?? true);
  const [labels, setLabels] = useState((rule?.matchLabels ?? []).join(', '));
  const [languages, setLanguages] = useState<string[]>(rule?.matchLanguages ?? []);
  const [channels, setChannels] = useState<string[]>(rule?.matchChannelIds ?? []);
  const [strategy, setStrategy] = useState<string>(rule?.strategy ?? 'round_robin');
  const [agentIds, setAgentIds] = useState<string[]>(rule?.agentIds ?? []);
  const { data: channelsData } = useQuery({
    queryKey: ['wa-channels'],
    queryFn: () => svc.listChannels(),
    retry: false,
  });
  const channelOptions = (channelsData?.data ?? []).map((c) => ({
    value: c.id,
    label: c.displayName ? `${c.displayName} (${c.displayPhone})` : c.displayPhone,
  }));

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        priority: parseInt(priority, 10) || 0,
        isActive: active,
        matchLabels: splitList(labels).map((l) => l.toLowerCase()),
        matchLanguages: languages,
        matchChannelIds: channels,
        strategy: strategy as WaRoutingStrategy,
        agentIds,
      };
      return rule ? svc.updateRoutingRule(rule.id, body) : svc.createRoutingRule(body);
    },
    onSuccess: () => {
      showToast.success(rule ? 'Rule saved' : 'Rule made');
      onSaved();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The rule could not be saved')),
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={rule ? `Edit "${rule.name}"` : 'New routing rule'}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
          <Input
            label="Name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="Priority"
            type="number"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            helperText="Highest first"
          />
        </div>
        <p className="text-xs font-semibold text-[var(--text-secondary)]">
          The chats it takes (leave a box empty for any)
        </p>
        <Input
          label="With any of these labels"
          value={labels}
          onChange={(e) => setLabels(e.target.value)}
          placeholder="billing, vip"
        />
        <Select
          label="In any of these languages"
          multiple
          options={[...WA_LANGUAGES]}
          value={languages}
          onChange={setLanguages}
          placeholder="Any language"
        />
        {channelOptions.length > 1 && (
          <Select
            label="On any of these numbers"
            multiple
            options={channelOptions}
            value={channels}
            onChange={setChannels}
            placeholder="Any number"
          />
        )}
        <p className="text-xs font-semibold text-[var(--text-secondary)]">Who shares them</p>
        <Select
          label="Agents"
          multiple
          options={agents.map((a) => ({ value: a.id, label: a.name }))}
          value={agentIds}
          onChange={setAgentIds}
          placeholder="Every agent"
          searchable
        />
        <Select
          label="How"
          options={STRATEGY_OPTIONS}
          value={strategy}
          onChange={setStrategy}
          clearable={false}
        />
        <Checkbox
          id="wa-rule-active"
          label="On"
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
        />
      </div>
    </Modal>
  );
}
