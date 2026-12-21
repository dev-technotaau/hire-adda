import { Router } from 'express';
import { z } from 'zod';
import * as InvoiceController from '../controllers/invoice.controller';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { Role, InvoiceStatus, GstInvoiceRequestStatus } from '@prisma/client';
import { validate } from '../validators/validate';
import { audit } from '../middleware/audit';
import { billingAccount } from '../middleware/billing-account';
import { GST_REPORT_SECTIONS } from '../services/gst-report.service';

const idParamsSchema = z.object({ id: z.string().uuid() });
const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(InvoiceStatus).optional(),
});
const adminListQuerySchema = listQuerySchema.extend({
  userId: z.string().uuid().optional(),
});

// User-facing
const userRouter = Router();
userRouter.use(protect);
// The company's billing for a team member (billing.view to read, billing.manage to change)
userRouter.use(billingAccount());
userRouter.get('/', validate({ query: listQuerySchema }), InvoiceController.listMyInvoices);
userRouter.get('/:id', validate({ params: idParamsSchema }), InvoiceController.getMyInvoice);
// The PDF itself, sent by the API: the file is kept private (docs/r2-storage/PLAN.md)
userRouter.get(
  '/:id/pdf',
  validate({ params: idParamsSchema }),
  audit('INVOICE_PDF_DOWNLOAD', 'Invoice'),
  InvoiceController.downloadMyInvoicePdf
);
// Re-issue a past invoice with the GSTIN on a saved billing address, so the
// business can claim input tax credit; staff approve it (23 Nov 2026)
userRouter.post(
  '/:id/gst-request',
  validate({
    params: idParamsSchema,
    body: z.object({
      billingAddressId: z.string().uuid(),
      note: z.string().trim().max(500).nullable().optional(),
    }),
  }),
  audit('REQUEST_GST_INVOICE', 'Invoice'),
  InvoiceController.requestMyGstInvoice
);

// Super-admin
const superAdminRouter = Router();
superAdminRouter.use(protect, restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
superAdminRouter.use(trackAdminActivity);
superAdminRouter.get(
  '/',
  requirePermission('billing.invoices.view'),
  validate({ query: adminListQuerySchema }),
  InvoiceController.listAllInvoicesAdmin
);
superAdminRouter.post(
  '/:id/void',
  requirePermission('billing.invoices.regenerate'),
  validate({
    params: idParamsSchema,
    body: z.object({ reason: z.string().min(2).max(500) }),
  }),
  audit('VOID_INVOICE', 'Invoice'),
  InvoiceController.voidInvoiceAdmin
);
// Any invoice's PDF, sent by the API (the staff order page links it)
superAdminRouter.get(
  '/:id/pdf',
  requirePermission('billing.invoices.view'),
  validate({ params: idParamsSchema }),
  audit('INVOICE_PDF_DOWNLOAD', 'Invoice'),
  InvoiceController.downloadInvoicePdfAdmin
);
superAdminRouter.post(
  '/:id/regenerate',
  requirePermission('billing.invoices.regenerate'),
  validate({ params: idParamsSchema }),
  audit('REGENERATE_INVOICE_PDF', 'Invoice'),
  InvoiceController.regenerateInvoicePdf
);

// Customers' requests to re-issue an invoice with their GSTIN (23 Nov 2026)
superAdminRouter.get(
  '/gst-requests',
  requirePermission('billing.invoices.view'),
  validate({
    query: z.object({
      status: z.enum(GstInvoiceRequestStatus).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    }),
  }),
  InvoiceController.listGstRequestsAdmin
);
superAdminRouter.post(
  '/gst-requests/:id/approve',
  requirePermission('billing.invoices.regenerate'),
  validate({ params: idParamsSchema }),
  audit('ISSUE_GST_INVOICE', 'GstInvoiceRequest'),
  InvoiceController.approveGstRequestAdmin
);
superAdminRouter.post(
  '/gst-requests/:id/decline',
  requirePermission('billing.invoices.regenerate'),
  validate({
    params: idParamsSchema,
    body: z.object({ reason: z.string().trim().min(5).max(500) }),
  }),
  audit('DECLINE_GST_INVOICE_REQUEST', 'GstInvoiceRequest'),
  InvoiceController.declineGstRequestAdmin
);

// The month's GSTR-1 sections, and each as the offline tool's CSV (23 Nov 2026)
const gstMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month like 2026-11');
superAdminRouter.get(
  '/gst-report',
  requirePermission('billing.invoices.view'),
  validate({ query: z.object({ month: gstMonthSchema }) }),
  InvoiceController.gstReportAdmin
);
superAdminRouter.get(
  '/gst-report/csv',
  requirePermission('billing.invoices.view'),
  validate({
    query: z.object({ month: gstMonthSchema, section: z.enum(GST_REPORT_SECTIONS) }),
  }),
  InvoiceController.gstReportCsvAdmin
);

export { userRouter as invoiceUserRouter, superAdminRouter as invoiceSuperAdminRouter };
export default userRouter;
