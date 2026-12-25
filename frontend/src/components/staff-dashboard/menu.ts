import { useMemo } from 'react';
import {
  buildNavFilter,
  filterStructureByFeature,
  flattenNav,
  getNavStructure,
  type NavStructure,
} from '@/components/layout/Sidebar';
import { usePermissions } from '@/hooks/use-permissions';
import type { Role } from '@/types/auth';

/** The staff menu as the person signed in has it: the sidebar's own, by the sidebar's own rules */
export function useStaffMenu(role: Role | undefined): NavStructure {
  const { can, canAny, isSuperAdmin, isLoading } = usePermissions();
  return useMemo(
    () =>
      filterStructureByFeature(
        getNavStructure(role),
        buildNavFilter({
          // Nothing in the staff menu goes by plan, team or career stage
          hasFeature: () => true,
          entitlementsLoading: false,
          candidateMenu: { connectRequests: false, interviewPrep: false },
          can,
          canAny,
          isSuperAdmin,
          permissionsLoading: isLoading,
        }),
      ),
    [role, can, canAny, isSuperAdmin, isLoading],
  );
}

const pageOf = (href: string) => href.split('?')[0];

/** An address, if the menu has its page; else none, so nothing leads to "no permission" */
export function opener(menu: NavStructure): (href: string) => string | undefined {
  const pages = new Set(flattenNav(menu).map((item) => pageOf(item.href)));
  return (href) => (pages.has(pageOf(href)) ? href : undefined);
}
