'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Loader2, PenLine, RefreshCw, Send } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaNumberIdentity, WaObaRequestInput } from '@/types/whatsapp';
import type { ApiError } from '@/types/api';
import { formatDate } from '@/lib/utils';

const errText = (e: unknown, fallback: string) => (e as unknown as ApiError)?.message || fallback;

/** Meta's review states, in words, with a badge colour */
const NAME_STATUS: Record<
  string,
  { label: string; variant: 'success' | 'warning' | 'error' | 'neutral' }
> = {
  APPROVED: { label: 'Approved', variant: 'success' },
  AVAILABLE_WITHOUT_REVIEW: { label: 'Approved', variant: 'success' },
  PENDING_REVIEW: { label: 'In review', variant: 'warning' },
  PENDING: { label: 'In review', variant: 'warning' },
  DEFERRED: { label: 'Decision deferred', variant: 'warning' },
  DECLINED: { label: 'Rejected', variant: 'error' },
  REJECTED: { label: 'Rejected', variant: 'error' },
  EXPIRED: { label: 'Expired', variant: 'neutral' },
  NONE: { label: 'Not reviewed', variant: 'neutral' },
};

const OBA_STATUS: Record<
  string,
  { label: string; variant: 'success' | 'warning' | 'error' | 'neutral' }
> = {
  APPROVED: { label: 'Blue tick granted', variant: 'success' },
  PENDING: { label: 'Request in review', variant: 'warning' },
  REJECTED: { label: 'Request refused', variant: 'error' },
  NOT_STARTED: { label: 'Not requested', variant: 'neutral' },
};

function StatusBadge({ value, table }: { value: string | null; table: typeof NAME_STATUS }) {
  if (!value) return <Badge variant="neutral">Unknown</Badge>;
  const s = table[value] ?? { label: value.replace(/_/g, ' ').toLowerCase(), variant: 'neutral' };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

function ObaModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    businessWebsiteUrl: '',
    primaryCountryOfOperation: 'India',
    primaryLanguage: 'English',
    parentBusinessOrBrand: '',
    links: '',
    additionalSupportingInformation: '',
  });
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const links = form.links
    .split(/\s+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const mut = useMutation({
    mutationFn: () => {
      const input: WaObaRequestInput = {
        businessWebsiteUrl: form.businessWebsiteUrl.trim(),
        primaryCountryOfOperation: form.primaryCountryOfOperation.trim(),
        primaryLanguage: form.primaryLanguage.trim(),
        supportingLinks: links,
        ...(form.parentBusinessOrBrand.trim()
          ? { parentBusinessOrBrand: form.parentBusinessOrBrand.trim() }
          : {}),
        ...(form.additionalSupportingInformation.trim()
          ? { additionalSupportingInformation: form.additionalSupportingInformation.trim() }
          : {}),
      };
      return svc.requestOfficialBusinessAccount(input);
    },
    onSuccess: () => {
      showToast.success('Blue tick requested — Meta usually answers within a few days');
      qc.invalidateQueries({ queryKey: ['wa-number-identity'] });
      onClose();
    },
    onError: (e) => showToast.error(errText(e, 'Meta refused the request')),
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Request the blue tick"
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => mut.mutate()}
            isLoading={mut.isPending}
            disabled={!form.businessWebsiteUrl.trim() || links.length === 0 || links.length > 5}
            leftIcon={<Send className="h-4 w-4" />}
          >
            Send request
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-[var(--text-muted)]">
          Meta grants the blue tick to notable, verified businesses. It needs the business verified
          in Business Manager, two-step verification on, and an approved display name. Links to
          press coverage (not paid or promotional) are what Meta weighs most. A refused request can
          be sent again after 30 days.
        </p>
        <Input
          label="Business website"
          value={form.businessWebsiteUrl}
          onChange={(e) => set('businessWebsiteUrl')(e.target.value)}
          placeholder="https://"
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Main country of operation"
            value={form.primaryCountryOfOperation}
            onChange={(e) => set('primaryCountryOfOperation')(e.target.value)}
          />
          <Input
            label="Main language"
            value={form.primaryLanguage}
            onChange={(e) => set('primaryLanguage')(e.target.value)}
          />
        </div>
        <Input
          label="Parent business or brand (optional)"
          value={form.parentBusinessOrBrand}
          onChange={(e) => set('parentBusinessOrBrand')(e.target.value)}
        />
        <Textarea
          label="Supporting links (1 to 5, one per line)"
          rows={4}
          value={form.links}
          onChange={(e) => set('links')(e.target.value)}
          error={links.length > 5 ? 'Meta takes at most 5 links' : undefined}
          helperText="Articles about the business in news or industry publications."
        />
        <Textarea
          label="Anything else Meta should know (optional)"
          rows={3}
          maxLength={2000}
          showCount
          value={form.additionalSupportingInformation}
          onChange={(e) => set('additionalSupportingInformation')(e.target.value)}
        />
      </div>
    </Modal>
  );
}

function IdentityBody({ identity }: { identity: WaNumberIdentity }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [obaOpen, setObaOpen] = useState(false);

  const nameMut = useMutation({
    mutationFn: () => svc.requestDisplayName(name.trim()),
    onSuccess: () => {
      showToast.success('New name sent to Meta for review');
      setName('');
      qc.invalidateQueries({ queryKey: ['wa-number-identity'] });
      qc.invalidateQueries({ queryKey: ['wa-channels'] });
    },
    onError: (e) => showToast.error(errText(e, 'Meta refused the new name')),
  });

  const ask = async () => {
    const ok = await confirmDialog({
      title: 'Request a new display name?',
      message: `Meta will review "${name.trim()}". Customers keep seeing "${
        identity.verifiedName ?? 'the current name'
      }" until it is approved, and you will need to re-register the number within 14 days of approval. Meta allows ten requests per number in 30 days.`,
      confirmLabel: 'Send for review',
    });
    if (ok) nameMut.mutate();
  };

  const pendingChange =
    identity.newDisplayName &&
    identity.newNameStatus &&
    !['APPROVED', 'AVAILABLE_WITHOUT_REVIEW'].includes(identity.newNameStatus);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs text-[var(--text-muted)]">Name customers see</p>
          <p className="mt-0.5 font-medium text-[var(--text)]">{identity.verifiedName ?? '—'}</p>
          <div className="mt-1">
            <StatusBadge value={identity.nameStatus} table={NAME_STATUS} />
          </div>
        </div>
        <div>
          <p className="text-xs text-[var(--text-muted)]">Official Business Account</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <StatusBadge value={identity.obaStatus} table={OBA_STATUS} />
            {identity.obaStatus !== 'APPROVED' && identity.obaStatus !== 'PENDING' && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<BadgeCheck className="h-4 w-4" />}
                onClick={() => setObaOpen(true)}
              >
                Request blue tick
              </Button>
            )}
          </div>
        </div>
      </div>

      {identity.newDisplayName && (
        <div
          className={`rounded-lg border p-3 text-sm ${
            identity.newNameStatus === 'REJECTED' || identity.newNameStatus === 'DECLINED'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          <p>
            Requested name: <span className="font-semibold">{identity.newDisplayName}</span> —{' '}
            <StatusBadge value={identity.newNameStatus} table={NAME_STATUS} />
          </p>
          {identity.rejectionText && <p className="mt-1">Why: {identity.rejectionText}</p>}
          {identity.reRegisterBy && (
            <p className="mt-1 font-medium">
              Approved. Re-register this number (Business profile → Registration) by{' '}
              {formatDate(identity.reRegisterBy)} so customers see the new name.
            </p>
          )}
        </div>
      )}

      {!pendingChange && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Input
              label="New display name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="The business name, as on its website and documents"
              helperText="Meta checks it matches the business's branding; no personal names or generic words."
            />
          </div>
          <Button
            onClick={ask}
            isLoading={nameMut.isPending}
            disabled={name.trim().length < 3 || name.trim() === identity.verifiedName}
            leftIcon={<PenLine className="h-4 w-4" />}
          >
            Request change
          </Button>
        </div>
      )}

      {!identity.available && identity.error && (
        <p className="text-xs text-amber-700">
          Meta did not answer the last check: {identity.error}
        </p>
      )}
      <ObaModal isOpen={obaOpen} onClose={() => setObaOpen(false)} />
    </div>
  );
}

/**
 * The default number's display name — with a change request and Meta's verdict
 * on it — and its Official Business Account (blue tick) request.
 */
export default function NumberIdentitySection() {
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-number-identity'],
    queryFn: () => svc.getNumberIdentity(),
  });
  const refreshMut = useMutation({
    mutationFn: () => svc.refreshNumberIdentity(),
    onSuccess: (res) => {
      qc.setQueryData(['wa-number-identity'], res);
      showToast.success('Refreshed from Meta');
    },
    onError: (e) => showToast.error(errText(e, 'Could not reach Meta')),
  });
  const identity = data?.data;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <BadgeCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Display name and
          blue tick
        </h2>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => refreshMut.mutate()}
          isLoading={refreshMut.isPending}
          leftIcon={<RefreshCw className="h-4 w-4" />}
        >
          Check with Meta
        </Button>
      </div>
      <p className="text-xs text-[var(--text-muted)]">
        The name shown at the top of every chat, and the Official Business Account badge. Meta
        reviews both; its decision on a name arrives here on its own.
      </p>
      <div className="rounded-xl border border-[var(--border)] bg-white p-4">
        {isLoading && (
          <p className="flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </p>
        )}
        {isError && (
          <p className="text-center text-sm text-red-600">Failed to load the display name.</p>
        )}
        {identity && <IdentityBody identity={identity} />}
      </div>
    </section>
  );
}
