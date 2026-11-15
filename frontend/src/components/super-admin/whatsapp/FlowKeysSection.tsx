'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Loader2, RefreshCw, RotateCw, ShieldCheck, Upload } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaFlowKeyHealth, WaFlowKeyState } from '@/types/whatsapp';
import type { ApiError } from '@/types/api';
import { formatDate } from '@/lib/utils';

const errText = (e: unknown, fallback: string) => (e as unknown as ApiError)?.message || fallback;

const HEALTH: Record<
  WaFlowKeyHealth,
  { label: string; variant: 'success' | 'warning' | 'error' | 'neutral'; help: string }
> = {
  VALID: {
    label: 'Working',
    variant: 'success',
    help: 'Meta holds the active key below, and its signature is valid.',
  },
  VALID_ENV: {
    label: 'Working (server key)',
    variant: 'success',
    help: 'Meta holds the key from the server settings (WA_FLOW_PRIVATE_KEY). Create a key here to manage and rotate it from the console.',
  },
  MISMATCH: {
    label: 'Signature mismatch',
    variant: 'error',
    help: 'Meta reports the key signature does not match. Upload the active key again.',
  },
  UNKNOWN_KEY: {
    label: 'Unknown key',
    variant: 'error',
    help: 'Meta holds a key this server cannot decrypt with, so forms that call back cannot be answered. Rotate to a new key.',
  },
  MISSING: {
    label: 'No key at Meta',
    variant: 'warning',
    help: 'Meta holds no key for this number. Forms that call back need one: create it.',
  },
  ERROR: {
    label: 'Check failed',
    variant: 'warning',
    help: 'Meta did not answer the check. Try again.',
  },
};

const KEY_STATUS: Record<string, string> = {
  ACTIVE: 'Active',
  PREVIOUS: 'Previous (still decrypts)',
  PENDING: 'Uploading',
  RETIRED: 'Retired',
};

function KeysBody({ state }: { state: WaFlowKeyState }) {
  const qc = useQueryClient();
  const set = (res: { data?: WaFlowKeyState }) => qc.setQueryData(['wa-flow-keys'], res);
  const onErr = (fallback: string) => (e: unknown) => showToast.error(errText(e, fallback));

  const checkMut = useMutation({
    mutationFn: () => svc.checkFlowKeys(),
    onSuccess: set,
    onError: onErr('Could not reach Meta'),
  });
  const rotateMut = useMutation({
    mutationFn: () => svc.rotateFlowKey(),
    onSuccess: (res) => {
      set(res);
      showToast.success('New key active — the previous one keeps working for 7 days');
    },
    onError: onErr('Could not rotate the key'),
  });
  const uploadMut = useMutation({
    mutationFn: () => svc.reuploadFlowKey(),
    onSuccess: (res) => {
      set(res);
      showToast.success('Active key uploaded to Meta again');
    },
    onError: onErr('Could not upload the key'),
  });
  const retireMut = useMutation({
    mutationFn: (id: string) => svc.retireFlowKey(id),
    onSuccess: (res) => {
      set(res);
      showToast.success('Key retired');
    },
    onError: onErr('Could not retire the key'),
  });

  const rotate = async () => {
    const ok = await confirmDialog({
      title: state.keys.some((k) => k.status === 'ACTIVE') ? 'Rotate the key?' : 'Create a key?',
      message:
        'A new key is made and uploaded to Meta for this number. Forms already open on phones keep working: the previous key still decrypts for 7 days.',
      confirmLabel: 'Continue',
    });
    if (ok) rotateMut.mutate();
  };

  const retire = async (id: string) => {
    const ok = await confirmDialog({
      title: 'Retire this key now?',
      message:
        'Forms opened before the last rotation stop working at once. The private key is erased.',
      confirmLabel: 'Retire',
      variant: 'danger',
    });
    if (ok) retireMut.mutate(id);
  };

  const health = state.health ? HEALTH[state.health] : null;
  const hasActive = state.keys.some((k) => k.status === 'ACTIVE');
  const visible = state.keys.filter((k) => k.status !== 'RETIRED').slice(0, 5);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {health ? (
          <Badge variant={health.variant}>{health.label}</Badge>
        ) : (
          <Badge variant="neutral">Not checked yet</Badge>
        )}
        {state.checkedAt && (
          <span className="text-xs text-[var(--text-muted)]">
            checked {formatDate(state.checkedAt, 'MMM dd, HH:mm')}
          </span>
        )}
      </div>
      {health && <p className="text-xs text-[var(--text-secondary)]">{health.help}</p>}
      {state.error && <p className="text-xs text-amber-700">{state.error}</p>}

      {visible.length > 0 && (
        <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
          {visible.map((k) => (
            <li key={k.id} className="flex flex-col gap-1 p-2 text-xs sm:flex-row sm:items-center">
              <code className="font-mono break-all text-[var(--text)]">{k.fingerprint}</code>
              <span className="text-[var(--text-muted)] sm:ml-auto">
                {KEY_STATUS[k.status] ?? k.status}
                {k.status === 'PREVIOUS' && k.retireAt
                  ? ` until ${formatDate(k.retireAt, 'MMM dd')}`
                  : ` · ${formatDate(k.activatedAt ?? k.createdAt, 'MMM dd, yyyy')}`}
              </span>
              {k.status === 'PREVIOUS' && (
                <Button size="sm" variant="ghost" onClick={() => retire(k.id)}>
                  Retire now
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={rotate}
          isLoading={rotateMut.isPending}
          leftIcon={<RotateCw className="h-4 w-4" />}
        >
          {hasActive ? 'Rotate key' : 'Create key'}
        </Button>
        {hasActive && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => uploadMut.mutate()}
            isLoading={uploadMut.isPending}
            leftIcon={<Upload className="h-4 w-4" />}
          >
            Upload again
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => checkMut.mutate()}
          isLoading={checkMut.isPending}
          leftIcon={<RefreshCw className="h-4 w-4" />}
        >
          Check with Meta
        </Button>
      </div>
      <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        The private half never leaves the server and is stored encrypted. Keys are checked daily.
      </p>
    </div>
  );
}

/**
 * The encryption key WhatsApp Flows that call back to this server are
 * encrypted to: whether Meta holds the right one, and rotating it.
 */
export default function FlowKeysSection() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-flow-keys'],
    queryFn: () => svc.getFlowKeys(),
  });
  const state = data?.data;
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
        <KeyRound className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Flows encryption key
      </h2>
      <p className="text-xs text-[var(--text-muted)]">
        Forms that fetch answers from this server (dynamic WhatsApp Flows) are encrypted to this
        number&apos;s key. If Meta holds the wrong key, those forms fail to open.
      </p>
      <div className="rounded-xl border border-[var(--border)] bg-white p-4">
        {isLoading && (
          <p className="flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </p>
        )}
        {isError && <p className="text-center text-sm text-red-600">Failed to load the keys.</p>}
        {state && <KeysBody state={state} />}
      </div>
    </section>
  );
}
