/**
 * The buyer's GST registration, for invoices that let a business claim
 * input tax credit (23 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A business claims input tax credit (ITC) on a plan only from a tax invoice
 * that carries its GSTIN and the legal name it's registered under. The
 * registration comes from a saved billing address the buyer picks ("Get a
 * GST invoice" at checkout):
 *
 *   - the GSTIN is checked (shape, state code, check character) and must be
 *     registered in the address's state;
 *   - the place of supply for a registered buyer is the state it's
 *     registered in (IGST Act s.12(2)(a)): CGST + SGST when that's our
 *     state, IGST otherwise. The total stays the same, only the split moves;
 *   - a subscription keeps the registration in its metadata (`gstInvoice`)
 *     for every renewal invoice.
 *
 * Credit notes and re-issued invoices: services/gst-invoice.service.ts.
 */
import type { BillingAddress, Prisma, TaxRegion } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { BadRequestError } from '../exceptions';
import { gstinProblem, normalizeGstin } from '../utils/gstin';
import { bareStateName } from '../utils/gst-states';

export interface GstBuyer {
  gstin: string;
  /** The legal name the GSTIN is registered under */
  legalName: string;
  /** The GSTIN's state (2 digits): the place of supply */
  stateCode: string;
  /** The saved address it came from: the invoice's address lines */
  billingAddressId: string | null;
}

type AddressGst = Pick<
  BillingAddress,
  'id' | 'gstNumber' | 'legalName' | 'stateCode' | 'stateName'
>;

/** Why an address can't go on a GST invoice, in words the buyer can act on; null when it can */
export function addressGstProblem(addr: AddressGst): string | null {
  const gstin = normalizeGstin(addr.gstNumber);
  if (!gstin) return 'Add your GSTIN to the billing address.';
  const problem = gstinProblem(gstin);
  if (problem) return problem;
  if (gstin.slice(0, 2) !== addr.stateCode) {
    const registered = bareStateName(gstin.slice(0, 2)) ?? `state ${gstin.slice(0, 2)}`;
    return `This GSTIN is registered in ${registered}, but the address is in ${addr.stateName}. Use the GSTIN registered in the address's state, or that state's address.`;
  }
  if (!addr.legalName?.trim()) return 'Add the legal name your GSTIN is registered under.';
  return null;
}

/** The address as the GST buyer; throws (400) with the reason when it can't be one */
export function gstBuyerOfAddress(addr: AddressGst): GstBuyer {
  const problem = addressGstProblem(addr);
  if (problem) throw new BadRequestError(problem);
  const gstin = normalizeGstin(addr.gstNumber)!;
  return {
    gstin,
    legalName: addr.legalName!.trim(),
    stateCode: gstin.slice(0, 2),
    billingAddressId: addr.id,
  };
}

/** One of the account's saved addresses, as the GST buyer */
export async function resolveGstBuyer(userId: string, billingAddressId: string): Promise<GstBuyer> {
  const addr = await prisma.billingAddress.findFirst({ where: { id: billingAddressId, userId } });
  if (!addr) throw new BadRequestError('Billing address not found or not owned by user');
  return gstBuyerOfAddress(addr);
}

/** Our registered state (2 digits) */
export function sellerStateCode(): string {
  return env.HA_BILLING_STATE_CODE ?? '03';
}

/** CGST + SGST inside our state, IGST across states */
export function regionForPlaceOfSupply(placeOfSupply: string): TaxRegion {
  return placeOfSupply === sellerStateCode() ? 'IN_INTRA_STATE' : 'IN_INTER_STATE';
}

/** A tax amount split into its heads: half each to CGST and SGST inside the state, all IGST across states */
export function splitTax(
  totalTaxPaise: number,
  region: TaxRegion
): { cgstPaise: number; sgstPaise: number; igstPaise: number } {
  if (region === 'IN_INTRA_STATE') {
    const cgstPaise = Math.round(totalTaxPaise / 2);
    return { cgstPaise, sgstPaise: totalTaxPaise - cgstPaise, igstPaise: 0 };
  }
  return { cgstPaise: 0, sgstPaise: 0, igstPaise: totalTaxPaise };
}

// ---------------------------------------------------------------------
// Subscriptions: the registration their renewal invoices carry
// ---------------------------------------------------------------------

const SUBSCRIPTION_GST_KEY = 'gstInvoice';

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

/** The registration saved on a subscription; null when it has none (or it no longer checks out) */
export function subscriptionGstOf(metadata: unknown): GstBuyer | null {
  const saved = asObject(asObject(metadata)[SUBSCRIPTION_GST_KEY]);
  const gstin = normalizeGstin(saved.gstin);
  const legalName = typeof saved.legalName === 'string' ? saved.legalName.trim() : '';
  if (!gstin || gstinProblem(gstin) || !legalName) return null;
  return {
    gstin,
    legalName,
    stateCode: gstin.slice(0, 2),
    billingAddressId: typeof saved.billingAddressId === 'string' ? saved.billingAddressId : null,
  };
}

/** A subscription's metadata with the registration saved (or taken off, for null) */
export function withSubscriptionGst(
  metadata: unknown,
  buyer: GstBuyer | null
): Prisma.InputJsonValue {
  const next = asObject(metadata);
  if (buyer) {
    next[SUBSCRIPTION_GST_KEY] = {
      gstin: buyer.gstin,
      legalName: buyer.legalName,
      stateCode: buyer.stateCode,
      billingAddressId: buyer.billingAddressId,
      savedAt: new Date().toISOString(),
    };
  } else {
    delete next[SUBSCRIPTION_GST_KEY];
  }
  return next as Prisma.InputJsonValue;
}

/**
 * The buyer a renewal invoice carries. The saved address as it is now wins:
 * a corrected GSTIN or name applies to the next invoice, and a GSTIN taken
 * off the address stops GST invoices. An address now failing the checks, or
 * removed, falls back to what was saved, which was checked when saved.
 */
export async function subscriptionGstBuyer(
  userId: string,
  metadata: unknown
): Promise<GstBuyer | null> {
  const saved = subscriptionGstOf(metadata);
  if (!saved) return null;
  if (saved.billingAddressId) {
    const addr = await prisma.billingAddress.findFirst({
      where: { id: saved.billingAddressId, userId },
    });
    if (addr) {
      if (!normalizeGstin(addr.gstNumber)) return null;
      if (!addressGstProblem(addr)) return gstBuyerOfAddress(addr);
    }
  }
  return saved;
}
