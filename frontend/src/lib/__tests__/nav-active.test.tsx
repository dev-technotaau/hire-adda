/**
 * Which sidebar item is lit (4 Dec 2026): the longest address that matches,
 * except a dashboard, which is lit on its own page only. Every page of its
 * area starts with its address, so it lit up on a community post's details
 * and edit pages. A page with no item of its own names the one it's under:
 * a post, the list it's in.
 */
import { render, screen } from '@/test/utils';
import { NavParentProvider, useNavParent, useNavParentHref } from '@/components/layout/nav-parent';
import { flattenNav, getNavStructure } from '@/components/layout/Sidebar';
import { ROUTES } from '@/constants/routes';
import { resolveActiveNavHref } from '../utils';

jest.mock('@/lib/firebase', () => ({}));
jest.mock('@/hooks/use-box-smooth-scroll', () => ({ useBoxSmoothScroll: () => undefined }));

describe('the lit item', () => {
  const items = [
    { href: '/employer', exact: true },
    { href: '/employer/vendor' },
    { href: '/employer/vendor/requests' },
  ];

  it('is the longest address that matches', () => {
    expect(resolveActiveNavHref(items, '/employer/vendor/requests/12')).toBe(
      '/employer/vendor/requests',
    );
    expect(resolveActiveNavHref(items, '/employer/vendor/settings')).toBe('/employer/vendor');
  });

  it('is a dashboard on its own page only', () => {
    expect(resolveActiveNavHref(items, '/employer')).toBe('/employer');
    expect(resolveActiveNavHref(items, '/employer/onboarding')).toBeNull();
  });

  it('is the item a page names, when the sidebar has it', () => {
    expect(resolveActiveNavHref(items, '/employer/elsewhere', '/employer/vendor')).toBe(
      '/employer/vendor',
    );
    expect(resolveActiveNavHref(items, '/employer/vendor', '/not/in/the/sidebar')).toBe(
      '/employer/vendor',
    );
  });
});

describe('the community post pages', () => {
  const nav = flattenNav(getNavStructure('SUPER_ADMIN'));
  const { COMMUNITY, DASHBOARD } = ROUTES.SUPER_ADMIN;

  it('never light up Dashboard', () => {
    expect(resolveActiveNavHref(nav, COMMUNITY.POST('abc'))).toBeNull();
    expect(resolveActiveNavHref(nav, COMMUNITY.EDIT('abc'))).toBeNull();
    expect(resolveActiveNavHref(nav, DASHBOARD)).toBe(DASHBOARD);
  });

  it('light up the list the post is in', () => {
    for (const list of [
      COMMUNITY.FEED,
      COMMUNITY.SCHEDULED,
      COMMUNITY.DRAFTS,
      COMMUNITY.ARCHIVE,
      COMMUNITY.TRASH,
    ]) {
      expect(resolveActiveNavHref(nav, COMMUNITY.EDIT('abc'), list)).toBe(list);
      expect(resolveActiveNavHref(nav, COMMUNITY.POST('abc'), list)).toBe(list);
    }
  });

  it('leave the other community pages to their own items', () => {
    expect(resolveActiveNavHref(nav, COMMUNITY.NEW)).toBe(COMMUNITY.NEW);
    expect(resolveActiveNavHref(nav, COMMUNITY.BATCH_POST('b1', 'p1'))).toBe(COMMUNITY.BULK);
  });

  it('every role’s dashboard is lit on its own page only', () => {
    for (const role of ['CANDIDATE', 'EMPLOYER', 'ADMIN', 'SUPER_ADMIN']) {
      const dashboard = flattenNav(getNavStructure(role)).find((i) => i.label === 'Dashboard');
      expect(dashboard?.exact).toBe(true);
    }
  });
});

describe('a page naming its item', () => {
  function Post({ list }: { list: string | null }) {
    useNavParent(list);
    return null;
  }
  function Lit() {
    return <p>{useNavParentHref() ?? 'none'}</p>;
  }

  it('names it once it knows it, and not after it’s gone', () => {
    const { rerender } = render(
      <NavParentProvider>
        <Post list={null} />
        <Lit />
      </NavParentProvider>,
    );
    expect(screen.getByText('none')).toBeInTheDocument();
    rerender(
      <NavParentProvider>
        <Post list="/super-admin/community/scheduled" />
        <Lit />
      </NavParentProvider>,
    );
    expect(screen.getByText('/super-admin/community/scheduled')).toBeInTheDocument();
    rerender(
      <NavParentProvider>
        <Lit />
      </NavParentProvider>,
    );
    expect(screen.getByText('none')).toBeInTheDocument();
  });
});
