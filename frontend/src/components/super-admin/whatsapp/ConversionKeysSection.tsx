'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, KeyRound, Loader2, Pencil, Plus, ShieldOff } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaConversionKey } from '@/types/whatsapp';

const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Never';

/** "1.2.3.4, 10.0.0.0/8" or one per line → the list the API takes. */
const readIps = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** What a website or CRM sends, field by field. */
const FIELDS: Array<[string, string]> = [
  [
    'externalId',
    'Required. Your own reference for the sale; a retry with the same one is counted once.',
  ],
  ['phone', 'The customer’s WhatsApp number, any format (or contactId).'],
  ['valuePaise', 'Optional. The value in paise (₹1 = 100), in the currency set above.'],
  ['occurredAt', 'Optional. When it happened (ISO 8601); credited to the campaign sent before it.'],
  ['eventName', 'Optional. What Meta is told it was (Purchase, LeadSubmitted…).'],
  ['campaignId', 'Optional. Credit a campaign yourself instead of the last one sent.'],
  ['note', 'Optional. Shown beside the conversion.'],
];

/**
 * The keys a website or CRM reports conversions with, and what it needs to do
 * so. A key is shown once, when it is made (only its hash is kept); it can be
 * limited to the caller's addresses, shows when and from where it was last
 * used, and is revoked with a click — make the replacement first, so nothing
 * stops.
 */
type Scope = 'conversions' | 'send';

/** What a key may do, and how often it may send */
function ScopeFields({
  idPrefix,
  scopes,
  onScopes,
  perMinute,
  onPerMinute,
}: {
  idPrefix: string;
  scopes: Scope[];
  onScopes: (s: Scope[]) => void;
  perMinute: string;
  onPerMinute: (v: string) => void;
}) {
  const toggle = (s: Scope, on: boolean) =>
    onScopes(on ? [...new Set([...scopes, s])] : scopes.filter((x) => x !== s));
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-[var(--text)]">What it may do</p>
      <Checkbox
        id={`${idPrefix}-conversions`}
        label="Report conversions"
        checked={scopes.includes('conversions')}
        onChange={(e) => toggle('conversions', e.target.checked)}
      />
      <Checkbox
        id={`${idPrefix}-send`}
        label="Send messages (the send API)"
        checked={scopes.includes('send')}
        onChange={(e) => toggle('send', e.target.checked)}
      />
      {scopes.includes('send') && (
        <Input
          label="Messages a minute it may send"
          type="number"
          min={1}
          max={600}
          value={perMinute}
          onChange={(e) => onPerMinute(e.target.value)}
          placeholder="60"
        />
      )}
      {scopes.length === 0 && <p className="text-xs text-red-600">Pick at least one.</p>}
    </div>
  );
}

const perMinuteOf = (v: string): number | null => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(600, n) : null;
};

const scopeWords = (k: WaConversionKey) =>
  [
    (k.scopes ?? ['conversions']).includes('conversions') ? 'Reports conversions' : null,
    (k.scopes ?? []).includes('send') ? `Sends messages (${k.sendPerMinute ?? 60} a minute)` : null,
  ]
    .filter(Boolean)
    .join(' · ');

export default function ConversionKeysSection() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can(PERM.WA_SETTINGS_EDIT);
  const [making, setMaking] = useState(false);
  const [name, setName] = useState('');
  const [ips, setIps] = useState('');
  const [shown, setShown] = useState<WaConversionKey | null>(null);
  const [editing, setEditing] = useState<WaConversionKey | null>(null);
  const [editName, setEditName] = useState('');
  const [editIps, setEditIps] = useState('');
  const [scopes, setScopes] = useState<Scope[]>(['conversions']);
  const [perMinute, setPerMinute] = useState('');
  const [editScopes, setEditScopes] = useState<Scope[]>(['conversions']);
  const [editPerMinute, setEditPerMinute] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-conversion-keys'],
    queryFn: () => svc.listConversionKeys(),
  });
  const info = data?.data;
  const keys = info?.items ?? [];

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      showToast.error('Could not copy');
    }
  };

  const createMut = useMutation({
    mutationFn: () =>
      svc.createConversionKey({
        name: name.trim(),
        allowedIps: readIps(ips),
        scopes,
        sendPerMinute: scopes.includes('send') ? perMinuteOf(perMinute) : null,
      }),
    onSuccess: (res) => {
      setMaking(false);
      setName('');
      setIps('');
      setScopes(['conversions']);
      setPerMinute('');
      setShown(res.data);
      qc.invalidateQueries({ queryKey: ['wa-conversion-keys'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The key could not be made')),
  });

  const updateMut = useMutation({
    mutationFn: (vars: {
      id: string;
      name: string;
      allowedIps: string[];
      scopes: Scope[];
      sendPerMinute: number | null;
    }) =>
      svc.updateConversionKey(vars.id, {
        name: vars.name,
        allowedIps: vars.allowedIps,
        scopes: vars.scopes,
        sendPerMinute: vars.sendPerMinute,
      }),
    onSuccess: () => {
      showToast.success('Key updated');
      setEditing(null);
      qc.invalidateQueries({ queryKey: ['wa-conversion-keys'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The key could not be changed')),
  });

  const revokeMut = useMutation({
    mutationFn: (id: string) => svc.revokeConversionKey(id),
    onSuccess: () => {
      showToast.success('Key revoked');
      qc.invalidateQueries({ queryKey: ['wa-conversion-keys'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The key could not be revoked')),
  });

  const revoke = async (k: WaConversionKey) => {
    const ok = await confirmDialog({
      title: `Revoke "${k.name}"?`,
      message:
        'Every report made with it is refused from now on. Make its replacement first if a system still uses it.',
      confirmLabel: 'Revoke',
      variant: 'danger',
    });
    if (ok) revokeMut.mutate(k.id);
  };

  const example = info
    ? `curl -X POST '${info.endpoint}' \\
  -H '${info.header}: <your key>' \\
  -H 'Content-Type: application/json' \\
  -d '{"externalId":"order-1001","phone":"+91 98765 43210","valuePaise":149900,"occurredAt":"2026-11-15T10:30:00Z"}'`
    : '';

  // The send API's address: beside the conversion ingest
  const sendEndpoint = info ? info.endpoint.replace(/\/conversions$/, '/send') : '';
  const sendExample = info
    ? `curl -X POST '${sendEndpoint}' \\
  -H 'X-API-Key: <a key that may send>' \\
  -H 'Content-Type: application/json' \\
  -d '{"to":"+919876543210","template":{"name":"order_update","language":"en","variables":["Asha","#1001"]},"idempotencyKey":"order-1001-shipped"}'`
    : '';

  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
        <KeyRound className="h-4 w-4 text-emerald-600" aria-hidden="true" /> API keys: conversion
        reports and sending from your systems
      </h2>
      <p className="text-xs text-[var(--text-muted)]">
        A sale or a sign-up your own systems see can be reported here, server to server, with a key
        made below. It counts on the campaign that brought the customer, and goes on to Meta when
        the Conversions API above is on.
      </p>
      <div className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
        {isLoading && (
          <p className="flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </p>
        )}
        {isError && (
          <p className="text-center text-sm text-red-600">The keys could not be loaded.</p>
        )}
        {info && (
          <>
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[var(--text)]">POST</span>
                <code className="min-w-0 break-all text-[var(--text-secondary)]">
                  {info.endpoint}
                </code>
                <button
                  type="button"
                  onClick={() => copy(info.endpoint, 'endpoint')}
                  className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text)]"
                  aria-label="Copy the address"
                >
                  {copied === 'endpoint' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <p className="text-[var(--text-muted)]">
                The key goes in the <code>{info.header}</code> header (or as{' '}
                <code>Authorization: Bearer …</code>). A retry is answered 200 with{' '}
                <code>&quot;duplicate&quot;: true</code>; a new conversion 201.
              </p>
              <details className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2">
                <summary className="cursor-pointer font-medium text-[var(--text)]">
                  What to send
                </summary>
                <dl className="mt-2 space-y-1">
                  {FIELDS.map(([field, what]) => (
                    <div key={field} className="grid gap-1 sm:grid-cols-[8rem_1fr]">
                      <dt>
                        <code>{field}</code>
                      </dt>
                      <dd className="text-[var(--text-muted)]">{what}</dd>
                    </div>
                  ))}
                </dl>
                <div className="relative mt-2">
                  <pre className="overflow-x-auto rounded-md bg-white p-2 text-[11px] whitespace-pre text-[var(--text-secondary)]">
                    {example}
                  </pre>
                  <button
                    type="button"
                    onClick={() => copy(example, 'example')}
                    className="absolute top-1 right-1 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text)]"
                    aria-label="Copy the example"
                  >
                    {copied === 'example' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </details>
              <details className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2">
                <summary className="cursor-pointer font-medium text-[var(--text)]">
                  Sending messages (the send API)
                </summary>
                <div className="mt-2 space-y-1.5 text-[var(--text-muted)]">
                  <p>
                    <span className="font-semibold text-[var(--text)]">POST</span>{' '}
                    <code className="break-all text-[var(--text-secondary)]">{sendEndpoint}</code>,
                    with a key that may send in <code>X-API-Key</code> (or{' '}
                    <code>Authorization: Bearer …</code>).
                  </p>
                  <p>
                    <code>to</code>: the number with its country code. Then either{' '}
                    <code>template</code> (<code>name</code>, <code>language</code>,{' '}
                    <code>variables</code> in order, or <code>namedVariables</code>; a header&apos;s{' '}
                    <code>headerText</code> or <code>headerMediaUrl</code>;{' '}
                    <code>buttonUrlParams</code>) — reaches anyone who hasn&apos;t opted out — or{' '}
                    <code>text</code>, only within 24 hours of their last message.
                  </p>
                  <p>
                    <code>idempotencyKey</code> (optional): a retry with it is answered 200 with the
                    first send and <code>&quot;duplicate&quot;: true</code>; a new send is 201. A
                    closed 24-hour window is 409, too many sends a minute 429.
                  </p>
                  <div className="relative">
                    <pre className="overflow-x-auto rounded-md bg-white p-2 text-[11px] whitespace-pre text-[var(--text-secondary)]">
                      {sendExample}
                    </pre>
                    <button
                      type="button"
                      onClick={() => copy(sendExample, 'send-example')}
                      className="absolute top-1 right-1 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text)]"
                      aria-label="Copy the send example"
                    >
                      {copied === 'send-example' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </details>
              {info.environmentKey && (
                <p className="text-[var(--text-muted)]">
                  The original key in the server&apos;s settings (WA_CONVERSION_API_KEY) is still
                  accepted beside these. Once every system uses a key from here, it can be removed.
                </p>
              )}
            </div>

            {keys.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--text-muted)]">
                No keys yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)]">
                {keys.map((k) => (
                  <li key={k.id} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--text)]">
                        {k.name}
                        <code className="text-xs font-normal text-[var(--text-muted)]">
                          {k.prefix}…
                        </code>
                        {k.revokedAt ? (
                          <Badge variant="neutral" size="sm">
                            Revoked {fmt(k.revokedAt)}
                          </Badge>
                        ) : (
                          <Badge variant="success" size="sm">
                            Live
                          </Badge>
                        )}
                      </p>
                      <p className="text-[var(--text-muted)]">
                        Last used: {fmt(k.lastUsedAt)}
                        {k.lastUsedIp ? ` from ${k.lastUsedIp}` : ''} ·{' '}
                        {k.conversions.toLocaleString('en-IN')} reported · made {fmt(k.createdAt)}
                      </p>
                      <p className="text-[var(--text-muted)]">
                        {k.allowedIps.length
                          ? `Only from ${k.allowedIps.join(', ')}`
                          : 'From any address'}
                        {' · '}
                        {scopeWords(k)}
                      </p>
                    </div>
                    {canEdit && !k.revokedAt && (
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          tooltip="Rename, or limit the addresses"
                          onClick={() => {
                            setEditing(k);
                            setEditName(k.name);
                            setEditIps(k.allowedIps.join('\n'));
                            setEditScopes((k.scopes ?? ['conversions']) as Scope[]);
                            setEditPerMinute(k.sendPerMinute ? String(k.sendPerMinute) : '');
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          tooltip="Revoke"
                          isLoading={revokeMut.isPending && revokeMut.variables === k.id}
                          onClick={() => revoke(k)}
                        >
                          <ShieldOff className="h-4 w-4 text-red-600" />
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {canEdit && (
              <div className="flex justify-end">
                <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setMaking(true)}>
                  Make a key
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      {making && (
        <Modal
          isOpen
          onClose={() => setMaking(false)}
          title="Make a key"
          size="md"
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setMaking(false)}>
                Cancel
              </Button>
              <Button
                isLoading={createMut.isPending}
                disabled={!name.trim() || scopes.length === 0}
                onClick={() => createMut.mutate()}
              >
                Make key
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <Input
              label="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder="Shopify store, Zoho CRM…"
              helperText="Who uses it: each conversion names the key it came with."
            />
            <Textarea
              label="Only from these addresses (optional)"
              value={ips}
              onChange={(e) => setIps(e.target.value)}
              rows={3}
              placeholder={'203.0.113.7\n198.51.100.0/24'}
              helperText="One per line or comma-separated: exact addresses, or IPv4 ranges. Empty: any address."
            />
            <ScopeFields
              idPrefix="wa-new-key"
              scopes={scopes}
              onScopes={setScopes}
              perMinute={perMinute}
              onPerMinute={setPerMinute}
            />
          </div>
        </Modal>
      )}

      {shown?.key && (
        <Modal
          isOpen
          onClose={() => setShown(null)}
          title="Copy the key now"
          size="md"
          footer={
            <div className="flex justify-end">
              <Button onClick={() => setShown(null)}>I have copied it</Button>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <p className="text-[var(--text-secondary)]">
              This is the only time <strong>{shown.name}</strong> can be read. Only a fingerprint of
              it is kept, so it cannot be shown again — make a new one if it is lost.
            </p>
            <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2">
              <code className="min-w-0 flex-1 text-xs break-all text-[var(--text)]">
                {shown.key}
              </code>
              <button
                type="button"
                onClick={() => copy(shown.key ?? '', 'new-key')}
                className="rounded p-1.5 text-[var(--text-muted)] hover:text-[var(--text)]"
                aria-label="Copy the key"
              >
                {copied === 'new-key' ? (
                  <Check className="h-4 w-4 text-emerald-500" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {editing && (
        <Modal
          isOpen
          onClose={() => setEditing(null)}
          title={`Edit "${editing.name}"`}
          size="md"
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button
                isLoading={updateMut.isPending}
                disabled={!editName.trim() || editScopes.length === 0}
                onClick={() =>
                  updateMut.mutate({
                    id: editing.id,
                    name: editName.trim(),
                    allowedIps: readIps(editIps),
                    scopes: editScopes,
                    sendPerMinute: editScopes.includes('send') ? perMinuteOf(editPerMinute) : null,
                  })
                }
              >
                Save
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <Input
              label="Name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              maxLength={80}
            />
            <Textarea
              label="Only from these addresses (optional)"
              value={editIps}
              onChange={(e) => setEditIps(e.target.value)}
              rows={3}
              helperText="One per line or comma-separated: exact addresses, or IPv4 ranges. Empty: any address."
            />
            <ScopeFields
              idPrefix="wa-edit-key"
              scopes={editScopes}
              onScopes={setEditScopes}
              perMinute={editPerMinute}
              onPerMinute={setEditPerMinute}
            />
          </div>
        </Modal>
      )}
    </section>
  );
}
