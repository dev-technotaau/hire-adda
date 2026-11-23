import { prisma } from '../config/prisma';
import type { Prisma } from '@prisma/client';
import { type BillingAddress } from '@prisma/client';
import { AppError, NotFoundError } from '../exceptions';
import { gstinProblem, normalizeGstin } from '../utils/gstin';
import { bareStateName, stateCodeForName } from '../utils/gst-states';

export interface BillingAddressInput {
  label?: string;
  line1: string;
  line2?: string | null;
  city: string;
  stateName: string;
  stateCode: string;
  pincode: string;
  country?: string;
  countryCode?: string;
  gstNumber?: string | null;
  legalName?: string | null;
  isDefault?: boolean;
}

export async function listAddresses(userId: string): Promise<BillingAddress[]> {
  return prisma.billingAddress.findMany({
    where: { userId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
  });
}

/**
 * A starting point for a GST billing address ("Get a GST invoice" at
 * checkout, 23 Nov 2026): the company's GSTIN, name and address as on its
 * profile. A GSTIN that doesn't check out is left for the buyer to type.
 * Null without a company profile.
 */
export async function gstPrefill(userId: string): Promise<BillingAddressInput | null> {
  const company = await prisma.companyProfile.findUnique({
    where: { userId },
    select: {
      companyName: true,
      gstNumber: true,
      addressLine1: true,
      addressLine2: true,
      city: true,
      state: true,
      pincode: true,
    },
  });
  if (!company) return null;
  const gstin = normalizeGstin(company.gstNumber);
  const goodGstin = gstin && !gstinProblem(gstin) ? gstin : null;
  // The GSTIN's own state wins: it must match the address on the invoice
  const stateCode = goodGstin ? goodGstin.slice(0, 2) : stateCodeForName(company.state);
  return {
    legalName: company.companyName,
    gstNumber: goodGstin,
    line1: company.addressLine1 ?? '',
    line2: company.addressLine2 ?? null,
    city: company.city ?? '',
    stateCode: stateCode ?? '',
    stateName: (stateCode && bareStateName(stateCode)) || '',
    pincode: /^[0-9]{6}$/.test(company.pincode ?? '') ? company.pincode! : '',
  };
}

export async function getAddress(args: { userId: string; id: string }): Promise<BillingAddress> {
  const a = await prisma.billingAddress.findFirst({ where: { id: args.id, userId: args.userId } });
  if (!a) throw new NotFoundError('Billing address not found');
  return a;
}

export async function createAddress(args: {
  userId: string;
  data: BillingAddressInput;
}): Promise<BillingAddress> {
  validateBillingAddress(args.data);
  return prisma.$transaction(async (tx) => {
    if (args.data.isDefault) {
      await tx.billingAddress.updateMany({
        where: { userId: args.userId, isDefault: true },
        data: { isDefault: false },
      });
    }
    return tx.billingAddress.create({
      data: {
        userId: args.userId,
        label: args.data.label,
        line1: args.data.line1,
        line2: args.data.line2 ?? null,
        city: args.data.city,
        stateName: args.data.stateName,
        stateCode: args.data.stateCode,
        pincode: args.data.pincode,
        country: args.data.country ?? 'India',
        countryCode: args.data.countryCode ?? 'IN',
        gstNumber: args.data.gstNumber ?? null,
        legalName: args.data.legalName ?? null,
        isDefault: args.data.isDefault ?? false,
      },
    });
  });
}

export async function updateAddress(args: {
  userId: string;
  id: string;
  data: Partial<BillingAddressInput>;
}): Promise<BillingAddress> {
  const current = await getAddress({ userId: args.userId, id: args.id });
  if (args.data.line1 || args.data.city || args.data.pincode || args.data.stateCode) {
    validateBillingAddress({ ...(args.data as BillingAddressInput) }, /*partial*/ true);
  }
  // The GSTIN as it will be, against the state as it will be (23 Nov 2026)
  checkGstNumber(
    args.data.gstNumber === undefined ? current.gstNumber : args.data.gstNumber,
    args.data.stateCode ?? current.stateCode
  );
  return prisma.$transaction(async (tx) => {
    if (args.data.isDefault) {
      await tx.billingAddress.updateMany({
        where: { userId: args.userId, isDefault: true, id: { not: args.id } },
        data: { isDefault: false },
      });
    }
    const update: Prisma.BillingAddressUpdateInput = {
      label: args.data.label,
      line1: args.data.line1,
      // null clears line 2, the GSTIN or the legal name (23 Nov 2026: a null
      // was ignored, so a GSTIN once saved could never be taken off)
      line2: args.data.line2,
      city: args.data.city,
      stateName: args.data.stateName,
      stateCode: args.data.stateCode,
      pincode: args.data.pincode,
      country: args.data.country,
      countryCode: args.data.countryCode,
      gstNumber: args.data.gstNumber,
      legalName: args.data.legalName,
      isDefault: args.data.isDefault,
    };
    return tx.billingAddress.update({
      where: { id: args.id },
      data: update,
    });
  });
}

export async function deleteAddress(args: { userId: string; id: string }): Promise<void> {
  const a = await getAddress({ userId: args.userId, id: args.id });
  // Don't allow deletion if this address is referenced by an unfinalised invoice.
  const linked = await prisma.invoice.count({ where: { billingAddressId: a.id } });
  if (linked > 0) {
    throw new AppError(
      'This address is linked to historical invoices and cannot be deleted',
      400,
      'BILLING_ADDRESS_IN_USE'
    );
  }
  // Its GSTIN is waiting to go on a re-issued invoice, or on a subscription's
  // renewal invoices (23 Nov 2026)
  const [requested, subscribed] = await Promise.all([
    prisma.gstInvoiceRequest.count({ where: { billingAddressId: a.id, status: 'PENDING' } }),
    prisma.subscription.count({
      where: {
        userId: args.userId,
        status: {
          in: ['CREATED', 'AUTHENTICATED', 'ACTIVE', 'PAUSED', 'HALTED', 'PENDING_CANCEL'],
        },
        metadata: { path: ['gstInvoice', 'billingAddressId'], equals: a.id },
      },
    }),
  ]);
  if (requested > 0 || subscribed > 0) {
    throw new AppError(
      requested > 0
        ? 'This address is on a GST invoice request we are working on, so it cannot be deleted yet'
        : 'Your subscription uses this address for its GST invoices, so it cannot be deleted',
      400,
      'BILLING_ADDRESS_IN_USE'
    );
  }
  await prisma.billingAddress.delete({ where: { id: a.id } });
}

export async function setDefaultAddress(args: {
  userId: string;
  id: string;
}): Promise<BillingAddress> {
  await getAddress({ userId: args.userId, id: args.id });
  return prisma.$transaction(async (tx) => {
    await tx.billingAddress.updateMany({
      where: { userId: args.userId, isDefault: true },
      data: { isDefault: false },
    });
    return tx.billingAddress.update({
      where: { id: args.id },
      data: { isDefault: true },
    });
  });
}

// =====================================================================
// Validators
// =====================================================================

const PINCODE_RE = /^[0-9]{6}$/;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const STATE_CODE_RE = /^[0-9]{2}$/;

function validateBillingAddress(data: Partial<BillingAddressInput>, partial = false): void {
  if (!partial) {
    if (!data.line1 || data.line1.trim().length < 3) {
      throw new AppError('Address line 1 is required', 400, 'INVALID_ADDRESS');
    }
    if (!data.city) throw new AppError('City is required', 400, 'INVALID_ADDRESS');
    if (!data.stateName) throw new AppError('State is required', 400, 'INVALID_ADDRESS');
  }
  if (data.pincode && !PINCODE_RE.test(data.pincode)) {
    throw new AppError('Invalid pincode (6 digits required)', 400, 'INVALID_PINCODE');
  }
  if (data.stateCode && !STATE_CODE_RE.test(data.stateCode)) {
    throw new AppError('Invalid state code (2 digits required)', 400, 'INVALID_STATE_CODE');
  }
  if (data.gstNumber && !GSTIN_RE.test(data.gstNumber)) {
    throw new AppError('Invalid GSTIN format', 400, 'INVALID_GSTIN');
  }
  if (!partial) checkGstNumber(data.gstNumber, data.stateCode);
}

/**
 * A GSTIN on an address must be one the GSTN could have issued (its check
 * character catches a typo) and registered in the address's state: its first
 * two digits are the state (23 Nov 2026; it goes on GST invoices)
 */
function checkGstNumber(gstNumber: string | null | undefined, stateCode: string | undefined): void {
  if (!gstNumber) return;
  const problem = gstinProblem(normalizeGstin(gstNumber));
  if (problem) throw new AppError(problem, 400, 'INVALID_GSTIN');
  if (stateCode && gstNumber.slice(0, 2) !== stateCode) {
    throw new AppError(
      "The first two digits of a GSTIN are the state it's registered in: pick that state for the address.",
      400,
      'GSTIN_STATE_MISMATCH'
    );
  }
}
