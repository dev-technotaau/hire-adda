'use client';

import { type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { TeamGuard } from '@/components/team/TeamAccessNotice';
import type { TeamPermission } from '@/constants/team-permissions';

/**
 * Which employer pages need which team permission. The first matching rule
 * applies; `any: []` needs only a working seat. Pages without a rule (the
 * dashboard, settings, help, the team pages, joining a company) handle
 * themselves. The API refuses the requests anyway: this shows a team
 * member why, instead of a page of errors.
 */
const RULES: Array<{ match: RegExp; any: TeamPermission[]; what: string; open?: boolean }> = [
  { match: /^\/employer\/jobs\/new(\/|$)/, any: ['jobs.manage'], what: 'posting jobs' },
  { match: /^\/employer\/jobs\/[^/]+\/edit(\/|$)/, any: ['jobs.manage'], what: 'editing jobs' },
  {
    match: /^\/employer\/jobs\/[^/]+\/applications(\/|$)/,
    any: ['applications.view'],
    what: "a job's applicants",
  },
  { match: /^\/employer\/jobs(\/|$)/, any: ['jobs.view'], what: "the company's jobs" },
  { match: /^\/employer\/applications(\/|$)/, any: ['applications.view'], what: 'applicants' },
  {
    match: /^\/employer\/candidates\/lists(\/|$)/,
    any: ['candidates.search'],
    what: "the company's candidate lists",
  },
  {
    match: /^\/employer\/candidates\/saved(\/|$)/,
    any: ['candidates.search'],
    what: 'saved candidates',
  },
  {
    match: /^\/employer\/candidates\/[^/]+/,
    any: ['candidates.search', 'applications.view'],
    what: "a candidate's profile",
  },
  { match: /^\/employer\/candidates(\/|$)/, any: ['candidates.search'], what: 'the CV database' },
  { match: /^\/employer\/analytics(\/|$)/, any: ['analytics.view'], what: 'analytics' },
  { match: /^\/employer\/followers(\/|$)/, any: ['analytics.view'], what: 'followers' },
  { match: /^\/employer\/reviews(\/|$)/, any: ['analytics.view'], what: 'reviews' },
  {
    match: /^\/employer\/verification(\/|$)/,
    any: ['company.verification'],
    what: "the company's verification",
  },
  {
    match: /^\/employer\/assisted-hiring(\/|$)/,
    any: ['services.manage'],
    what: 'assisted hiring',
  },
  { match: /^\/employer\/vendor(\/|$)/, any: ['vendors.manage'], what: 'Vendor Connect' },
  {
    match: /^\/employer\/ats-connections(\/|$)/,
    any: ['integrations.manage'],
    what: 'ATS connections',
  },
  { match: /^\/employer\/profile(\/|$)/, any: [], what: "the company's page" },
  // Saved cards and autopay are personal; the rest of billing is the company's
  { match: /^\/billing\/payment-methods(\/|$)/, any: [], what: 'payment methods', open: true },
  {
    match: /^\/billing\/(checkout|upgrade|cancel)(\/|$)/,
    any: ['billing.manage'],
    what: "buying or changing the company's plan",
  },
  { match: /^\/billing(\/|$)/, any: ['billing.view'], what: "the company's billing" },
];

export default function TeamRouteGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const rule = RULES.find((r) => r.match.test(pathname));
  if (!rule || rule.open) return <>{children}</>;
  return (
    <TeamGuard permissions={rule.any.length ? rule.any : undefined} what={rule.what}>
      {children}
    </TeamGuard>
  );
}
