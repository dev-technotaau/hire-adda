import { notFound } from 'next/navigation';
import Link from 'next/link';
import type { Metadata } from 'next';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import AuthSupportFooter from '@/components/support/AuthSupportFooter';
import PageFaqSection from '@/components/support/PageFaqSection';
import JsonLd from '@/components/seo/JsonLd';
import { breadcrumbSchema, graph, productSchema, webPageSchema } from '@/lib/json-ld';
import { PLAN_CATEGORY_LABELS, type Plan, formatPaise } from '@/types/billing';
import PlanVisualBand from '@/components/billing/plan-visuals';
import { getPlanTier, getPlanTierVisual } from '@/components/billing/plan-theme';
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import type { FaqAudience } from '@/data/faqs';
import { PLANS_TAG } from '@/lib/cache-tags';
import BadgeFeatureNote from '@/components/billing/BadgeFeatureNote';
import FunnelStepMarker from '@/components/analytics/FunnelStepMarker';
import CandidatePremiumShowcase from '@/components/billing/candidate-premium/CandidatePremiumShowcase';
import PremiumComparison from '@/components/billing/candidate-premium/PremiumComparison';
import PremiumFeatureGroups from '@/components/billing/candidate-premium/PremiumFeatureGroups';
import EmployerPremiumShowcase from '@/components/billing/employer-premium/EmployerPremiumShowcase';
import EmployerPlanComparison from '@/components/billing/employer-premium/EmployerPlanComparison';
import EmployerFeatureGroups from '@/components/billing/employer-premium/EmployerFeatureGroups';
import { lineOfCategory } from '@/components/billing/employer-premium/catalog';
import { serverRenderHeaders } from '@/lib/server-api';
import PlanTermBuy from '@/components/billing/plan-terms/PlanTermBuy';
import { planOffers } from '@/lib/plan-offers';
import { priceFor, termOptions } from '@/lib/plan-terms';

export const revalidate = 300;

/**
 * The plan, or null when the API says it doesn't exist (a 404); any other
 * failure throws (an error page, not "not found" for a plan on sale). The tag
 * drops it from every pod's cache the moment a plan is edited
 * (cache-handler.cjs).
 */
async function fetchPlanBySlug(slug: string): Promise<Plan | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const res = await fetch(`${apiBase}/plans/slug/${encodeURIComponent(slug)}`, {
    headers: serverRenderHeaders(),
    next: { revalidate: 300, tags: [PLANS_TAG] },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Plan "${slug}": the API answered ${res.status}`);
  const body = await res.json();
  return (body?.data as Plan) ?? null;
}

/** "₹199 for 30 days", or "₹199 for 30 days or ₹499 for 3 months" */
const priceInWords = (plan: Plan): string =>
  plan.validityDays
    ? termOptions(plan)
        .map((option) => priceFor(option, plan.currency))
        .join(' or ')
    : formatPaise(plan.basePricePaise);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const plan = await fetchPlanBySlug(slug);
  if (!plan) {
    return buildMetadata({ title: 'Plan not found', url: `/pricing/${slug}` });
  }
  return buildMetadata({
    title: `${plan.name} — Plan Details`,
    description:
      plan.shortDescription ||
      (plan.requiresQuote
        ? `Get the ${plan.name} plan from Hire Adda, priced to your requirement.`
        : `Get the ${plan.name} plan from Hire Adda. ${priceInWords(plan)}.`),
    url: `/pricing/${slug}`,
  });
}

export default async function PlanDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const plan = await fetchPlanBySlug(slug);
  if (!plan) notFound();

  const categoryLabel = PLAN_CATEGORY_LABELS[plan.category] ?? plan.category;
  // Category accent + illustration, shared with the pricing plan cards.
  const planTier = getPlanTier(plan);
  const planVisual = getPlanTierVisual(plan.category, planTier).theme;

  // Derive support audience from plan category — employer-side categories
  // surface the dedicated employer helpline; candidate / Vendor Connect
  // (the vendor add-on for employers) get the generic support channel.
  const isCandidatePremium = plan.category === 'CANDIDATE_PREMIUM';
  const soldForMonths = !plan.requiresQuote && termOptions(plan).length > 1;
  // A job or CV plan (20 Nov 2026): its features as what they do for hiring
  const employerLine = lineOfCategory(plan.category);
  const audience: FaqAudience =
    plan.category === 'CANDIDATE_PREMIUM'
      ? 'candidate'
      : plan.category === 'VENDOR_CONNECT'
        ? 'vendor'
        : 'employer';

  // JSON-LD: WebPage + Breadcrumb + Product schema with full Offer.
  // Powers the price-rich SERP card + Google Shopping-style preview.
  const planUrl = `/pricing/${plan.slug}`;
  const planJsonLd = graph(
    webPageSchema({
      url: planUrl,
      name: `${plan.name} — Hire Adda`,
      description:
        plan.shortDescription ??
        (plan.requiresQuote
          ? `${plan.name} plan from Hire Adda, priced to your requirement.`
          : `${plan.name} plan from Hire Adda — ${priceInWords(plan)}.`),
      speakableCssSelectors: ['h1', '[data-speakable]'],
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Pricing', url: '/pricing' },
      { name: plan.name, url: planUrl },
    ]),
    // A quote-priced plan has no price to offer (27 Nov 2026: its list price
    // went out as the Offer, a price nobody pays)
    ...(plan.requiresQuote
      ? []
      : [
          productSchema({
            url: planUrl,
            name: plan.name,
            description:
              plan.shortDescription ??
              `${plan.name} — ${categoryLabel} subscription plan from Hire Adda.`,
            category: plan.category,
            sku: plan.code,
            offers: planOffers(plan),
          }),
        ]),
  );

  return (
    <PublicLayout>
      {/* Conversion tracking: the checkout funnel's first step */}
      <FunnelStepMarker funnel="checkout" step="plans" index={0} />
      <JsonLd id="jsonld-pricing-plan" data={planJsonLd} />
      <div className="under-public-header mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <Link
          href="/pricing"
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text)]"
        >
          ← Back to all plans
        </Link>

        {/* Plan hero — carries the same category illustration + accent
            treatment as the pricing plan cards so the detail page reads as
            part of the same system. Content/logic below is unchanged. */}
        <div className="group relative overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm transition-all duration-300 hover:shadow-xl">
          <span
            aria-hidden="true"
            className={`absolute inset-x-0 top-0 z-10 h-1 origin-left scale-x-0 transition-transform duration-300 group-hover:scale-x-100 ${planVisual.bar}`}
          />
          <PlanVisualBand category={plan.category} size="lg" tier={planTier} />
          <div className="px-8 pt-6 pb-8 sm:px-10 sm:pb-10">
            <span
              className={`inline-block rounded-full px-3 py-1 text-xs font-semibold tracking-wide uppercase ${planVisual.soft} ${planVisual.text}`}
            >
              {categoryLabel}
            </span>
            <h1 className="mt-4 text-3xl font-bold text-[var(--text)] sm:text-4xl">{plan.name}</h1>
            {plan.shortDescription ? (
              <p className="mt-3 text-base leading-relaxed text-[var(--text-secondary)]">
                {plan.shortDescription}
              </p>
            ) : null}

            {soldForMonths ? (
              // One plan for one month or several: the price follows the length
              <PlanTermBuy plan={plan} />
            ) : (
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-baseline sm:gap-4">
                <span className="text-4xl font-extrabold text-[var(--text)] sm:text-5xl">
                  {plan.requiresQuote ? 'Custom pricing' : formatPaise(plan.basePricePaise)}
                </span>
                {plan.validityDays && !plan.requiresQuote ? (
                  <span className="text-base text-[var(--text-secondary)]">
                    / {plan.validityDays} days
                  </span>
                ) : null}
                {plan.gstInclusive ? (
                  <span className="ml-auto inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                    <ShieldCheck size={14} /> GST inclusive
                  </span>
                ) : null}
              </div>
            )}

            {soldForMonths ? null : plan.requiresQuote ? (
              <Link
                href={
                  plan.category === 'EMPLOYER_ASSISTED_HIRING'
                    ? '/billing/quote/assisted-hiring'
                    : '/billing/quote'
                }
                className="mt-8 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-6 py-3 text-base font-semibold text-white transition hover:bg-blue-700"
              >
                {plan.category === 'EMPLOYER_ASSISTED_HIRING'
                  ? 'Get an Assisted Hiring Quote'
                  : 'Request a Custom Quote'}
                <ArrowRight size={18} />
              </Link>
            ) : (
              <Link
                href={`/billing/checkout/${encodeURIComponent(plan.code)}`}
                className="mt-8 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-6 py-3 text-base font-semibold text-white transition hover:bg-blue-700"
              >
                Subscribe Now
                <ArrowRight size={18} />
              </Link>
            )}
          </div>
        </div>

        {isCandidatePremium && plan.features?.length ? (
          // Candidate Premium: its fifteen features as the four things it does
          <section className="mt-12">
            <h2 className="text-xl font-semibold text-[var(--text)]">What&apos;s included</h2>
            <PremiumFeatureGroups className="mt-5" features={plan.features} showDescriptions />
          </section>
        ) : employerLine && plan.features?.length ? (
          // A job or CV plan: its features as what they do for hiring
          <section className="mt-12">
            <h2 className="text-xl font-semibold text-[var(--text)]">What&apos;s included</h2>
            <EmployerFeatureGroups className="mt-5" features={plan.features} showDescriptions />
          </section>
        ) : plan.features && plan.features.length > 0 ? (
          <section className="mt-12">
            <h2 className="text-xl font-semibold text-[var(--text)]">What&apos;s included</h2>
            <ul className="mt-4 space-y-3">
              {plan.features
                .filter((f) => f.included)
                .map((f) => (
                  <li key={f.key} className="flex items-start gap-3 text-sm text-[var(--text)]">
                    <CheckCircle2 className="mt-0.5 flex-shrink-0 text-emerald-500" size={18} />
                    <span>
                      <strong>{f.label}</strong>
                      {f.kind === 'COUNTABLE' && f.countableLimit
                        ? ` — up to ${f.countableLimit}`
                        : ''}
                      {f.description ? (
                        <span className="block text-[var(--text-secondary)]">{f.description}</span>
                      ) : null}
                      <BadgeFeatureNote featureKey={f.key} />
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        ) : null}

        {plan.descriptionHtml ? (
          <section
            className="prose prose-sm dark:prose-invert mt-10 max-w-none text-[var(--text)]"
            dangerouslySetInnerHTML={{ __html: plan.descriptionHtml }}
          />
        ) : null}

        <div className="mt-12 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-6 text-sm text-[var(--text-secondary)]">
          <strong className="block text-[var(--text)]">Need help deciding?</strong>
          Talk to our team — we&apos;ll help you pick the right plan for your hiring volume.
          <Link href="/contact" className="ml-1 font-medium text-blue-600 hover:underline">
            Contact us →
          </Link>
        </div>

        <AuthSupportFooter
          pageContext="pricing-detail"
          audience={audience}
          defaultCategory="BILLING"
        />
      </div>

      {/* Candidate Premium: everything it does, and the free plan beside it */}
      {isCandidatePremium && (
        <>
          <CandidatePremiumShowcase mode="buy" id="premium-features" />
          <PremiumComparison />
        </>
      )}

      {/* A job or CV plan: what its line's plans do for hiring, side by side */}
      {employerLine && (
        <>
          <EmployerPremiumShowcase mode="buy" id="employer-features" line={employerLine} />
          <EmployerPlanComparison line={employerLine} />
        </>
      )}

      <PageFaqSection
        pageContext="pricing-detail"
        audience={audience}
        heading={`${plan.name} — FAQ`}
        subheading="Common questions about this plan, billing, and what's included."
        jsonLdId={`jsonld-faq-pricing-${slug}`}
      />

      {/* Breadcrumbs — bottom placement. Schema already in JsonLd. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-5xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[{ name: 'Pricing', href: '/pricing' }, { name: plan.name }]}
            withSchema={false}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
