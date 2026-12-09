import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CheckCircle2, CircleHelp, Leaf, Mail, Server } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { breadcrumbSchema, graph, webPageSchema } from '@/lib/json-ld';
import {
  CLOUDFLARE_IMPACT_URL,
  NOT_YET,
  PRACTICES,
  PROVIDERS,
  SUSTAINABILITY_CONTACT,
  SUSTAINABILITY_PATH,
  SUSTAINABILITY_REVIEWED,
  SUSTAINABILITY_REVIEWED_LABEL,
} from '@/lib/sustainability';

/**
 * Sustainability (9 Dec 2026): how Hire Adda is hosted and what it does to
 * use less energy, from the same facts as /carbon.txt (lib/sustainability.ts),
 * which names this page as our disclosure. Every claim is one the code or
 * the servers bear out, and what we don't know is said plainly.
 */

const TITLE = 'Sustainability';
const DESCRIPTION =
  'How Hire Adda is hosted, what the site does to send less data and use less energy, and what we have not measured yet.';

export const metadata: Metadata = buildMetadata({
  title: TITLE,
  description: DESCRIPTION,
  url: SUSTAINABILITY_PATH,
});

const sustainabilityJsonLd = graph(
  webPageSchema({
    url: SUSTAINABILITY_PATH,
    name: TITLE,
    description: DESCRIPTION,
    dateModified: SUSTAINABILITY_REVIEWED,
    speakableCssSelectors: ['h1'],
  }),
  breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: TITLE, url: SUSTAINABILITY_PATH },
  ]),
);

function Section({
  id,
  icon: Icon,
  title,
  children,
}: {
  id: string;
  icon: typeof Leaf;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-28">
      <h2 className="flex items-center gap-2 text-xl font-semibold text-[var(--text)] sm:text-2xl">
        <Icon className="h-5 w-5 shrink-0 text-[var(--primary)] sm:h-6 sm:w-6" aria-hidden="true" />
        {title}
      </h2>
      <div className="mt-4 space-y-4 leading-relaxed text-[var(--text-secondary)]">{children}</div>
    </section>
  );
}

function Bullets({
  items,
  icon: Icon = CheckCircle2,
  tone = 'text-success',
}: {
  items: string[];
  icon?: typeof Leaf;
  tone?: string;
}) {
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item} className="flex gap-2.5">
          <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${tone}`} aria-hidden="true" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export default function SustainabilityPage() {
  return (
    <PublicLayout>
      <JsonLd id="jsonld-sustainability" data={sustainabilityJsonLd} />

      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-4xl font-bold tracking-tight text-[var(--text)] sm:text-5xl">
              Sustainability
            </h1>
            <p className="mt-4 text-[var(--text-secondary)]">
              How Hire Adda is hosted, what the site does to send less data and use less energy, and
              what we haven’t measured yet.
            </p>
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              Last checked:{' '}
              <time dateTime={SUSTAINABILITY_REVIEWED} className="font-medium">
                {SUSTAINABILITY_REVIEWED_LABEL}
              </time>
            </p>
          </div>
        </div>
      </section>

      <div className="bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-4xl space-y-14 px-4 sm:px-6 lg:px-8">
          <Section id="hosting" icon={Server} title="Where the site runs">
            <p>
              Hire Adda runs on one server, sized for the work it does, with these providers around
              it:
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {PROVIDERS.map((p) => (
                <div
                  key={p.domain}
                  className="rounded-xl border border-[var(--border)] bg-white p-5"
                >
                  <h3 className="font-semibold text-[var(--text)]">{p.name}</h3>
                  <p className="mt-2 text-sm">{p.what}</p>
                </div>
              ))}
            </div>
            <p className="text-sm">
              Cloudflare publishes its own renewable-energy and emissions reports in its{' '}
              <a
                href={CLOUDFLARE_IMPACT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--primary)] hover:underline"
              >
                impact report
              </a>
              .
            </p>
          </Section>

          <Section id="practices" icon={Leaf} title="What the site does to use less">
            <Bullets items={PRACTICES} />
          </Section>

          <Section id="not-yet" icon={CircleHelp} title="What we don’t know yet">
            <Bullets items={NOT_YET} icon={CircleHelp} tone="text-[var(--text-muted)]" />
            <p>
              When we measure something, it will be here, with how it was measured. Machines can
              read the same facts in our{' '}
              <a href="/carbon.txt" className="text-[var(--primary)] hover:underline">
                carbon.txt
              </a>{' '}
              (carbontxt.org).
            </p>
          </Section>

          <Section id="contact" icon={Mail} title="Questions">
            <p>
              Write to{' '}
              <a
                href={`mailto:${SUSTAINABILITY_CONTACT}`}
                className="font-medium text-[var(--primary)] hover:underline"
              >
                {SUSTAINABILITY_CONTACT}
              </a>
              .
            </p>
          </Section>
        </div>
      </div>

      {/* Breadcrumbs — bottom placement, narrow rail. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Sustainability' }]} withSchema={false} />
        </div>
      </div>
    </PublicLayout>
  );
}
