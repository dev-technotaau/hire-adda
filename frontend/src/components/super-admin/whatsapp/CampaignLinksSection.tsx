'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link2, Plus, Copy, Check, ExternalLink, Pencil, Power, Trash2, X } from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaShortLink } from '@/types/whatsapp';
import Tooltip from '@/components/ui/Tooltip';

interface CampaignLinksSectionProps {
  campaignId: string;
}

/** Compact metric tile for the click-through header row. */
function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2 text-center">
      <p className="text-base font-bold text-[var(--text)]">{value}</p>
      <p className="text-[11px] text-[var(--text-muted)]">{label}</p>
      {hint && <p className="text-[10px] text-[var(--text-muted)]">{hint}</p>}
    </div>
  );
}

const HTTP = /^https?:\/\/\S+$/i;

/**
 * Trackable short links for a campaign. Lists its links (label, code, target,
 * clicks), makes new ones, and lets a link be put right (its destination: the
 * short address in messages already sent stays the same), switched off or —
 * while nobody has clicked it — deleted. Shows the public short URL with a copy
 * button, and the code alone for a link button.
 *
 * The short URL is resolved by the API and read off the link record; it is not
 * assembled from this app's origin, because the /l/:code redirect is served by
 * the API on a different host.
 */
export default function CampaignLinksSection({ campaignId }: CampaignLinksSectionProps) {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can(PERM.WA_CAMPAIGNS_EDIT);
  const canSeeConversions = can(PERM.WA_CAMPAIGNS_ANALYTICS);
  const [targetUrl, setTargetUrl] = useState('');
  const [name, setName] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState('');
  const [editName, setEditName] = useState('');

  const { data } = useQuery({
    queryKey: ['wa-campaign-links', campaignId],
    queryFn: () => svc.getCampaignLinks(campaignId),
  });
  const stats = data?.data ?? null;
  const links = stats?.links ?? [];

  // What clickers went on to buy: campaign analytics, with its own permission
  const { data: conversionsData } = useQuery({
    queryKey: ['wa-campaign-click-conversions', campaignId],
    queryFn: () => svc.getCampaignClickConversions(campaignId),
    enabled: canSeeConversions && links.length > 0,
  });
  const conversions = conversionsData?.data ?? null;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['wa-campaign-links', campaignId] });
    qc.invalidateQueries({ queryKey: ['wa-links'] });
  };

  const createMut = useMutation({
    mutationFn: () => svc.createCampaignLink(campaignId, targetUrl.trim(), name.trim() || null),
    onSuccess: () => {
      showToast.success('Trackable link created');
      setTargetUrl('');
      setName('');
      refresh();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to create link')),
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

  // The API returns the absolute URL. It used to be assembled here from
  // window.location.origin, which is THIS app's origin — but /l/:code is served
  // by the API on a different host, so every copied link 404'd. Nothing was
  // ever tracked.
  const shortUrl = (l: WaShortLink) => l.url ?? `/l/${l.code}`;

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
    const url = targetUrl.trim();
    if (!url) return showToast.error('Enter a target URL');
    if (!HTTP.test(url)) return showToast.error('Target URL must start with http:// or https://');
    createMut.mutate();
  };

  const startEdit = (l: WaShortLink) => {
    setEditing(l.id);
    setEditUrl(l.targetUrl);
    setEditName(l.name ?? '');
  };

  const saveEdit = (l: WaShortLink) => {
    const url = editUrl.trim();
    if (!HTTP.test(url)) return showToast.error('Target URL must start with http:// or https://');
    updateMut.mutate({ id: l.id, body: { targetUrl: url, name: editName.trim() || null } });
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
    <div className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
      <div className="flex items-center gap-2">
        <Link2 className="h-4 w-4 text-[var(--text-muted)]" />
        <h2 className="text-sm font-semibold text-[var(--text)]">Trackable links</h2>
      </div>
      <div className="space-y-1 text-xs text-[var(--text-muted)]">
        <p>
          Shorten a destination URL to count its clicks. Each message stamps its recipient&apos;s
          token onto the link, so a click is credited to the contact who made it.
        </p>
        <p>
          <span className="font-medium text-[var(--text-secondary)]">In a variable:</span> put the
          short URL in a {'{{n}}'} value.{' '}
          <span className="font-medium text-[var(--text-secondary)]">On a link button:</span> have
          the template approved with the address <code>…/l/{'{{1}}'}</code> and give the code as the
          button&apos;s value. A link made on the Links page is attached here when this campaign is
          saved or launched with it.
        </p>
      </div>

      {stats && stats.links.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric label="Clicks" value={stats.totalClicks.toLocaleString('en-IN')} />
          <Metric
            label="Unique clickers"
            value={stats.uniqueClickers.toLocaleString('en-IN')}
            hint={`of ${stats.delivered.toLocaleString('en-IN')} delivered`}
          />
          <Metric label="CTR" value={`${stats.ctr}%`} hint="unique clickers / delivered" />
          {canSeeConversions && conversions && (
            <Metric
              label="Click → conversion"
              value={`${conversions.clickToConversionRate}%`}
              hint={`${conversions.convertedClickers.toLocaleString('en-IN')} converted within 7 days`}
            />
          )}
        </div>
      )}

      {canEdit && (
        <div className="grid gap-2 sm:grid-cols-[1fr_14rem_auto] sm:items-end">
          <Input
            label="Target URL"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://hireadda.in/jobs/123"
          />
          <Input
            label="Label (optional)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            placeholder="Diwali landing page"
          />
          <Button
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={submit}
            isLoading={createMut.isPending}
          >
            Create link
          </Button>
        </div>
      )}

      {links.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--text-muted)]">
          No trackable links yet.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)]">
          {links.map((l) => (
            <li key={l.id} className="space-y-2 px-3 py-2.5">
              {editing === l.id ? (
                <div className="grid gap-2 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
                  <Input
                    label="Target URL"
                    value={editUrl}
                    onChange={(e) => setEditUrl(e.target.value)}
                    inputSize="sm"
                    helperText="Messages already sent keep the same short address and now lead here."
                  />
                  <Input
                    label="Label"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    maxLength={120}
                    inputSize="sm"
                  />
                  <div className="flex gap-1.5 sm:pb-6">
                    <Button size="sm" isLoading={updateMut.isPending} onClick={() => saveEdit(l)}>
                      Save
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Cancel"
                      onClick={() => setEditing(null)}
                      leftIcon={<X className="h-4 w-4" />}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {l.name && (
                        <span className="text-sm font-medium text-[var(--text)]">{l.name}</span>
                      )}
                      <code className="truncate text-xs font-medium text-[var(--text-secondary)]">
                        /l/{l.code}
                      </code>
                      <Tooltip content="Copy the short link" inline>
                        <button
                          type="button"
                          onClick={() => copy(shortUrl(l), `url-${l.id}`, 'Link')}
                          className="rounded p-1 text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
                          aria-label="Copy short link"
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
                      {l.disabledAt && (
                        <Badge variant="neutral" size="sm">
                          Switched off
                        </Badge>
                      )}
                    </div>
                    <a
                      href={l.targetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1 truncate text-[11px] text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      <span className="truncate">{l.targetUrl}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-right text-xs">
                    <Tooltip content="Clicks" inline>
                      <span>
                        <span className="font-semibold text-[var(--text)]">
                          {l.clickCount.toLocaleString('en-IN')}
                        </span>{' '}
                        <span className="text-[var(--text-muted)]">clicks</span>
                      </span>
                    </Tooltip>
                    <Tooltip content="Unique clickers" inline>
                      <span className="text-[var(--text-secondary)]">
                        {l.uniqueClickers.toLocaleString('en-IN')} unique
                      </span>
                    </Tooltip>
                    {l.ctr != null && (
                      <span className="font-semibold text-emerald-700">{l.ctr}%</span>
                    )}
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        tooltip="Edit destination or label"
                        onClick={() => startEdit(l)}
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
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
