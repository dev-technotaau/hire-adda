import type { CSSProperties } from 'react';
import BrandIcon from '@/components/common/BrandIcon';
import { brandColour } from '@/components/common/brand-colours';
import { SeasonLogo } from '@/components/launch/Winter';
import ManageCookiesButton from '@/components/common/ManageCookiesButton';
import PaymentMethodsBar from '@/components/common/PaymentMethodsBar';
import TrustBadges from '@/components/common/TrustBadges';
import Tooltip from '@/components/ui/Tooltip';
import FooterMegaSection from '@/components/layout/FooterMegaSection';
import { ROUTES } from '@/constants/routes';
import { SOCIAL_LINKS } from '@/constants/seo';
import IntentLink from '@/components/common/IntentLink';

// Every link goes to a public page (5 Dec 2026): Resume Builder, Post a Job,
// Search Candidates and Pricing went to sign-in pages or Contact, which search
// engines can't index, and Forgot Password (a sign-in page's own link) left;
// Community Guidelines (fake jobs, reporting, removing details) took its place.
// Careers, Press and the three guides stay on Contact and Help (owner decision).
// The Community Feed itself is never linked here (docs/community-feed/PLAN.md D14).
const footerLinks = {
  company: [
    { label: 'About Us', href: ROUTES.PUBLIC.ABOUT },
    { label: 'Contact Us', href: ROUTES.PUBLIC.CONTACT },
    { label: 'Careers', href: ROUTES.PUBLIC.CONTACT },
    { label: 'Press', href: ROUTES.PUBLIC.CONTACT },
    { label: 'Vendors', href: ROUTES.VENDORS_PUBLIC.LIST },
  ],
  jobSeekers: [
    { label: 'Browse Jobs', href: ROUTES.PUBLIC.JOBS },
    { label: 'Career Advice', href: ROUTES.PUBLIC.HELP },
    { label: 'Resume Builder', href: ROUTES.BILLING.PRICING_CANDIDATE },
    { label: 'Salary Guide', href: ROUTES.PUBLIC.HELP },
    { label: 'Companies', href: ROUTES.PUBLIC.COMPANIES },
  ],
  employers: [
    { label: 'Post a Job', href: `${ROUTES.BILLING.PRICING_EMPLOYER}#employer_job_post` },
    {
      label: 'Search Candidates',
      href: `${ROUTES.BILLING.PRICING_EMPLOYER}#employer_cv_database`,
    },
    { label: 'Pricing', href: ROUTES.BILLING.PRICING },
    { label: 'Employer Resources', href: ROUTES.PUBLIC.HELP },
    { label: 'Hiring Solutions', href: ROUTES.BILLING.PRICING_EMPLOYER },
  ],
  support: [
    { label: 'Help Center', href: ROUTES.PUBLIC.HELP },
    { label: 'Privacy Policy', href: ROUTES.PUBLIC.PRIVACY },
    { label: 'Terms of Service', href: ROUTES.PUBLIC.TERMS },
    { label: 'Accessibility', href: ROUTES.PUBLIC.ACCESSIBILITY },
    { label: 'Community Guidelines', href: ROUTES.PUBLIC.COMMUNITY_GUIDELINES },
  ],
  legal: [
    { label: 'Cookie Policy', href: ROUTES.PUBLIC.COOKIE_POLICY },
    { label: 'Refund Policy', href: ROUTES.PUBLIC.REFUND_POLICY },
    { label: 'Disclaimer', href: ROUTES.PUBLIC.DISCLAIMER },
    { label: 'Site Map', href: ROUTES.PUBLIC.SITEMAP },
  ],
};

interface FooterProps {
  /**
   * When true, suppress the mega-section ("Find Jobs / Popular Jobs /
   * Jobs by Department") and render only the standard footer columns.
   * Used on focused conversion pages (e.g. /pricing/employer) where the
   * mega-section's dense job-discovery links compete with the page's
   * primary CTA and dilute scroll attention.
   *
   * Passed down by PublicLayout based on the current pathname so each
   * page doesn't have to know about its own footer chrome.
   */
  hideMegaSection?: boolean;
}

export default function Footer({ hideMegaSection = false }: FooterProps) {
  return (
    <footer className="border-t border-[var(--border)] bg-[var(--bg-secondary)]">
      {/* Footer mega-section (Phase 11) — Find Jobs / Popular Jobs /
          Jobs by Department. Stacked above the existing footer columns
          and visually separated by a thin horizontal divider. Suppressed
          via `hideMegaSection` on focused conversion pages. */}
      {!hideMegaSection && <FooterMegaSection />}
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-5">
          {/* Company */}
          <div>
            <h3 className="mb-4 text-sm font-semibold tracking-wider text-[var(--text)] uppercase">
              Company
            </h3>
            <ul className="space-y-3">
              {footerLinks.company.map((link) => (
                <li key={link.label}>
                  <Tooltip content={`Go to ${link.label}`}>
                    <IntentLink
                      href={link.href}
                      className="hover:text-primary text-sm text-[var(--text-secondary)] transition-colors"
                    >
                      {link.label}
                    </IntentLink>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </div>

          {/* Job Seekers */}
          <div>
            <h3 className="mb-4 text-sm font-semibold tracking-wider text-[var(--text)] uppercase">
              Job Seekers
            </h3>
            <ul className="space-y-3">
              {footerLinks.jobSeekers.map((link) => (
                <li key={link.label}>
                  <Tooltip content={`Go to ${link.label}`}>
                    <IntentLink
                      href={link.href}
                      className="hover:text-primary text-sm text-[var(--text-secondary)] transition-colors"
                    >
                      {link.label}
                    </IntentLink>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </div>

          {/* Employers */}
          <div>
            <h3 className="mb-4 text-sm font-semibold tracking-wider text-[var(--text)] uppercase">
              Employers
            </h3>
            <ul className="space-y-3">
              {footerLinks.employers.map((link) => (
                <li key={link.label}>
                  <Tooltip content={`Go to ${link.label}`}>
                    <IntentLink
                      href={link.href}
                      className="hover:text-secondary text-sm text-[var(--text-secondary)] transition-colors"
                    >
                      {link.label}
                    </IntentLink>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </div>

          {/* Support */}
          <div>
            <h3 className="mb-4 text-sm font-semibold tracking-wider text-[var(--text)] uppercase">
              Support
            </h3>
            <ul className="space-y-3">
              {footerLinks.support.map((link) => (
                <li key={link.label}>
                  <Tooltip content={`Go to ${link.label}`}>
                    <IntentLink
                      href={link.href}
                      className="hover:text-primary text-sm text-[var(--text-secondary)] transition-colors"
                    >
                      {link.label}
                    </IntentLink>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal */}
          <div>
            <h3 className="mb-4 text-sm font-semibold tracking-wider text-[var(--text)] uppercase">
              Legal
            </h3>
            <ul className="space-y-3">
              {footerLinks.legal.map((link) => (
                <li key={link.label}>
                  <Tooltip content={`Go to ${link.label}`}>
                    <IntentLink
                      href={link.href}
                      className="hover:text-primary text-sm text-[var(--text-secondary)] transition-colors"
                    >
                      {link.label}
                    </IntentLink>
                  </Tooltip>
                </li>
              ))}
              <li>
                <ManageCookiesButton />
              </li>
            </ul>
          </div>
        </div>

        {/* Payments accepted — single flat row (no per-rail headings)
            so all Cards / UPI / Wallets / Net Banking logos sit on the
            same horizontal line under the centered title. */}
        <div className="mt-12 border-t border-[var(--border)] pt-10">
          <h3 className="mb-5 text-center text-sm font-semibold tracking-wider text-[var(--text)] uppercase">
            Payments we accept
          </h3>
          <PaymentMethodsBar variant="compact" className="justify-center" />
        </div>

        {/* Trust & credibility badges */}
        <div className="mt-10 border-t border-[var(--border)] pt-8">
          <TrustBadges />
        </div>

        {/* Bottom bar: the logo, Hire Adda's social profiles, the copyright.
            Stacked and centred on phones; one row from md up. */}
        <div className="mt-10 flex flex-col items-center gap-5 border-t border-[var(--border)] pt-8 md:flex-row md:justify-between">
          <SeasonLogo size="md" />
          <nav aria-label="Hire Adda on social media">
            <ul className="flex items-center gap-3">
              {SOCIAL_LINKS.map((social) => (
                <li key={social.brand}>
                  <Tooltip content={`Follow Hire Adda on ${social.label}`}>
                    {/* The brand's mark in its colour; on hover the circle
                        takes the brand colour and the mark turns white */}
                    <a
                      href={social.href}
                      target="_blank"
                      rel="me noopener noreferrer"
                      aria-label={`Hire Adda on ${social.label} (opens in a new tab)`}
                      style={{ '--brand': brandColour(social.brand) } as CSSProperties}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-white text-[var(--brand)] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--brand)] hover:bg-[var(--brand)] hover:text-white hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                    >
                      <BrandIcon name={social.brand} className="h-[18px] w-[18px]" />
                    </a>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </nav>
          <p className="text-center text-sm text-[var(--text-muted)]">
            &copy; {new Date().getFullYear()} Hire Adda. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
