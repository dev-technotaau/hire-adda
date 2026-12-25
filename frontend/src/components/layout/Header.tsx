'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useClickOutside } from '@/hooks/use-click-outside';
import { usePathname } from 'next/navigation';
import {
  Menu,
  X,
  Bell,
  ChevronDown,
  LogOut,
  User,
  Settings,
  LayoutDashboard,
  Briefcase,
  Building2,
  GraduationCap,
  Tag,
  Users,
  Info,
  Mail,
  HelpCircle,
  Home,
  BookOpen,
  Search,
  Headphones,
  Megaphone,
  Scale,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/use-auth';
import { useUnreadCount } from '@/hooks/use-notifications';
import { useUIStore } from '@/store/ui.store';
import { ROUTES, ROLE_DASHBOARDS } from '@/constants/routes';
import Button from '@/components/ui/Button';
import Avatar from '@/components/ui/Avatar';
import AvatarWithVerified from '@/components/common/AvatarWithVerified';
import Tooltip from '@/components/ui/Tooltip';
import { SeasonLogo, WinterCap } from '@/components/launch/Winter';
import BillingAlertBadge from '@/components/billing/BillingAlertBadge';
import { PremiumSavingNote } from '@/components/billing/plan-terms/PremiumOffer';
import { useCommunityOn } from '@/components/community/CommunitySwitch';
import NavMegaMenu, { MobileNavMegaMenu } from '@/components/layout/NavMegaMenu';
import type { Role } from '@/types/auth';
import { PRIVATE } from '@/lib/analytics/privacy';

// Home stays as the only top-level public link. About / Contact /
// Help collapsed into the Resources dropdown below to stop the
// header from feeling cluttered next to Jobs / Companies / Pricing.
// Those three routes still exist and remain reachable from
// Resources + the footer + sitemap — nothing was deleted.
//
// Each item carries its own lucide icon so the nav is visually
// uniform with Jobs / Companies (which render their trigger via
// NavMegaMenu's `Icon` prop) and the Pricing + Resources triggers
// below — every top-level item shows an icon next to its label.
const publicNavItems: { label: string; href: string; icon: typeof Home }[] = [
  { label: 'Home', href: ROUTES.PUBLIC.HOME, icon: Home },
];

interface ResourcesMenuChild {
  label: string;
  sublabel: string;
  href: string;
  icon: typeof Info;
}

const resourcesMenuItems: ResourcesMenuChild[] = [
  {
    label: 'About Us',
    sublabel: 'Our story, mission and the team behind Hire Adda',
    href: ROUTES.PUBLIC.ABOUT,
    icon: Info,
  },
  {
    label: 'Contact Us',
    sublabel: 'Reach out to sales, support or the partnerships team',
    href: ROUTES.PUBLIC.CONTACT,
    icon: Mail,
  },
  {
    label: 'Help Centre',
    sublabel: 'FAQs, guides and troubleshooting for every workflow',
    href: ROUTES.PUBLIC.HELP,
    icon: HelpCircle,
  },
  {
    label: 'Legal & Docs',
    sublabel: 'Policies, security and developer documentation',
    href: ROUTES.PUBLIC.LEGAL,
    icon: Scale,
  },
];

interface ServiceMenuItem {
  label: string;
  sublabel: string;
  href: string;
  icon: typeof Building2;
  badge?: string;
  /** Candidate Premium: what 3 months save. Its price is asked for when the menu opens */
  saving?: boolean;
}

interface ServiceMenuGroup {
  heading: string;
  items: ServiceMenuItem[];
}

// "Services" menu, grouped by audience. Every item deep-links to the matching
// plan section on its pricing page — the trailing #anchor is the section's
// `id` (e.g. `employer_cv_database`), so the page scrolls to that category,
// exactly the way the old "Vendor Connect" entry already did.
const serviceMenuGroups: ServiceMenuGroup[] = [
  {
    heading: 'Employer Services',
    items: [
      {
        label: 'Job Posting',
        sublabel: 'Post jobs & reach the right candidates fast',
        href: `${ROUTES.BILLING.PRICING_EMPLOYER}#employer_job_post`,
        icon: Building2,
        badge: 'Free',
      },
      {
        label: 'CV Database / HireDex',
        sublabel: 'Search & unlock candidate CVs from the Talent Vault',
        href: `${ROUTES.BILLING.PRICING_EMPLOYER}#employer_cv_database`,
        icon: Search,
      },
      {
        label: 'Assisted Hiring',
        sublabel: 'Our specialists find and screen candidates for your roles',
        href: `${ROUTES.BILLING.PRICING_EMPLOYER}#employer_assisted_hiring`,
        icon: Headphones,
      },
    ],
  },
  {
    heading: 'Vendor Services',
    items: [
      {
        label: 'Vendor Connect',
        sublabel: 'Receive hiring leads & connect with client companies',
        href: `${ROUTES.BILLING.PRICING_EMPLOYER}#vendor_connect`,
        icon: Users,
      },
    ],
  },
  {
    heading: 'Candidate Services',
    items: [
      {
        label: 'Candidate Premium',
        sublabel: 'Match Coach, instant alerts & top visibility',
        href: `${ROUTES.BILLING.PRICING_CANDIDATE}#candidate_premium`,
        icon: GraduationCap,
        saving: true,
      },
    ],
  },
];

// The same menu while the community feed is on, with its own item for
// candidates (docs/community-feed/PLAN.md 5.1, D17).
const serviceMenuWithCommunity: ServiceMenuGroup[] = serviceMenuGroups.map((group) =>
  group.heading === 'Candidate Services'
    ? {
        ...group,
        items: [
          ...group.items,
          {
            label: 'Community Feed',
            sublabel: 'New jobs and walk-ins, with contact details',
            href: ROUTES.PUBLIC.COMMUNITY,
            icon: Megaphone,
            badge: 'New',
          },
        ],
      }
    : group,
);

/** On this page, or one below it. Links to part of a page never match. */
const isAt = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

export default function Header() {
  const pathname = usePathname();
  const serviceMenu = useCommunityOn() ? serviceMenuWithCommunity : serviceMenuGroups;
  const onCommunity = isAt(pathname, ROUTES.PUBLIC.COMMUNITY);
  const { user, isAuthenticated, logout } = useAuth();
  const { data: unreadData } = useUnreadCount();
  const { mobileMenuOpen, setMobileMenuOpen } = useUIStore();
  const [scrolled, setScrolled] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [pricingMenuOpen, setPricingMenuOpen] = useState(false);
  const [resourcesMenuOpen, setResourcesMenuOpen] = useState(false);
  // Mobile "Services" accordion. Starts closed, exactly like the Jobs and
  // Companies accordions in MobileNavMegaMenu.
  const [mobileServicesOpen, setMobileServicesOpen] = useState(false);
  // Hover-open with 150 ms grace period — same pattern as NavMegaMenu
  // so cursor can travel from the trigger button to the dropdown panel
  // without the menu flickering closed.
  const pricingCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resourcesCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pricingMenuRef = useRef<HTMLDivElement>(null);
  const resourcesMenuRef = useRef<HTMLDivElement>(null);
  const cancelPricingClose = useCallback(() => {
    if (pricingCloseTimerRef.current) {
      clearTimeout(pricingCloseTimerRef.current);
      pricingCloseTimerRef.current = null;
    }
  }, []);
  const schedulePricingClose = useCallback(() => {
    cancelPricingClose();
    pricingCloseTimerRef.current = setTimeout(() => setPricingMenuOpen(false), 150);
  }, [cancelPricingClose]);
  const cancelResourcesClose = useCallback(() => {
    if (resourcesCloseTimerRef.current) {
      clearTimeout(resourcesCloseTimerRef.current);
      resourcesCloseTimerRef.current = null;
    }
  }, []);
  const scheduleResourcesClose = useCallback(() => {
    cancelResourcesClose();
    resourcesCloseTimerRef.current = setTimeout(() => setResourcesMenuOpen(false), 150);
  }, [cancelResourcesClose]);
  useEffect(
    () => () => {
      if (pricingCloseTimerRef.current) clearTimeout(pricingCloseTimerRef.current);
      if (resourcesCloseTimerRef.current) clearTimeout(resourcesCloseTimerRef.current);
    },
    [],
  );
  // Click-outside-to-close — replaces the old fullscreen <div fixed inset-0>
  // overlay that was a child of the wrapper and broke onMouseLeave (cursor
  // ended up on the overlay while still "inside" the wrapper subtree, so
  // hover-out never fired and the menu wouldn't auto-close).
  useEffect(() => {
    if (!pricingMenuOpen && !resourcesMenuOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (
        pricingMenuOpen &&
        pricingMenuRef.current &&
        !pricingMenuRef.current.contains(e.target as Node)
      ) {
        setPricingMenuOpen(false);
      }
      if (
        resourcesMenuOpen &&
        resourcesMenuRef.current &&
        !resourcesMenuRef.current.contains(e.target as Node)
      ) {
        setResourcesMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [pricingMenuOpen, resourcesMenuOpen]);

  // User-menu close-on-outside — a document listener (not a fixed overlay) so it
  // never blocks page scroll while the menu is open.
  const userMenuRef = useRef<HTMLDivElement>(null);
  useClickOutside(userMenuRef, () => setUserMenuOpen(false), userMenuOpen);

  const unreadCount = unreadData?.data?.count || 0;

  useEffect(() => {
    // Only re-render when the boolean actually flips — without this
    // guard, every scroll event setState'd the same value and React
    // re-rendered the entire header tree, multiplying the per-tick
    // cost (and contributing to Lighthouse "forced reflow" warnings
    // when combined with other scroll listeners on the page).
    let last = false;
    // Under the launch bar (components/launch) the header reaches the top of
    // the screen once the bar has scrolled away: clear until then
    const launchBar = document.getElementsByClassName('launch-bar');
    const handleScroll = () => {
      const next = window.scrollY > 10 + (launchBar[0]?.clientHeight ?? 0);
      if (next !== last) {
        last = next;
        setScrolled(next);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Close menus on route change
  useEffect(() => {
    queueMicrotask(() => {
      setMobileMenuOpen(false);
      setUserMenuOpen(false);
      setPricingMenuOpen(false);
      setResourcesMenuOpen(false);
      // Collapse the Services accordion too, so reopening the hamburger on
      // the next page starts from the same clean state as a first open.
      setMobileServicesOpen(false);
    });
  }, [pathname, setMobileMenuOpen]);

  // Every link in the mobile menu closes it on tap, as the desktop dropdowns'
  // links do. The effect above only runs when the page changes, so a link to
  // the page you're on left the menu open over it: a Services link scrolled
  // to its plans behind the menu (30 Nov 2026).
  const closeMobileMenu = () => {
    setMobileMenuOpen(false);
    setMobileServicesOpen(false);
  };

  // Close menus on Escape key
  const handleEscapeKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
        setMobileMenuOpen(false);
        setPricingMenuOpen(false);
        setResourcesMenuOpen(false);
      }
    },
    [setMobileMenuOpen],
  );

  useEffect(() => {
    if (userMenuOpen || mobileMenuOpen || pricingMenuOpen || resourcesMenuOpen) {
      document.addEventListener('keydown', handleEscapeKey);
      return () => document.removeEventListener('keydown', handleEscapeKey);
    }
  }, [userMenuOpen, mobileMenuOpen, pricingMenuOpen, resourcesMenuOpen, handleEscapeKey]);

  const dashboardPath = user?.role ? ROLE_DASHBOARDS[user.role as Role] : '/';

  return (
    <header
      className={cn(
        // `pt-[env(safe-area-inset-top)]` is load-bearing, not decoration.
        // `viewport-fit: cover` (layout.tsx) deliberately draws the page under
        // the status bar / notch, so a bar pinned at `top-0` has its first
        // ~45px hidden beneath the system UI and the logo is sliced in half.
        // The inset pads the bar back into the visible area. It resolves to
        // 0px on any device without an inset, so desktop and un-notched phones
        // render exactly as before.
        //
        // The offset arithmetic still balances: this makes the header
        // `inset + 80px` tall, PublicLayout's `-mt-20` pulls the body up by the
        // 80px bar only, and `under-public-header` adds 80px back inside the
        // first section — so content still lands precisely on the header's
        // bottom edge. Do NOT also grow `--public-header-h`; that double-counts.
        'sticky top-0 z-50 w-full pt-[env(safe-area-inset-top)] transition-all duration-300',
        // The scroll-elevated state previously layered a 1px
        // border-b on top of the soft `shadow-sm`. The two visual
        // separators competed — the border read as a hard line
        // against the blurred backdrop while the shadow already
        // carries the elevation cue. Keeping the shadow + blur
        // gives the same "lifted" feel without the hairline that
        // popped in/out on every scroll direction reversal.
        //
        // At scroll-top the bar is now TRANSPARENT so it reads as part of the
        // hero rather than a separate white band — PublicLayout pulls the body
        // up underneath it and the first section gives the height back (see the
        // "Public header overlay" block in globals.css). The scrolled state is
        // byte-for-byte what it always was.
        //
        // `mobileMenuOpen` forces the solid treatment: the mobile panel is a
        // child of this element with its own `bg-white`, so a transparent bar
        // floating above an opaque panel would read as a rendering bug.
        scrolled || mobileMenuOpen ? 'bg-white/80 shadow-sm backdrop-blur-lg' : 'bg-transparent',
      )}
    >
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
        {/* Logo. The one part of the row that gives way: on a phone with the
            signed-in icons beside it, it scales down into the room left rather
            than sliding under them */}
        <SeasonLogo robot="show" className="min-w-0 object-contain object-left" />

        {/* Desktop Nav.

            `lg:`, NOT `md:` — and this is load-bearing, so do not "restore" it.
            The nav is rigid at ~589px (its five triggers are min-content) and
            the right-hand cluster is rigid at ~333px, so the assembled row
            demands ~922px plus 48px of `sm:px-6`. Switching the nav on at md
            (768px) put that 970px row into a 768px viewport: the document grew
            to 946px on EVERY public page, and because the row is
            `justify-between` with no gap, the logo — the only shrinkable child,
            because Tooltip's wrapper carries `min-w-0` — was crushed to 0px and
            the brand simply vanished from 768 to 1023.

            The hamburger and its panel below are the other half of this
            switch and must stay on the SAME breakpoint: exactly one of the
            two navigation affordances has to exist at every width. Nothing is
            lost below lg — the panel renders every destination this nav does
            (and up to 12 items per mega-menu column against this one's 6).

            From lg to xl the same row was still ~970px against 960px of room
            at 1024px, so the logo was squeezed to nothing there too (a tablet
            on its side). In that range the five triggers drop their icons and
            some padding (here and in NavMegaMenu) and the employer button its
            icon; from xl up the row is exactly as before. */}
        <nav className="hidden items-center gap-1 lg:flex">
          {publicNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <Tooltip key={item.href} content={`Go to ${item.label}`}>
                <Link
                  href={item.href}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-lg px-2 py-2.5 text-sm font-medium transition-colors xl:px-3',
                    pathname === item.href
                      ? 'bg-primary-light text-primary'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
                  )}
                >
                  <Icon className="hidden h-4 w-4 xl:block" />
                  {item.label}
                </Link>
              </Tooltip>
            );
          })}

          {/* Jobs + Companies mega-menus (Phase 10). Sit between
              Home and the Pricing dropdown. */}
          <NavMegaMenu />

          {/* Pricing dropdown — split here between "About" and "Contact" so
              audience pages get a top-level entry without crowding the right-
              side login/register block. */}
          <div
            ref={pricingMenuRef}
            className="relative"
            onMouseEnter={() => {
              cancelPricingClose();
              setPricingMenuOpen(true);
            }}
            onMouseLeave={schedulePricingClose}
          >
            <button
              type="button"
              onClick={() => setPricingMenuOpen((v) => !v)}
              onFocus={() => {
                cancelPricingClose();
                setPricingMenuOpen(true);
              }}
              aria-expanded={pricingMenuOpen}
              aria-haspopup="menu"
              className={cn(
                'flex items-center gap-1 rounded-lg px-2 py-2.5 text-sm font-medium transition-colors xl:px-3',
                // Highlight when the dropdown is open OR when we're on a
                // pricing or community page — matches Jobs/Companies
                // NavTrigger behavior.
                pricingMenuOpen || pathname.startsWith('/pricing') || onCommunity
                  ? 'bg-primary-light text-primary'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
              )}
            >
              <Tag className="hidden h-4 w-4 xl:block" />
              Services
              <ChevronDown
                className={cn('h-4 w-4 transition-transform', pricingMenuOpen && 'rotate-180')}
              />
            </button>
            {pricingMenuOpen && (
              <div
                role="menu"
                onMouseEnter={cancelPricingClose}
                // Below xl it's centred under its trigger: from its left edge
                // a 640px panel ran off the right of a 1024px screen
                className="animate-scale-in absolute left-0 z-50 mt-2 w-[min(96vw,640px)] overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-xl max-xl:left-1/2 max-xl:-translate-x-1/2"
              >
                <div className="grid gap-x-8 gap-y-6 p-6 sm:grid-cols-2">
                  {/* Two balanced columns: employer services on the left;
                      vendor + candidate stacked on the right. */}
                  {[[serviceMenu[0]], [serviceMenu[1], serviceMenu[2]]].map((column) => (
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
                                    onClick={() => setPricingMenuOpen(false)}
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
                                          <span className="bg-primary animate-blink inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase motion-reduce:animate-none">
                                            {item.badge}
                                          </span>
                                        )}
                                      </div>
                                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                                        {item.sublabel}
                                      </p>
                                      {item.saving && (
                                        <PremiumSavingNote
                                          short
                                          className="mt-1.5 text-xs font-medium text-[var(--text-secondary)]"
                                        />
                                      )}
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
                  href={ROUTES.BILLING.PRICING}
                  onClick={() => setPricingMenuOpen(false)}
                  role="menuitem"
                  className="hover:text-primary flex items-center gap-2 border-t border-[var(--border)] bg-[var(--bg-secondary)] px-6 py-3 text-xs font-medium text-[var(--text-secondary)] transition-colors"
                >
                  <Tag className="h-3.5 w-3.5" />
                  See all plans
                </Link>
              </div>
            )}
          </div>

          {/* Resources dropdown — collapses About / Contact / Help /
              Legal & Docs into one trigger so the header doesn't feel cluttered next to
              Jobs / Companies / Pricing. Mirrors the Pricing dropdown's
              hover-with-grace + click-outside-to-close + ChevronDown
              rotation + role="menu" semantics so the three behave
              identically from a UX standpoint. */}
          <div
            ref={resourcesMenuRef}
            className="relative"
            onMouseEnter={() => {
              cancelResourcesClose();
              setResourcesMenuOpen(true);
            }}
            onMouseLeave={scheduleResourcesClose}
          >
            <button
              type="button"
              onClick={() => setResourcesMenuOpen((v) => !v)}
              onFocus={() => {
                cancelResourcesClose();
                setResourcesMenuOpen(true);
              }}
              aria-expanded={resourcesMenuOpen}
              aria-haspopup="menu"
              className={cn(
                'flex items-center gap-1 rounded-lg px-2 py-2.5 text-sm font-medium transition-colors xl:px-3',
                // Highlight when the dropdown is open OR when we're on
                // any of the resource pages. Same active-route logic
                // the Pricing trigger uses.
                resourcesMenuOpen ||
                  resourcesMenuItems.some((it) => pathname === it.href) ||
                  pathname.startsWith('/help/')
                  ? 'bg-primary-light text-primary'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
              )}
            >
              <BookOpen className="hidden h-4 w-4 xl:block" />
              Resources
              <ChevronDown
                className={cn('h-4 w-4 transition-transform', resourcesMenuOpen && 'rotate-180')}
              />
            </button>
            {resourcesMenuOpen && (
              <div
                role="menu"
                onMouseEnter={cancelResourcesClose}
                className="animate-scale-in absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-lg"
              >
                {resourcesMenuItems.map((child) => {
                  const Icon = child.icon;
                  return (
                    <Link
                      key={child.href}
                      href={child.href}
                      onClick={() => setResourcesMenuOpen(false)}
                      role="menuitem"
                      className="flex items-start gap-3 border-b border-[var(--border)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-secondary)]"
                    >
                      <div className="bg-primary/10 text-primary flex h-9 w-9 flex-none items-center justify-center rounded-lg">
                        <Icon className="h-4.5 w-4.5" />
                      </div>
                      <div className="flex-1">
                        <span className="text-sm font-semibold text-[var(--text)]">
                          {child.label}
                        </span>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">{child.sublabel}</p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        {/* Right side */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-3">
          {isAuthenticated && user ? (
            <>
              {/* Billing alert (only when there's an actionable billing state) */}
              {(user.role === 'CANDIDATE' || user.role === 'EMPLOYER') && <BillingAlertBadge />}

              {/* Notifications */}
              <Tooltip content="View notifications">
                <Link
                  href={ROUTES.NOTIFICATIONS}
                  className="relative rounded-lg p-2 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)] sm:p-2.5"
                  aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
                >
                  <Bell className="h-5 w-5" />
                  {unreadCount > 0 && (
                    <span className="bg-error-dark absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-medium text-white">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </Link>
              </Tooltip>

              {/* User Menu */}
              <div ref={userMenuRef} className="relative">
                <Tooltip content="Open user menu">
                  <button
                    onClick={() => setUserMenuOpen(!userMenuOpen)}
                    className="flex items-center gap-2 rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-secondary)] sm:p-2"
                  >
                    <AvatarWithVerified>
                      <Avatar
                        src={user.avatar}
                        firstName={user.firstName}
                        lastName={user.lastName}
                        size="md"
                      />
                    </AvatarWithVerified>
                    <span
                      className="hidden text-sm font-medium text-[var(--text)] lg:block"
                      {...PRIVATE}
                    >
                      {user.firstName}
                    </span>
                    <ChevronDown
                      className={cn(
                        'hidden h-4 w-4 text-[var(--text-muted)] transition-transform lg:block',
                        userMenuOpen && 'rotate-180',
                      )}
                    />
                  </button>
                </Tooltip>

                {userMenuOpen && (
                  // Below lg the menu button beside it (about 3.5rem) is to
                  // the right; the cap keeps a 280px phone's menu on screen
                  <div className="animate-scale-in absolute right-0 z-50 mt-2 w-56 max-w-[calc(100vw-4.5rem)] overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-lg">
                    <div className="border-b border-[var(--border)] px-4 py-3" {...PRIVATE}>
                      <p className="text-sm font-medium text-[var(--text)]">
                        {user.firstName} {user.lastName}
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">{user.email}</p>
                    </div>
                    <Link
                      href={dashboardPath}
                      className="flex items-center gap-3 px-4 py-2.5 text-sm text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)]"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <LayoutDashboard className="h-4 w-4" />
                      Dashboard
                    </Link>
                    <Link
                      href={`${dashboardPath}/profile`}
                      className="flex items-center gap-3 px-4 py-2.5 text-sm text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)]"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <User className="h-4 w-4" />
                      Profile
                    </Link>
                    <Link
                      href={`${dashboardPath}/settings`}
                      className="flex items-center gap-3 px-4 py-2.5 text-sm text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)]"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <Settings className="h-4 w-4" />
                      Settings
                    </Link>
                    <div className="border-t border-[var(--border)]">
                      <button
                        onClick={() => {
                          setUserMenuOpen(false);
                          logout();
                        }}
                        className="text-error hover:bg-error-light flex w-full items-center gap-3 px-4 py-2.5 text-sm transition-colors"
                      >
                        <LogOut className="h-4 w-4" />
                        Logout
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="hidden items-center gap-2 sm:flex">
              <Link href={ROUTES.AUTH.LOGIN_CANDIDATE}>
                <Button variant="ghost" size="md" tooltip="Sign in as a candidate">
                  Login
                </Button>
              </Link>
              <span className="relative inline-flex">
                <Link href={ROUTES.AUTH.REGISTER_CANDIDATE}>
                  <Button size="md" tooltip="Create a candidate account">
                    Register
                  </Button>
                </Link>
                <WinterCap />
              </span>
              <div className="mx-1 h-6 w-px bg-[var(--border)]" />
              <span className="relative inline-flex">
                <Link href={ROUTES.AUTH.LOGIN_EMPLOYER}>
                  <Button variant="highlight" size="md" tooltip="Sign in as an employer">
                    <Briefcase className="mr-1.5 h-4 w-4 lg:max-xl:hidden" />
                    For Employers
                  </Button>
                </Link>
                <WinterCap />
              </span>
            </div>
          )}

          {/* Mobile hamburger */}
          <Tooltip content={mobileMenuOpen ? 'Close menu' : 'Open menu'}>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="rounded-lg p-2 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)] sm:p-2.5 lg:hidden"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls={mobileMenuOpen ? 'mobile-nav' : undefined}
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Mobile Menu */}
      {/* The panel is taller than the viewport once Services + Resources are
          expanded, and it had no scroll container — everything past the fold
          was simply unreachable. `5rem` is the header height (h-20), so the
          panel takes the rest of the screen and scrolls inside itself.
          `overscroll-contain` stops the scroll chaining to the page behind it,
          and `scrollbar-hide` keeps the bar out of sight. That utility is
          defined in globals.css — it is the only scrollbar-hiding class this
          project has, so use it rather than inventing a variant name. */}
      {mobileMenuOpen && (
        <div
          data-lenis-prevent
          id="mobile-nav"
          // The header is h-20 (5rem; 4rem left the last 1rem below the
          // screen), and the last row stays clear of the home indicator
          className="animate-slide-down scrollbar-hide pb-safe max-h-[calc(100dvh-5rem-var(--launch-bar-h,0px))] overflow-y-auto overscroll-contain border-t border-[var(--border)] bg-white lg:hidden"
          role="navigation"
          aria-label="Mobile navigation"
        >
          <nav className="flex flex-col px-4 py-3">
            {publicNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={closeMobileMenu}
                  className={cn(
                    'flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                    pathname === item.href
                      ? 'bg-primary-light text-primary'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  <Icon className="h-4 w-4 flex-none" />
                  {item.label}
                </Link>
              );
            })}

            {/* Mobile Jobs + Companies accordion (Phase 10). */}
            <MobileNavMegaMenu onNavigate={closeMobileMenu} />

            {/* Services — a collapsed accordion, matching Jobs and Companies
                above. It used to render fully expanded, which pushed
                Resources and the auth actions far below the fold and made the
                menu read as one long undifferentiated list. Same trigger
                markup and same chevron behaviour as MobileNavMegaMenu. */}
            <button
              type="button"
              onClick={() => setMobileServicesOpen((v) => !v)}
              aria-expanded={mobileServicesOpen}
              className={cn(
                'flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium',
                onCommunity
                  ? 'bg-primary-light text-primary'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
              )}
            >
              <span className="inline-flex items-center gap-2">
                <Tag className="h-4 w-4" />
                Services
              </span>
              <ChevronDown
                className={cn('h-4 w-4 transition-transform', mobileServicesOpen && 'rotate-180')}
              />
            </button>
            {mobileServicesOpen && (
              <div className="pb-2 pl-6">
                {serviceMenu.map((group) => (
                  <div key={group.heading}>
                    <p className="mt-1.5 mb-0.5 px-3 text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                      {group.heading}
                    </p>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={closeMobileMenu}
                          className={cn(
                            'flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                            isAt(pathname, item.href)
                              ? 'bg-primary-light text-primary'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                          )}
                        >
                          <Icon className="h-4 w-4 flex-none" />
                          <span className="flex-1">{item.label}</span>
                          {item.saving && <PremiumSavingNote short className="text-xs" />}
                          {item.badge && (
                            <span className="bg-primary animate-blink inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase motion-reduce:animate-none">
                              {item.badge}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                ))}
                <Link
                  href={ROUTES.BILLING.PRICING}
                  onClick={closeMobileMenu}
                  className={cn(
                    'mt-1 block rounded-lg px-3 py-2 text-xs font-medium transition-colors',
                    pathname === ROUTES.BILLING.PRICING
                      ? 'text-primary'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]',
                  )}
                >
                  See all plans →
                </Link>
              </div>
            )}

            {/* Resources section — the same items (About / Contact / Help /
                Legal & Docs) that the desktop Resources dropdown renders, flattened
                into a labelled group so all routes remain reachable
                without a second tap on mobile. Matches the Pricing
                section's "header + indented links" shape just above. */}
            <p className="mt-3 mb-1 flex items-center gap-1.5 px-3 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              <BookOpen className="h-3.5 w-3.5" />
              Resources
            </p>
            {resourcesMenuItems.map((child) => {
              const Icon = child.icon;
              return (
                <Link
                  key={child.href}
                  href={child.href}
                  onClick={closeMobileMenu}
                  className={cn(
                    'flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                    pathname === child.href
                      ? 'bg-primary-light text-primary'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  <Icon className="h-4 w-4 flex-none" />
                  <span className="flex-1">{child.label}</span>
                </Link>
              );
            })}

            {!isAuthenticated && (
              <div className="mt-3 flex flex-col gap-2 border-t border-[var(--border)] pt-3">
                <Link href={ROUTES.AUTH.LOGIN_CANDIDATE} onClick={closeMobileMenu}>
                  <Button variant="outline" fullWidth>
                    Login
                  </Button>
                </Link>
                <Link href={ROUTES.AUTH.REGISTER_CANDIDATE} onClick={closeMobileMenu}>
                  <Button fullWidth>Register</Button>
                </Link>
                <Link href={ROUTES.AUTH.LOGIN_EMPLOYER} onClick={closeMobileMenu}>
                  <Button variant="ghost" fullWidth>
                    <Briefcase className="mr-1.5 h-4 w-4" />
                    For Employers
                  </Button>
                </Link>
              </div>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}
