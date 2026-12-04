'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CreditCard, Smartphone, Building, Check, Trash2, Star, Plus, Receipt } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import BillingListSkeleton from '@/components/billing/BillingListSkeleton';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import BillingAddressesSection from '@/components/billing/BillingAddressesSection';
import { paymentMethodService } from '@/services/payment-method.service';
import { usePricingHref } from '@/lib/pricing-href';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import type { PaymentMethodToken } from '@/types/payment-method';

export default function PaymentMethodsPage() {
  const [items, setItems] = useState<PaymentMethodToken[]>([]);
  const [loading, setLoading] = useState(true);
  const pricingHref = usePricingHref();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await paymentMethodService.list();
      setItems(res);
    } catch (err) {
      setError((err as Error).message ?? 'Failed to load payment methods');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function setDefault(id: string) {
    setBusy(id);
    try {
      await paymentMethodService.setDefault(id);
      await load();
    } catch (err) {
      showToast.error((err as Error).message ?? 'Failed to update default');
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    if (
      !(await confirmDialog({
        title: 'Remove payment method',
        message: 'Remove this payment method? Auto-renew subscriptions using it will fail.',
        confirmLabel: 'Remove',
        variant: 'danger',
      }))
    )
      return;
    setBusy(id);
    try {
      await paymentMethodService.remove(id);
      await load();
    } catch (err) {
      showToast.error((err as Error).message ?? 'Failed to remove');
    } finally {
      setBusy(null);
    }
  }

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <PageHeader
          title="Payment methods"
          description="Saved cards, UPI handles and net-banking mandates used for auto-renew."
          actions={
            <>
              {/* Was the "Back to billing" link above the title */}
              <Link href="/billing/orders">
                <Button variant="ghost" leftIcon={<Receipt className="h-4 w-4" />}>
                  Order history
                </Button>
              </Link>
              <Link href={pricingHref}>
                <Button variant="outline">
                  <Plus className="mr-2 h-4 w-4" /> Add via new purchase
                </Button>
              </Link>
            </>
          }
        />

        {loading && <BillingListSkeleton rows={2} />}
        {error && (
          <Card padding="lg">
            <p className="text-error text-sm" role="alert">
              {error}
            </p>
          </Card>
        )}

        {!loading && !error && items.length === 0 && (
          <Card padding="sm">
            <EmptyState
              icon={CreditCard}
              title="No saved methods"
              description="Saved methods are added automatically when you set up auto-renew on a subscription. Subscribe to Vendor Connect to register your first eMandate or UPI AutoPay."
              action={
                <Link href="/pricing#vendor_connect">
                  <Button variant="primary">View pricing</Button>
                </Link>
              }
            />
          </Card>
        )}

        {!loading && !error && items.length > 0 && (
          <div className="space-y-3">
            {items.map((m) => (
              <MethodRow
                key={m.id}
                method={m}
                busy={busy === m.id}
                onSetDefault={() => void setDefault(m.id)}
                onRemove={() => void remove(m.id)}
              />
            ))}
            <p className="text-xs text-[var(--text-muted)]">
              Methods are saved on Razorpay&apos;s PCI-compliant vault. Hire Adda only stores
              tokenized references — never your full card number.
            </p>
          </div>
        )}

        <BillingAddressesSection />
      </div>
    </DashboardLayout>
  );
}

function MethodRow({
  method,
  busy,
  onSetDefault,
  onRemove,
}: {
  method: PaymentMethodToken;
  busy: boolean;
  onSetDefault: () => void;
  onRemove: () => void;
}) {
  const Icon = method.type === 'CARD' ? CreditCard : method.type === 'VPA' ? Smartphone : Building;
  const label =
    method.type === 'CARD' && method.last4
      ? `${method.network ?? 'Card'} •• ${method.last4}`
      : method.type === 'VPA' && method.vpaHandle
        ? method.vpaHandle
        : method.type === 'NETBANKING' && method.bankCode
          ? method.bankCode
          : method.type.toLowerCase();
  const expires =
    method.expiryMonth && method.expiryYear
      ? `${String(method.expiryMonth).padStart(2, '0')}/${method.expiryYear}`
      : null;
  return (
    <Card padding="md">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="bg-primary/10 text-primary flex h-12 w-12 flex-none items-center justify-center rounded-xl">
            <Icon className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-semibold text-[var(--text)]">
              <span className="min-w-0 break-all">{label}</span>
              {method.isDefault && (
                <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-900">
                  <Star className="h-3 w-3 fill-current" /> Default
                </span>
              )}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {method.type.toLowerCase()}
              {expires && ` · expires ${expires}`}
              {' · added '}
              {new Date(method.createdAt).toLocaleDateString('en-IN')}
            </p>
          </div>
        </div>
        <div className="flex flex-none gap-2 pl-15 sm:pl-0">
          {!method.isDefault && (
            <Button
              variant="outline"
              size="sm"
              onClick={onSetDefault}
              isLoading={busy}
              disabled={busy}
              aria-label="Make default"
              tooltip="Make default"
            >
              <Check className="h-4 w-4" />
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={onRemove}
            isLoading={busy}
            disabled={busy}
            aria-label="Remove"
            tooltip="Remove"
          >
            <Trash2 className="text-error h-4 w-4" />
          </Button>
        </div>
      </div>
    </Card>
  );
}
