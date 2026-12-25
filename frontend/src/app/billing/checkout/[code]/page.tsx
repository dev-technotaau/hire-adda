'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  ShieldCheck,
  Lock,
  CheckCircle2,
  Minus,
  Plus,
  ReceiptText,
  RefreshCw,
  BadgeCheck,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PageHeader from '@/components/layout/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import Checkbox from '@/components/ui/Checkbox';
import GstInvoiceDetails from '@/components/billing/GstInvoiceDetails';
import { useAuth } from '@/hooks/use-auth';
import { planService } from '@/services/plan.service';
import { orderService } from '@/services/order.service';
import { subscriptionService } from '@/services/subscription.service';
import { quoteService } from '@/services/quote.service';
import { type ValidatedCouponDTO } from '@/services/coupon.service';
import { usePricingHref } from '@/lib/pricing-href';
import CouponInput from '@/components/billing/CouponInput';
import { openRazorpayCheckout, type RazorpayCheckoutFailure } from '@/lib/razorpay-checkout';
import { formatPaise, isRecurringPlan, renewalLabel, type Plan } from '@/types/billing';
import PlanVisualBand from '@/components/billing/plan-visuals';
import { getPlanTier, getPlanTierVisual } from '@/components/billing/plan-theme';
import { isMultiQuantityPlan, MAX_PLAN_PURCHASE_QUANTITY } from '@/constants/billing';
import type { ApiError } from '@/types/api';
import BadgeFeatureNote from '@/components/billing/BadgeFeatureNote';
import PremiumFeatureGroups from '@/components/billing/candidate-premium/PremiumFeatureGroups';
import EmployerFeatureGroups from '@/components/billing/employer-premium/EmployerFeatureGroups';
import { lineOfCategory } from '@/components/billing/employer-premium/catalog';
import { analytics } from '@/lib/analytics/track';
import { formFailed, formSucceeded, trackFunnelStep } from '@/lib/analytics/funnel';
import TermPicker from '@/components/billing/plan-terms/TermPicker';
import { useUrlNumber } from '@/hooks/use-url-state';
import { useEntitlements } from '@/hooks/use-entitlements';
import { fmtDate } from '@/components/billing/plan-detail-parts';
import { creditLines, featureForTerm, monthsLabel, optionFor, termOptions } from '@/lib/plan-terms';

type CheckoutPhase =
  | 'loading'
  | 'ready'
  | 'creating'
  | 'opening'
  | 'verifying'
  | 'success'
  | 'error';

export default function CheckoutPage() {
  const params = useParams();
  const router = useRouter();
  const { user, isLoading: checkingSignIn } = useAuth();
  const code = decodeURIComponent(String(params?.code ?? ''));
  const pricingHref = usePricingHref();

  const [plan, setPlan] = useState<Plan | null>(null);
  const [phase, setPhase] = useState<CheckoutPhase>('loading');
  const [error, setError] = useState<string | null>(null);
  // The coupon is tagged with the amount it was validated against — an
  // in-flight validation resolving AFTER the quantity or the length changed
  // would otherwise re-apply a discount computed for the old amount.
  const [coupon, setCoupon] = useState<(ValidatedCouponDTO & { forPaise: number }) | null>(null);
  const [quantity, setQuantity] = useState(1);
  // One month or several (`?months=3`), for a plan sold for both. In the
  // address, so signing in or a reload comes back to the length picked
  const [months, setMonths] = useUrlNumber('months', 1);
  const { snapshot } = useEntitlements();
  // "Get a GST invoice" (23 Nov 2026): a saved address with the company's
  // GSTIN, so the invoice (and a subscription's renewal invoices) carry it
  // and the business can claim input tax credit
  const [wantsGstInvoice, setWantsGstInvoice] = useState(false);
  const [gstAddressId, setGstAddressId] = useState<string | null>(null);
  const canAskGstInvoice = user?.role === 'EMPLOYER';
  const gstBillingAddressId = canAskGstInvoice && wantsGstInvoice ? gstAddressId : null;

  // Hoisted above startCheckout (which closes over it) so the gate can
  // never be read before initialization.
  const canMultiQty = !!plan && isMultiQuantityPlan(plan.code) && plan.billingCycle === 'ONE_TIME';

  const options = plan ? termOptions(plan) : [];
  const picked = plan ? optionFor(plan, months) : null;
  const total = (picked?.pricePaise ?? 0) * (canMultiQty ? quantity : 1);

  // A coupon only counts if it was validated for the current amount.
  const activeCoupon = coupon && coupon.forPaise === total ? coupon : null;

  // Changing quantity changes the order amount, so any coupon validated
  // against the old amount must be re-applied.
  function changeQuantity(next: number) {
    setQuantity(Math.min(MAX_PLAN_PURCHASE_QUANTITY, Math.max(1, next)));
    setCoupon(null);
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // An accepted enterprise offer's plan is hidden from the public lookup:
        // its own route reads it for the quote's company (23 Nov 2026; checkout
        // showed "Plan not found" before)
        // An offer past its date says so (27 Nov 2026), not "Plan not found"
        let offerEnded: string | null = null;
        const p =
          (await planService.getByCode(code).catch(() => null)) ??
          (await quoteService.getOfferPlan(code).catch((err: unknown) => {
            const e = err as Partial<ApiError> | undefined;
            if (e?.code === 'OFFER_EXPIRED' || e?.statusCode === 410) {
              offerEnded = e.message ?? 'This offer has ended.';
            }
            return null;
          }));
        if (!active) return;
        if (!p) {
          setError(offerEnded ?? 'Plan not found');
          setPhase('error');
          return;
        }
        if (p.requiresQuote) {
          // Assisted Hiring has its own quote form (27 Nov 2026)
          router.replace(
            p.category === 'EMPLOYER_ASSISTED_HIRING'
              ? '/billing/quote/assisted-hiring'
              : '/billing/quote',
          );
          return;
        }
        setPlan(p);
        setPhase('ready');
      } catch (err) {
        const apiErr = err as unknown as ApiError;
        setError(apiErr?.message ?? 'Failed to load plan');
        setPhase('error');
      }
    })();
    return () => {
      active = false;
    };
  }, [code, router]);

  // Conversion tracking: the checkout page shown for this plan, at the price of
  // the length it opened on. Only to someone signed in: the page sends the rest
  // to sign in, and the robots that open its address were most of the checkouts
  // counted (39 of 55 to 23 Dec 2026)
  const shownFor = useRef('');
  const signedIn = Boolean(user) && !checkingSignIn;
  useEffect(() => {
    if (!plan || !signedIn || shownFor.current === plan.code) return;
    shownFor.current = plan.code;
    trackFunnelStep('checkout', 'checkout', { props: { plan: plan.code } });
    const opened = new URLSearchParams(window.location.search).get('months');
    const valueInr = optionFor(plan, Number(opened)).pricePaise / 100;
    analytics.track(
      { name: 'begin_checkout', props: { planCode: plan.code, valueInr } },
      {
        subject: plan.code,
        value: valueInr,
        currency: 'INR',
        items: [{ id: plan.code, name: plan.name, price: valueInr, quantity: 1 }],
      },
    );
  }, [plan, signedIn]);

  async function startCheckout() {
    if (!plan || !user) return;
    setError(null);
    if (canAskGstInvoice && wantsGstInvoice && !gstAddressId) {
      setError('Add your GST details for the invoice, or untick "Get a GST invoice".');
      return;
    }
    setPhase('creating');

    // Subscription plans (Vendor Connect, etc.) use Razorpay's hosted
    // subscription page — we create the subscription and redirect. The same
    // test as the API's (a 15-day CUSTOM cycle counts since 22 Nov 2026).
    if (isRecurringPlan(plan)) {
      try {
        const subResponse = await subscriptionService.create({
          planCode: plan.code,
          notifyEmail: user.email,
          metadata: { source: 'web_checkout' },
          billingAddressId: gstBillingAddressId,
        });
        if (subResponse.razorpay.shortUrl) {
          // Off to Razorpay's subscription page; the payment is counted by the
          // API when Razorpay confirms it (subscription.charged)
          trackFunnelStep('checkout', 'payment', {
            props: { plan: plan.code, subscription: true },
          });
          window.location.assign(subResponse.razorpay.shortUrl);
          return;
        }
        // Fallback — redirect to subscription detail (mandate auth in-app)
        router.replace(`/billing/subscriptions/${subResponse.subscription.id}`);
        return;
      } catch (err) {
        const apiErr = err as unknown as ApiError;
        setError(apiErr?.message ?? 'Failed to create subscription');
        setPhase('error');
        return;
      }
    }

    let response;
    try {
      response = await orderService.create({
        planCode: plan.code,
        quantity: canMultiQty ? quantity : undefined,
        months: picked && picked.months > 1 ? picked.months : undefined,
        buyerEmail: user.email,
        buyerStateCode: undefined, // backend will fall back to default state
        // With a GSTIN: the invoice carries it, taxed in its state
        billingAddressId: gstBillingAddressId,
        couponCode: activeCoupon?.code,
        notes: { source: 'web_checkout' },
      });
    } catch (err) {
      const apiErr = err as unknown as ApiError;
      setError(apiErr?.message ?? 'Failed to create order');
      setPhase('error');
      return;
    }

    setPhase('opening');
    trackFunnelStep('checkout', 'payment', { props: { plan: plan.code } });
    let success;
    try {
      // Prefill contact so Razorpay skips its own "verify mobile" step.
      // When the number is already verified on our side we ALSO mark it
      // readonly so Razorpay won't ask the user to confirm/edit it. If
      // we don't have a number, fall through to Razorpay's default
      // contact collection.
      const prefillContact = user.mobileNumber ?? undefined;
      success = await openRazorpayCheckout({
        key: response.razorpay.keyId,
        amount: response.razorpay.amount,
        currency: response.razorpay.currency,
        name: 'Hire Adda',
        description:
          `${plan.name}${picked && picked.months > 1 ? `, ${monthsLabel(picked.months)}` : ''} — ${plan.shortDescription ?? ''}`.trim(),
        order_id: response.razorpay.orderId,
        prefill: {
          name: [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || undefined,
          email: user.email,
          contact: prefillContact,
        },
        readonly: prefillContact && user.isMobileVerified ? { contact: true } : undefined,
        theme: { color: '#1E5CAF' },
        notes: { receipt: response.order.receiptNumber },
        retry: { enabled: true, max_count: 2 },
        remember_customer: true,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'CHECKOUT_DISMISSED') {
        // Closed the payment window: the funnel shows where they stopped
        formFailed('checkout', 'PAYMENT_DISMISSED', { plan: plan.code });
        setPhase('ready');
        return;
      }
      const fail = err as RazorpayCheckoutFailure;
      formFailed('checkout', 'PAYMENT_FAILED', { plan: plan.code });
      setError(fail?.error?.description ?? 'Payment failed. Please try again.');
      setPhase('error');
      return;
    }

    setPhase('verifying');
    try {
      const result = await orderService.verify(response.order.id, {
        razorpay_order_id: success.razorpay_order_id,
        razorpay_payment_id: success.razorpay_payment_id,
        razorpay_signature: success.razorpay_signature,
      });
      if (result.status === 'PAID') {
        // Conversion: a purchase (the API records it too, same key)
        const paid = response.razorpay.amount / 100;
        trackFunnelStep('checkout', 'success', { props: { plan: plan.code } });
        formSucceeded('checkout', { plan: plan.code });
        analytics.track(
          {
            name: 'purchase',
            props: {
              orderId: response.order.id,
              planCode: plan.code,
              valueInr: paid,
              currency: response.razorpay.currency || 'INR',
              quantity: response.order.quantity ?? 1,
            },
          },
          {
            dedupeKey: `purchase:${response.order.id}`,
            subject: plan.code,
            value: paid,
            currency: response.razorpay.currency || 'INR',
            items: [
              {
                id: plan.code,
                name: plan.name,
                price: paid / Math.max(1, response.order.quantity ?? 1),
                quantity: Math.max(1, response.order.quantity ?? 1),
              },
            ],
            userData: { email: user.email, phone: user.mobileNumber },
          },
        );
        setPhase('success');
        router.replace(`/billing/orders/${response.order.id}?from=checkout`);
        return;
      }
      setError(`Payment verification returned status ${result.status}`);
      setPhase('error');
    } catch (err) {
      const apiErr = err as unknown as ApiError;
      setError(apiErr?.message ?? 'Payment verification failed');
      setPhase('error');
    }
  }

  if (phase === 'loading') {
    return (
      <DashboardLayout>
        <div className="flex min-h-[60dvh] items-center justify-center">
          <Spinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }

  if (!plan || !picked) {
    return (
      <DashboardLayout>
        <div className="space-y-6">
          <PageHeader title="Plan unavailable" />
          <Card padding="lg">
            <p className="text-[var(--text-muted)]">{error ?? 'Plan not found.'}</p>
            <Link href={pricingHref} className="text-primary mt-6 inline-flex items-center gap-2">
              <ArrowLeft className="h-4 w-4" /> Back to pricing
            </Link>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  // Category accent shared with the pricing plan cards. Plain lookup (not a
  // hook), so it is safe below the early returns above.
  // Tier-aware so the checkout band matches the exact rung the buyer picked
  // on the pricing page, rather than the generic category treatment.
  const planTier = getPlanTier(plan);
  const planVisual = getPlanTierVisual(plan.category, planTier).theme;
  // GST added on top (a custom enterprise offer priced "+ GST", 23 Nov 2026):
  // charged on the price after any coupon, as the API's pricing does
  const gstOnTop = plan.gstInclusive === false;
  const afterCoupon = Math.max(0, total - (activeCoupon?.discountPaise ?? 0));
  const gstAddedPaise = gstOnTop ? Math.round((afterCoupon * plan.gstRatePercent) / 100) : 0;
  const payablePaise = afterCoupon + gstAddedPaise;
  // "Auto-renews every 15 days" etc.; null for a one-time plan
  const renewal = renewalLabel(plan);
  const hasTerms = options.length > 1;
  const features = plan.features.map((f) => featureForTerm(f, picked.months));
  // Candidate Premium bought again while it runs: the new days follow the
  // running ones (backend services/plan-days.ts)
  const runsUntil =
    plan.category === 'CANDIDATE_PREMIUM'
      ? (snapshot?.entitlements ?? [])
          .filter((e) => e.status === 'ACTIVE' && e.planCode === plan.code)
          .map((e) => new Date(e.validUntil).getTime())
          .sort((a, b) => b - a)[0]
      : undefined;
  const inProgress =
    phase === 'creating' || phase === 'opening' || phase === 'verifying' || phase === 'success';

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <PageHeader
          back={{ href: pricingHref, label: 'Back to pricing' }}
          title="Checkout"
          description="Secure payment via Razorpay — UPI, cards, netbanking, wallets, EMI."
        />

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
          {/* Plan summary — same shell as <Card variant="default" padding="lg">
              plus the shared category illustration band + accent, so buying a
              plan in the dashboard looks like the pricing page it came from.
              `Card` itself is untouched (it has no padding="none"). */}
          <div className="group relative min-w-0 self-start overflow-hidden rounded-xl border border-[var(--border)] bg-white transition-all duration-300 hover:shadow-lg">
            <span
              aria-hidden="true"
              className={`absolute inset-x-0 top-0 z-10 h-1 origin-left scale-x-0 transition-transform duration-300 group-hover:scale-x-100 ${planVisual.bar}`}
            />
            <PlanVisualBand category={plan.category} size="md" tier={planTier} />
            <div className="px-5 pt-5 pb-6 sm:px-8 sm:pb-8">
              <h2 className="text-lg font-semibold break-words text-[var(--text)]">{plan.name}</h2>
              {plan.shortDescription && (
                <p className="mt-1 text-sm text-[var(--text-muted)]">{plan.shortDescription}</p>
              )}
              {plan.category === 'CANDIDATE_PREMIUM' ? (
                // Candidate Premium: its features as the four things it does
                <PremiumFeatureGroups className="mt-5" features={features} />
              ) : lineOfCategory(plan.category) ? (
                // A job or CV plan (20 Nov 2026): its features as what they do for hiring
                <EmployerFeatureGroups className="mt-5" features={plan.features} />
              ) : (
                <ul className="mt-4 space-y-2 text-sm">
                  {plan.features
                    .filter((f) => f.included)
                    .sort((a, b) => a.displayOrder - b.displayOrder)
                    .map((f) => (
                      <li key={f.key} className="flex items-start gap-2">
                        <CheckCircle2
                          className={`mt-0.5 h-4 w-4 flex-none ${planVisual.text}`}
                          aria-hidden="true"
                        />
                        <span className="text-[var(--text)]">
                          {f.label}
                          <BadgeFeatureNote featureKey={f.key} />
                        </span>
                      </li>
                    ))}
                </ul>
              )}
            </div>
          </div>

          <Card padding="lg" className="self-start">
            <h2 className="mb-4 text-base font-semibold text-[var(--text)]">Order summary</h2>
            {/* Order-summary line items: the LABEL stays muted so it
                reads as a column header, but the VALUE bumps to
                `text-[var(--text)]` so the price the user is being
                asked to pay is the most legible thing on the row. */}
            {hasTerms && (
              <div className="mb-4">
                <TermPicker
                  options={options}
                  months={picked.months}
                  onChange={(next) => {
                    setMonths(next);
                    // Validated against the other amount
                    setCoupon(null);
                  }}
                  planName={plan.name}
                  currency={plan.currency}
                  disabled={inProgress}
                />
                <p className="mt-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {[
                    picked.days ? `${picked.days} days of Premium` : null,
                    ...creditLines(plan, picked.months),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {runsUntil && picked.days ? (
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                    Your Premium runs to {fmtDate(new Date(runsUntil).toISOString())}. These days
                    start after it, to{' '}
                    <strong className="font-semibold text-[var(--text)]">
                      {fmtDate(new Date(runsUntil + picked.days * 86_400_000).toISOString())}
                    </strong>
                    .
                  </p>
                ) : null}
              </div>
            )}
            {canMultiQty && (
              <>
                <div className="mb-3 flex items-center justify-between text-sm">
                  <span className="text-[var(--text-secondary)]">Quantity</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => changeQuantity(quantity - 1)}
                      disabled={quantity <= 1 || inProgress}
                      aria-label="Decrease quantity"
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-secondary)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-8 text-center font-semibold text-[var(--text)]">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => changeQuantity(quantity + 1)}
                      disabled={quantity >= MAX_PLAN_PURCHASE_QUANTITY || inProgress}
                      aria-label="Increase quantity"
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-secondary)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="mb-3 text-xs text-[var(--text-muted)]">
                  Each unit adds the plan&apos;s full credits (
                  {formatPaise(plan.basePricePaise, plan.currency)} per unit, max{' '}
                  {MAX_PLAN_PURCHASE_QUANTITY} per order). You can always buy more later.
                </p>
              </>
            )}
            {picked.savingPaise > 0 && (
              // What the longer option saves, before the amount it is charged at
              <>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="text-[var(--text-secondary)]">
                    {picked.months} × {formatPaise(plan.basePricePaise, plan.currency)}
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {formatPaise(picked.monthByMonthPaise, plan.currency)}
                  </span>
                </div>
                <div className="mb-1 flex items-center justify-between text-sm font-medium text-green-700">
                  <span>
                    {monthsLabel(picked.months)} saving ({picked.savingPercent}%)
                  </span>
                  <span>- {formatPaise(picked.savingPaise, plan.currency)}</span>
                </div>
              </>
            )}
            <div className="flex items-center justify-between text-sm">
              <span className="text-[var(--text-secondary)]">
                Subtotal{canMultiQty && quantity > 1 ? ` (×${quantity})` : ''}
              </span>
              <span className="font-medium text-[var(--text)]">
                {formatPaise(total, plan.currency)}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">
                GST {plan.gstRatePercent}% {gstOnTop ? '' : '(inclusive)'}
              </span>
              <span className="text-[var(--text-secondary)]">
                {gstOnTop ? `+ ${formatPaise(gstAddedPaise, plan.currency)}` : 'included'}
              </span>
            </div>
            {activeCoupon && (
              <div className="mt-1 flex items-center justify-between text-sm text-green-700">
                <span>Coupon {activeCoupon.code}</span>
                <span>- {formatPaise(activeCoupon.discountPaise, plan.currency)}</span>
              </div>
            )}
            {/* Coupons apply to one-time orders. A subscription is charged by
                Razorpay at the plan price, so it doesn't offer one. */}
            {plan.billingCycle === 'ONE_TIME' && (
              <div className="mt-4">
                <CouponInput
                  planCode={plan.code}
                  orderAmountPaise={total}
                  currency={plan.currency}
                  applied={activeCoupon}
                  onApply={(c) => setCoupon({ ...c, forPaise: total })}
                  onRemove={() => setCoupon(null)}
                  disabled={inProgress}
                />
              </div>
            )}
            <div className="mt-4 flex items-center justify-between border-t border-[var(--border)] pt-3">
              <span className="text-sm font-semibold text-[var(--text)]">Total payable</span>
              <span className="text-2xl font-bold text-[var(--text)]">
                {formatPaise(payablePaise, plan.currency)}
              </span>
            </div>
            {renewal && (
              // A subscription: when it charges again, and that it can stop
              <p className="mt-2 flex items-start gap-2 text-xs text-[var(--text-secondary)]">
                <RefreshCw className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden="true" />
                <span>
                  {renewal} at {formatPaise(plan.basePricePaise, plan.currency)}. Cancel any time in
                  Billing; the plan runs to the end of the cycle you paid for.
                </span>
              </p>
            )}
            {plan.category === 'VENDOR_CONNECT' && (
              // Connects need both (vendor.service connectEmployer); buying first is fine
              <p className="mt-2 flex items-start gap-2 text-xs text-[var(--text-secondary)]">
                <BadgeCheck className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden="true" />
                <span>
                  To connect with employers you&apos;ll need a verified company and a vendor
                  profile. You can set both up after you subscribe.
                </span>
              </p>
            )}

            {canAskGstInvoice && (
              <div className="mt-4 rounded-lg border border-[var(--border)] p-3">
                <Checkbox
                  label="Get a GST invoice"
                  description="Your GSTIN on the invoice, so your business can claim input tax credit."
                  checked={wantsGstInvoice}
                  onChange={(e) => setWantsGstInvoice(e.target.checked)}
                  disabled={inProgress}
                />
                {wantsGstInvoice && (
                  <div className="mt-3">
                    <GstInvoiceDetails
                      value={gstAddressId}
                      onChange={setGstAddressId}
                      disabled={inProgress}
                    />
                    {renewal && (
                      <p className="mt-2 text-xs text-[var(--text-muted)]">
                        Every renewal&apos;s invoice carries these details too.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            <Button
              variant="primary"
              className="mt-6 w-full"
              onClick={() => void startCheckout()}
              isLoading={inProgress}
              disabled={inProgress}
            >
              {phase === 'creating' && 'Creating order...'}
              {phase === 'opening' && 'Opening payment...'}
              {phase === 'verifying' && 'Verifying...'}
              {phase === 'success' && 'Success'}
              {(phase === 'ready' || phase === 'error') && (
                <span className="inline-flex items-center gap-2">
                  <Lock className="h-4 w-4" /> Pay securely
                </span>
              )}
            </Button>

            {error && (
              <p className="text-error mt-3 text-sm" role="alert">
                {error}
              </p>
            )}

            <ul className="mt-6 space-y-2 text-xs text-[var(--text-muted)]">
              <li className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 flex-none" /> 256-bit TLS · PCI-DSS via
                Razorpay
              </li>
              <li className="flex items-start gap-2">
                <ReceiptText className="mt-0.5 h-4 w-4 flex-none" /> GST tax invoice generated
                automatically
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none" /> 2-day refund window — see
                <Link href="/refund-policy" className="text-primary ml-1 underline">
                  policy
                </Link>
              </li>
            </ul>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}
