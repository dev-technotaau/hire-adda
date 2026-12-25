/**
 * Credit notes, and tax invoices re-issued with the buyer's GSTIN (23 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   - A processed refund is a credit note against the invoice it pays back
 *     (CGST Act s.34): `issueCreditNoteForRefund`, when Razorpay confirms the
 *     refund. Each tax head's share is the refund's share of the invoice; the
 *     refund reaching what's left takes exactly what's left, so the credit
 *     notes of a fully refunded invoice add up to it.
 *   - A past tax invoice is re-issued with the buyer's GSTIN on request: the
 *     customer asks from the invoice (`requestGstInvoice`), staff approve
 *     (`approveGstInvoiceRequest`). A credit note for the whole invoice
 *     cancels it, and a new tax invoice carries the GSTIN, legal name and
 *     address, with the place of supply moved to the GSTIN's state. Allowed
 *     until 30 November after the invoice's financial year (s.34(2); the
 *     buyer's own deadline to claim the credit, s.16(4), is the same day).
 *
 * Credit notes are numbered `CN/<FY>/<n>` (Rule 53: at most 16 characters,
 * one series a year). Numbers are taken inside the transaction that writes
 * the document, so a failure leaves no gap. E-invoicing (IRP) isn't part of it.
 * The buyer's registration rules: services/gst-buyer.ts.
 */
import {
  GstInvoiceRequestStatus,
  InvoiceStatus,
  InvoiceType,
  NotificationType,
  RefundStatus,
  Role,
  type GstInvoiceRequest,
  type Invoice,
  type InvoiceLine,
  type Prisma,
  type RefundReason,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import logger from '../config/logger';
import { BadRequestError, ConflictError, NotFoundError } from '../exceptions';
import { nextReceiptNumber } from './receipt-sequence.service';
import { enqueueInvoicePdf } from './invoice.service';
import {
  regionForPlaceOfSupply,
  resolveGstBuyer,
  splitTax,
  withSubscriptionGst,
} from './gst-buyer';
import { settleWorkItem, workItem } from './staff-work-items';

/** The credit-note series: `CN/2026-27/00001` is 16 characters, the most Rule 53 allows */
export const CREDIT_NOTE_PREFIX = 'CN';

type Db = Prisma.TransactionClient | typeof prisma;
type InvoiceWithLines = Invoice & { lines: InvoiceLine[] };

const WITH_LINES = { lines: { orderBy: { id: 'asc' } } } as const;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

function metaText(metadata: unknown, key: string): string | null {
  const value = asRecord(metadata)[key];
  return typeof value === 'string' && value ? value : null;
}

/**
 * Who an invoice was made out to, kept on it when the account was deleted
 * (account-deletion/billing.ts): goes on to the ones made from it. Made again
 * with a GSTIN, it is made out to the address that was asked for.
 */
function keptBuyerOf(metadata: unknown, withGst = false): Record<string, unknown> {
  const { buyer, gstBuyer } = asRecord(metadata);
  const kept = (withGst && gstBuyer) || buyer;
  return kept ? { buyer: kept } : {};
}

/** "30 Nov 2027", on India's calendar */
function istDay(date: Date): string {
  return date.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

// =====================================================================
// Amounts
// =====================================================================

/** What an invoice or credit note is made of, all paise */
export interface TaxAmounts {
  taxableAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalPaise: number;
}

const HEADS = [
  'taxableAmountPaise',
  'cgstPaise',
  'sgstPaise',
  'igstPaise',
  'cessPaise',
  'totalPaise',
] as const;

const NOTHING: TaxAmounts = {
  taxableAmountPaise: 0,
  cgstPaise: 0,
  sgstPaise: 0,
  igstPaise: 0,
  cessPaise: 0,
  totalPaise: 0,
};

function amountsOf(row: TaxAmounts): TaxAmounts {
  return {
    taxableAmountPaise: row.taxableAmountPaise,
    cgstPaise: row.cgstPaise,
    sgstPaise: row.sgstPaise,
    igstPaise: row.igstPaise,
    cessPaise: row.cessPaise,
    totalPaise: row.totalPaise,
  };
}

/**
 * What a credit of `amountPaise` takes back from an invoice that already has
 * `credited` against it: each tax head's share of the invoice, with the
 * rounding left in the taxable value. A credit reaching what's left takes
 * exactly what's left.
 */
export function creditAmounts(
  invoice: TaxAmounts,
  credited: TaxAmounts,
  amountPaise: number
): TaxAmounts {
  const left = { ...NOTHING };
  for (const head of HEADS) left[head] = Math.max(0, invoice[head] - credited[head]);
  if (amountPaise >= left.totalPaise) return left;
  if (amountPaise <= 0 || invoice.totalPaise <= 0) return { ...NOTHING };
  const share = (head: (typeof HEADS)[number]) =>
    Math.min(left[head], Math.round((invoice[head] * amountPaise) / invoice.totalPaise));
  const cgstPaise = share('cgstPaise');
  const sgstPaise = share('sgstPaise');
  const igstPaise = share('igstPaise');
  const cessPaise = share('cessPaise');
  const taxes = cgstPaise + sgstPaise + igstPaise + cessPaise;
  const taxableAmountPaise = Math.min(left.taxableAmountPaise, Math.max(0, amountPaise - taxes));
  return {
    taxableAmountPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    cessPaise,
    totalPaise: taxableAmountPaise + taxes,
  };
}

/** What credit notes have taken back from an invoice so far */
async function creditedAgainst(db: Db, invoiceId: string): Promise<TaxAmounts> {
  const notes = await db.invoice.findMany({
    where: {
      type: InvoiceType.CREDIT_NOTE,
      status: { not: InvoiceStatus.VOIDED },
      metadata: { path: ['relatedInvoiceId'], equals: invoiceId },
    },
    select: {
      taxableAmountPaise: true,
      cgstPaise: true,
      sgstPaise: true,
      igstPaise: true,
      cessPaise: true,
      totalPaise: true,
    },
  });
  const sum = { ...NOTHING };
  for (const note of notes) for (const head of HEADS) sum[head] += note[head];
  return sum;
}

/** Hold an invoice while its credit is worked out, so two credits can't both take what's left */
async function lockInvoice(tx: Prisma.TransactionClient, invoiceId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId} FOR UPDATE`;
}

// =====================================================================
// Credit notes
// =====================================================================

async function writeCreditNote(
  tx: Prisma.TransactionClient,
  invoice: InvoiceWithLines,
  amounts: TaxAmounts,
  info: { reason: string; metadata: Record<string, unknown> }
): Promise<Invoice> {
  const seq = await nextReceiptNumber(CREDIT_NOTE_PREFIX, tx);
  const line = invoice.lines[0];
  const note = await tx.invoice.create({
    data: {
      invoiceNumber: seq.formatted,
      userId: invoice.userId,
      orderId: invoice.orderId,
      subscriptionId: invoice.subscriptionId,
      billingAddressId: invoice.billingAddressId,
      type: InvoiceType.CREDIT_NOTE,
      status: InvoiceStatus.ISSUED,
      sellerGstin: invoice.sellerGstin,
      sellerLegalName: invoice.sellerLegalName,
      sellerStateCode: invoice.sellerStateCode,
      buyerGstin: invoice.buyerGstin,
      buyerLegalName: invoice.buyerLegalName,
      buyerStateCode: invoice.buyerStateCode,
      placeOfSupply: invoice.placeOfSupply,
      taxRegion: invoice.taxRegion,
      hsnCode: invoice.hsnCode,
      subtotalPaise: amounts.taxableAmountPaise,
      discountPaise: 0,
      ...amounts,
      currency: invoice.currency,
      gstPercent: invoice.gstPercent,
      periodStart: invoice.periodStart,
      periodEnd: invoice.periodEnd,
      issuedAt: new Date(),
      metadata: {
        relatedInvoiceId: invoice.id,
        relatedInvoiceNumber: invoice.invoiceNumber,
        relatedInvoiceDate: (invoice.issuedAt ?? invoice.createdAt).toISOString(),
        // The credit note's "Reason" line (the template reads refundReason)
        refundReason: info.reason,
        ...keptBuyerOf(invoice.metadata),
        ...info.metadata,
      } as Prisma.InputJsonValue,
    },
  });
  await tx.invoiceLine.create({
    data: {
      invoiceId: note.id,
      description: `Credit against invoice ${invoice.invoiceNumber}${line ? `: ${line.description}` : ''}`,
      hsnCode: line?.hsnCode ?? invoice.hsnCode,
      sacCode: line?.sacCode ?? invoice.hsnCode,
      quantity: 1,
      unitPricePaise: amounts.taxableAmountPaise,
      discountPaise: 0,
      taxableAmountPaise: amounts.taxableAmountPaise,
      gstPercent: invoice.gstPercent,
      cgstPaise: amounts.cgstPaise,
      sgstPaise: amounts.sgstPaise,
      igstPaise: amounts.igstPaise,
      cessPaise: amounts.cessPaise,
      totalPaise: amounts.totalPaise,
    },
  });
  return note;
}

const REFUND_REASON_TEXT: Record<RefundReason, string> = {
  USER_REQUESTED: 'Refund on request',
  ADMIN_INITIATED: 'Refund',
  FRAUD: 'Refund (payment reversed)',
  DUPLICATE: 'Duplicate payment refunded',
  CHARGEBACK: 'Chargeback',
  ERROR_CORRECTION: 'Refund (billing correction)',
  GOODWILL: 'Goodwill refund',
};

/**
 * The tax invoice a refund pays back: the payment's own, else the order's
 * latest. One re-issued with a GSTIN leads to the one that replaced it.
 */
async function invoiceForRefund(refund: {
  orderId: string;
  payment: { invoiceId: string | null } | null;
}): Promise<InvoiceWithLines | null> {
  let invoice: InvoiceWithLines | null = refund.payment?.invoiceId
    ? await prisma.invoice.findUnique({
        where: { id: refund.payment.invoiceId },
        include: WITH_LINES,
      })
    : null;
  if (!invoice || invoice.type !== InvoiceType.TAX_INVOICE) {
    invoice = await prisma.invoice.findFirst({
      where: {
        orderId: refund.orderId,
        type: InvoiceType.TAX_INVOICE,
        status: { not: InvoiceStatus.VOIDED },
      },
      orderBy: { issuedAt: 'desc' },
      include: WITH_LINES,
    });
  }
  for (let hops = 0; invoice && hops < 5; hops++) {
    const next = metaText(invoice.metadata, 'replacedByInvoiceId');
    if (!next) break;
    invoice = await prisma.invoice.findUnique({ where: { id: next }, include: WITH_LINES });
  }
  return invoice && invoice.status !== InvoiceStatus.VOIDED ? invoice : null;
}

/**
 * The credit note for a processed refund, once per refund. Null when there's
 * nothing to credit (no tax invoice for the payment, or it's all credited).
 */
export async function issueCreditNoteForRefund(refundId: string): Promise<Invoice | null> {
  const refund = await prisma.refund.findUnique({
    where: { id: refundId },
    select: {
      id: true,
      status: true,
      amountPaise: true,
      reason: true,
      razorpayRefundId: true,
      orderId: true,
      payment: { select: { invoiceId: true } },
    },
  });
  if (!refund || refund.status !== RefundStatus.PROCESSED) return null;
  const invoice = await invoiceForRefund(refund);
  if (!invoice) {
    logger.warn('Refund processed with no tax invoice to credit', { refundId });
    return null;
  }
  const note = await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, invoice.id);
    const existing = await tx.invoice.findFirst({
      where: { type: InvoiceType.CREDIT_NOTE, metadata: { path: ['refundId'], equals: refund.id } },
    });
    if (existing) return null;
    const credited = await creditedAgainst(tx, invoice.id);
    const amounts = creditAmounts(invoice, credited, refund.amountPaise);
    if (amounts.totalPaise <= 0) return null;
    const partial = amounts.totalPaise < invoice.totalPaise;
    return writeCreditNote(tx, invoice, amounts, {
      reason: `${partial ? 'Partial refund: ' : ''}${REFUND_REASON_TEXT[refund.reason] ?? 'Refund'}`,
      metadata: { kind: 'REFUND', refundId: refund.id, razorpayRefundId: refund.razorpayRefundId },
    });
  });
  if (note) {
    logger.info('Credit note issued for refund', {
      refundId,
      creditNote: note.invoiceNumber,
      invoice: invoice.invoiceNumber,
    });
    await enqueueInvoicePdf(note.id).catch((err) =>
      logger.error('Credit note PDF not queued', { creditNoteId: note.id, err })
    );
  }
  return note;
}

// =====================================================================
// Re-issuing a past invoice with the buyer's GSTIN
// =====================================================================

/**
 * The last moment a past invoice can be credited or re-issued: the end of
 * 30 November after its financial year, India time (CGST Act s.34(2)).
 */
export function gstCorrectionDeadline(issuedAt: Date): Date {
  const ist = new Date(issuedAt.getTime() + 330 * 60_000);
  const year = ist.getUTCFullYear();
  const fyEnds = ist.getUTCMonth() + 1 >= env.HA_FY_START_MONTH ? year + 1 : year;
  // 1 December 00:00 IST is 30 November 18:30 UTC
  return new Date(Date.UTC(fyEnds, 10, 30, 18, 30) - 1);
}

export interface GstRequestEligibility {
  allowed: boolean;
  /** Why not, in words for the customer */
  reason: string | null;
  /** The last moment a request can be made (ISO) */
  until: string;
}

type EligibilityFields = Pick<
  Invoice,
  | 'type'
  | 'status'
  | 'refundedPaise'
  | 'taxRegion'
  | 'cgstPaise'
  | 'sgstPaise'
  | 'igstPaise'
  | 'issuedAt'
  | 'createdAt'
  | 'metadata'
>;

/** Whether a tax invoice can be re-issued with a GSTIN now, and if not why */
export function gstRequestEligibility(
  invoice: EligibilityFields,
  now = new Date(),
  creditedPaise = 0
): GstRequestEligibility {
  const until = gstCorrectionDeadline(invoice.issuedAt ?? invoice.createdAt);
  const no = (reason: string): GstRequestEligibility => ({
    allowed: false,
    reason,
    until: until.toISOString(),
  });
  if (invoice.type !== InvoiceType.TAX_INVOICE) {
    return no('Only a tax invoice can be re-issued with a GSTIN.');
  }
  if (invoice.status === InvoiceStatus.VOIDED) return no('This invoice was cancelled.');
  const replacedBy = metaText(invoice.metadata, 'replacedByInvoiceNumber');
  if (replacedBy) return no(`This invoice was re-issued as ${replacedBy}.`);
  if (
    invoice.taxRegion === 'INTERNATIONAL' ||
    invoice.taxRegion === 'EXEMPT' ||
    invoice.cgstPaise + invoice.sgstPaise + invoice.igstPaise === 0
  ) {
    return no('No GST was charged on this invoice, so there is no input tax credit to claim.');
  }
  if (invoice.refundedPaise > 0 || creditedPaise > 0) {
    return no(
      "This invoice has a refund against it, so it can't be re-issued here. Write to us and we'll sort out your GST invoice."
    );
  }
  if (now.getTime() > until.getTime()) {
    return no(
      `GST rules allow re-issuing an invoice only until ${istDay(until)}, the 30 November after its financial year.`
    );
  }
  return { allowed: true, reason: null, until: until.toISOString() };
}

/**
 * A customer's request to re-issue one of their invoices with the GSTIN on
 * a saved billing address. One open request per invoice: asking again
 * updates it. Staff are told.
 */
export async function requestGstInvoice(args: {
  invoiceId: string;
  /** The billing account (the invoice's owner) */
  userId: string;
  /** Who asked: the owner or a team member who manages billing */
  requestedById: string;
  billingAddressId: string;
  note?: string | null;
}): Promise<GstInvoiceRequest> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: args.invoiceId, userId: args.userId },
  });
  if (!invoice) throw new NotFoundError('Invoice not found');
  const credited = await creditedAgainst(prisma, invoice.id);
  const eligibility = gstRequestEligibility(invoice, new Date(), credited.totalPaise);
  if (!eligibility.allowed) throw new BadRequestError(eligibility.reason!);
  const buyer = await resolveGstBuyer(args.userId, args.billingAddressId);
  if (invoice.buyerGstin === buyer.gstin && invoice.buyerLegalName === buyer.legalName) {
    throw new BadRequestError('This invoice already carries that GSTIN and name.');
  }
  const details = {
    requestedById: args.requestedById,
    billingAddressId: buyer.billingAddressId,
    gstin: buyer.gstin,
    legalName: buyer.legalName,
    stateCode: buyer.stateCode,
    note: args.note?.trim() || null,
  };
  const open = await prisma.gstInvoiceRequest.findFirst({
    where: { invoiceId: invoice.id, status: GstInvoiceRequestStatus.PENDING },
  });
  const request = open
    ? await prisma.gstInvoiceRequest.update({ where: { id: open.id }, data: details })
    : await prisma.gstInvoiceRequest.create({
        data: { ...details, invoiceId: invoice.id, userId: args.userId },
      });
  if (!open) {
    void tellStaff(request, invoice).catch((err) =>
      logger.warn('GST invoice request: staff not told', { requestId: request.id, err })
    );
  }
  return request;
}

/** The super-admins, in the app: a request waiting for them (settles once handled) */
async function tellStaff(request: GstInvoiceRequest, invoice: Invoice): Promise<void> {
  const admins = await prisma.user.findMany({
    where: { role: Role.SUPER_ADMIN, isActive: true, isSuspended: false },
    select: { id: true },
  });
  if (admins.length === 0) return;
  const { notificationService } = await import('./notification.service');
  for (const admin of admins) {
    await notificationService
      .send({
        userId: admin.id,
        title: `GST invoice request: ${invoice.invoiceNumber}`,
        message: `${request.legalName} asked for invoice ${invoice.invoiceNumber} to be re-issued with GSTIN ${request.gstin}.`,
        type: NotificationType.INFO,
        category: 'billing',
        link: '/super-admin/billing/gst?tab=requests',
        metadata: workItem('gst-invoice-request', request.id),
        channels: ['in_app', 'fcm', 'web_push'],
      })
      .catch((err) => logger.warn('GST invoice request notice failed', { adminId: admin.id, err }));
  }
}

/**
 * Staff approve a request: a credit note cancels the old invoice and a new
 * tax invoice carries the buyer's GSTIN, legal name and address. Same amounts;
 * the tax moves to IGST when the GSTIN is outside our state (or back to
 * CGST + SGST inside it). The payment, the order and, for a subscription, its
 * next invoices follow the new details.
 */
export async function approveGstInvoiceRequest(args: {
  requestId: string;
  actorId: string;
}): Promise<{ request: GstInvoiceRequest; creditNote: Invoice; invoice: Invoice }> {
  const pending = await prisma.gstInvoiceRequest.findUnique({ where: { id: args.requestId } });
  if (!pending) throw new NotFoundError('GST invoice request not found');
  if (pending.status !== GstInvoiceRequestStatus.PENDING) {
    throw new ConflictError('This request has already been handled.');
  }

  const result = await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, pending.invoiceId);
    const claimed = await tx.gstInvoiceRequest.updateMany({
      where: { id: pending.id, status: GstInvoiceRequestStatus.PENDING },
      data: {
        status: GstInvoiceRequestStatus.DONE,
        resolvedById: args.actorId,
        resolvedAt: new Date(),
      },
    });
    if (claimed.count === 0) throw new ConflictError('This request has already been handled.');
    const invoice = await tx.invoice.findUnique({
      where: { id: pending.invoiceId },
      include: WITH_LINES,
    });
    if (!invoice) throw new NotFoundError('Invoice not found');
    const credited = await creditedAgainst(tx, invoice.id);
    const eligibility = gstRequestEligibility(invoice, new Date(), credited.totalPaise);
    if (!eligibility.allowed) throw new BadRequestError(eligibility.reason!);

    const creditNote = await writeCreditNote(tx, invoice, amountsOf(invoice), {
      reason: "Re-issued with the buyer's GSTIN",
      metadata: { kind: 'GST_REISSUE', gstRequestId: pending.id },
    });

    const placeOfSupply = pending.stateCode;
    const region = regionForPlaceOfSupply(placeOfSupply);
    const tax = splitTax(invoice.cgstPaise + invoice.sgstPaise + invoice.igstPaise, region);
    const seq = await nextReceiptNumber(env.HA_INVOICE_PREFIX, tx);
    const was = asRecord(invoice.metadata);
    const fresh = await tx.invoice.create({
      data: {
        invoiceNumber: seq.formatted,
        userId: invoice.userId,
        orderId: invoice.orderId,
        subscriptionId: invoice.subscriptionId,
        billingAddressId: pending.billingAddressId,
        type: InvoiceType.TAX_INVOICE,
        status: invoice.status,
        sellerGstin: invoice.sellerGstin,
        sellerLegalName: invoice.sellerLegalName,
        sellerStateCode: invoice.sellerStateCode,
        buyerGstin: pending.gstin,
        buyerLegalName: pending.legalName,
        buyerStateCode: placeOfSupply,
        placeOfSupply,
        taxRegion: region,
        hsnCode: invoice.hsnCode,
        subtotalPaise: invoice.subtotalPaise,
        discountPaise: invoice.discountPaise,
        taxableAmountPaise: invoice.taxableAmountPaise,
        ...tax,
        cessPaise: invoice.cessPaise,
        totalPaise: invoice.totalPaise,
        paidPaise: invoice.paidPaise,
        currency: invoice.currency,
        gstPercent: invoice.gstPercent,
        periodStart: invoice.periodStart,
        periodEnd: invoice.periodEnd,
        issuedAt: new Date(),
        metadata: {
          ...(was.orderReceiptNumber ? { orderReceiptNumber: was.orderReceiptNumber } : {}),
          ...(was.razorpayOrderId ? { razorpayOrderId: was.razorpayOrderId } : {}),
          ...keptBuyerOf(was, true),
          replacesInvoiceId: invoice.id,
          replacesInvoiceNumber: invoice.invoiceNumber,
          replacesInvoiceDate: (invoice.issuedAt ?? invoice.createdAt).toISOString(),
          replacesCreditNoteId: creditNote.id,
          replacesCreditNoteNumber: creditNote.invoiceNumber,
          gstRequestId: pending.id,
        } as Prisma.InputJsonValue,
      },
    });
    for (const line of invoice.lines) {
      await tx.invoiceLine.create({
        data: {
          invoiceId: fresh.id,
          description: line.description,
          hsnCode: line.hsnCode,
          sacCode: line.sacCode,
          quantity: line.quantity,
          unitPricePaise: line.unitPricePaise,
          discountPaise: line.discountPaise,
          taxableAmountPaise: line.taxableAmountPaise,
          gstPercent: line.gstPercent,
          ...splitTax(line.cgstPaise + line.sgstPaise + line.igstPaise, region),
          cessPaise: line.cessPaise,
          totalPaise: line.totalPaise,
        },
      });
    }

    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        metadata: {
          ...was,
          replacedByInvoiceId: fresh.id,
          replacedByInvoiceNumber: fresh.invoiceNumber,
          creditNoteId: creditNote.id,
          creditNoteNumber: creditNote.invoiceNumber,
        } as Prisma.InputJsonValue,
      },
    });
    // The payment's invoice is the new one (a later refund credits it)
    await tx.payment.updateMany({
      where: { invoiceId: invoice.id },
      data: { invoiceId: fresh.id },
    });
    // The order's buyer, for an upgrade's invoice; what was charged stays as it was
    if (invoice.orderId) {
      await tx.order.update({
        where: { id: invoice.orderId },
        data: {
          gstNumber: pending.gstin,
          legalName: pending.legalName,
          billingAddressId: pending.billingAddressId,
          placeOfSupplyState: placeOfSupply,
        },
      });
    }
    // A subscription's next invoices carry the GSTIN too
    if (invoice.subscriptionId) {
      const sub = await tx.subscription.findUnique({
        where: { id: invoice.subscriptionId },
        select: { metadata: true },
      });
      if (sub) {
        await tx.subscription.update({
          where: { id: invoice.subscriptionId },
          data: {
            metadata: withSubscriptionGst(sub.metadata, {
              gstin: pending.gstin,
              legalName: pending.legalName,
              stateCode: pending.stateCode,
              billingAddressId: pending.billingAddressId,
            }),
          },
        });
      }
    }
    const request = await tx.gstInvoiceRequest.update({
      where: { id: pending.id },
      data: { creditNoteId: creditNote.id, newInvoiceId: fresh.id },
    });
    return { request, creditNote, invoice: fresh };
  });

  logger.info('Invoice re-issued with the buyer GSTIN', {
    requestId: pending.id,
    creditNote: result.creditNote.invoiceNumber,
    invoice: result.invoice.invoiceNumber,
  });
  // The new invoice's first PDF emails the customer ("Invoice … is ready")
  for (const id of [result.creditNote.id, result.invoice.id]) {
    await enqueueInvoicePdf(id).catch((err) =>
      logger.error('Re-issue PDF not queued', { invoiceId: id, err })
    );
  }
  settleWorkItem('gst-invoice-request', pending.id);
  return result;
}

/** Staff decline a request; the customer is told why */
export async function declineGstInvoiceRequest(args: {
  requestId: string;
  actorId: string;
  reason: string;
}): Promise<GstInvoiceRequest> {
  const moved = await prisma.gstInvoiceRequest.updateMany({
    where: { id: args.requestId, status: GstInvoiceRequestStatus.PENDING },
    data: {
      status: GstInvoiceRequestStatus.DECLINED,
      declineReason: args.reason.trim(),
      resolvedById: args.actorId,
      resolvedAt: new Date(),
    },
  });
  const request = await prisma.gstInvoiceRequest.findUnique({ where: { id: args.requestId } });
  if (!request) throw new NotFoundError('GST invoice request not found');
  if (moved.count === 0) throw new ConflictError('This request has already been handled.');
  settleWorkItem('gst-invoice-request', request.id);
  void tellCustomerDeclined(request).catch((err) =>
    logger.warn('GST invoice decline notice failed', { requestId: request.id, err })
  );
  return request;
}

async function tellCustomerDeclined(request: GstInvoiceRequest): Promise<void> {
  const ids = [...new Set([request.userId, request.requestedById].filter(Boolean) as string[])];
  const [people, invoice] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, email: true, firstName: true, isEmailVerified: true },
    }),
    prisma.invoice.findUnique({
      where: { id: request.invoiceId },
      select: { invoiceNumber: true },
    }),
  ]);
  const invoiceNumber = invoice?.invoiceNumber ?? 'your invoice';
  const { notificationService } = await import('./notification.service');
  const { gstInvoiceRequestDeclinedEmail } = await import('../templates/email/billing');
  const path = `/billing/invoices/${request.invoiceId}`;
  for (const person of people) {
    const tmpl = gstInvoiceRequestDeclinedEmail({
      name: person.firstName || 'there',
      invoiceNumber,
      gstin: request.gstin,
      reason: request.declineReason ?? '',
      invoiceUrl: `${(env.FRONTEND_URL ?? 'https://hireadda.in').replace(/\/+$/, '')}${path}`,
    });
    await notificationService.send({
      userId: person.id,
      title: `GST invoice request for ${invoiceNumber} declined`,
      message: request.declineReason ?? "We couldn't re-issue this invoice with your GSTIN.",
      type: NotificationType.WARNING,
      category: 'billing',
      link: path,
      channels: person.isEmailVerified ? ['in_app', 'email'] : ['in_app'],
      emailOptions: person.isEmailVerified
        ? { to: person.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text }
        : undefined,
    });
  }
}

// =====================================================================
// Reads
// =====================================================================

/** An invoice's GST links and request, for its page */
export interface InvoiceGstDetails {
  /** A credit note: the invoice it credits */
  creditsInvoice: { id: string; invoiceNumber: string } | null;
  /** Re-issued with a GSTIN: the invoice that replaced it */
  replacedBy: { id: string; invoiceNumber: string } | null;
  /** A re-issued invoice: the one it replaced */
  replaces: { id: string; invoiceNumber: string } | null;
  /** Credit notes against it */
  creditNotes: Array<{
    id: string;
    invoiceNumber: string;
    totalPaise: number;
    issuedAt: Date | null;
  }>;
  /** The latest request to re-issue it with a GSTIN */
  request: Pick<
    GstInvoiceRequest,
    'id' | 'status' | 'gstin' | 'legalName' | 'declineReason' | 'createdAt' | 'resolvedAt'
  > | null;
  /** Whether it can be re-issued with a GSTIN now */
  eligibility: GstRequestEligibility;
}

export async function invoiceGstDetails(invoice: Invoice): Promise<InvoiceGstDetails> {
  const link = (id: string | null, invoiceNumber: string | null) =>
    id && invoiceNumber ? { id, invoiceNumber } : null;
  const [creditNotes, request] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        userId: invoice.userId,
        type: InvoiceType.CREDIT_NOTE,
        metadata: { path: ['relatedInvoiceId'], equals: invoice.id },
      },
      orderBy: { issuedAt: 'asc' },
      select: { id: true, invoiceNumber: true, totalPaise: true, issuedAt: true },
    }),
    prisma.gstInvoiceRequest.findFirst({
      where: { invoiceId: invoice.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        gstin: true,
        legalName: true,
        declineReason: true,
        createdAt: true,
        resolvedAt: true,
      },
    }),
  ]);
  const credited = creditNotes.reduce((sum, n) => sum + n.totalPaise, 0);
  return {
    creditsInvoice:
      invoice.type === InvoiceType.CREDIT_NOTE
        ? link(
            metaText(invoice.metadata, 'relatedInvoiceId'),
            metaText(invoice.metadata, 'relatedInvoiceNumber')
          )
        : null,
    replacedBy: link(
      metaText(invoice.metadata, 'replacedByInvoiceId'),
      metaText(invoice.metadata, 'replacedByInvoiceNumber')
    ),
    replaces: link(
      metaText(invoice.metadata, 'replacesInvoiceId'),
      metaText(invoice.metadata, 'replacesInvoiceNumber')
    ),
    creditNotes,
    request,
    eligibility: gstRequestEligibility(invoice, new Date(), credited),
  };
}

/** Requests for staff, open ones first, with who asked and what came of it */
export async function listGstInvoiceRequests(args: {
  status?: GstInvoiceRequestStatus;
  page: number;
  limit: number;
}) {
  const where: Prisma.GstInvoiceRequestWhereInput = args.status ? { status: args.status } : {};
  const [rows, total] = await prisma.$transaction([
    prisma.gstInvoiceRequest.findMany({
      where,
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      skip: (args.page - 1) * args.limit,
      take: args.limit,
      include: {
        invoice: true,
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            companyProfile: { select: { companyName: true } },
          },
        },
        billingAddress: true,
      },
    }),
    prisma.gstInvoiceRequest.count({ where }),
  ]);
  const personIds = [
    ...new Set(rows.flatMap((r) => [r.requestedById, r.resolvedById]).filter(Boolean) as string[]),
  ];
  const documentIds = rows
    .flatMap((r) => [r.creditNoteId, r.newInvoiceId])
    .filter(Boolean) as string[];
  const [people, documents, credits] = await Promise.all([
    personIds.length
      ? prisma.user.findMany({
          where: { id: { in: personIds } },
          select: { id: true, email: true, firstName: true, lastName: true },
        })
      : Promise.resolve([]),
    documentIds.length
      ? prisma.invoice.findMany({
          where: { id: { in: documentIds } },
          select: { id: true, invoiceNumber: true },
        })
      : Promise.resolve([]),
    Promise.all(
      rows.map((r) =>
        r.status === GstInvoiceRequestStatus.PENDING
          ? creditedAgainst(prisma, r.invoiceId)
          : Promise.resolve(NOTHING)
      )
    ),
  ]);
  const person = (id: string | null) => {
    const p = id ? people.find((u) => u.id === id) : null;
    return p
      ? { id: p.id, name: [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email }
      : null;
  };
  const document = (id: string | null) => {
    const d = id ? documents.find((i) => i.id === id) : null;
    return d ? { id: d.id, invoiceNumber: d.invoiceNumber } : null;
  };
  const now = new Date();
  return {
    items: rows.map((r, i) => {
      const { invoice, user, billingAddress, ...request } = r;
      return {
        ...request,
        invoice: {
          id: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          issuedAt: invoice.issuedAt,
          totalPaise: invoice.totalPaise,
          currency: invoice.currency,
          buyerGstin: invoice.buyerGstin,
          buyerLegalName: invoice.buyerLegalName,
          placeOfSupply: invoice.placeOfSupply,
          taxRegion: invoice.taxRegion,
          cgstPaise: invoice.cgstPaise,
          sgstPaise: invoice.sgstPaise,
          igstPaise: invoice.igstPaise,
        },
        account: user
          ? {
              id: user.id,
              name: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email,
              email: user.email,
              companyName: user.companyProfile?.companyName ?? null,
            }
          : { id: null, name: 'Deleted account', email: '', companyName: null },
        address: billingAddress
          ? {
              line1: billingAddress.line1,
              line2: billingAddress.line2,
              city: billingAddress.city,
              stateName: billingAddress.stateName,
              pincode: billingAddress.pincode,
            }
          : null,
        requestedBy: person(r.requestedById),
        resolvedBy: person(r.resolvedById),
        creditNote: document(r.creditNoteId),
        newInvoice: document(r.newInvoiceId),
        // The tax the re-issued invoice carries: IGST outside our state
        taxRegion: regionForPlaceOfSupply(r.stateCode),
        // Whether it can still be approved (an open request)
        eligibility:
          r.status === GstInvoiceRequestStatus.PENDING
            ? gstRequestEligibility(invoice, now, credits[i].totalPaise)
            : null,
      };
    }),
    total,
    page: args.page,
    limit: args.limit,
  };
}
