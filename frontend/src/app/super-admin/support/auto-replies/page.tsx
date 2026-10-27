'use client';

/**
 * Auto-reply rules: what the help desk does by itself when a ticket arrives
 * or a requester replies. Rules run in order; the first that matches and
 * hasn't fired on that ticket wins, so each acts at most once per ticket.
 * The master switch and the per-ticket cap live in Help Desk Settings.
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Pencil, Plus, Trash2 } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Modal from '@/components/ui/Modal';
import Checkbox from '@/components/ui/Checkbox';
import Spinner from '@/components/ui/Spinner';
import EmptyState from '@/components/ui/EmptyState';
import RichTextEditor from '@/components/ui/RichTextEditor';
import MessageBody from '@/components/support/MessageBody';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { ticketService } from '@/services/ticket.service';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import {
  SUPPORT_CATEGORIES,
  SUPPORT_SURFACE_LABELS,
  TICKET_CATEGORY_LABELS,
} from '@/constants/support-categories';
import { isRichTextEmpty } from '@/lib/rich-text';
import { formatRelativeDate } from '@/lib/utils';
import { TICKET_PRIORITY_LABELS } from '@/types/ticket';
import type {
  MacroPlaceholder,
  TicketAudience,
  TicketAutomationRule,
  TicketCategory,
  TicketPriority,
} from '@/types/ticket';
import type { ApiError } from '@/types/api';

const TRIGGERS = [
  { value: 'TICKET_CREATED', label: 'A new ticket arrives' },
  { value: 'REQUESTER_REPLIED', label: 'The requester replies' },
];
const CATEGORY_OPTIONS = SUPPORT_CATEGORIES.map((c) => ({ value: c.value, label: c.label }));
const AUDIENCE_OPTIONS = [
  { value: 'CANDIDATE', label: 'Candidates' },
  { value: 'EMPLOYER', label: 'Employers' },
  { value: 'GUEST', label: 'Guests' },
];
const SURFACE_OPTIONS = Object.entries(SUPPORT_SURFACE_LABELS).map(([value, label]) => ({
  value,
  label,
}));
const PRIORITY_OPTIONS = Object.entries(TICKET_PRIORITY_LABELS).map(([value, label]) => ({
  value,
  label,
}));
const HOURS = [
  { value: 'ANY', label: 'Any time' },
  { value: 'INSIDE', label: 'Only during business hours' },
  { value: 'OUTSIDE', label: 'Only outside business hours' },
];
const SCOPES = [
  { value: 'BOTH', label: 'Subject or message' },
  { value: 'SUBJECT', label: 'Subject only' },
  { value: 'BODY', label: 'Message only' },
];

type Draft = Omit<
  TicketAutomationRule,
  'id' | 'timesFired' | 'lastFiredAt' | 'createdAt' | 'updatedAt' | 'keywords' | 'addTags'
> & {
  id?: string;
  keywords: string;
  addTags: string;
};

const EMPTY: Draft = {
  name: '',
  description: '',
  trigger: 'TICKET_CREATED',
  isActive: true,
  sortOrder: 100,
  categories: [],
  audiences: [],
  surfaces: [],
  priorities: [],
  keywords: '',
  keywordScope: 'BOTH',
  businessHours: 'ANY',
  replyBody: '',
  setPriority: null,
  assignToId: null,
  addTags: '',
};

const split = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

function summary(r: TicketAutomationRule): string {
  const when: string[] = [];
  if (r.categories.length)
    when.push(r.categories.map((c) => TICKET_CATEGORY_LABELS[c] ?? c).join(' / '));
  if (r.audiences.length) when.push(r.audiences.map((a) => a.toLowerCase()).join(' / '));
  if (r.surfaces.length)
    when.push(`from ${r.surfaces.map((s) => SUPPORT_SURFACE_LABELS[s] ?? s).join(' / ')}`);
  if (r.priorities.length)
    when.push(`${r.priorities.map((p) => p.toLowerCase()).join(' / ')} priority`);
  if (r.keywords.length) when.push(`mentions "${r.keywords.slice(0, 3).join('", "')}"`);
  if (r.businessHours !== 'ANY')
    when.push(r.businessHours === 'OUTSIDE' ? 'outside business hours' : 'during business hours');
  return when.length ? when.join(' · ') : 'Every ticket';
}

function RuleEditor({
  draft,
  placeholders,
  agents,
  onClose,
}: {
  draft: Draft;
  placeholders: MacroPlaceholder[];
  agents: Array<{ value: string; label: string }>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [d, setD] = useState<Draft>(draft);
  const save = useMutation({
    mutationFn: () => {
      const payload = {
        name: d.name.trim(),
        description: d.description?.trim() || null,
        trigger: d.trigger,
        isActive: d.isActive,
        sortOrder: Number(d.sortOrder) || 100,
        categories: d.categories,
        audiences: d.audiences,
        surfaces: d.surfaces,
        priorities: d.priorities,
        keywords: split(d.keywords),
        keywordScope: d.keywordScope,
        businessHours: d.businessHours,
        replyBody: d.replyBody && !isRichTextEmpty(d.replyBody) ? d.replyBody : null,
        setPriority: d.setPriority || null,
        assignToId: d.assignToId || null,
        addTags: split(d.addTags),
      };
      return d.id ? ticketService.updateRule(d.id, payload) : ticketService.createRule(payload);
    },
    onSuccess: () => {
      showToast.success(d.id ? 'Rule saved' : 'Rule created');
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.RULES });
      onClose();
    },
    onError: (err) =>
      showToast.error((err as unknown as ApiError)?.message || "The rule couldn't be saved"),
  });
  const hasAction =
    !isRichTextEmpty(d.replyBody) ||
    !!d.setPriority ||
    !!d.assignToId ||
    split(d.addTags).length > 0;

  return (
    <Modal isOpen onClose={onClose} title={d.id ? 'Edit rule' : 'New auto-reply rule'} size="xl">
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Input
              label="Name"
              value={d.name}
              onChange={(e) => setD({ ...d, name: e.target.value })}
              maxLength={120}
            />
          </div>
          <Input
            label="Order"
            type="number"
            value={String(d.sortOrder)}
            onChange={(e) => setD({ ...d, sortOrder: Number(e.target.value) })}
            helperText="Lower runs first"
          />
        </div>
        <Input
          label="What it's for (optional)"
          value={d.description ?? ''}
          onChange={(e) => setD({ ...d, description: e.target.value })}
          maxLength={500}
        />

        <div className="rounded-lg border border-[var(--border)] p-4">
          <p className="mb-3 text-sm font-semibold text-[var(--text)]">When</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Trigger"
              options={TRIGGERS}
              value={d.trigger}
              onChange={(v) => setD({ ...d, trigger: (v || 'TICKET_CREATED') as Draft['trigger'] })}
              clearable={false}
            />
            <Select
              label="Timing"
              options={HOURS}
              value={d.businessHours}
              onChange={(v) =>
                setD({ ...d, businessHours: (v || 'ANY') as Draft['businessHours'] })
              }
              clearable={false}
            />
            <Select
              label="Topics"
              multiple
              options={CATEGORY_OPTIONS}
              value={d.categories}
              onChange={(v) => setD({ ...d, categories: v as TicketCategory[] })}
              placeholder="Any topic"
              searchable
            />
            <Select
              label="From"
              multiple
              options={AUDIENCE_OPTIONS}
              value={d.audiences}
              onChange={(v) => setD({ ...d, audiences: v as TicketAudience[] })}
              placeholder="Anyone"
            />
            <Select
              label="Sent from"
              multiple
              options={SURFACE_OPTIONS}
              value={d.surfaces}
              onChange={(v) => setD({ ...d, surfaces: v as string[] })}
              placeholder="Any form"
            />
            <Select
              label="Priority"
              multiple
              options={PRIORITY_OPTIONS}
              value={d.priorities}
              onChange={(v) => setD({ ...d, priorities: v as TicketPriority[] })}
              placeholder="Any priority"
            />
            <Input
              label="Mentions any of"
              value={d.keywords}
              onChange={(e) => setD({ ...d, keywords: e.target.value })}
              placeholder="refund, deducted"
              helperText="Comma-separated; leave empty to skip"
            />
            <Select
              label="Look in"
              options={SCOPES}
              value={d.keywordScope}
              onChange={(v) => setD({ ...d, keywordScope: (v || 'BOTH') as Draft['keywordScope'] })}
              clearable={false}
            />
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border)] p-4">
          <p className="mb-3 text-sm font-semibold text-[var(--text)]">Then</p>
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-2 lg:col-span-2">
              <span className="block text-sm font-medium text-[var(--text)]">Reply (optional)</span>
              <RichTextEditor
                value={d.replyBody ?? ''}
                onChange={(v) => setD({ ...d, replyBody: v })}
                placeholder="Hi {{requester.firstName}}, …"
              />
              <div className="grid gap-3 sm:grid-cols-3">
                <Select
                  label="Set priority"
                  options={[{ value: '', label: 'No change' }, ...PRIORITY_OPTIONS]}
                  value={d.setPriority ?? ''}
                  onChange={(v) =>
                    setD({ ...d, setPriority: (v || null) as TicketPriority | null })
                  }
                  clearable={false}
                />
                <Select
                  label="Assign to"
                  options={[{ value: '', label: 'Nobody' }, ...agents]}
                  value={d.assignToId ?? ''}
                  onChange={(v) => setD({ ...d, assignToId: v || null })}
                  searchable
                  clearable={false}
                />
                <Input
                  label="Add tags"
                  value={d.addTags}
                  onChange={(e) => setD({ ...d, addTags: e.target.value })}
                  placeholder="payment"
                />
              </div>
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                Placeholders
              </p>
              <ul data-lenis-prevent className="max-h-72 space-y-1 overflow-y-auto">
                {placeholders.map((p) => (
                  <li key={p.key} className="text-[11px]">
                    <span className="font-mono text-[var(--text)]">{`{{${p.key}}}`}</span>
                    <span className="block text-[var(--text-muted)]">{p.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <Checkbox
          label="Active"
          checked={d.isActive}
          onChange={(e) => setD({ ...d, isActive: e.target.checked })}
        />
        <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-4">
          <p className="text-xs text-[var(--text-muted)]">
            {hasAction ? '' : 'Add a reply or at least one action.'}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              onClick={() => save.mutate()}
              isLoading={save.isPending}
              disabled={d.name.trim().length < 2 || !hasAction}
            >
              Save rule
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default function AutoRepliesPage() {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canManage = can(PERM.SUPPORT_AUTOMATION_MANAGE);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.RULES,
    queryFn: () => ticketService.listRules(),
  });
  const { data: settingsData } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.SETTINGS,
    queryFn: () => ticketService.getSettings(),
    enabled: can(PERM.SUPPORT_SETTINGS_VIEW),
    retry: false,
  });
  const { data: agentsData } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.AGENTS,
    queryFn: () => ticketService.listAgents(),
    enabled: canManage,
    retry: false,
  });
  const agents = (agentsData?.data ?? []).map((a) => ({
    value: a.id,
    label: `${a.firstName || ''} ${a.lastName || ''}`.trim() || a.email,
  }));
  const rules = useMemo(() => data?.data?.items ?? [], [data]);
  const grouped = useMemo(
    () => TRIGGERS.map((t) => ({ ...t, rules: rules.filter((r) => r.trigger === t.value) })),
    [rules],
  );
  const masterOff = settingsData?.data?.settings.autoReply.enabled === false;

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<TicketAutomationRule> }) =>
      ticketService.updateRule(id, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.RULES }),
    onError: (err) =>
      showToast.error((err as unknown as ApiError)?.message || "The rule couldn't be updated"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => ticketService.deleteRule(id),
    onSuccess: () => {
      showToast.success('Rule deleted');
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.RULES });
    },
    onError: (err) =>
      showToast.error((err as unknown as ApiError)?.message || "The rule couldn't be deleted"),
  });

  const edit = (r: TicketAutomationRule) =>
    setEditing({
      ...r,
      description: r.description ?? '',
      replyBody: r.replyBody ?? '',
      keywords: r.keywords.join(', '),
      addTags: r.addTags.join(', '),
    });

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[PERM.SUPPORT_AUTOMATION_VIEW, PERM.SUPPORT_AUTOMATION_MANAGE]}
    >
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Auto-replies</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Automatic replies and actions. Each rule acts at most once per ticket; the first match
              wins.
            </p>
          </div>
          {canManage && (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setEditing({ ...EMPTY })}
            >
              New rule
            </Button>
          )}
        </div>

        {masterOff && (
          <Card className="border-[var(--warning)] bg-[var(--warning-light)] text-sm">
            Auto-replies are switched off for the whole help desk, so no rule runs.{' '}
            <Link
              href={ROUTES.SUPER_ADMIN.SUPPORT_SETTINGS}
              className="text-primary font-medium hover:underline"
            >
              Help desk settings
            </Link>
          </Card>
        )}

        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner size="lg" />
          </div>
        ) : rules.length === 0 ? (
          <EmptyState
            icon={Bot}
            title="No rules yet"
            description="Create a rule to answer common requests straight away."
          />
        ) : (
          grouped.map((g) => (
            <section key={g.value} className="space-y-3">
              <h2 className="text-sm font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                When {g.label.toLowerCase()}
              </h2>
              {g.rules.length === 0 && (
                <p className="text-sm text-[var(--text-muted)]">No rules.</p>
              )}
              {g.rules.map((r) => (
                <Card key={r.id} className={r.isActive ? '' : 'opacity-60'}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-medium text-[var(--text)]">
                        <span className="mr-2 font-mono text-xs text-[var(--text-muted)]">
                          #{r.sortOrder}
                        </span>
                        {r.name}
                      </p>
                      {r.description && (
                        <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                          {r.description}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-[var(--text-muted)]">If: {summary(r)}</p>
                      <p className="text-xs text-[var(--text-muted)]">
                        Then:{' '}
                        {[
                          r.replyBody ? 'reply' : null,
                          r.setPriority ? `priority ${r.setPriority.toLowerCase()}` : null,
                          r.assignToId ? 'assign' : null,
                          r.addTags.length ? `tag #${r.addTags.join(' #')}` : null,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                        Fired {r.timesFired}×
                        {r.lastFiredAt ? `, last ${formatRelativeDate(r.lastFiredAt)}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {r.replyBody && (
                        <button
                          type="button"
                          onClick={() => setPreview(preview === r.id ? null : r.id)}
                          className="text-primary text-xs hover:underline"
                        >
                          {preview === r.id ? 'Hide reply' : 'Show reply'}
                        </button>
                      )}
                      {canManage && (
                        <>
                          <Checkbox
                            label="Active"
                            checked={r.isActive}
                            onChange={() =>
                              update.mutate({ id: r.id, patch: { isActive: !r.isActive } })
                            }
                          />
                          <button
                            type="button"
                            onClick={() => edit(r)}
                            aria-label="Edit"
                            className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete"
                            className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--error)]"
                            onClick={async () => {
                              if (
                                await confirmDialog({
                                  title: `Delete "${r.name}"?`,
                                  message: 'It stops running straight away. This cannot be undone.',
                                  confirmLabel: 'Delete',
                                })
                              ) {
                                remove.mutate(r.id);
                              }
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {preview === r.id && r.replyBody && (
                    <div className="mt-3 rounded-md border border-[var(--border)] bg-[var(--bg-secondary)]/40 p-3 text-sm">
                      <MessageBody html={r.replyBody} />
                    </div>
                  )}
                </Card>
              ))}
            </section>
          ))
        )}
      </div>
      {editing && (
        <RuleEditor
          draft={editing}
          placeholders={data?.data?.placeholders ?? []}
          agents={agents}
          onClose={() => setEditing(null)}
        />
      )}
    </DashboardLayout>
  );
}
