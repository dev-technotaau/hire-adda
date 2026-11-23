/**
 * The month's GST return, prepared from our invoices (23 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * What GSTR-1 asks of a month, from the tax invoices and credit notes issued
 * in it (India's calendar), for the accountant to check and file:
 *
 *   - b2b    (Table 4A)  invoices to registered buyers, one row each: what
 *                        their input tax credit rests on
 *   - b2cl   (Table 5)   to unregistered buyers in another state, over
 *                        ₹1,00,000 an invoice (since 1 Aug 2024)
 *   - b2cs   (Table 7)   every other unregistered sale, by place of supply
 *                        and rate, net of the credit notes against them
 *   - exp    (Table 6A)  services exported without tax (under LUT)
 *   - cdnr   (Table 9B)  credit notes to registered buyers
 *   - cdnur  (Table 9B)  credit notes against b2cl or export invoices
 *   - hsn    (Table 12)  by SAC, B2B and B2C apart (two files), net of
 *                        credit notes
 *   - docs   (Table 13)  the number ranges issued, and how many cancelled
 *
 * Plus `register`: every document of the month on one sheet. The CSV files
 * use the column names of the GST offline tool's templates; amounts in
 * rupees with two decimals. Cancelled (voided) invoices count only in docs.
 */
import { InvoiceStatus, InvoiceType, type Invoice } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { BadRequestError } from '../exceptions';
import { bareStateName } from '../utils/gst-states';

/** An inter-state sale to an unregistered buyer above this goes in b2cl (₹1,00,000; Rule 59 since Aug 2024) */
export const B2CL_THRESHOLD_PAISE = 1_00_000_00;

const IST_OFFSET_MS = 330 * 60_000;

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

interface Money {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalPaise: number;
}

const ZERO: Money = {
  taxablePaise: 0,
  cgstPaise: 0,
  sgstPaise: 0,
  igstPaise: 0,
  cessPaise: 0,
  totalPaise: 0,
};

export interface GstReport {
  month: string;
  /** "November 2026" */
  label: string;
  from: string;
  to: string;
  seller: { gstin: string; legalName: string; stateCode: string };
  summary: {
    b2b: Money & { count: number };
    b2c: Money & { count: number };
    exports: Money & { count: number };
    /** 0% (exempt or nil): not in the CSV files */
    zeroRated: Money & { count: number };
    creditNotes: Money & { count: number };
    /** Sales less credit notes */
    net: Money;
    cancelled: number;
  };
  b2b: Array<
    Money & {
      gstin: string;
      name: string;
      invoiceNumber: string;
      invoiceDate: string;
      placeOfSupply: string;
      rate: number;
    }
  >;
  b2cl: Array<
    Money & { invoiceNumber: string; invoiceDate: string; placeOfSupply: string; rate: number }
  >;
  b2cs: Array<Money & { placeOfSupply: string; rate: number }>;
  exp: Array<Money & { invoiceNumber: string; invoiceDate: string; rate: number }>;
  cdnr: Array<
    Money & {
      gstin: string;
      name: string;
      noteNumber: string;
      noteDate: string;
      invoiceNumber: string | null;
      placeOfSupply: string;
      rate: number;
    }
  >;
  cdnur: Array<
    Money & {
      urType: 'B2CL' | 'EXPWOP';
      noteNumber: string;
      noteDate: string;
      invoiceNumber: string | null;
      placeOfSupply: string;
      rate: number;
    }
  >;
  hsn: { b2b: HsnRow[]; b2c: HsnRow[] };
  docs: Array<{ nature: string; from: string; to: string; total: number; cancelled: number }>;
  register: Array<
    Money & {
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
  /** Things the accountant should know before filing */
  notes: string[];
}

interface HsnRow extends Money {
  hsn: string;
  description: string;
  uqc: string;
  quantity: number;
  rate: number;
}

type Doc = Pick<
  Invoice,
  | 'id'
  | 'invoiceNumber'
  | 'type'
  | 'status'
  | 'buyerGstin'
  | 'buyerLegalName'
  | 'placeOfSupply'
  | 'taxRegion'
  | 'hsnCode'
  | 'taxableAmountPaise'
  | 'cgstPaise'
  | 'sgstPaise'
  | 'igstPaise'
  | 'cessPaise'
  | 'totalPaise'
  | 'currency'
  | 'gstPercent'
  | 'issuedAt'
  | 'createdAt'
  | 'metadata'
>;

const DOC_SELECT = {
  id: true,
  invoiceNumber: true,
  type: true,
  status: true,
  buyerGstin: true,
  buyerLegalName: true,
  placeOfSupply: true,
  taxRegion: true,
  hsnCode: true,
  taxableAmountPaise: true,
  cgstPaise: true,
  sgstPaise: true,
  igstPaise: true,
  cessPaise: true,
  totalPaise: true,
  currency: true,
  gstPercent: true,
  issuedAt: true,
  createdAt: true,
  metadata: true,
} as const;

/** The month's first and next month's first instant, India time */
export function monthBounds(month: string): { from: Date; to: Date; label: string } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) throw new BadRequestError('Month must look like 2026-11.');
  const year = Number(m[1]);
  const index = Number(m[2]) - 1;
  const from = new Date(Date.UTC(year, index, 1) - IST_OFFSET_MS);
  const to = new Date(Date.UTC(year, index + 1, 1) - IST_OFFSET_MS);
  const label = new Date(Date.UTC(year, index, 15)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return { from, to, label };
}

/** "05-Nov-2026", the offline tool's date */
function gstDate(d: Date | null): string {
  if (!d) return '';
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${String(ist.getUTCDate()).padStart(2, '0')}-${months[ist.getUTCMonth()]}-${ist.getUTCFullYear()}`;
}

/** "03-Punjab", the offline tool's place of supply */
function gstPlace(code: string): string {
  const padded = String(code).padStart(2, '0');
  const name = bareStateName(padded);
  return name ? `${padded}-${name}` : padded;
}

function moneyOf(doc: Doc): Money {
  return {
    taxablePaise: doc.taxableAmountPaise,
    cgstPaise: doc.cgstPaise,
    sgstPaise: doc.sgstPaise,
    igstPaise: doc.igstPaise,
    cessPaise: doc.cessPaise,
    totalPaise: doc.totalPaise,
  };
}

function add(into: Money, more: Money, sign = 1): void {
  into.taxablePaise += sign * more.taxablePaise;
  into.cgstPaise += sign * more.cgstPaise;
  into.sgstPaise += sign * more.sgstPaise;
  into.igstPaise += sign * more.igstPaise;
  into.cessPaise += sign * more.cessPaise;
  into.totalPaise += sign * more.totalPaise;
}

function relatedId(doc: Doc): string | null {
  const v = (doc.metadata as Record<string, unknown> | null)?.relatedInvoiceId;
  return typeof v === 'string' ? v : null;
}

function relatedNumber(doc: Doc): string | null {
  const v = (doc.metadata as Record<string, unknown> | null)?.relatedInvoiceNumber;
  return typeof v === 'string' ? v : null;
}

const isExport = (doc: Pick<Doc, 'taxRegion'>) => doc.taxRegion === 'INTERNATIONAL';
const isZeroRated = (doc: Doc) =>
  doc.taxRegion === 'EXEMPT' ||
  (doc.gstPercent === 0 && doc.cgstPaise + doc.sgstPaise + doc.igstPaise === 0);
const isB2cl = (doc: Pick<Doc, 'buyerGstin' | 'taxRegion' | 'totalPaise'>) =>
  !doc.buyerGstin && doc.taxRegion === 'IN_INTER_STATE' && doc.totalPaise > B2CL_THRESHOLD_PAISE;

/** The month's GSTR-1 sections, from the invoices and credit notes issued in it */
export async function buildGstReport(month: string): Promise<GstReport> {
  const { from, to, label } = monthBounds(month);
  const [docs, cancelledDocs] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        type: { in: [InvoiceType.TAX_INVOICE, InvoiceType.CREDIT_NOTE] },
        status: { not: InvoiceStatus.VOIDED },
        issuedAt: { gte: from, lt: to },
      },
      orderBy: { invoiceNumber: 'asc' },
      select: DOC_SELECT,
    }),
    prisma.invoice.findMany({
      where: {
        type: { in: [InvoiceType.TAX_INVOICE, InvoiceType.CREDIT_NOTE] },
        status: InvoiceStatus.VOIDED,
        issuedAt: { gte: from, lt: to },
      },
      select: { invoiceNumber: true, type: true },
    }),
  ]);
  const invoices = docs.filter((d) => d.type === InvoiceType.TAX_INVOICE);
  const notes = docs.filter((d) => d.type === InvoiceType.CREDIT_NOTE);

  // The invoices the month's credit notes are against (any month): which table they go in
  const originalIds = [...new Set(notes.map(relatedId).filter(Boolean) as string[])];
  const originals = originalIds.length
    ? await prisma.invoice.findMany({
        where: { id: { in: originalIds } },
        select: { id: true, totalPaise: true, buyerGstin: true, taxRegion: true },
      })
    : [];
  const originalOf = (note: Doc) => originals.find((o) => o.id === relatedId(note)) ?? null;

  const summary: GstReport['summary'] = {
    b2b: { ...ZERO, count: 0 },
    b2c: { ...ZERO, count: 0 },
    exports: { ...ZERO, count: 0 },
    zeroRated: { ...ZERO, count: 0 },
    creditNotes: { ...ZERO, count: 0 },
    net: { ...ZERO },
    cancelled: cancelledDocs.length,
  };
  const b2b: GstReport['b2b'] = [];
  const b2cl: GstReport['b2cl'] = [];
  const b2csByKey = new Map<string, GstReport['b2cs'][number]>();
  const exp: GstReport['exp'] = [];
  const cdnr: GstReport['cdnr'] = [];
  const cdnur: GstReport['cdnur'] = [];
  const hsnB2b = new Map<string, HsnRow>();
  const hsnB2c = new Map<string, HsnRow>();
  const notesForAccountant: string[] = [];

  const b2csRow = (doc: Doc) => {
    const key = `${doc.placeOfSupply}|${doc.gstPercent}`;
    let row = b2csByKey.get(key);
    if (!row) {
      row = { ...ZERO, placeOfSupply: gstPlace(doc.placeOfSupply), rate: doc.gstPercent };
      b2csByKey.set(key, row);
    }
    return row;
  };
  const hsnRow = (map: Map<string, HsnRow>, doc: Doc) => {
    const key = `${doc.hsnCode}|${doc.gstPercent}`;
    let row = map.get(key);
    if (!row) {
      row = {
        ...ZERO,
        hsn: doc.hsnCode,
        description: SAC_DESCRIPTIONS[doc.hsnCode] ?? '',
        uqc: 'NA',
        quantity: 0,
        rate: doc.gstPercent,
      };
      map.set(key, row);
    }
    return row;
  };

  for (const doc of invoices) {
    const money = moneyOf(doc);
    if (isZeroRated(doc)) {
      add(summary.zeroRated, money);
      summary.zeroRated.count += 1;
      continue;
    }
    add(summary.net, money);
    if (isExport(doc)) {
      add(summary.exports, money);
      summary.exports.count += 1;
      exp.push({
        ...money,
        invoiceNumber: doc.invoiceNumber,
        invoiceDate: gstDate(doc.issuedAt),
        rate: doc.gstPercent,
      });
      add(hsnRow(hsnB2c, doc), money);
      continue;
    }
    if (doc.buyerGstin) {
      add(summary.b2b, money);
      summary.b2b.count += 1;
      b2b.push({
        ...money,
        gstin: doc.buyerGstin,
        name: doc.buyerLegalName ?? '',
        invoiceNumber: doc.invoiceNumber,
        invoiceDate: gstDate(doc.issuedAt),
        placeOfSupply: gstPlace(doc.placeOfSupply),
        rate: doc.gstPercent,
      });
      add(hsnRow(hsnB2b, doc), money);
      continue;
    }
    add(summary.b2c, money);
    summary.b2c.count += 1;
    if (isB2cl(doc)) {
      b2cl.push({
        ...money,
        invoiceNumber: doc.invoiceNumber,
        invoiceDate: gstDate(doc.issuedAt),
        placeOfSupply: gstPlace(doc.placeOfSupply),
        rate: doc.gstPercent,
      });
    } else {
      add(b2csRow(doc), money);
    }
    add(hsnRow(hsnB2c, doc), money);
  }

  for (const note of notes) {
    const money = moneyOf(note);
    if (isZeroRated(note)) continue;
    add(summary.creditNotes, money);
    summary.creditNotes.count += 1;
    add(summary.net, money, -1);
    const original = originalOf(note);
    const base = {
      ...money,
      noteNumber: note.invoiceNumber,
      noteDate: gstDate(note.issuedAt),
      invoiceNumber: relatedNumber(note),
      placeOfSupply: gstPlace(note.placeOfSupply),
      rate: note.gstPercent,
    };
    if (note.buyerGstin) {
      cdnr.push({ ...base, gstin: note.buyerGstin, name: note.buyerLegalName ?? '' });
      add(hsnRow(hsnB2b, note), money, -1);
      continue;
    }
    add(hsnRow(hsnB2c, note), money, -1);
    if (isExport(note)) {
      cdnur.push({ ...base, urType: 'EXPWOP' });
    } else if (original ? isB2cl(original) : isB2cl(note)) {
      cdnur.push({ ...base, urType: 'B2CL' });
    } else {
      // A small B2C sale's credit note is netted in b2cs
      add(b2csRow(note), money, -1);
    }
  }

  const docRange = (nature: string, type: InvoiceType) => {
    const numbers = [
      ...docs.filter((d) => d.type === type).map((d) => d.invoiceNumber),
      ...cancelledDocs.filter((d) => d.type === type).map((d) => d.invoiceNumber),
    ].sort();
    if (numbers.length === 0) return null;
    return {
      nature,
      from: numbers[0],
      to: numbers[numbers.length - 1],
      total: numbers.length,
      cancelled: cancelledDocs.filter((d) => d.type === type).length,
    };
  };
  const docRows = [
    docRange('Invoices for outward supply', InvoiceType.TAX_INVOICE),
    docRange('Credit Note', InvoiceType.CREDIT_NOTE),
  ].filter(Boolean) as GstReport['docs'];

  if (summary.zeroRated.count > 0) {
    notesForAccountant.push(
      `${summary.zeroRated.count} invoice(s) carried no GST (0%). They are not in the CSV files: report them as nil-rated or exempt as they apply.`
    );
  }
  const foreignCurrency = docs.filter((d) => d.currency !== 'INR');
  if (foreignCurrency.length > 0) {
    notesForAccountant.push(
      `${foreignCurrency.length} document(s) are not in rupees (${[...new Set(foreignCurrency.map((d) => d.currency))].join(', ')}). Convert them before filing.`
    );
  }
  if (cancelledDocs.length > 0) {
    notesForAccountant.push(
      `${cancelledDocs.length} document(s) issued this month were cancelled: counted in docs only.`
    );
  }

  return {
    month,
    label,
    from: from.toISOString(),
    to: to.toISOString(),
    seller: {
      gstin: env.HA_GSTIN ?? '',
      legalName: env.HA_LEGAL_NAME ?? 'Hire Adda',
      stateCode: env.HA_BILLING_STATE_CODE ?? '03',
    },
    summary,
    b2b,
    b2cl,
    b2cs: [...b2csByKey.values()].sort((a, b) => a.placeOfSupply.localeCompare(b.placeOfSupply)),
    exp,
    cdnr,
    cdnur,
    hsn: { b2b: [...hsnB2b.values()], b2c: [...hsnB2c.values()] },
    docs: docRows,
    register: docs.map((d) => ({
      ...moneyOf(d),
      kind:
        d.type === InvoiceType.CREDIT_NOTE ? ('Credit note' as const) : ('Tax invoice' as const),
      number: d.invoiceNumber,
      date: gstDate(d.issuedAt),
      status: d.status,
      gstin: d.buyerGstin,
      name: d.buyerLegalName,
      placeOfSupply: gstPlace(d.placeOfSupply),
      rate: d.gstPercent,
      against: d.type === InvoiceType.CREDIT_NOTE ? relatedNumber(d) : null,
    })),
    notes: notesForAccountant,
  };
}

/** What the SAC codes we bill under are, for the HSN summary */
const SAC_DESCRIPTIONS: Record<string, string> = {
  '998314': 'IT design and development services',
};

// =====================================================================
// CSV
// =====================================================================

const rupees = (paise: number) => (paise / 100).toFixed(2);

function csvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csv(header: string[], rows: Array<Array<string | number | null | undefined>>): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** One section as the offline tool's CSV */
export function gstReportCsv(report: GstReport, section: GstReportSection): string {
  switch (section) {
    case 'b2b':
      return csv(
        [
          'GSTIN/UIN of Recipient',
          'Receiver Name',
          'Invoice Number',
          'Invoice date',
          'Invoice Value',
          'Place Of Supply',
          'Reverse Charge',
          'Applicable % of Tax Rate',
          'Invoice Type',
          'E-Commerce GSTIN',
          'Rate',
          'Taxable Value',
          'Cess Amount',
        ],
        report.b2b.map((r) => [
          r.gstin,
          r.name,
          r.invoiceNumber,
          r.invoiceDate,
          rupees(r.totalPaise),
          r.placeOfSupply,
          'N',
          '',
          'Regular B2B',
          '',
          r.rate,
          rupees(r.taxablePaise),
          rupees(r.cessPaise),
        ])
      );
    case 'b2cl':
      return csv(
        [
          'Invoice Number',
          'Invoice date',
          'Invoice Value',
          'Place Of Supply',
          'Applicable % of Tax Rate',
          'Rate',
          'Taxable Value',
          'Cess Amount',
          'E-Commerce GSTIN',
        ],
        report.b2cl.map((r) => [
          r.invoiceNumber,
          r.invoiceDate,
          rupees(r.totalPaise),
          r.placeOfSupply,
          '',
          r.rate,
          rupees(r.taxablePaise),
          rupees(r.cessPaise),
          '',
        ])
      );
    case 'b2cs':
      return csv(
        [
          'Type',
          'Place Of Supply',
          'Applicable % of Tax Rate',
          'Rate',
          'Taxable Value',
          'Cess Amount',
          'E-Commerce GSTIN',
        ],
        report.b2cs.map((r) => [
          'OE',
          r.placeOfSupply,
          '',
          r.rate,
          rupees(r.taxablePaise),
          rupees(r.cessPaise),
          '',
        ])
      );
    case 'exp':
      return csv(
        [
          'Export Type',
          'Invoice Number',
          'Invoice date',
          'Invoice Value',
          'Port Code',
          'Shipping Bill Number',
          'Shipping Bill Date',
          'Rate',
          'Taxable Value',
          'Cess Amount',
        ],
        report.exp.map((r) => [
          'WOPAY',
          r.invoiceNumber,
          r.invoiceDate,
          rupees(r.totalPaise),
          '',
          '',
          '',
          r.rate,
          rupees(r.taxablePaise),
          rupees(r.cessPaise),
        ])
      );
    case 'cdnr':
      return csv(
        [
          'GSTIN/UIN of Recipient',
          'Receiver Name',
          'Note Number',
          'Note Date',
          'Note Type',
          'Place Of Supply',
          'Reverse Charge',
          'Note Supply Type',
          'Note Value',
          'Applicable % of Tax Rate',
          'Rate',
          'Taxable Value',
          'Cess Amount',
        ],
        report.cdnr.map((r) => [
          r.gstin,
          r.name,
          r.noteNumber,
          r.noteDate,
          'C',
          r.placeOfSupply,
          'N',
          'Regular B2B',
          rupees(r.totalPaise),
          '',
          r.rate,
          rupees(r.taxablePaise),
          rupees(r.cessPaise),
        ])
      );
    case 'cdnur':
      return csv(
        [
          'UR Type',
          'Note Number',
          'Note Date',
          'Note Type',
          'Place Of Supply',
          'Note Value',
          'Applicable % of Tax Rate',
          'Rate',
          'Taxable Value',
          'Cess Amount',
        ],
        report.cdnur.map((r) => [
          r.urType,
          r.noteNumber,
          r.noteDate,
          'C',
          r.urType === 'EXPWOP' ? '' : r.placeOfSupply,
          rupees(r.totalPaise),
          '',
          r.rate,
          rupees(r.taxablePaise),
          rupees(r.cessPaise),
        ])
      );
    case 'hsn-b2b':
    case 'hsn-b2c':
      return csv(
        [
          'HSN',
          'Description',
          'UQC',
          'Total Quantity',
          'Total Value',
          'Rate',
          'Taxable Value',
          'Integrated Tax Amount',
          'Central Tax Amount',
          'State/UT Tax Amount',
          'Cess Amount',
        ],
        (section === 'hsn-b2b' ? report.hsn.b2b : report.hsn.b2c).map((r) => [
          r.hsn,
          r.description,
          r.uqc,
          r.quantity,
          rupees(r.totalPaise),
          r.rate,
          rupees(r.taxablePaise),
          rupees(r.igstPaise),
          rupees(r.cgstPaise),
          rupees(r.sgstPaise),
          rupees(r.cessPaise),
        ])
      );
    case 'docs':
      return csv(
        ['Nature of Document', 'Sr. No. From', 'Sr. No. To', 'Total Number', 'Cancelled'],
        report.docs.map((r) => [r.nature, r.from, r.to, r.total, r.cancelled])
      );
    case 'register':
      return csv(
        [
          'Document',
          'Number',
          'Date',
          'Status',
          'Buyer GSTIN',
          'Buyer name',
          'Place of supply',
          'Rate',
          'Taxable value',
          'CGST',
          'SGST',
          'IGST',
          'Cess',
          'Total',
          'Against invoice',
        ],
        report.register.map((r) => [
          r.kind,
          r.number,
          r.date,
          r.status,
          r.gstin,
          r.name,
          r.placeOfSupply,
          r.rate,
          rupees(r.taxablePaise),
          rupees(r.cgstPaise),
          rupees(r.sgstPaise),
          rupees(r.igstPaise),
          rupees(r.cessPaise),
          rupees(r.totalPaise),
          r.against,
        ])
      );
  }
}
