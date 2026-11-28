/**
 * Quote and offer words (23 Nov 2026; both kinds since 27 Nov 2026), for
 * staff and for the customer, instead of the raw statuses ("in_review").
 */
import type { QuoteRequestStatus } from '@/services/quote.service';

/** For Hire Adda staff (the quote list and page) */
export const QUOTE_STATUS_LABELS: Record<QuoteRequestStatus, string> = {
  NEW: 'New',
  IN_REVIEW: 'In review',
  CONTACTED: 'Contacted',
  NEGOTIATING: 'Negotiating',
  ACCEPTED: 'Accepted, awaiting payment',
  REJECTED: 'Rejected',
  CONVERTED: 'Paid',
  WITHDRAWN: 'Withdrawn',
};

/** For the customer (their quote page) */
export const QUOTE_STATUS_LABELS_FOR_CUSTOMER: Record<QuoteRequestStatus, string> = {
  NEW: 'Received',
  IN_REVIEW: 'In review',
  CONTACTED: 'In touch',
  NEGOTIATING: 'Offer sent',
  ACCEPTED: 'Accepted, awaiting payment',
  REJECTED: 'Declined',
  CONVERTED: 'Paid',
  WITHDRAWN: 'Withdrawn',
};

/** An offer's state, from what the API says about it */
export type OfferState =
  | 'sent'
  | 'expired'
  | 'accepted'
  | 'paid'
  | 'replaced'
  | 'withdrawn'
  | 'rejected';

export function offerState(
  offer: {
    status: string;
    expiresAt: string | null;
    paid?: boolean;
    acceptedOrderId?: string | null;
    replaced?: boolean;
    withdrawn?: boolean;
    metadata?: { replacedById?: string; withdrawnAt?: string; expiredAt?: string } | null;
    /** Ended at its expiry unpaid (27 Nov 2026) */
    expired?: boolean;
  },
  now = Date.now(),
): OfferState {
  if (offer.paid || offer.acceptedOrderId) return 'paid';
  if (offer.replaced || offer.metadata?.replacedById) return 'replaced';
  if (offer.withdrawn || offer.metadata?.withdrawnAt) return 'withdrawn';
  // Past its expiry unpaid, accepted or not (27 Nov 2026: it can't be paid then)
  if (offer.expired || offer.metadata?.expiredAt) return 'expired';
  if (offer.expiresAt && new Date(offer.expiresAt).getTime() < now) return 'expired';
  if (offer.status === 'ACCEPTED') return 'accepted';
  if (offer.status === 'REJECTED') return 'rejected';
  if (offer.status === 'EXPIRED') return 'expired';
  if (offer.expiresAt && new Date(offer.expiresAt).getTime() < now) return 'expired';
  return 'sent';
}

export const OFFER_STATE_LABELS: Record<OfferState, string> = {
  sent: 'Sent',
  expired: 'Expired',
  accepted: 'Accepted, awaiting payment',
  paid: 'Paid',
  replaced: 'Replaced by a newer offer',
  withdrawn: 'Withdrawn',
  rejected: 'Declined',
};

export const OFFER_STATE_VARIANTS: Record<
  OfferState,
  'success' | 'warning' | 'error' | 'info' | 'neutral' | 'secondary'
> = {
  sent: 'info',
  expired: 'neutral',
  accepted: 'warning',
  paid: 'success',
  replaced: 'neutral',
  withdrawn: 'neutral',
  rejected: 'error',
};

/** "₹75,000 incl. GST", or "₹75,000 + GST (₹88,500 in all)" */
export function offerPriceText(
  offer: { basePricePaise: number; gstInclusive?: boolean },
  formatPaise: (paise: number) => string,
): string {
  if (offer.gstInclusive === false) {
    const total = offer.basePricePaise + Math.round((offer.basePricePaise * 18) / 100);
    return `${formatPaise(offer.basePricePaise)} + GST (${formatPaise(total)} in all)`;
  }
  return `${formatPaise(offer.basePricePaise)} incl. GST`;
}

/** What a quote asks for, in words (27 Nov 2026) */
export const QUOTE_KIND_LABELS: Record<'CV_ENTERPRISE' | 'ASSISTED_HIRING', string> = {
  CV_ENTERPRISE: 'CV Enterprise',
  ASSISTED_HIRING: 'Assisted Hiring',
};

/** Where a new quote of a kind is asked for */
export const QUOTE_FORM_HREF: Record<'CV_ENTERPRISE' | 'ASSISTED_HIRING', string> = {
  CV_ENTERPRISE: '/billing/quote',
  ASSISTED_HIRING: '/billing/quote/assisted-hiring',
};

/**
 * Where a quote-priced plan's card and checkout send people (27 Nov 2026):
 * Assisted Hiring has its own form (its roles), everything else the CV
 * Enterprise one.
 */
export const quoteHrefFor = (plan: { category?: string | null }) =>
  plan.category === 'EMPLOYER_ASSISTED_HIRING'
    ? QUOTE_FORM_HREF.ASSISTED_HIRING
    : QUOTE_FORM_HREF.CV_ENTERPRISE;

/** The button on a quote-priced plan */
export const quoteCtaFor = (plan: { category?: string | null }) =>
  plan.category === 'EMPLOYER_ASSISTED_HIRING' ? 'Get a quote' : 'Contact Sales';
