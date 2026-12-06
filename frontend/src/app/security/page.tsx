import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import {
  AlertTriangle,
  Award,
  Bug,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  Mail,
  Scale,
  Server,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { breadcrumbSchema, graph, webPageSchema } from '@/lib/json-ld';

/**
 * Security at Hire Adda (12 Nov 2026): how accounts, data and the platform
 * are protected, and the vulnerability disclosure policy that
 * /.well-known/security.txt points to (`Policy:`, `Acknowledgments:`).
 *
 * Every protection listed here is one the platform has; keep it that way
 * when the platform changes (claims on a security page are promises).
 */

const UPDATED_ISO = '2026-11-12';
const UPDATED_LABEL = 'November 2026';
const SECURITY_EMAIL = 'security@hireadda.in';

export const metadata: Metadata = buildMetadata({
  title: 'Security & Vulnerability Disclosure',
  description:
    'How Hire Adda protects your account and data, and how to report a security vulnerability: scope, rules, response times and safe harbour for good-faith research.',
  url: '/security',
});

const securityJsonLd = graph(
  webPageSchema({
    url: '/security',
    name: 'Security & Vulnerability Disclosure',
    description:
      'How Hire Adda protects accounts, data and the platform, and its vulnerability disclosure policy: how to report, what is in scope, rules of engagement, response times and safe harbour.',
    dateModified: UPDATED_ISO,
    speakableCssSelectors: ['h1'],
  }),
  breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Security', url: '/security' },
  ]),
);

const PROTECTIONS: { icon: typeof ShieldCheck; title: string; points: string[] }[] = [
  {
    icon: KeyRound,
    title: 'Your account',
    points: [
      'Two-step verification with an authenticator app, with one-time backup codes',
      'Passkeys: sign in with your device’s fingerprint, face or PIN instead of a password',
      'A mobile number signs in only once it’s verified with a code texted to it, asked for at sign-in if it isn’t yet',
      'An email whenever your account is signed in from a new device',
      'See every signed-in session and sign any of them out, or all of them at once',
      'Sign-in is paused after repeated wrong passwords or codes',
      'New passwords are checked against known data breaches without sending them anywhere (only the first characters of a hash leave the server)',
      'Passwords are stored only as salted bcrypt hashes, never in readable form',
    ],
  },
  {
    icon: Lock,
    title: 'Your data',
    points: [
      'Everything travels over HTTPS, with HTTP Strict Transport Security',
      'Two-step verification secrets, connected-account credentials, integration keys and WhatsApp conversations are encrypted in our database with AES-256-GCM',
      'Payments are taken by Razorpay: we never receive or store your full card number or CVV',
      'Contact details are shown only to the people allowed to see them, and every reveal is recorded',
      'Session cookies are HTTP-only, so scripts on the page cannot read them',
      'You can download your data, or delete your account, from your settings at any time',
    ],
  },
  {
    icon: Server,
    title: 'The platform',
    points: [
      'A strict Content Security Policy and hardened HTTP security headers on every page',
      'Bot protection on sign-up, sign-in and public forms, and rate limits on every endpoint',
      'A web application firewall in front of our API',
      'Infrastructure secrets are kept encrypted, never in plain text in our code',
      'Round-the-clock monitoring, error tracking and alerting, and regular backups',
      'Our dependencies are audited for known vulnerabilities',
    ],
  },
  {
    icon: UserCheck,
    title: 'Our team',
    points: [
      'Staff can only do what their role allows, permission by permission',
      'Two-step verification is required for every staff account',
      'Staff actions, including views and exports of personal data, are recorded in a tamper-evident audit trail',
      'Personal data is hidden in the session recordings we use to improve the site',
    ],
  },
];

const IN_SCOPE = [
  'hireadda.in and www.hireadda.in: the website, the candidate, employer and vendor dashboards, and the installable app',
  'api.hireadda.in: our API, including the public partner API and outgoing webhooks',
  'Sign-in, sign-up, account recovery, two-step verification and passkeys',
  'Payments flows on our side (order creation, verification, invoices)',
  'Anything that exposes another person’s data, or lets someone act as someone else',
];

const OUT_OF_SCOPE = [
  'Third-party services we use (Razorpay, Cloudflare, Google, Meta, Microsoft, LinkedIn and other analytics or advertising tags, email providers): report to them directly',
  'Denial of service, load or stress testing, and anything that degrades the service for others',
  'Social engineering or phishing of our staff or users, and physical attacks',
  'Spam, and sending messages or invitations to people who didn’t ask for them',
  'Reports from automated scanners without a demonstrated, exploitable impact',
  'Missing security headers or best practices without a working exploit',
  'Clickjacking on pages with no sensitive action, self-XSS, and logout CSRF',
  'Rate limits on endpoints that change nothing sensitive',
  'Email domain settings (SPF, DKIM, DMARC) and user enumeration without further impact',
  'Issues that need an outdated browser, a rooted or jailbroken device, or physical access to a victim’s device',
  'Open redirects and content or text injection without a demonstrated security impact',
];

const RULES = [
  'Test only accounts you own, or accounts whose owner has given you written permission. Use test data.',
  'If you reach anyone else’s personal data, stop there: don’t view more than you need to prove the issue, don’t copy, keep or share it, and tell us straight away.',
  'Never change or delete data that isn’t yours, and don’t keep access (no backdoors, no persistence).',
  'Don’t disrupt the service: keep automated testing to at most one request per second per host, and stop if you notice errors or slowness.',
  'No spam, no social engineering, no physical testing, and no testing of third-party services.',
  'Keep the details confidential until we have fixed the issue, or until 90 days have passed, whichever comes first, unless we agree otherwise together.',
  'Follow the law. Don’t demand payment or make threats: that’s extortion, not research, and isn’t covered by this policy.',
];

const RESPONSE: { stage: string; target: string }[] = [
  { stage: 'We confirm we received your report', target: 'within 3 business days' },
  {
    stage: 'We tell you our first assessment (valid, severity, next steps)',
    target: 'within 7 business days',
  },
  { stage: 'We keep you updated', target: 'at least every 14 days until it’s fixed' },
  { stage: 'Critical issues fixed', target: 'aim: within 7 days' },
  { stage: 'High severity', target: 'aim: within 30 days' },
  { stage: 'Medium severity', target: 'aim: within 60 days' },
  { stage: 'Low severity', target: 'aim: within 90 days' },
];

const STAY_SAFE = [
  'Turn on two-step verification and add a passkey in your account’s security settings.',
  'Hire Adda will never ask for your password, sign-in code or OTP by phone, WhatsApp, SMS or email.',
  'Pay for plans only inside your Hire Adda account, through our Razorpay checkout. Never pay anyone who contacts you personally for a job.',
  'Be wary of any job that asks you for money, documents beyond what the role needs, or to move the conversation off the platform.',
  'Report a suspicious job or company with the Report button on its page, or write to us.',
];

function Section({
  id,
  icon: Icon,
  title,
  children,
}: {
  id: string;
  icon: typeof ShieldCheck;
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
  icon?: typeof CheckCircle2;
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

export default function SecurityPage() {
  return (
    <PublicLayout>
      <JsonLd id="jsonld-security" data={securityJsonLd} />

      {/* Hero */}
      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-4xl font-bold tracking-tight text-[var(--text)] sm:text-5xl">
              Security at Hire Adda
            </h1>
            <p className="mt-4 text-[var(--text-secondary)]">
              How we protect your account and your data, and how to tell us about a security problem
              you find.
            </p>
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              Last updated:{' '}
              <time dateTime={UPDATED_ISO} className="font-medium">
                {UPDATED_LABEL}
              </time>
            </p>
            <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <a
                href={`mailto:${SECURITY_EMAIL}?subject=${encodeURIComponent('Security report')}`}
                className="bg-primary hover:bg-primary-hover inline-flex w-full items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold text-white transition-colors sm:w-auto"
              >
                <Bug className="h-4 w-4" aria-hidden="true" />
                Report a vulnerability
              </a>
              <a
                href="/.well-known/security.txt"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-white px-5 py-2.5 text-sm font-semibold text-[var(--text)] transition-colors hover:bg-[var(--bg-secondary)] sm:w-auto"
              >
                security.txt
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Content */}
      <div className="bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-4xl space-y-14 px-4 sm:px-6 lg:px-8">
          {/* On this page */}
          <nav
            aria-label="On this page"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5"
          >
            <p className="text-sm font-semibold text-[var(--text)]">On this page</p>
            <ol className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
              {[
                ['#protection', 'How we protect you'],
                ['#disclosure', 'Reporting a vulnerability'],
                ['#scope', 'What’s in scope'],
                ['#rules', 'Rules of engagement'],
                ['#response', 'What you can expect from us'],
                ['#safe-harbour', 'Safe harbour'],
                ['#acknowledgements', 'Recognition'],
                ['#stay-safe', 'Staying safe on Hire Adda'],
                ['#contact', 'Contact'],
              ].map(([href, label]) => (
                <li key={href}>
                  <a href={href} className="text-[var(--primary)] hover:underline">
                    {label}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <Section id="protection" icon={ShieldCheck} title="How we protect you">
            <p>
              Hire Adda holds careers, hiring plans and contact details, so we treat security as
              part of the product. These are the protections in place today.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {PROTECTIONS.map((p) => (
                <div
                  key={p.title}
                  className="rounded-xl border border-[var(--border)] bg-white p-5"
                >
                  <h3 className="flex items-center gap-2 font-semibold text-[var(--text)]">
                    <p.icon className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                    {p.title}
                  </h3>
                  <div className="mt-3 text-sm">
                    <Bullets items={p.points} />
                  </div>
                </div>
              ))}
            </div>
            <p className="text-sm">
              How we collect and use personal data, and your rights over it, are set out in our{' '}
              <a href="/privacy" className="text-[var(--primary)] hover:underline">
                Privacy Policy
              </a>{' '}
              and{' '}
              <a href="/cookie-policy" className="text-[var(--primary)] hover:underline">
                Cookie Policy
              </a>
              .
            </p>
          </Section>

          <Section id="disclosure" icon={Bug} title="Reporting a vulnerability">
            <p>
              If you believe you’ve found a security vulnerability in Hire Adda, please tell us. We
              welcome reports from everyone (researchers, customers and the curious alike) and we
              work with reporters to fix issues quickly and credit them.
            </p>
            <p>
              Email{' '}
              <a
                href={`mailto:${SECURITY_EMAIL}`}
                className="font-medium text-[var(--primary)] hover:underline"
              >
                {SECURITY_EMAIL}
              </a>{' '}
              with “Security report” in the subject, in English or Hindi. Please include:
            </p>
            <Bullets
              icon={Mail}
              tone="text-[var(--primary)]"
              items={[
                'What the vulnerability is, and its impact: what an attacker could do with it',
                'The affected page, endpoint or feature (the URL, the request, the parameter)',
                'Step-by-step instructions to reproduce it, with screenshots, a video or a proof of concept',
                'The accounts you used for testing (never another person’s credentials or data)',
                'How you’d like to be credited, if at all',
              ]}
            />
            <p>
              Please don’t include anyone else’s personal data in your report. If a proof needs it,
              describe it instead and we’ll confirm on our side.
            </p>
          </Section>

          <Section id="scope" icon={CheckCircle2} title="What’s in scope">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--border)] bg-white p-5">
                <h3 className="font-semibold text-[var(--text)]">In scope</h3>
                <div className="mt-3 text-sm">
                  <Bullets items={IN_SCOPE} />
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-white p-5">
                <h3 className="font-semibold text-[var(--text)]">Out of scope</h3>
                <div className="mt-3 text-sm">
                  <Bullets items={OUT_OF_SCOPE} icon={XCircle} tone="text-error" />
                </div>
              </div>
            </div>
          </Section>

          <Section id="rules" icon={AlertTriangle} title="Rules of engagement">
            <p>To be covered by this policy and its safe harbour, please:</p>
            <Bullets items={RULES} />
          </Section>

          <Section id="response" icon={Clock} title="What you can expect from us">
            <div className="-mx-4 overflow-x-auto sm:mx-0">
              <table className="w-full min-w-[480px] border-separate border-spacing-0 overflow-hidden rounded-xl border border-[var(--border)] text-sm">
                <thead className="bg-[var(--bg-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-semibold text-[var(--text)]">
                      Stage
                    </th>
                    <th className="px-4 py-2.5 text-left font-semibold text-[var(--text)]">When</th>
                  </tr>
                </thead>
                <tbody>
                  {RESPONSE.map((r) => (
                    <tr key={r.stage}>
                      <td className="border-t border-[var(--border)] px-4 py-2.5">{r.stage}</td>
                      <td className="border-t border-[var(--border)] px-4 py-2.5 whitespace-nowrap">
                        {r.target}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              We judge severity by the real impact on people and their data. When the fix is out, we
              tell you, and we agree with you when and how the issue can be talked about publicly.
              If we can’t fix something within the target, we explain why and keep you informed.
            </p>
          </Section>

          <Section id="safe-harbour" icon={Scale} title="Safe harbour">
            <p>
              When you research and report in good faith and in line with this policy, we consider
              your research to be authorised. Specifically:
            </p>
            <Bullets
              items={[
                'We won’t take legal action against you, or ask law enforcement to act against you, for that research, including under the Information Technology Act, 2000.',
                'If someone else takes legal action against you for research that followed this policy, we will make it known that your research was authorised by us.',
                'We won’t treat accidental, good-faith access to data beyond what you meant to reach as a violation, provided you stopped, didn’t keep or share the data, and told us promptly.',
                'Where a rule here conflicts with our Terms of Service for the purpose of security research, this policy applies.',
              ]}
            />
            <p className="text-sm">
              This safe harbour covers Hire Adda’s own systems only; it can’t authorise testing of
              third-party services. If you aren’t sure whether something is allowed, ask us at{' '}
              <a
                href={`mailto:${SECURITY_EMAIL}`}
                className="text-[var(--primary)] hover:underline"
              >
                {SECURITY_EMAIL}
              </a>{' '}
              before you go further.
            </p>
          </Section>

          <Section id="acknowledgements" icon={Award} title="Recognition">
            <p>
              We don’t run a paid bug bounty at the moment. With your permission, we thank everyone
              who reports a valid issue here, once it’s fixed.
            </p>
            <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg-secondary)] p-5 text-sm">
              <p className="font-medium text-[var(--text)]">Hall of thanks</p>
              <p className="mt-1">No reports have been published yet. Yours could be the first.</p>
            </div>
          </Section>

          <Section id="stay-safe" icon={UserCheck} title="Staying safe on Hire Adda">
            <Bullets items={STAY_SAFE} />
          </Section>

          <Section id="contact" icon={Mail} title="Contact">
            <ul className="space-y-2 text-sm">
              <li>
                Security vulnerabilities:{' '}
                <a
                  href={`mailto:${SECURITY_EMAIL}`}
                  className="font-medium text-[var(--primary)] hover:underline"
                >
                  {SECURITY_EMAIL}
                </a>
              </li>
              <li>
                Personal data and privacy requests:{' '}
                <a
                  href="mailto:privacy@hireadda.in"
                  className="font-medium text-[var(--primary)] hover:underline"
                >
                  privacy@hireadda.in
                </a>
              </li>
              <li>
                Help with your account:{' '}
                <a href="/contact" className="font-medium text-[var(--primary)] hover:underline">
                  contact our support team
                </a>
              </li>
              <li>
                Machine-readable contact details:{' '}
                <a
                  href="/.well-known/security.txt"
                  className="font-medium text-[var(--primary)] hover:underline"
                >
                  /.well-known/security.txt
                </a>
              </li>
            </ul>
          </Section>

          <div className="border-t border-[var(--border)] pt-6">
            <p className="text-sm text-[var(--text-muted)]">
              This page is effective as of November 12, 2026 and is reviewed at least once a year.
              Opportunity Makers Group is registered under the laws of India with its registered
              office in Chandigarh.
            </p>
          </div>
        </div>
      </div>

      {/* Breadcrumbs — bottom placement, narrow rail. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Security' }]} withSchema={false} />
        </div>
      </div>
    </PublicLayout>
  );
}
