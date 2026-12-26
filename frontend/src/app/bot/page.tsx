import type { Metadata } from 'next';
import Link from 'next/link';
import { Bot, ShieldCheck, Ban, Mail } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { graph, webPageSchema } from '@/lib/json-ld';
import { CRAWLER_ADDRESSES } from '@/lib/crawler-addresses';
import BotOptOutForm from './BotOptOutForm';

/**
 * /bot — what HireAddaBot is, the rules it keeps, and how an employer stops
 * it (external-jobs-free-routes-scope.md §3.7, rule L1). Every request the
 * engine makes names this page in its user agent.
 */

export const metadata: Metadata = buildMetadata({
  title: 'HireAddaBot — our job crawler',
  description:
    'HireAddaBot lists jobs that employers publish on their own careers sites, with the apply link going back to the employer. How it works, the rules it follows, and how to opt out.',
  url: '/bot',
});

const jsonLd = graph(
  webPageSchema({
    url: '/bot',
    name: 'HireAddaBot — our job crawler',
    description:
      'What HireAddaBot collects, the rules it follows, and how employers can opt out of having their jobs listed on Hire Adda.',
    speakableCssSelectors: ['h1'],
  }),
);

const RULES = [
  'It reads robots.txt on every site before fetching anything, and follows it, including Crawl-delay.',
  'It asks a site for at most one page a second, slower when robots.txt says so, and stops when the site answers 403 or 429, or shows a challenge page.',
  'On your site it opens only the pages your own pages link to and your sitemaps list. Apart from robots.txt and sitemap.xml, it never guesses an address.',
  'It never logs in, solves CAPTCHAs, rotates IP addresses or pretends to be a browser.',
  'Apart from link previews, it reads public job openings only. Phone numbers and personal email addresses in a posting are removed before anything is stored.',
  'Every job links back to your own site to apply. We never take applications for jobs we list from elsewhere.',
  'Jobs are listed, and can appear in search engines, until you opt out. Opting out removes them and your company page within 24 hours.',
];

export default function BotPage() {
  return (
    <PublicLayout>
      <JsonLd id="jsonld-bot" data={jsonLd} />
      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <div className="flex items-center gap-3">
            <span className="bg-primary-light text-primary flex h-12 w-12 items-center justify-center rounded-2xl">
              <Bot className="h-6 w-6" />
            </span>
            <h1 className="text-3xl font-bold tracking-tight text-[var(--text)] sm:text-4xl">
              HireAddaBot
            </h1>
          </div>
          <p className="mt-4 max-w-3xl leading-relaxed text-[var(--text-secondary)]">
            HireAddaBot is Hire Adda&apos;s job crawler. It reads the job openings employers publish
            on their own careers sites and applicant tracking systems, so job seekers in India can
            find them. Candidates apply on the employer&apos;s own site.
          </p>
          <p className="mt-4 max-w-3xl leading-relaxed text-[var(--text-secondary)]">
            It also makes link previews. When our team adds a link to a post in our Community Feed,
            HireAddaBot opens that page once, and its preview picture, to show the page&apos;s
            title, description and picture. These requests follow the same rules, robots.txt
            included.
          </p>
        </div>
      </section>

      <section className="bg-white py-10 sm:py-14">
        <div className="mx-auto max-w-4xl space-y-10 px-4 sm:px-6 lg:px-8">
          <div>
            <h2 className="text-xl font-semibold text-[var(--text)]">How to recognise it</h2>
            <p className="mt-3 text-[var(--text-secondary)]">
              Every request carries this user agent:
            </p>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text)]">
              HireAddaBot/1.0 (+https://hireadda.in/bot)
            </pre>
            <p className="mt-3 text-[var(--text-secondary)]">
              and a{' '}
              <code className="rounded bg-[var(--bg-secondary)] px-1">From: bot@hireadda.in</code>{' '}
              header.
            </p>
            {CRAWLER_ADDRESSES.length > 0 && (
              <>
                <p className="mt-3 text-[var(--text-secondary)]">
                  {CRAWLER_ADDRESSES.length === 1
                    ? 'It always comes from this address. A request from any other isn’t ours:'
                    : 'It always comes from one of these addresses. A request from any other isn’t ours:'}
                </p>
                <pre className="mt-2 overflow-x-auto rounded-lg bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text)]">
                  {CRAWLER_ADDRESSES.join('\n')}
                </pre>
                <p className="mt-3 text-[var(--text-secondary)]">
                  The same list for machines:{' '}
                  <a href="/bot/ips.json" className="text-primary font-medium hover:underline">
                    hireadda.in/bot/ips.json
                  </a>
                </p>
              </>
            )}
          </div>

          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold text-[var(--text)]">
              <ShieldCheck className="text-primary h-5 w-5" /> The rules it keeps
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-[var(--text-secondary)]">
              {RULES.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold text-[var(--text)]">
              <Ban className="text-primary h-5 w-5" /> Block it in robots.txt
            </h2>
            <p className="mt-3 text-[var(--text-secondary)]">
              To stop HireAddaBot reading your site, add this to your robots.txt:
            </p>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text)]">
              {'User-agent: HireAddaBot\nDisallow: /'}
            </pre>
            <p className="mt-3 text-[var(--text-secondary)]">
              Jobs we read from your applicant tracking system&apos;s public job board aren&apos;t
              on your own site, so robots.txt doesn&apos;t cover them. To stop those too, use the
              form below: it removes your jobs from every source we read.
            </p>
          </div>

          <div
            id="opt-out"
            className="scroll-mt-24 rounded-xl border border-[var(--border)] p-6 sm:p-8"
          >
            <h2 className="text-xl font-semibold text-[var(--text)]">Stop listing our jobs</h2>
            <p className="mt-2 mb-6 text-sm text-[var(--text-secondary)]">
              We remove the jobs and your company&apos;s page within 24 hours of your confirmation,
              take their pages out of search engines, and keep your company&apos;s future jobs off
              Hire Adda.
            </p>
            <BotOptOutForm />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-[var(--bg-secondary)] p-5">
              <h2 className="font-semibold text-[var(--text)]">Want your jobs listed properly?</h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                Send us a feed or use the push API, and your jobs are listed with full details and
                can appear in Google&apos;s job search results.{' '}
                <Link href="/employers/feeds" className="text-primary font-medium hover:underline">
                  Job feeds for employers
                </Link>
              </p>
            </div>
            <div className="rounded-xl bg-[var(--bg-secondary)] p-5">
              <h2 className="flex items-center gap-2 font-semibold text-[var(--text)]">
                <Mail className="h-4 w-4" /> Write to us
              </h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                Takedown requests and questions about the crawler:{' '}
                <a
                  href="mailto:takedown@hireadda.in"
                  className="text-primary font-medium hover:underline"
                >
                  takedown@hireadda.in
                </a>
                . We answer takedowns within 3 hours.
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'HireAddaBot' }]} />
        </div>
      </div>
    </PublicLayout>
  );
}
