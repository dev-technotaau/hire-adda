'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2, Loader2, Plus, Search, X } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { trackedLinkButtonValue } from '@/lib/whatsapp-template-vars';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaLinkOption } from '@/types/whatsapp';

const PANEL_WIDTH = 320;
const PANEL_HEIGHT = 380;

/** Who may make a link (anyone may pick one they can see). */
function useCanMakeLinks(): boolean {
  const { can } = usePermissions();
  return can(PERM.WA_CAMPAIGNS_EDIT);
}

/** The address tracked links start with: everything before `/l/`. */
function linksAddress(url: string): string {
  const at = url.indexOf('/l/');
  return at >= 0 ? url.slice(0, at) : url;
}

/** Why a link button cannot take a tracked link, in words. */
function misfitText(buttonUrl: string, linkUrl: string): string {
  const approved = buttonUrl.split(/\{\{\s*\d+\s*\}\}/)[0] ?? buttonUrl;
  return `This button opens ${approved}…, so a tracked link cannot go in it. A tracked link fits a link button approved as ${linksAddress(linkUrl)}/l/{{1}}.`;
}

/**
 * "Tracked link": puts one of the tracked links into a message, or makes one.
 * A tracked link counts its clicks and credits each to the person who clicked:
 * every message stamps its recipient's token onto it, wherever it was written.
 *
 * `inChat`: a box inside a chat (a reply, a caption, a template sent from a
 * chat, a new chat by phone number included) reads the links with the inbox,
 * so an agent who may reply may use them; elsewhere they are read with the
 * campaigns.
 *
 * `buttonUrl`: the value of a template's link button. The button's address was
 * approved with Meta and ends in {{1}}, so only the part of the link after it
 * goes in — the code for a button approved as `…/l/{{1}}` — and a button that
 * opens another address is told so instead.
 */
export default function TrackedLinkPicker({
  onInsert,
  inChat = false,
  buttonUrl,
  disabled = false,
  className,
  size = 'sm',
}: {
  /** Called with the link's address, or with a link button's value */
  onInsert: (value: string) => void;
  inChat?: boolean;
  buttonUrl?: string;
  disabled?: boolean;
  className?: string;
  /** Icon size: `sm` 14px (formatting bars), `md` 16px */
  size?: 'sm' | 'md';
}) {
  const qc = useQueryClient();
  const canMake = useCanMakeLinks();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [making, setMaking] = useState(false);
  const [targetUrl, setTargetUrl] = useState('');
  const [name, setName] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const forButton = buttonUrl !== undefined;
  const label = forButton ? 'Use a tracked link' : 'Insert a tracked link';

  const close = useCallback(() => {
    setOpen(false);
    setMaking(false);
    setQ('');
  }, []);
  // Outside both the button and the panel (which lives in a portal)
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, close]);

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom;
    const top =
      below < PANEL_HEIGHT && rect.top > below ? rect.top - PANEL_HEIGHT - 4 : rect.bottom + 4;
    const left = Math.max(
      8,
      Math.min(rect.right - PANEL_WIDTH, window.innerWidth - PANEL_WIDTH - 8),
    );
    setPos({ top: Math.max(8, top), left });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(place);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  const query = q.trim();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-links', 'picker', inChat ? 'chat' : 'all', query],
    queryFn: async (): Promise<WaLinkOption[]> => {
      if (inChat) return (await svc.listLinkOptions(query)).data;
      const res = await svc.listLinks({ status: 'active', q: query || undefined, limit: 100 });
      return res.data.items.map((l) => ({
        id: l.id,
        code: l.code,
        name: l.name ?? null,
        targetUrl: l.targetUrl,
        url: l.url ?? `/l/${l.code}`,
        campaign: l.campaign ?? null,
      }));
    },
    enabled: open,
  });
  const links = data ?? [];

  /** What goes into the box for a link: its address, or the button's value */
  const valueOf = (url: string): string | null =>
    forButton ? trackedLinkButtonValue(url, buttonUrl) : url;
  // Every link shares one address, so the first says whether this button fits
  const misfit = forButton && links.length > 0 ? valueOf(links[0].url) === null : false;

  const insert = (value: string) => {
    onInsert(value);
    close();
  };

  const make = useMutation({
    mutationFn: () => svc.createLink({ targetUrl: targetUrl.trim(), name: name.trim() || null }),
    onSuccess: (res) => {
      showToast.success('Tracked link made');
      qc.invalidateQueries({ queryKey: ['wa-links'] });
      setTargetUrl('');
      setName('');
      const url = res.data.url;
      if (!url) return;
      const value = valueOf(url);
      if (value) insert(value);
      else if (forButton) showToast.error(misfitText(buttonUrl, url));
    },
    onError: (e) => showToast.error(errorMessage(e, 'The link could not be made')),
  });

  const submit = () => {
    const url = targetUrl.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      showToast.error('Enter the address it goes to, starting with https://');
      return;
    }
    make.mutate();
  };

  const icon = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';

  return (
    <span ref={wrapRef} className={cn('inline-flex', className)}>
      <Tooltip content={label}>
        <button
          ref={triggerRef}
          type="button"
          aria-label={label}
          aria-expanded={open}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setOpen((o) => !o)}
          className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-40"
        >
          <Link2 className={icon} aria-hidden="true" />
        </button>
      </Tooltip>
      {open &&
        typeof window !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            data-floating-layer
            role="dialog"
            aria-label="Tracked links"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                close();
              }
            }}
            style={
              pos
                ? { position: 'fixed', top: pos.top, left: pos.left, width: PANEL_WIDTH }
                : { position: 'fixed', top: -9999, left: -9999, width: PANEL_WIDTH }
            }
            className="z-[60] flex max-h-[380px] flex-col rounded-lg border border-[var(--border)] bg-white shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2">
              <span className="text-xs font-semibold text-[var(--text)]">
                {forButton ? 'Tracked link for this button' : 'Tracked links'}
              </span>
              <button type="button" onClick={close} aria-label="Close tracked links">
                <X className="h-4 w-4" />
              </button>
            </div>
            {misfit && forButton ? (
              <p className="px-3 py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                {misfitText(buttonUrl, links[0].url)}
              </p>
            ) : making ? (
              <div className="space-y-2 p-3">
                <input
                  autoFocus
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder="https://… (where it goes)"
                  aria-label="Where the link goes"
                  className="h-9 w-full rounded-md border border-[var(--border)] px-2.5 text-sm outline-none focus:border-[var(--primary)]"
                />
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={120}
                  placeholder="Label (optional), e.g. Diwali sale page"
                  aria-label="Label"
                  className="h-9 w-full rounded-md border border-[var(--border)] px-2.5 text-sm outline-none focus:border-[var(--primary)]"
                  onKeyDown={(e) => e.key === 'Enter' && submit()}
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMaking(false)}
                    className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={submit}
                    disabled={make.isPending}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--primary)] px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-60"
                  >
                    {make.isPending && <Loader2 className="h-3 w-3 animate-spin" />}
                    Make and insert
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="border-b border-[var(--border)] p-2">
                  <div className="relative">
                    <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      autoFocus
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Search by label, code or address"
                      aria-label="Search tracked links"
                      className="h-8 w-full rounded-md border border-[var(--border)] pr-2 pl-8 text-xs outline-none focus:border-[var(--primary)]"
                    />
                  </div>
                  {forButton && (
                    <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                      The button&apos;s value becomes the link&apos;s code, so the button opens the
                      tracked link.
                    </p>
                  )}
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  {isLoading && (
                    <p className="px-3 py-3 text-xs text-[var(--text-muted)]">Loading…</p>
                  )}
                  {isError && (
                    <p className="px-3 py-3 text-xs text-[var(--text-muted)]">
                      The tracked links could not be read with your access.
                    </p>
                  )}
                  {!isLoading && !isError && links.length === 0 && (
                    <p className="px-3 py-3 text-xs text-[var(--text-muted)]">
                      {query ? 'No link matches.' : 'No tracked links yet.'}
                    </p>
                  )}
                  {links.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        const value = valueOf(l.url);
                        if (value) insert(value);
                      }}
                      className="block w-full px-3 py-2 text-left hover:bg-[var(--bg-secondary)]"
                    >
                      <span className="block truncate text-xs font-medium text-[var(--text)]">
                        {l.name || `/l/${l.code}`}
                      </span>
                      <span className="block truncate text-[11px] text-[var(--text-muted)]">
                        {l.targetUrl}
                        {l.campaign ? ` · ${l.campaign.name}` : ''}
                      </span>
                    </button>
                  ))}
                </div>
                {canMake && (
                  <button
                    type="button"
                    onClick={() => setMaking(true)}
                    className="flex items-center gap-1.5 border-t border-[var(--border)] px-3 py-2 text-left text-xs font-medium text-[var(--primary)] hover:bg-[var(--bg-secondary)]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> New tracked link
                  </button>
                )}
              </>
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}

/**
 * `text` with `insert` put at the caret of `el` (replacing a selection), with a
 * space either side where the words would otherwise run into the link.
 */
export function insertAtCaret(
  text: string,
  el: HTMLInputElement | HTMLTextAreaElement | null,
  insert: string,
): { value: string; caret: number } {
  const start = el?.selectionStart ?? text.length;
  const end = el?.selectionEnd ?? text.length;
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && !/^\s/.test(after) ? ' ' : '';
  const value = `${before}${lead}${insert}${trail}${after}`;
  return { value, caret: before.length + lead.length + insert.length };
}
