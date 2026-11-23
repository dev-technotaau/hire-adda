import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { getFinancialYear } from './pricing.service';

/**
 * Atomic FY-aware sequence generator. Produces e.g. `HA/2026-27/00001`.
 *
 * Two consumers (right now): receipt numbers on `Order` (used as
 * `razorpay_order.receipt`) and invoice numbers on `Invoice`.
 *
 * Implementation notes:
 *   - PostgreSQL `INSERT ... ON CONFLICT ... DO UPDATE RETURNING` gives an
 *     atomic increment without a SELECT-then-UPDATE race.
 *   - Sequence is namespaced by `(financialYear, prefix)` so different
 *     prefixes (`HA` for orders, optional `INV` later) don't collide.
 *   - Numbers are zero-padded to 5 digits (caller can re-format if needed).
 *   - Given a transaction (23 Nov 2026), the number is taken inside it: if
 *     the document isn't created, the number goes back, so a GST series
 *     (invoices, credit notes) has no gaps.
 */
export async function nextReceiptNumber(
  prefix?: string,
  tx?: Prisma.TransactionClient
): Promise<{
  financialYear: string;
  prefix: string;
  number: number;
  formatted: string;
}> {
  const fy = getFinancialYear();
  const px = prefix ?? env.HA_INVOICE_PREFIX ?? 'HA';

  const take = (db: Prisma.TransactionClient) =>
    db.invoiceSequence.upsert({
      where: { financialYear_prefix: { financialYear: fy, prefix: px } },
      update: { lastNumber: { increment: 1 } },
      create: { financialYear: fy, prefix: px, lastNumber: 1 },
      select: { lastNumber: true },
    });
  const result = tx ? await take(tx) : await prisma.$transaction(take);

  const padded = String(result.lastNumber).padStart(5, '0');
  return {
    financialYear: fy,
    prefix: px,
    number: result.lastNumber,
    formatted: `${px}/${fy}/${padded}`,
  };
}
