import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Flag,
  HeartHandshake,
  Mail,
  Megaphone,
  PhoneCall,
  ShieldAlert,
  Star,
  UserX,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import PublicLayout from '@/components/layout/PublicLayout';
import JsonLd from '@/components/seo/JsonLd';
import { ROUTES } from '@/constants/routes';
import { communityOn } from '@/lib/community/switch';
import { breadcrumbSchema, graph, webPageSchema } from '@/lib/json-ld';
import { cn } from '@/lib/utils';

/**
 * Community Guidelines (docs/community-feed/PLAN.md D15): spotting a fake
 * job, reporting, getting details removed, and the rules for reviews. The
 * company review form links here. The parts about the community feed are
 * only here while it's on (D17).
 *
 * These are promises. Keep them true if what the site does changes.
 */

const UPDATED = { date: '2026-12-01', text: 'December 2026' };
const NAME = 'Community Guidelines';
const ABOUT =
  'How to spot a fake job, report something that looks wrong, get your personal details removed, and write a fair company review on Hire Adda.';

export const metadata: Metadata = buildMetadata({
  title: NAME,
  description: ABOUT,
  url: ROUTES.PUBLIC.COMMUNITY_GUIDELINES,
  keywords: [
    'fake job signs',
    'job scam india',
    'report a fake job',
    'company review rules',
    'hire adda community guidelines',
  ],
});

const jsonLd = graph(
  webPageSchema({
    url: ROUTES.PUBLIC.COMMUNITY_GUIDELINES,
    name: NAME,
    description: ABOUT,
    dateModified: UPDATED.date,
    speakableCssSelectors: ['h1', '[data-speakable]'],
  }),
  breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: NAME, url: ROUTES.PUBLIC.COMMUNITY_GUIDELINES },
  ]),
);

const FAKE_SIGNS = [
  'They ask you to pay: for registration, an interview, training, a uniform, a laptop or a “refundable” deposit.',
  'They ask for a one-time code (OTP), your UPI PIN, your bank details or your original documents.',
  'They rush you, such as “pay today or you’ll lose the job”.',
  'They won’t tell you the company’s name or address.',
  'You get an offer without an interview, or the pay is far more than usual for the work.',
  'They say they’re from a well-known company, but use a personal email address, or a website address with a small spelling change.',
  'They ask you to meet alone, or somewhere that isn’t the company’s office.',
];

const STAY_SAFE = [
  'Find the company’s own website or phone number yourself, and check that the job is real.',
  'Before a walk-in or interview, tell someone where you’re going and when you’ll be back.',
  'Give copies of your documents, never the originals.',
  'Don’t install an app or share your screen because a recruiter asks you to.',
];

const REVIEW_DO = [
  'Review a company only if you’ve worked there.',
  'Write about your own experience, good or bad, and be fair.',
  'Write one review for each company.',
];

const REVIEW_DONT = [
  'Don’t name other people, or share anyone’s phone number, email or other personal details.',
  'Don’t use abusive, hateful or threatening words.',
  'Don’t share anything confidential, such as client names, passwords or unreleased plans.',
  'Don’t advertise, add lots of links, or copy someone else’s review.',
  'Don’t review a company if you help to manage its Hire Adda account, or if you’ve been paid to.',
];

const link = 'text-primary font-medium underline underline-offset-2';

function Email({ to }: { to: string }) {
  return (
    <a href={`mailto:${to}`} className={cn(link, '[overflow-wrap:anywhere]')}>
      {to}
    </a>
  );
}

function List({
  items,
  icon: Icon = CheckCircle2,
  tone = 'text-green-700',
}: {
  items: string[];
  icon?: LucideIcon;
  tone?: string;
}) {
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item} className="flex gap-2.5">
          <Icon className={cn('mt-1 h-4 w-4 shrink-0', tone)} aria-hidden="true" />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
}

interface Part {
  id: string;
  icon: LucideIcon;
  title: string;
  content: ReactNode;
}

/** The page's parts, in order. `feedOn`: the community feed is on. */
function partsOf(feedOn: boolean): Part[] {
  const feed = (
    <Link href={ROUTES.PUBLIC.COMMUNITY} className={link}>
      Community Feed
    </Link>
  );
  return [
    ...(feedOn
      ? [
          {
            id: 'what-we-post',
            icon: Megaphone,
            title: 'What we post on the Community Feed',
            content: (
              <>
                <p>
                  The Hire Adda team posts hiring requirements, walk-ins and other hiring news on
                  the {feed}. Many are passed on from recruiters, employers and job groups. We don’t
                  confirm every post with the employer, so check the details yourself before you
                  apply.
                </p>
                <List
                  items={[
                    'Before a post goes live, we check whether it asks job seekers for money or identity documents.',
                    'Each post shows who shared it, and when.',
                    'Once a requirement closes, its contact and apply buttons are removed.',
                  ]}
                />
                <p>
                  A recruiter’s contact details are there so that you can ask about the job or
                  apply. Please don’t use them for anything else, such as selling something or
                  adding them to a list.
                </p>
              </>
            ),
          },
        ]
      : []),
    {
      id: 'fake-jobs',
      icon: ShieldAlert,
      title: 'How to spot a fake job',
      content: (
        <>
          <p data-speakable="true">
            <strong className="text-[var(--text)]">Never pay to get a job.</strong> Genuine
            employers don’t charge for a job or an interview. Hire Adda never charges you to apply,
            and never asks for your password or a one-time code by phone, WhatsApp, SMS or email.
          </p>
          <h3 className="font-semibold text-[var(--text)]">Warning signs</h3>
          <List items={FAKE_SIGNS} icon={AlertTriangle} tone="text-amber-700" />
          <h3 className="font-semibold text-[var(--text)]">To stay safe</h3>
          <List items={STAY_SAFE} />
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-950">
            <p className="flex items-center gap-2 font-semibold">
              <PhoneCall className="h-4 w-4 shrink-0" aria-hidden="true" />
              Lost money, or shared your bank details?
            </p>
            <p className="mt-1.5">
              Tell your bank straight away. Then call the national cyber crime helpline on{' '}
              <a
                href="tel:1930"
                data-track-target="other"
                className="font-semibold underline underline-offset-2"
              >
                1930
              </a>
              , or report it at{' '}
              <a
                href="https://cybercrime.gov.in"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline underline-offset-2"
              >
                cybercrime.gov.in
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              . The sooner you report it, the better the chance of stopping the payment.
            </p>
          </div>
        </>
      ),
    },
    {
      id: 'report',
      icon: Flag,
      title: 'How to report something',
      content: (
        <>
          <ul className="space-y-3">
            {feedOn && (
              <li>
                <strong className="text-[var(--text)]">A Community Feed post:</strong> open the
                post’s menu, choose <em>Report this post</em>, and tell us what’s wrong. You don’t
                need an account.
              </li>
            )}
            <li>
              <strong className="text-[var(--text)]">A job:</strong> use the Report button on the
              job’s page.
            </li>
            <li>
              <strong className="text-[var(--text)]">A company review:</strong> email{' '}
              <Email to="support@hireadda.in" /> with a link to the review, and tell us what’s
              wrong. Employers can also report a review of their company from their dashboard.
            </li>
          </ul>
          <p>
            Our team looks at every report. If something breaks these guidelines, we correct it or
            take it down. For a job or review, we may also restrict the account behind it.
          </p>
        </>
      ),
    },
    {
      id: 'remove-details',
      icon: UserX,
      title: 'How to get your details removed',
      content: (
        <>
          {feedOn && (
            <>
              <p>
                <strong className="text-[var(--text)]">From a Community Feed post:</strong> open the
                post’s menu and choose <em>Ask to remove my details</em>. Add your email address so
                that we can reply.
              </p>
              <p>
                We check that the details are yours first, so that nobody else can have them
                removed. Then we delete them from the post and its earlier versions, and stop them
                being posted again.
              </p>
            </>
          )}
          <p>
            {feedOn ? 'From anywhere else on Hire Adda, email ' : 'Email '}
            <Email to="privacy@hireadda.in" /> with a link to the page and the details you’d like
            removed. Our{' '}
            <Link href={ROUTES.PUBLIC.PRIVACY} className={link}>
              Privacy Policy
            </Link>{' '}
            explains your rights over your personal data.
          </p>
        </>
      ),
    },
    {
      id: 'reviews',
      icon: Star,
      title: 'Rules for company reviews',
      content: (
        <>
          <p>
            Reviews help people decide where to work. They’re published without your name, and the
            company isn’t told who wrote them.
          </p>
          <h3 className="font-semibold text-[var(--text)]">Please do</h3>
          <List items={REVIEW_DO} />
          <h3 className="font-semibold text-[var(--text)]">Please don’t</h3>
          <List items={REVIEW_DONT} icon={XCircle} tone="text-red-700" />
          <p>
            A review shows the job title, department and location you enter. Think about whether
            they could point to you.
          </p>
          <p>
            Some reviews are held until our team has checked them, such as ones with abusive words,
            a phone number, or a GST or PAN number. We remove reviews that break these rules. We
            don’t remove a fair review just because it’s negative.
          </p>
          <p>
            Ready to share yours?{' '}
            <Link href="/reviews/write" className={link}>
              Write a review
            </Link>
          </p>
        </>
      ),
    },
    {
      id: 'contact',
      icon: Mail,
      title: 'Questions',
      content: (
        <p>
          Email <Email to="support@hireadda.in" />, or use our{' '}
          <Link href={ROUTES.PUBLIC.CONTACT} className={link}>
            contact page
          </Link>
          . Our{' '}
          <Link href={ROUTES.PUBLIC.TERMS} className={link}>
            Terms of Service
          </Link>{' '}
          also apply whenever you use Hire Adda.
        </p>
      ),
    },
  ];
}

export default async function CommunityGuidelinesPage() {
  const parts = partsOf(await communityOn());
  return (
    <PublicLayout>
      <JsonLd id="jsonld-community-guidelines" data={jsonLd} />

      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8 [@media(max-height:500px)]:py-6">
          <div className="mx-auto max-w-3xl text-center">
            <div className="bg-primary-light mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl">
              <HeartHandshake className="text-primary h-7 w-7" aria-hidden="true" />
            </div>
            <h1 className="text-3xl font-bold tracking-tight [overflow-wrap:anywhere] text-[var(--text)] sm:text-5xl">
              {NAME}
            </h1>
            <p
              data-speakable="true"
              className="mt-4 leading-relaxed text-[var(--text-secondary)] sm:text-lg"
            >
              How to stay safe while you look for a job, tell us when something’s wrong, and write
              reviews that help other people.
            </p>
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              Last updated:{' '}
              <time dateTime={UPDATED.date} className="font-medium">
                {UPDATED.text}
              </time>
            </p>
          </div>
        </div>
      </section>

      <div className="bg-white py-10 sm:py-14">
        <div className="mx-auto max-w-4xl space-y-12 px-4 sm:px-6 lg:px-8">
          <nav
            aria-label="On this page"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4 sm:p-5"
          >
            <p className="text-sm font-semibold text-[var(--text)]">On this page</p>
            <ol className="mt-1 grid gap-x-6 text-sm sm:grid-cols-2">
              {parts.map(({ id, title }) => (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    className="text-primary inline-flex min-h-11 items-center rounded-sm hover:underline sm:pointer-fine:min-h-9"
                  >
                    {title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          {parts.map(({ id, icon: Icon, title, content }) => (
            <section key={id} id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-28">
              <h2
                id={`${id}-heading`}
                className="flex items-start gap-2.5 text-xl font-semibold text-[var(--text)] sm:text-2xl"
              >
                <Icon
                  className="text-primary mt-0.5 h-5 w-5 shrink-0 sm:h-6 sm:w-6"
                  aria-hidden="true"
                />
                {title}
              </h2>
              <div className="mt-4 space-y-4 leading-relaxed text-[var(--text-secondary)]">
                {content}
              </div>
            </section>
          ))}
        </div>
      </div>

      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: NAME }]} withSchema={false} />
        </div>
      </div>
    </PublicLayout>
  );
}
