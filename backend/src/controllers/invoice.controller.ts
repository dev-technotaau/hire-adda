import type { Request, Response, NextFunction } from 'express';
import {
  listInvoicesForUser,
  getInvoiceForUser,
  generateAndUploadInvoicePdf,
  voidInvoice,
} from '../services/invoice.service';
import { success, noContent } from '../utils/response';
import { NotFoundError } from '../exceptions';
import { prisma } from '../config/prisma';
import type { GstInvoiceRequestStatus, InvoiceStatus } from '@prisma/client';
import { billingUserIdOf } from '../middleware/billing-account';
import {
  approveGstInvoiceRequest,
  declineGstInvoiceRequest,
  invoiceGstDetails,
  listGstInvoiceRequests,
  requestGstInvoice,
} from '../services/gst-invoice.service';
import {
  buildGstReport,
  gstReportCsv,
  type GstReportSection,
} from '../services/gst-report.service';

interface ListQuery {
  page?: number;
  limit?: number;
  status?: InvoiceStatus;
}

export const listMyInvoices = async (
  req: Request<unknown, unknown, unknown, ListQuery>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await listInvoicesForUser(billingUserIdOf(req), {
      page: req.query.page,
      limit: req.query.limit,
      status: req.query.status,
    });
    res.status(200).json({
      success: true,
      data: {
        items: result.items,
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: Math.ceil(result.total / result.limit),
        hasMore: result.page * result.limit < result.total,
      },
      message: 'Invoices fetched',
    });
  } catch (err) {
    next(err);
  }
};

export const getMyInvoice = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const invoice = await getInvoiceForUser(req.params.id, billingUserIdOf(req));
    // Its credit notes, what replaced it, and whether it can be re-issued
    // with a GSTIN (23 Nov 2026)
    const gst = await invoiceGstDetails(invoice);
    success(res, { ...invoice, gst }, 'Invoice fetched');
  } catch (err) {
    next(err);
  }
};

/** Ask for this invoice to be re-issued with the GSTIN on a saved billing address (23 Nov 2026) */
export const requestMyGstInvoice = async (
  req: Request<{ id: string }, unknown, { billingAddressId: string; note?: string | null }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const request = await requestGstInvoice({
      invoiceId: req.params.id,
      userId: billingUserIdOf(req),
      requestedById: req.user!.id,
      billingAddressId: req.body.billingAddressId,
      note: req.body.note,
    });
    success(res, request, 'GST invoice requested');
  } catch (err) {
    next(err);
  }
};

/**
 * Returns the public R2 PDF URL or generates the PDF on-demand if it
 * hasn't been rendered yet. The user is expected to follow the redirect
 * to download.
 */
export const downloadMyInvoicePdf = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const invoice = await getInvoiceForUser(req.params.id, billingUserIdOf(req));
    if (invoice.pdfUrl) {
      res.redirect(302, invoice.pdfUrl);
      return;
    }
    // Render synchronously as a fallback (worker may be down)
    const { pdfUrl } = await generateAndUploadInvoicePdf(invoice.id);
    res.redirect(302, pdfUrl);
  } catch (err) {
    next(err);
  }
};

// =====================================================================
// Super-admin
// =====================================================================

export const listAllInvoicesAdmin = async (
  req: Request<
    unknown,
    unknown,
    unknown,
    { page?: number; limit?: number; status?: InvoiceStatus; userId?: string }
  >,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const page = Math.max(1, req.query.page ?? 1);
    const limit = Math.min(100, Math.max(1, req.query.limit ?? 50));
    const where: Record<string, unknown> = {};
    if (req.query.status) where.status = req.query.status;
    if (req.query.userId) where.userId = req.query.userId;
    const [items, total] = await prisma.$transaction([
      prisma.invoice.findMany({
        where,
        orderBy: { issuedAt: 'desc' },
        take: limit,
        skip: (page - 1) * limit,
        include: { user: { select: { email: true, firstName: true, lastName: true } } },
      }),
      prisma.invoice.count({ where }),
    ]);
    res.status(200).json({
      success: true,
      data: {
        items,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: page * limit < total,
      },
      message: 'Invoices fetched',
    });
  } catch (err) {
    next(err);
  }
};

export const voidInvoiceAdmin = async (
  req: Request<{ id: string }, unknown, { reason: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const invoice = await voidInvoice({
      invoiceId: req.params.id,
      reason: req.body.reason,
      voidedBy: req.user!.id,
    });
    success(res, invoice, 'Invoice voided');
  } catch (err) {
    next(err);
  }
};

export const regenerateInvoicePdf = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
    if (!invoice) throw new NotFoundError('Invoice not found');
    const { pdfUrl, jsonUrl } = await generateAndUploadInvoicePdf(invoice.id);
    success(res, { pdfUrl, jsonUrl }, 'Invoice PDF regenerated');
  } catch (err) {
    next(err);
  }
};

// =====================================================================
// GST: invoices re-issued with the buyer's GSTIN, and the month's return
// (23 Nov 2026)
// =====================================================================

export const listGstRequestsAdmin = async (
  req: Request<
    unknown,
    unknown,
    unknown,
    { status?: GstInvoiceRequestStatus; page?: number; limit?: number }
  >,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const page = Math.max(1, req.query.page ?? 1);
    const limit = Math.min(100, Math.max(1, req.query.limit ?? 20));
    const result = await listGstInvoiceRequests({ status: req.query.status, page, limit });
    success(
      res,
      { ...result, totalPages: Math.ceil(result.total / limit) },
      'GST invoice requests fetched'
    );
  } catch (err) {
    next(err);
  }
};

export const approveGstRequestAdmin = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await approveGstInvoiceRequest({
      requestId: req.params.id,
      actorId: req.user!.id,
    });
    success(
      res,
      {
        request: result.request,
        creditNote: { id: result.creditNote.id, invoiceNumber: result.creditNote.invoiceNumber },
        invoice: { id: result.invoice.id, invoiceNumber: result.invoice.invoiceNumber },
      },
      'Invoice re-issued with the GSTIN'
    );
  } catch (err) {
    next(err);
  }
};

export const declineGstRequestAdmin = async (
  req: Request<{ id: string }, unknown, { reason: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const request = await declineGstInvoiceRequest({
      requestId: req.params.id,
      actorId: req.user!.id,
      reason: req.body.reason,
    });
    success(res, request, 'GST invoice request declined');
  } catch (err) {
    next(err);
  }
};

export const gstReportAdmin = async (
  req: Request<unknown, unknown, unknown, { month: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    success(res, await buildGstReport(req.query.month), 'GST report built');
  } catch (err) {
    next(err);
  }
};

export const gstReportCsvAdmin = async (
  req: Request<unknown, unknown, unknown, { month: string; section: GstReportSection }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const report = await buildGstReport(req.query.month);
    const body = gstReportCsv(report, req.query.section);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set(
      'Content-Disposition',
      `attachment; filename="gstr1-${report.month}-${req.query.section}.csv"`
    );
    res.status(200).send(body);
  } catch (err) {
    next(err);
  }
};

// guard re-export
export { noContent };
