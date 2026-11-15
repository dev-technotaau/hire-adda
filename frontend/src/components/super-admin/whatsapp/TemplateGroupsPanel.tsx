'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, FolderKanban, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaTemplateGroup } from '@/types/whatsapp';
import type { ApiError } from '@/types/api';
import { formatNumber } from '@/lib/utils';

const errText = (e: unknown, fallback: string) => (e as unknown as ApiError)?.message || fallback;

function GroupModal({
  group,
  takenBy,
  onClose,
}: {
  group: WaTemplateGroup | null;
  /** Meta template id → the group that already holds it (a template is in one group) */
  takenBy: Map<string, string>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState(group?.name ?? '');
  const [description, setDescription] = useState(group?.description ?? '');
  const [filter, setFilter] = useState('');
  const original = new Set(group?.templates.map((t) => t.id).filter((x): x is string => !!x));
  const [chosen, setChosen] = useState<Set<string>>(new Set(original));

  const { data, isLoading } = useQuery({
    queryKey: ['wa-templates-all-submitted'],
    queryFn: () => svc.listTemplates({ limit: 500 }),
  });
  const templates = (data?.data?.items ?? []).filter((t) => t.metaId);
  const shown = templates.filter(
    (t) => !filter.trim() || t.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );

  const mut = useMutation({
    mutationFn: () => {
      if (!group) {
        return svc.createTemplateGroup({
          name: name.trim(),
          description: description.trim() || null,
          templateIds: [...chosen],
        });
      }
      const add = [...chosen].filter((id) => !original.has(id));
      const remove = [...original].filter((id) => !chosen.has(id));
      return svc.updateTemplateGroup(group.id, {
        ...(name.trim() !== group.name ? { name: name.trim() } : {}),
        ...((description.trim() || null) !== group.description
          ? { description: description.trim() || null }
          : {}),
        ...(add.length ? { addTemplateIds: add } : {}),
        ...(remove.length ? { removeTemplateIds: remove } : {}),
      });
    },
    onSuccess: () => {
      showToast.success(group ? 'Group updated' : 'Group created');
      qc.invalidateQueries({ queryKey: ['wa-template-groups'] });
      onClose();
    },
    onError: (e) => showToast.error(errText(e, 'Meta refused the group')),
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={group ? `Edit "${group.name}"` : 'New template group'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => mut.mutate()}
            isLoading={mut.isPending}
            disabled={!name.trim() || chosen.size === 0}
          >
            {group ? 'Save' : 'Create'}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Input
          label="Name"
          value={name}
          maxLength={256}
          onChange={(e) => setName(e.target.value)}
        />
        <Textarea
          label="Description (optional)"
          rows={2}
          maxLength={512}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="space-y-2">
          <p className="text-sm font-medium text-[var(--text)]">
            Templates ({chosen.size} chosen) — each can be in one group only
          </p>
          <Input
            placeholder="Filter by name…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-[var(--border)] p-2">
            {isLoading && <Loader2 className="mx-auto h-4 w-4 animate-spin" />}
            {shown.map((t) => {
              const holder = t.metaId ? takenBy.get(t.metaId) : undefined;
              const elsewhere = !!holder && holder !== group?.id && !chosen.has(t.id);
              return (
                <Checkbox
                  key={t.id}
                  id={`tg-${t.id}`}
                  label={`${t.name} · ${t.language} · ${t.category.toLowerCase()}`}
                  description={
                    elsewhere ? 'In another group — choosing it moves it here' : undefined
                  }
                  checked={chosen.has(t.id)}
                  onChange={(e) =>
                    setChosen((cur) => {
                      const next = new Set(cur);
                      if (e.target.checked) next.add(t.id);
                      else next.delete(t.id);
                      return next;
                    })
                  }
                />
              );
            })}
            {!isLoading && shown.length === 0 && (
              <p className="text-xs text-[var(--text-muted)]">No submitted templates match.</p>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function GroupAnalytics({ groups }: { groups: WaTemplateGroup[] }) {
  const [selected, setSelected] = useState<string[]>(groups.slice(0, 5).map((g) => g.id));
  const [days, setDays] = useState('30');
  const { data, isFetching, isError, error } = useQuery({
    queryKey: ['wa-template-group-analytics', selected.join(','), days],
    queryFn: () => svc.getTemplateGroupAnalytics(selected, Number(days)),
    enabled: selected.length > 0,
  });
  const a = data?.data;
  const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)}%` : '—');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-xs text-[var(--text-muted)]">Groups (up to 10)</p>
          <div className="flex flex-wrap gap-1.5">
            {groups.map((g) => {
              const on = selected.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() =>
                    setSelected((cur) =>
                      on ? cur.filter((x) => x !== g.id) : cur.length >= 10 ? cur : [...cur, g.id],
                    )
                  }
                  className={`rounded-full border px-2.5 py-1 text-xs ${
                    on
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                      : 'border-[var(--border)] text-[var(--text-secondary)]'
                  }`}
                >
                  {g.name}
                </button>
              );
            })}
          </div>
        </div>
        <div className="w-36">
          <Select
            label="Period"
            options={[
              { value: '7', label: '7 days' },
              { value: '30', label: '30 days' },
              { value: '90', label: '90 days' },
            ]}
            value={days}
            onChange={setDays}
            clearable={false}
          />
        </div>
      </div>
      {isFetching && <Loader2 className="h-4 w-4 animate-spin text-[var(--text-muted)]" />}
      {isError && <p className="text-sm text-red-600">{errText(error, 'Meta did not answer')}</p>}
      {a && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-[var(--text-muted)]">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Group</th>
                <th className="py-1.5 pr-3 font-medium">Sent</th>
                <th className="py-1.5 pr-3 font-medium">Delivered</th>
                <th className="py-1.5 pr-3 font-medium">Read</th>
                <th className="py-1.5 pr-3 font-medium">Link clicks</th>
                <th className="py-1.5 font-medium">Spend{a.currency ? ` (${a.currency})` : ''}</th>
              </tr>
            </thead>
            <tbody>
              {a.totals.map((t) => (
                <tr key={t.groupId} className="border-t border-[var(--border)]">
                  <td className="py-1.5 pr-3 font-medium text-[var(--text)]">{t.name}</td>
                  <td className="py-1.5 pr-3">{formatNumber(t.sent)}</td>
                  <td className="py-1.5 pr-3">
                    {formatNumber(t.delivered)}{' '}
                    <span className="text-xs text-[var(--text-muted)]">
                      {pct(t.delivered, t.sent)}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3">
                    {formatNumber(t.read)}{' '}
                    <span className="text-xs text-[var(--text-muted)]">
                      {pct(t.read, t.delivered)}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3">
                    {formatNumber(t.clicked)}
                    {t.uniqueClicked > 0 && (
                      <span className="text-xs text-[var(--text-muted)]">
                        {' '}
                        ({formatNumber(t.uniqueClicked)} people)
                      </span>
                    )}
                  </td>
                  <td className="py-1.5">{t.spend.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            Meta&rsquo;s figures for the last {a.days} days. Reads and clicks are counted for 7 days
            after each send.
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Template groups: templates that serve one purpose, read as one figure —
 * sends, deliveries, reads, link clicks and spend, from Meta.
 */
export default function TemplateGroupsPanel() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<WaTemplateGroup | null | undefined>(undefined);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-template-groups'],
    queryFn: () => svc.listTemplateGroups(),
  });
  const groups = useMemo(() => data?.data?.groups ?? [], [data]);
  const insightsEnabled = data?.data?.insightsEnabled;
  const takenBy = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of groups) for (const t of g.templates) m.set(t.metaId, g.id);
    return m;
  }, [groups]);

  const del = useMutation({
    mutationFn: (id: string) => svc.deleteTemplateGroup(id),
    onSuccess: () => {
      showToast.success('Group deleted — its templates are untouched');
      qc.invalidateQueries({ queryKey: ['wa-template-groups'] });
    },
    onError: (e) => showToast.error(errText(e, 'Could not delete the group')),
  });
  const insights = useMutation({
    mutationFn: () => svc.enableTemplateInsights(),
    onSuccess: () => {
      showToast.success('Template analytics switched on');
      qc.invalidateQueries({ queryKey: ['wa-template-groups'] });
    },
    onError: (e) => showToast.error(errText(e, 'Meta refused')),
  });

  const enableInsights = async () => {
    const ok = await confirmDialog({
      title: 'Switch on template analytics?',
      message:
        'Meta starts collecting per-template and per-group figures for this account. It cannot be switched off again.',
      confirmLabel: 'Switch on',
    });
    if (ok) insights.mutate();
  };

  return (
    <section className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <FolderKanban className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Template groups
        </h2>
        <div className="flex flex-wrap gap-2">
          {groups.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowAnalytics((v) => !v)}
              leftIcon={<BarChart3 className="h-4 w-4" />}
            >
              {showAnalytics ? 'Hide analytics' : 'Group analytics'}
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => setEditing(null)}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            New group
          </Button>
        </div>
      </div>
      <p className="text-xs text-[var(--text-muted)]">
        Gather the templates of one campaign or purpose to read their sends, reads, clicks and spend
        together.
      </p>
      {insightsEnabled === false && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
          Template analytics are off for this account.
          <Button
            size="sm"
            variant="outline"
            onClick={enableInsights}
            isLoading={insights.isPending}
          >
            Switch on
          </Button>
        </div>
      )}
      {isLoading && <Loader2 className="h-4 w-4 animate-spin text-[var(--text-muted)]" />}
      {isError && <p className="text-sm text-red-600">Failed to load the groups.</p>}
      {groups.length > 0 && (
        <ul className="divide-y divide-[var(--border)]">
          {groups.map((g) => (
            <li key={g.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-[var(--text)]">{g.name}</p>
                {g.description && (
                  <p className="text-xs text-[var(--text-muted)]">{g.description}</p>
                )}
                <div className="mt-1 flex flex-wrap gap-1">
                  {g.templates.map((t) => (
                    <Badge key={t.metaId} variant="neutral" size="sm">
                      {t.name}
                      {t.language ? ` · ${t.language}` : ''}
                    </Badge>
                  ))}
                </div>
              </div>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditing(g)}
                  leftIcon={<Pencil className="h-4 w-4" />}
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const ok = await confirmDialog({
                      title: `Delete the group "${g.name}"?`,
                      message: 'Its templates stay as they are. This cannot be undone.',
                      confirmLabel: 'Delete',
                      variant: 'danger',
                    });
                    if (ok) del.mutate(g.id);
                  }}
                  leftIcon={<Trash2 className="h-4 w-4 text-red-600" />}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {showAnalytics && groups.length > 0 && <GroupAnalytics groups={groups} />}
      {editing !== undefined && (
        <GroupModal
          key={editing?.id ?? 'new'}
          group={editing}
          takenBy={takenBy}
          onClose={() => setEditing(undefined)}
        />
      )}
    </section>
  );
}
