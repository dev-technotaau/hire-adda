/**
 * The dashboard both staff roles land on (24 Dec 2026): each part only for
 * someone who may open its page, links that lead somewhere, a dash (never 0)
 * for what couldn't be counted, and a stopped jobs engine said in words.
 */
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { flattenNav, getNavStructure } from '@/components/layout/Sidebar';
import type { StaffDashboardData } from '@/types/staff-dashboard';

const granted = new Set<string>();
let role: 'ADMIN' | 'SUPER_ADMIN' = 'SUPER_ADMIN';
const get = jest.fn();
const latest = jest.fn();
let counters: { data?: { counts: Record<string, number> }; isLoading: boolean; isError: boolean };

// The menu's smooth scrolling is a module Jest can't load
jest.mock('@/hooks/use-box-smooth-scroll', () => ({ useBoxSmoothScroll: () => undefined }));
jest.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { firstName: 'Asha', role } }) }));
jest.mock('@/hooks/use-permissions', () => ({
  usePermissions: () => {
    const isSuperAdmin = role === 'SUPER_ADMIN';
    const can = (key: string) => isSuperAdmin || granted.has(key);
    return {
      can,
      canAny: (...keys: string[]) => keys.some(can),
      isSuperAdmin,
      isLoading: false,
    };
  },
}));
jest.mock('@/hooks/use-nav-counters', () => ({
  useNavCounters: () => ({ ...counters, refetch: jest.fn() }),
  useNavCountersLive: () => undefined,
}));
jest.mock('@/hooks/use-url-state', () => ({
  ...jest.requireActual('@/hooks/use-url-state'),
  useUrlParam: (_key: string, fallback: string) => [fallback, jest.fn()],
}));
jest.mock('@/services/staff-dashboard.service', () => ({
  staffDashboardService: { get: (...a: unknown[]) => get(...a), latest: () => latest() },
}));
jest.mock('@/services/super-admin-whatsapp.service', () => ({
  superAdminWhatsappService: { getUnreadTotal: async () => ({ data: { total: 0 } }) },
}));
jest.mock('@/services/super-admin-email.service', () => ({
  superAdminEmailService: { getUnreadCount: async () => ({ data: { count: 0 } }) },
}));

import { CARDS } from '../Consoles';
import StaffDashboard from '../StaffDashboard';
import { ACTIONS } from '../QuickActions';

const count = (now: number, before: number | null = now) => ({
  now,
  before,
  daily: Array.from({ length: 30 }, (_, i) => (i === 29 ? now : 0)),
});
const everything = (): StaffDashboardData => ({
  days: 7,
  from: '2026-12-17T06:00:00.000Z',
  to: '2026-12-24T06:00:00.000Z',
  chartDays: Array.from(
    { length: 30 },
    (_, i) => `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
  ),
  figures: {
    visits: count(337, 460),
    candidates: count(2, 5),
    employers: count(3, 4),
    activePeople: count(8, null),
    applications: null,
    employerSiteApplies: count(54, 48),
    revenue: count(0, 0),
    tickets: count(1, 0),
    contactMessages: count(0, 0),
    hiringEnquiries: count(2, 1),
    quoteRequests: count(0, 0),
  },
  sources: [{ source: 'chatgpt.com', medium: 'referral', visits: 108 }],
  jobsOpened: [{ path: '/jobs/cook-abc123', title: 'Cook', company: 'Acme', visits: 4 }],
  searchesNothing: [{ query: 'pilot', location: 'Goa', people: 2 }],
  live: { visitors: 3, candidates: 1, employers: 0 },
  system: { database: 'up', search: 'down', cache: 'up', events: 'behind' },
  consoles: {
    analytics: {
      searches: 79,
      searchesNothing: 45,
      agentRequests: 237535,
      jobShares: 0,
      resumesRead: 0,
    },
    people: { candidates: 26, employers: 20, teams: 0, staff: 5 },
    content: { employerJobs: 0, applications: 2, verifiedCompanies: 0, reviews: 0 },
    community: { posts: 35, views: 97, contacts: 7 },
    hiring: { vendors: 0, vendorRequests: 0, connects: 0, assistedOpen: 1 },
    support: { ticketsOpen: 1, enquiriesOpen: 0, firstReplySeconds: 1500 },
    whatsapp: { sent: 0, delivered: 0, received: 0, lastMessage: '2026-11-18T10:56:52.213Z' },
    email: { sent: 200, opened: 50, bounced: null, contacts: 22 },
    externalJobs: {
      engine: 'STOPPED',
      engineSince: '2026-11-19T20:30:00.000Z',
      live: 39209,
      added: 0,
      closed: 449,
      lastAdded: '2026-11-22T12:10:52.706Z',
    },
    billing: { ordersPaid: 0, ordersUnpaid: 2, activePlans: 0, subscriptions: 0 },
  },
});

const open = async () => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <StaffDashboard />
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: 'Right now' }).catch(() => undefined);
};
/** A tile by its name (the chart below has the same names on its tabs) */
const boxOf = (name: string) =>
  within(screen.getByRole('region', { name: /How it is going/ }))
    .getByText(name)
    .closest('a, div.rounded-xl') as HTMLElement;

beforeEach(() => {
  role = 'SUPER_ADMIN';
  granted.clear();
  counters = { data: { counts: { analyticsAlerts: 7 } }, isLoading: false, isError: false };
  get.mockReset().mockResolvedValue(everything());
  latest.mockReset().mockResolvedValue({ items: [], incomplete: false });
});

describe('for a super admin', () => {
  it('has what waits, the figures, the systems and every console', async () => {
    await open();
    expect(
      screen.getByRole('link', { name: /Analytics alerts needing attention/ }),
    ).toHaveAttribute('href', '/super-admin/conversions?tab=attention');
    expect(within(boxOf('Visits')).getByText('337')).toBeInTheDocument();
    expect(within(boxOf('Visits')).getByText('Down from 460')).toBeInTheDocument();
    expect(
      within(boxOf('Active members')).getByText(/No record of the 7 days before/),
    ).toBeInTheDocument();
    // One tile for everyone who wrote in, whichever way
    expect(within(boxOf('Wrote to us')).getByText('3')).toBeInTheDocument();
    expect(
      within(boxOf('Wrote to us')).getByText('1 ticket, 2 hiring enquiries'),
    ).toBeInTheDocument();
    expect(screen.getByText('Not working')).toBeInTheDocument();
    for (const { group } of CARDS) {
      expect(screen.getByRole('heading', { name: group })).toBeInTheDocument();
    }
  });

  it('says a number couldn’t be counted, never 0', async () => {
    await open();
    const applied = boxOf('Applied here');
    expect(within(applied).getByText('—')).toBeInTheDocument();
    expect(within(applied).getByText(/Couldn’t be counted/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bounced —' })).toBeInTheDocument();
  });

  it('says why no jobs come in while the engine is stopped', async () => {
    await open();
    expect(screen.getByText('Stopped')).toBeInTheDocument();
    expect(
      screen.getByText(
        /has been stopped since 20 Nov, so no new jobs come in. The last new job went live on 22 Nov/,
      ),
    ).toBeInTheDocument();
  });
});

describe('for an admin', () => {
  beforeEach(() => {
    role = 'ADMIN';
  });

  it('has only their own parts, and links only where they may go', async () => {
    granted.add('analytics.overview').add('support.tickets.view_all');
    get.mockResolvedValue({
      ...everything(),
      figures: { candidates: count(2, 5) },
      sources: undefined,
      jobsOpened: undefined,
      searchesNothing: undefined,
      live: {},
      consoles: { support: { ticketsOpen: 1 } },
    });
    await open();
    // They may know how many joined, but not open the list of people
    expect(boxOf('New candidates').tagName).toBe('DIV');
    expect(screen.getByRole('link', { name: 'Open tickets 1' })).toHaveAttribute(
      'href',
      '/admin/tickets',
    );
    expect(
      within(screen.getByRole('region', { name: /How it is going/ })).queryByText('Visits'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Where visits come from' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'System' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Quick actions' })).not.toBeInTheDocument();
  });

  it('is told so when nobody has given them anything yet', async () => {
    counters = { data: { counts: {} }, isLoading: false, isError: false };
    get.mockResolvedValue({
      ...everything(),
      figures: {},
      consoles: {},
      sources: undefined,
      jobsOpened: undefined,
      searchesNothing: undefined,
      live: {},
    });
    await open();
    expect(screen.getByText('Nothing is waiting for you')).toBeInTheDocument();
    expect(screen.getByText('No console is yours yet')).toBeInTheDocument();
    expect(latest).not.toHaveBeenCalled();
  });
});

it('still shows what waits when the numbers can’t be loaded', async () => {
  get.mockRejectedValue(new Error('down'));
  await open();
  expect(await screen.findByText('Couldn’t load the numbers')).toBeInTheDocument();
  expect(screen.getByText('Analytics alerts needing attention')).toBeInTheDocument();
});

describe('its links and names', () => {
  const menu = getNavStructure('SUPER_ADMIN');
  const pages = new Set(flattenNav(menu).map((i) => i.href.split('?')[0]));

  it('has a card only for sections the menu has, and links only to its pages', () => {
    for (const card of CARDS) {
      expect(menu.groups.map((g) => g.label)).toContain(card.group);
      const lines = card.lines(everything(), true)!;
      expect(lines.length).toBeGreaterThan(0);
      for (const { href } of lines) expect(pages).toContain(href!.split('?')[0]);
    }
  });

  it('offers to make only things that have a page', () => {
    expect(ACTIONS.map((a) => a.href)).toEqual([
      '/super-admin/jobs/new',
      '/super-admin/community/new',
      '/super-admin/email/campaigns/new',
      '/super-admin/whatsapp/campaigns/new',
      '/admin/reports',
    ]);
  });
});
