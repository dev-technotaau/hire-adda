import { CheckCircle2, Clock, PhoneCall, Users } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import HiringEnquiryForm from '@/components/support/HiringEnquiryForm';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { breadcrumbSchema, graph, webPageSchema } from '@/lib/json-ld';
import type { Metadata } from 'next';

/**
 * /hiring-enquiry: employers asking Hire Adda to help them hire. The form
 * goes to the hiring team's own pipeline (super-admin → Hiring Enquiries),
 * not the support queue. Linked from the contact page and employer
 * surfaces only; candidate pages never point here.
 */

export const metadata: Metadata = buildMetadata({
  title: 'Talk to our hiring team',
  description:
    'Hiring for your company? Tell Hire Adda which roles you need to fill and a hiring specialist will call you back with the fastest way to hire.',
  url: '/hiring-enquiry',
});

const pageJsonLd = graph(
  webPageSchema({
    url: '/hiring-enquiry',
    name: 'Talk to our hiring team',
    description:
      'Hiring enquiries for employers: job posting, the resume database, assisted and bulk hiring on Hire Adda.',
    dateModified: '2026-10-25',
    speakableCssSelectors: ['h1'],
  }),
  breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Hiring enquiry', url: '/hiring-enquiry' },
  ]),
);

const POINTS = [
  {
    icon: PhoneCall,
    title: 'A call back, not a sales form',
    text: 'A hiring specialist calls you to understand the roles.',
  },
  {
    icon: Users,
    title: 'The right mix for you',
    text: 'Job posts, the resume database, assisted or bulk hiring.',
  },
  { icon: Clock, title: 'Fast first contact', text: 'We aim to call within a few business hours.' },
];

export default function HiringEnquiryPage() {
  return (
    <PublicLayout>
      <JsonLd id="jsonld-hiring-enquiry" data={pageJsonLd} />
      <section className="bg-primary-50 under-public-header">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
          <div className="grid gap-10 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <h1 className="text-3xl font-bold tracking-tight text-[var(--text)] sm:text-4xl">
                Hiring for your company? <span className="text-primary">Let&apos;s talk.</span>
              </h1>
              <p className="mt-4 text-[var(--text-secondary)]">
                Tell us which roles you need to fill. Our hiring team will come back with the
                fastest way to fill them, whether that&apos;s a job post, the resume database, or
                hiring done for you.
              </p>
              <ul className="mt-8 space-y-5">
                {POINTS.map((p) => (
                  <li key={p.title} className="flex gap-3">
                    <span className="bg-primary-light flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                      <p.icon className="text-primary h-5 w-5" />
                    </span>
                    <span>
                      <span className="block font-semibold text-[var(--text)]">{p.title}</span>
                      <span className="block text-sm text-[var(--text-secondary)]">{p.text}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-8 flex items-start gap-2 text-sm text-[var(--text-muted)]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
                Looking for a job? This form is for employers. Candidates can reach us from the
                contact page.
              </p>
            </div>
            <div className="lg:col-span-3">
              <div className="rounded-xl border border-[var(--border)] bg-white p-6 sm:p-8">
                <h2 className="text-xl font-bold text-[var(--text)]">Tell us what you need</h2>
                <HiringEnquiryForm
                  surface="hiring-enquiry-page"
                  pageContext="hiring-enquiry"
                  className="mt-6"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Hiring enquiry' }]} withSchema={false} />
        </div>
      </div>
    </PublicLayout>
  );
}
