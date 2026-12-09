import type { Metadata } from 'next';
import Link from 'next/link';
import { Bot, KeyRound, Rss, Webhook } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { graph, webPageSchema } from '@/lib/json-ld';

/**
 * /developers — the ways a company's systems work with Hire Adda (11 Nov
 * 2026): webhooks, the integrations API, and sending jobs in; and since 8 Dec
 * 2026, search, Markdown and MCP for AI agents.
 */

export const metadata: Metadata = buildMetadata({
  title: 'Hire Adda for developers',
  description:
    'Connect your systems to Hire Adda: webhooks for live events, a read-only API for your jobs and applications, feeds or a push API to send your jobs in, and search, Markdown and MCP for AI agents.',
  url: '/developers',
});

const jsonLd = graph(
  webPageSchema({
    url: '/developers',
    name: 'Hire Adda for developers',
    description:
      'Webhooks, the integrations API, job feeds, and search for AI agents: how systems connect to Hire Adda.',
    speakableCssSelectors: ['h1'],
  }),
);

const CARDS = [
  {
    href: '/developers/webhooks',
    icon: Webhook,
    title: 'Webhooks',
    text: 'Signed messages to your server the moment something happens: applications, jobs going live or closing, CV unlocks.',
  },
  {
    href: '/developers/api',
    icon: KeyRound,
    title: 'Integrations API',
    text: 'Read your jobs and applications, with candidates and CVs, from your own systems with an API key.',
  },
  {
    href: '/employers/feeds',
    icon: Rss,
    title: 'Send jobs in',
    text: 'Connect your applicant tracking system, give us a job feed, or push jobs through the partner API.',
  },
  {
    href: '/developers/agents',
    icon: Bot,
    title: 'AI agents',
    text: 'Search jobs, companies and help from an AI agent, read any page as Markdown, or connect over MCP. Free, no key.',
  },
];

export default function DevelopersPage() {
  return (
    <PublicLayout>
      <JsonLd id="jsonld-developers" data={jsonLd} />
      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <h1 className="text-3xl font-bold tracking-tight text-[var(--text)] sm:text-4xl">
            Hire Adda for developers
          </h1>
          <p className="mt-4 max-w-3xl leading-relaxed text-[var(--text-secondary)]">
            Connect your applicant tracking system, HR software or automations to Hire Adda.
            Webhooks and the API come with the paid job posting and CV database plans.
          </p>
        </div>
      </section>
      <section className="bg-white py-10 sm:py-14">
        <div className="mx-auto grid max-w-4xl gap-4 px-4 sm:grid-cols-2 sm:px-6 lg:px-8">
          {CARDS.map(({ href, icon: Icon, title, text }) => (
            <Link
              key={href}
              href={href}
              className="hover:border-primary/40 rounded-xl border border-[var(--border)] p-5 transition-colors"
            >
              <Icon className="text-primary h-5 w-5" />
              <p className="mt-2 font-semibold text-[var(--text)]">{title}</p>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">{text}</p>
            </Link>
          ))}
        </div>
      </section>
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Developers' }]} />
        </div>
      </div>
    </PublicLayout>
  );
}
