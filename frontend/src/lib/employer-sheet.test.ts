/**
 * Employer lists from a spreadsheet (lib/employer-sheet.ts): CSV reading, the
 * header row and columns found from the sheet, Excel cells, and the employers
 * that are sent (Add employers → Upload a file).
 */
import {
  cellLink,
  cellText,
  columnLetter,
  findHeaderRow,
  guessColumns,
  isJobBoardUrl,
  looksLikeUrl,
  parseDelimited,
  seedsOf,
  sheetEmployers,
  type Sheet,
} from './employer-sheet';

const sheetOf = (rows: string[][], links: Sheet['links'] = []): Sheet => ({
  name: 'Sheet1',
  rows,
  links,
});

/** The owner's own list: the URL column is the 4th, beside a "URL Type" column of words */
const OWNER_SHEET = sheetOf([
  [
    'Sr. No.',
    'Company Name',
    'Industry',
    'Career / Jobs URL',
    'URL Type',
    'Developer Verification Note',
  ],
  [
    '1',
    'TCS',
    'IT & Technology',
    'https://www.tcs.com/careers/india',
    'Career page',
    'India careers landing page',
  ],
  [
    '2',
    'Infosys',
    'IT & Technology',
    'https://www.infosys.com/careers/apply/',
    'Career / job search',
    'Official job search page',
  ],
  [
    '3',
    'Wipro',
    'IT & Technology',
    'https://careers.wipro.com/',
    'Career page',
    'Official careers portal',
  ],
]);

describe('parseDelimited', () => {
  it('reads quoted cells with commas, quotes and line breaks in them', () => {
    expect(
      parseDelimited(
        'Name,Website\r\n"Acme, Inc.",acme.com\r\n"Say ""hi""","line one\nline two"\r\n',
      ),
    ).toEqual([
      ['Name', 'Website'],
      ['Acme, Inc.', 'acme.com'],
      ['Say "hi"', 'line one\nline two'],
    ]);
  });

  it('finds the separator: tab, semicolon or comma, and drops a BOM', () => {
    expect(parseDelimited('﻿Name\tWebsite\nAcme\tacme.com')).toEqual([
      ['Name', 'Website'],
      ['Acme', 'acme.com'],
    ]);
    expect(parseDelimited('Name;Website\nAcme, India;acme.in')).toEqual([
      ['Name', 'Website'],
      ['Acme, India', 'acme.in'],
    ]);
  });
});

describe('finding the columns', () => {
  it("takes the owner's sheet as it is: names, and the URL column over the URL Type one", () => {
    expect(guessColumns(OWNER_SHEET)).toEqual({ header: 0, name: 1, url: 3, scope: null });
  });

  it('finds a header below a title line and blank rows', () => {
    const sheet = sheetOf([
      ['Employers to add, November'],
      [],
      ['Company', 'Website', 'Scope'],
      ['Acme', 'acme.com', 'Global'],
    ]);
    expect(findHeaderRow(sheet.rows)).toBe(2);
    expect(guessColumns(sheet)).toEqual({ header: 2, name: 0, url: 1, scope: 2 });
  });

  it('reads a sheet without a header by its values', () => {
    const sheet = sheetOf([
      ['TCS', 'tcs.com'],
      ['Infosys', 'https://www.infosys.com/'],
    ]);
    expect(findHeaderRow(sheet.rows)).toBeNull();
    expect(guessColumns(sheet)).toEqual({ header: null, name: 0, url: 1, scope: null });
  });

  it('prefers the careers URL to the home page when there are both', () => {
    const sheet = sheetOf([
      ['Company', 'Website', 'Careers URL'],
      ['Acme', 'https://acme.com', 'https://acme.com/careers'],
    ]);
    expect(guessColumns(sheet).url).toBe(2);
  });

  it('names columns as Excel does', () => {
    expect([0, 3, 25, 26, 27].map(columnLetter)).toEqual(['A', 'D', 'Z', 'AA', 'AB']);
  });
});

describe('Excel cells', () => {
  it('reads plain, rich, linked and formula cells as text', () => {
    expect(cellText('  TCS ')).toBe('TCS');
    expect(cellText(12)).toBe('12');
    expect(cellText({ richText: [{ text: 'Tata ' }, { text: 'Consultancy' }] })).toBe(
      'Tata Consultancy',
    );
    expect(cellText({ text: 'Careers', hyperlink: 'https://acme.com/careers' })).toBe('Careers');
    expect(cellText({ formula: 'A1', result: 'acme.com' })).toBe('acme.com');
    expect(cellText({ error: '#N/A' })).toBe('');
    expect(cellText(null)).toBe('');
  });

  it('keeps the web link behind a cell', () => {
    expect(cellLink({ text: 'Careers', hyperlink: 'https://acme.com/careers' })).toBe(
      'https://acme.com/careers',
    );
    expect(cellLink({ text: 'Mail us', hyperlink: 'mailto:hr@acme.com' })).toBeUndefined();
    expect(cellLink('acme.com')).toBeUndefined();
  });
});

describe('web addresses', () => {
  it('knows a web address from a word', () => {
    expect(looksLikeUrl('https://www.tcs.com/careers/india')).toBe(true);
    expect(looksLikeUrl('acme.co.in/jobs')).toBe(true);
    expect(looksLikeUrl('Career page')).toBe(false);
    expect(looksLikeUrl('IT & Technology')).toBe(false);
    expect(looksLikeUrl('Sr. No.')).toBe(false);
  });

  it('knows a job board, and a LinkedIn company page from its jobs page', () => {
    expect(isJobBoardUrl('https://www.naukri.com/acme-jobs')).toBe(true);
    expect(isJobBoardUrl('https://www.linkedin.com/company/acme/jobs/')).toBe(true);
    expect(isJobBoardUrl('https://www.linkedin.com/company/acme/')).toBe(false);
    expect(isJobBoardUrl('https://jobs.sap.com/')).toBe(false);
    expect(isJobBoardUrl('https://www.amazon.jobs/en/')).toBe(false);
  });
});

describe('the employers sent', () => {
  it("turns the owner's sheet into name and careers URL, India by default", () => {
    const rows = sheetEmployers(OWNER_SHEET, guessColumns(OWNER_SHEET), 'INDIA');
    expect(seedsOf(rows)).toEqual([
      { name: 'TCS', website: 'https://www.tcs.com/careers/india', scope: 'INDIA' },
      { name: 'Infosys', website: 'https://www.infosys.com/careers/apply/', scope: 'INDIA' },
      { name: 'Wipro', website: 'https://careers.wipro.com/', scope: 'INDIA' },
    ]);
    expect(rows.map((r) => r.line)).toEqual([2, 3, 4]);
  });

  it('notes what needs a look, and sends a site only once', () => {
    const sheet = sheetOf([
      ['Company', 'Website', 'Scope'],
      ['Acme', 'https://www.acme.com/careers', 'Global'],
      ['Acme India', 'https://acme.com/', ''],
      ['Globex', 'https://www.naukri.com/globex-jobs', ''],
      ['Initech', 'IT & Technology', ''],
      ['Umbrella', '', ''],
      ['12', 'twelve.com', ''],
    ]);
    const rows = sheetEmployers(sheet, guessColumns(sheet), 'INDIA');
    expect(rows.map((r) => [r.name, r.issue ?? null, r.scope])).toEqual([
      ['Acme', null, 'GLOBAL'],
      ['Acme India', 'duplicate', 'INDIA'],
      ['Globex', 'job-board', 'INDIA'],
      ['Initech', 'not-a-url', 'INDIA'],
      ['Umbrella', 'no-url', 'INDIA'],
    ]);
    expect(seedsOf(rows)).toEqual([
      { name: 'Acme', website: 'https://www.acme.com/careers', scope: 'GLOBAL' },
      { name: 'Globex', website: 'https://www.naukri.com/globex-jobs', scope: 'INDIA' },
      { name: 'Initech', scope: 'INDIA' },
      { name: 'Umbrella', scope: 'INDIA' },
    ]);
  });

  it("uses a cell's link when its text is a label", () => {
    const sheet = sheetOf(
      [
        ['Company', 'Careers'],
        ['Acme', 'Careers page'],
      ],
      [[], [undefined, 'https://acme.com/careers']],
    );
    const rows = sheetEmployers(sheet, { header: 0, name: 0, url: 1, scope: null }, 'INDIA');
    expect(rows[0]).toMatchObject({ name: 'Acme', website: 'https://acme.com/careers' });
  });
});
