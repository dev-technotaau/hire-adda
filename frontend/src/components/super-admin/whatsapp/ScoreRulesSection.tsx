'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Gauge, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { LIFECYCLE_STAGES } from '@/lib/wa-lifecycle';
import {
  SCORE_EVENT_OPTIONS,
  SCORE_LIMIT_OPTIONS,
  describeScoreMatch,
  scoreEventLabel,
} from '@/lib/wa-contact-fields';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaScoreEventName, WaScoreLimit, WaScoreMatch, WaScoreRule } from '@/types/whatsapp';

const RATING_OPTIONS = [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }));

/**
 * Lead scoring: points a contact earns (or loses) when something happens. The
 * score is on every contact (the inbox panel, the contacts list, segments and
 * automations read it), and each change keeps its reason.
 */
export default function ScoreRulesSection() {
  const { can } = usePermissions();
  const canEdit = can(PERM.WA_SETTINGS_EDIT);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['wa-score-rules'],
    queryFn: () => svc.listScoreRules(),
  });
  const rules = data?.data ?? [];
  const [editing, setEditing] = useState<WaScoreRule | 'new' | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['wa-score-rules'] });

  // Names for what rules point at (links, forms, campaigns, fields)
  const { data: links } = useQuery({
    queryKey: ['wa-link-options'],
    queryFn: () => svc.listLinkOptions(),
    enabled: rules.some((r) => r.match?.linkId),
  });
  const { data: flows } = useQuery({
    queryKey: ['wa-flows'],
    queryFn: () => svc.listFlows(),
    enabled: rules.some((r) => r.match?.flowId),
  });
  const { data: fields } = useQuery({
    queryKey: ['wa-contact-fields'],
    queryFn: () => svc.listContactFields(),
  });
  const linkName = new Map((links?.data ?? []).map((l) => [l.id, l.name || l.code]));
  const flowName = new Map((flows?.data ?? []).map((f) => [f.id, f.name]));
  const fieldName = new Map((fields?.data ?? []).map((f) => [f.key, f.label]));

  const toggle = useMutation({
    mutationFn: (r: WaScoreRule) => svc.updateScoreRule(r.id, { isActive: !r.isActive }),
    onSuccess: refresh,
    onError: (e) => showToast.error(errorMessage(e, 'The rule could not be changed')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => svc.deleteScoreRule(id),
    onSuccess: () => {
      showToast.success('Rule deleted; the points it gave stay');
      refresh();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The rule could not be deleted')),
  });

  return (
    <div className="space-y-4">
      <ScoreWindowCard canEdit={canEdit} />
      <div className="rounded-xl border border-[var(--border)] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <Gauge className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Lead scoring rules
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Points for what a contact does. Segments can pick contacts by score (&ldquo;at least
              50&rdquo;), and the contacts list sorts by it.
            </p>
          </div>
          {canEdit && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setEditing('new')}
            >
              New rule
            </Button>
          )}
        </div>
        {isLoading ? (
          <p className="p-4 text-sm text-[var(--text-muted)]">Loading rules…</p>
        ) : rules.length === 0 ? (
          <p className="p-4 text-sm text-[var(--text-muted)]">
            No rules yet: every contact stays at 0 until a rule (or a person) gives points.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {rules.map((r) => {
              const detail = describeScoreMatch(r.match, {
                link: r.match?.linkId ? linkName.get(r.match.linkId) : undefined,
                flow: r.match?.flowId ? flowName.get(r.match.flowId) : undefined,
                field: r.match?.key ? fieldName.get(r.match.key) : undefined,
              });
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span
                    className={cn(
                      'w-14 shrink-0 text-right text-sm font-bold tabular-nums',
                      r.points > 0 ? 'text-emerald-700' : 'text-red-700',
                    )}
                  >
                    {r.points > 0 ? `+${r.points}` : r.points}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-[var(--text)]">
                      {r.name}
                      {!r.isActive && (
                        <Badge variant="neutral" size="sm">
                          off
                        </Badge>
                      )}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {scoreEventLabel(r.event)}
                      {detail ? ` (${detail})` : ''} ·{' '}
                      {SCORE_LIMIT_OPTIONS.find((o) => o.value === r.limit)?.label.toLowerCase()}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        isLoading={toggle.isPending && toggle.variables?.id === r.id}
                        onClick={() => toggle.mutate(r)}
                      >
                        {r.isActive ? 'Turn off' : 'Turn on'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        tooltip="Edit"
                        onClick={() => setEditing(r)}
                      >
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
                            message: 'Points it already gave stay on the contacts.',
                            confirmLabel: 'Delete',
                            variant: 'danger',
                          });
                          if (ok) remove.mutate(r.id);
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-red-600" />
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {editing && (
          <ScoreRuleModal
            rule={editing === 'new' ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              refresh();
            }}
          />
        )}
      </div>
    </div>
  );
}

/** How long points count: forever, or the last N days */
function ScoreWindowCard({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['wa-settings'], queryFn: () => svc.getSettings() });
  const current = data?.data?.scoreWindowDays ?? null;
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? (current ? String(current) : '');
  const save = useMutation({
    mutationFn: () => {
      const n = parseInt(value, 10);
      return svc.updateSettings({ scoreWindowDays: Number.isFinite(n) && n > 0 ? n : null });
    },
    onSuccess: () => {
      showToast.success('Saved');
      setDraft(null);
      qc.invalidateQueries({ queryKey: ['wa-settings'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The setting could not be saved')),
  });
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[var(--border)] bg-white px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[var(--text)]">How long points count</p>
        <p className="text-xs text-[var(--text-muted)]">
          Empty: points count forever. A number of days: older points stop counting (checked once a
          day), so a score shows recent interest.
        </p>
      </div>
      <div className="w-32">
        <Input
          type="number"
          min={1}
          max={3650}
          value={value}
          disabled={!canEdit}
          placeholder="Forever"
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Days points count for"
        />
      </div>
      {canEdit && (
        <Button
          size="sm"
          leftIcon={<Save className="h-4 w-4" />}
          disabled={draft === null}
          isLoading={save.isPending}
          onClick={() => save.mutate()}
        >
          Save
        </Button>
      )}
    </div>
  );
}

function ScoreRuleModal({
  rule,
  onClose,
  onSaved,
}: {
  rule: WaScoreRule | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(rule?.name ?? '');
  const [event, setEvent] = useState<WaScoreEventName>(rule?.event ?? 'message_received');
  const [match, setMatch] = useState<WaScoreMatch>(rule?.match ?? {});
  const [points, setPoints] = useState(String(rule?.points ?? 5));
  const [limit, setLimit] = useState<WaScoreLimit>(rule?.limit ?? 'each');
  const [active, setActive] = useState(rule?.isActive ?? true);
  const set = (patch: Partial<WaScoreMatch>) => setMatch((m) => ({ ...m, ...patch }));

  const { data: links } = useQuery({
    queryKey: ['wa-link-options'],
    queryFn: () => svc.listLinkOptions(),
    enabled: event === 'link_clicked',
  });
  const { data: flows } = useQuery({
    queryKey: ['wa-flows'],
    queryFn: () => svc.listFlows(),
    enabled: event === 'flow_submitted',
  });
  const { data: campaigns } = useQuery({
    queryKey: ['wa-campaigns', 'score-rule'],
    queryFn: () => svc.listCampaigns({ limit: 100 }),
    enabled: event === 'campaign_replied',
  });
  const { data: fields } = useQuery({
    queryKey: ['wa-contact-fields'],
    queryFn: () => svc.listContactFields(),
    enabled: event === 'field_changed',
  });

  // Only what the chosen event can match is sent
  const matchFor = (): WaScoreMatch | null => {
    const m: WaScoreMatch = {};
    if (event === 'message_received' && match.text?.trim()) m.text = match.text.trim();
    if (event === 'link_clicked' && match.linkId) m.linkId = match.linkId;
    if (event === 'flow_submitted' && match.flowId) m.flowId = match.flowId;
    if (event === 'campaign_replied' && match.campaignId) m.campaignId = match.campaignId;
    if (event === 'tag_added' && match.tag?.trim()) m.tag = match.tag.trim();
    if (event === 'field_changed' && match.key) {
      m.key = match.key;
      if (match.value?.trim()) m.value = match.value.trim();
    }
    if (event === 'lifecycle_changed' && match.stage) m.stage = match.stage;
    if (event === 'rated') {
      if (typeof match.maxScore === 'number') m.maxScore = match.maxScore;
      if (typeof match.minScore === 'number') m.minScore = match.minScore;
    }
    return Object.keys(m).length ? m : null;
  };
  const pointsN = parseInt(points, 10);
  const valid = name.trim() && Number.isInteger(pointsN) && pointsN !== 0;

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        event,
        match: matchFor(),
        points: pointsN,
        limit,
        isActive: active,
      };
      return rule ? svc.updateScoreRule(rule.id, body) : svc.createScoreRule(body);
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
      title={rule ? `Edit "${rule.name}"` : 'New scoring rule'}
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Input
          label="Name"
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          placeholder="Asked about the price"
        />
        <Select
          label="When the contact…"
          options={[...SCORE_EVENT_OPTIONS]}
          value={event}
          onChange={(v) => setEvent(v as WaScoreEventName)}
          clearable={false}
        />

        {event === 'message_received' && (
          <Input
            label="Only when the message contains (optional)"
            value={match.text ?? ''}
            maxLength={200}
            onChange={(e) => set({ text: e.target.value })}
            placeholder="price"
          />
        )}
        {event === 'link_clicked' && (
          <Select
            label="Which link (optional)"
            options={(links?.data ?? []).map((l) => ({ value: l.id, label: l.name || l.code }))}
            value={match.linkId ?? ''}
            onChange={(v) => set({ linkId: v || undefined })}
            placeholder="Any tracked link"
            searchable
          />
        )}
        {event === 'flow_submitted' && (
          <Select
            label="Which form (optional)"
            options={(flows?.data ?? []).map((f) => ({ value: f.id, label: f.name }))}
            value={match.flowId ?? ''}
            onChange={(v) => set({ flowId: v || undefined })}
            placeholder="Any form"
            searchable
          />
        )}
        {event === 'campaign_replied' && (
          <Select
            label="Which campaign (optional)"
            options={(campaigns?.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }))}
            value={match.campaignId ?? ''}
            onChange={(v) => set({ campaignId: v || undefined })}
            placeholder="Any campaign"
            searchable
          />
        )}
        {event === 'tag_added' && (
          <Input
            label="Which tag (optional)"
            value={match.tag ?? ''}
            maxLength={100}
            onChange={(e) => set({ tag: e.target.value })}
            placeholder="vip"
          />
        )}
        {event === 'field_changed' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Which field"
              options={(fields?.data ?? []).map((f) => ({ value: f.key, label: f.label }))}
              value={match.key ?? ''}
              onChange={(v) => set({ key: v || undefined })}
              placeholder="Any field"
              searchable
            />
            <Input
              label="Set to (optional)"
              value={match.value ?? ''}
              maxLength={200}
              disabled={!match.key}
              onChange={(e) => set({ value: e.target.value })}
            />
          </div>
        )}
        {event === 'lifecycle_changed' && (
          <Select
            label="Which stage (optional)"
            options={LIFECYCLE_STAGES.map((s) => ({ value: s.value, label: s.label }))}
            value={match.stage ?? ''}
            onChange={(v) => set({ stage: v || undefined })}
            placeholder="Any stage"
          />
        )}
        {event === 'rated' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Rating at most (optional)"
              options={RATING_OPTIONS}
              value={match.maxScore ? String(match.maxScore) : ''}
              onChange={(v) => set({ maxScore: v ? Number(v) : undefined })}
              placeholder="Any"
            />
            <Select
              label="Rating at least (optional)"
              options={RATING_OPTIONS}
              value={match.minScore ? String(match.minScore) : ''}
              onChange={(v) => set({ minScore: v ? Number(v) : undefined })}
              placeholder="Any"
            />
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Points"
            type="number"
            min={-1000}
            max={1000}
            value={points}
            onChange={(e) => setPoints(e.target.value)}
            helperText="Negative takes points away"
          />
          <Select
            label="How often"
            options={[...SCORE_LIMIT_OPTIONS]}
            value={limit}
            onChange={(v) => setLimit(v as WaScoreLimit)}
            clearable={false}
          />
        </div>
        <Checkbox
          id="wa-score-rule-active"
          label="On"
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
        />
      </div>
    </Modal>
  );
}
