/**
 * Conversion values and their Conversions API status, as every screen shows
 * them (the conversation panel, the campaign page and analytics), so the same
 * conversion never reads differently in two places.
 */
import type { WaCapiDeliveryStatus } from '@/types/whatsapp';

/**
 * A conversion value, held in the currency's smallest unit (paise for INR), in
 * the currency conversions are recorded in (WhatsApp settings → Conversions
 * API). Every screen used to print ₹ whatever that setting said, while Meta was
 * told the configured currency.
 */
export function formatConversionValue(minor: number, currency: string): string {
  const amount = minor / 100;
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    // A code the browser does not know: still say which currency it is
    return `${currency} ${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  }
}

/** Where a conversion stands with Meta's Conversions API, in the operator's words */
export const CAPI_STATUS_LABEL: Record<WaCapiDeliveryStatus, string> = {
  PENDING: 'waiting',
  SENDING: 'sending',
  SENT: 'sent',
  FAILED: 'failed',
  // Nothing to match it on, too old for Meta, or the contact was erased; the
  // reason is shown beside it
  SKIPPED: 'not sent',
};

/** The badge colours for each status */
export function capiStatusClass(status: WaCapiDeliveryStatus): string {
  switch (status) {
    case 'SENT':
      return 'bg-emerald-100 text-emerald-700';
    case 'FAILED':
      return 'bg-red-100 text-red-700';
    case 'SKIPPED':
      return 'bg-gray-100 text-gray-600';
    default:
      return 'bg-amber-100 text-amber-700';
  }
}

/** Whether "Send to Meta again" makes sense for a conversion in this state */
export function canResendToMeta(status: WaCapiDeliveryStatus | null | undefined): boolean {
  return status === 'FAILED' || status === 'SKIPPED';
}
