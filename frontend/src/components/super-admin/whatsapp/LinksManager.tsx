'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Power,
  Trash2,
} from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { DataTable } from '@/components/ui/data-table';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaShortLink } from '@/types/whatsapp';
import Tooltip from '@/components/ui/Tooltip';
import Card from '@/components/ui/Card';

const HTTP = /^https?:\/\/\S+$/i;

const STATUS_OPTIONS = [
  { value: 'all', label: 'Every link' },
  { value: 'active', label: 'Switched on' },
  { value: 'disabled', label: 'Switched off' },
];

const fmtDate = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

/**
 * Every tracked link, made once and used in any message: a reply typed in the
 * inbox, a saved reply, an automatic reply, a bot step, a link button, a
 * campaign. Each message stamps its recipient's token onto the link, so a click
 * counts and is credited to the person who clicked, wherever it was sent from.
 *
 * A link's destination can be put right after it was sent (the short address in
 * the messages stays the same), a link can be switched off, and one nobody has
 * clicked can be deleted.
 */
export default function LinksManager() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can(PERM.WA_CAMPAIGNS_EDIT);
  const [status, setStatus] = useState<'all' | 'active' | 'disabled'>('all');
  const [targetUrl, setTargetUrl] = useState('');
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<WaShortLink | null>(null);
  const [editUrl, setEditUrl] = useState('');
  const [editName, setEditName] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-links', 'page', status],
    queryFn: () => svc.listLinks({ status }),
  });
  const links = data?.data.items ?? [];
  const total = data?.data.total ?? 0;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['wa-links'] });
    qc.invalidateQueries({ queryKey: ['wa-campaign-links'] });
  };

  const createMut = useMutation({
    mutationFn: () => svc.createLink({ targetUrl: targetUrl.trim(), name: name.trim() || null }),
    onSuccess: () => {
      showToast.success('Tracked link made');
      setTargetUrl('');
      setName('');
      refresh();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The link could not be made')),
  });

  const updateMut = useMutation({
    mutationFn: (vars: {
      id: string;
      body: { targetUrl?: string; name?: string | null; disabled?: boolean };
    }) => svc.updateLink(vars.id, vars.body),
    onSuccess: (_res, vars) => {
      showToast.success(
        vars.body.disabled === true
          ? 'Link switched off'
          : vars.body.disabled === false
            ? 'Link switched on'
            : 'Link updated',
      );
      setEditing(null);
      refresh();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The link could not be changed')),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => svc.deleteLink(id),
    onSuccess: () => {
      showToast.success('Link deleted');
      refresh();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The link could not be deleted')),
  });

  const copy = async (text: string, key: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      showToast.success(`${what} copied`);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      showToast.error(`Could not copy the ${what.toLowerCase()}`);
    }
  };

  const submit = () => {
    if (!HTTP.test(targetUrl.trim())) {
      showToast.error('Enter where it goes, starting with https://');
      return;
    }
    createMut.mutate();
  };

  const openEdit = (l: WaShortLink) => {
    setEditing(l);
    setEditUrl(l.targetUrl);
    setEditName(l.name ?? '');
  };

  const toggle = async (l: WaShortLink) => {
    if (!l.disabledAt) {
      const ok = await confirmDialog({
        title: 'Switch this link off?',
        message:
          'Anyone who opens it from a message already sent sees "This link is no longer active", and nothing more is counted. You can switch it on again.',
        confirmLabel: 'Switch off',
        variant: 'danger',
      });
      if (!ok) return;
    }
    updateMut.mutate({ id: l.id, body: { disabled: !l.disabledAt } });
  };

  const remove = async (l: WaShortLink) => {
    const ok = await confirmDialog({
      title: 'Delete this link?',
      message:
        'Nobody has clicked it yet. If it is already in a message, that message will lead nowhere.',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (ok) deleteMut.mutate(l.id);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
          <Link2 className="h-6 w-6 text-emerald-600" /> Tracked links
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Make a link once and use it in any message — a reply, a saved reply, an automatic reply, a
          bot step, a link button or a campaign. Every message stamps its recipient&apos;s token on
          it, so each click is counted and credited to the person who clicked. Link previews and
          scanners are not counted. A campaign that uses a link takes it in, so its clicks show on
          the campaign too.
        </p>
      </div>

      {canEdit && (
        <div className="grid gap-2 rounded-xl border border-[var(--border)] bg-white p-3 sm:grid-cols-[1fr_16rem_auto] sm:items-end">
          <Input
            label="Where it goes"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://hireadda.in/jobs/123"
          />
          <Input
            label="Label (optional)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            placeholder="Diwali sale page"
          />
          <Button
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={submit}
            isLoading={createMut.isPending}
          >
            Make link
          </Button>
        </div>
      )}

      {/* The shared card, padded like every admin table's: its toolbar sat
        against the border, and the Export button was clipped */}
      <Card padding="sm">
        {isLoading ? (
          <p className="flex items-center justify-center gap-2 p-8 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading links…
          </p>
        ) : isError ? (
          <p className="p-6 text-center text-sm text-[var(--error)]">
            The links could not be loaded.
          </p>
        ) : (
          <DataTable
            id="sa-wa-links"
            data={links}
            rowKey={(l) => l.id}
            exportCsv="whatsapp-tracked-links"
            searchPlaceholder="Search label, code or address…"
            toolbarStart={
              <div className="w-44">
                <Select
                  options={STATUS_OPTIONS}
                  value={status}
                  onChange={(v) => setStatus(v as typeof status)}
                  size="sm"
                  clearable={false}
                  aria-label="Which links"
                />
              </div>
            }
            toolbarEnd={
              total > links.length ? (
                <span className="text-xs text-[var(--text-muted)]">
                  Newest {links.length} of {total}
                </span>
              ) : null
            }
            headRowClassName="border-b border-[var(--border)] text-left text-xs text-[var(--text-muted)]"
            rowClassName="border-b border-[var(--border)] last:border-0 align-top hover:bg-[var(--bg-secondary)]"
            columns={[
              {
                id: 'link',
                header: 'Link',
                value: (l) => `${l.name ?? ''} /l/${l.code}`,
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'px-4 py-2.5',
                cell: (l) => (
                  <div className="min-w-0">
                    {l.name && <p className="font-medium text-[var(--text)]">{l.name}</p>}
                    <div className="flex items-center gap-1">
                      <code className="text-xs text-[var(--text-secondary)]">/l/{l.code}</code>
                      <Tooltip content="Copy the link" inline>
                        <button
                          type="button"
                          onClick={() => copy(l.url ?? `/l/${l.code}`, `url-${l.id}`, 'Link')}
                          className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text)]"
                          aria-label="Copy the link"
                        >
                          {copied === `url-${l.id}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </Tooltip>
                      <Tooltip content="Copy the code, for a link button's value" inline>
                        <button
                          type="button"
                          onClick={() => copy(l.code, `code-${l.id}`, 'Code')}
                          className="rounded px-1 text-[10px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                        >
                          {copied === `code-${l.id}` ? 'Code copied' : 'Copy code'}
                        </button>
                      </Tooltip>
                    </div>
                  </div>
                ),
              },
              {
                id: 'target',
                header: 'Goes to',
                value: (l) => l.targetUrl,
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'max-w-[20rem] px-4 py-2.5',
                cell: (l) => (
                  <a
                    href={l.targetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex max-w-full items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text)]"
                  >
                    <span className="truncate">{l.targetUrl}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                ),
              },
              {
                id: 'campaign',
                header: 'Campaign',
                value: (l) => l.campaign?.name ?? null,
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'px-4 py-2.5 text-xs text-[var(--text-secondary)]',
                cell: (l) => l.campaign?.name ?? '—',
              },
              {
                id: 'clicks',
                header: 'Clicks',
                type: 'number',
                value: (l) => l.clickCount,
                headerClassName: 'px-4 py-2.5 text-right font-medium',
                cellClassName: 'px-4 py-2.5 text-right font-semibold text-[var(--text)]',
                cell: (l) => l.clickCount.toLocaleString('en-IN'),
              },
              {
                id: 'unique',
                header: 'People',
                type: 'number',
                value: (l) => l.uniqueClickers,
                headerClassName: 'px-4 py-2.5 text-right font-medium',
                cellClassName: 'px-4 py-2.5 text-right text-[var(--text-secondary)]',
                cell: (l) => l.uniqueClickers.toLocaleString('en-IN'),
              },
              {
                id: 'lastClick',
                header: 'Last click',
                type: 'date',
                value: (l) => l.lastClickAt ?? null,
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'px-4 py-2.5 text-xs whitespace-nowrap text-[var(--text-secondary)]',
                cell: (l) => fmtDate(l.lastClickAt),
              },
              {
                id: 'status',
                header: 'Status',
                value: (l) => (l.disabledAt ? 'Switched off' : 'On'),
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'px-4 py-2.5',
                cell: (l) =>
                  l.disabledAt ? (
                    <Badge variant="neutral" size="sm">
                      Switched off
                    </Badge>
                  ) : (
                    <Badge variant="success" size="sm">
                      On
                    </Badge>
                  ),
              },
              {
                id: 'created',
                header: 'Made',
                type: 'date',
                value: (l) => l.createdAt,
                headerClassName: 'px-4 py-2.5 font-medium',
                cellClassName: 'px-4 py-2.5 text-xs whitespace-nowrap text-[var(--text-secondary)]',
                cell: (l) => fmtDate(l.createdAt),
              },
              ...(canEdit
                ? [
                    {
                      id: 'actions',
                      header: 'Actions',
                      pin: 'end' as const,
                      headerClassName: 'px-4 py-2.5 text-right font-medium',
                      cellClassName: 'px-4 py-2.5',
                      cell: (l: WaShortLink) => (
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            tooltip="Edit where it goes, or its label"
                            onClick={() => openEdit(l)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            tooltip={l.disabledAt ? 'Switch on' : 'Switch off'}
                            isLoading={updateMut.isPending && updateMut.variables?.id === l.id}
                            onClick={() => toggle(l)}
                          >
                            <Power
                              className={
                                l.disabledAt
                                  ? 'h-4 w-4 text-[var(--text-muted)]'
                                  : 'h-4 w-4 text-green-600'
                              }
                            />
                          </Button>
                          {l.clickCount === 0 && (
                            <Button
                              variant="ghost"
                              size="icon"
                              tooltip="Delete (only while nobody has clicked it)"
                              isLoading={deleteMut.isPending && deleteMut.variables === l.id}
                              onClick={() => remove(l)}
                            >
                              <Trash2 className="h-4 w-4 text-red-600" />
                            </Button>
                          )}
                        </div>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </Card>

      {editing && (
        <Modal
          isOpen
          onClose={() => setEditing(null)}
          title="Edit link"
          size="md"
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button
                isLoading={updateMut.isPending}
                onClick={() => {
                  if (!HTTP.test(editUrl.trim())) {
                    showToast.error('Enter where it goes, starting with https://');
                    return;
                  }
                  updateMut.mutate({
                    id: editing.id,
                    body: { targetUrl: editUrl.trim(), name: editName.trim() || null },
                  });
                }}
              >
                Save
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <Input
              label="Where it goes"
              value={editUrl}
              onChange={(e) => setEditUrl(e.target.value)}
              helperText="Messages already sent keep the same short address and now lead here."
            />
            <Input
              label="Label"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              maxLength={120}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
