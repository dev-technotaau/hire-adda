import type { Metadata } from 'next';
import Link from 'next/link';
import { KeyRound, ShieldCheck, Webhook } from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { graph, webPageSchema } from '@/lib/json-ld';
import { Code, Contents, FieldTable, Section, SubHeading } from '@/components/developers/DocParts';
import type { WebhookCatalog, WebhookCatalogEvent } from '@/types/webhook';
import { serverRenderHeaders } from '@/lib/server-api';

/**
 * /developers/webhooks — how a company's systems receive Hire Adda events
 * (11 Nov 2026; backend services/webhooks). The events and their sample
 * messages come from the API's catalogue (GET /integrations/catalog), so the
 * page shows exactly what is sent. Limits shown are the defaults (Super
 * Admin can change them).
 */

export const revalidate = 3600;

export const metadata: Metadata = buildMetadata({
  title: 'Webhooks for employers: events, messages and signatures',
  description:
    'Get Hire Adda events on your own server as they happen: new applications, jobs going live or closing, CV unlocks and more. Message format, signature checks in Node.js, Python and PHP, retries and limits.',
  url: '/developers/webhooks',
});

const jsonLd = graph(
  webPageSchema({
    url: '/developers/webhooks',
    name: 'Hire Adda webhooks',
    description:
      'How employers receive Hire Adda events on their own servers: events, message format, signatures, retries and limits.',
    speakableCssSelectors: ['h1'],
  }),
);

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';
const INTERNAL_API_URL = process.env.BACKEND_INTERNAL_URL || API_URL;

async function fetchCatalog(): Promise<WebhookCatalog | null> {
  try {
    const res = await fetch(`${INTERNAL_API_URL}/integrations/catalog`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const json = await res.json();
    return (json?.data ?? null) as WebhookCatalog | null;
  } catch {
    return null;
  }
}

const ENVELOPE: Array<[string, string]> = [
  ['id', 'The event’s id ("evt_…"). The same for every URL the event goes to, and on a retry.'],
  ['event', 'What happened, for example application.submitted.'],
  [
    'apiVersion',
    'The message format’s version (a date). It changes only for a change that could break a receiver.',
  ],
  [
    'createdAt',
    'When it happened (ISO 8601, UTC). timestamp is the same, kept for older receivers.',
  ],
  ['test', 'true for a test sent from your settings.'],
  ['company', '{ id, name }: the company the event belongs to.'],
  ['data', 'The event’s details: the job, the application and its candidate, and so on (below).'],
];

const HEADERS: Array<[string, string]> = [
  ['X-HireAdda-Signature', 't=<unix seconds>,v1=<signature>: check it (below).'],
  ['X-HireAdda-Event', 'The event, as in the body.'],
  ['X-HireAdda-Event-Id', 'The event’s id, as in the body.'],
  [
    'X-HireAdda-Delivery',
    'This delivery’s id: the same on every attempt. Use it (or the event id) to ignore a repeat.',
  ],
  ['X-HireAdda-Attempt', '1 for the first attempt, 2 for the first retry, and so on.'],
  ['User-Agent', 'HireAdda-Webhooks/2.0'],
  [
    'X-Webhook-Signature',
    'The older signature (the body alone, without a time), for receivers written before November 2026.',
  ],
];

const NODE_EXAMPLE = `import crypto from 'node:crypto';
import express from 'express';

const app = express();
const SECRET = process.env.HIREADDA_WEBHOOK_SECRET; // whsec_…

/** One v1 signature matches, and the message is under 5 minutes old. */
function verify(rawBody, header, secret, toleranceSeconds = 300) {
  const parts = header.split(',').map((p) => p.trim());
  const t = Number(parts.find((p) => p.startsWith('t='))?.slice(2));
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > toleranceSeconds) return false;
  const expected = crypto.createHmac('sha256', secret).update(\`\${t}.\${rawBody}\`).digest('hex');
  return parts
    .filter((p) => p.startsWith('v1='))
    .some((p) => {
      const given = p.slice(3);
      return (
        given.length === expected.length &&
        crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))
      );
    });
}

// The signature is over the exact bytes sent: read the raw body
app.post('/hireadda', express.raw({ type: 'application/json' }), (req, res) => {
  const raw = req.body.toString('utf8');
  if (!verify(raw, req.get('X-HireAdda-Signature') ?? '', SECRET)) {
    return res.status(400).send('Bad signature');
  }
  res.sendStatus(200); // answer at once, then do the work
  const event = JSON.parse(raw);
  // event.id repeats on a retry: skip one you have already handled
  queue.add(event);
});`;

const PYTHON_EXAMPLE = `import hashlib, hmac, os, time
from flask import Flask, abort, request

app = Flask(__name__)
SECRET = os.environ["HIREADDA_WEBHOOK_SECRET"].encode()  # whsec_…

def verify(raw: bytes, header: str, tolerance: int = 300) -> bool:
    parts = [p.strip() for p in header.split(",")]
    try:
        t = int(next(p[2:] for p in parts if p.startswith("t=")))
    except (StopIteration, ValueError):
        return False
    if abs(time.time() - t) > tolerance:
        return False
    expected = hmac.new(SECRET, f"{t}.".encode() + raw, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(p[3:], expected) for p in parts if p.startswith("v1="))

@app.post("/hireadda")
def hireadda():
    if not verify(request.get_data(), request.headers.get("X-HireAdda-Signature", "")):
        abort(400)
    event = request.get_json()
    # answer at once; hand the event to a queue
    return "", 200`;

const PHP_EXAMPLE = `<?php
$secret = getenv('HIREADDA_WEBHOOK_SECRET'); // whsec_…
$raw = file_get_contents('php://input');
$header = $_SERVER['HTTP_X_HIREADDA_SIGNATURE'] ?? '';

$t = null;
$signatures = [];
foreach (array_map('trim', explode(',', $header)) as $part) {
    if (str_starts_with($part, 't=')) $t = (int) substr($part, 2);
    if (str_starts_with($part, 'v1=')) $signatures[] = substr($part, 3);
}
$expected = hash_hmac('sha256', $t . '.' . $raw, $secret);
$valid = $t && abs(time() - $t) <= 300
    && count(array_filter($signatures, fn ($s) => hash_equals($expected, $s))) > 0;

if (!$valid) {
    http_response_code(400);
    exit;
}
http_response_code(200);
$event = json_decode($raw, true);`;

const RETRIES: Array<[string, string]> = [
  ['Success', 'Any 2xx answer within 10 seconds.'],
  [
    'Failure',
    'Another status, no answer in time, a connection or TLS error, or a redirect (we never follow one: give the final URL).',
  ],
  [
    'Retries',
    '8 attempts over about 24 hours: after 1 minute, 5 minutes, 30 minutes, 2 hours, 4 hours, 6 hours and 11 hours. Then the delivery is marked failed.',
  ],
  [
    'Switching off',
    'A URL that fails 25 times in a row is switched off, and the company’s owner and Integrations members are told by email. Switch it back on in your settings once it works.',
  ],
  [
    'Sending again',
    'Any delivery can be sent again from Settings → Webhooks & API (it keeps its event id).',
  ],
  [
    'Order',
    'Messages can arrive out of order, and a retry can arrive after a later event. Use createdAt, or fetch the latest state through the API.',
  ],
  ['Kept', 'Delivery records, with what was sent, are kept 30 days.'],
];

const LIMITS: Array<[string, string]> = [
  [
    'URL',
    'HTTPS on port 443, on a public host. Internal and private addresses are refused; no user name or password in the URL.',
  ],
  ['URLs', '5 per company.'],
  [
    'Rate',
    '60 messages a minute to one URL and 120 a minute for a company; more wait for the next minute (nothing is lost).',
  ],
  ['Tests', '10 test messages and 30 resends an hour per company.'],
  [
    'Plan',
    'A paid job posting or CV database plan (Standard, Premium, CV Lite, CV Pro or CV Enterprise). Without one your URLs are kept but nothing is sent.',
  ],
  [
    'Team access',
    'Choosing an event needs the team permission that shows what it carries in the dashboard (job events: “See jobs”; applications: “See applicants”; CV unlocks: “Search candidates”; Assisted Hiring: “Hiring services”; verifications: “Company verification”). A URL sends as the person who last set its address or events: if they leave the team or lose that access, it holds those events back (they show as “Not sent” under Deliveries) until someone with the access takes it over.',
  ],
];

function groupEvents(events: WebhookCatalogEvent[]): Array<[string, WebhookCatalogEvent[]]> {
  const groups = new Map<string, WebhookCatalogEvent[]>();
  for (const e of events) {
    if (e.staffOnly) continue;
    groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
  }
  return [...groups.entries()];
}

export default async function WebhooksDocsPage() {
  const catalog = await fetchCatalog();
  const groups = catalog ? groupEvents(catalog.events) : [];
  const sample = catalog?.events.find((e) => e.key === 'application.submitted')?.sample;

  return (
    <PublicLayout>
      <JsonLd id="jsonld-developers-webhooks" data={jsonLd} />
      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
          <p className="text-primary inline-flex items-center gap-2 text-sm font-semibold">
            <Webhook className="h-4 w-4" /> For developers
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[var(--text)] sm:text-4xl">
            Hire Adda webhooks
          </h1>
          <p className="mt-4 max-w-3xl leading-relaxed text-[var(--text-secondary)]">
            Get your company’s events on your own server the moment they happen: a candidate
            applies, a job goes live or closes, you unlock a CV. Use them to fill your applicant
            tracking system or HR software, post to Slack or Teams, or start a Zapier or Make
            scenario. Each message is signed, so you know it came from us.
          </p>
          <p className="mt-3 text-sm text-[var(--text-muted)]">
            Need data on demand instead? See the{' '}
            <Link href="/developers/api" className="text-primary font-medium hover:underline">
              integrations API
            </Link>
            .
          </p>
        </div>
      </section>

      <section className="bg-white py-10 sm:py-14">
        <div className="mx-auto max-w-4xl space-y-12 px-4 sm:px-6 lg:px-8">
          <Contents
            items={[
              ['start', 'Getting started'],
              ['message', 'The message'],
              ['signatures', 'Checking the signature'],
              ['retries', 'Retries and failures'],
              ['limits', 'Rules and limits'],
              ['events', 'Events'],
              ['privacy', 'What a message holds'],
            ]}
          />

          <Section id="start" title="Getting started">
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                Sign in as an employer (the company’s owner, or a member with the Integrations
                permission) and open{' '}
                <Link
                  href="/employer/settings?tab=webhooks"
                  className="text-primary font-medium hover:underline"
                >
                  Settings → Webhooks &amp; API
                </Link>
                .
              </li>
              <li>Add your URL and choose the events you want.</li>
              <li>
                Copy the signing secret (it starts with <code>whsec_</code>). It is shown once; you
                can rotate it any time.
              </li>
              <li>
                Answer each message with a <code>2xx</code> status within 10 seconds, and check its
                signature.
              </li>
              <li>Send a test from the settings, then watch it under Deliveries.</li>
            </ol>
          </Section>

          <Section id="message" title="The message">
            <p>
              Every message is a <code>POST</code> with a JSON body in the same envelope:
            </p>
            <FieldTable rows={ENVELOPE} />
            {sample && <Code label="application.submitted">{JSON.stringify(sample, null, 2)}</Code>}
            <SubHeading>Headers</SubHeading>
            <FieldTable rows={HEADERS} />
          </Section>

          <Section id="signatures" title="Checking the signature">
            <p>
              The <code>X-HireAdda-Signature</code> header holds the time the message was signed (
              <code>t</code>, Unix seconds) and one or more signatures (<code>v1</code>). A
              signature is the HMAC-SHA256, in hex, of <code>{'<t>.<raw body>'}</code> with your
              whole secret (<code>whsec_</code> included) as the key.
            </p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                Sign the raw body exactly as it arrived: parsing it and turning it back into JSON
                changes the bytes.
              </li>
              <li>
                Accept the message when any <code>v1</code> matches. While you rotate your secret, a
                message carries a signature with the old secret and one with the new.
              </li>
              <li>
                Refuse a message whose <code>t</code> is more than 5 minutes from now: that stops an
                old message being sent to you again.
              </li>
              <li>Compare signatures in constant time.</li>
            </ul>
            <Code label="Node.js (Express)">{NODE_EXAMPLE}</Code>
            <Code label="Python (Flask)">{PYTHON_EXAMPLE}</Code>
            <Code label="PHP">{PHP_EXAMPLE}</Code>
          </Section>

          <Section id="retries" title="Retries and failures">
            <FieldTable rows={RETRIES} />
          </Section>

          <Section id="limits" title="Rules and limits">
            <FieldTable rows={LIMITS} />
          </Section>

          <Section id="events" title="Events">
            {catalog ? (
              <div className="space-y-8">
                <p>
                  Format version <code>{catalog.apiVersion}</code>. Each sample is a whole message.
                </p>
                {groups.map(([group, events]) => (
                  <div key={group}>
                    <SubHeading>{group}</SubHeading>
                    <div className="mt-2 space-y-3">
                      {events.map((e) => (
                        <details
                          key={e.key}
                          id={`event-${e.key.replace(/\./g, '-')}`}
                          className="rounded-lg border border-[var(--border)] p-3"
                        >
                          <summary className="cursor-pointer list-none">
                            <code className="font-semibold text-[var(--text)]">{e.key}</code>
                            <span className="ml-2 text-sm text-[var(--text-secondary)]">
                              {e.description}
                            </span>
                            {e.teamPermissionLabel && (
                              <span className="ml-2 text-xs text-[var(--text-muted)]">
                                Team permission: {e.teamPermissionLabel}
                              </span>
                            )}
                          </summary>
                          <Code>{JSON.stringify(e.sample, null, 2)}</Code>
                        </details>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p>
                The list of events couldn’t be loaded right now. You’ll find every event, with its
                description, when you add a URL in your settings.
              </p>
            )}
          </Section>

          <Section id="privacy" title="What a message holds">
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                Your own jobs in full, the salary included, whether it is shown publicly or not.
              </li>
              <li>
                A candidate only while your company may see them: they applied to your job, or they
                are open to your company. Otherwise <code>candidate</code> is <code>null</code>.
              </li>
              <li>
                Contact details and the CV only when your dashboard would show them: the candidate
                applied to your job, you unlocked them, or Assisted Hiring delivered them.
              </li>
              <li>
                <code>cv.url</code> is a signed link that works for 7 days. When you open it we
                check again that your company may still see the CV, and send you to a download that
                lasts 5 minutes. After 7 days, fetch the application through the API.
              </li>
            </ul>
          </Section>

          <div className="grid gap-4 sm:grid-cols-2">
            <Link
              href="/developers/api"
              className="hover:border-primary/40 rounded-xl border border-[var(--border)] p-5 transition-colors"
            >
              <KeyRound className="text-primary h-5 w-5" />
              <p className="mt-2 font-semibold text-[var(--text)]">The integrations API</p>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Read your jobs and applications with an API key.
              </p>
            </Link>
            <div className="rounded-xl bg-[var(--bg-secondary)] p-5 text-sm text-[var(--text-secondary)]">
              <ShieldCheck className="text-primary h-5 w-5" />
              <p className="mt-2 font-semibold text-[var(--text)]">Questions?</p>
              <p className="mt-1">
                Write to{' '}
                <a
                  href="mailto:support@hireadda.in"
                  className="text-primary font-medium hover:underline"
                >
                  support@hireadda.in
                </a>{' '}
                with your company’s name and the URL.
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs
            items={[{ name: 'Developers', href: '/developers' }, { name: 'Webhooks' }]}
          />
        </div>
      </div>
    </PublicLayout>
  );
}
