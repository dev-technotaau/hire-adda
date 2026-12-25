/** The Analytics pages as CSV and Excel: the same numbers, safe to open in a spreadsheet. */
import ExcelJS from 'exceljs';
import type { Block } from '../blocks';
import { fileNameOf, sheetOf, toCsv, toXlsx } from '../export';
import { periodOf } from '../period';

const NOW = new Date('2026-12-24T06:00:00Z');
const p = periodOf({ range: '7d' }, NOW);

const money: Block = {
  kind: 'tiles',
  key: 'money',
  title: 'Money',
  tiles: [
    { key: 'taken', label: 'Payments taken', value: 119_700, before: 39_950, unit: 'paise' },
    {
      key: 'speed',
      label: 'Typical first reply',
      value: null,
      unit: 'hours',
      note: 'None answered',
    },
  ],
};
const trend: Block = {
  kind: 'trend',
  key: 'over',
  title: 'Over time',
  series: [
    { key: 'a', label: 'Sent', points: [1, 2, 3, 4, 5, 6, 7], before: [0, 0, 0, 0, 0, 0, 9] },
    { key: 'b', label: 'Read', points: [0, 0, 0, 0, 0, 0, 1], before: null },
  ],
};
const people: Block = {
  kind: 'table',
  key: 'people',
  title: 'Who does what',
  text: 'Each person’s work.',
  columns: [
    { key: 'name', label: 'Person' },
    { key: 'share', label: 'Answered', unit: 'percent' },
    { key: 'last', label: 'Last here', date: true },
  ],
  rows: [
    {
      name: '=HYPERLINK("http://x")',
      share: 33.3333,
      last: '2026-12-24T09:35:00.000Z',
      href: '/x',
    },
  ],
};

describe('a card as rows and columns', () => {
  const rows = (b: Block) => sheetOf(b, p)!;

  it('has money in rupees, and nothing where there is nothing', () => {
    expect(rows(money)).toMatchObject({
      columns: ['Figure', 'This period', 'Before', 'Unit', 'Note'],
      rows: [
        ['Payments taken', 1197, 399.5, 'rupees', ''],
        ['Typical first reply', null, null, 'hours', 'None answered'],
      ],
    });
  });

  it('has a row for each day, and the period before of those compared', () => {
    const s = rows(trend);
    expect(s.columns).toEqual(['Day', 'Sent', 'Read', 'Sent, before']);
    expect(s.rows).toHaveLength(7);
    expect(s.rows[6]).toEqual(['24 Dec', 7, 1, 9]);
  });

  it('has only the columns a list uses', () => {
    const list = (r: object): Block => ({
      kind: 'bars',
      key: 'x',
      title: 'X',
      valueName: 'Jobs',
      rows: [{ label: 'Pune', value: 3, ...r }],
    });
    expect(rows(list({}))).toMatchObject({ columns: ['Name', 'Jobs'], rows: [['Pune', 3]] });
    expect(rows(list({ before: null })).columns).toEqual(['Name', 'Jobs']);
    expect(rows(list({ before: 0, mark: 'have', note: 'Asked most' }))).toMatchObject({
      columns: ['Name', 'Jobs', 'Before', 'On your profile', 'Note'],
      rows: [['Pune', 3, 0, 'Yes', 'Asked most']],
    });
  });

  it('reads dates by India’s clock, and leaves links out', () => {
    expect(rows(people).rows).toEqual([['=HYPERLINK("http://x")', 33.33, '24 Dec 2026, 3:05 pm']]);
  });

  it('has the week as a grid, funnels as shares, pay with one’s own', () => {
    const hours = rows({
      kind: 'hours',
      key: 'h',
      title: 'H',
      valueName: 'Visits',
      cells: [{ dow: 7, hour: 23, value: 4 }],
    });
    expect([hours.rows.length, hours.rows[6][0], hours.rows[6][24], hours.rows[0][1]]).toEqual([
      7,
      'Sunday',
      4,
      0,
    ]);
    expect(
      rows({
        kind: 'funnel',
        key: 'f',
        title: 'F',
        steps: [
          { label: 'Sent', value: 8 },
          { label: 'Hired', value: 1 },
        ],
      }).rows
    ).toEqual([
      ['Sent', 8, 100],
      ['Hired', 1, 12.5],
    ]);
    expect(
      rows({
        kind: 'pay',
        key: 'pay',
        title: 'Pay',
        rows: [
          {
            key: 'a',
            label: 'Accountant',
            low: 3e5,
            median: 4e5,
            high: 5e5,
            mark: { label: 'You expect', low: 4e5, high: 6e5 },
          },
        ],
      }).rows[0][4]
    ).toBe('400000 to 600000');
  });

  it('says so when it couldn’t be worked out', () => {
    expect(sheetOf({ kind: 'failed', key: 'x', title: 'Visits' }, p)).toMatchObject({
      rows: [],
      note: 'Couldn’t be worked out this time.',
    });
  });
});

const file = {
  title: 'Hiring analytics',
  period: p,
  tabs: [
    { key: 'jobs', label: 'Jobs', blocks: [money, people] },
    {
      key: 'team',
      label: 'Team: who does what, and how fast?',
      blocks: [{ ...trend, series: [] }],
    },
  ],
};

describe('the CSV', () => {
  const csv = toCsv(file);
  it('opens in Excel with ₹ and ’ as they are, and names its days', () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.split('\r\n').slice(1, 3)).toEqual([
      'Period,2026-12-18 to 2026-12-24',
      'Compared with,2026-12-11 to 2026-12-17',
    ]);
  });
  it('never runs what someone wrote as a formula', () => {
    expect(csv).not.toMatch(/(^|[\r\n,"])=HYPERLINK/);
    expect(csv).toContain('HYPERLINK');
  });
});

describe('the Excel file', () => {
  it('has a sheet a tab, with names Excel takes, and text as text', async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await toXlsx(file)) as unknown as ArrayBuffer);
    const names = book.worksheets.map((s) => s.name);
    expect(names[0]).toBe('About');
    expect(names[1]).toBe('Jobs');
    expect(names[2]).toHaveLength(31);
    expect(names.join('')).not.toMatch(/[\\/*?:[\]]/);
    const cells: unknown[] = [];
    book.getWorksheet('Jobs')!.eachRow((row) => row.eachCell((cell) => cells.push(cell.value)));
    expect(cells).toContain('=HYPERLINK("http://x")');
    expect(cells).toContain(1197);
  });
});

it('names the file by what it holds and its days', () => {
  expect(fileNameOf('jobs', p, 'csv')).toBe(
    'hire-adda-analytics-jobs-2026-12-18-to-2026-12-24.csv'
  );
});
