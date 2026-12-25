/** The cards of the Analytics pages: what they say, where they lead, and what they say when empty. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { AnalyticsBlock, AnalyticsPeriod } from '@/types/analytics-page';

jest.mock('@/components/super-admin/visits/viz', () => ({
  ...jest.requireActual('@/components/super-admin/visits/viz'),
  TrendChart: ({ series, data }: { series: Array<{ name: string }>; data: object[] }) => (
    <div data-testid="chart">{`${series.map((s) => s.name).join(' | ')} (${data.length})`}</div>
  ),
}));

import { BlockCard, inRows } from '../Blocks';
import { LastWeekSaid } from '../pieces';

const period: AnalyticsPeriod = {
  range: '7d',
  firstDay: '2026-12-23',
  lastDay: '2026-12-24',
  days: 2,
  by: 'day',
  compare: 'previous',
  before: { firstDay: '2026-12-21', lastDay: '2026-12-22' },
  buckets: [
    { start: '2026-12-23', label: '23 Dec' },
    { start: '2026-12-24', label: '24 Dec' },
  ],
};
const toTab = jest.fn();
const onRetry = jest.fn();
/** Someone who can't open the money pages */
const open = (href: string) => (href.includes('billing') ? undefined : href);
const show = (block: AnalyticsBlock, p = period) =>
  render(
    <BlockCard block={block} wide={false} period={p} go={{ toTab, open }} onRetry={onRetry} />,
  );

beforeEach(() => jest.clearAllMocks());

describe('the rows of cards', () => {
  const card = (key: string, wide = false): AnalyticsBlock => ({
    kind: 'steps',
    key,
    title: key,
    wide,
    items: [],
  });
  const widths = (...blocks: AnalyticsBlock[]) => inRows(blocks).map((b) => b.wide);
  it('leave no half row empty', () => {
    expect(widths(card('a'), card('b'), card('c'))).toEqual([false, false, true]);
    expect(widths(card('a'), card('b', true), card('c'), card('d'))).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(widths({ kind: 'tiles', key: 't', title: 'T', tiles: [] }, card('a'))).toEqual([
      true,
      true,
    ]);
  });
});

describe('figures', () => {
  it('say the number, the change and the note, and lead where the person may go', () => {
    show({
      kind: 'tiles',
      key: 'glance',
      title: 'At a glance',
      link: { label: 'Financial Centre', href: '/super-admin/billing' },
      tiles: [
        { key: 'a', label: 'Applications', value: 23, before: 16, good: 'up', href: '?tab=hiring' },
        {
          key: 'b',
          label: 'Payments',
          value: 119700,
          before: null,
          unit: 'paise',
          href: '/x/billing',
        },
        { key: 'c', label: 'First reply', value: null, unit: 'hours', note: 'None answered yet' },
      ],
    });
    expect(screen.getByText('23')).toBeInTheDocument();
    expect(screen.getByText('Up from 16')).toBeInTheDocument();
    expect(screen.getByText('₹1,197')).toBeInTheDocument();
    expect(screen.getByText('No record of the period before')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByText('None answered yet')).toBeInTheDocument();
    // Another tab of the page keeps its dates; a page they can't open isn't linked
    fireEvent.click(screen.getByRole('button', { name: 'Applications' }));
    expect(toTab).toHaveBeenCalledWith('hiring');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('a line chart', () => {
  const trend = (points: number[], before: number[] | null, more = {}): AnalyticsBlock => ({
    kind: 'trend',
    key: 'over',
    title: 'Over time',
    series: [
      { key: 'a', label: 'Sent', points, before },
      { key: 'b', label: 'Read', points: [0, 0], before },
    ],
    ...more,
  });
  it('draws the period before when asked', () => {
    show(trend([1, 2], [3, 4]));
    expect(screen.getByTestId('chart')).toHaveTextContent('Sent | Read (2)');
    fireEvent.click(screen.getByLabelText('Show the period before too'));
    expect(screen.getByTestId('chart')).toHaveTextContent(
      'Sent | Sent, before | Read | Read, before',
    );
  });
  it('draws it from the start when there is nothing else to see', () => {
    show(trend([0, 0], [3, 4]), { ...period, compare: 'year' });
    expect(screen.getByLabelText('Show a year earlier too')).toBeChecked();
    expect(screen.getByTestId('chart')).toHaveTextContent('Sent, before');
  });
  it('offers no comparison there is no record of', () => {
    show(trend([1, 2], null));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});

describe('lists', () => {
  it('give each part’s share, and the number before where it is compared', () => {
    show({
      kind: 'bars',
      key: 'sources',
      title: 'Where they come from',
      valueName: 'Visits',
      total: 200,
      rows: [
        { label: 'Google', value: 150, before: 90 },
        { label: 'Direct', value: 50, before: 0 },
        { label: 'Bing', value: 0, before: 2 },
      ],
    });
    const google = screen.getByText('Google').closest('li')!;
    expect(within(google).getByText('75%')).toBeInTheDocument();
    expect(within(google).getByText('90 before')).toBeInTheDocument();
    // Nothing in the period: no bar
    expect(screen.queryByText('Bing')).not.toBeInTheDocument();
  });

  it('put small parts of a whole together, and say the whole', () => {
    show({
      kind: 'split',
      key: 'kinds',
      title: 'Kinds',
      valueName: 'Jobs',
      parts: Array.from({ length: 9 }, (_, i) => ({
        key: `k${i}`,
        label: `Kind ${i}`,
        value: 10 - i,
      })),
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    expect(within(screen.getByText('Others').closest('li')!).getByText('9')).toBeInTheDocument();
    expect(screen.getByText('Jobs in all: 54')).toBeInTheDocument();
  });

  it('measure each step of a funnel by the first', () => {
    show({
      kind: 'funnel',
      key: 'f',
      title: 'From applying to a hire',
      steps: [
        { label: 'Sent', value: 8 },
        { label: 'Looked at', value: 6 },
      ],
    });
    expect(screen.getByText('75% of the first')).toBeInTheDocument();
  });
});

describe('a table', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({
    name: `Job ${String(i + 1).padStart(2, '0')}`,
    href: i === 0 ? '/jobs/one' : null,
    visits: i === 3 ? null : (i * 7) % 10,
    state: i % 2 ? 'Open' : 'Closed',
    stateTone: i % 2 ? 'good' : 'neutral',
    last: i === 1 ? '2026-12-24T20:00:00.000Z' : null,
  }));
  const table: AnalyticsBlock = {
    kind: 'table',
    key: 'jobs',
    title: 'Jobs',
    columns: [
      { key: 'name', label: 'Job' },
      { key: 'visits', label: 'Visits', unit: 'count' },
      { key: 'state', label: 'Now', pill: true },
      { key: 'last', label: 'Last', date: true },
    ],
    rows,
  };
  const column = (n: number) =>
    screen
      .getAllByRole('row')
      .slice(1)
      .map((r) => within(r).getAllByRole('cell')[n].textContent);

  it('shows a dozen rows, then all', () => {
    show(table);
    expect(column(0)).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 14' }));
    expect(column(0)).toHaveLength(14);
    expect(screen.getByRole('link', { name: 'Job 01' })).toHaveAttribute('href', '/jobs/one');
    // The day in India, where it is already Christmas
    expect(screen.getByText(/^25 Dec/)).toBeInTheDocument();
  });

  it('sorts by any column: the largest first, then the smallest, then as it was', () => {
    show(table);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 14' }));
    const visits = screen.getByRole('button', { name: 'Visits' });
    fireEvent.click(visits);
    expect(column(1).slice(0, 2)).toEqual(['9', '8']);
    // Not known: last, whichever way
    expect(column(1)[13]).toBe('—');
    fireEvent.click(visits);
    expect([column(1)[0], column(1)[13]]).toEqual(['0', '—']);
    fireEvent.click(visits);
    expect(column(0)[0]).toBe('Job 01');
  });
});

describe('the last 7 days, under a dashboard’s total', () => {
  const says = (now: number, before: number | null) => {
    const { container, unmount } = render(<LastWeekSaid week={{ now, before }} />);
    const text = container.textContent;
    unmount();
    return text;
  };
  it('are said with the 7 before, never as a percentage', () => {
    expect(says(5, 3)).toBe('5 in 7 days, 3 before');
    expect(says(0, 4)).toBe('0 in 7 days, 4 before');
    expect(says(1, 0)).toBe('1 in 7 days, 0 before');
    // Views are on record only since 25 Dec 2026
    expect(says(5, null)).toBe('5 in 7 days');
  });
  it('say nothing when there is nothing to say', () => {
    expect(says(0, 0)).toBe('');
    expect(says(0, null)).toBe('');
    expect(render(<LastWeekSaid week={undefined} />).container).toBeEmptyDOMElement();
  });
});

describe('a card with nothing in it', () => {
  it('says why, and what would fill it', () => {
    show({
      kind: 'bars',
      key: 'x',
      title: 'Skills asked for',
      valueName: 'Jobs',
      rows: [],
      empty: {
        text: 'Add the job you look for.',
        action: { label: 'Add it', href: '/candidate/profile' },
      },
    });
    expect(screen.getByText('Add the job you look for.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add it' })).toHaveAttribute(
      'href',
      '/candidate/profile',
    );
  });
  it('offers to try again what couldn’t be worked out', () => {
    show({ kind: 'failed', key: 'x', title: 'Visits' });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });
});
