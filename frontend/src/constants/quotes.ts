/**
 * CV Enterprise quote and offer words (23 Nov 2026), for staff and for the
 * customer, instead of the raw statuses ("in_review").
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
    metadata?: { replacedById?: string; withdrawnAt?: string } | null;
  },
  now = Date.now(),
): OfferState {
  if (offer.paid || offer.acceptedOrderId) return 'paid';
  if (offer.replaced || offer.metadata?.replacedById) return 'replaced';
  if (offer.withdrawn || offer.metadata?.withdrawnAt) return 'withdrawn';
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
