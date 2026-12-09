import type { Metadata } from 'next';
import Link from 'next/link';
import { PlugZap, Rss, Send } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { graph, webPageSchema } from '@/lib/json-ld';
import { ROUTES } from '@/constants/routes';
import { PARTNER_API, PARTNER_OPENAPI } from '@/lib/api-catalog';

/**
 * /employers/feeds — how an employer, staffing firm or partner sends us its
 * jobs: "Connect your ATS", a feed we fetch, or the push API
 * (external-jobs-free-routes-scope.md §6.1–§6.2). The field list mirrors the
 * backend's inbound schema (`backend/src/ingest/inbound-schema.ts`).
 */

export const metadata: Metadata = buildMetadata({
  title: 'Job feeds and the push API for employers',
  description:
    'Send your open jobs to Hire Adda: connect your applicant tracking system, give us an XML or JSON feed, or push jobs through our API. Formats, rules and examples.',
  url: '/employers/feeds',
});

const jsonLd = graph(
  webPageSchema({
    url: '/employers/feeds',
    name: 'Job feeds and the push API for employers',
    description:
      'How employers and partners send jobs to Hire Adda: ATS connections, XML or JSON feeds, and the push API.',
    speakableCssSelectors: ['h1'],
  }),
);

// The API's address, as the API catalog (/.well-known/api-catalog) lists it
const API_BASE = PARTNER_API;

const FEED_RULES = [
  'Complete, every time: the feed lists every open job. A job that leaves the feed is closed on Hire Adda.',
  'Full descriptions, not teasers.',
  'The real date each job was posted.',
  'An HTTPS apply link for each job, on your own site or applicant tracking system.',
  'Optionally, the last date to apply (expirationdate). Jobs close on that date.',
];

const XML_EXAMPLE = `<?xml version="1.0" encoding="utf-8"?>
<source>
  <publisher>Acme Pvt Ltd</publisher>
  <job>
    <referencenumber>ACME-1042</referencenumber>
    <title>Senior Accountant</title>
    <company>Acme Pvt Ltd</company>
    <url>https://careers.acme.in/jobs/1042</url>
    <date>2026-10-20</date>
    <expirationdate>2026-11-30</expirationdate>
    <description><![CDATA[<p>Full job description…</p>]]></description>
    <city>Pune</city>
    <state>Maharashtra</state>
    <country>IN</country>
    <jobtype>Full-time</jobtype>
    <salary>₹8–12 lakh a year</salary>
    <experience>4–7 years</experience>
    <education>B.Com, CA Inter</education>
    <category>Accounting</category>
    <remotetype>Hybrid</remotetype>
  </job>
</source>`;

const PUSH_EXAMPLE = `POST ${API_BASE}/jobs
Authorization: Bearer ha_push_…
Idempotency-Key: 6f1c2b9e-batch-2026-10-22-01
Content-Type: application/json

{
  "mode": "upsert",
  "jobs": [
    {
      "id": "ACME-1042",
      "title": "Senior Accountant",
      "company": { "name": "Acme Pvt Ltd", "website": "https://acme.in" },
      "description": "<p>Full job description…</p>",
      "locations": [{ "city": "Pune", "region": "Maharashtra", "country": "IN" }],
      "employmentType": "FULL_TIME",
      "salary": { "min": 800000, "max": 1200000, "currency": "INR", "period": "YEAR" },
      "postedAt": "2026-10-20",
      "expiresAt": "2026-11-30",
      "applyUrl": "https://careers.acme.in/jobs/1042/apply"
    }
  ],
  "close": ["ACME-0977"]
}`;

const PUSH_RULES = [
  'Up to 500 jobs and 5 MB a request. With long descriptions, send fewer jobs a request.',
  'Jobs in India only: each job names at least one place in India. For a remote job, send { "text": "Remote", "country": "IN" } with "remote": true.',
  'Only the fields below: a field we don’t know fails the whole request (400 VALIDATION_ERROR names it).',
  'A job we leave out comes back in "rejected" with its reason: outside India (COUNTRY_NOT_IN), posted too long ago (TOO_OLD), an apply link that isn’t HTTPS (APPLY_URL_NOT_HTTPS), an id already in the same request (DUPLICATE_IN_FEED: the first one is kept), and so on.',
  'Retry a 409, 429 or 503 later with the same Idempotency-Key.',
];

const RESPONSE_EXAMPLE = `{
  "success": true,
  "data": {
    "runId": "0b5c…",
    "accepted": 1,
    "rejected": [],
    "closed": 1
  }
}`;

const FIELDS: Array<[string, string]> = [
  ['id *', 'Your own id for the job. Sending the same id again updates it.'],
  ['title *', 'The job title.'],
  ['company.name *', 'The hiring company. Also website, logoUrl, industry, size.'],
  [
    'description *',
    'HTML (or plain text with "descriptionIsHtml": false). Up to 100,000 characters.',
  ],
  ['applyUrl *', 'Where candidates apply (HTTPS).'],
  ['url', 'The job’s page on your site, if it differs from applyUrl.'],
  [
    'locations *',
    'At least one place in India: a list of { text, city, region, country, postalCode }. For a remote job, { "text": "Remote", "country": "IN" } and "remote": true.',
  ],
  ['workplaceType', 'On-site, hybrid or remote, in your own words.'],
  ['employmentType', 'Full time, part time, contract, internship…'],
  ['experience, experienceLevel', 'For example "3–5 years", or "Senior".'],
  ['education', 'The qualification asked for.'],
  ['salary', '{ min, max, currency, period, text }: give numbers when you can.'],
  ['skills', 'Up to 100 skills.'],
  ['department, category, industry', 'Free text; we map them to our categories.'],
  ['requirements, benefits', 'Extra sections of the description.'],
  ['postedAt, updatedAt, expiresAt', 'Dates (ISO 8601) or Unix timestamps.'],
  ['openings, referenceCode', 'How many people you are hiring; your internal reference.'],
  ['walkIn', '{ venue, startDate, endDate, time } for walk-in interviews.'],
  ['closed', 'true closes the job (the same as listing its id in "close").'],
];

// Every error body is { success: false, error: { code, message, requestId } }.
const ERRORS: Array<[string, string]> = [
  [
    '400 VALIDATION_ERROR',
    'The batch is malformed, or has a field we don’t know; details name each field.',
  ],
  ['400 INVALID_JSON', 'The body isn’t valid JSON.'],
  [
    '401 PUSH_KEY_INVALID',
    'The key is missing, malformed or unknown (403 if it isn’t a push key).',
  ],
  ['403 PUSH_IP_DENIED', 'The request came from an address that isn’t on your allow-list.'],
  ['403 PUSH_SOURCE_INACTIVE', 'Your feed is paused, or not switched on yet: write to us.'],
  ['409 PUSH_IN_PROGRESS', 'A request with the same Idempotency-Key is still running.'],
  ['413 PAYLOAD_TOO_LARGE', 'The body is over 5 MB: send fewer jobs a request.'],
  [
    '422 PUSH_MASS_CLOSE',
    'A full sync would close more than half your live jobs; resend with "confirmMassClose": true if that is right.',
  ],
  ['429 PUSH_RATE_LIMIT', 'Too many requests this minute (60 by default).'],
  [
    '429 PUSH_TOO_MANY_FAILURES',
    'More than 30 failed requests from your address in 15 minutes: fix the cause, then wait.',
  ],
  [
    '503 INGEST_OFF',
    'We aren’t taking jobs in right now: retry later with the same Idempotency-Key.',
  ],
];

function Code({ children }: { children: string }) {
  return (
    <pre className="mt-3 overflow-x-auto rounded-lg bg-[var(--bg-secondary)] p-4 text-xs leading-relaxed text-[var(--text)] sm:text-sm">
      {children}
    </pre>
  );
}

export default function EmployerFeedsPage() {
  return (
    <PublicLayout>
      <JsonLd id="jsonld-employer-feeds" data={jsonLd} />
      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <h1 className="text-3xl font-bold tracking-tight text-[var(--text)] sm:text-4xl">
            Send your jobs to Hire Adda
          </h1>
          <p className="mt-4 max-w-3xl leading-relaxed text-[var(--text-secondary)]">
            List every open job on Hire Adda without posting each one by hand. Candidates find your
            jobs in search, alerts and recommendations, and apply on your own site.
          </p>
        </div>
      </section>

      <section className="bg-white py-10 sm:py-14">
        <div className="mx-auto max-w-4xl space-y-12 px-4 sm:px-6 lg:px-8">
          <div className="grid gap-4 sm:grid-cols-3">
            <a
              href="#connect"
              className="hover:border-primary/40 rounded-xl border border-[var(--border)] p-5 transition-colors"
            >
              <PlugZap className="text-primary h-5 w-5" />
              <p className="mt-2 font-semibold text-[var(--text)]">Connect your ATS</p>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                For employers with a Hire Adda account.
              </p>
            </a>
            <a
              href="#feeds"
              className="hover:border-primary/40 rounded-xl border border-[var(--border)] p-5 transition-colors"
            >
              <Rss className="text-primary h-5 w-5" />
              <p className="mt-2 font-semibold text-[var(--text)]">A feed we fetch</p>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                XML or JSON, every few hours.
              </p>
            </a>
            <a
              href="#push"
              className="hover:border-primary/40 rounded-xl border border-[var(--border)] p-5 transition-colors"
            >
              <Send className="text-primary h-5 w-5" />
              <p className="mt-2 font-semibold text-[var(--text)]">The push API</p>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                For staffing firms, partners and in-house systems.
              </p>
            </a>
          </div>

          <div id="connect" className="scroll-mt-24">
            <h2 className="text-xl font-semibold text-[var(--text)]">Connect your ATS</h2>
            <p className="mt-3 text-[var(--text-secondary)]">
              Sign in as an employer, open{' '}
              <Link
                href={ROUTES.EMPLOYER.ATS_CONNECTIONS}
                className="text-primary font-medium hover:underline"
              >
                Connect your ATS
              </Link>
              , pick your system and give its job board name or feed address. Lever, Ashby,
              Workable, Greenhouse, SmartRecruiters, Personio, Breezy HR, BambooHR, Teamtailor,
              Workday, Oracle Recruiting Cloud, Recruitee, JazzHR, iCIMS, SAP SuccessFactors and
              Zoho Recruit are supported, as is any careers site with schema.org JobPosting markup.
              Synced jobs appear on your company page; you edit them in your own system.
            </p>
          </div>

          <div id="feeds" className="scroll-mt-24">
            <h2 className="text-xl font-semibold text-[var(--text)]">A feed we fetch</h2>
            <p className="mt-3 text-[var(--text-secondary)]">
              Give us the address of a feed of your open jobs: Indeed-style XML (the common job sync
              format), a JSON list of schema.org JobPosting objects, or a sitemap of job pages that
              carry JobPosting markup. We fetch it every few hours, with conditional requests (ETag
              and Last-Modified), so an unchanged feed costs you almost nothing.
            </p>
            <h3 className="mt-6 font-semibold text-[var(--text)]">Rules for a feed</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[var(--text-secondary)]">
              {FEED_RULES.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <h3 className="mt-6 font-semibold text-[var(--text)]">Indeed-style XML</h3>
            <Code>{XML_EXAMPLE}</Code>
          </div>

          <div id="push" className="scroll-mt-24">
            <h2 className="text-xl font-semibold text-[var(--text)]">The push API</h2>
            <p className="mt-3 text-[var(--text-secondary)]">
              Send jobs as they change: once your feed is live, a job is searchable within minutes.
              Every request carries your key, either as <code>Authorization: Bearer ha_push_…</code>{' '}
              or as an <code>X-API-Key</code> header. Keys are shown once; we keep only a hash. Your
              key can be limited to your servers&apos; addresses.
            </p>

            <h3 className="mt-6 font-semibold text-[var(--text)]">Endpoints</h3>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <tbody className="divide-y divide-[var(--border)] text-[var(--text-secondary)]">
                  <tr>
                    <td className="py-2 pr-4 font-mono text-xs whitespace-nowrap text-[var(--text)]">
                      POST /jobs
                    </td>
                    <td className="py-2">
                      Add or update jobs (<code>&quot;mode&quot;: &quot;upsert&quot;</code>), or
                      send every open job (<code>&quot;full-sync&quot;</code>: the rest close). Up
                      to 500 jobs and 5 MB a request; <code>close</code> lists ids of jobs that
                      closed.
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-4 font-mono text-xs whitespace-nowrap text-[var(--text)]">
                      GET /jobs?ids=a,b
                    </td>
                    <td className="py-2">
                      The state of up to 500 of your jobs on Hire Adda, and their pages.
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-4 font-mono text-xs whitespace-nowrap text-[var(--text)]">
                      GET /jobs/runs/{'{runId}'}
                    </td>
                    <td className="py-2">
                      What happened to a batch: counts, each reason with how many jobs it left out,
                      and the rejected jobs.
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-4 font-mono text-xs whitespace-nowrap text-[var(--text)]">
                      GET /ping
                    </td>
                    <td className="py-2">Checks your key.</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-sm text-[var(--text-muted)]">
              Base address: <code>{API_BASE}</code>. Described in OpenAPI 3.1, for tools that read
              it (no key needed):{' '}
              <a
                href={PARTNER_OPENAPI}
                className="text-primary font-medium break-all hover:underline"
              >
                {PARTNER_OPENAPI}
              </a>
              .
            </p>

            <h3 className="mt-6 font-semibold text-[var(--text)]">A request</h3>
            <Code>{PUSH_EXAMPLE}</Code>
            <p className="mt-3 text-[var(--text-secondary)]">
              Send an <code>Idempotency-Key</code> with every write: a retry with the same key
              within 24 hours gets the first answer instead of running twice.
            </p>
            <h3 className="mt-6 font-semibold text-[var(--text)]">Rules for a request</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[var(--text-secondary)]">
              {PUSH_RULES.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            <h3 className="mt-6 font-semibold text-[var(--text)]">The answer</h3>
            <Code>{RESPONSE_EXAMPLE}</Code>
            <p className="mt-3 text-[var(--text-secondary)]">
              <code>accepted</code> counts the jobs we took in; <code>rejected</code> lists each job
              we left out as <code>{'{ externalId, code, message }'}</code>.
            </p>

            <h3 className="mt-6 font-semibold text-[var(--text)]">Job fields</h3>
            <p className="mt-2 text-sm text-[var(--text-muted)]">* required</p>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <tbody className="divide-y divide-[var(--border)] text-[var(--text-secondary)]">
                  {FIELDS.map(([field, meaning]) => (
                    <tr key={field}>
                      <td className="py-2 pr-4 font-mono text-xs whitespace-nowrap text-[var(--text)]">
                        {field}
                      </td>
                      <td className="py-2">{meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className="mt-6 font-semibold text-[var(--text)]">Errors</h3>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <tbody className="divide-y divide-[var(--border)] text-[var(--text-secondary)]">
                  {ERRORS.map(([code, meaning]) => (
                    <tr key={code}>
                      <td className="py-2 pr-4 font-mono text-xs whitespace-nowrap text-[var(--text)]">
                        {code}
                      </td>
                      <td className="py-2">{meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl bg-[var(--bg-secondary)] p-5 text-sm text-[var(--text-secondary)]">
            <p className="font-semibold text-[var(--text)]">Get started</p>
            <p className="mt-1">
              Write to{' '}
              <a
                href="mailto:support@hireadda.in"
                className="text-primary font-medium hover:underline"
              >
                support@hireadda.in
              </a>{' '}
              with your company and your feed&apos;s address, or ask for a push API key. We check a
              feed before it goes live and tell you what we couldn&apos;t read. Rather your jobs
              weren&apos;t listed?{' '}
              <Link href="/bot#opt-out" className="text-primary font-medium hover:underline">
                Opt out here
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Job feeds for employers' }]} />
        </div>
      </div>
    </PublicLayout>
  );
}
