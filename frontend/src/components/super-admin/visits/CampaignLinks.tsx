'use client';

import { useContext, useMemo, useState, type ChangeEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Copy, Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { visitsService } from '@/services/visits.service';
import type { CampaignLink, CampaignLinkInput, CampaignLinksReport } from '@/types/visits';
import {
  ChangeChip,
  Comparable,
  Empty,
  Panel,
  Sparkline,
  StatusPill,
  TableFrame,
  fmtNum,
  fmtPct,
  fmtWhen,
  td,
  tdNum,
  th,
  thNum,
} from './viz';
import { normaliseTag } from './tags';
import Tooltip from '@/components/ui/Tooltip';

const SOURCES = [
  'whatsapp',
  'facebook',
  'instagram',
  'linkedin',
  'x',
  'youtube',
  'google',
  'newsletter',
  'partner',
];
const MEDIUMS = [
  'social',
  'paid_social',
  'cpc',
  'email',
  'whatsapp',
  'sms',
  'referral',
  'qr',
  'banner',
  'affiliate',
];

const EMPTY: CampaignLinkInput = {
  name: '',
  destination: '/',
  utmSource: '',
  utmMedium: '',
  utmCampaign: '',
  utmTerm: '',
  utmContent: '',
  notes: '',
};

/** The link the builder makes, as the API makes it */
function previewUrl(input: CampaignLinkInput): string {
  try {
    const url = new URL(input.destination || '/', window.location.origin);
    const set = (k: string, v: string | null | undefined) => {
      const t = normaliseTag(v ?? '');
      if (t) url.searchParams.set(k, t);
    };
    set('utm_source', input.utmSource);
    set('utm_medium', input.utmMedium);
    set('utm_campaign', input.utmCampaign);
    set('utm_term', input.utmTerm);
    set('utm_content', input.utmContent);
    return url.toString();
  } catch {
    return '';
  }
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    showToast.success('Link copied');
  } catch {
    showToast.error('Couldn’t copy: select the link and copy it.');
  }
}

/**
 * Campaign links: Hire Adda's own UTM builder, what each link brought, and
 * every campaign visits came with.
 */
export default function CampaignLinks({
  data,
  archived,
  onArchived,
  canManage,
}: {
  data: CampaignLinksReport;
  archived: boolean;
  onArchived: (v: boolean) => void;
  canManage: boolean;
}) {
  const comparable = useContext(Comparable);
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<CampaignLink | 'new' | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['visits', 'campaign-links'] });

  const archive = useMutation({
    mutationFn: ({ id, value }: { id: string; value: boolean }) =>
      visitsService.updateLink(id, { archived: value }),
    onSuccess: (_r, v) => {
      showToast.success(v.value ? 'Link archived' : 'Link restored');
      refresh();
    },
    onError: () => showToast.error('That didn’t save. Try again.'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => visitsService.deleteLink(id),
    onSuccess: () => {
      showToast.success('Link deleted');
      refresh();
    },
    onError: () => showToast.error('The link couldn’t be deleted.'),
  });

  return (
    <div className="space-y-6">
      <Panel
        title="Campaign links"
        note="Links to a page of the site with campaign tags, for a promotion, a post, an email or a WhatsApp message. What each brought is counted from the visits that began with its tags (in the chosen period)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={archived}
                onChange={(e) => onArchived(e.target.checked)}
                className="accent-[var(--primary)]"
              />
              Archived
            </label>
            {canManage && (
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setEditing('new')}
              >
                New link
              </Button>
            )}
          </div>
        }
      >
        {data.links.length ? (
          <TableFrame minWidth={1080}>
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Link</th>
                <th className={th}>Tags</th>
                <th className={th}>By day</th>
                <th className={thNum}>Visits</th>
                <th className={thNum}>Engaged</th>
                <th className={thNum}>Converted</th>
                <th className={th}>First / last visit</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {data.links.map((l) => (
                <tr key={l.id} className="border-t border-[var(--border)]">
                  <td className={`${td} max-w-[18rem]`}>
                    <Tooltip content={l.name}>
                      <p className="truncate font-medium">{l.name}</p>
                    </Tooltip>
                    <Tooltip content={l.url}>
                      <p className="truncate text-[11px] text-[var(--text-muted)]">
                        {l.destination}
                      </p>
                    </Tooltip>
                    {l.notes && (
                      <Tooltip content={l.notes}>
                        <p className="truncate text-[11px] text-[var(--text-muted)]">{l.notes}</p>
                      </Tooltip>
                    )}
                  </td>
                  <td className={`${td} text-xs`}>
                    <span className="block">
                      {l.utmSource} / {l.utmMedium}
                    </span>
                    <span className="block font-medium">{l.utmCampaign}</span>
                    {(l.utmTerm || l.utmContent) && (
                      <span className="block text-[var(--text-muted)]">
                        {[l.utmTerm, l.utmContent].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </td>
                  <td className={td}>
                    <Sparkline values={l.trend} />
                  </td>
                  <td className={tdNum}>{fmtNum(l.performance.sessions)}</td>
                  <td className={tdNum}>{fmtPct(l.performance.engagedRate)}</td>
                  <td className={tdNum}>
                    {fmtNum(l.performance.converting)}{' '}
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {fmtPct(l.performance.conversionRate, 1)}
                    </span>
                  </td>
                  <td className={`${td} text-xs whitespace-nowrap text-[var(--text-secondary)]`}>
                    {l.performance.firstAt ? (
                      <>
                        {fmtWhen(l.performance.firstAt)}
                        <span className="block">{fmtWhen(l.performance.lastAt)}</span>
                      </>
                    ) : (
                      'No visits yet'
                    )}
                  </td>
                  <td className={td}>
                    <div className="flex items-center justify-end gap-1">
                      <IconButton label="Copy the link" onClick={() => copy(l.url)}>
                        <Copy className="h-4 w-4" />
                      </IconButton>
                      {canManage && (
                        <>
                          <IconButton label="Change" onClick={() => setEditing(l)}>
                            <Pencil className="h-4 w-4" />
                          </IconButton>
                          <IconButton
                            label={l.archived ? 'Restore' : 'Archive'}
                            onClick={() => archive.mutate({ id: l.id, value: !l.archived })}
                          >
                            {l.archived ? (
                              <ArchiveRestore className="h-4 w-4" />
                            ) : (
                              <Archive className="h-4 w-4" />
                            )}
                          </IconButton>
                          <IconButton
                            label="Delete"
                            onClick={async () => {
                              const ok = await confirmDialog({
                                title: 'Delete this campaign link?',
                                message: `“${l.name}” goes from the list. Visits it brought stay in the reports under its tags.`,
                                confirmLabel: 'Delete',
                                variant: 'danger',
                              });
                              if (ok) remove.mutate(l.id);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </IconButton>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        ) : (
          <Empty>
            {archived
              ? 'No archived links.'
              : 'No campaign links yet. Make one for your next post or promotion.'}
          </Empty>
        )}
      </Panel>

      <Panel
        title="Every campaign visits came with"
        note="Visits that began with campaign tags in the period, made here or elsewhere."
      >
        {data.campaigns.length ? (
          <TableFrame minWidth={820}>
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Campaign</th>
                <th className={th}>Source / medium</th>
                <th className={thNum}>Visits</th>
                {comparable && <th className={th}>Change</th>}
                <th className={thNum}>Engaged</th>
                <th className={thNum}>Converted</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {data.campaigns.map((c, i) => (
                <tr key={i} className="border-t border-[var(--border)]">
                  <td className={`${td} font-medium`}>{c.campaign}</td>
                  <td className={`${td} text-xs`}>
                    {c.source ?? '—'} / {c.medium ?? '—'}
                  </td>
                  <td className={tdNum}>{fmtNum(c.sessions)}</td>
                  {comparable && (
                    <td className={td}>
                      <ChangeChip
                        change={c.change}
                        isNew={c.prevSessions === 0 && c.sessions > 0}
                      />
                    </td>
                  )}
                  <td className={tdNum}>{fmtPct(c.engagedRate)}</td>
                  <td className={tdNum}>
                    {fmtNum(c.converting)}{' '}
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {fmtPct(c.conversionRate, 1)}
                    </span>
                  </td>
                  <td className={td}>
                    {c.known && <StatusPill tone="neutral">made here</StatusPill>}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        ) : (
          <Empty>No visits came with campaign tags in this period.</Empty>
        )}
      </Panel>

      {editing && (
        <LinkEditor
          link={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip content={label} inline>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
      >
        {children}
      </button>
    </Tooltip>
  );
}

function LinkEditor({
  link,
  onClose,
  onSaved,
}: {
  link: CampaignLink | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<CampaignLinkInput>(
    link
      ? {
          name: link.name,
          destination: link.destination,
          utmSource: link.utmSource,
          utmMedium: link.utmMedium,
          utmCampaign: link.utmCampaign,
          utmTerm: link.utmTerm ?? '',
          utmContent: link.utmContent ?? '',
          notes: link.notes ?? '',
        }
      : EMPTY,
  );
  const url = useMemo(() => previewUrl(form), [form]);
  const set =
    (k: keyof CampaignLinkInput) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));
  const valid =
    form.name.trim().length >= 2 &&
    form.destination.startsWith('/') &&
    normaliseTag(form.utmSource) &&
    normaliseTag(form.utmMedium) &&
    normaliseTag(form.utmCampaign);

  const save = useMutation({
    mutationFn: () => {
      const body: CampaignLinkInput = {
        ...form,
        utmTerm: form.utmTerm?.trim() || null,
        utmContent: form.utmContent?.trim() || null,
        notes: form.notes?.trim() || null,
      };
      return link ? visitsService.updateLink(link.id, body) : visitsService.createLink(body);
    },
    onSuccess: async () => {
      showToast.success(link ? 'Link saved' : 'Link made');
      if (!link && url) await copy(url);
      onSaved();
    },
    onError: (e: unknown) => {
      const message =
        (e as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        'The link couldn’t be saved. Check the fields.';
      showToast.error(message);
    },
  });

  const input = 'h-10 w-full rounded-lg border border-[var(--border)] px-3 text-sm';
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={link ? 'Change the campaign link' : 'New campaign link'}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!valid} isLoading={save.isPending} onClick={() => save.mutate()}>
            {link ? 'Save' : 'Make the link'}
          </Button>
        </div>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) save.mutate();
        }}
      >
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Name</span>
          <input
            className={input}
            value={form.name}
            onChange={set('name')}
            placeholder="Diwali hiring post, Instagram"
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Page of the site</span>
          <input
            className={input}
            value={form.destination}
            onChange={set('destination')}
            placeholder="/jobs or /pricing/employer"
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          <TagField
            label="Source"
            hint="Where it is posted"
            value={form.utmSource}
            onChange={set('utmSource')}
            options={SOURCES}
          />
          <TagField
            label="Medium"
            hint="What kind of post"
            value={form.utmMedium}
            onChange={set('utmMedium')}
            options={MEDIUMS}
          />
          <TagField
            label="Campaign"
            hint="The promotion"
            value={form.utmCampaign}
            onChange={set('utmCampaign')}
          />
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          For an ad or a paid post, use the medium paid_social (or cpc), so its visits count as ads.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <TagField
            label="Term (optional)"
            hint="A keyword"
            value={form.utmTerm ?? ''}
            onChange={set('utmTerm')}
          />
          <TagField
            label="Content (optional)"
            hint="Which version or button"
            value={form.utmContent ?? ''}
            onChange={set('utmContent')}
          />
        </div>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Notes (optional)</span>
          <textarea
            className="min-h-[4rem] w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
            value={form.notes ?? ''}
            onChange={set('notes')}
          />
        </label>
        <div className="rounded-lg bg-[var(--bg-secondary)] p-3">
          <p className="mb-1 flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" /> The link
          </p>
          <p className="text-xs break-all text-[var(--text)]">{url || '—'}</p>
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            Tags are kept in lower case with dashes for spaces, so the same campaign always counts
            together.
          </p>
        </div>
      </form>
    </Modal>
  );
}

function TagField({
  label,
  hint,
  value,
  onChange,
  options,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  options?: string[];
}) {
  const id = `tag-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      <input
        className="h-10 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
        value={value}
        onChange={onChange}
        list={options ? id : undefined}
        placeholder={hint}
      />
      {options && (
        <datalist id={id}>
          {options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      )}
    </label>
  );
}
