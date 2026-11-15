'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, Link2, Loader2, Pencil, Plus, QrCode, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaQrCode } from '@/types/whatsapp';
import type { ApiError } from '@/types/api';
import FormattedTextarea from '@/components/super-admin/whatsapp/FormattedTextarea';

const errText = (e: unknown, fallback: string) => (e as unknown as ApiError)?.message || fallback;

/** Meta's limit on a prefilled message */
const PREFILLED_MAX = 140;

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    showToast.success('Copied');
  } catch {
    showToast.error('Could not copy — select the text instead');
  }
}

/** The QR image for a wa.me link, drawn by the server (authenticated request). */
function QrImage({ link, size = 160 }: { link: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    svc
      .fetchQrImageObjectUrl(link, 'png', size * 2)
      .then((u) => {
        url = u;
        if (!cancelled) setSrc(u);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [link, size]);
  if (failed) return <p className="text-xs text-red-600">QR image unavailable</p>;
  if (!src) {
    return (
      <div
        className="flex items-center justify-center rounded border border-[var(--border)]"
        style={{ width: size, height: size }}
      >
        <Loader2 className="h-4 w-4 animate-spin text-[var(--text-muted)]" />
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- an object URL, not an optimisable asset
  return <img src={src} alt="QR code" width={size} height={size} className="rounded" />;
}

async function download(link: string, format: 'png' | 'svg', name: string) {
  try {
    const url = await svc.fetchQrImageObjectUrl(link, format, 1024);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}.${format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    showToast.error(errText(e, 'Could not download the QR code'));
  }
}

function QrEditModal({
  code,
  isOpen,
  onClose,
}: {
  code: WaQrCode | null;
  isOpen: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState(code?.prefilledMessage ?? '');
  const mut = useMutation({
    mutationFn: () =>
      code ? svc.updateQrCode(code.code, text.trim()) : svc.createQrCode(text.trim()),
    onSuccess: () => {
      showToast.success(code ? 'Message updated — printed codes now prefill it' : 'Code created');
      qc.invalidateQueries({ queryKey: ['wa-qr-codes'] });
      onClose();
    },
    onError: (e) => showToast.error(errText(e, 'Meta refused the code')),
  });
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={code ? 'Change the prefilled message' : 'New QR code and chat link'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => mut.mutate()}
            isLoading={mut.isPending}
            disabled={!text.trim() || text.trim().length > PREFILLED_MAX}
          >
            {code ? 'Save' : 'Create'}
          </Button>
        </div>
      }
    >
      <FormattedTextarea
        // The customer sends this text: a tracked link in it would credit them
        // with their own click
        linkPicker={false}
        label="Message typed for the customer"
        rows={3}
        maxLength={PREFILLED_MAX}
        value={text}
        onChange={setText}
        placeholder="Hi! I saw your poster and want to know more about…"
        helperText="Scanning the code (or opening the link) starts a chat with this text ready to send. You can change it later without reprinting."
      />
    </Modal>
  );
}

/** A plain wa.me link with the message in the address (no Meta call, nothing to manage). */
function PlainLinkBuilder({ chatLink }: { chatLink: string }) {
  const [text, setText] = useState('');
  const link = text.trim() ? `${chatLink}?text=${encodeURIComponent(text.trim())}` : chatLink;
  return (
    <div className="space-y-2 rounded-lg border border-dashed border-[var(--border)] p-3">
      <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text)]">
        <Link2 className="h-3.5 w-3.5" /> Quick chat link (shows the number, cannot be edited later)
      </p>
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Optional message to prefill"
      />
      <div className="flex flex-wrap items-center gap-2">
        <code className="rounded bg-[var(--bg-secondary)] px-2 py-1 text-xs break-all">{link}</code>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => copy(link)}
          leftIcon={<Copy className="h-4 w-4" />}
        >
          Copy
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => download(link, 'png', 'whatsapp-chat-link')}
          leftIcon={<Download className="h-4 w-4" />}
        >
          QR
        </Button>
      </div>
    </div>
  );
}

/**
 * QR codes and short chat links for the default number. Each code opens a chat
 * with a message already typed; Meta keeps the text, so a printed code can be
 * re-worded or switched off later. Up to 2,000 per number.
 */
export default function QrCodesSection() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<WaQrCode | null>(null);
  const [creating, setCreating] = useState(false);
  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-qr-codes'],
    queryFn: () => svc.listQrCodes(),
  });
  const list = data?.data;

  const delMut = useMutation({
    mutationFn: (code: string) => svc.deleteQrCode(code),
    onSuccess: () => {
      showToast.success('Code deleted — it no longer opens a chat');
      qc.invalidateQueries({ queryKey: ['wa-qr-codes'] });
    },
    onError: (e) => showToast.error(errText(e, 'Could not delete the code')),
  });

  const remove = async (c: WaQrCode) => {
    const ok = await confirmDialog({
      title: 'Delete this QR code?',
      message:
        'Anything already printed or shared with it will stop opening a chat. This cannot be undone.',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (ok) delMut.mutate(c.code);
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <QrCode className="h-4 w-4 text-emerald-600" aria-hidden="true" /> QR codes and chat links
        </h2>
        <Button size="sm" onClick={() => setCreating(true)} leftIcon={<Plus className="h-4 w-4" />}>
          New code
        </Button>
      </div>
      <p className="text-xs text-[var(--text-muted)]">
        For posters, packaging, receipts and websites: scanning or tapping opens a chat with this
        number and a message ready to send.
      </p>
      <div className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-4">
        {isLoading && (
          <p className="flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </p>
        )}
        {isError && <p className="text-center text-sm text-red-600">Failed to load the codes.</p>}
        {list && (
          <>
            {list.codes.length === 0 && (
              <p className="text-sm text-[var(--text-muted)]">No codes yet.</p>
            )}
            <ul className="divide-y divide-[var(--border)]">
              {list.codes.map((c) => (
                <li key={c.code} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-start">
                  <QrImage link={c.deepLinkUrl} size={112} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm break-words text-[var(--text)]">{c.prefilledMessage}</p>
                    <code className="block text-xs break-all text-[var(--text-muted)]">
                      {c.deepLinkUrl}
                    </code>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => copy(c.deepLinkUrl)}
                        leftIcon={<Copy className="h-4 w-4" />}
                      >
                        Copy link
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => download(c.deepLinkUrl, 'png', `whatsapp-${c.code}`)}
                        leftIcon={<Download className="h-4 w-4" />}
                      >
                        PNG
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => download(c.deepLinkUrl, 'svg', `whatsapp-${c.code}`)}
                        leftIcon={<Download className="h-4 w-4" />}
                      >
                        SVG
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditing(c)}
                        leftIcon={<Pencil className="h-4 w-4" />}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => remove(c)}
                        leftIcon={<Trash2 className="h-4 w-4 text-red-600" />}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <PlainLinkBuilder chatLink={list.chatLink} />
          </>
        )}
      </div>
      {creating && <QrEditModal code={null} isOpen onClose={() => setCreating(false)} />}
      {editing && (
        <QrEditModal key={editing.code} code={editing} isOpen onClose={() => setEditing(null)} />
      )}
    </section>
  );
}
