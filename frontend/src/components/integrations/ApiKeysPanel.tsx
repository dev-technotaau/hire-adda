'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BookOpen, KeyRound, Plus, Trash2 } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { formatRelativeDate } from '@/lib/utils';
import { apiFieldErrors } from '@/lib/form-errors';
import { apiKeyService } from '@/services/webhook.service';
import type { ApiKey, ApiKeyScopeOption } from '@/types/webhook';
import { CopyButton, SecretRevealModal, errorText } from './shared';

/**
 * Settings → Webhooks & API, the API half (11 Nov 2026; backend
 * services/webhooks/api-keys.ts): keys for the read-only integrations API.
 * A key reads the company's jobs and applications (with what the dashboard
 * shows of the candidates), shown once when made, revoked at once. It reads
 * as the person who made it: only the scopes their role covers can be
 * chosen, and a key whose maker left or lost access says so here.
 */

const KEYS_KEY = ['api-keys', 'list'] as const;
const API_BASE = 'https://api.hireadda.in/api/v1/integrations';

const EXPIRY_OPTIONS = [
  { value: '', label: 'Until revoked' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' },
];

const STATE_TONE: Record<ApiKey['state'], 'success' | 'neutral' | 'warning'> = {
  ACTIVE: 'success',
  REVOKED: 'neutral',
  EXPIRED: 'warning',
};
const STATE_TEXT: Record<ApiKey['state'], string> = {
  ACTIVE: 'Active',
  REVOKED: 'Revoked',
  EXPIRED: 'Expired',
};

export default function ApiKeysPanel() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: KEYS_KEY, queryFn: () => apiKeyService.list() });
  const data = list.data?.data;
  const keys = data?.items ?? [];
  const included = data?.plan.included ?? true;
  const atLimit = Boolean(data && data.limits.active >= data.limits.maxKeys);

  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);

  const revoke = async () => {
    if (!revoking) return;
    try {
      await apiKeyService.revoke(revoking.id);
      showToast.success('Key revoked: it stops working now');
      qc.invalidateQueries({ queryKey: KEYS_KEY });
    } catch (err) {
      showToast.error(errorText(err, 'Couldn’t revoke the key'));
    } finally {
      setRevoking(null);
    }
  };

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-light,#eef2ff)]">
            <KeyRound className="text-primary h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-[var(--text)]">API keys</h3>
            <p className="text-sm text-[var(--text-muted)]">
              Let your own systems read your jobs and applications (with the candidates’ details and
              CVs your dashboard shows). Read-only: a key changes nothing.
            </p>
            <Link
              href="/developers/api"
              className="text-primary mt-1 inline-flex items-center gap-1 text-sm font-medium hover:underline"
            >
              <BookOpen className="h-4 w-4" /> API docs
            </Link>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={!included || atLimit}
            onClick={() => setCreating(true)}
            tooltip={
              !included
                ? 'API keys come with the job posting and CV database plans'
                : atLimit
                  ? `Up to ${data?.limits.maxKeys} active keys: revoke one first`
                  : 'Make an API key'
            }
          >
            <Plus className="mr-1 h-4 w-4" />
            New API key
          </Button>
          {data && (
            <span className="text-xs text-[var(--text-muted)]">
              {data.limits.active} of {data.limits.maxKeys} active · {data.limits.requestsPerMinute}{' '}
              requests a minute each
            </span>
          )}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--bg-secondary)] p-3 text-xs">
        <span className="text-[var(--text-muted)]">Base URL</span>
        <code className="min-w-0 flex-1 break-all text-[var(--text)]">{API_BASE}</code>
        <CopyButton value={API_BASE} label="Copy the base URL" />
      </div>

      {list.isLoading ? (
        <p className="py-4 text-center text-sm text-[var(--text-muted)]">Loading keys…</p>
      ) : keys.length === 0 ? (
        <p className="py-4 text-center text-sm text-[var(--text-muted)]">No API keys yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--text-secondary)]">
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Key</th>
                <th className="px-3 py-2 font-medium">Access</th>
                <th className="px-3 py-2 font-medium">Last used</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {keys.map((k) => (
                <tr key={k.id}>
                  <td className="px-3 py-2">
                    <span className="font-medium text-[var(--text)]">{k.name}</span>
                    <span className="block text-xs text-[var(--text-muted)]">
                      Made {formatRelativeDate(k.createdAt)}
                      {k.createdBy?.name ? ` by ${k.createdBy.name}` : ''}
                      {k.expiresAt && k.state === 'ACTIVE'
                        ? ` · expires ${new Date(k.expiresAt).toLocaleDateString('en-IN')}`
                        : ''}
                    </span>
                    {k.access && !k.access.ok && k.access.problem && (
                      <span className="mt-1 flex items-start gap-1 text-xs text-[var(--warning-dark)]">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                        <span>
                          {k.access.problem}, so it can’t use {k.access.heldBack.join(', ')}. Make a
                          new key and revoke this one.
                        </span>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{k.prefix}…</td>
                  <td className="px-3 py-2 text-xs">{k.scopes.join(', ')}</td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">
                    {k.lastUsedAt ? formatRelativeDate(k.lastUsedAt) : 'Never'}
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant={STATE_TONE[k.state]} size="sm">
                      {STATE_TEXT[k.state]}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {k.state === 'ACTIVE' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setRevoking(k)}
                        tooltip="Revoke this key"
                      >
                        <Trash2 className="h-4 w-4 text-[var(--error)]" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <CreateKeyModal
        isOpen={creating}
        scopes={data?.scopes ?? []}
        onClose={() => setCreating(false)}
        onCreated={(apiKey) => {
          setCreating(false);
          qc.invalidateQueries({ queryKey: KEYS_KEY });
          setRevealed(apiKey);
        }}
      />
      <SecretRevealModal
        value={revealed}
        title="Your new API key"
        description="Send it as “Authorization: Bearer <key>”. The company’s owner and Integrations members were told a key was made."
        onClose={() => setRevealed(null)}
      />
      <ConfirmDialog
        isOpen={!!revoking}
        onClose={() => setRevoking(null)}
        onConfirm={revoke}
        title="Revoke API key"
        message={`Revoke “${revoking?.name ?? ''}” (${revoking?.prefix ?? ''}…)? Anything using it stops working at once.`}
        confirmLabel="Revoke"
        variant="danger"
      />
    </Card>
  );
}

function CreateKeyModal({
  isOpen,
  scopes,
  onClose,
  onCreated,
}: {
  isOpen: boolean;
  scopes: ApiKeyScopeOption[];
  onClose: () => void;
  onCreated: (apiKey: string) => void;
}) {
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<string[]>(['jobs:read', 'applications:read']);
  // A key reads as its maker: only the scopes their role covers
  const allowed = (value: string) => scopes.find((s) => s.value === value)?.allowed ?? true;
  const picked = chosen.filter(allowed);
  const [expiry, setExpiry] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setErrors({});
    if (!name.trim()) {
      setErrors({ name: 'Name the key (what uses it)' });
      return;
    }
    if (picked.length === 0) {
      setErrors({ scopes: 'Choose what the key may read' });
      return;
    }
    setSaving(true);
    try {
      const res = await apiKeyService.create({
        name: name.trim(),
        scopes: picked,
        expiresInDays: expiry ? Number(expiry) : null,
      });
      setName('');
      setExpiry('');
      onCreated(res.data.apiKey);
    } catch (err) {
      const fields = apiFieldErrors(err);
      if (Object.keys(fields).length) setErrors(fields);
      else showToast.error(errorText(err, 'Couldn’t make the key'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="New API key"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} isLoading={saving}>
            Make the key
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Input
          label="Name"
          placeholder="e.g. ATS sync"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
          maxLength={80}
        />
        <div>
          <p className="mb-1 text-sm font-medium text-[var(--text)]">What it may read</p>
          {errors.scopes && <p className="mb-1 text-xs text-[var(--error)]">{errors.scopes}</p>}
          <div className="space-y-1.5">
            {scopes.map((s) => {
              const ok = s.allowed ?? true;
              return (
                <label
                  key={s.value}
                  className={`flex items-start gap-2 text-sm ${
                    ok ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 rounded border-[var(--border)]"
                    checked={ok && chosen.includes(s.value)}
                    disabled={!ok}
                    onChange={() =>
                      setChosen((prev) =>
                        prev.includes(s.value)
                          ? prev.filter((x) => x !== s.value)
                          : [...prev, s.value],
                      )
                    }
                  />
                  <span>
                    {s.label} <code className="text-xs text-[var(--text-muted)]">{s.value}</code>
                    {!ok && s.permissionLabel && (
                      <span className="block text-xs text-[var(--warning-dark)]">
                        Needs “{s.permissionLabel}”, which your role doesn’t include.
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            A key reads as you: if you leave the team or lose access to something, it stops reading
            that.
          </p>
        </div>
        <Select
          label="Works"
          options={EXPIRY_OPTIONS}
          value={expiry}
          onChange={setExpiry}
          clearable={false}
        />
      </div>
    </Modal>
  );
}
