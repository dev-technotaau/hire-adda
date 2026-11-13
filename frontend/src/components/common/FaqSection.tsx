import Link from 'next/link';
import FaqAccordion from '@/components/home/FaqAccordion';
import { ROUTES } from '@/constants/routes';

interface FaqSectionProps {
  /** The page's FAQ: the same list its FAQPage JSON-LD is built from */
  faqs: ReadonlyArray<{ question: string; answer: string }>;
  heading?: string;
  /**
   * `band` (default): a full-width band, like the link lists on the public
   * listing pages. `plain`: just the block, inside the page's own container.
   */
  variant?: 'band' | 'plain';
  /** The heading's id, which names the section; unique on the page */
  headingId?: string;
  className?: string;
}

/**
 * A page's FAQ, shown (13 Nov 2026). /jobs, every jobs landing, /companies
 * and the company reviews page carried FAQPage JSON-LD for questions they
 * never showed; this renders the same list, so the markup describes what
 * readers see. It emits no JSON-LD itself: each page keeps its FAQPage in its
 * own graph, built from the same array. Answers stay in the page HTML while
 * collapsed (FaqAccordion).
 */
export default function FaqSection({
  faqs,
  heading = 'Frequently Asked Questions',
  variant = 'band',
  headingId = 'page-faq-heading',
  className,
}: FaqSectionProps) {
  if (faqs.length === 0) return null;
  // Only what the accordion shows goes to the browser
  const items = faqs.map(({ question, answer }) => ({ question, answer }));

  const body = (
    <>
      <h2 id={headingId} className="text-lg font-semibold text-[var(--text)]">
        {heading}
      </h2>
      <div className="mt-4">
        <FaqAccordion faqs={items} />
      </div>
      <p className="mt-4 text-sm text-[var(--text-secondary)]">
        Looking for something else?{' '}
        <Link href={ROUTES.PUBLIC.HELP} className="text-primary underline underline-offset-2">
          Browse all FAQs
        </Link>
      </p>
    </>
  );

  if (variant === 'plain') {
    return (
      <section aria-labelledby={headingId} className={className}>
        {body}
      </section>
    );
  }
  return (
    <section
      aria-labelledby={headingId}
      className={`border-t border-[var(--border)] bg-white ${className ?? ''}`}
    >
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">{body}</div>
    </section>
  );
}
