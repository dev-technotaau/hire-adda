'use client';

import { useEffect, useState } from 'react';
import { Building2, Pencil, Plus } from 'lucide-react';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import { AddressFormModal } from '@/components/billing/BillingAddressesSection';
import { addressGstProblem } from '@/lib/gst-address';
import {
  billingAddressService,
  type BillingAddress,
  type BillingAddressInput,
} from '@/services/billing-address.service';
import { gstService } from '@/services/gst.service';

/**
 * Pick the GST details an invoice carries (23 Nov 2026): one of the account's
 * saved billing addresses with a GSTIN and legal name, or a new one (started
 * from the company profile's GSTIN, name and address). Used by checkout's
 * "Get a GST invoice" and an invoice's "Request a GST invoice". `value` is
 * the chosen address id; the first usable one (the default first) is chosen
 * when there's none.
 */
export default function GstInvoiceDetails({
  value,
  onChange,
  disabled = false,
}: {
  value: string | null;
  onChange: (billingAddressId: string | null) => void;
  disabled?: boolean;
}) {
  const [addresses, setAddresses] = useState<BillingAddress[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<BillingAddress | 'new' | null>(null);
  const [prefill, setPrefill] = useState<Partial<BillingAddressInput> | null>(null);

  const usable = (addresses ?? []).filter((a) => !addressGstProblem(a));
  // Saved with a GSTIN that doesn't check out yet (no legal name, another state…)
  const fixable = (addresses ?? []).filter((a) => a.gstNumber && addressGstProblem(a));

  async function load(select?: string) {
    try {
      const list = await billingAddressService.list();
      setAddresses(list);
      const ok = list.filter((a) => !addressGstProblem(a));
      if (select && ok.some((a) => a.id === select)) onChange(select);
      else if (!value || !ok.some((a) => a.id === value)) onChange(ok[0]?.id ?? null);
    } catch (err) {
      setError((err as Error).message ?? 'Could not load your billing addresses');
    }
  }

  useEffect(() => {
    void load();
    // The company's GSTIN, name and address, for a first GST address
    gstService
      .prefill()
      .then((p) => setPrefill(p))
      .catch(() => setPrefill(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, []);

  if (error) return <p className="text-sm text-[var(--error)]">{error}</p>;
  if (!addresses) {
    return (
      <div className="flex justify-center py-3">
        <Spinner size="sm" />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {usable.length > 0 && (
        <fieldset className="space-y-2" disabled={disabled}>
          <legend className="sr-only">GST details for the invoice</legend>
          {usable.map((a) => (
            <label
              key={a.id}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm transition-colors ${
                value === a.id
                  ? 'border-primary bg-primary/5'
                  : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]'
              }`}
            >
              <input
                type="radio"
                name="gst-invoice-address"
                checked={value === a.id}
                onChange={() => onChange(a.id)}
                className="mt-1"
              />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-[var(--text)]">{a.legalName}</span>
                <span className="block font-mono text-xs text-[var(--text-secondary)]">
                  GSTIN {a.gstNumber}
                </span>
                <span className="block truncate text-xs text-[var(--text-muted)]">
                  {a.line1}
                  {a.line2 ? `, ${a.line2}` : ''}, {a.city}, {a.stateName} {a.pincode}
                </span>
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setEditing(a);
                }}
                className="flex-none rounded p-1 text-[var(--text-muted)] hover:text-[var(--text)]"
                aria-label={`Edit ${a.legalName ?? 'address'}`}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </label>
          ))}
        </fieldset>
      )}

      {usable.length === 0 && (
        <p className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
          <Building2 className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
          Add your GSTIN, the legal name it&apos;s registered under and your registered address.
        </p>
      )}

      {fixable.map((a) => (
        <div
          key={a.id}
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
        >
          <span className="font-mono">{a.gstNumber}</span>: {addressGstProblem(a)}{' '}
          <button
            type="button"
            onClick={() => setEditing(a)}
            className="font-medium underline"
            disabled={disabled}
          >
            Fix it
          </button>
        </div>
      ))}

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setEditing('new')}
        disabled={disabled}
      >
        <Plus className="mr-1.5 h-4 w-4" />
        {usable.length > 0 ? 'Use other GST details' : 'Add GST details'}
      </Button>

      {editing && (
        <AddressFormModal
          requireGst
          initial={editing === 'new' ? null : editing}
          // The company profile's details, for a first one
          prefill={editing === 'new' && usable.length === 0 ? prefill : null}
          onClose={() => setEditing(null)}
          onSaved={async (saved) => {
            setEditing(null);
            await load(saved.id);
          }}
        />
      )}
    </div>
  );
}
