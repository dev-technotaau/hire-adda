'use client';

import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import NeedsAttentionCard from './NeedsAttentionCard';
import ResumeParseUsageCard from './ResumeParseUsageCard';
import RevenueSnapshotCard from './RevenueSnapshotCard';
import UnmatchedSearchesCard from './UnmatchedSearchesCard';

/**
 * The super-admin insight cards: Needs attention, Searches that found
 * nothing, AI resume parsing and Revenue snapshot. Shown on the super-admin
 * dashboard and analytics page; each card appears only to admins holding the
 * permission its data needs (super admins see all four).
 */
export default function InsightCards() {
  const { can, isLoading } = usePermissions();
  if (isLoading) return null;

  const cards = [
    can(PERM.ANALYTICS_OVERVIEW) && <NeedsAttentionCard key="attention" />,
    can(PERM.ANALYTICS_TRENDING) && <UnmatchedSearchesCard key="unmatched" />,
    can(PERM.ANALYTICS_OVERVIEW) && <ResumeParseUsageCard key="resume-parse" />,
    can(PERM.BILLING_DASHBOARD) && <RevenueSnapshotCard key="revenue" />,
  ].filter(Boolean);

  if (cards.length === 0) return null;
  return <div className="grid gap-6 lg:grid-cols-2">{cards}</div>;
}
