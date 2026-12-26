/** The Overview's Crawler section: the server its requests leave from, and the daily limits. */
import { render, screen, within } from '@testing-library/react';
import type { CrawlLimit, CrawlProxy, CrawlToday } from '@/types/external-jobs';

// The console's frame, not shown here: its menu's smooth scrolling is a module Jest can't load
jest.mock('@/components/layout/DashboardLayout', () => ({ __esModule: true, default: () => null }));

import CrawlerSection from '../CrawlerSection';

const NOW = Date.parse('2026-12-27T06:30:00Z');
const GB = 1024 ** 3;

const proxy = (over: Partial<CrawlProxy> = {}): CrawlProxy => ({
  mode: 'proxy',
  up: true,
  address: '192.0.2.7',
  checkedAt: new Date(NOW).toISOString(),
  problem: null,
  certExpiresAt: '2028-12-26T00:00:00Z',
  monthBytes: 100 * GB,
  monthAllowanceBytes: 1_536 * GB,
  ...over,
});
const limit = (key: CrawlLimit['key'], used: number, max: number, daysReached = 0) => ({
  key,
  used,
  max,
  daysReached,
});
const show = (over: Partial<CrawlToday> = {}) =>
  render(
    <CrawlerSection
      now={NOW}
      crawl={{
        proxy: proxy(),
        limits: [limit('new_websites', 40, 300)],
        websitesChecked: 12,
        discoveryHeld: null,
        websitesPerDay: 50,
        nameProbesPerDay: 0,
        ...over,
      }}
    />,
  );
/** One limit's box */
const box = (name: string) => screen.getByRole('meter', { name }).parentElement!;

describe('the crawler’s server', () => {
  it('shows that it works, the address sites see, and its traffic', () => {
    show();
    expect(screen.getByText('Working')).toBeInTheDocument();
    expect(screen.getByText('192.0.2.7')).toBeInTheDocument();
    expect(screen.getByText(/\(7%\)/)).toBeInTheDocument();
    expect(screen.queryByText(/can.t be used/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Crawler log' })).toHaveAttribute(
      'href',
      '/super-admin/external-jobs/requests',
    );
  });

  it('says why when it can’t be used, and that the website isn’t affected', () => {
    show({ proxy: proxy({ up: false, problem: 'no answer in 10 s' }) });
    expect(screen.getByText(/nothing new starts: no answer in 10 s/)).toBeInTheDocument();
    expect(screen.getByText(/listed jobs aren.t\s+affected/)).toBeInTheDocument();
  });

  it('says so when nothing checks it, and on a machine with no proxy', () => {
    show({ proxy: null });
    expect(screen.getByText(/ingest worker may not\s+be running/)).toBeInTheDocument();
    show({ proxy: proxy({ mode: 'direct' }) });
    expect(screen.getByText(/In production nothing would\s+leave/)).toBeInTheDocument();
  });
});

describe('the daily limits', () => {
  it('shows each one’s use', () => {
    show({ limits: [limit('new_websites', 40, 300), limit('missing_pages', 2_950, 3_000)] });
    const sites = screen.getByRole('meter', { name: 'New websites' });
    expect(sites).toHaveAttribute('aria-valuenow', '40');
    expect(sites).toHaveAttribute('aria-valuemax', '300');
    expect(sites.firstChild).toHaveClass('bg-emerald-500');
    const missing = screen.getByRole('meter', { name: 'Missing pages met by discovery' });
    expect(missing.firstChild).toHaveClass('bg-amber-500');
  });

  it('marks one reached, and how many days running', () => {
    show({ limits: [limit('new_websites', 300, 300, 2)] });
    expect(screen.getByRole('meter').firstChild).toHaveClass('bg-red-500');
    expect(within(box('New websites')).getByText('Reached 2 days running')).toBeInTheDocument();
  });

  it('never marks the employer notices: old ones fill every day', () => {
    show({ limits: [limit('notices', 20, 20, 9)] });
    expect(screen.getByRole('meter').firstChild).toHaveClass('bg-emerald-500');
    expect(within(box('Employer notices')).queryByText(/days running/)).not.toBeInTheDocument();
    expect(within(box('Employer notices')).getByText(/go another day/)).toBeInTheDocument();
  });

  it('says that one set to 0 is switched off', () => {
    show({ limits: [limit('notices', 0, 0)] });
    expect(screen.getByText('Switched off in Settings')).toBeInTheDocument();
  });

  it('says how discovery stands, and why it waits', () => {
    show({ nameProbesPerDay: 100, discoveryHeld: 'Discovery met 3000 missing pages today' });
    expect(screen.getByText(/12 of 50 website\s+checks/)).toHaveTextContent(
      'up to 100 name probes for each ATS',
    );
    expect(screen.getByText(/met 3000 missing pages today/)).toHaveTextContent(
      'Boards are read as usual',
    );
  });
});
