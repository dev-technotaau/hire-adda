'use client';

import { useEffect, useRef, useState, useMemo, Fragment } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useUnreadCount } from '@/hooks/use-notifications';
import { useSocket } from '@/hooks/use-socket';
import { superAdminWhatsappService } from '@/services/super-admin-whatsapp.service';
import {
  LayoutDashboard,
  User,
  Briefcase,
  FileText,
  Bookmark,
  Settings,
  Building2,
  Users,
  PlusCircle,
  BarChart3,
  Shield,
  ShieldCheck,
  ClipboardList,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  FileBarChart,
  HelpCircle,
  Mail,
  MessageSquare,
  MessageCircle,
  ToggleLeft,
  Sparkles,
  Heart,
  Bell,
  Receipt,
  CreditCard,
  Repeat,
  Coins,
  Tag,
  DollarSign,
  AlertCircle,
  Headphones,
  ListPlus,
  Star,
  Handshake,
  Send,
  Network,
  UserCheck,
} from 'lucide-react';
import { cn, resolveActiveNavHref } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { useUIStore } from '@/store/ui.store';
import { ROUTES } from '@/constants/routes';
import Tooltip from '@/components/ui/Tooltip';
import { useEntitlements } from '@/hooks/use-entitlements';
import { getRolePricingHref } from '@/lib/pricing-href';
import type { LucideIcon } from 'lucide-react';
import type { Role } from '@/types/auth';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /**
   * Optional feature key this nav item requires. When set, the item is
   * hidden from users whose active entitlement snapshot does not include
   * the feature. Items without a `requiresFeature` are always shown.
   *
   * Mirrors backend plan-gate keys (e.g. `feature.job_post`, `feature.cv_db_access`).
   */
  requiresFeature?: string;
  /**
   * When set, the sidebar fetches the unread count for this
   * notification category and renders a small badge next to the
   * label. 30s polling, pauses when tab is hidden — same as the
   * top-bar global notifications bell.
   */
  notificationCategory?: string;
  /**
   * When true, the sidebar fetches the count of unread WhatsApp
   * conversations and renders a small badge next to the label.
   * Used by the super-admin WhatsApp Inbox item. Polls every 60s and
   * is only queried for SUPER_ADMIN users.
   */
  whatsappUnread?: boolean;
}

/** A collapsible accordion section of the sidebar. */
export interface NavGroup {
  label: string;
  items: NavItem[];
}

/**
 * The full sidebar layout for a role: a handful of always-visible "top"
 * tabs followed by named, collapsible accordion groups. This replaces the
 * old flat per-role arrays so the (otherwise huge) dashboard nav stays
 * compact — only the group that owns the current route is expanded.
 */
export interface NavStructure {
  top: NavItem[];
  groups: NavGroup[];
}

// ───────────────────────────────────────────────────────────────────────
// Billing nav (built per role — two items vary by role)
// ───────────────────────────────────────────────────────────────────────
//
//   - Plans: routes to the role-scoped /pricing/{candidate,employer} page
//     so the user doesn't land on the catch-all and have to scroll past
//     plans that don't apply to them.
//
//   - Subscriptions: the only recurring SKU is VENDOR_CONNECT (MONTHLY;
//     every other plan is ONE_TIME — see backend/src/scripts/seed-plans.ts),
//     which employers hold. The tab is feature-gated on feature.vendor_leads
//     so candidates / non-subscribed employers don't navigate to an
//     always-empty page.
function buildBillingNav(role: Role | undefined): NavItem[] {
  const items: NavItem[] = [
    { label: 'Plans', href: getRolePricingHref(role), icon: Tag },
    { label: 'Credits & quotas', href: ROUTES.BILLING.CREDITS, icon: Coins },
  ];
  if (role === 'EMPLOYER') {
    items.push({
      label: 'Subscriptions',
      href: ROUTES.BILLING.SUBSCRIPTIONS,
      icon: Repeat,
      requiresFeature: 'feature.vendor_leads',
    });
  }
  items.push(
    { label: 'Order history', href: ROUTES.BILLING.ORDERS, icon: Receipt },
    { label: 'Invoices', href: ROUTES.BILLING.INVOICES, icon: FileText },
    { label: 'Payment methods', href: ROUTES.BILLING.PAYMENT_METHODS, icon: CreditCard },
  );
  return items;
}

// Super-admin financial centre — its own grouped section.
const superAdminBillingNav: NavItem[] = [
  { label: 'Financial centre', href: '/super-admin/billing', icon: DollarSign },
  { label: 'Transactions', href: '/super-admin/billing/transactions', icon: Receipt },
  { label: 'Refunds', href: '/super-admin/billing/refunds', icon: AlertCircle },
  { label: 'Settlements', href: '/super-admin/billing/settlements', icon: DollarSign },
  { label: 'Disputes', href: '/super-admin/billing/disputes', icon: AlertCircle },
  { label: 'Plan catalog', href: '/super-admin/billing/plans', icon: Tag },
  { label: 'Coupons', href: '/super-admin/billing/coupons', icon: Tag },
  { label: 'Quote requests', href: '/super-admin/billing/quotes', icon: MessageSquare },
  { label: 'Fraud queue', href: '/super-admin/billing/fraud', icon: Shield },
  { label: 'Billing settings', href: '/super-admin/billing/settings', icon: Settings },
];

// ───────────────────────────────────────────────────────────────────────
// Per-role nav structures (top tabs + accordion groups)
// ───────────────────────────────────────────────────────────────────────

function candidateStructure(): NavStructure {
  return {
    top: [
      { label: 'Dashboard', href: ROUTES.CANDIDATE.DASHBOARD, icon: LayoutDashboard },
      { label: 'Profile', href: ROUTES.CANDIDATE.PROFILE, icon: User },
    ],
    groups: [
      {
        label: 'Job Search',
        items: [
          { label: 'Search Jobs', href: ROUTES.CANDIDATE.JOBS, icon: Search },
          { label: 'Find Companies', href: '/candidate/companies', icon: Building2 },
          { label: 'Recommendations', href: ROUTES.CANDIDATE.RECOMMENDATIONS, icon: Sparkles },
          { label: 'Saved Jobs', href: ROUTES.CANDIDATE.SAVED_JOBS, icon: Bookmark },
          { label: 'Job Alerts', href: ROUTES.CANDIDATE.JOB_ALERTS, icon: Bell },
        ],
      },
      {
        label: 'My Activity',
        items: [
          { label: 'Applications', href: ROUTES.CANDIDATE.APPLICATIONS, icon: FileText },
          {
            label: 'Following',
            href: '/candidate/following',
            icon: Heart,
            notificationCategory: 'followed_company_new_job',
          },
          { label: 'My reviews', href: '/candidate/reviews', icon: Star },
          { label: 'Analytics', href: ROUTES.CANDIDATE.ANALYTICS, icon: BarChart3 },
        ],
      },
      { label: 'Billing', items: buildBillingNav('CANDIDATE') },
      {
        label: 'Account',
        items: [
          { label: 'Verification', href: ROUTES.CANDIDATE.VERIFICATION, icon: ShieldCheck },
          { label: 'Settings', href: ROUTES.CANDIDATE.SETTINGS, icon: Settings },
          { label: 'Help & Support', href: ROUTES.CANDIDATE.HELP, icon: HelpCircle },
        ],
      },
    ],
  };
}

function employerStructure(): NavStructure {
  return {
    top: [
      { label: 'Dashboard', href: ROUTES.EMPLOYER.DASHBOARD, icon: LayoutDashboard },
      { label: 'Company Profile', href: ROUTES.EMPLOYER.PROFILE, icon: Building2 },
    ],
    groups: [
      {
        label: 'Hiring',
        items: [
          {
            label: 'Post Job',
            href: ROUTES.EMPLOYER.POST_JOB,
            icon: PlusCircle,
            requiresFeature: 'feature.job_post',
          },
          {
            label: 'My Jobs',
            href: ROUTES.EMPLOYER.MY_JOBS,
            icon: Briefcase,
            requiresFeature: 'feature.job_post',
          },
          {
            label: 'Applications',
            href: ROUTES.EMPLOYER.APPLICATIONS,
            icon: ClipboardList,
            requiresFeature: 'feature.job_post',
          },
          {
            label: 'Find Candidates',
            href: ROUTES.EMPLOYER.CANDIDATES,
            icon: Users,
            requiresFeature: 'feature.cv_db_access',
          },
          {
            label: 'Saved Candidates',
            href: ROUTES.EMPLOYER.SAVED_CANDIDATES,
            icon: Bookmark,
            requiresFeature: 'feature.cv_db_access',
          },
          {
            label: 'Assisted Hiring',
            href: ROUTES.EMPLOYER.ASSISTED_HIRING,
            icon: Headphones,
            requiresFeature: 'feature.assisted_hiring',
          },
        ],
      },
      {
        label: 'Brand & Insights',
        items: [
          {
            label: 'Followers',
            href: '/employer/followers',
            icon: Heart,
            notificationCategory: 'company_follower',
          },
          {
            label: 'Reviews',
            href: '/employer/reviews',
            icon: Star,
            notificationCategory: 'company_new_review',
          },
          { label: 'Analytics', href: ROUTES.EMPLOYER.ANALYTICS, icon: BarChart3 },
        ],
      },
      {
        // Vendor Connect — an employer capability, not a separate role. The
        // hub is always visible (it carries the subscribe upsell); the
        // working surfaces appear once the VENDOR_CONNECT plan grants
        // feature.vendor_leads. "My Vendor Requests" + "Recruitment
        // Partners" are open to any employer (hiring/sending a lead from
        // the public /vendors directory isn't plan-gated).
        label: 'Vendor Connect',
        items: [
          { label: 'Vendor Connect', href: ROUTES.EMPLOYER.VENDOR_HUB, icon: Handshake },
          { label: 'My Vendor Requests', href: ROUTES.EMPLOYER.VENDOR_REQUESTS, icon: Send },
          {
            label: 'Hiring Job Board',
            href: ROUTES.EMPLOYER.VENDOR_JOBS,
            icon: Briefcase,
            requiresFeature: 'feature.vendor_leads',
          },
          {
            label: 'Lead Inbox',
            href: ROUTES.EMPLOYER.VENDOR_LEADS,
            icon: Mail,
            requiresFeature: 'feature.vendor_leads',
          },
          {
            label: 'Vendor Profile',
            href: ROUTES.EMPLOYER.VENDOR_PROFILE,
            icon: Building2,
            requiresFeature: 'feature.vendor_leads',
          },
          { label: 'Recruitment Partners', href: ROUTES.VENDORS_PUBLIC.LIST, icon: Network },
        ],
      },
      { label: 'Billing', items: buildBillingNav('EMPLOYER') },
      {
        label: 'Account',
        items: [
          { label: 'Team', href: ROUTES.EMPLOYER.TEAM, icon: Users },
          { label: 'Verification', href: ROUTES.EMPLOYER.VERIFICATION, icon: ShieldCheck },
          { label: 'Settings', href: ROUTES.EMPLOYER.SETTINGS, icon: Settings },
          { label: 'Help & Support', href: ROUTES.EMPLOYER.HELP, icon: HelpCircle },
        ],
      },
    ],
  };
}

function adminStructure(): NavStructure {
  return {
    top: [
      { label: 'Dashboard', href: ROUTES.ADMIN.DASHBOARD, icon: LayoutDashboard },
      { label: 'Analytics', href: ROUTES.ADMIN.ANALYTICS, icon: BarChart3 },
    ],
    groups: [
      {
        label: 'Management',
        items: [
          { label: 'Users', href: ROUTES.ADMIN.USERS, icon: Users },
          { label: 'Jobs', href: ROUTES.ADMIN.JOBS, icon: Briefcase },
          { label: 'Applications', href: ROUTES.ADMIN.APPLICATIONS, icon: FileText },
        ],
      },
      {
        label: 'Trust & Safety',
        items: [
          { label: 'Verifications', href: ROUTES.ADMIN.VERIFICATIONS, icon: ShieldCheck },
          { label: 'Moderation', href: ROUTES.ADMIN.MODERATION, icon: Shield },
        ],
      },
      {
        label: 'Operations',
        items: [
          { label: 'Audit Logs', href: ROUTES.ADMIN.AUDIT_LOGS, icon: ClipboardList },
          { label: 'Reports', href: ROUTES.ADMIN.REPORTS, icon: FileBarChart },
          { label: 'Email Templates', href: ROUTES.ADMIN.EMAIL_TEMPLATES, icon: Mail },
          { label: 'Support Tickets', href: ROUTES.ADMIN.TICKETS, icon: MessageSquare },
          { label: 'Settings', href: ROUTES.ADMIN.SETTINGS, icon: Settings },
        ],
      },
    ],
  };
}

function superAdminStructure(): NavStructure {
  return {
    top: [
      { label: 'Dashboard', href: ROUTES.SUPER_ADMIN.DASHBOARD, icon: LayoutDashboard },
      { label: 'Platform Analytics', href: ROUTES.SUPER_ADMIN.ANALYTICS, icon: BarChart3 },
    ],
    groups: [
      {
        label: 'People & Access',
        items: [
          { label: 'Manage Users', href: ROUTES.SUPER_ADMIN.USERS, icon: Users },
          { label: 'Manage Admins', href: ROUTES.SUPER_ADMIN.ADMINS, icon: Shield },
          { label: 'Teams', href: '/super-admin/teams', icon: Users },
        ],
      },
      {
        label: 'Content & Moderation',
        items: [
          { label: 'Jobs', href: ROUTES.SUPER_ADMIN.JOBS, icon: Briefcase },
          { label: 'Post a Job', href: ROUTES.SUPER_ADMIN.JOB_NEW, icon: PlusCircle },
          { label: 'Applications', href: ROUTES.ADMIN.APPLICATIONS, icon: FileText },
          { label: 'Verifications', href: ROUTES.ADMIN.VERIFICATIONS, icon: ShieldCheck },
          { label: 'Moderation', href: ROUTES.ADMIN.MODERATION, icon: Shield },
          {
            label: 'Reviews',
            href: '/super-admin/reviews',
            icon: Star,
            notificationCategory: 'review_auto_flagged',
          },
          { label: 'Curated Listings', href: '/super-admin/curated-listings', icon: ListPlus },
          { label: 'Follow Graph', href: '/super-admin/follows', icon: Heart },
        ],
      },
      {
        label: 'Vendors & Hiring',
        items: [
          { label: 'Vendors', href: '/super-admin/vendors', icon: Building2 },
          { label: 'Assisted Hiring', href: '/super-admin/assisted-hiring', icon: Headphones },
        ],
      },
      {
        label: 'Support',
        items: [
          { label: 'Support Tickets', href: ROUTES.ADMIN.TICKETS, icon: MessageSquare },
          { label: 'Ticket Analytics', href: ROUTES.SUPER_ADMIN.TICKETS, icon: BarChart3 },
          { label: 'Email Templates', href: ROUTES.ADMIN.EMAIL_TEMPLATES, icon: Mail },
        ],
      },
      {
        label: 'WhatsApp',
        items: [
          {
            label: 'Inbox',
            href: ROUTES.SUPER_ADMIN.WHATSAPP,
            icon: MessageCircle,
            whatsappUnread: true,
          },
          { label: 'Templates', href: ROUTES.SUPER_ADMIN.WHATSAPP_TEMPLATES, icon: FileText },
          { label: 'Contacts', href: ROUTES.SUPER_ADMIN.WHATSAPP_CONTACTS, icon: Users },
          {
            label: 'Platform Users',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_PLATFORM_USERS,
            icon: UserCheck,
          },
          { label: 'Campaigns', href: ROUTES.SUPER_ADMIN.WHATSAPP_CAMPAIGNS, icon: Send },
          { label: 'Analytics', href: ROUTES.SUPER_ADMIN.WHATSAPP_ANALYTICS, icon: BarChart3 },
          { label: 'Settings', href: ROUTES.SUPER_ADMIN.WHATSAPP_SETTINGS, icon: Settings },
        ],
      },
      { label: 'Billing & Finance', items: superAdminBillingNav },
      {
        label: 'Platform',
        items: [
          { label: 'Audit Logs', href: ROUTES.ADMIN.AUDIT_LOGS, icon: ClipboardList },
          { label: 'Reports', href: ROUTES.ADMIN.REPORTS, icon: FileBarChart },
          { label: 'Feature Flags', href: ROUTES.SUPER_ADMIN.FEATURE_FLAGS, icon: ToggleLeft },
          { label: 'System Config', href: ROUTES.SUPER_ADMIN.CONFIG, icon: Settings },
          { label: 'Security', href: ROUTES.SUPER_ADMIN.SETTINGS, icon: Shield },
        ],
      },
    ],
  };
}

export function getNavStructure(role: string | undefined): NavStructure {
  switch (role) {
    case 'CANDIDATE':
      return candidateStructure();
    case 'EMPLOYER':
      return employerStructure();
    case 'ADMIN':
      return adminStructure();
    case 'SUPER_ADMIN':
      return superAdminStructure();
    default:
      return { top: [], groups: [] };
  }
}

/**
 * Drop feature-gated items the user can't access, then drop any group
 * that became empty. Shared by the desktop + mobile sidebars so they stay
 * in lockstep.
 */
export function filterStructureByFeature(
  structure: NavStructure,
  keep: (it: NavItem) => boolean,
): NavStructure {
  return {
    top: structure.top.filter(keep),
    groups: structure.groups
      .map((g) => ({ label: g.label, items: g.items.filter(keep) }))
      .filter((g) => g.items.length > 0),
  };
}

// ───────────────────────────────────────────────────────────────────────
// Shared nav renderer (desktop + mobile)
// ───────────────────────────────────────────────────────────────────────

/**
 * Renders the grouped, accordion sidebar nav. Used by both the desktop
 * Sidebar and the MobileSidebar so highlighting / grouping / badges stay
 * identical across breakpoints.
 *
 * Expansion rule: the group that owns the active route is ALWAYS expanded
 * (so the highlighted tab can never be hidden); every other group is
 * collapsed by default and freely toggle-able within the current view.
 * The component remounts on every navigation (DashboardLayout lives inside
 * each page), so manual toggles naturally reset to "active group only" on
 * the next page — keeping the nav compact without any persistence quirks.
 */
export function SidebarNavTree({
  structure,
  pathname,
  collapsed,
  onNavigate,
}: {
  structure: NavStructure;
  pathname: string;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  // Active href resolved GLOBALLY across every visible item (top + all
  // groups) via longest-prefix match, so exactly one tab highlights even
  // when a parent route prefixes a child in another group.
  const activeHref = useMemo(() => {
    const hrefs = [...structure.top, ...structure.groups.flatMap((g) => g.items)].map(
      (i) => i.href,
    );
    return resolveActiveNavHref(hrefs, pathname);
  }, [structure, pathname]);

  const activeGroup = useMemo(
    () => structure.groups.find((g) => g.items.some((i) => i.href === activeHref))?.label ?? null,
    [structure.groups, activeHref],
  );

  // Per-group expand override the user set this view (label -> open?).
  // Absent ⇒ default: the group that owns the active route is open, the
  // rest collapsed. DERIVED during render (not via an effect), so it tracks
  // the active route correctly even when the auth / entitlement snapshot
  // resolves AFTER mount — no setState-in-effect, no dead toggle, and the
  // active group stays freely collapsible. State resets per navigation (the
  // tree remounts), so each page falls back to "its active group open".
  const [override, setOverride] = useState<Map<string, boolean>>(() => new Map());
  const isGroupOpen = (label: string) =>
    override.has(label) ? (override.get(label) as boolean) : label === activeGroup;
  const toggleGroup = (label: string) =>
    setOverride((prev) => {
      const open = prev.has(label) ? (prev.get(label) as boolean) : label === activeGroup;
      const next = new Map(prev);
      next.set(label, !open);
      return next;
    });

  // Collapsed (icon-only) rail — accordion headers need text, so flatten
  // every group into a divided icon list. Every tab stays reachable.
  if (collapsed) {
    return (
      <>
        <NavItemsList
          items={structure.top}
          activeHref={activeHref}
          collapsed
          onNavigate={onNavigate}
        />
        {structure.groups.map((g) => (
          <Fragment key={g.label}>
            <div className="my-3 border-t border-[var(--border)]" />
            <NavItemsList
              items={g.items}
              activeHref={activeHref}
              collapsed
              onNavigate={onNavigate}
            />
          </Fragment>
        ))}
      </>
    );
  }

  return (
    <>
      <NavItemsList
        items={structure.top}
        activeHref={activeHref}
        collapsed={false}
        onNavigate={onNavigate}
      />
      <div className="mt-2 space-y-0.5">
        {structure.groups.map((g) => (
          <AccordionGroup
            key={g.label}
            group={g}
            expanded={isGroupOpen(g.label)}
            activeHref={activeHref}
            onToggle={() => toggleGroup(g.label)}
            onNavigate={onNavigate}
          />
        ))}
      </div>
    </>
  );
}

function AccordionGroup({
  group,
  expanded,
  activeHref,
  onToggle,
  onNavigate,
}: {
  group: NavGroup;
  expanded: boolean;
  activeHref: string | null;
  onToggle: () => void;
  onNavigate?: () => void;
}) {
  // Stable, valid HTML id for the disclosure panel (labels carry spaces
  // and `&`, which aren't valid in an id).
  const panelId = `navgrp-${group.label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
  const badgedItems = group.items.filter((i) => i.notificationCategory);
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={expanded ? panelId : undefined}
        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text-secondary)]"
      >
        <span className="truncate">{group.label}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          {/* While collapsed, roll the items' unread counts up onto the
              header so the notification signal isn't hidden inside the
              folded group. (When expanded, the per-item badges show.) */}
          {!expanded &&
            badgedItems.map((i) => (
              <HeaderUnreadBadge key={i.href} category={i.notificationCategory as string} />
            ))}
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 transition-transform duration-200',
              expanded && 'rotate-180',
            )}
          />
        </span>
      </button>
      {/* `initial={false}` keeps the active group open instantly on mount
          (no enter animation) — important so the scroll-restore reads the
          final height. User toggles after mount animate smoothly; collapsed
          content unmounts so its links leave the tab order. */}
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="body"
            id={panelId}
            role="region"
            aria-label={group.label}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
            className="overflow-hidden"
          >
            <div className="pt-0.5 pb-1">
              <NavItemsList
                items={group.items}
                activeHref={activeHref}
                collapsed={false}
                onNavigate={onNavigate}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function NavItemsList({
  items,
  activeHref,
  collapsed,
  onNavigate,
}: {
  items: NavItem[];
  activeHref: string | null;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const isActive = item.href === activeHref;
        const Icon = item.icon;
        return (
          <li key={item.href}>
            <Tooltip
              content={collapsed ? item.label : `Navigate to ${item.label}`}
              position={collapsed ? 'right' : 'top'}
            >
              <Link
                href={item.href}
                onClick={onNavigate}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-200',
                  isActive
                    ? 'bg-primary-light text-primary'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
                  collapsed && 'justify-center px-2',
                )}
              >
                <Icon className="h-5 w-5 shrink-0" />
                {!collapsed && <span className="flex-1">{item.label}</span>}
                {/* Unread badge — only renders when the nav item declares a
                    notificationCategory. Polls every 30s and pauses when
                    the tab is hidden. */}
                {item.notificationCategory && !collapsed && (
                  <NavItemUnreadBadge category={item.notificationCategory} />
                )}
                {/* WhatsApp inbox unread badge — counts unread WA
                    conversations. Only renders for the flagged item and
                    only queries for SUPER_ADMIN users. */}
                {item.whatsappUnread && !collapsed && <WhatsappUnreadBadge />}
              </Link>
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}

// sessionStorage key for persisting sidebar scrollTop. DashboardLayout
// is wrapped *inside* each page (rather than living in a Next.js
// `layout.tsx`), so the chrome unmounts on every navigation and the
// nav's native scroll position resets to 0. Saving on scroll +
// restoring on mount makes the sidebar feel like a persistent layout.
// Session-scoped (not local) so the position resets across tabs/days
// instead of pinning the user mid-list forever.
const SIDEBAR_SCROLL_KEY = 'ha:sidebar-scroll';

export default function Sidebar() {
  const pathname = usePathname();
  const { user } = useAuthStore();
  const { sidebarCollapsed, toggleSidebarCollapsed } = useUIStore();
  const { hasFeature, isLoading: entitlementsLoading } = useEntitlements();
  const navRef = useRef<HTMLElement>(null);

  // Restore the saved scroll position once the nav element exists. We
  // depend on `entitlementsLoading` so when the snapshot settles and
  // the items list shrinks/grows we re-apply — otherwise a value saved
  // against the larger pre-settle layout could overshoot the post-
  // settle scrollHeight and silently clamp to a different visible row.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    if (typeof window === 'undefined') return;
    const saved = window.sessionStorage.getItem(SIDEBAR_SCROLL_KEY);
    if (saved === null) return;
    const top = Number(saved);
    if (!Number.isFinite(top)) return;
    // Defer one frame so the items list has its final height before
    // we clamp the scrollTop against scrollHeight.
    const id = window.requestAnimationFrame(() => {
      if (nav.isConnected) nav.scrollTop = top;
    });
    return () => window.cancelAnimationFrame(id);
  }, [entitlementsLoading]);

  // Items without `requiresFeature` always show. Items with one are kept
  // only when the active entitlement snapshot resolves the flag to true.
  // While the snapshot is still loading we keep gated items visible to
  // avoid a flash of disappearing nav — the page itself will guard
  // access via PlanGate / EmployerPlanGuard.
  const keep = (it: NavItem) =>
    !it.requiresFeature || entitlementsLoading || hasFeature(it.requiresFeature);
  const structure = filterStructureByFeature(getNavStructure(user?.role), keep);

  return (
    <aside
      className={cn(
        'sticky top-18 hidden h-[calc(100vh-4.5rem)] flex-col border-r border-[var(--border)] bg-white transition-all duration-300 lg:flex',
        sidebarCollapsed ? 'w-16' : 'w-64',
      )}
    >
      <nav
        ref={navRef}
        data-lenis-prevent
        // Cheap direct write — scrollTop fires often, but writing a
        // short string to sessionStorage on each event is well under
        // the budget (single-digit µs). Avoids the complication of a
        // debounce timer that has to be cleared on unmount.
        onScroll={(e) => {
          if (typeof window === 'undefined') return;
          window.sessionStorage.setItem(
            SIDEBAR_SCROLL_KEY,
            String((e.currentTarget as HTMLElement).scrollTop),
          );
        }}
        className="flex-1 overflow-y-auto overscroll-contain px-3 py-4"
      >
        <SidebarNavTree structure={structure} pathname={pathname} collapsed={sidebarCollapsed} />
      </nav>

      {/* Collapse toggle */}
      <div className="border-t border-[var(--border)] p-3">
        <Tooltip
          content={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          position="right"
        >
          <button
            onClick={toggleSidebarCollapsed}
            className="flex w-full items-center justify-center rounded-lg p-2 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </Tooltip>
      </div>
    </aside>
  );
}

/**
 * Inline unread-count badge for sidebar nav items. Polls every 30s
 * via the existing useUnreadCount hook (paused when tab is hidden).
 * Hides itself when count is 0 to avoid visual noise.
 */
function NavItemUnreadBadge({ category }: { category: string }) {
  const { data } = useUnreadCount(category);
  const count = data?.data?.count ?? 0;
  if (count <= 0) return null;
  return (
    <span
      className="ml-2 inline-flex min-w-[20px] items-center justify-center rounded-full bg-[var(--primary)] px-1.5 py-0.5 text-[10px] font-bold text-white"
      aria-label={`${count} unread`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/**
 * Unread badge for the super-admin WhatsApp Inbox nav item. Reads the
 * `total` of unread conversations via a lightweight listConversations
 * query (limit 1, just for the count). Polls every 60s, refetches in the
 * background, and only runs for SUPER_ADMIN users. Hides itself at zero.
 */
function WhatsappUnreadBadge() {
  const { user } = useAuthStore();
  const { socket } = useSocket();
  const qc = useQueryClient();
  const enabled = user?.role === 'SUPER_ADMIN';
  const { data } = useQuery({
    queryKey: ['wa-inbox-unread-total'],
    // Single lightweight aggregate (sum of unread messages) — fast enough to
    // refetch instantly on every socket event, so the badge stays real-time.
    queryFn: () => superAdminWhatsappService.getUnreadTotal(),
    enabled,
    // The poll is only a fallback (e.g. if the socket is down). Real-time
    // updates come from the socket subscription below; refetch on focus so a
    // tab returning to the foreground reconciles anything missed while hidden.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  // Real-time sync: refresh the unread total the instant a message arrives or a
  // conversation's read state changes — no waiting for the 60s poll. Both
  // events fan out to the `wa:inbox` room this SUPER_ADMIN socket auto-joins
  // (backend markRead emits `wa:conversation`; new inbound emits both).
  useEffect(() => {
    if (!socket || !enabled) return;
    const onMessage = (d: { message?: { direction?: string } }) => {
      // Only inbound messages can raise the unread total; ignore outbound echoes.
      if (d?.message?.direction === 'INBOUND') {
        qc.invalidateQueries({ queryKey: ['wa-inbox-unread-total'] });
      }
    };
    const onConversation = () => {
      // Covers mark-read (unread → 0), inbound unread bumps, and status changes.
      qc.invalidateQueries({ queryKey: ['wa-inbox-unread-total'] });
    };
    socket.on('wa:message', onMessage);
    socket.on('wa:conversation', onConversation);
    return () => {
      socket.off('wa:message', onMessage);
      socket.off('wa:conversation', onConversation);
    };
  }, [socket, enabled, qc]);
  const count = data?.data?.total ?? 0;
  if (!enabled || count <= 0) return null;
  return (
    <span
      className="ml-2 inline-flex min-w-[20px] items-center justify-center rounded-full bg-[var(--primary)] px-1.5 py-0.5 text-[10px] font-bold text-white"
      aria-label={`${count} unread WhatsApp messages`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/**
 * Compact unread badge rolled up onto a collapsed accordion group header
 * so a folded group still surfaces its items' unread signal. Same 30s
 * poll as the per-item badge; hides itself at zero.
 */
function HeaderUnreadBadge({ category }: { category: string }) {
  const { data } = useUnreadCount(category);
  const count = data?.data?.count ?? 0;
  if (count <= 0) return null;
  return (
    <span
      className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[9px] font-bold text-white"
      aria-label={`${count} unread`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}
