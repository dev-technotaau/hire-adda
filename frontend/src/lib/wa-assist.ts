/**
 * Names for what the server's free assistant (whatsapp-assist.service) reads
 * from a customer's words: the mood of a chat, and the built-in intents. An
 * operator's own intents show by their key until the server names them.
 */

export type WaMood = 'positive' | 'neutral' | 'negative';

export const MOOD_CHIP: Record<WaMood, { label: string; className: string }> = {
  positive: { label: 'Happy', className: 'bg-emerald-100 text-emerald-800' },
  neutral: { label: 'Calm', className: 'bg-gray-100 text-gray-700' },
  negative: { label: 'Upset', className: 'bg-red-100 text-red-800' },
};

/** The built-in intents (the server's BUILT_IN_INTENTS) */
export const INTENT_LABELS: Record<string, string> = {
  complaint: 'Complaint',
  refund: 'Refund or cancellation',
  human: 'Wants a person',
  payment: 'Payment',
  order_status: 'Order or delivery',
  pricing: 'Price or plans',
  jobs: 'Jobs',
  account: 'Account or login',
  booking: 'Booking or appointment',
  unsubscribe: 'Stop messages',
  thanks: 'Thanks',
  greeting: 'Greeting',
};

export function intentLabel(key: string | null | undefined): string | null {
  if (!key) return null;
  return INTENT_LABELS[key] ?? key.replace(/_/g, ' ');
}
