'use client';

import { useState } from 'react';
import { Check, Copy, ShieldAlert } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { showToast } from '@/components/ui/Toast';
import type { WebhookDeliveryStatus, WebhookEndpoint, WebhookEndpointState } from '@/types/webhook';

/**
 * What the webhook and API key screens share (employer settings and Super
 * Admin → Webhooks), 11 Nov 2026.
 */

export type Tone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

export const STATE_LABEL: Record<WebhookEndpointState, { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  FAILING: { label: 'Failing', tone: 'warning' },
  OFF: { label: 'Off', tone: 'neutral' },
  AUTO_DISABLED: { label: 'Off: kept failing', tone: 'error' },
  STAFF_DISABLED: { label: 'Off: switched off by Hire Adda', tone: 'error' },
};

export const DELIVERY_STATUS_LABEL: Record<WebhookDeliveryStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting', tone: 'info' },
  RETRYING: { label: 'Retrying', tone: 'warning' },
  SUCCEEDED: { label: 'Delivered', tone: 'success' },
  FAILED: { label: 'Failed', tone: 'error' },
  CANCELLED: { label: 'Not sent', tone: 'neutral' },
};

/** The endpoint's state, for answers from before v2 too. */
export function stateOf(e: WebhookEndpoint): WebhookEndpointState {
  if (e.state) return e.state;
  if (e.staffDisabledAt) return 'STAFF_DISABLED';
  if (!e.isActive) return e.autoDisabledAt ? 'AUTO_DISABLED' : 'OFF';
  return e.failureCount > 0 ? 'FAILING' : 'ACTIVE';
}

/** A delivery's status, for rows from before v2 too. */
export function deliveryStatusOf(d: {
  status?: WebhookDeliveryStatus;
  success?: boolean;
}): WebhookDeliveryStatus {
  return d.status ?? (d.success ? 'SUCCEEDED' : 'FAILED');
}

export function errorText(err: unknown, fallback = 'Something went wrong'): string {
  const e = err as { message?: string } | null;
  return e?.message || fallback;
}

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** "1 min, 5 min, 15 min, 30 min, 1 h…" for the retry schedule. */
export function scheduleText(minutes: number[]): string {
  return minutes
    .map((m) => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${(m / 60).toFixed(1)} h`))
    .join(', ');
}

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      tooltip={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          showToast.success('Copied');
          setTimeout(() => setCopied(false), 1500);
        } catch {
          showToast.error('Copy didn’t work: select the text and copy it');
        }
      }}
    >
      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
    </Button>
  );
}

/** Formatted JSON with a copy button. */
export function JsonBlock({
  value,
  maxHeight = 'max-h-96',
}: {
  value: unknown;
  maxHeight?: string;
}) {
  const text = JSON.stringify(value, null, 2);
  return (
    <div className="relative rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)]">
      <div className="absolute top-1 right-1">
        <CopyButton value={text} label="Copy JSON" />
      </div>
      <pre
        className={`${maxHeight} overflow-auto p-3 pr-12 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-[var(--text)]`}
      >
        {text}
      </pre>
    </div>
  );
}

/** A secret or key shown once, with a copy button. */
export function SecretRevealModal({
  value,
  title,
  description,
  onClose,
}: {
  value: string | null;
  title: string;
  description: string;
  onClose: () => void;
}) {
  return (
    <Modal
      isOpen={!!value}
      onClose={onClose}
      title={title}
      footer={
        <Button onClick={onClose} tooltip="I have copied it">
          Done
        </Button>
      }
    >
      <p className="mb-3 text-sm text-[var(--text-secondary)]">{description}</p>
      <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
        <code className="min-w-0 flex-1 font-mono text-xs break-all text-[var(--text)]">
          {value}
        </code>
        {value && <CopyButton value={value} label="Copy to clipboard" />}
      </div>
      <p className="mt-3 flex items-start gap-2 text-xs text-[var(--text-muted)]">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning-dark)]" />
        Copy it now and keep it somewhere safe: it won’t be shown again.
      </p>
    </Modal>
  );
}
