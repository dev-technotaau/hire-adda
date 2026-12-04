import type { TaxRegion } from './order';

export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PAID' | 'VOIDED' | 'REFUNDED';
export type InvoiceType = 'PROFORMA' | 'TAX_INVOICE' | 'CREDIT_NOTE' | 'RECEIPT';

/** What a buyer reads for each status: the invoice list's pills and its filter */
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  PAID: 'Paid',
  ISSUED: 'Issued',
  REFUNDED: 'Refunded',
  VOIDED: 'Voided',
  DRAFT: 'Draft',
};

export interface InvoiceLine {
  id: string;
  description: string;
  hsnCode: string | null;
  sacCode: string | null;
  quantity: number;
  unitPricePaise: number;
  discountPaise: number;
  taxableAmountPaise: number;
  gstPercent: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalPaise: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  userId: string;
  orderId: string | null;
  subscriptionId: string | null;
  type: InvoiceType;
  status: InvoiceStatus;
  sellerGstin: string;
  sellerLegalName: string;
  sellerStateCode: string;
  buyerGstin: string | null;
  buyerLegalName: string | null;
  buyerStateCode: string | null;
  placeOfSupply: string;
  taxRegion: TaxRegion;
  hsnCode: string;
  subtotalPaise: number;
  discountPaise: number;
  taxableAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  currency: string;
  gstPercent: number;
  periodStart: string | null;
  periodEnd: string | null;
  pdfUrl: string | null;
  jsonUrl: string | null;
  eInvoiceIrn: string | null;
  eInvoiceQrUrl: string | null;
  eInvoiceAckNo: string | null;
  eInvoiceAckDate: string | null;
  issuedAt: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  updatedAt: string;
  lines: InvoiceLine[];
  /** On the invoice page only (23 Nov 2026) */
  gst?: InvoiceGstDetails;
}

export type GstInvoiceRequestStatus = 'PENDING' | 'DONE' | 'DECLINED';

export interface InvoiceRef {
  id: string;
  invoiceNumber: string;
}

/**
 * An invoice's credit notes, what replaced it, and whether it can be
 * re-issued with the buyer's GSTIN (23 Nov 2026)
 */
export interface InvoiceGstDetails {
  /** A credit note: the invoice it credits */
  creditsInvoice: InvoiceRef | null;
  /** Re-issued with a GSTIN: the invoice that replaced it */
  replacedBy: InvoiceRef | null;
  /** A re-issued invoice: the one it replaced */
  replaces: InvoiceRef | null;
  creditNotes: Array<InvoiceRef & { totalPaise: number; issuedAt: string | null }>;
  /** The latest request to re-issue it with a GSTIN */
  request: {
    id: string;
    status: GstInvoiceRequestStatus;
    gstin: string;
    legalName: string;
    declineReason: string | null;
    createdAt: string;
    resolvedAt: string | null;
  } | null;
  eligibility: { allowed: boolean; reason: string | null; until: string };
}

export interface InvoicesListResponse {
  items: Invoice[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}
