'use client';

import {
  useEffect,
  useRef,
  useState,
  useMemo,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useUnreadCount } from '@/hooks/use-notifications';
import { useSocket } from '@/hooks/use-socket';
import { useNavCounters, useNavCountersLive } from '@/hooks/use-nav-counters';
import { NAV_COUNTER_META, type NavCounterKey } from '@/types/nav-counters';
import { superAdminWhatsappService } from '@/services/super-admin-whatsapp.service';
import { superAdminEmailService } from '@/services/super-admin-email.service';
import {
  Activity,
  AlertCircle,
  Archive,
  AtSign,
  BadgeCheck,
  BarChart3,
  Bell,
  BookOpen,
  Bookmark,
  Briefcase,
  Building,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Coins,
  Compass,
  Copy,
  CreditCard,
  Database,
  DatabaseZap,
  DollarSign,
  FileBarChart,
  FileText,
  FileUser,
  Files,
  Filter,
  Fingerprint,
  Flag,
  FolderOpen,
  Gauge,
  Globe,
  Handshake,
  Headphones,
  Heart,
  HelpCircle,
  History,
  Inbox,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Link2,
  ListChecks,
  ListPlus,
  Mail,
  MailCheck,
  MailX,
  Megaphone,
  MessageCircle,
  MessageSquare,
  MessageSquareReply,
  MonitorDot,
  Network,
  Newspaper,
  PlugZap,
  PlusCircle,
  Radio,
  Receipt,
  Repeat,
  Route,
  Rss,
  ScanSearch,
  ScrollText,
  Bot,
  Search,
  Send,
  Server,
  Settings,
  Share2,
  Shield,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  SquarePen,
  Stamp,
  GraduationCap,
  MessagesSquare,
  Star,
  Tag,
  Target,
  ToggleLeft,
  Trash2,
  TrendingUp,
  User,
  UserCheck,
  UserPlus,
  Users,
  UsersRound,
  Webhook,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import { cn, resolveActiveNavHref } from '@/lib/utils';
import { useNavParentHref } from './nav-parent';
import { useAuthStore } from '@/store/auth.store';
import { useUIStore } from '@/store/ui.store';
import { ROUTES } from '@/constants/routes';
import Tooltip from '@/components/ui/Tooltip';
import BrandIcon from '@/components/common/BrandIcon';
import { useCandidateMenu } from '@/hooks/use-candidate-menu';
import { useNavEntitlements } from '@/hooks/use-assisted-hiring';
import { usePermissions } from '@/hooks/use-permissions';
import { useTeamContext } from '@/hooks/use-team-context';
import type { TeamPermission } from '@/constants/team-permissions';
import { useSidebarPrefs } from '@/hooks/use-sidebar-prefs';
import { useBoxSmoothScroll } from '@/hooks/use-box-smooth-scroll';
import { PERM } from '@/constants/permissions';
import { BILLING_ADMIN_PAGES, type BillingAdminPageKey } from '@/constants/billing-admin-pages';
import { getRolePricingHref } from '@/lib/pricing-href';
import type { LucideIcon } from 'lucide-react';
import type { Role } from '@/types/auth';
import type { CandidateMenu } from '@/types/candidate-menu';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /**
   * Active on its own page only (a dashboard). Otherwise it's active on any
   * page under its address that no other item claims (resolveActiveNavHref).
   */
  exact?: boolean;
  /**
   * Optional feature key this nav item requires. When set, the item is
   * hidden from users whose active entitlement snapshot does not include
   * the feature. Items without a `requiresFeature` are always shown.
   */
  requiresFeature?: string;
  /**
   * Admin PBAC key required to see this item. Hidden from admins who do
   * not hold it; super-admins always pass.
   *
   * Hiding is a UX affordance only — the page itself is guarded by
   * `DashboardLayout`'s `requiredPermission` and the API re-checks every
   * request. An admin who guesses the URL gets a permission-denied screen,
   * not data.
   */
  requiresPermission?: string;
  /**
   * Visible when the admin holds AT LEAST ONE of these.
   *
   * Needed where a single page legitimately serves two subjects — the Users
   * screen serves both `users.candidates.*` and `users.employers.*`, so
   * gating it on the candidate key alone hides it from an
   * employers-only admin who can perfectly well use it.
   */
  requiresAnyPermission?: string[];
  /**
   * Visible to SUPER_ADMIN only, and never grantable. Used for the
   * permission system itself and break-glass infrastructure (queues,
   * Kafka replay) — see the `superAdminOnly` nodes in the backend registry.
   */
  superAdminOnly?: boolean;
  /**
   * When set, the sidebar fetches the unread count for this notification
   * category and renders a small badge next to the label.
   */
  notificationCategory?: string;
  /**
   * When true, the sidebar fetches the count of unread WhatsApp conversations
   * and renders a small badge next to the label (SUPER_ADMIN only).
   */
  whatsappUnread?: boolean;
  /**
   * When true, the sidebar fetches the count of unread email replies and
   * renders a small badge next to the label (SUPER_ADMIN only).
   */
  emailUnread?: boolean;
  /**
   * Employer team permission this item needs (config/team-permissions on
   * the backend). The company's owner holds every one; a team member sees
   * the item when their seat works and holds it. Like `requiresFeature`,
   * hiding is a convenience: the page and the API check again.
   */
  requiresTeamPermission?: TeamPermission;
  /** Visible with ANY ONE of these team permissions. */
  requiresAnyTeamPermission?: TeamPermission[];
  /** Only for an employer who isn't in a company yet (no company, no seat). */
  onlyWithoutCompany?: boolean;
  /**
   * Only for some candidates, mostly by career stage: shown when their menu
   * has it (useCandidateMenu; the server decides).
   */
  candidateMenu?: keyof CandidateMenu;
  /** Shows the count of requests to join waiting for an answer. */
  teamRequestsBadge?: boolean;
  /**
   * Attention counters (GET /nav/counters, backend nav-counters.service): the
   * badge shows their sum and names each part for screen readers and on
   * hover. A counter the user may not see is absent from the answer, so it
   * adds nothing.
   */
  counters?: NavCounterKey[];
}

/** A collapsible accordion section of the sidebar. */
export interface NavGroup {
  label: string;
  /** Section glyph — shown on the header + the collapsed rail. */
  icon: LucideIcon;
  /** Optional brand mark (e.g. 'whatsapp') rendered instead of `icon`. */
  brandIcon?: string;
  items: NavItem[];
}

/**
 * The full sidebar layout for a role: a handful of always-visible "top" tabs
 * followed by named, collapsible accordion groups.
 */
export interface NavStructure {
  top: NavItem[];
  groups: NavGroup[];
}

// ───────────────────────────────────────────────────────────────────────
// Billing nav (built per role — two items vary by role)
// ───────────────────────────────────────────────────────────────────────
function buildBillingNav(role: Role | undefined): NavItem[] {
  const items: NavItem[] = [
    { label: 'Plans', href: getRolePricingHref(role), icon: Tag },
    // "My Plans" is the master view of what the user actually HOLDS, as opposed
    // to "Plans" above which is the catalogue. Both roles get it.
    {
      label: 'My Plans',
      href: ROUTES.BILLING.MY_PLANS,
      icon: Layers,
      counters: ['myPlansExpiring'],
    },
    { label: 'Credits & Quotas', href: ROUTES.BILLING.CREDITS, icon: Coins },
  ];
  if (role === 'EMPLOYER') {
    items.push({
      label: 'Subscriptions',
      href: ROUTES.BILLING.SUBSCRIPTIONS,
      icon: Repeat,
      requiresFeature: 'feature.vendor_leads',
      counters: ['subscriptionsHalted'],
    });
  }
  items.push(
    { label: 'Order History', href: ROUTES.BILLING.ORDERS, icon: Receipt },
    { label: 'Invoices', href: ROUTES.BILLING.INVOICES, icon: FileText },
    { label: 'Payment Methods', href: ROUTES.BILLING.PAYMENT_METHODS, icon: CreditCard },
  );
  return items;
}

// Super-admin financial centre — its own grouped section: every billing page,
// from constants/billing-admin-pages.ts (names, order, permissions). It's the
// only way between the billing pages since their header tab strip was
// removed (9 Dec 2026). Only the icons and the counters are set here.
const BILLING_PAGE_NAV: Record<BillingAdminPageKey, Pick<NavItem, 'icon' | 'counters'>> = {
  dashboard: { icon: DollarSign },
  analytics: { icon: BarChart3 },
  orders: { icon: ShoppingCart },
  transactions: { icon: Receipt },
  subscriptions: { icon: Repeat },
  // A request is the decision, a refund the money that moved: each counts its own
  'refund-requests': { icon: Inbox, counters: ['refundRequests'] },
  refunds: { icon: AlertCircle, counters: ['refundsPending'] },
  settlements: { icon: DollarSign },
  disputes: { icon: AlertCircle, counters: ['disputes'] },
  plans: { icon: Tag },
  coupons: { icon: Tag },
  quotes: { icon: MessageSquare, counters: ['quoteRequests'] },
  gst: { icon: Landmark },
  fraud: { icon: Shield, counters: ['fraudFlags'] },
  // Failed payment webhooks, where the Financial Centre and Billing Analytics send them
  webhooks: { icon: Webhook, counters: ['failedWebhooks'] },
  audit: { icon: History },
  ledger: { icon: BookOpen },
  users: { icon: User },
  settings: { icon: Settings },
};

const superAdminBillingNav: NavItem[] = BILLING_ADMIN_PAGES.map((page) => ({
  label: page.label,
  href: page.href,
  requiresPermission: page.permission,
  ...BILLING_PAGE_NAV[page.key],
}));

// ───────────────────────────────────────────────────────────────────────
// Per-role nav structures (top tabs + accordion groups)
// ───────────────────────────────────────────────────────────────────────

function candidateStructure(): NavStructure {
  return {
    top: [
      { label: 'Dashboard', href: ROUTES.CANDIDATE.DASHBOARD, icon: LayoutDashboard, exact: true },
      { label: 'Profile', href: ROUTES.CANDIDATE.PROFILE, icon: User },
      { label: 'Resume Builder', href: ROUTES.CANDIDATE.RESUME_BUILDER, icon: FileUser },
      // First-job interview prep (STAGE-FEATURES FP4; the fresher toolkit):
      // for freshers, so an experienced candidate doesn't see it
      {
        label: 'Interview Prep',
        href: ROUTES.CANDIDATE.INTERVIEW_PREP,
        icon: MessagesSquare,
        candidateMenu: 'interviewPrep',
      },
    ],
    groups: [
      {
        label: 'Job Search',
        icon: Search,
        items: [
          { label: 'Search Jobs', href: ROUTES.CANDIDATE.JOBS, icon: Search },
          { label: 'Find Companies', href: '/candidate/companies', icon: Building2 },
          { label: 'Recommendations', href: ROUTES.CANDIDATE.RECOMMENDATIONS, icon: Compass },
          {
            label: 'Saved Jobs',
            href: ROUTES.CANDIDATE.SAVED_JOBS,
            icon: Bookmark,
            counters: ['savedJobsClosingSoon'],
          },
          { label: 'Job Alerts', href: ROUTES.CANDIDATE.JOB_ALERTS, icon: Bell },
        ],
      },
      {
        label: 'My Activity',
        icon: Activity,
        items: [
          {
            label: 'Applications',
            href: ROUTES.CANDIDATE.APPLICATIONS,
            icon: FileText,
            counters: ['applicationUpdates'],
          },
          {
            label: 'Following',
            href: '/candidate/following',
            icon: Heart,
            notificationCategory: 'followed_company_new_job',
          },
          // Employers asking to connect with their anonymous profile (EP4: for
          // experienced candidates, so a fresher doesn't see it)
          {
            label: 'Requests to Connect',
            href: ROUTES.CANDIDATE.CONNECT_REQUESTS,
            icon: Handshake,
            counters: ['connectRequestsPending'],
            candidateMenu: 'connectRequests',
          },
          { label: 'My Reviews', href: '/candidate/reviews', icon: Star },
          { label: 'Analytics', href: ROUTES.CANDIDATE.ANALYTICS, icon: BarChart3 },
        ],
      },
      { label: 'Billing', icon: Coins, items: buildBillingNav('CANDIDATE') },
      {
        label: 'Account',
        icon: Settings,
        items: [
          {
            label: 'Verification',
            href: ROUTES.CANDIDATE.VERIFICATION,
            icon: ShieldCheck,
            counters: ['myVerificationChanges'],
          },
          { label: 'Settings', href: ROUTES.CANDIDATE.SETTINGS, icon: Settings },
          {
            label: 'Help & Support',
            href: ROUTES.CANDIDATE.HELP,
            icon: HelpCircle,
            counters: ['myTicketsAwaitingReply'],
          },
        ],
      },
    ],
  };
}

/**
 * The employer nav. Items a team member's role doesn't include are hidden
 * (`requiresTeamPermission`); the company's owner sees everything, as
 * before. Billing is the company's: members see it with "See billing".
 */
function employerStructure(): NavStructure {
  const billing: NavItem[] = buildBillingNav('EMPLOYER').map((item) =>
    // Saved cards and autopay are personal (every account has its own)
    item.href === ROUTES.BILLING.PAYMENT_METHODS
      ? item
      : { ...item, requiresTeamPermission: 'billing.view' as TeamPermission },
  );
  return {
    top: [
      { label: 'Dashboard', href: ROUTES.EMPLOYER.DASHBOARD, icon: LayoutDashboard, exact: true },
      { label: 'Company Profile', href: ROUTES.EMPLOYER.PROFILE, icon: Building2 },
    ],
    groups: [
      {
        label: 'Hiring',
        icon: Briefcase,
        items: [
          {
            label: 'Post Job',
            href: ROUTES.EMPLOYER.POST_JOB,
            icon: PlusCircle,
            requiresFeature: 'feature.job_post',
            requiresTeamPermission: 'jobs.manage',
          },
          {
            label: 'My Jobs',
            href: ROUTES.EMPLOYER.MY_JOBS,
            icon: Briefcase,
            requiresFeature: 'feature.job_post',
            requiresTeamPermission: 'jobs.view',
            counters: ['jobsExpiringSoon'],
          },
          {
            label: 'Applications',
            href: ROUTES.EMPLOYER.APPLICATIONS,
            icon: ClipboardList,
            requiresFeature: 'feature.job_post',
            requiresTeamPermission: 'applications.view',
            counters: ['newApplications'],
          },
          // Jobs synced from the employer's own ATS: no job-post plan needed.
          {
            label: 'Connect your ATS',
            href: ROUTES.EMPLOYER.ATS_CONNECTIONS,
            icon: PlugZap,
            requiresTeamPermission: 'integrations.manage',
          },
          // Shown without the CV Database plan too (9 Nov 2026): the page has
          // its own plan gate with the upgrade offer, and the header's
          // candidate search and the dashboard already lead there.
          {
            label: 'Find Candidates',
            href: ROUTES.EMPLOYER.CANDIDATES,
            icon: Users,
            requiresTeamPermission: 'candidates.search',
          },
          {
            label: 'Saved Candidates',
            href: ROUTES.EMPLOYER.SAVED_CANDIDATES,
            icon: Bookmark,
            requiresFeature: 'feature.cv_db_access',
            requiresTeamPermission: 'candidates.search',
          },
          {
            label: 'Assisted Hiring',
            href: ROUTES.EMPLOYER.ASSISTED_HIRING,
            icon: Headphones,
            requiresFeature: 'feature.assisted_hiring',
            requiresTeamPermission: 'services.manage',
            counters: ['assistedHiringDelivered'],
          },
        ],
      },
      {
        label: 'Brand & Insights',
        icon: TrendingUp,
        items: [
          {
            label: 'Followers',
            href: '/employer/followers',
            icon: Heart,
            notificationCategory: 'company_follower',
            requiresTeamPermission: 'analytics.view',
          },
          {
            label: 'Reviews',
            href: '/employer/reviews',
            icon: Star,
            notificationCategory: 'company_new_review',
            requiresTeamPermission: 'analytics.view',
          },
          {
            label: 'Analytics',
            href: ROUTES.EMPLOYER.ANALYTICS,
            icon: BarChart3,
            requiresTeamPermission: 'analytics.view',
          },
        ],
      },
      {
        // Vendor Connect — an employer capability, not a separate role.
        label: 'Vendor Connect',
        icon: Handshake,
        items: [
          {
            label: 'Vendor Connect',
            href: ROUTES.EMPLOYER.VENDOR_HUB,
            icon: Handshake,
            requiresTeamPermission: 'vendors.manage',
          },
          {
            label: 'My Vendor Requests',
            href: ROUTES.EMPLOYER.VENDOR_REQUESTS,
            icon: Send,
            requiresTeamPermission: 'vendors.manage',
            counters: ['vendorHireFollowUps'],
          },
          {
            // Every employer on Hire Adda, to connect with (22 Nov 2026)
            label: 'Find Employers',
            href: ROUTES.EMPLOYER.VENDOR_EMPLOYERS,
            icon: Building,
            requiresFeature: 'feature.vendor_leads',
            requiresTeamPermission: 'vendors.manage',
          },
          {
            label: 'Hiring Job Board',
            href: ROUTES.EMPLOYER.VENDOR_JOBS,
            icon: Briefcase,
            requiresFeature: 'feature.vendor_leads',
            requiresTeamPermission: 'vendors.manage',
          },
          {
            label: 'Lead Inbox',
            href: ROUTES.EMPLOYER.VENDOR_LEADS,
            icon: Mail,
            requiresFeature: 'feature.vendor_leads',
            requiresTeamPermission: 'vendors.manage',
            counters: ['vendorLeadsPending'],
          },
          {
            label: 'Vendor Profile',
            href: ROUTES.EMPLOYER.VENDOR_PROFILE,
            icon: Building2,
            requiresFeature: 'feature.vendor_leads',
            requiresTeamPermission: 'vendors.manage',
          },
          { label: 'Recruitment Partners', href: ROUTES.VENDORS_PUBLIC.LIST, icon: Network },
        ],
      },
      {
        // The company's team: who works in it and what each person can do
        label: 'Team',
        icon: Users,
        items: [
          {
            label: 'Members',
            href: ROUTES.EMPLOYER.TEAM,
            icon: Users,
            requiresTeamPermission: 'team.view',
          },
          {
            label: 'Requests',
            href: ROUTES.EMPLOYER.TEAM_REQUESTS,
            icon: UserPlus,
            requiresTeamPermission: 'team.invite',
            teamRequestsBadge: true,
          },
          { label: 'Roles & Permissions', href: ROUTES.EMPLOYER.TEAM_ROLES, icon: KeyRound },
          {
            label: 'Activity',
            href: ROUTES.EMPLOYER.TEAM_ACTIVITY,
            icon: History,
            requiresTeamPermission: 'team.view',
          },
          {
            label: 'Usage',
            href: ROUTES.EMPLOYER.TEAM_USAGE,
            icon: BarChart3,
            requiresAnyTeamPermission: ['team.manage', 'billing.view'],
          },
          {
            label: 'Join a Company',
            href: ROUTES.EMPLOYER.JOIN_REQUEST,
            icon: UserPlus,
            onlyWithoutCompany: true,
          },
        ],
      },
      { label: 'Billing', icon: Coins, items: billing },
      {
        label: 'Account',
        icon: Settings,
        items: [
          {
            label: 'Verification',
            href: ROUTES.EMPLOYER.VERIFICATION,
            icon: ShieldCheck,
            requiresTeamPermission: 'company.verification',
            counters: ['myVerificationChanges'],
          },
          { label: 'Settings', href: ROUTES.EMPLOYER.SETTINGS, icon: Settings },
          {
            label: 'Help & Support',
            href: ROUTES.EMPLOYER.HELP,
            icon: HelpCircle,
            counters: ['myTicketsAwaitingReply'],
          },
        ],
      },
    ],
  };
}

/**
 * The admin console nav — ONE structure shared by ADMIN and SUPER_ADMIN.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * This used to be two hand-maintained trees: a thin `adminStructure()` and
 * a large `superAdminStructure()`. That modelled access as a fixed
 * two-tier hierarchy, which is exactly what the PBAC work replaces.
 *
 * Now there is one tree, and every item declares the permission that
 * unlocks it. An admin sees precisely the items they hold permissions for;
 * a super-admin sees everything. Granting `whatsapp.inbox.view` therefore
 * makes the real WhatsApp Inbox page appear in that admin's sidebar — no
 * duplicated `/admin/whatsapp` page, no drift between two copies of the
 * same screen.
 *
 * The `/super-admin/*` hrefs are shared surfaces, not a claim about who may
 * open them: the pages are permission-guarded, and the API re-checks every
 * request. The path prefix is kept for URL stability.
 *
 * `superAdminOnly: true` marks the handful of items that are never
 * delegable — admin management, the permission system, and break-glass
 * infrastructure. Those mirror the `superAdminOnly` nodes in the backend
 * registry, so they can be neither granted nor navigated to.
 */
function adminConsoleStructure(role: string | undefined): NavStructure {
  const isSuper = role === 'SUPER_ADMIN';

  return {
    top: [
      {
        label: 'Dashboard',
        href: isSuper ? ROUTES.SUPER_ADMIN.DASHBOARD : ROUTES.ADMIN.DASHBOARD,
        icon: LayoutDashboard,
        exact: true,
      },
    ],
    groups: [
      {
        // Every analytics and insights page in one place (12 Nov 2026). Each
        // keeps its own permission; a group with nothing left for the viewer
        // isn't shown (filterStructureByFeature).
        label: 'Analytics & Insights',
        icon: TrendingUp,
        items: [
          {
            label: isSuper ? 'Platform Analytics' : 'Analytics',
            href: isSuper ? ROUTES.SUPER_ADMIN.ANALYTICS : ROUTES.ADMIN.ANALYTICS,
            icon: BarChart3,
            requiresPermission: PERM.ANALYTICS_OVERVIEW,
          },
          {
            // Conversions, funnels and drop-off, forms, sources, tag settings (12 Nov 2026)
            label: 'Conversions',
            href: ROUTES.SUPER_ADMIN.CONVERSIONS,
            icon: Target,
            requiresPermission: PERM.ANALYTICS_CONVERSIONS,
            // The visitor analytics' open alerts (16 Nov 2026)
            counters: ['analyticsAlerts'],
          },
          {
            // What people search for, open and apply to; where search fails (10 Nov 2026)
            label: 'Search Insights',
            href: ROUTES.SUPER_ADMIN.SEARCH_INSIGHTS,
            icon: ScanSearch,
            requiresPermission: PERM.ANALYTICS_SEARCH,
          },
          {
            // What AI agents ask of search, Markdown, MCP and discovery files (11 Dec 2026)
            label: 'AI Agents',
            href: ROUTES.SUPER_ADMIN.AI_AGENTS,
            icon: Bot,
            requiresPermission: PERM.ANALYTICS_AGENTS,
          },
          {
            // Every shared job link: who shared, who opened it, what followed (10 Nov 2026)
            label: 'Job Shares',
            href: ROUTES.SUPER_ADMIN.JOB_SHARES,
            icon: Share2,
            requiresPermission: PERM.ANALYTICS_SHARES,
          },
          {
            // Resume builder and parsing: who did what, and how it went (9 Nov 2026)
            label: 'Resume Insights',
            href: ROUTES.SUPER_ADMIN.RESUME_INSIGHTS,
            icon: FileBarChart,
            requiresPermission: PERM.RESUME_INSIGHTS_VIEW,
          },
        ],
      },
      {
        label: 'People & Access',
        icon: Users,
        items: [
          {
            label: 'Manage Users',
            href: isSuper ? ROUTES.SUPER_ADMIN.USERS : ROUTES.ADMIN.USERS,
            icon: Users,
            // One screen, two subjects. Gating on the candidate key alone
            // would hide Users entirely from an employers-only admin.
            requiresAnyPermission: [PERM.USERS_CANDIDATES_VIEW, PERM.USERS_EMPLOYERS_VIEW],
          },
          {
            // Search, export and CV bundles of candidates (9 Nov 2026)
            label: 'Candidate Data',
            href: ROUTES.SUPER_ADMIN.CANDIDATE_DATA,
            icon: DatabaseZap,
            requiresPermission: PERM.CANDIDATE_DATA_VIEW,
          },
          {
            label: 'Manage Admins',
            href: ROUTES.SUPER_ADMIN.ADMINS,
            icon: Shield,
            superAdminOnly: true,
          },
          {
            label: 'Admin Control Centre',
            href: '/super-admin/admin-control',
            icon: KeyRound,
            superAdminOnly: true,
          },
          {
            label: 'Teams',
            href: '/super-admin/teams',
            icon: Users,
            requiresPermission: PERM.TEAMS_VIEW,
          },
        ],
      },
      {
        label: 'Content & Moderation',
        icon: Shield,
        items: [
          {
            label: 'Jobs',
            href: isSuper ? ROUTES.SUPER_ADMIN.JOBS : ROUTES.ADMIN.JOBS,
            icon: Briefcase,
            requiresPermission: PERM.JOBS_VIEW,
            // Jobs from companies that aren't verified, waiting for review
            // before going live (the page's "Waiting for review" tab)
            counters: ['jobsToReview'],
          },
          {
            label: 'Post a Job',
            href: ROUTES.SUPER_ADMIN.JOB_NEW,
            icon: PlusCircle,
            requiresPermission: PERM.JOBS_AUTHOR_CREATE,
          },
          {
            label: 'Applications',
            href: ROUTES.ADMIN.APPLICATIONS,
            icon: FileText,
            requiresPermission: PERM.JOBS_APPLICATIONS_VIEW,
          },
          {
            label: 'Verifications',
            href: ROUTES.ADMIN.VERIFICATIONS,
            icon: ShieldCheck,
            // One queue, two subjects — gating on the candidate key alone
            // hid it entirely from an employer-scoped reviewer.
            requiresAnyPermission: [
              PERM.VERIFICATIONS_CANDIDATE_VIEW,
              PERM.VERIFICATIONS_EMPLOYER_VIEW,
            ],
            // gstRechecksDue reaches super admins only (the panel on this page)
            counters: ['verifications', 'gstRechecksDue'],
          },
          {
            label: 'Company Claims',
            href: ROUTES.SUPER_ADMIN.COMPANY_CLAIMS,
            icon: BadgeCheck,
            requiresPermission: PERM.COMPANY_CLAIMS_VIEW,
            // What waits for a decision (it was the viewer's unread notices
            // until 24 Dec 2026, which went once read, with the claim undecided)
            counters: ['companyClaims'],
          },
          {
            // Duplicate and impersonating companies (cases, holds, blocklist)
            label: 'Company Integrity',
            href: ROUTES.SUPER_ADMIN.COMPANY_INTEGRITY,
            icon: Fingerprint,
            requiresPermission: PERM.COMPANY_INTEGRITY_VIEW,
            counters: ['companyIntegrity'],
          },
          {
            label: 'Moderation',
            href: ROUTES.ADMIN.MODERATION,
            icon: Shield,
            requiresPermission: PERM.MODERATION_KEYWORDS_VIEW,
          },
          {
            label: 'Reviews',
            href: '/super-admin/reviews',
            icon: Star,
            requiresPermission: PERM.REVIEWS_VIEW,
            counters: ['reviewsToModerate', 'reviewReports'],
          },
          {
            label: 'Curated Listings',
            href: '/super-admin/curated-listings',
            icon: ListPlus,
            requiresPermission: PERM.CURATED_VIEW,
          },
          {
            // The values typed fields suggest: review what people add, merge
            // spellings, edit every list (11 Nov 2026)
            label: 'Suggestion Lists',
            href: ROUTES.SUPER_ADMIN.SUGGESTIONS,
            icon: ListChecks,
            requiresPermission: PERM.SUGGESTIONS_VIEW,
            counters: ['suggestionsToReview'],
          },
          {
            // Every company's webhook URLs and API keys (11 Nov 2026)
            label: 'Webhooks & API',
            href: ROUTES.SUPER_ADMIN.WEBHOOKS,
            icon: Webhook,
            requiresPermission: PERM.INTEGRATIONS_VIEW,
          },
          {
            // Freshers and experienced candidates: the content drafted for
            // review and approval, and the features' settings (27 Nov 2026)
            label: 'Career Stage',
            href: ROUTES.SUPER_ADMIN.CAREER_STAGE,
            icon: GraduationCap,
            requiresAnyPermission: [PERM.CAREER_CONTENT_VIEW, PERM.CAREER_SETTINGS_VIEW],
          },
          {
            label: 'Resume Watermark',
            href: ROUTES.SUPER_ADMIN.RESUME_WATERMARK,
            icon: Stamp,
            // Any-of, NOT the domain root. Prefix matching runs
            // parent→child: a grant on `resume_watermark` satisfies
            // `resume_watermark.on_platform.view`, but the reverse is false,
            // so gating on the root would hide the item from an admin
            // granted only the tab they can actually use. Gating on
            // `config.view` alone had the same effect for the same reason —
            // the page's DEFAULT tab is on-platform, not settings.
            requiresAnyPermission: [
              PERM.RESUME_WATERMARK_ON_PLATFORM_VIEW,
              PERM.RESUME_WATERMARK_OFF_PLATFORM_VIEW,
              PERM.RESUME_WATERMARK_CONFIG_VIEW,
            ],
          },
          {
            label: 'Follow Graph',
            href: '/super-admin/follows',
            icon: Heart,
            requiresPermission: PERM.FOLLOWS_VIEW,
          },
        ],
      },
      {
        // The public community feed (30 Nov 2026; docs/community-feed/PLAN.md
        // 6.1). Super admins and permitted admins share these pages.
        label: 'Community',
        icon: Megaphone,
        items: [
          {
            label: 'Create Post',
            href: ROUTES.SUPER_ADMIN.COMMUNITY.NEW,
            icon: SquarePen,
            requiresPermission: PERM.COMMUNITY_POSTS_CREATE,
          },
          {
            label: 'Bulk Post',
            href: ROUTES.SUPER_ADMIN.COMMUNITY.BULK,
            icon: Files,
            requiresPermission: PERM.COMMUNITY_BULK,
          },
          {
            label: 'Feed',
            href: ROUTES.SUPER_ADMIN.COMMUNITY.FEED,
            icon: Newspaper,
            requiresPermission: PERM.COMMUNITY_POSTS_VIEW,
          },
          {
            label: 'Scheduled',
            href: ROUTES.SUPER_ADMIN.COMMUNITY.SCHEDULED,
            icon: CalendarClock,
            requiresPermission: PERM.COMMUNITY_POSTS_VIEW,
            // Posts that failed or missed their time
            counters: ['communityScheduleProblems'],
          },
          {
            label: 'Drafts',
            href: ROUTES.SUPER_ADMIN.COMMUNITY.DRAFTS,
            icon: FileText,
            // Someone who only writes posts sees just their own
            requiresAnyPermission: [PERM.COMMUNITY_POSTS_VIEW, PERM.COMMUNITY_POSTS_CREATE],
          },
          {
            label: 'Archive',
            href: ROUTES.SUPER_ADMIN.COMMUNITY.ARCHIVE,
            icon: Archive,
            requiresPermission: PERM.COMMUNITY_POSTS_VIEW,
          },
          {
            label: 'Trash',
            href: ROUTES.SUPER_ADMIN.COMMUNITY.TRASH,
            icon: Trash2,
            requiresPermission: PERM.COMMUNITY_POSTS_VIEW,
          },
          {
            label: 'Reports',
            href: ROUTES.SUPER_ADMIN.COMMUNITY.REPORTS,
            icon: Flag,
            requiresPermission: PERM.COMMUNITY_REPORTS_VIEW,
            counters: ['communityReports'],
          },
          {
            label: 'Insights',
            href: ROUTES.SUPER_ADMIN.COMMUNITY.INSIGHTS,
            icon: BarChart3,
            requiresPermission: PERM.COMMUNITY_INSIGHTS_VIEW,
          },
          {
            label: 'Settings',
            href: ROUTES.SUPER_ADMIN.COMMUNITY.SETTINGS,
            icon: Settings,
            // It has the saved publishers too
            requiresAnyPermission: [PERM.COMMUNITY_SETTINGS_VIEW, PERM.COMMUNITY_PUBLISHERS],
          },
        ],
      },
      {
        label: 'Vendors & Hiring',
        icon: Handshake,
        items: [
          {
            label: 'Vendors',
            href: '/super-admin/vendors',
            icon: Building2,
            requiresPermission: PERM.VENDORS_VIEW,
          },
          {
            // Every request employers sent vendors and every vendor connect
            // (22 Nov 2026); it names both sides, so the leads permission
            label: 'Vendor Activity',
            href: '/super-admin/vendors/activity',
            icon: Activity,
            // Both, as the page and its API need (the two checks are and-ed)
            requiresPermission: PERM.VENDORS_LEADS,
            requiresAnyPermission: [PERM.VENDORS_VIEW],
          },
          {
            label: 'Assisted Hiring',
            href: '/super-admin/assisted-hiring',
            icon: Headphones,
            requiresPermission: PERM.ASSISTED_HIRING_VIEW,
            counters: ['assistedHiring'],
          },
        ],
      },
      {
        label: 'Support',
        icon: Headphones,
        items: [
          {
            label: 'Support Tickets',
            href: ROUTES.ADMIN.TICKETS,
            icon: MessageSquare,
            // `.view` = own assignments, `.view_all` = whole queue. Either
            // makes the page useful, so gating on `.view` alone hid it from
            // agents granted only the broader key.
            requiresAnyPermission: [PERM.SUPPORT_TICKETS_VIEW, PERM.SUPPORT_TICKETS_VIEW_ALL],
            // The whole queue with view_all, else the agent's own assignments
            counters: ['supportTickets'],
          },
          {
            // Employers asking us to help them hire: a pipeline of its own,
            // kept apart from the support queue
            label: 'Hiring Enquiries',
            href: ROUTES.SUPER_ADMIN.HIRING_ENQUIRIES,
            icon: Briefcase,
            requiresPermission: PERM.SUPPORT_ENQUIRIES_VIEW,
            counters: ['hiringEnquiries'],
          },
          {
            label: 'Canned Replies',
            href: ROUTES.SUPER_ADMIN.SUPPORT_CANNED_REPLIES,
            icon: Bookmark,
            requiresAnyPermission: [PERM.SUPPORT_MACROS_VIEW, PERM.SUPPORT_MACROS_MANAGE],
          },
          {
            label: 'Auto-replies',
            href: ROUTES.SUPER_ADMIN.SUPPORT_AUTO_REPLIES,
            icon: MessageSquareReply,
            requiresAnyPermission: [PERM.SUPPORT_AUTOMATION_VIEW, PERM.SUPPORT_AUTOMATION_MANAGE],
          },
          {
            label: 'Contact Messages',
            href: ROUTES.SUPER_ADMIN.SUPPORT_CONTACT_MESSAGES,
            icon: Inbox,
            requiresPermission: PERM.SUPPORT_CONTACT_VIEW,
            counters: ['contactMessages'],
          },
          {
            label: 'Help Desk Settings',
            href: ROUTES.SUPER_ADMIN.SUPPORT_SETTINGS,
            icon: SlidersHorizontal,
            requiresPermission: PERM.SUPPORT_SETTINGS_VIEW,
          },
          {
            label: 'Ticket Analytics',
            href: ROUTES.SUPER_ADMIN.TICKETS,
            icon: BarChart3,
            requiresPermission: PERM.SUPPORT_ANALYTICS,
          },
          {
            label: 'Email Templates',
            href: ROUTES.ADMIN.EMAIL_TEMPLATES,
            icon: Mail,
            requiresPermission: PERM.PLATFORM_EMAIL_TEMPLATES_VIEW,
          },
        ],
      },
      {
        label: 'WhatsApp',
        icon: MessageCircle,
        brandIcon: 'whatsapp',
        items: [
          {
            label: 'Inbox',
            href: ROUTES.SUPER_ADMIN.WHATSAPP,
            icon: MessageCircle,
            whatsappUnread: true,
            requiresPermission: PERM.WA_INBOX_VIEW,
          },
          {
            // The live queue: who waits, for how long, and who is free to answer
            label: 'Wallboard',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_WALLBOARD,
            icon: MonitorDot,
            requiresPermission: PERM.WA_INBOX_VIEW,
          },
          {
            label: 'Templates',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_TEMPLATES,
            icon: FileText,
            requiresPermission: PERM.WA_TEMPLATES_VIEW,
          },
          {
            label: 'Contacts',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_CONTACTS,
            icon: Users,
            requiresPermission: PERM.WA_CONTACTS_VIEW,
          },
          {
            // WhatsApp groups on the number (Groups API; numbers with the blue tick)
            label: 'Groups',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_GROUPS,
            icon: UsersRound,
            requiresPermission: PERM.WA_GROUPS_VIEW,
          },
          {
            // Files saved to send again and again, from any chat
            label: 'Media library',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_MEDIA_LIBRARY,
            icon: FolderOpen,
            requiresPermission: PERM.WA_INBOX_VIEW,
          },
          {
            label: 'Platform Users',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_PLATFORM_USERS,
            icon: UserCheck,
            requiresPermission: PERM.WA_CONTACTS_PLATFORM_USERS,
          },
          {
            label: 'Campaigns',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_CAMPAIGNS,
            icon: Send,
            requiresPermission: PERM.WA_CAMPAIGNS_VIEW,
          },
          {
            // Tracked links: made once, used in any message, clicks credited per person
            label: 'Links',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_LINKS,
            icon: Link2,
            requiresPermission: PERM.WA_CAMPAIGNS_VIEW,
          },
          {
            label: 'Scheduled',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_SCHEDULED,
            icon: CalendarClock,
            requiresPermission: PERM.WA_SCHEDULED,
          },
          {
            label: 'Analytics',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_ANALYTICS,
            icon: BarChart3,
            requiresPermission: PERM.WA_ANALYTICS_VIEW,
          },
          {
            label: 'Flows',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_FLOWS,
            icon: Workflow,
            requiresPermission: PERM.WA_FLOWS,
          },
          {
            // When something happens to a contact, steps run
            label: 'Automations',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_AUTOMATIONS,
            icon: Zap,
            requiresPermission: PERM.WA_AUTOMATIONS,
          },
          {
            // Hire Adda's own URLs for the WhatsApp events (not the companies' ones)
            label: 'Webhooks',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_WEBHOOKS,
            icon: Webhook,
            requiresPermission: PERM.WA_WEBHOOKS_MANAGE,
          },
          {
            // The WhatsApp entries of the one audit trail (Platform → Audit Logs)
            label: 'Audit trail',
            href: `${ROUTES.ADMIN.AUDIT_LOGS}?q=WA_`,
            icon: History,
            requiresPermission: PERM.PLATFORM_AUDIT_LOGS_VIEW,
          },
          {
            label: 'Settings',
            href: ROUTES.SUPER_ADMIN.WHATSAPP_SETTINGS,
            icon: Settings,
            requiresPermission: PERM.WA_SETTINGS_VIEW,
          },
        ],
      },
      {
        label: 'Email',
        icon: Mail,
        items: [
          {
            label: 'Inbox',
            href: ROUTES.SUPER_ADMIN.EMAIL,
            icon: Inbox,
            emailUnread: true,
            requiresPermission: PERM.EMAIL_INBOX_VIEW,
          },
          {
            label: 'Mailbox',
            href: ROUTES.SUPER_ADMIN.EMAIL_MAIL,
            icon: AtSign,
            requiresPermission: PERM.EMAIL_MAILBOX_VIEW,
          },
          {
            label: 'Templates',
            href: ROUTES.SUPER_ADMIN.EMAIL_TEMPLATES,
            icon: FileText,
            requiresPermission: PERM.EMAIL_TEMPLATES_VIEW,
          },
          {
            label: 'Campaigns',
            href: ROUTES.SUPER_ADMIN.EMAIL_CAMPAIGNS,
            icon: Send,
            requiresPermission: PERM.EMAIL_CAMPAIGNS_VIEW,
          },
          {
            label: 'Contacts',
            href: ROUTES.SUPER_ADMIN.EMAIL_CONTACTS,
            icon: Users,
            requiresPermission: PERM.EMAIL_CONTACTS_VIEW,
          },
          {
            label: 'Sets',
            href: ROUTES.SUPER_ADMIN.EMAIL_SETS,
            icon: ListPlus,
            requiresPermission: PERM.EMAIL_SETS_VIEW,
          },
          {
            label: 'Platform Users',
            href: ROUTES.SUPER_ADMIN.EMAIL_PLATFORM_USERS,
            icon: UserCheck,
            requiresPermission: PERM.EMAIL_CONTACTS_PLATFORM_USERS,
          },
          {
            label: 'Analytics',
            href: ROUTES.SUPER_ADMIN.EMAIL_ANALYTICS,
            icon: BarChart3,
            requiresPermission: PERM.EMAIL_ANALYTICS_VIEW,
          },
          {
            label: 'Suppression',
            href: ROUTES.SUPER_ADMIN.EMAIL_SUPPRESSION,
            icon: Shield,
            requiresPermission: PERM.EMAIL_SUPPRESSION_VIEW,
          },
          {
            label: 'Unsubscribes',
            href: ROUTES.SUPER_ADMIN.EMAIL_UNSUBSCRIBES,
            icon: MailX,
            requiresPermission: PERM.EMAIL_UNSUBSCRIBES_VIEW,
          },
          {
            label: 'Settings',
            href: ROUTES.SUPER_ADMIN.EMAIL_SETTINGS,
            icon: Settings,
            requiresPermission: PERM.EMAIL_SETTINGS_VIEW,
          },
        ],
      },
      {
        // The external jobs engine console (external-jobs-free-routes-scope.md §3.10).
        label: 'External Jobs',
        icon: Globe,
        items: [
          {
            label: 'Overview',
            href: ROUTES.SUPER_ADMIN.XJ,
            icon: Gauge,
            requiresPermission: PERM.EXTERNAL_JOBS_OVERVIEW_VIEW,
          },
          {
            label: 'Routes',
            href: ROUTES.SUPER_ADMIN.XJ_ROUTES,
            icon: Route,
            requiresPermission: PERM.EXTERNAL_JOBS_ROUTES_VIEW,
          },
          {
            label: 'Sources',
            href: ROUTES.SUPER_ADMIN.XJ_SOURCES,
            icon: Rss,
            requiresPermission: PERM.EXTERNAL_JOBS_SOURCES_VIEW,
            counters: ['xjSourcesFailing'],
          },
          {
            label: 'Boards',
            href: ROUTES.SUPER_ADMIN.XJ_BOARDS,
            icon: LayoutGrid,
            requiresPermission: PERM.EXTERNAL_JOBS_BOARDS_VIEW,
            counters: ['xjBoardsToReview', 'xjConnectRequests'],
          },
          {
            label: 'Schedules',
            href: ROUTES.SUPER_ADMIN.XJ_SCHEDULES,
            icon: CalendarClock,
            requiresPermission: PERM.EXTERNAL_JOBS_SCHEDULES_VIEW,
          },
          {
            label: 'Runs & Logs',
            href: ROUTES.SUPER_ADMIN.XJ_RUNS,
            icon: Activity,
            requiresPermission: PERM.EXTERNAL_JOBS_RUNS_VIEW,
            counters: ['xjSuspectRuns'],
          },
          {
            // What HireAddaBot asked of other sites, for when one asks us about it
            label: 'Crawler Log',
            href: ROUTES.SUPER_ADMIN.XJ_REQUESTS,
            icon: ScrollText,
            requiresPermission: PERM.EXTERNAL_JOBS_RUNS_VIEW,
          },
          {
            label: 'Warehouse',
            href: ROUTES.SUPER_ADMIN.XJ_WAREHOUSE,
            icon: Database,
            requiresPermission: PERM.EXTERNAL_JOBS_WAREHOUSE_VIEW,
          },
          {
            label: 'Review',
            href: ROUTES.SUPER_ADMIN.XJ_REVIEW,
            icon: ListChecks,
            requiresPermission: PERM.EXTERNAL_JOBS_REVIEW_VIEW,
            counters: ['xjQuarantine', 'xjCompanyReview'],
          },
          {
            label: 'Duplicates',
            href: ROUTES.SUPER_ADMIN.XJ_DUPLICATES,
            icon: Copy,
            requiresPermission: PERM.EXTERNAL_JOBS_DUPLICATES_VIEW,
            counters: ['xjDuplicates'],
          },
          {
            label: 'Live Jobs',
            href: ROUTES.SUPER_ADMIN.XJ_JOBS,
            icon: Radio,
            requiresPermission: PERM.EXTERNAL_JOBS_JOBS_VIEW,
          },
          {
            // Who went to apply on an employer's site through us (guests and candidates)
            label: 'Applicants',
            href: ROUTES.SUPER_ADMIN.XJ_APPLICANTS,
            icon: UserCheck,
            requiresPermission: PERM.EXTERNAL_JOBS_APPLICANTS_VIEW,
          },
          {
            label: 'Change Feed',
            href: ROUTES.SUPER_ADMIN.XJ_CHANGES,
            icon: History,
            requiresPermission: PERM.EXTERNAL_JOBS_CHANGES_VIEW,
          },
          {
            label: 'Employer Notices',
            href: ROUTES.SUPER_ADMIN.XJ_NOTICES,
            icon: MailCheck,
            requiresPermission: PERM.EXTERNAL_JOBS_NOTICES_VIEW,
            counters: ['xjOptOutRequests'],
          },
          {
            label: 'Companies',
            href: ROUTES.SUPER_ADMIN.XJ_COMPANIES,
            icon: Building2,
            requiresPermission: PERM.EXTERNAL_JOBS_COMPANIES_VIEW,
          },
          {
            label: 'Rules',
            href: ROUTES.SUPER_ADMIN.XJ_RULES,
            icon: Filter,
            requiresPermission: PERM.EXTERNAL_JOBS_RULES_VIEW,
          },
          {
            label: 'Government Notices',
            href: ROUTES.SUPER_ADMIN.XJ_GOVERNMENT,
            icon: Landmark,
            requiresPermission: PERM.EXTERNAL_JOBS_GOVERNMENT_VIEW,
            counters: ['xjGovFlags'],
          },
          {
            label: 'Reports & Takedowns',
            href: ROUTES.SUPER_ADMIN.XJ_REPORTS,
            icon: Flag,
            requiresPermission: PERM.EXTERNAL_JOBS_REPORTS_VIEW,
            counters: ['xjReports'],
          },
          {
            label: 'Analytics',
            href: ROUTES.SUPER_ADMIN.XJ_ANALYTICS,
            icon: BarChart3,
            requiresPermission: PERM.EXTERNAL_JOBS_ANALYTICS_VIEW,
          },
          {
            label: 'Settings',
            href: ROUTES.SUPER_ADMIN.XJ_SETTINGS,
            icon: Settings,
            requiresPermission: PERM.EXTERNAL_JOBS_SETTINGS_VIEW,
          },
        ],
      },
      { label: 'Billing & Finance', icon: Coins, items: superAdminBillingNav },
      {
        label: 'Platform',
        icon: SlidersHorizontal,
        items: [
          {
            label: 'Audit Logs',
            href: ROUTES.ADMIN.AUDIT_LOGS,
            icon: ClipboardList,
            requiresPermission: PERM.PLATFORM_AUDIT_LOGS_VIEW,
            counters: ['auditAlerts'],
          },
          {
            label: 'Reports',
            href: ROUTES.ADMIN.REPORTS,
            icon: FileBarChart,
            requiresPermission: PERM.REPORTS_VIEW,
          },
          {
            label: 'Feature Flags',
            href: ROUTES.SUPER_ADMIN.FEATURE_FLAGS,
            icon: ToggleLeft,
            requiresPermission: PERM.PLATFORM_FEATURE_FLAGS_VIEW,
          },
          {
            // The database, search and the job queues; events that couldn't be
            // handled, and replaying events (24 Dec 2026)
            label: 'System',
            href: ROUTES.SUPER_ADMIN.SYSTEM,
            icon: Server,
            superAdminOnly: true,
          },
          // Every admin needs their own security/settings page — it is where
          // MFA and sessions live, so it is never permission-gated.
          {
            label: isSuper ? 'Security' : 'Settings',
            href: isSuper ? ROUTES.SUPER_ADMIN.SETTINGS : ROUTES.ADMIN.SETTINGS,
            icon: Shield,
          },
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
    case 'SUPER_ADMIN':
      return adminConsoleStructure(role);
    default:
      return { top: [], groups: [] };
  }
}

/**
 * Build the nav predicate from the two independent gates an item can carry.
 *
 * Feature gating (entitlements) and permission gating (admin PBAC) are
 * orthogonal and never apply to the same item in practice — entitlements
 * gate candidate/employer surfaces, permissions gate the admin console —
 * but both are evaluated so a future item could use either.
 *
 * ── Loading semantics differ on purpose ────────────────────────────────
 * While ENTITLEMENTS load we keep items (optimistic): the cost of a brief
 * extra item is a dead click, and hiding paid features from a paying user
 * mid-load reads as a billing bug.
 *
 * While PERMISSIONS load we DROP items (pessimistic): the cost of guessing
 * wrong is briefly showing an admin the full super-admin console, which
 * reads as a security hole even though every click would 403. The sidebar
 * renders a skeleton for that fraction of a second instead.
 *
 * The links only SOME CANDIDATES have are dropped too until we know, so
 * nobody sees one flash by that isn't for them.
 */
export function buildNavFilter({
  hasFeature,
  entitlementsLoading,
  can,
  canAny,
  isSuperAdmin,
  permissionsLoading,
  teamCan,
  inCompany,
  candidateMenu,
}: {
  hasFeature: (key: string) => boolean;
  entitlementsLoading: boolean;
  can: (key: string) => boolean;
  canAny: (...keys: string[]) => boolean;
  isSuperAdmin: boolean;
  permissionsLoading: boolean;
  /**
   * Employer team permissions (useTeamContext().can): true for the owner,
   * for an employer in no company and while loading (optimistic, like
   * entitlements); a member's working seat decides otherwise.
   */
  teamCan?: (key: TeamPermission) => boolean;
  /** Whether the employer is in a company (null while loading) */
  inCompany?: boolean | null;
  /**
   * The links only some candidates have (useCandidateMenu; none while
   * loading, nor for any other role). Required, so a menu can't forget it.
   */
  candidateMenu: CandidateMenu;
}) {
  return (it: NavItem): boolean => {
    if (it.superAdminOnly && !isSuperAdmin) return false;

    if (teamCan) {
      if (it.requiresTeamPermission && !teamCan(it.requiresTeamPermission)) return false;
      if (it.requiresAnyTeamPermission?.length && !it.requiresAnyTeamPermission.some(teamCan)) {
        return false;
      }
    }
    if (it.onlyWithoutCompany && inCompany !== false) return false;
    if (it.candidateMenu && !candidateMenu[it.candidateMenu]) return false;

    if (it.requiresFeature && !entitlementsLoading && !hasFeature(it.requiresFeature)) {
      return false;
    }

    if (!isSuperAdmin && (it.requiresPermission || it.requiresAnyPermission?.length)) {
      if (permissionsLoading) return false;
      if (it.requiresPermission && !can(it.requiresPermission)) return false;
      if (it.requiresAnyPermission?.length && !canAny(...it.requiresAnyPermission)) return false;
    }

    return true;
  };
}

/**
 * Drop gated items the user can't access, then drop any group that became
 * empty. Preserves each group's `icon`. Shared by the desktop + mobile
 * sidebars so they stay in lockstep.
 */
export function filterStructureByFeature(
  structure: NavStructure,
  keep: (it: NavItem) => boolean,
): NavStructure {
  return {
    top: structure.top.filter(keep),
    groups: structure.groups
      .map((g) => ({ ...g, items: g.items.filter(keep) }))
      .filter((g) => g.items.length > 0),
  };
}

/** Flat list of every navigable item (top + all group items). */
export function flattenNav(structure: NavStructure): NavItem[] {
  return [...structure.top, ...structure.groups.flatMap((g) => g.items)];
}

// ───────────────────────────────────────────────────────────────────────
// Shared nav renderer (desktop + mobile)
// ───────────────────────────────────────────────────────────────────────

/**
 * Renders the sidebar nav: an optional filter box + pinned zone, the always-
 * visible top items, then the grouped accordion sections (or, when
 * `collapsed`, an icon rail with hover/focus flyouts).
 *
 * Expansion is MULTI-OPEN and PERSISTED per role (via useSidebarPrefs → backend
 * + localStorage): the user's stored open-set wins; absent that, a role-scoped
 * default opens either all sections (≤5-group roles) or the active + first two
 * (denser roles). The section owning the active route is always force-open so
 * the highlighted item is never hidden — and its header carries an active accent
 * even when other sections are collapsed.
 */
export function SidebarNavTree({
  structure,
  pathname,
  collapsed,
  role,
  onNavigate,
  onExpandRail,
  showTools = true,
}: {
  structure: NavStructure;
  pathname: string;
  collapsed: boolean;
  role?: string;
  onNavigate?: () => void;
  /** Desktop only: expand the collapsed rail (called when a rail section is activated). */
  onExpandRail?: () => void;
  /** Whether to render the filter box + pinned zone (off for the collapsed rail). */
  showTools?: boolean;
}) {
  const prefs = useSidebarPrefs(role);
  const [filter, setFilter] = useState('');
  // Keeps the counter badges live (notifications, page changes)
  useNavCountersLive();

  // Active href resolved GLOBALLY via longest-prefix match, so exactly one tab
  // highlights even when a parent route prefixes a child in another group.
  // A page with no item of its own names the one it's under (useNavParent)
  const parent = useNavParentHref();
  const activeHref = useMemo(
    () => resolveActiveNavHref(flattenNav(structure), pathname, parent),
    [structure, pathname, parent],
  );
  const activeGroup = useMemo(
    () => structure.groups.find((g) => g.items.some((i) => i.href === activeHref))?.label ?? null,
    [structure.groups, activeHref],
  );

  // Resolve pinned hrefs → live items (drop stale / feature-gated-out ones).
  const pinnedItems = useMemo(() => {
    if (!prefs.pins.length) return [];
    const map = new Map(flattenNav(structure).map((i) => [i.href, i]));
    return prefs.pins.map((href) => map.get(href)).filter((i): i is NavItem => Boolean(i));
  }, [prefs.pins, structure]);

  // Base open-set (user override, else role default). The active group is
  // unioned in at render so the highlighted item is never hidden.
  const baseOpen = useMemo(() => {
    if (prefs.expandedOverride) return new Set(prefs.expandedOverride);
    if (structure.groups.length <= 5) return new Set(structure.groups.map((g) => g.label));
    const s = new Set<string>();
    if (activeGroup) s.add(activeGroup);
    structure.groups.slice(0, 2).forEach((g) => s.add(g.label));
    return s;
  }, [prefs.expandedOverride, structure.groups, activeGroup]);

  const q = filter.trim().toLowerCase();
  const isGroupOpen = (label: string) => baseOpen.has(label) || label === activeGroup;
  const toggleGroup = (label: string) => {
    const next = new Set(baseOpen);
    if (next.has(label)) next.delete(label);
    else next.add(label);
    prefs.setExpanded([...next]);
  };
  const expandToSection = (label: string) => {
    if (!baseOpen.has(label)) prefs.setExpanded([...baseOpen, label]);
    onExpandRail?.();
  };

  // ── Collapsed icon rail ──
  if (collapsed) {
    return (
      <RailNav
        structure={structure}
        activeHref={activeHref}
        activeGroup={activeGroup}
        pinnedItems={pinnedItems}
        onExpandToSection={expandToSection}
        onNavigate={onNavigate}
      />
    );
  }

  // ── Expanded tree ──
  const headerKeydown = (e: ReactKeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const headers = Array.from(
      (e.currentTarget.closest('[data-nav-tree]') ?? document).querySelectorAll<HTMLElement>(
        '[data-section-header]',
      ),
    );
    const idx = headers.indexOf(e.currentTarget as HTMLElement);
    if (idx < 0) return;
    e.preventDefault();
    const target =
      e.key === 'Home'
        ? headers[0]
        : e.key === 'End'
          ? headers[headers.length - 1]
          : e.key === 'ArrowDown'
            ? headers[(idx + 1) % headers.length]
            : headers[(idx - 1 + headers.length) % headers.length];
    target?.focus();
  };

  return (
    <div data-nav-tree>
      {showTools && (
        <div className="mb-2 px-1">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter nav…"
              aria-label="Filter navigation"
              className="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] py-1.5 pr-7 pl-8 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:ring-2 focus:outline-none"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter('')}
                aria-label="Clear filter"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {showTools && !q && pinnedItems.length > 0 && (
        <PinnedZone
          items={pinnedItems}
          activeHref={activeHref}
          prefs={prefs}
          onNavigate={onNavigate}
        />
      )}

      <NavItemsList
        items={q ? structure.top.filter((i) => i.label.toLowerCase().includes(q)) : structure.top}
        activeHref={activeHref}
        prefs={prefs}
        onNavigate={onNavigate}
      />

      <div className="mt-2 space-y-0.5">
        {structure.groups.map((g) => {
          const matched = q ? g.items.filter((i) => i.label.toLowerCase().includes(q)) : g.items;
          if (q && matched.length === 0) return null;
          return (
            <AccordionGroup
              key={g.label}
              group={g}
              items={matched}
              expanded={q ? true : isGroupOpen(g.label)}
              isActiveSection={g.label === activeGroup}
              activeHref={activeHref}
              prefs={prefs}
              onToggle={() => toggleGroup(g.label)}
              onNavigate={onNavigate}
              onHeaderKeyDown={headerKeydown}
              // During a filter the panels are forced open + non-collapsible.
              staticOpen={Boolean(q)}
            />
          );
        })}
      </div>
    </div>
  );
}

type SidebarPrefsApi = ReturnType<typeof useSidebarPrefs>;

function PinnedZone({
  items,
  activeHref,
  prefs,
  onNavigate,
}: {
  items: NavItem[];
  activeHref: string | null;
  prefs: SidebarPrefsApi;
  onNavigate?: () => void;
}) {
  return (
    <div className="mb-2">
      <p className="px-3 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-[var(--text-muted)]">
        Pinned
      </p>
      <ul className="space-y-1">
        {items.map((item, idx) => {
          const Icon = item.icon;
          const isActive = item.href === activeHref;
          return (
            <li key={item.href} className="group/pin relative">
              <Link
                href={item.href}
                onClick={onNavigate}
                className={cn(
                  'focus-visible:ring-primary flex items-center gap-3 rounded-lg py-2 pr-14 pl-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                  isActive
                    ? 'bg-primary-light text-primary font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
                )}
              >
                {isActive && (
                  <span className="bg-primary absolute top-1/2 left-0 h-5 w-0.5 -translate-y-1/2 rounded-r" />
                )}
                <Icon className="h-5 w-5 shrink-0" />
                <span className="flex-1 truncate">{item.label}</span>
                {item.notificationCategory && (
                  <NavItemUnreadBadge category={item.notificationCategory} />
                )}
                {item.teamRequestsBadge && <TeamRequestsBadge />}
                {item.whatsappUnread && <WhatsappUnreadBadge />}
                {item.emailUnread && <EmailUnreadBadge />}
                {item.counters && <NavCounterBadge counters={item.counters} />}
              </Link>
              {/* Reorder / unpin controls — appear on hover/focus of the row. */}
              <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5 opacity-0 transition-opacity group-focus-within/pin:opacity-100 group-hover/pin:opacity-100 [@media(hover:none)]:opacity-100">
                <button
                  type="button"
                  onClick={() => prefs.movePin(item.href, -1)}
                  disabled={idx === 0}
                  aria-label={`Move ${item.label} up`}
                  className="rounded p-0.5 text-[var(--text-muted)] hover:bg-white hover:text-[var(--text)] disabled:opacity-30"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => prefs.movePin(item.href, 1)}
                  disabled={idx === items.length - 1}
                  aria-label={`Move ${item.label} down`}
                  className="rounded p-0.5 text-[var(--text-muted)] hover:bg-white hover:text-[var(--text)] disabled:opacity-30"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => prefs.togglePin(item.href)}
                  aria-label={`Unpin ${item.label}`}
                  className="text-primary rounded p-0.5 hover:bg-white"
                >
                  <Star className="h-3.5 w-3.5 fill-current" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mx-3 mt-2 border-t border-[var(--border)]" />
    </div>
  );
}

/**
 * Renders a section's glyph — a brand mark (e.g. WhatsApp) when the group
 * declares `brandIcon`, otherwise its lucide `icon`. Inherits currentColor so
 * it tracks the header's muted / active-section colour.
 */
function SectionGlyph({ group, className }: { group: NavGroup; className?: string }) {
  if (group.brandIcon) return <BrandIcon name={group.brandIcon} className={className} />;
  const Icon = group.icon;
  return <Icon className={className} />;
}

function AccordionGroup({
  group,
  items,
  expanded,
  isActiveSection,
  activeHref,
  prefs,
  onToggle,
  onNavigate,
  onHeaderKeyDown,
  staticOpen,
}: {
  group: NavGroup;
  items: NavItem[];
  expanded: boolean;
  isActiveSection: boolean;
  activeHref: string | null;
  prefs: SidebarPrefsApi;
  onToggle: () => void;
  onNavigate?: () => void;
  onHeaderKeyDown: (e: ReactKeyboardEvent) => void;
  staticOpen?: boolean;
}) {
  const panelId = `navgrp-${group.label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
  const badgedItems = group.items.filter(
    (i) => i.notificationCategory || i.whatsappUnread || i.emailUnread || i.teamRequestsBadge,
  );
  return (
    <div>
      <button
        type="button"
        data-section-header
        onClick={onToggle}
        onKeyDown={onHeaderKeyDown}
        aria-expanded={expanded}
        aria-controls={panelId}
        className={cn(
          'focus-visible:ring-primary relative flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none',
          isActiveSection
            ? 'text-primary'
            : 'text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-secondary)]',
        )}
      >
        {isActiveSection && (
          <span className="bg-primary absolute top-1/2 left-0 h-4 w-0.5 -translate-y-1/2 rounded-r" />
        )}
        <SectionGlyph group={group} className="h-4 w-4 shrink-0" />
        <span className="flex-1 truncate text-left">{group.label}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          {!expanded &&
            badgedItems.map((i) =>
              i.whatsappUnread ? (
                <WhatsappUnreadBadge key={i.href} compact />
              ) : i.emailUnread ? (
                <EmailUnreadBadge key={i.href} compact />
              ) : i.teamRequestsBadge ? (
                <TeamRequestsBadge key={i.href} compact />
              ) : (
                <HeaderUnreadBadge key={i.href} category={i.notificationCategory as string} />
              ),
            )}
          {!expanded && <GroupCounterBadge items={group.items} />}
          {!staticOpen && (
            <ChevronDown
              className={cn('h-4 w-4 transition-transform duration-200', expanded && 'rotate-180')}
            />
          )}
        </span>
      </button>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="body"
            id={panelId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
            className="overflow-hidden"
          >
            <div className="pt-0.5 pb-1 pl-2.5">
              <NavItemsList
                items={items}
                activeHref={activeHref}
                prefs={prefs}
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
  prefs,
  onNavigate,
}: {
  items: NavItem[];
  activeHref: string | null;
  prefs?: SidebarPrefsApi;
  onNavigate?: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const isActive = item.href === activeHref;
        const Icon = item.icon;
        const pinned = prefs?.isPinned(item.href) ?? false;
        return (
          <li key={item.href} className="group/row relative">
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'focus-visible:ring-primary flex items-center gap-3 rounded-lg py-2 pr-8 pl-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                isActive
                  ? 'bg-primary-light text-primary font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
              )}
            >
              {isActive && (
                <span className="bg-primary absolute top-1/2 left-0 h-5 w-0.5 -translate-y-1/2 rounded-r" />
              )}
              <Icon className="h-5 w-5 shrink-0" />
              <span className="flex-1 truncate">{item.label}</span>
              {item.notificationCategory && (
                <NavItemUnreadBadge category={item.notificationCategory} />
              )}
              {item.teamRequestsBadge && <TeamRequestsBadge />}
              {item.whatsappUnread && <WhatsappUnreadBadge />}
              {item.emailUnread && <EmailUnreadBadge />}
              {item.counters && <NavCounterBadge counters={item.counters} />}
            </Link>
            {prefs && (
              <button
                type="button"
                onClick={() => prefs.togglePin(item.href)}
                aria-label={pinned ? `Unpin ${item.label}` : `Pin ${item.label}`}
                aria-pressed={pinned}
                className={cn(
                  'absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 transition-opacity hover:bg-white',
                  pinned
                    ? 'text-primary opacity-100'
                    : 'text-[var(--text-muted)] opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:text-[var(--text)] [@media(hover:none)]:opacity-100',
                )}
              >
                <Star className={cn('h-3.5 w-3.5', pinned && 'fill-current')} />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ───────────────────────────────────────────────────────────────────────
// Collapsed icon rail (one glyph per section + hover/focus flyout)
// ───────────────────────────────────────────────────────────────────────

function RailNav({
  structure,
  activeHref,
  activeGroup,
  pinnedItems,
  onExpandToSection,
  onNavigate,
}: {
  structure: NavStructure;
  activeHref: string | null;
  activeGroup: string | null;
  pinnedItems: NavItem[];
  onExpandToSection: (label: string) => void;
  onNavigate?: () => void;
}) {
  return (
    <div className="flex flex-col items-stretch gap-1">
      <RailIconList items={structure.top} activeHref={activeHref} onNavigate={onNavigate} />
      {pinnedItems.length > 0 && (
        <>
          <div className="mx-2 my-1 border-t border-[var(--border)]" />
          <RailIconList items={pinnedItems} activeHref={activeHref} onNavigate={onNavigate} />
        </>
      )}
      <div className="mx-2 my-1 border-t border-[var(--border)]" />
      <ul className="space-y-1">
        {structure.groups.map((g) => (
          <RailSection
            key={g.label}
            group={g}
            activeHref={activeHref}
            isActiveSection={g.label === activeGroup}
            onActivate={() => onExpandToSection(g.label)}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
    </div>
  );
}

function RailIconList({
  items,
  activeHref,
  onNavigate,
}: {
  items: NavItem[];
  activeHref: string | null;
  onNavigate?: () => void;
}) {
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = item.href === activeHref;
        return (
          <li key={item.href}>
            <Tooltip content={item.label} position="right">
              <Link
                href={item.href}
                onClick={onNavigate}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'focus-visible:ring-primary relative flex items-center justify-center rounded-lg px-2 py-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none',
                  isActive
                    ? 'bg-primary-light text-primary'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
                )}
              >
                {isActive && (
                  <span className="bg-primary absolute top-1/2 left-0 h-5 w-0.5 -translate-y-1/2 rounded-r" />
                )}
                <Icon className="h-5 w-5 shrink-0" />
                {(item.whatsappUnread || item.emailUnread) && (
                  <span className="bg-primary absolute top-1.5 right-1.5 h-2 w-2 rounded-full ring-2 ring-white" />
                )}
              </Link>
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}

function RailSection({
  group,
  activeHref,
  isActiveSection,
  onActivate,
  onNavigate,
}: {
  group: NavGroup;
  activeHref: string | null;
  isActiveSection: boolean;
  onActivate: () => void;
  onNavigate?: () => void;
}) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const waiting = useCounterTotal(group.items);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const open = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.top, left: r.right + 8 });
  };
  const scheduleClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setPos(null), 140);
  };
  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  return (
    <li className="relative" onMouseEnter={open} onMouseLeave={scheduleClose}>
      <button
        ref={btnRef}
        type="button"
        onClick={onActivate}
        onFocus={open}
        onBlur={scheduleClose}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setPos(null);
        }}
        aria-haspopup="menu"
        aria-label={`${group.label} section${waiting.total > 0 ? `, ${waiting.label}` : ''}`}
        className={cn(
          'focus-visible:ring-primary relative flex w-full items-center justify-center rounded-lg px-2 py-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none',
          isActiveSection
            ? 'bg-primary-light text-primary'
            : 'text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
        )}
      >
        {isActiveSection && (
          <span className="bg-primary absolute top-1/2 left-0 h-5 w-0.5 -translate-y-1/2 rounded-r" />
        )}
        <SectionGlyph group={group} className="h-5 w-5 shrink-0" />
        {waiting.total > 0 && (
          <span
            aria-hidden="true"
            className={cn(
              'absolute top-1.5 right-1.5 h-2 w-2 rounded-full ring-2 ring-white',
              waiting.tone === 'attention' ? 'bg-amber-500' : 'bg-primary',
            )}
          />
        )}
      </button>
      {pos &&
        typeof window !== 'undefined' &&
        createPortal(
          <div
            role="menu"
            aria-label={group.label}
            onMouseEnter={open}
            onMouseLeave={scheduleClose}
            style={{ position: 'fixed', top: pos.top, left: pos.left }}
            className="animate-slide-down z-[60] min-w-[204px] rounded-xl border border-[var(--border)] bg-white p-1 shadow-lg"
          >
            <p className="flex items-center gap-2 px-2.5 py-1.5 text-xs font-semibold text-[var(--text-muted)]">
              <SectionGlyph group={group} className="h-3.5 w-3.5" />
              {group.label}
            </p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = item.href === activeHref;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  role="menuitem"
                  onClick={() => {
                    setPos(null);
                    onNavigate?.();
                  }}
                  className={cn(
                    'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
                    isActive
                      ? 'bg-primary-light text-primary font-medium'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.notificationCategory && (
                    <NavItemUnreadBadge category={item.notificationCategory} />
                  )}
                  {item.teamRequestsBadge && <TeamRequestsBadge />}
                  {item.whatsappUnread && <WhatsappUnreadBadge />}
                  {item.emailUnread && <EmailUnreadBadge />}
                  {item.counters && <NavCounterBadge counters={item.counters} />}
                </Link>
              );
            })}
          </div>,
          document.body,
        )}
    </li>
  );
}

// sessionStorage key for persisting sidebar scrollTop (chrome remounts per nav).
const SIDEBAR_SCROLL_KEY = 'ha:sidebar-scroll';

export default function Sidebar() {
  const pathname = usePathname();
  const { user } = useAuthStore();
  const { sidebarCollapsed, toggleSidebarCollapsed } = useUIStore();
  // The plan's features, plus Assisted Hiring for a company with a request
  const { hasFeature, isLoading: entitlementsLoading } = useNavEntitlements();
  const { can, canAny, isSuperAdmin, isLoading: permissionsLoading } = usePermissions();
  const team = useTeamContext();
  // The links only some candidates have, by career stage
  const candidateMenu = useCandidateMenu();
  const navRef = useRef<HTMLElement>(null);
  // Smooth wheel scrolling, as on the rest of the site (hooks/use-box-smooth-scroll.ts)
  useBoxSmoothScroll(navRef);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    if (typeof window === 'undefined') return;
    const saved = window.sessionStorage.getItem(SIDEBAR_SCROLL_KEY);
    if (saved === null) return;
    const top = Number(saved);
    if (!Number.isFinite(top)) return;
    const id = window.requestAnimationFrame(() => {
      if (nav.isConnected) nav.scrollTop = top;
    });
    return () => window.cancelAnimationFrame(id);
  }, [entitlementsLoading]);

  const structure = filterStructureByFeature(
    getNavStructure(user?.role),
    buildNavFilter({
      hasFeature,
      entitlementsLoading,
      can,
      canAny,
      isSuperAdmin,
      permissionsLoading,
      teamCan: team.can,
      inCompany: team.isLoading ? null : team.inCompany,
      candidateMenu,
    }),
  );

  return (
    <aside
      className={cn(
        // Under the header (DashboardHeader: h-20 and a 1px border). 4.5rem left
        // the sidebar 9px taller than the screen, so every dashboard page scrolled
        'sticky top-[calc(5rem+1px)] hidden h-[calc(100dvh-5rem-1px)] flex-col border-r border-[var(--border)] bg-white transition-all duration-300 lg:flex',
        sidebarCollapsed ? 'w-16' : 'w-64',
      )}
    >
      <nav
        ref={navRef}
        data-lenis-prevent
        onScroll={(e) => {
          if (typeof window === 'undefined') return;
          window.sessionStorage.setItem(
            SIDEBAR_SCROLL_KEY,
            String((e.currentTarget as HTMLElement).scrollTop),
          );
        }}
        className="flex-1 overflow-y-auto overscroll-contain px-3 py-4"
      >
        <SidebarNavTree
          structure={structure}
          pathname={pathname}
          collapsed={sidebarCollapsed}
          role={user?.role}
          onExpandRail={sidebarCollapsed ? toggleSidebarCollapsed : undefined}
        />
      </nav>

      {/* Collapse toggle */}
      <div className="border-t border-[var(--border)] p-3">
        <Tooltip
          content={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          position="right"
        >
          <button
            onClick={toggleSidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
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
 * Inline unread-count badge for sidebar nav items. Polls every 30s via the
 * existing useUnreadCount hook (paused when tab hidden). Hides at zero.
 */
function NavItemUnreadBadge({ category }: { category: string }) {
  const { data } = useUnreadCount(category);
  const count = data?.data?.count ?? 0;
  if (count <= 0) return null;
  return (
    <span
      className="bg-primary ml-2 inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white"
      aria-label={`${count} unread`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/**
 * Unread badge for the WhatsApp Inbox nav item. Real-time via socket + 60s
 * poll fallback; hides at zero. `compact` renders the smaller header/rollup
 * variant.
 *
 * Gated on the PERMISSION, not the role: the nav item it hangs off is
 * permission-gated and the backend serves the count on the same key, so a
 * role check here meant a granted admin saw the Inbox link with a
 * permanently absent badge. `can()` short-circuits true for super-admins.
 */
function WhatsappUnreadBadge({ compact = false }: { compact?: boolean }) {
  const { socket } = useSocket();
  const qc = useQueryClient();
  const { can } = usePermissions();
  const enabled = can(PERM.WA_INBOX_VIEW);
  const { data } = useQuery({
    queryKey: ['wa-inbox-unread-total'],
    queryFn: () => superAdminWhatsappService.getUnreadTotal(),
    enabled,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  useEffect(() => {
    if (!socket || !enabled) return;
    // Debounced, with a maximum wait. The count is a sum over every open
    // conversation, which no index answers, and `wa:conversation` arrives once
    // per recipient while a campaign sends: at 15 a second that was 15 full
    // recounts a second per open tab, against the database the campaign was
    // already busy with. A plain trailing debounce would starve instead (every
    // frame resets it, so the badge froze for the whole run): 5s after the
    // last event, or 10s after the first, whichever comes first.
    let timer: ReturnType<typeof setTimeout> | null = null;
    let firstDeferredAt = 0;
    const MAX_WAIT_MS = 10_000;
    const recount = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      firstDeferredAt = 0;
      void qc.invalidateQueries({ queryKey: ['wa-inbox-unread-total'] });
    };
    const bump = () => {
      const now = Date.now();
      if (!firstDeferredAt) firstDeferredAt = now;
      if (now - firstDeferredAt >= MAX_WAIT_MS) return recount();
      if (timer) clearTimeout(timer);
      timer = setTimeout(recount, 5_000);
    };
    const onMessage = (d: { message?: { direction?: string }; update?: boolean }) => {
      // An edit or deletion changes no unread count
      if (d?.message?.direction === 'INBOUND' && !d.update) bump();
    };
    socket.on('wa:message', onMessage);
    socket.on('wa:conversation', bump);
    return () => {
      if (timer) clearTimeout(timer);
      socket.off('wa:message', onMessage);
      socket.off('wa:conversation', bump);
    };
  }, [socket, enabled, qc]);
  const count = data?.data?.total ?? 0;
  if (!enabled || count <= 0) return null;
  if (compact) {
    return (
      <span
        className="bg-primary inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold text-white"
        aria-label={`${count} unread WhatsApp messages`}
      >
        {count > 99 ? '99+' : count}
      </span>
    );
  }
  return (
    <span
      className="bg-primary ml-2 inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white"
      aria-label={`${count} unread WhatsApp messages`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/**
 * Unread badge for the Email Inbox nav item. Real-time via socket + 60s poll
 * fallback; hides at zero. `compact` renders the smaller header/rollup
 * variant.
 *
 * Permission-gated for the same reason as its WhatsApp twin above.
 */
function EmailUnreadBadge({ compact = false }: { compact?: boolean }) {
  const { socket } = useSocket();
  const qc = useQueryClient();
  const { can } = usePermissions();
  const enabled = can(PERM.EMAIL_INBOX_VIEW);
  const { data } = useQuery({
    queryKey: ['email-inbox-unread-total'],
    queryFn: () => superAdminEmailService.getUnreadCount(),
    enabled,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  useEffect(() => {
    if (!socket || !enabled) return;
    const invalidate = () => qc.invalidateQueries({ queryKey: ['email-inbox-unread-total'] });
    socket.on('email:message', invalidate);
    socket.on('email:thread', invalidate);
    return () => {
      socket.off('email:message', invalidate);
      socket.off('email:thread', invalidate);
    };
  }, [socket, enabled, qc]);
  const count = data?.data?.count ?? 0;
  if (!enabled || count <= 0) return null;
  if (compact) {
    return (
      <span
        className="bg-primary inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold text-white"
        aria-label={`${count} unread email replies`}
      >
        {count > 99 ? '99+' : count}
      </span>
    );
  }
  return (
    <span
      className="bg-primary ml-2 inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white"
      aria-label={`${count} unread email replies`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/**
 * Requests to join the company waiting for an answer (employers who may
 * answer them). From the team context, refreshed by team notifications.
 */
function TeamRequestsBadge({ compact = false }: { compact?: boolean }) {
  const { pending, can } = useTeamContext();
  const count = can('team.invite') ? pending.joinRequests : 0;
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center rounded-full bg-amber-500 font-bold text-white',
        compact
          ? 'h-4 min-w-[16px] px-1 text-[9px]'
          : 'ml-2 min-w-[20px] px-1.5 py-0.5 text-[10px]',
      )}
      aria-label={`${count} waiting`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/**
 * Compact unread badge rolled up onto a collapsed accordion header so a folded
 * group still surfaces its items' unread signal. Same 30s poll; hides at zero.
 */
function HeaderUnreadBadge({ category }: { category: string }) {
  const { data } = useUnreadCount(category);
  const count = data?.data?.count ?? 0;
  if (count <= 0) return null;
  return (
    <span
      className="bg-primary inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold text-white"
      aria-label={`${count} unread`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/**
 * What a set of counters adds up to for the signed-in user: the total, the
 * spoken label ("3 tickets to answer, 1 refund request to review") and the
 * tone (amber when any part is work waiting on them). Zero while loading or
 * when nothing is waiting.
 */
function useCounterTotal(itemsOrKeys: NavItem[] | NavCounterKey[]): {
  total: number;
  label: string;
  tone: 'attention' | 'info';
} {
  const { data } = useNavCounters();
  const counts = data?.counts;
  const keys = new Set<NavCounterKey>(
    (itemsOrKeys as Array<NavItem | NavCounterKey>).flatMap((x) =>
      typeof x === 'string' ? [x] : (x.counters ?? []),
    ),
  );
  let total = 0;
  let attention = false;
  const parts: string[] = [];
  for (const key of keys) {
    const count = counts?.[key] ?? 0;
    if (count <= 0) continue;
    total += count;
    const meta = NAV_COUNTER_META[key];
    if (meta.tone === 'attention') attention = true;
    parts.push(meta.label(count));
  }
  return { total, label: parts.join(', '), tone: attention ? 'attention' : 'info' };
}

/**
 * A tab's attention counters (GET /nav/counters): their total, amber when
 * it is work waiting on the user, the brand colour when it is something new.
 * The number is for the eye; screen readers hear what it counts, which the
 * tooltip shows too. Hides at zero.
 */
function NavCounterBadge({ counters }: { counters: NavCounterKey[] }) {
  const { total, label, tone } = useCounterTotal(counters);
  if (total <= 0) return null;
  return (
    <Tooltip content={label} inline className="ml-2">
      <span
        className={cn(
          'inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white',
          tone === 'attention' ? 'bg-amber-500' : 'bg-primary',
        )}
      >
        <span aria-hidden="true">{total > 99 ? '99+' : total}</span>
        <span className="sr-only">, {label}</span>
      </span>
    </Tooltip>
  );
}

/**
 * A folded section's header: the total of its tabs' counters, so a closed
 * section still shows that something inside it is waiting. Hides at zero.
 */
function GroupCounterBadge({ items }: { items: NavItem[] }) {
  const { total, label, tone } = useCounterTotal(items);
  if (total <= 0) return null;
  return (
    <Tooltip content={label} inline>
      <span
        className={cn(
          'inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold text-white',
          tone === 'attention' ? 'bg-amber-500' : 'bg-primary',
        )}
      >
        <span aria-hidden="true">{total > 99 ? '99+' : total}</span>
        <span className="sr-only">{label}</span>
      </span>
    </Tooltip>
  );
}
