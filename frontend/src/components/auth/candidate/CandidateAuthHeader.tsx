'use client';

/**
 * Sticky header for the enhanced candidate login / registration pages.
 * Mirrors the public site header (logo left, sticky + scroll blur) and carries
 * the chrome moved out of the auth form: an "Our Offerings" mega-dropdown
 * (candidate services), the "…as Employer" cross-link, the support helpline,
 * and a "Contact us" button that opens the shared ContactModal.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  Compass,
  MessageCircle,
  Menu,
  X,
  Search,
  Building2,
  FileText,
  type LucideIcon,
  Crown,
  Tag,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { SeasonLogo, WinterCap } from '@/components/launch/Winter';
import { ROUTES } from '@/constants/routes';
import { PremiumSavingNote } from '@/components/billing/plan-terms/PremiumOffer';
import { WHATSAPP_AVAILABILITY, WHATSAPP_SUPPORT } from '@/constants/support';
import BrandIcon from '@/components/common/BrandIcon';
import ContactModal from '@/components/support/ContactModal';
import Tooltip from '@/components/ui/Tooltip';

interface OfferingItem {
  label: string;
  sublabel: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
}
interface OfferingGroup {
  heading: string;
  items: OfferingItem[];
}

const OFFERINGS_COLUMNS: OfferingGroup[][] = [
  [
    {
      heading: 'Find Work',
      items: [
        {
          label: 'Search Jobs',
          sublabel: 'Browse thousands of live jobs across India',
          href: ROUTES.PUBLIC.JOBS,
          icon: Search,
        },
        {
          label: 'Browse Companies',
          sublabel: 'Explore companies hiring right now',
          href: '/companies',
          icon: Building2,
        },
      ],
    },
  ],
  [
    {
      heading: 'Grow Your Career',
      items: [
        {
          label: 'Candidate Premium',
          sublabel: 'A Match Coach on every job, instant alerts & top visibility',
          href: `${ROUTES.BILLING.PRICING_CANDIDATE}#candidate_premium`,
          icon: Crown,
          badge: 'Premium',
        },
        {
          label: 'Resume Builder',
          sublabel: '15 templates, your colours and sections, live preview',
          href: ROUTES.BILLING.PRICING_CANDIDATE,
          icon: FileText,
        },
      ],
    },
  ],
];

// `mode` is currently only consumed by the hidden employer cross-link. It stays
// in the props contract (every call site passes it, and restoring the link needs
// it) rather than being churned out and back in.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function CandidateAuthHeader({ mode }: { mode: 'login' | 'register' }) {
  const [scrolled, setScrolled] = useState(false);
  const [offeringsOpen, setOfferingsOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const offeringsRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);
  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOfferingsOpen(false), 150);
  }, [cancelClose]);

  useEffect(() => {
    let last = false;
    const onScroll = () => {
      const s = window.scrollY > 10;
      if (s !== last) {
        last = s;
        setScrolled(s);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!offeringsOpen) return;
    const handler = (e: MouseEvent) => {
      if (offeringsRef.current && !offeringsRef.current.contains(e.target as Node)) {
        setOfferingsOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [offeringsOpen]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOfferingsOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  // Only used by the employer cross-link, which is temporarily hidden —
  // restore together with those two <Link> blocks below.
  // const employerHref =
  //   mode === 'login' ? ROUTES.AUTH.LOGIN_EMPLOYER : ROUTES.AUTH.REGISTER_EMPLOYER;
  // const employerLabel = mode === 'login' ? 'Sign in as Employer' : 'Register as Employer';

  /* Overlay treatment, matching the public site Header exactly: at scroll-top
     the bar is TRANSPARENT and the hero artwork runs up behind it; the moment
     the page moves it returns to the elevated white/blur treatment it has
     always had. The shell pulls its hero up under this header (`-mt-20 pt-20`)
     and the header keeps its place in normal flow, so sticky behaviour,
     z-index and mobile-panel containment are all unchanged.

     THE ONE WAY THIS DIFFERS FROM THE PUBLIC HEADER. That one overlays a LIGHT
     hero (`bg-primary-50`), so its dark slate controls stayed legible in both
     states and nothing but the background had to change. These auth heroes are
     dark — a black overlay over a photo/video — so the bar CONTENTS have to
     invert too, or slate-on-black text disappears. Hence `solid` driving both.

     `mobileOpen` forces the solid treatment: the mobile panel below is a child
     of this element and carries its own `bg-white`, so a transparent bar
     floating above an opaque panel would read as a rendering bug. */
  const solid = scrolled || mobileOpen;

  /* Bar-level control colours ONLY. Items inside the offerings dropdown and the
     mobile panel are deliberately excluded — those sit on their own white
     surfaces at every scroll position and must never invert. */
  const barItem = solid
    ? 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]'
    : 'text-white/90 hover:bg-white/15 hover:text-white';
  const activeBarItem = solid ? 'bg-primary-light text-primary' : 'bg-white/20 text-white';

  return (
    <header
      className={cn(
        'sticky top-0 z-50 w-full transition-all duration-300',
        solid ? 'bg-white/80 shadow-sm backdrop-blur-lg' : 'bg-transparent',
      )}
    >
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
        {/* Gives way first: scales down into the room left on a narrow screen */}
        <SeasonLogo robot="show" className="min-w-0 object-contain object-left" />

        {/* ── desktop nav ── */}
        <nav className="hidden items-center gap-1 lg:flex">
          <div
            ref={offeringsRef}
            className="relative"
            onMouseEnter={() => {
              cancelClose();
              setOfferingsOpen(true);
            }}
            onMouseLeave={scheduleClose}
          >
            <button
              type="button"
              onClick={() => setOfferingsOpen((v) => !v)}
              onFocus={() => {
                cancelClose();
                setOfferingsOpen(true);
              }}
              aria-expanded={offeringsOpen}
              aria-haspopup="menu"
              className={cn(
                'flex items-center gap-1 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                offeringsOpen ? activeBarItem : barItem,
              )}
            >
              <Compass className="h-4 w-4" />
              Our Offerings
              <ChevronDown
                className={cn('h-4 w-4 transition-transform', offeringsOpen && 'rotate-180')}
              />
            </button>
            {offeringsOpen && (
              <div
                role="menu"
                onMouseEnter={cancelClose}
                className="animate-scale-in absolute right-0 z-50 mt-2 w-[min(96vw,600px)] overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-xl"
              >
                <div className="grid gap-x-8 gap-y-6 p-6 sm:grid-cols-2">
                  {OFFERINGS_COLUMNS.map((column) => (
                    <div key={column[0].heading} className="space-y-6">
                      {column.map((group) => (
                        <div key={group.heading}>
                          <h4 className="mb-2 text-xs font-bold tracking-wider text-[var(--text-muted)] uppercase">
                            {group.heading}
                          </h4>
                          <ul className="space-y-1">
                            {group.items.map((item) => {
                              const Icon = item.icon;
                              return (
                                <li key={item.href}>
                                  <Link
                                    href={item.href}
                                    onClick={() => setOfferingsOpen(false)}
                                    role="menuitem"
                                    className="flex items-start gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--bg-secondary)]"
                                  >
                                    <div className="bg-primary/10 text-primary flex h-9 w-9 flex-none items-center justify-center rounded-lg">
                                      <Icon className="h-4.5 w-4.5" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-2">
                                        <span className="text-sm font-semibold text-[var(--text)]">
                                          {item.label}
                                        </span>
                                        {item.badge && (
                                          <span className="bg-primary inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                                            {item.badge}
                                          </span>
                                        )}
                                      </div>
                                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                                        {item.sublabel}
                                      </p>
                                    </div>
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
                <Link
                  href={ROUTES.BILLING.PRICING_CANDIDATE}
                  onClick={() => setOfferingsOpen(false)}
                  role="menuitem"
                  className="hover:text-primary flex items-center gap-2 border-t border-[var(--border)] bg-[var(--bg-secondary)] px-6 py-3 text-xs font-medium text-[var(--text-secondary)] transition-colors"
                >
                  <Tag className="h-3.5 w-3.5" />
                  See candidate plans
                  <PremiumSavingNote className="ml-auto" />
                </Link>
              </div>
            )}
          </div>

          {/* WhatsApp chat, like the floating button (13 Nov 2026; the
              helpline's call number before). The logo keeps the bar's icon
              colours, not WhatsApp green. Candidates only: the employer
              header keeps its helpline. */}
          <Tooltip content={`Chat with us on WhatsApp · ${WHATSAPP_AVAILABILITY}`}>
            <a
              href={WHATSAPP_SUPPORT.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Chat with us on WhatsApp, ${WHATSAPP_SUPPORT.display} (opens in a new tab)`}
              className={cn(
                'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                barItem,
              )}
            >
              <BrandIcon
                name="whatsapp"
                className={cn('h-4 w-4', solid ? 'text-primary' : 'text-white/80')}
              />
              <span className="hidden xl:inline">{WHATSAPP_SUPPORT.display}</span>
              <span className="xl:hidden">WhatsApp</span>
            </a>
          </Tooltip>

          {/* Cross-link to the employer side — TEMPORARILY HIDDEN.
              Restore this block (and the mobile one below) when ready.
          <Link
            href={employerHref}
            className="rounded-lg px-3 py-2 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
          >
            {employerLabel} →
          </Link>
          */}

          <span className="relative ml-1 inline-flex">
            <button
              type="button"
              onClick={() => setContactOpen(true)}
              className="bg-primary hover:bg-primary-hover flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors"
            >
              <MessageCircle className="h-4 w-4" />
              Contact us
            </button>
            <WinterCap />
          </span>
        </nav>

        {/* ── mobile actions ── */}
        <div className="flex items-center gap-2 lg:hidden">
          <button
            type="button"
            onClick={() => setContactOpen(true)}
            aria-label="Contact us"
            className="bg-primary hover:bg-primary-hover flex h-10 w-10 items-center justify-center rounded-lg text-white transition-colors"
          >
            <MessageCircle className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            className={cn(
              'flex h-10 w-10 items-center justify-center rounded-lg transition-colors',
              barItem,
            )}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* ── mobile panel ── */}
      {mobileOpen && (
        <div
          data-lenis-prevent
          className="animate-scale-in max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain border-t border-[var(--border)] bg-white px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden"
        >
          <p className="mb-2 text-xs font-bold tracking-wider text-[var(--text-muted)] uppercase">
            Our Offerings
          </p>
          <ul className="space-y-1">
            {OFFERINGS_COLUMNS.flat()
              .flatMap((g) => g.items)
              .map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-[var(--bg-secondary)]"
                    >
                      <div className="bg-primary/10 text-primary flex h-8 w-8 flex-none items-center justify-center rounded-lg">
                        <Icon className="h-4 w-4" />
                      </div>
                      <span className="text-sm font-medium text-[var(--text)]">{item.label}</span>
                      {item.badge === 'Premium' && (
                        <PremiumSavingNote
                          short
                          className="ml-auto text-xs text-[var(--text-secondary)]"
                        />
                      )}
                    </Link>
                  </li>
                );
              })}
          </ul>
          <div className="mt-3 space-y-1 border-t border-[var(--border)] pt-3">
            {/* Cross-link to the employer side — TEMPORARILY HIDDEN (mobile).
                Restore alongside the desktop link above.
            <Link
              href={employerHref}
              onClick={() => setMobileOpen(false)}
              className="block rounded-lg px-2 py-2.5 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)]"
            >
              {employerLabel} →
            </Link>
            */}
            <a
              href={WHATSAPP_SUPPORT.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Chat with us on WhatsApp, ${WHATSAPP_SUPPORT.display} (opens in a new tab)`}
              className="flex items-center gap-2 rounded-lg px-2 py-2.5 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)]"
            >
              <BrandIcon name="whatsapp" className="text-primary h-4 w-4" />
              {WHATSAPP_SUPPORT.display}
            </a>
          </div>
        </div>
      )}

      <ContactModal
        isOpen={contactOpen}
        onClose={() => setContactOpen(false)}
        audience="candidate"
        pageContext="auth-header-candidate"
      />
    </header>
  );
}
