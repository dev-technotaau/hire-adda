import type { Metadata } from 'next';
import Link from 'next/link';
import { KeyRound, Webhook } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { graph, webPageSchema } from '@/lib/json-ld';
import { Code, Contents, FieldTable, Section, SubHeading } from '@/components/developers/DocParts';
import { INTEGRATIONS_API, INTEGRATIONS_OPENAPI } from '@/lib/api-catalog';

/**
 * /developers/api — the read-only integrations API (11 Nov 2026; backend
 * routes/integrations.routes.ts, services/webhooks/public-api.ts). The
 * shapes are the webhook messages' (services/webhooks/payloads.ts).
 */

export const metadata: Metadata = buildMetadata({
  title: 'The integrations API for employers',
  description:
    'Read your Hire Adda jobs and applications from your own systems with an API key: endpoints, paging, candidate details and CVs, limits and errors.',
  url: '/developers/api',
});

const jsonLd = graph(
  webPageSchema({
    url: '/developers/api',
    name: 'Hire Adda integrations API',
    description:
      'How employers read their jobs and applications from Hire Adda with an API key: authentication, endpoints, paging, limits and errors.',
    speakableCssSelectors: ['h1'],
  }),
);

// The API's address, as the API catalog (/.well-known/api-catalog) lists it
const BASE = INTEGRATIONS_API;

const ENDPOINTS: Array<[string, string]> = [
  [
    'GET /me',
    'The key and its company, with the scopes it can use now (usableScopes): a quick way to check a key.',
  ],
  ['GET /jobs', 'Your jobs, the most recently changed first. Scope jobs:read.'],
  ['GET /jobs/{id}', 'One job. Scope jobs:read.'],
  [
    'GET /applications',
    'Applications to your jobs, the most recently changed first, each with its job and candidate. Scope applications:read.',
  ],
  ['GET /applications/{id}', 'One application. Scope applications:read.'],
  [
    'GET /applications/{id}/cv',
    'A download link for the application’s CV, valid 5 minutes. The CV carries your company’s name and a reference at the foot of its pages. Scope applications:read.',
  ],
];

const QUERY: Array<[string, string]> = [
  [
    'status',
    'Comma-separated. Jobs: DRAFT, PENDING_REVIEW, OPEN, PAUSED, CLOSED, EXPIRED. Applications: APPLIED, VIEWED, SHORTLISTED, SELECTED, OFFERED, HIRED, REJECTED, WITHDRAWN.',
  ],
  ['updatedSince', 'Only what changed at or after this time (ISO 8601). Use it to sync.'],
  ['jobId', 'Applications only: those to one job.'],
  ['limit', '1–100 (25 by default).'],
  ['cursor', 'The nextCursor from the last answer, for the next page.'],
];

const LIST_EXAMPLE = `curl ${BASE}/applications?status=APPLIED&updatedSince=2026-11-10T00:00:00Z \\
  -H "Authorization: Bearer ha_live_…"`;

const LIST_RESPONSE = `{
  "success": true,
  "data": [
    {
      "application": {
        "id": "9a8b7c6d-…",
        "status": "APPLIED",
        "previousStatus": null,
        "source": "CANDIDATE",
        "appliedAt": "2026-11-11T06:02:11.000Z",
        "updatedAt": "2026-11-11T06:02:11.000Z",
        "rejectionReason": null,
        "dashboardUrl": "https://hireadda.in/employer/applications/9a8b7c6d-…"
      },
      "job": { "id": "3b6c2f0e-…", "title": "Senior Accountant", "status": "OPEN", "…": "…" },
      "candidate": {
        "id": "c1f4e7a2-…",
        "name": "Priya Sharma",
        "headline": "Chartered Accountant · 5 years in audit and taxation",
        "location": "Pune, Maharashtra",
        "experienceYears": 5,
        "skills": ["Tally", "GST", "Audit"],
        "contact": { "email": "priya.sharma@example.com", "phone": "+91 98765 43210" },
        "cv": { "url": "https://api.hireadda.in/api/v1/integrations/cv/…", "expiresAt": "…" },
        "profileUrl": "https://hireadda.in/employer/candidates/c1f4e7a2-…"
      }
    }
  ],
  "nextCursor": "eyJ1IjoiMjAyNi0xMS0xMVQwNjowMjoxMS4wMDBaIiwiaSI6IjlhOGI3YzZkLeKApiJ9"
}`;

const ERRORS: Array<[string, string]> = [
  ['400 VALIDATION_ERROR', 'A query value isn’t valid (the message names it).'],
  ['401 API_KEY_INVALID', 'No key, a malformed key, or one we don’t know.'],
  [
    '401 API_KEY_REVOKED / API_KEY_EXPIRED',
    'The key was revoked, or its time ran out: make a new one.',
  ],
  ['402 PLAN_REQUIRED', 'The company’s plan doesn’t include Webhooks & API just now.'],
  ['403 API_KEY_SCOPE', 'The key may not read this (see its scopes).'],
  [
    '403 API_KEY_MAKER_ACCESS',
    'The person who made the key has left the team, or no longer has the access this needs: make a new key.',
  ],
  ['403 CV_LOCKED', 'Your dashboard wouldn’t show this CV either: unlock the candidate first.'],
  ['403 COMPANY_RESTRICTED', 'The company is restricted on Hire Adda.'],
  ['404 NOT_FOUND', 'Not one of your company’s, or no longer there.'],
  ['410 LINK_EXPIRED', 'A CV link from a webhook message is over 7 days old.'],
  [
    '429 RATE_LIMITED',
    'More than 60 requests this minute with one key (see X-RateLimit-Remaining).',
  ],
  [
    '429 API_TOO_MANY_FAILURES',
    'Many failed requests from your address: fix the key, then wait 15 minutes.',
  ],
];

export default function IntegrationsApiDocsPage() {
  return (
    <PublicLayout>
      <JsonLd id="jsonld-developers-api" data={jsonLd} />
      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <p className="text-primary inline-flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="h-4 w-4" /> For developers
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[var(--text)] sm:text-4xl">
            The integrations API
          </h1>
          <p className="mt-4 max-w-3xl leading-relaxed text-[var(--text-secondary)]">
            Read your company’s jobs and applications from your own systems, with the candidate
            details and CVs your dashboard shows. It is read-only: nothing you send changes your
            data. Pair it with{' '}
            <Link href="/developers/webhooks" className="text-primary font-medium hover:underline">
              webhooks
            </Link>{' '}
            to hear about changes the moment they happen.
          </p>
        </div>
      </section>

      <section className="bg-white py-10 sm:py-14">
        <div className="mx-auto max-w-4xl space-y-12 px-4 sm:px-6 lg:px-8">
          <Contents
            items={[
              ['keys', 'API keys'],
              ['endpoints', 'Endpoints'],
              ['paging', 'Paging and syncing'],
              ['cvs', 'CVs'],
              ['limits', 'Limits'],
              ['errors', 'Errors'],
            ]}
          />

          <Section id="keys" title="API keys">
            <p>
              Make a key in{' '}
              <Link
                href="/employer/settings?tab=webhooks"
                className="text-primary font-medium hover:underline"
              >
                Settings → Webhooks &amp; API
              </Link>{' '}
              (the company’s owner, or a member with the Integrations permission, on a plan that
              includes Webhooks &amp; API). Give it a name and what it may read:
            </p>
            <FieldTable
              rows={[
                ['jobs:read', 'Your jobs.'],
                [
                  'applications:read',
                  'Applications to your jobs, with their candidates and CVs (as your dashboard shows them).',
                ],
              ]}
            />
            <p>
              A key reads as the person who made it: each scope needs their team permission (
              <code>jobs:read</code> needs “See jobs”, <code>applications:read</code> needs “See
              applicants”), and if they leave the team or lose that access, the key stops reading it
              and answers <code>403 API_KEY_MAKER_ACCESS</code>. Make a new key from an account that
              has the access.
            </p>
            <p>
              The key (<code>ha_live_…</code>) is shown once. Send it with every request, as{' '}
              <code>Authorization: Bearer ha_live_…</code> or <code>X-API-Key</code>. Revoking a key
              stops it at once; a key can also be made to expire. Your company’s owner and
              Integrations members are emailed when a key is made.
            </p>
            <Code>{`curl ${BASE}/me -H "Authorization: Bearer ha_live_…"`}</Code>
          </Section>

          <Section id="endpoints" title="Endpoints">
            <p>
              Base address: <code>{BASE}</code>
            </p>
            <p>
              The same, for tools that read OpenAPI 3.1 (code generators, API clients, AI agents):{' '}
              <a
                href={INTEGRATIONS_OPENAPI}
                className="text-primary font-medium break-all hover:underline"
              >
                {INTEGRATIONS_OPENAPI}
              </a>
              . It needs no key, and is made from the checks the API itself runs, so it always
              matches.
            </p>
            <FieldTable rows={ENDPOINTS} />
            <SubHeading>Query options for the lists</SubHeading>
            <FieldTable rows={QUERY} />
            <SubHeading>An example</SubHeading>
            <Code>{LIST_EXAMPLE}</Code>
            <Code label="The answer">{LIST_RESPONSE}</Code>
            <p>
              Jobs and applications have the same shape as in{' '}
              <Link
                href="/developers/webhooks#events"
                className="text-primary font-medium hover:underline"
              >
                webhook messages
              </Link>
              . <code>candidate</code> is <code>null</code> when your company may no longer see the
              candidate, and <code>contact</code> and <code>cv</code> are <code>null</code> when
              your dashboard wouldn’t show them.
            </p>
          </Section>

          <Section id="paging" title="Paging and syncing">
            <p>
              Lists come back the most recently changed first. When there is more,{' '}
              <code>nextCursor</code> is set: send it as <code>cursor</code> for the next page, with
              the same filters. To keep a copy in step, ask for <code>updatedSince</code> the time
              of your last sync (minus a minute or two), and follow the cursor until it is{' '}
              <code>null</code>.
            </p>
          </Section>

          <Section id="cvs" title="CVs">
            <p>
              <code>GET /applications/{'{id}'}/cv</code> answers with a download link valid for 5
              minutes: fetch the file right away. The CV links inside webhook messages (
              <code>cv.url</code>) work for 7 days without a key, and lead to the same download.
              Either way we check, at that moment, that your company may still see the CV.
            </p>
            <p>
              Every CV your company downloads, here or in the dashboard, carries a line at the foot
              of its pages: “Downloaded via Hire Adda by your company · the date · Ref
              HA-XXXX-XXXX”. The reference is that download, so a CV passed on outside your company
              can be traced back to it.
            </p>
            <Code>{`{ "success": true, "data": { "url": "https://…", "expiresAt": "2026-11-11T06:07:12.000Z" } }`}</Code>
          </Section>

          <Section id="limits" title="Limits">
            <FieldTable
              rows={[
                [
                  'Requests',
                  '60 a minute for each key; every answer carries X-RateLimit-Limit and X-RateLimit-Remaining.',
                ],
                ['Keys', '5 active keys per company.'],
                ['Pages', 'Up to 100 items a page.'],
                [
                  'Plan',
                  'A paid job posting or CV database plan (Standard, Premium, CV Lite, CV Pro or CV Enterprise); without one, requests answer 402 PLAN_REQUIRED.',
                ],
              ]}
            />
          </Section>

          <Section id="errors" title="Errors">
            <p>
              An error answers <code>{'{ "success": false, "error": { "code", "message" } }'}</code>{' '}
              with its status:
            </p>
            <FieldTable rows={ERRORS} />
          </Section>

          <Link
            href="/developers/webhooks"
            className="hover:border-primary/40 block rounded-xl border border-[var(--border)] p-5 transition-colors"
          >
            <Webhook className="text-primary h-5 w-5" />
            <p className="mt-2 font-semibold text-[var(--text)]">Webhooks</p>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Hear about new applications, jobs and more as they happen.
            </p>
          </Link>
        </div>
      </section>

      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Developers', href: '/developers' }, { name: 'API' }]} />
        </div>
      </div>
    </PublicLayout>
  );
}
