'use client';

/**
 * Canned replies: the library agents insert from the ticket composer (the
 * picker, a "/shortcut", or the suggestions panel). Bodies take
 * {{placeholders}} filled in per ticket; the optional actions apply when
 * the reply is sent. Managing them needs support.macros.manage.
 */

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Pencil, Plus, Search, Trash2 } from 'lucide-react';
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
import { useUrlSearch } from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { QUERY_KEYS } from '@/constants/config';
import { SUPPORT_CATEGORIES, TICKET_CATEGORY_LABELS } from '@/constants/support-categories';
import { isRichTextEmpty } from '@/lib/rich-text';
import { apiFieldErrors } from '@/lib/form-errors';
import { formatRelativeDate } from '@/lib/utils';
import { TICKET_PRIORITY_LABELS, TICKET_STATUS_LABELS } from '@/types/ticket';
import type {
  MacroPlaceholder,
  TicketAudience,
  TicketCategory,
  TicketMacro,
  TicketPriority,
  TicketStatus,
} from '@/types/ticket';
import type { ApiError } from '@/types/api';
import Tooltip from '@/components/ui/Tooltip';

const CATEGORY_OPTIONS = SUPPORT_CATEGORIES.map((c) => ({ value: c.value, label: c.label }));
const AUDIENCE_OPTIONS = [
  { value: 'CANDIDATE', label: 'Candidates' },
  { value: 'EMPLOYER', label: 'Employers' },
  { value: 'GUEST', label: 'Guests' },
];
const STATUS_OPTIONS = [
  { value: '', label: 'Leave status as it is' },
  ...Object.entries(TICKET_STATUS_LABELS).map(([value, label]) => ({
    value,
    label: `Set ${label.toLowerCase()}`,
  })),
];
const PRIORITY_OPTIONS = [
  { value: '', label: 'Leave priority as it is' },
  ...Object.entries(TICKET_PRIORITY_LABELS).map(([value, label]) => ({
    value,
    label: `Set ${label.toLowerCase()}`,
  })),
];

type Draft = {
  id?: string;
  title: string;
  shortcut: string;
  body: string;
  categories: TicketCategory[];
  audiences: TicketAudience[];
  keywords: string;
  setStatus: string;
  setPriority: string;
  addTags: string;
  isActive: boolean;
};

const EMPTY: Draft = {
  title: '',
  shortcut: '',
  body: '',
  categories: [],
  audiences: [],
  keywords: '',
  setStatus: '',
  setPriority: '',
  addTags: '',
  isActive: true,
};

const split = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

function MacroEditor({
  draft,
  placeholders,
  onClose,
}: {
  draft: Draft;
  placeholders: MacroPlaceholder[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [d, setD] = useState<Draft>(draft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => {
      const payload = {
        title: d.title.trim(),
        shortcut: d.shortcut.trim() || null,
        body: d.body,
        categories: d.categories,
        audiences: d.audiences,
        keywords: split(d.keywords),
        setStatus: (d.setStatus || null) as TicketStatus | null,
        setPriority: (d.setPriority || null) as TicketPriority | null,
        addTags: split(d.addTags),
        isActive: d.isActive,
      };
      return d.id ? ticketService.updateMacro(d.id, payload) : ticketService.createMacro(payload);
    },
    onSuccess: () => {
      showToast.success(d.id ? 'Canned reply saved' : 'Canned reply created');
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.MACROS });
      onClose();
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      showToast.error((err as unknown as ApiError)?.message || "It couldn't be saved");
    },
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={d.id ? 'Edit canned reply' : 'New canned reply'}
      size="xl"
    >
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input
                label="Title"
                value={d.title}
                onChange={(e) => setD({ ...d, title: e.target.value })}
                error={errors.title}
                maxLength={120}
              />
            </div>
            <Input
              label="Shortcut"
              value={d.shortcut}
              onChange={(e) => setD({ ...d, shortcut: e.target.value.replace(/^\/+/, '') })}
              error={errors.shortcut}
              placeholder="refund"
              helperText="Type /shortcut in the composer"
              maxLength={40}
            />
          </div>
          <RichTextEditor
            value={d.body}
            onChange={(v) => setD({ ...d, body: v })}
            placeholder="Hi {{requester.firstName}}, …"
          />
          {errors.body && <p className="text-xs text-[var(--error)]">{errors.body}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Suggest for these topics"
              multiple
              options={CATEGORY_OPTIONS}
              value={d.categories}
              onChange={(v) => setD({ ...d, categories: v as TicketCategory[] })}
              placeholder="Any topic"
              searchable
            />
            <Select
              label="For"
              multiple
              options={AUDIENCE_OPTIONS}
              value={d.audiences}
              onChange={(v) => setD({ ...d, audiences: v as TicketAudience[] })}
              placeholder="Anyone"
            />
          </div>
          <Input
            label="Suggest when the ticket mentions"
            value={d.keywords}
            onChange={(e) => setD({ ...d, keywords: e.target.value })}
            placeholder="refund, money back, cancel"
            helperText="Comma-separated words or phrases."
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="When sent"
              options={STATUS_OPTIONS}
              value={d.setStatus}
              onChange={(v) => setD({ ...d, setStatus: v })}
              clearable={false}
            />
            <Select
              label="Priority"
              options={PRIORITY_OPTIONS}
              value={d.setPriority}
              onChange={(v) => setD({ ...d, setPriority: v })}
              clearable={false}
            />
            <Input
              label="Add tags"
              value={d.addTags}
              onChange={(e) => setD({ ...d, addTags: e.target.value })}
              placeholder="refund, billing"
            />
          </div>
          <Checkbox
            label="Active"
            description="Inactive replies don't appear in the composer"
            checked={d.isActive}
            onChange={(e) => setD({ ...d, isActive: e.target.checked })}
          />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
            Placeholders
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Filled in for the ticket when an agent inserts the reply.
          </p>
          <ul data-lenis-prevent className="max-h-[420px] space-y-1 overflow-y-auto">
            {placeholders.map((p) => (
              <li key={p.key}>
                <Tooltip content="Add to the end of the reply">
                  <button
                    type="button"
                    onClick={() =>
                      setD({
                        ...d,
                        body: isRichTextEmpty(d.body)
                          ? `<p>{{${p.key}}}</p>`
                          : d.body.replace(/<\/p>$/, ` {{${p.key}}}</p>`),
                      })
                    }
                    className="w-full rounded-md px-2 py-1 text-left hover:bg-[var(--bg-secondary)]"
                  >
                    <span className="block font-mono text-[11px] text-[var(--text)]">{`{{${p.key}}}`}</span>
                    <span className="block text-[11px] text-[var(--text-muted)]">{p.label}</span>
                  </button>
                </Tooltip>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2 border-t border-[var(--border)] pt-4">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          onClick={() => save.mutate()}
          isLoading={save.isPending}
          disabled={d.title.trim().length < 2 || isRichTextEmpty(d.body)}
        >
          Save
        </Button>
      </div>
    </Modal>
  );
}

export default function CannedRepliesPage() {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canManage = can(PERM.SUPPORT_MACROS_MANAGE);
  // The search lives in the address, so coming back from a ticket keeps it
  const [search, setSearch] = useUrlSearch('q');
  const [editing, setEditing] = useState<Draft | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.MACROS,
    queryFn: () => ticketService.listMacros(),
  });
  const items = useMemo(() => {
    const all = data?.data?.items ?? [];
    const q = search.trim().toLowerCase();
    return q
      ? all.filter(
          (m) =>
            m.title.toLowerCase().includes(q) ||
            (m.shortcut ?? '').includes(q) ||
            m.keywords.some((k) => k.includes(q)),
        )
      : all;
  }, [data, search]);
  const placeholders = data?.data?.placeholders ?? [];

  const remove = useMutation({
    mutationFn: (id: string) => ticketService.deleteMacro(id),
    onSuccess: () => {
      showToast.success('Canned reply deleted');
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.MACROS });
    },
    onError: (err) =>
      showToast.error((err as unknown as ApiError)?.message || "It couldn't be deleted"),
  });
  const toggle = useMutation({
    mutationFn: (m: TicketMacro) => ticketService.updateMacro(m.id, { isActive: !m.isActive }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.MACROS }),
    onError: (err) =>
      showToast.error((err as unknown as ApiError)?.message || "It couldn't be updated"),
  });

  const edit = (m: TicketMacro) =>
    setEditing({
      id: m.id,
      title: m.title,
      shortcut: m.shortcut ?? '',
      body: m.body,
      categories: m.categories,
      audiences: m.audiences,
      keywords: m.keywords.join(', '),
      setStatus: m.setStatus ?? '',
      setPriority: m.setPriority ?? '',
      addTags: m.addTags.join(', '),
      isActive: m.isActive,
    });

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[PERM.SUPPORT_MACROS_VIEW, PERM.SUPPORT_MACROS_MANAGE]}
    >
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Canned Replies</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Ready-made replies for the ticket composer, with placeholders filled in per ticket.
            </p>
          </div>
          {canManage && (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setEditing({ ...EMPTY })}
            >
              New canned reply
            </Button>
          )}
        </div>

        <Card>
          <Input
            type="search"
            placeholder="Search title, shortcut or keyword…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
          />
        </Card>

        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner size="lg" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="No canned replies"
            description={search ? 'Nothing matches that search.' : 'Create the first one.'}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {items.map((m) => (
              <Card key={m.id} className={m.isActive ? '' : 'opacity-60'}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[var(--text)]">{m.title}</p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {m.shortcut ? (
                        <span className="font-mono">/{m.shortcut}</span>
                      ) : (
                        'No shortcut'
                      )}{' '}
                      · used {m.usageCount}×
                      {m.lastUsedAt ? `, last ${formatRelativeDate(m.lastUsedAt)}` : ''}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => edit(m)}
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
                              title: `Delete "${m.title}"?`,
                              message: 'Agents will no longer see it. This cannot be undone.',
                              confirmLabel: 'Delete',
                            })
                          ) {
                            remove.mutate(m.id);
                          }
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.categories.slice(0, 4).map((c) => (
                    <span
                      key={c}
                      className="rounded-full bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                    >
                      {TICKET_CATEGORY_LABELS[c] ?? c}
                    </span>
                  ))}
                  {m.categories.length > 4 && (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      +{m.categories.length - 4}
                    </span>
                  )}
                  {m.setStatus && (
                    <span className="bg-primary-light text-primary rounded-full px-2 py-0.5 text-[11px]">
                      Sets {TICKET_STATUS_LABELS[m.setStatus].toLowerCase()}
                    </span>
                  )}
                  {m.addTags.map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setPreview(preview === m.id ? null : m.id)}
                    className="text-primary text-xs hover:underline"
                  >
                    {preview === m.id ? 'Hide' : 'Preview'}
                  </button>
                  {canManage && (
                    <Checkbox
                      label="Active"
                      checked={m.isActive}
                      onChange={() => toggle.mutate(m)}
                    />
                  )}
                </div>
                {preview === m.id && (
                  <div className="mt-2 rounded-md border border-[var(--border)] bg-[var(--bg-secondary)]/40 p-3 text-sm">
                    <MessageBody html={m.body} />
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>
      {editing && (
        <MacroEditor draft={editing} placeholders={placeholders} onClose={() => setEditing(null)} />
      )}
    </DashboardLayout>
  );
}
