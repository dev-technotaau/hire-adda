/**
 * The super-admin billing pages, in order: the sidebar's Billing & Finance
 * group (components/layout/Sidebar.tsx) is made from this list, and the
 * sidebar is the only way between them.
 *
 * History (9 Dec 2026): the pages also had a tab strip in their header, and
 * the two lists had drifted. Eight pages were only in the strip, Billing
 * Analytics was linked from nowhere, and five pages had a different name in
 * each. Every page went into the sidebar under the sidebar's names, the
 * headings took the same names, and then the owner had the strip removed.
 *
 * A new billing list page goes here once; a test checks every one is listed.
 * Its detail, new and edit pages are reached from its list (and light its
 * item, as their addresses start with its own); coupon analytics is reached
 * from the Coupons page.
 */
import { PERM } from '@/constants/permissions';

export const BILLING_ADMIN_PAGES = [
  {
    key: 'dashboard',
    label: 'Financial Centre',
    href: '/super-admin/billing',
    permission: PERM.BILLING_DASHBOARD,
  },
  {
    key: 'analytics',
    label: 'Billing Analytics',
    href: '/super-admin/billing/analytics',
    permission: PERM.BILLING_DASHBOARD,
  },
  {
    key: 'orders',
    label: 'Orders',
    href: '/super-admin/billing/orders',
    permission: PERM.BILLING_ORDERS_VIEW,
  },
  {
    key: 'transactions',
    label: 'Transactions',
    href: '/super-admin/billing/transactions',
    permission: PERM.BILLING_TRANSACTIONS_VIEW,
  },
  {
    key: 'subscriptions',
    label: 'Subscriptions',
    href: '/super-admin/billing/subscriptions',
    permission: PERM.BILLING_SUBSCRIPTIONS_VIEW,
  },
  // Requests come before Refunds: a request is the decision, a refund is the
  // money that already moved.
  {
    key: 'refund-requests',
    label: 'Refund Requests',
    href: '/super-admin/billing/refund-requests',
    permission: PERM.BILLING_REFUNDS_VIEW,
  },
  {
    key: 'refunds',
    label: 'Refunds',
    href: '/super-admin/billing/refunds',
    permission: PERM.BILLING_REFUNDS_VIEW,
  },
  {
    key: 'settlements',
    label: 'Settlements',
    href: '/super-admin/billing/settlements',
    permission: PERM.BILLING_SETTLEMENTS_VIEW,
  },
  {
    key: 'disputes',
    label: 'Disputes',
    href: '/super-admin/billing/disputes',
    permission: PERM.BILLING_DISPUTES_VIEW,
  },
  {
    key: 'plans',
    label: 'Plan Catalog',
    href: '/super-admin/billing/plans',
    permission: PERM.BILLING_PLANS_VIEW,
  },
  {
    key: 'coupons',
    label: 'Coupons',
    href: '/super-admin/billing/coupons',
    permission: PERM.BILLING_COUPONS_VIEW,
  },
  {
    key: 'quotes',
    label: 'Quote Requests',
    href: '/super-admin/billing/quotes',
    permission: PERM.BILLING_QUOTES_VIEW,
  },
  // The month's GST return and customers' GST invoice requests (23 Nov 2026)
  {
    key: 'gst',
    label: 'GST',
    href: '/super-admin/billing/gst',
    permission: PERM.BILLING_INVOICES_VIEW,
  },
  {
    key: 'fraud',
    label: 'Fraud Queue',
    href: '/super-admin/billing/fraud',
    permission: PERM.BILLING_FRAUD_VIEW,
  },
  {
    key: 'webhooks',
    label: 'Razorpay Webhooks',
    href: '/super-admin/billing/webhooks',
    permission: PERM.BILLING_WEBHOOKS_VIEW,
  },
  {
    key: 'audit',
    label: 'Billing Audit Log',
    href: '/super-admin/billing/audit',
    permission: PERM.BILLING_AUDIT,
  },
  {
    key: 'ledger',
    label: 'Money Ledger',
    href: '/super-admin/billing/ledger',
    permission: PERM.BILLING_LEDGER_VIEW,
  },
  // The per-user billing summary reads orders, so it rides the orders key —
  // the same one `GET /billing/users/:userId/summary` is mapped to.
  {
    key: 'users',
    label: 'Per-User Billing',
    href: '/super-admin/billing/users',
    permission: PERM.BILLING_ORDERS_VIEW,
  },
  {
    key: 'settings',
    label: 'Billing Settings',
    href: '/super-admin/billing/settings',
    permission: PERM.BILLING_SETTINGS_VIEW,
  },
] as const;

export type BillingAdminPageKey = (typeof BILLING_ADMIN_PAGES)[number]['key'];
