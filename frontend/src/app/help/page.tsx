'use client';

import Breadcrumbs from '@/components/common/Breadcrumbs';
import PublicLayout from '@/components/layout/PublicLayout';
import JsonLd from '@/components/seo/JsonLd';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import { motion } from 'framer-motion';
import { useAuthStore } from '@/store/auth.store';
import { ROUTES } from '@/constants/routes';
import { articleSchema, breadcrumbSchema, faqPageSchema, graph } from '@/lib/json-ld';
import {
  ArrowRight,
  Briefcase,
  ChevronDown,
  Mail,
  MessageCircle,
  Phone,
  Search,
  TicketCheck,
  TextSearch,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import Fuse from 'fuse.js';
import { useId, useMemo, useState } from 'react';
import {
  CATEGORY_LABELS,
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  getFaqsForLocale,
  type FaqCategory,
  type FaqEntry,
  type LocaleCode,
} from '@/data/faqs';
import { useFaqLocale } from '@/hooks/use-faq-locale';
import {
  GENERIC_HELPLINE,
  GENERIC_HELPLINE_HOURS,
  SUPPORT_EMAIL,
  WHATSAPP_AVAILABILITY,
  WHATSAPP_SUPPORT,
} from '@/constants/support';
import TollFreeBadge from '@/components/support/TollFreeBadge';
import BrandIcon, { type BrandIconName } from '@/components/common/BrandIcon';
import SearchField from '@/components/ui/SearchField';

type CategoryTab = 'all' | FaqCategory;

/** Questions revealed per "Load more" click on /help. */
const HELP_FAQ_BATCH = 10;

/**
 * Channels in the "Still Need Help?" grid. Each renders as ONE full-card
 * link — the whole card is the tap target (not just the address text), which
 * matters most on mobile — with a channel-specific accent, an equal-height
 * body and a CTA row pinned to the bottom so all four line up.
 */
interface SupportChannel {
  key: string;
  title: string;
  /** Primary value the user acts on (address / number / one-liner). */
  detail: string;
  /** Supporting context lines under the value. */
  meta: string[];
  href: string;
  /** Visible action label — doubles as the affordance, so no tooltip needed. */
  cta: string;
  /** Internal route → next/link. */
  internal?: boolean;
  /** Opens a new tab — external web destinations only (not mailto:/tel:). */
  newTab?: boolean;
  icon?: LucideIcon;
  /** Brand glyph, takes precedence over `icon`. */
  brand?: BrandIconName;
  /** Tailwind gradient for the icon badge. */
  badge: string;
  /** Accent bar colour revealed on hover. */
  bar: string;
  tollFree?: boolean;
}

const SUPPORT_CHANNELS: SupportChannel[] = [
  {
    key: 'email',
    title: 'Email Support',
    detail: SUPPORT_EMAIL,
    meta: ['Response within 24 hours'],
    href: `mailto:${SUPPORT_EMAIL}`,
    cta: 'Send an email',
    icon: Mail,
    badge: 'from-blue-500 to-indigo-600',
    bar: 'bg-blue-500',
  },
  {
    key: 'phone',
    title: 'Phone Support',
    detail: GENERIC_HELPLINE.display,
    meta: [GENERIC_HELPLINE_HOURS],
    href: GENERIC_HELPLINE.href,
    cta: 'Call now',
    icon: Phone,
    badge: 'from-sky-500 to-blue-600',
    bar: 'bg-sky-500',
    tollFree: GENERIC_HELPLINE.tollFree,
  },
  {
    key: 'whatsapp',
    title: 'WhatsApp Support',
    detail: WHATSAPP_SUPPORT.display,
    meta: [WHATSAPP_AVAILABILITY, 'Chat with us — we reply during office hours'],
    href: WHATSAPP_SUPPORT.href,
    cta: 'Chat on WhatsApp',
    newTab: true,
    brand: 'whatsapp',
    badge: 'from-[#25D366] to-[#128C7E]',
    bar: 'bg-[#25D366]',
  },
  {
    key: 'form',
    title: 'Contact Form',
    detail: 'Send a detailed message',
    meta: ['Get a ticket number to track your request'],
    href: '/contact',
    cta: 'Open contact form',
    internal: true,
    icon: MessageCircle,
    badge: 'from-violet-500 to-purple-600',
    bar: 'bg-violet-500',
  },
];

const SUPPORT_CARD_CLASS =
  'group relative flex h-full flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-white p-6 text-center shadow-sm transition-all duration-300 hover:-translate-y-1.5 hover:border-[var(--primary)]/30 hover:shadow-xl';

const TABS: { key: CategoryTab; label: Record<LocaleCode, string> }[] = [
  {
    key: 'all',
    label: { en: 'All', hi: 'सभी', ta: 'அனைத்தும்', te: 'అన్నీ', bn: 'সব', mr: 'सर्व' },
  },
  { key: 'general', label: CATEGORY_LABELS.general },
  { key: 'candidates', label: CATEGORY_LABELS.candidates },
  { key: 'employers', label: CATEGORY_LABELS.employers },
  { key: 'vendors', label: CATEGORY_LABELS.vendors },
  { key: 'billing-payments', label: CATEGORY_LABELS['billing-payments'] },
  { key: 'account-security', label: CATEGORY_LABELS['account-security'] },
];

export default function HelpPage() {
  const { locale, setLocale } = useFaqLocale();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<CategoryTab>('all');
  const [openItems, setOpenItems] = useState<Set<string>>(new Set());
  // Questions shown before the "Load more" button. The full corpus is ~79
  // entries, which is a lot to show at once; the rest are in the page, hidden.
  const [shownCount, setShownCount] = useState(HELP_FAQ_BATCH);
  // Ties each question's button to its answer (aria-controls)
  const uid = useId();
  const user = useAuthStore((s) => s.user);
  const isStaff = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';
  const supportHref = isStaff
    ? ROUTES.ADMIN.TICKETS
    : user?.role === 'EMPLOYER'
      ? ROUTES.EMPLOYER.HELP
      : ROUTES.CANDIDATE.HELP;

  const allFaqs = useMemo<FaqEntry[]>(() => getFaqsForLocale(locale), [locale]);

  const fuse = useMemo(
    () =>
      new Fuse(allFaqs, {
        keys: [
          { name: 'question', weight: 0.5 },
          { name: 'answer', weight: 0.2 },
          { name: 'keywords', weight: 0.3 },
        ],
        threshold: 0.4,
        includeScore: true,
        minMatchCharLength: 2,
      }),
    [allFaqs],
  );

  // Apply tab filter then search.
  const filteredFaqs = useMemo<FaqEntry[]>(() => {
    const tabbed = activeTab === 'all' ? allFaqs : allFaqs.filter((f) => f.category === activeTab);
    const q = searchQuery.trim();
    if (!q) return tabbed;
    // Restrict the fuzzy search to tab-filtered IDs so the search respects
    // the tab. Build an id-set for O(1) lookups.
    const allowed = new Set(tabbed.map((f) => f.id));
    return fuse
      .search(q)
      .map((r) => r.item)
      .filter((f) => allowed.has(f.id));
  }, [activeTab, allFaqs, searchQuery, fuse]);

  // Show the first `shownCount` matches; the rest stay in the page, hidden
  // (`hidden` per item below), so crawlers read every question the JSON-LD
  // lists. Comparing against the count (rather than resetting it from an
  // effect when the tab/search changes) keeps this in sync automatically: a
  // narrower filter simply shows everything it matched.
  const shownFaqCount = Math.min(shownCount, filteredFaqs.length);
  const remainingFaqCount = filteredFaqs.length - shownFaqCount;

  const toggleItem = (id: string) => {
    setOpenItems((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // JSON-LD: full FAQPage with every visible FAQ. We always emit the
  // English corpus in the schema (search engines crawl one canonical
  // language; hreflang on the URL signals translations). FAQs are kept in
  // a single graph alongside Article + Breadcrumb schema for E-A-T.
  const englishFaqs = useMemo(() => getFaqsForLocale(DEFAULT_LOCALE), []);
  const helpJsonLd = useMemo(
    () =>
      graph(
        faqPageSchema(englishFaqs.map((f) => ({ question: f.question, answer: f.answer }))),
        articleSchema({
          url: '/help',
          headline: 'Hire Adda Help Center — Frequently Asked Questions',
          description:
            'Curated answers to the most common questions about using Hire Adda — account setup, job search, applications, password reset, billing, and more.',
          datePublished: '2026-01-01T00:00:00+05:30',
          dateModified: '2026-04-01T00:00:00+05:30',
          authorName: 'Hire Adda Editorial Team',
          authorUrl: '/about',
          articleSection: 'Help & Support',
          keywords: ['help', 'FAQ', 'support', 'job search help', 'employer help', 'billing'],
          speakableCssSelectors: ['h1', '.hero-subtitle'],
        }),
        breadcrumbSchema([
          { name: 'Home', url: '/' },
          { name: 'Help & FAQ', url: '/help' },
        ]),
      ),
    [englishFaqs],
  );

  return (
    <PublicLayout>
      <JsonLd id="jsonld-help" data={helpJsonLd} />

      {/* Hero */}
      <section className="bg-primary-50 under-public-header relative overflow-hidden">
        {/* Subtle decorative background — faint help/support motifs ghosted
            toward the edges with a bright, clean center, so the centered
            heading, byline and search bar stay perfectly legible. The
            centered content position is intentionally unchanged. */}
        <Image
          src="/images/help-hero-v2.jpg"
          alt=""
          aria-hidden="true"
          fill
          priority
          sizes="100vw"
          className="object-cover object-center"
        />
        {/* Soft white glow over the center only — keeps the text and search
            field crisp while the faint edge decorations stay visible. Lighter
            since 24 Nov 2026 (0.25, was 0.6): the image is pale already and
            the stronger glow washed the banner out. This page only. */}
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 65% 55% at 50% 45%, rgba(255,255,255,0.25), rgba(255,255,255,0) 75%)',
          }}
        />
        {/* Top scrim for the overlaying header. At scroll-top the public
            header is transparent and sits over this photograph; the left→right
            wash above only protects the left side, so the nav links and auth
            buttons on the right would land on raw image. This 80px veil keeps
            the whole bar legible and stops exactly where the header ends, so
            the composition below it is untouched. */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-white via-white/75 to-transparent"
        />
        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-4xl font-bold tracking-tight text-[var(--text)] sm:text-5xl">
              Help <span className="text-primary">Center</span>
            </h1>
            <p className="hero-subtitle mx-auto mt-6 max-w-2xl text-lg text-[var(--text-secondary)]">
              Find answers to common questions about using Hire Adda. Can&apos;t find what
              you&apos;re looking for? Contact our support team.
            </p>

            {/* E-A-T signals — author byline, last-reviewed, reviewer team. */}
            <div className="mx-auto mt-6 flex max-w-2xl flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
              <span>
                By{' '}
                <Link href="/about" className="text-primary underline underline-offset-2">
                  Hire Adda Editorial Team
                </Link>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Last reviewed: <time dateTime="2026-04-01">April 1, 2026</time>
              </span>
              <span aria-hidden="true">·</span>
              <span>Reviewed by Support &amp; Trust team</span>
            </div>

            {/* Search + Language picker row */}
            <div className="mx-auto mt-8 grid max-w-3xl gap-3 sm:grid-cols-[1fr_auto]">
              <div className="relative">
                <SearchField
                  leftIcon={<Search className="ml-1 h-5 w-5" />}
                  placeholder='Try "forgot password", "GST invoice", "post a job"...'
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="focus:border-primary focus:ring-primary/20 h-12 w-full rounded-xl border border-[var(--border)] bg-white pr-4 pl-12 text-[var(--text)] shadow-sm transition-colors duration-200 placeholder:text-[var(--text-muted)] focus:ring-2 focus:outline-none"
                  aria-label="Search FAQs"
                />
                {/* Gives way to the clear (X) button once there's text */}
                {!searchQuery && (
                  <span className="text-primary pointer-events-none absolute top-1/2 right-3 inline-flex -translate-y-1/2 items-center gap-1 bg-white pl-2 text-xs font-medium">
                    <TextSearch className="h-3.5 w-3.5" />
                    Smart search
                  </span>
                )}
              </div>
              {/* Language switcher — uses the shared custom Select
                  instead of the native dropdown so styling /
                  caret-rotation / open-state ring match every other
                  form control on the site. `min-w-[160px]` keeps the
                  trigger wide enough that the longest native label
                  (e.g. "മലയാളം") doesn't truncate.
                  The visually-hidden <label htmlFor> gives the
                  trigger button an accessible name for screen
                  readers without printing visible label chrome. */}
              <div className="min-w-[160px]">
                <label htmlFor="help-language-select" className="sr-only">
                  Language
                </label>
                <Select
                  id="help-language-select"
                  value={locale}
                  onChange={(v) => setLocale(v as LocaleCode)}
                  options={SUPPORTED_LOCALES.map((l) => ({
                    value: l.code,
                    label: l.nativeLabel,
                  }))}
                  size="lg"
                  clearable={false}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Tabbed FAQ Section */}
      <section className="bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          {/* Tabs */}
          <div className="mb-8 flex flex-wrap gap-2 border-b border-[var(--border)] pb-1">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.key;
              const count =
                tab.key === 'all'
                  ? allFaqs.length
                  : allFaqs.filter((f) => f.category === tab.key).length;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'border-primary text-primary'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text)]'
                  }`}
                >
                  {tab.label[locale]}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                      isActive
                        ? 'bg-primary-light text-primary'
                        : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mb-6 flex items-baseline justify-between">
            <h2 className="text-2xl font-bold text-[var(--text)]">
              {activeTab === 'all'
                ? 'Frequently Asked Questions'
                : TABS.find((t) => t.key === activeTab)?.label[locale]}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {filteredFaqs.length === 0
                ? 'No results found. Try a different search term.'
                : remainingFaqCount > 0
                  ? `Showing ${shownFaqCount} of ${filteredFaqs.length} questions`
                  : `${filteredFaqs.length} ${filteredFaqs.length === 1 ? 'question' : 'questions'}`}
            </p>
          </div>

          {/* Flex gap rather than space-y, so the questions hidden past "Load
              more" leave no stray margin under the last one shown */}
          <div className="flex flex-col gap-3">
            {filteredFaqs.map((faq, index) => {
              const isOpen = openItems.has(faq.id);
              const answerId = `${uid}-answer-${faq.id}`;
              return (
                <div
                  key={faq.id}
                  id={`faq-${faq.id}`}
                  // Past "Load more": in the page for crawlers, not shown yet
                  hidden={index >= shownCount}
                  className="rounded-xl border border-[var(--border)] bg-white transition-shadow hover:shadow-sm"
                >
                  <button
                    type="button"
                    onClick={() => toggleItem(faq.id)}
                    aria-expanded={isOpen}
                    aria-controls={answerId}
                    className="flex w-full items-start justify-between gap-4 px-6 py-4 text-left"
                  >
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                        {CATEGORY_LABELS[faq.category][locale]}
                      </p>
                      <p className="mt-0.5 font-medium text-[var(--text)]">{faq.question}</p>
                    </div>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-[var(--text-muted)] transition-transform duration-300 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {/* Animated collapse — height + opacity tween via
                      framer-motion. height: 0 → auto needs
                      `overflow: hidden` on the motion wrapper so the
                      inner content doesn't bleed out during the
                      transition. The custom cubic-bezier is the
                      Material "decelerated-easing" curve — feels
                      smooth without being sluggish. Opacity fades
                      slightly faster than height grows so the text
                      is fully readable by the time the height
                      settles. Always mounted: a closed answer is zero
                      height and inert, not absent, so it is in the page
                      HTML that crawlers read. */}
                  <motion.div
                    id={answerId}
                    initial={false}
                    animate={isOpen ? { height: 'auto', opacity: 1 } : { height: 0, opacity: 0 }}
                    transition={{
                      height: { duration: 0.3, ease: [0.04, 0.62, 0.23, 0.98] },
                      opacity: { duration: 0.2, ease: 'easeOut' },
                    }}
                    style={{ overflow: 'hidden' }}
                    inert={!isOpen}
                  >
                    <div className="border-t border-[var(--border)] px-6 py-4">
                      <p className="leading-relaxed text-[var(--text-secondary)]">{faq.answer}</p>
                    </div>
                  </motion.div>
                </div>
              );
            })}
          </div>

          {/* Load more — the corpus is ~79 questions, so only the first batch
              shows up-front. The FAQPage JSON-LD is built from the FULL
              English corpus (see `englishFaqs` above), and every question is
              in the page too, the ones past this button hidden until clicked. */}
          {remainingFaqCount > 0 && (
            <div className="mt-6 text-center">
              <button
                type="button"
                onClick={() => setShownCount((n) => n + HELP_FAQ_BATCH)}
                className="hover:border-primary hover:text-primary inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-white px-5 py-2.5 text-sm font-semibold text-[var(--text)] transition-colors"
              >
                Load {Math.min(remainingFaqCount, HELP_FAQ_BATCH)} more
                <span className="text-[var(--text-muted)]">({remainingFaqCount} left)</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Logged-in User Ticket Section (staff get the ticket queue) */}
      {user && (
        <section className="border-t border-[var(--border)] bg-white py-12">
          <div className="mx-auto max-w-3xl px-4 text-center sm:px-6 lg:px-8">
            <div className="bg-primary-light mx-auto flex h-14 w-14 items-center justify-center rounded-xl">
              <TicketCheck className="text-primary h-7 w-7" />
            </div>
            <h2 className="mt-4 text-xl font-bold text-[var(--text)]">
              {isStaff ? 'Support Desk' : 'Need Personalized Support?'}
            </h2>
            <p className="mt-2 text-[var(--text-secondary)]">
              {isStaff
                ? 'Tickets from candidates, employers and visitors are waiting in the queue.'
                : 'Create a support ticket to track your issue and get a dedicated response from our team.'}
            </p>
            <Tooltip
              content={
                isStaff
                  ? 'Open the support ticket queue'
                  : 'View your support tickets and create new ones'
              }
            >
              <Link href={supportHref} className="mt-4 inline-block">
                <Button size="lg">
                  {isStaff ? 'Open the Ticket Queue' : 'Go to My Support Dashboard'}
                </Button>
              </Link>
            </Tooltip>
          </div>
        </section>
      )}

      {/* Support Contact Section */}
      <section className="border-t border-[var(--border)] bg-[var(--bg-secondary)] py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-10 text-center">
            <h2 className="text-2xl font-bold text-[var(--text)] sm:text-3xl">Still Need Help?</h2>
            <p className="mx-auto mt-3 max-w-xl text-[var(--text-secondary)]">
              Our support team is ready to assist you. Reach out through any of the channels below.
            </p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {SUPPORT_CHANNELS.map((channel) => {
              const Icon = channel.icon;
              const inner = (
                <>
                  {/* Accent bar — wipes in on hover */}
                  <span
                    aria-hidden="true"
                    className={`absolute inset-x-0 top-0 h-1 origin-left scale-x-0 transition-transform duration-300 group-hover:scale-x-100 ${channel.bar}`}
                  />

                  {/* Gradient icon badge */}
                  <div
                    className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-sm ring-1 ring-black/5 transition-transform duration-300 group-hover:scale-110 ${channel.badge}`}
                  >
                    {channel.brand ? (
                      <BrandIcon name={channel.brand} className="h-7 w-7" />
                    ) : Icon ? (
                      <Icon className="h-7 w-7" aria-hidden="true" />
                    ) : null}
                  </div>

                  <h3 className="mt-4 font-semibold text-[var(--text)]">{channel.title}</h3>
                  <p className="group-hover:text-primary mt-1.5 text-sm font-semibold break-words text-[var(--text)] transition-colors">
                    {channel.detail}
                  </p>

                  {channel.tollFree && (
                    <div className="mt-2">
                      <TollFreeBadge size="xs" />
                    </div>
                  )}

                  <div className="mt-2 space-y-0.5">
                    {channel.meta.map((line) => (
                      <p key={line} className="text-xs leading-relaxed text-[var(--text-muted)]">
                        {line}
                      </p>
                    ))}
                  </div>

                  {/* CTA — pinned to the bottom so all four cards align */}
                  <div className="mt-auto border-t border-[var(--border)] pt-4">
                    <span className="text-primary inline-flex items-center gap-1.5 text-xs font-semibold">
                      {channel.cta}
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                    </span>
                  </div>
                </>
              );

              return channel.internal ? (
                <Link key={channel.key} href={channel.href} className={SUPPORT_CARD_CLASS}>
                  {inner}
                </Link>
              ) : (
                <a
                  key={channel.key}
                  href={channel.href}
                  {...(channel.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  className={SUPPORT_CARD_CLASS}
                >
                  {inner}
                </a>
              );
            })}
          </div>

          {/* Employers asking us to help them hire have their own team and
              form; never offered to candidates (or to staff) */}
          {(!user || user.role === 'EMPLOYER') && (
            <div className="mt-8 flex flex-col items-center gap-4 rounded-2xl border border-[var(--border)] bg-white p-6 text-center shadow-sm sm:flex-row sm:text-left">
              <div className="bg-primary-light flex h-12 w-12 shrink-0 items-center justify-center rounded-xl">
                <Briefcase className="text-primary h-6 w-6" aria-hidden="true" />
              </div>
              <div className="flex-1">
                <h3 className="font-semibold text-[var(--text)]">Hiring for your company?</h3>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  Tell our hiring team which roles you need to fill. A hiring specialist will call
                  you back with the fastest way to fill them.
                </p>
              </div>
              <Link href={ROUTES.PUBLIC.HIRING_ENQUIRY} className="shrink-0">
                <Button rightIcon={<ArrowRight className="h-4 w-4" />}>
                  Talk to our hiring team
                </Button>
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Breadcrumbs — bottom placement. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Help & FAQ' }]} withSchema={false} />
        </div>
      </div>
    </PublicLayout>
  );
}
