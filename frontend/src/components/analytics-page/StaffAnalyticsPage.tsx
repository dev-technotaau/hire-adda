'use client';

import { useMemo } from 'react';
import { opener, useStaffMenu } from '@/components/staff-dashboard/menu';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { useAuthStore } from '@/store/auth.store';
import AnalyticsPage from './AnalyticsPage';

/** Pages that aren't in the menu themselves, and the menu page whose right they go by */
const UNDER: Array<[RegExp, string]> = [
  [/^\/super-admin\/community\/posts\//, '/super-admin/community/feed'],
  [/^\/super-admin\/external-jobs\/sources\/./, '/super-admin/external-jobs/sources'],
  [/^\/(super-)?admin\/jobs\/./, '/super-admin/jobs'],
];

/**
 * Where a link of the report may lead this member of staff. Super admins and
 * admins have some pages at different addresses; a page that isn't in their
 * menu isn't linked, so nothing leads to "no permission". Public pages always.
 */
export function staffWay(open: (href: string) => string | undefined) {
  const inMenu = (href: string): string | undefined =>
    open(href) ??
    open(href.replace(/^\/super-admin\//, '/admin/')) ??
    open(href.replace(/^\/admin\//, '/super-admin/'));
  return (href: string): string | undefined => {
    if (!/^\/(super-)?admin(\/|$)/.test(href)) return href;
    const under = UNDER.find(([page]) => page.test(href));
    return under ? (inMenu(under[1]) ? href : undefined) : inMenu(href);
  };
}

/** The staff's Analytics page: one component for /super-admin/analytics and /admin/analytics */
export default function StaffAnalyticsPage() {
  const role = useAuthStore((s) => s.user?.role);
  const { can } = usePermissions();
  const menu = useStaffMenu(role);
  const open = useMemo(() => staffWay(opener(menu)), [menu]);
  // Lists of users, jobs and the rest, with the columns and filters one chooses
  const reports = open(ROUTES.ADMIN.REPORTS);

  return (
    <AnalyticsPage
      audience="staff"
      title="Platform analytics"
      description="Every part of Hire Adda in one place: visitors, candidates, employers, jobs, applications, search, features, messages, community, services, support, money, AI agents and the jobs we collect."
      open={open}
      canDownload={can(PERM.REPORTS_EXPORTS_ANALYTICS)}
      builder={reports}
    />
  );
}
