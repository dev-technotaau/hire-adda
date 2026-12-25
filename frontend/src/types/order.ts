import type { PlanCategory, PlanBillingCycle } from './billing';
import type { RefundStatus } from './refund';

export type OrderStatus =
  | 'CREATED'
  | 'ATTEMPTED'
  | 'PAID'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REFUND_PENDING'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED'
  | 'DISPUTED'
  | 'FRAUD_FLAGGED';

/** What a buyer reads for each status: the order list's pills and its filter */
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  CREATED: 'Awaiting payment',
  ATTEMPTED: 'Payment in progress',
  PAID: 'Paid',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  REFUND_PENDING: 'Refund pending',
  REFUNDED: 'Refunded',
  PARTIALLY_REFUNDED: 'Partially refunded',
  DISPUTED: 'Disputed',
  FRAUD_FLAGGED: 'Flagged for review',
};

export type TaxRegion = 'IN_INTRA_STATE' | 'IN_INTER_STATE' | 'INTERNATIONAL' | 'EXEMPT';

export type PaymentMethod =
  | 'CARD'
  | 'UPI'
  | 'NETBANKING'
  | 'WALLET'
  | 'EMI'
  | 'PAYLATER'
  | 'BANK_TRANSFER'
  | 'INTERNATIONAL'
  | 'UNKNOWN';

export type PaymentStatus =
  | 'CREATED'
  | 'AUTHORIZED'
  | 'CAPTURED'
  | 'FAILED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED';

export interface OrderBreakdown {
  originalAmountPaise: number;
  discountPaise: number;
  prorationPaise: number;
  taxableAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  totalPaise: number;
}

export interface CreatedOrderResponse {
  order: {
    id: string;
    status: OrderStatus;
    /** Units of the plan purchased (1-3). */
    quantity?: number;
    /** The longer option it bought; null for the plan's own length. */
    termMonths?: number | null;
    totalPaise: number;
    currency: string;
    receiptNumber: string;
    taxRegion: TaxRegion;
    breakdown: OrderBreakdown;
    expiresAt: string | null;
  };
  razorpay: {
    keyId: string;
    orderId: string;
    amount: number;
    currency: string;
    receipt: string;
  };
  plan: {
    code: string;
    name: string;
    slug: string;
    billingCycle: PlanBillingCycle;
  };
}

export interface OrderListItem {
  id: string;
  userId: string;
  planId: string;
  status: OrderStatus;
  /** Units of the plan purchased (1-3); absent on legacy rows. */
  quantity?: number;
  /** The longer option it bought (3: three months); null for the plan's own length. */
  termMonths?: number | null;
  totalPaise: number;
  taxPaise: number;
  currency: string;
  receiptNumber: string;
  razorpayOrderId: string | null;
  taxRegion: TaxRegion;
  paidAt: string | null;
  refundedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  plan?: {
    code: string;
    name: string;
    slug: string;
    category: PlanCategory;
    /**
     * Order detail only: the plan comes with Candidate Premium's Verified
     * badge, which shows once the buyer's ID is verified
     */
    grantsVerifiedBadge?: boolean;
  };
}

export interface OrderPayment {
  id: string;
  razorpayPaymentId: string;
  status: PaymentStatus;
  method: PaymentMethod;
  amountPaise: number;
  capturedPaise: number;
  capturedAt: string | null;
  errorCode: string | null;
  errorDescription: string | null;
  vpa: string | null;
  bank: string | null;
  wallet: string | null;
  cardLast4: string | null;
  cardNetwork: string | null;
  cardIssuer: string | null;
  cardType: string | null;
  cardFingerprint: string | null;
  cardInternational: boolean | null;
  emiTenure: number | null;
  international: boolean;
  currency: string;
  createdAt: string;
}

/** A refund on the order as the customer's API sends it: money only, no admin notes. */
export interface OrderRefund {
  id: string;
  razorpayRefundId: string;
  amountPaise: number;
  status: RefundStatus;
  createdAt: string;
  processedAt: string | null;
}

export type PaymentChannel =
  | 'CHECKOUT'
  | 'SUBSCRIPTION'
  | 'MANDATE'
  | 'MANUAL_MARK_PAID'
  | 'INTERNAL';

export type FraudActionLite = 'NONE' | 'REVIEW' | 'BLOCK' | 'REFUND_AND_BLOCK';

export interface OrderDetail extends OrderListItem {
  originalAmountPaise: number;
  discountPaise: number;
  prorationPaise: number;
  taxableAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  gstNumber: string | null;
  legalName: string | null;
  placeOfSupplyState: string | null;
  buyerEmail: string | null;
  buyerPhone: string | null;
  buyerCountry: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  deviceFingerprint: string | null;
  channel: PaymentChannel;
  fraudScore: number | null;
  fraudAction: FraudActionLite | null;
  /** Self-link to a previous Order in an upgrade chain. */
  upgradeFromOrderId: string | null;
  /** Subscription that triggered this Order (for renewal-cycle orders). */
  parentSubscriptionId: string | null;
  /** The Assisted Hiring request the order opened (customer view; once created). */
  assistedHiringRequest?: { id: string; reference: string | null } | null;
  /** Coupon applied to this order (super-admin context). */
  coupon: {
    id: string;
    code: string;
    name: string;
    type: string;
  } | null;
  payments: OrderPayment[];
  refunds: OrderRefund[];
  invoices: unknown[];
}

export interface OrdersListResponse {
  items: OrderListItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export interface CreateOrderRequest {
  planCode: string;
  /** Units of the plan (1-3) — only stackable plans accept > 1. */
  quantity?: number;
  /** A longer option of the plan (lib/plan-terms.ts); left out for its own length. */
  months?: number;
  billingAddressId?: string | null;
  buyerStateCode?: string;
  buyerIsIndian?: boolean;
  couponCode?: string;
  buyerEmail?: string;
  buyerPhone?: string;
  buyerGstin?: string;
  buyerLegalName?: string;
  notes?: Record<string, string | number>;
}

export interface VerifyOrderRequest {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
