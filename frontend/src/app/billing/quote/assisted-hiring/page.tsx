import type { Metadata } from 'next';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import JsonLd from '@/components/seo/JsonLd';
import { breadcrumbSchema, contactPageSchema, graph } from '@/lib/json-ld';
import AssistedHiringQuoteForm from './AssistedHiringQuoteForm';

/**
 * `/billing/quote/assisted-hiring` — the Assisted Hiring quote (27 Nov 2026;
 * docs/assisted-hiring-quotes/PLAN.md).
 *
 * Assisted Hiring is priced per employer: they describe the roles they are
 * hiring for (vacancies, level, CTC band and the rest), and Hire Adda sends a
 * custom offer. Public, for guests and signed-in employers alike, as the CV
 * Enterprise quote at `/billing/quote` (the robots allow lists take
 * `/billing/quote`, which covers this page).
 */

export const metadata: Metadata = buildMetadata({
  title: 'Assisted Hiring Quote — Tell Us the Roles You Are Hiring For',
  description:
    'Get a custom Assisted Hiring quote from Hire Adda: tell us your roles, vacancies and levels, and our specialists source and screen matched candidates for each, delivered on Hire Adda. Response within 24 hours.',
  keywords: [
    'assisted hiring quote',
    'recruitment service india',
    'hire adda assisted hiring',
    'bulk hiring service',
    'candidate sourcing service',
    'recruitment agency alternative',
    'hiring help for employers',
  ],
  url: '/billing/quote/assisted-hiring',
});

export default function AssistedHiringQuotePage() {
  const breadcrumb = breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Pricing', url: '/pricing' },
    { name: 'Assisted Hiring Quote', url: '/billing/quote/assisted-hiring' },
  ]);
  const jsonLd = graph(
    contactPageSchema({
      url: '/billing/quote/assisted-hiring',
      name: 'Assisted Hiring Quote | Hire Adda',
      description:
        'Tell Hire Adda the roles you are hiring for and get a custom Assisted Hiring offer: matched, screened candidates for every role, delivered on Hire Adda.',
      breadcrumb,
      speakableCssSelectors: ['h1'],
    }),
    breadcrumb,
  );

  return (
    <>
      <JsonLd id="jsonld-billing-quote-assisted-hiring" data={jsonLd} />
      <AssistedHiringQuoteForm />
    </>
  );
}
