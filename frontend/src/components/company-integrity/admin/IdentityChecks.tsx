'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Info, Landmark, XCircle } from 'lucide-react';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import {
  REGISTRY_OVERRIDE_MIN_NOTE,
  type CheckLevel,
  type DocumentForensics,
  type IdentityCheck,
  type RegistryRecord,
} from '@/types/company-integrity';

/**
 * Reviewer widgets (company integrity): what a company's own numbers say
 * (GSTIN check digit and state, PAN holder type and initial, CIN parts),
 * the GST registry's answer, and what an uploaded document says about itself.
 */

/** Who answered for the registry (GST_REGISTRY_PROVIDER). */
const PROVIDER_LABEL: Record<string, string> = {
  gstinapi: 'gstinapi.in',
  cashfree: 'Cashfree',
};

const LEVEL: Record<CheckLevel, { icon: typeof Info; cls: string }> = {
  pass: { icon: CheckCircle2, cls: 'text-emerald-600' },
  info: { icon: Info, cls: 'text-[var(--text-muted)]' },
  warn: { icon: AlertTriangle, cls: 'text-amber-600' },
  fail: { icon: XCircle, cls: 'text-red-600' },
};

export default function IdentityChecks({
  checks,
  title = 'What the numbers say',
  empty = 'No legal numbers to check.',
}: {
  checks: IdentityCheck[];
  title?: string;
  empty?: string;
}) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
        {title}
      </div>
      {checks.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">{empty}</p>
      ) : (
        <ul className="space-y-1.5">
          {checks.map((c) => {
            const { icon: Icon, cls } = LEVEL[c.level];
            return (
              <li key={c.id + c.title} className="flex gap-2 text-sm">
                <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', cls)} aria-label={c.level} />
                <span className="min-w-0">
                  <span className="text-[var(--text)]">{c.title}</span>
                  {c.detail && (
                    <span className="block text-xs text-[var(--text-secondary)]">{c.detail}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The GST registry's answer for a GSTIN, and a button to ask (or ask again). */
export function RegistryPanel({
  gstin,
  record: initial,
  configured,
  portalUrl = 'https://services.gst.gov.in/services/searchtp',
  onCheck,
}: {
  gstin: string;
  record: RegistryRecord | null;
  configured: boolean;
  portalUrl?: string;
  /** Ask the registry (`force`: even when a fresh answer is stored) */
  onCheck?: (force: boolean) => Promise<RegistryRecord>;
}) {
  const [record, setRecord] = useState<RegistryRecord | null>(initial);
  const [busy, setBusy] = useState(false);
  const ask = async (force: boolean) => {
    if (!onCheck) return;
    setBusy(true);
    try {
      setRecord(await onCheck(force));
    } catch (err) {
      showToast.error((err as { message?: string }).message || 'The registry could not be asked');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-lg border border-[var(--border)] p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
          <Landmark className="h-3.5 w-3.5" /> GST registry ·{' '}
          <span className="font-mono">{gstin}</span>
        </div>
        {configured && onCheck && (
          <Button size="sm" variant="outline" isLoading={busy} onClick={() => ask(Boolean(record))}>
            {record ? 'Ask again' : 'Check with the registry'}
          </Button>
        )}
      </div>
      {!configured ? (
        <p className="text-sm text-[var(--text-secondary)]">
          No registry is connected. Check it by hand on the{' '}
          <a
            href={portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            GST portal&apos;s taxpayer search <ExternalLink className="inline h-3 w-3" />
          </a>
          : the legal name and status should match the certificate.
        </p>
      ) : !record ? (
        <p className="text-sm text-[var(--text-muted)]">Not checked yet.</p>
      ) : record.outcome === 'NOT_FOUND' ? (
        <p className="text-sm font-medium text-red-700">The registry has no such GSTIN.</p>
      ) : record.outcome === 'ERROR' ? (
        <p className="text-sm text-amber-800">
          The registry couldn&apos;t be asked: {record.error ?? 'unknown error'}.
        </p>
      ) : (
        <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
          {(
            [
              ['Status', record.status],
              ['Legal name', record.legalName],
              ['Trade name', record.tradeName],
              ['Registered', record.registeredOn],
              ...(record.cancelledOn
                ? ([['Cancelled', record.cancelledOn]] as Array<[string, string | null]>)
                : []),
              ['Constitution', record.constitution],
              ['Taxpayer type', record.taxpayerType],
              ['Principal address', record.address],
              ['Business', record.natureOfBusiness.join(', ') || null],
            ] as Array<[string, string | null]>
          ).map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-[var(--text-secondary)]">{k}</dt>
              <dd
                className={cn(
                  'break-words text-[var(--text)]',
                  k === 'Status' && !record.active && 'font-semibold text-red-700',
                )}
              >
                {v ?? '—'}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {record && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          {record.cached ? 'Stored answer' : 'Asked just now'} ·{' '}
          {new Date(record.fetchedAt).toLocaleString('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}{' '}
          · via {PROVIDER_LABEL[record.provider] ?? record.provider}
        </p>
      )}
    </div>
  );
}

export interface RegistryOverride {
  override: boolean;
  note: string;
}

/**
 * Approving over a GST registry red flag (a GSTIN never issued, or a
 * registration that isn't active): the reviewer says they checked it
 * themselves and why. The API refuses the approval without both.
 */
export function RegistryOverrideField({
  flag,
  value,
  onChange,
}: {
  flag: string;
  value: RegistryOverride;
  onChange: (value: RegistryOverride) => void;
}) {
  const short = value.override && value.note.trim().length < REGISTRY_OVERRIDE_MIN_NOTE;
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
      <p className="flex gap-2">
        <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{flag}</span>
      </p>
      <label className="mt-2 flex items-start gap-2">
        <input
          type="checkbox"
          className="accent-primary mt-0.5 h-4 w-4"
          checked={value.override}
          onChange={(e) => onChange({ ...value, override: e.target.checked })}
        />
        <span>I checked this GSTIN myself (the GST portal, the documents) and approve anyway.</span>
      </label>
      {value.override && (
        <div className="mt-2">
          <textarea
            rows={2}
            maxLength={1000}
            value={value.note}
            onChange={(e) => onChange({ ...value, note: e.target.value })}
            placeholder="Why, for the history (e.g. re-registered under a new GSTIN, certificate checked)"
            className="w-full rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-sm text-[var(--text)] focus:ring-2 focus:ring-red-200 focus:outline-none"
          />
          {short && (
            <p className="mt-1 text-xs">
              Say why in at least {REGISTRY_OVERRIDE_MIN_NOTE} characters.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Whether an override is needed and not given yet. */
export function registryOverrideMissing(flag: string | null, value: RegistryOverride): boolean {
  return (
    Boolean(flag) && !(value.override && value.note.trim().length >= REGISTRY_OVERRIDE_MIN_NOTE)
  );
}

/** What a document says about itself (type, software, dates, edits). */
export function ForensicsSummary({ forensics }: { forensics: DocumentForensics | null }) {
  if (!forensics) return null;
  const concerns = forensics.flags.filter((f) => f.level !== 'info');
  const info = forensics.flags.filter((f) => f.level === 'info');
  const software = forensics.pdf
    ? [forensics.pdf.producer, forensics.pdf.creator].filter(Boolean).join(' / ')
    : forensics.image?.software;
  return (
    <div className="mt-1 space-y-0.5 text-xs">
      {concerns.map((f) => (
        <div
          key={f.code}
          className={cn('flex gap-1', f.level === 'fail' ? 'text-red-700' : 'text-amber-800')}
        >
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {f.detail}
        </div>
      ))}
      <div className="text-[var(--text-muted)]">
        {forensics.detectedType.toUpperCase()}
        {forensics.pdf?.pages ? ` · ${forensics.pdf.pages} page(s)` : ''}
        {software ? ` · made with ${software}` : ''}
        {forensics.pdf?.createdAt ? ` · created ${forensics.pdf.createdAt.slice(0, 10)}` : ''}
        {info.length > 0 ? ` · ${info.map((f) => f.detail).join(' ')}` : ''}
      </div>
    </div>
  );
}
