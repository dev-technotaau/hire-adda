/**
 * What the reports say of a period (24 Dec 2026): rates of visits, never over
 * 100%; no change where the period before isn't on record; and which visits
 * are left out, with the way to them.
 */
import { fireEvent, render, screen, within } from '@/test/utils';
import { Comparable, Kpi, fmtCount } from '@/components/super-admin/visits/viz';
import PeriodNote from '@/components/super-admin/visits/PeriodNote';
import type { ConversionsOverview } from '@/types/conversions';
import Overview from '../Overview';

jest.mock('@/components/charts', () => ({ BarChart: () => null }));

const row = (name: string, label: string, more = {}) => ({
  name,
  label,
  primary: true,
  source: 'SERVER' as const,
  count: 0,
  previous: 0,
  value: 0,
  browserSeen: 0,
  browserMatch: null,
  ...more,
});
const data: ConversionsOverview = {
  from: '2026-11-23T00:00:00Z',
  to: '2026-12-23T00:00:00Z',
  visits: 40,
  previousVisits: 1,
  visitors: 1,
  conversions: [
    row('sign_up', 'Sign-up', { count: 21, previous: 1, browserSeen: 21, browserMatch: 1 }),
    row('profile_completed', 'Profile 100% complete', { count: 1, browserSeen: null }),
  ],
  convertingVisits: 6,
  conversionRate: 0.15,
  revenue: 199,
  previousRevenue: 0,
  signUpsByRole: [
    { role: 'CANDIDATE', count: 20 },
    { role: 'EMPLOYER', count: 1 },
  ],
  daily: [{ day: '2026-11-23', conversions: {} }],
  topSources: [
    {
      source: 'gemini.google.com',
      medium: 'referral',
      visits: 8,
      converting: 5,
      conversions: 15,
    },
  ],
  consent: [{ choice: 'signal', visits: 3 }],
  devices: [{ device: 'unknown', visits: 0, conversions: 2 }],
};

describe('Overview', () => {
  it('gives the visits that converted, and conversions as a count of their own', () => {
    const { container } = render(
      <Comparable value={false}>
        <Overview data={data} />
      </Comparable>,
    );
    const source = screen.getByText('gemini.google.com').closest('tr')!;
    expect(
      within(source)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['gemini.google.com / referral', '8', '5 (63%)', '15']);
    expect(screen.getByText('20 candidates, 1 employer')).toBeInTheDocument();
    expect(screen.getByText(/asks not to be tracked/)).toBeInTheDocument();
    expect(screen.getByText('2 conversions').closest('tr')).toHaveTextContent('Not known—');
    // No code names, and no change against days before the records began
    expect(container).not.toHaveTextContent(/sign_up|profile_completed|up \d+%|new/);
    const profile = screen.getByText('Profile 100% complete').closest('tr')!;
    expect(within(profile).getAllByRole('cell').at(-1)).toHaveTextContent('—');
  });

  it('shows the change when there is a period to compare with', () => {
    render(<Overview data={data} />);
    expect(screen.getAllByText(/up 2000%/)).toHaveLength(2);
  });
});

it('hides a headline’s change with nothing to compare', () => {
  render(
    <Comparable value={false}>
      <Kpi label="Visits" value="40" change={41} sub="1 person" />
    </Comparable>,
  );
  expect(screen.queryByText(/up/)).toBeNull();
  expect(screen.getByText('1 person')).toBeInTheDocument();
});

it('counts in words', () => {
  expect([fmtCount(1, 'visit'), fmtCount(0, 'visit'), fmtCount(2, 'city', 'cities')]).toEqual([
    '1 visit',
    '0 visits',
    '2 cities',
  ]);
});

describe('PeriodNote', () => {
  const period = {
    visits: 300,
    leftOut: 260,
    since: '2026-11-16T05:56:11.000Z',
    comparable: false,
  };
  it('says what is left out, and leads to it', () => {
    const onVisits = jest.fn();
    render(
      <PeriodNote
        period={period}
        from="2026-11-23T00:00:00.000Z"
        visits="real"
        onVisits={onVisits}
      />,
    );
    expect(screen.getByText(/40 visits counted. 260 more are left out/)).toBeInTheDocument();
    expect(screen.getByText(/the records only begin on 16 Nov 2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Count them too' }));
    expect(onVisits).toHaveBeenCalledWith('all');
  });

  it('has nothing to say of a period with every visit and one before it', () => {
    const { container } = render(
      <PeriodNote
        period={{ ...period, leftOut: 0, comparable: true }}
        visits="real"
        onVisits={jest.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
