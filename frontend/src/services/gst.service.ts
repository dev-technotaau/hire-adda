import api from '@/lib/api';
import type { BillingAddressInput } from '@/services/billing-address.service';
import type { GstInvoiceRequestStatus, InvoiceRef } from '@/types/invoice';

/**
 * GST invoices a business can claim input tax credit on (23 Nov 2026):
 * re-issuing a past invoice with the buyer's GSTIN (the customer asks, staff
 * approve), and the month's GST return for staff.
 */

interface BackendEnvelope<T> {
  success?: boolean;
  message?: string;
  data: T;
}

export interface GstMoney {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalPaise: number;
}

/** A customer's request, as staff see it */
export interface AdminGstRequest {
  id: string;
  invoiceId: string;
  status: GstInvoiceRequestStatus;
  gstin: string;
  legalName: string;
  stateCode: string;
  note: string | null;
  declineReason: string | null;
  createdAt: string;
  resolvedAt: string | null;
  invoice: {
    id: string;
    invoiceNumber: string;
    issuedAt: string | null;
    totalPaise: number;
    currency: string;
    buyerGstin: string | null;
    buyerLegalName: string | null;
    placeOfSupply: string;
    taxRegion: string;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
  };
  account: { id: string; name: string; email: string; companyName: string | null };
  address: {
    line1: string;
    line2: string | null;
    city: string;
    stateName: string;
    pincode: string;
  } | null;
  requestedBy: { id: string; name: string } | null;
  resolvedBy: { id: string; name: string } | null;
  creditNote: InvoiceRef | null;
  newInvoice: InvoiceRef | null;
  /** The tax the re-issued invoice carries: IGST outside our state */
  taxRegion: 'IN_INTRA_STATE' | 'IN_INTER_STATE';
  /** Whether it can still be approved (open requests) */
  eligibility: { allowed: boolean; reason: string | null; until: string } | null;
}

export const GST_REPORT_SECTIONS = [
  'b2b',
  'b2cl',
  'b2cs',
  'exp',
  'cdnr',
  'cdnur',
  'hsn-b2b',
  'hsn-b2c',
  'docs',
  'register',
] as const;
export type GstReportSection = (typeof GST_REPORT_SECTIONS)[number];

export interface GstReport {
  month: string;
  label: string;
  from: string;
  to: string;
  seller: { gstin: string; legalName: string; stateCode: string };
  summary: {
    b2b: GstMoney & { count: number };
    b2c: GstMoney & { count: number };
    exports: GstMoney & { count: number };
    zeroRated: GstMoney & { count: number };
    creditNotes: GstMoney & { count: number };
    net: GstMoney;
    cancelled: number;
  };
  b2b: Array<GstMoney & { invoiceNumber: string }>;
  b2cl: Array<GstMoney & { invoiceNumber: string }>;
  b2cs: Array<GstMoney & { placeOfSupply: string; rate: number }>;
  exp: Array<GstMoney & { invoiceNumber: string }>;
  cdnr: Array<GstMoney & { noteNumber: string }>;
  cdnur: Array<GstMoney & { noteNumber: string }>;
  hsn: { b2b: GstMoney[]; b2c: GstMoney[] };
  docs: Array<{ nature: string; from: string; to: string; total: number; cancelled: number }>;
  register: Array<
    GstMoney & {
      kind: 'Tax invoice' | 'Credit note';
      number: string;
      date: string;
      status: string;
      gstin: string | null;
      name: string | null;
      placeOfSupply: string;
      rate: number;
      against: string | null;
    }
  >;
  notes: string[];
}

export const gstService = {
  /** Ask for a past invoice to be re-issued with the GSTIN on a saved address */
  async requestInvoice(
    invoiceId: string,
    input: { billingAddressId: string; note?: string | null },
  ): Promise<void> {
    await api.post(`/billing/invoices/${encodeURIComponent(invoiceId)}/gst-request`, input);
  },

  /** The company's GSTIN, name and address to start a GST billing address from */
  async prefill(): Promise<BillingAddressInput | null> {
    const { data } = await api.get<BackendEnvelope<BillingAddressInput | null>>(
      '/billing/addresses/gst-prefill',
    );
    return data.data;
  },

  // ── Staff ────────────────────────────────────────────────────────────

  async listRequests(args: {
    status?: GstInvoiceRequestStatus;
    page?: number;
    limit?: number;
  }): Promise<{ items: AdminGstRequest[]; total: number; page: number; totalPages: number }> {
    const { data } = await api.get<
      BackendEnvelope<{ items: AdminGstRequest[]; total: number; page: number; totalPages: number }>
    >('/super-admin/invoices/gst-requests', { params: args });
    return data.data;
  },

  async approve(id: string): Promise<{ creditNote: InvoiceRef; invoice: InvoiceRef }> {
    const { data } = await api.post<
      BackendEnvelope<{ creditNote: InvoiceRef; invoice: InvoiceRef }>
    >(`/super-admin/invoices/gst-requests/${encodeURIComponent(id)}/approve`);
    return data.data;
  },

  async decline(id: string, reason: string): Promise<void> {
    await api.post(`/super-admin/invoices/gst-requests/${encodeURIComponent(id)}/decline`, {
      reason,
    });
  },

  async report(month: string): Promise<GstReport> {
    const { data } = await api.get<BackendEnvelope<GstReport>>('/super-admin/invoices/gst-report', {
      params: { month },
    });
    return data.data;
  },

  async reportCsv(month: string, section: GstReportSection): Promise<Blob> {
    const res = await api.get('/super-admin/invoices/gst-report/csv', {
      params: { month, section },
      responseType: 'blob',
    });
    return res.data as Blob;
  },
};

export default gstService;
