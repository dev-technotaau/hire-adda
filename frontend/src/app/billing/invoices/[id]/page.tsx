'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Download,
  Receipt,
  FileText,
  AlertCircle,
  BadgeCheck,
  Clock,
  ReceiptText,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import GstInvoiceDetails from '@/components/billing/GstInvoiceDetails';
import { invoiceService } from '@/services/invoice.service';
import { gstService } from '@/services/gst.service';
import { useListHref } from '@/hooks/use-url-state';
import { useBillingAccess } from '@/hooks/use-billing-access';
import { formatPaise } from '@/types/billing';
import { gstStateName } from '@/constants/gst-states';
import { INVOICE_STATUS_LABELS, type Invoice, type InvoiceStatus } from '@/types/invoice';

const STATUS_TONE: Record<InvoiceStatus, string> = {
  DRAFT: 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
  ISSUED: 'bg-blue-100 text-blue-900',
  PAID: 'bg-green-100 text-green-900',
  VOIDED: 'bg-red-100 text-red-900',
  REFUNDED: 'bg-orange-100 text-orange-900',
};

const istDay = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

export default function InvoiceDetailPage() {
  const params = useParams();
  // "Back to invoices" returns to the list as it was left
  const invoicesHref = useListHref('/billing/invoices');
  // Asking for a GST invoice changes billing: "Buy and manage plans" on a team
  const billing = useBillingAccess();
  const id = String(params?.id ?? '');
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    try {
      setInvoice(await invoiceService.get(id));
    } catch (err) {
      setError((err as Error)?.message ?? 'Failed to load invoice');
    }
  }, [id]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    invoiceService
      .get(id)
      .then((res) => {
        if (active) setInvoice(res);
      })
      .catch((err) => {
        if (active) setError(err?.message ?? 'Failed to load invoice');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <DashboardLayout>
        <div className="flex min-h-[40dvh] items-center justify-center">
          <Spinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }
  if (!invoice) {
    return (
      <DashboardLayout>
        <div className="space-y-6">
          <PageHeader title="Invoice" />
          <Card padding="lg">
            <p className="text-[var(--text-muted)]">{error ?? 'Invoice not found.'}</p>
            <Link href={invoicesHref} className="text-primary mt-4 inline-flex items-center gap-2">
              <ArrowLeft className="h-4 w-4" /> Back to invoices
            </Link>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  const gst = invoice.gst;
  const isCreditNote = invoice.type === 'CREDIT_NOTE';
  const placeOfSupply = gstStateName(invoice.placeOfSupply);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <PageHeader
          back={{ href: '/billing/invoices', label: 'All invoices' }}
          title={invoice.invoiceNumber}
          badge={
            <span
              className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${STATUS_TONE[invoice.status]}`}
            >
              {INVOICE_STATUS_LABELS[invoice.status]}
            </span>
          }
          description={`${isCreditNote ? 'Credit note' : 'Tax invoice'} · issued ${
            invoice.issuedAt ? new Date(invoice.issuedAt).toLocaleString('en-IN') : '—'
          }`}
        />

        <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px]">
          <Card padding="lg" className="min-w-0">
            {/* How it relates to other invoices (23 Nov 2026) */}
            {gst?.creditsInvoice && (
              <p className="mt-4 text-sm text-[var(--text-secondary)] first:mt-0">
                Credits invoice <InvoiceLink invoice={gst.creditsInvoice} />.
              </p>
            )}
            {gst?.replacedBy && (
              <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 first:mt-0">
                Re-issued with your GSTIN as <InvoiceLink invoice={gst.replacedBy} />. A credit note
                cancels this one: use the new invoice for your input tax credit.
              </div>
            )}
            {gst?.replaces && (
              <p className="mt-4 text-sm text-[var(--text-secondary)] first:mt-0">
                Replaces invoice <InvoiceLink invoice={gst.replaces} />, re-issued with your GSTIN.
              </p>
            )}

            {/* Seller and buyer side by side once there's room */}
            <div className="mt-6 grid grid-cols-1 gap-6 first:mt-0 sm:grid-cols-2">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-[var(--text)]">Seller</h2>
                <div className="mt-2 space-y-1 text-sm break-words">
                  <p className="font-medium text-[var(--text)]">{invoice.sellerLegalName}</p>
                  <p className="text-[var(--text-muted)]">GSTIN: {invoice.sellerGstin}</p>
                  <p className="text-[var(--text-muted)]">State code: {invoice.sellerStateCode}</p>
                </div>
              </div>

              {(invoice.buyerLegalName || invoice.buyerGstin) && (
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[var(--text)]">Buyer</h2>
                  <div className="mt-2 space-y-1 text-sm break-words">
                    {invoice.buyerLegalName && (
                      <p className="font-medium text-[var(--text)]">{invoice.buyerLegalName}</p>
                    )}
                    {invoice.buyerGstin && (
                      <p className="text-[var(--text-muted)]">GSTIN: {invoice.buyerGstin}</p>
                    )}
                    <p className="text-[var(--text-muted)]">
                      Place of supply:{' '}
                      {placeOfSupply
                        ? `${placeOfSupply} (${invoice.placeOfSupply})`
                        : invoice.placeOfSupply}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <h2 className="mt-6 text-base font-semibold text-[var(--text)]">Line items</h2>
            <div className="overflow-x-auto">
              {/* Scrolls sideways on a phone instead of running off the page */}
              <table className="mt-2 w-full min-w-[34rem] text-sm">
                <thead className="border-b border-[var(--border)]">
                  <tr className="text-left text-xs text-[var(--text-muted)]">
                    <th className="py-2">Description</th>
                    <th className="py-2 text-center">HSN/SAC</th>
                    <th className="py-2 text-right">Qty</th>
                    <th className="py-2 text-right">Taxable</th>
                    <th className="py-2 text-right">GST</th>
                    <th className="py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.lines.map((line) => (
                    <tr key={line.id} className="border-b border-[var(--border)] last:border-0">
                      <td className="py-2.5">{line.description}</td>
                      <td className="py-2.5 text-center text-[var(--text-muted)]">
                        {line.hsnCode || line.sacCode}
                      </td>
                      <td className="py-2.5 text-right">{line.quantity}</td>
                      <td className="py-2.5 text-right">
                        {formatPaise(line.taxableAmountPaise, invoice.currency)}
                      </td>
                      <td className="py-2.5 text-right">
                        {formatPaise(
                          line.cgstPaise + line.sgstPaise + line.igstPaise,
                          invoice.currency,
                        )}
                      </td>
                      <td className="py-2.5 text-right font-semibold">
                        {formatPaise(line.totalPaise, invoice.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-6 ml-auto max-w-xs space-y-1 text-sm">
              <Row k="Subtotal" v={formatPaise(invoice.taxableAmountPaise, invoice.currency)} />
              {invoice.discountPaise > 0 && (
                <Row k="Discount" v={`- ${formatPaise(invoice.discountPaise, invoice.currency)}`} />
              )}
              {invoice.cgstPaise > 0 && (
                <Row
                  k={`CGST ${invoice.gstPercent / 2}%`}
                  v={formatPaise(invoice.cgstPaise, invoice.currency)}
                />
              )}
              {invoice.sgstPaise > 0 && (
                <Row
                  k={`SGST ${invoice.gstPercent / 2}%`}
                  v={formatPaise(invoice.sgstPaise, invoice.currency)}
                />
              )}
              {invoice.igstPaise > 0 && (
                <Row
                  k={`IGST ${invoice.gstPercent}%`}
                  v={formatPaise(invoice.igstPaise, invoice.currency)}
                />
              )}
              <div className="mt-2 flex justify-between border-t border-[var(--border)] pt-2 text-base font-bold text-[var(--text)]">
                <span>{isCreditNote ? 'Total credit' : 'Total'}</span>
                <span>{formatPaise(invoice.totalPaise, invoice.currency)}</span>
              </div>
              {invoice.refundedPaise > 0 && (
                <Row k="Refunded" v={`- ${formatPaise(invoice.refundedPaise, invoice.currency)}`} />
              )}
            </div>

            {gst && gst.creditNotes.length > 0 && (
              <div className="mt-6 border-t border-[var(--border)] pt-4">
                <h2 className="text-base font-semibold text-[var(--text)]">Credit notes</h2>
                <ul className="mt-2 space-y-1 text-sm">
                  {gst.creditNotes.map((note) => (
                    <li key={note.id} className="flex justify-between gap-4">
                      <span>
                        <InvoiceLink invoice={note} />
                        {note.issuedAt && (
                          <span className="text-[var(--text-muted)]">
                            {' '}
                            · {istDay(note.issuedAt)}
                          </span>
                        )}
                      </span>
                      <span className="font-medium text-[var(--text)]">
                        {formatPaise(note.totalPaise, invoice.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {invoice.status === 'VOIDED' && invoice.voidReason && (
              <Card padding="md" className="mt-6 border-red-300 bg-red-50">
                <p className="inline-flex items-center gap-2 text-sm text-red-900">
                  <AlertCircle className="h-4 w-4" />
                  Voided: {invoice.voidReason}
                </p>
              </Card>
            )}
          </Card>

          <div className="space-y-6 self-start">
            <Card padding="lg">
              <h2 className="text-base font-semibold text-[var(--text)]">Download</h2>
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                GST-compliant PDF — share with your accountant.
              </p>
              <a
                href={invoiceService.pdfUrl(invoice.id)}
                target="_blank"
                rel="noopener"
                className="mt-4 block"
              >
                <Button variant="primary" className="w-full">
                  <Download className="mr-2 h-4 w-4" /> Download PDF
                </Button>
              </a>
              {invoice.eInvoiceIrn && (
                <div className="mt-4 rounded-lg border border-[var(--border)] p-3 text-xs">
                  <p className="font-semibold text-[var(--text)]">E-invoice (IRP)</p>
                  <p className="mt-1 break-all text-[var(--text-muted)]">
                    IRN: {invoice.eInvoiceIrn}
                  </p>
                  {invoice.eInvoiceAckNo && (
                    <p className="text-[var(--text-muted)]">Ack #: {invoice.eInvoiceAckNo}</p>
                  )}
                </div>
              )}
              {invoice.orderId && (
                <Link href={`/billing/orders/${invoice.orderId}`} className="mt-4 block">
                  <Button variant="outline" className="w-full">
                    <FileText className="mr-2 h-4 w-4" /> View order
                  </Button>
                </Link>
              )}
              {invoice.subscriptionId && (
                <Link
                  href={`/billing/subscriptions/${invoice.subscriptionId}`}
                  className="mt-2 block"
                >
                  <Button variant="outline" className="w-full">
                    <Receipt className="mr-2 h-4 w-4" /> View subscription
                  </Button>
                </Link>
              )}
            </Card>

            {gst && !isCreditNote && !gst.replacedBy && (
              <GstInvoiceCard
                invoice={invoice}
                canManage={billing.canManage}
                onAsk={() => setAsking(true)}
              />
            )}
          </div>
        </div>
      </div>

      {asking && (
        <GstRequestModal
          invoice={invoice}
          onClose={() => setAsking(false)}
          onSent={async () => {
            setAsking(false);
            await load();
          }}
        />
      )}
    </DashboardLayout>
  );
}

function InvoiceLink({ invoice }: { invoice: { id: string; invoiceNumber: string } }) {
  return (
    <Link
      href={`/billing/invoices/${invoice.id}`}
      className="text-primary font-mono font-medium hover:underline"
    >
      {invoice.invoiceNumber}
    </Link>
  );
}

/**
 * Re-issuing this invoice with the buyer's GSTIN (23 Nov 2026): what was
 * asked and how it went, or the way to ask. Allowed until 30 November after
 * the invoice's financial year.
 */
function GstInvoiceCard({
  invoice,
  canManage,
  onAsk,
}: {
  invoice: Invoice;
  canManage: boolean;
  onAsk: () => void;
}) {
  const gst = invoice.gst!;
  const request = gst.request;
  const { allowed, reason, until } = gst.eligibility;

  if (request?.status === 'PENDING') {
    return (
      <Card padding="lg">
        <h2 className="inline-flex items-center gap-2 text-base font-semibold text-[var(--text)]">
          <Clock className="h-4 w-4 text-amber-600" /> GST invoice requested
        </h2>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          We&apos;ll re-issue this invoice for <strong>{request.legalName}</strong>, GSTIN{' '}
          <span className="font-mono">{request.gstin}</span>, usually within a working day.
          You&apos;ll get an email when it&apos;s ready.
        </p>
        {canManage && allowed && (
          <Button variant="outline" size="sm" className="mt-3" onClick={onAsk}>
            Change details
          </Button>
        )}
      </Card>
    );
  }

  return (
    <Card padding="lg">
      <h2 className="inline-flex items-center gap-2 text-base font-semibold text-[var(--text)]">
        <ReceiptText className="text-primary h-4 w-4" /> GST invoice
      </h2>
      {invoice.buyerGstin ? (
        <p className="mt-2 inline-flex items-start gap-2 text-sm text-[var(--text-secondary)]">
          <BadgeCheck className="mt-0.5 h-4 w-4 flex-none text-emerald-600" />
          <span>This invoice carries your GSTIN, so you can claim input tax credit on it.</span>
        </p>
      ) : (
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          Need your GSTIN on it to claim input tax credit? We can re-issue it.
        </p>
      )}
      {request?.status === 'DECLINED' && (
        <div className="mt-3 rounded-lg bg-[var(--bg-secondary)] p-3 text-sm">
          <p className="text-xs text-[var(--text-muted)]">
            Your request for GSTIN {request.gstin} wasn&apos;t accepted
          </p>
          {request.declineReason && (
            <p className="mt-1 whitespace-pre-line text-[var(--text)]">{request.declineReason}</p>
          )}
        </div>
      )}
      {allowed
        ? canManage && (
            <>
              <Button variant="primary" size="sm" className="mt-3 w-full" onClick={onAsk}>
                {invoice.buyerGstin
                  ? 'Correct the GST details'
                  : request?.status === 'DECLINED'
                    ? 'Ask again'
                    : 'Request a GST invoice'}
              </Button>
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                GST rules allow it until {istDay(until)}.
              </p>
            </>
          )
        : !invoice.buyerGstin &&
          reason && <p className="mt-2 text-xs text-[var(--text-muted)]">{reason}</p>}
    </Card>
  );
}

function GstRequestModal({
  invoice,
  onClose,
  onSent,
}: {
  invoice: Invoice;
  onClose: () => void;
  onSent: () => Promise<void>;
}) {
  const [addressId, setAddressId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!addressId) {
      setError('Add the GST details the invoice should carry.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      await gstService.requestInvoice(invoice.id, {
        billingAddressId: addressId,
        note: note.trim() || null,
      });
      showToast.success('Request sent. We will email you the GST invoice.');
      await onSent();
    } catch (err) {
      setError((err as Error).message ?? 'Could not send the request');
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`GST invoice for ${invoice.invoiceNumber}`}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void send()} isLoading={sending}>
            Send request
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          We&apos;ll cancel this invoice with a credit note and issue a new one for the same amount,
          carrying the GSTIN below.
          {invoice.subscriptionId && " Your subscription's next invoices will carry it too."}
        </p>
        <GstInvoiceDetails value={addressId} onChange={setAddressId} disabled={sending} />
        <Textarea
          label="Anything we should know (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={2}
        />
        {error && (
          <p className="text-error text-sm" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-[var(--text-muted)]">{k}</span>
      <span className="font-medium text-[var(--text)]">{v}</span>
    </div>
  );
}
