import type { Metadata } from 'next';
import PublicLayout from '@/components/layout/PublicLayout';
import PricingSections, {
  CANDIDATE_PRICING_SECTIONS,
  coveredPlanCategories,
} from '@/components/billing/PricingSections';
// PricingFAQ is hidden on this page (duplicated the accordion FAQ below) —
// restore together with its usage further down.
// import PricingFAQ from '@/components/billing/PricingFAQ';
import AuthSupportFooter from '@/components/support/AuthSupportFooter';
import PageFaqSection from '@/components/support/PageFaqSection';
import JsonLd from '@/components/seo/JsonLd';
import { fetchPublicPlans } from '@/lib/pricing.server';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { breadcrumbSchema, collectionPageSchema, graph, productSchema } from '@/lib/json-ld';
import { GraduationCap } from 'lucide-react';
import FunnelStepMarker from '@/components/analytics/FunnelStepMarker';
import CandidatePremiumShowcase from '@/components/billing/candidate-premium/CandidatePremiumShowcase';
import PremiumComparison from '@/components/billing/candidate-premium/PremiumComparison';
import { PREMIUM_COMPARISON_ID } from '@/components/billing/candidate-premium/catalog';
import { monthsParam } from '@/lib/plan-terms';
import { planOffers } from '@/lib/plan-offers';

const PAGE_DESCRIPTION =
  'Hire Adda Candidate Premium: a Match Coach on every job, instant alerts for strong matches, top visibility, a Verified Badge, Profile Boost, the Premium Resume Builder and a direct line to recruiters.';

export const metadata: Metadata = buildMetadata({
  title: 'Candidate Premium — Match Coach, Instant Alerts & Top Visibility',
  description: PAGE_DESCRIPTION,
  url: '/pricing/candidate',
});

export const revalidate = 300;

export default async function CandidatePricingPage({
  searchParams,
}: {
  searchParams?: Promise<{ upgrade?: string; months?: string }>;
}) {
  const plans = await fetchPublicPlans();
  const params = (await searchParams) ?? {};
  const upgradeMode = params.upgrade === '1';

  // Uses the shared helper so any future merged category is picked up too.
  const candidateCategories = coveredPlanCategories(CANDIDATE_PRICING_SECTIONS);
  const candidatePlans = plans.filter((p) => candidateCategories.has(p.category));

  // JSON-LD (13 Nov 2026): the page, its breadcrumb and a Product with its
  // Offer for each candidate plan it shows, as /pricing and the plan pages
  // carry. ACTIVE plans only, as on /pricing.
  const listedPlans = candidatePlans.filter((p) => p.status === 'ACTIVE');
  const candidatePricingJsonLd = graph(
    collectionPageSchema({
      url: '/pricing/candidate',
      name: 'Candidate Premium — Hire Adda',
      description: PAGE_DESCRIPTION,
      numberOfItems: listedPlans.length,
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: 'Pricing', url: '/pricing' },
      { name: 'Candidate', url: '/pricing/candidate' },
    ]),
    ...listedPlans.map((p) =>
      productSchema({
        url: `/pricing/${p.slug}`,
        name: p.name,
        description:
          p.shortDescription ?? `${p.name} — ${p.category} subscription plan from Hire Adda.`,
        category: p.category,
        sku: p.code,
        offers: planOffers(p),
      }),
    ),
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-pricing-candidate" data={candidatePricingJsonLd} />
      {/* Conversion tracking: the checkout funnel's first step */}
      <FunnelStepMarker funnel="checkout" step="plans" index={0} />
      <div className="bg-[var(--bg)]">
        {/* Hero */}
        <section className="under-public-header bg-gradient-to-b from-[var(--bg-secondary)] to-[var(--bg)] px-4 py-16 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-4xl text-center">
            <span className="bg-primary-light text-primary inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
              <GraduationCap className="h-3.5 w-3.5" />
              For candidates
            </span>
            <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-[var(--text)] sm:text-5xl">
              Stand out and get hired faster
            </h1>
            <p className="mt-5 text-lg text-[var(--text-muted)]">
              Premium shows you exactly how you fit every job and what would make you fit better,
              tells you first about the jobs that fit you best, and puts you at the top when
              recruiters search — for the price of two coffees a month.
            </p>
            <p className="mt-3 text-sm text-[var(--text-muted)]">
              All prices include 18% GST · Pay via UPI, cards, netbanking, wallets or EMI
            </p>
          </div>
        </section>

        <PricingSections
          plans={candidatePlans}
          sections={CANDIDATE_PRICING_SECTIONS}
          upgradeMode={upgradeMode}
          // Free and Premium side by side, further down (PremiumComparison)
          comparisonLinks={{ CANDIDATE_PREMIUM: `#${PREMIUM_COMPARISON_ID}` }}
          initialMonths={monthsParam(params.months)}
        />

        {candidatePlans.length === 0 && (
          <section className="px-4 py-24 text-center sm:px-6 lg:px-8">
            <p className="text-[var(--text-muted)]">
              Plans are loading. If this persists, please refresh the page.
            </p>
          </section>
        )}

        {/* Everything Premium does, each a card to land on (#premium-coach …),
            then the free plan beside it (#free-vs-premium) */}
        <CandidatePremiumShowcase mode="buy" id="premium-features" />
        <PremiumComparison />

        <PageFaqSection
          pageContext="pricing-candidate"
          audience="candidate"
          heading="Candidate Premium FAQ"
          subheading="What you get, for one month or three, how billing works, and how to get help."
          jsonLdId="jsonld-faq-pricing-candidate"
        />

        {/* PricingFAQ (the static, non-accordion Q&A grid) is HIDDEN here —
            it duplicated the PageFaqSection accordion directly above, and
            PageFaqSection's own docs warn that running both also emits
            duplicate FAQPage JSON-LD. Restore by uncommenting this and its
            import if the accordion is ever removed.
        <PricingFAQ />
        */}

        <section className="bg-white px-4 pb-16 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-3xl">
            <AuthSupportFooter
              pageContext="pricing-candidate"
              audience="candidate"
              defaultCategory="BILLING"
            />
          </div>
        </section>
      </div>
    </PublicLayout>
  );
}
