'use client';

import { useAuth } from '@/hooks/use-auth';
import { useTeamContext } from '@/hooks/use-team-context';

/**
 * What the signed-in person may do with billing. Candidates, and employers
 * on their own or owning their company: everything. A member of a company's
 * team works on the company's billing: buying, renewing, upgrading,
 * cancelling an order or asking for a refund needs "Buy and manage plans";
 * subscriptions and autopay are the owner's alone. The API enforces the
 * same rules (backend middleware/billing-account.ts); this hides what the
 * person can't use.
 */
export function useBillingAccess() {
  const { user } = useAuth();
  const team = useTeamContext();
  const onTeam = user?.role === 'EMPLOYER' && team.isMember;
  return {
    /** Buy, renew, upgrade, cancel orders, refunds, quotes */
    canManage: !onTeam || team.can('billing.manage'),
    /** Cancel, pause or resume subscriptions and autopay */
    canManageSubscriptions: !onTeam,
    onTeam,
  };
}

export default useBillingAccess;
