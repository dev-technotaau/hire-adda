/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * How Bulk Post turns what it read into posts (PLAN.md 6.7): where a text is
 * split, what a sheet's columns are, and what becomes of every cell.
 */
import { fakeDb } from '../../__tests__/fake-db';

const db = fakeDb();

jest.mock('../../../config/prisma', () => ({
  __esModule: true,
  default: db.prisma,
  prisma: db.prisma,
}));
jest.mock('../../../config/redis', () => ({ __esModule: true, redis: { status: 'end' } }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../../config/env', () => ({
  env: { NODE_ENV: 'test', JWT_SECRET: 'a-test-secret-that-is-long-enough-to-use' },
}));
jest.mock('../../../services/storage.service', () => ({ getFileUrl: (key: string) => key }));

import { uuid } from '../../__tests__/fixtures';
import {
  COLUMN_GROUPS,
  COLUMN_KEYS,
  COLUMN_MEMORY_KEY,
  columnLetter,
  columnOf,
  matchHeadings,
  PROBLEM_COLUMN,
  rememberColumns,
  rememberedColumns,
  ROLE_COLUMNS,
  suggestColumns,
  type TableSetup,
} from '../columns';
import { failedSheet } from '../downloads';
import { textDraft, type DraftContext } from '../drafts';
import { repeatKeys, Repeats, startsTicked, statusFor } from '../items';
import { countRows, daysIn, rowsRef, tableDrafts, timesIn } from '../rows';
import { looksLikePost, partsOf, suggestMessages, suggestStarts } from '../split';

const now = new Date('2026-12-01T10:00:00+05:30');
const ctx: DraftContext = {
  now,
  skills: null,
  labels: ['Urgent', 'Walk-in'],
  publisher: 'Hire Adda',
  publishers: new Map([
    ['ravi kumar', { name: 'Ravi Kumar', line: 'HR, ABC Foods', kind: 'PERSON' as const }],
  ]),
  pictures: new Map([
    ['poster.jpg', uuid(1)],
    ['poster', uuid(1)],
  ]),
};

const sheet = (rows: string[][], over: Partial<TableSetup> = {}, problems: any[] = []) => {
  const table = { rows, numbers: rows.map((_, i) => i + 1), problems };
  const setup = { ...suggestColumns(table), ...over };
  return { table, setup, posts: [...tableDrafts(table, setup, ctx)].flat() };
};

beforeEach(() => db.reset());

describe('where a text is split', () => {
  const starts = (text: string, headings: number[] = []) => suggestStarts({ text, headings });

  it('at what someone put between the posts', () => {
    const text = 'Hiring A\n\n-----\nHiring B\n⭐⭐⭐\nHiring C';
    expect(starts(text)).toEqual([0, 3, 5]);
    expect(partsOf(text, starts(text)).map((p) => p.text)).toEqual([
      'Hiring A',
      'Hiring B',
      'Hiring C',
    ]);
  });

  it('at a document’s headings, unless each is only a label', () => {
    expect(starts('Sales\nNoida\n\nDriver\nPune', [0, 3])).toEqual([0, 3]);
    expect(starts('Location\nNoida\n\nSalary\n20k', [0, 3])).toEqual([0]);
  });

  it('where a message begins as these messages do', () => {
    expect(
      starts('🔥 Urgent hiring: Sales\nNoida\n\nSalary 20k\n\n*We are hiring Drivers*\nPune')
    ).toEqual([0, 5]);
  });

  it('where the same label comes again', () => {
    expect(starts('Position: Sales\nNoida\n\nPosition: Driver\nPune')).toEqual([0, 3]);
  });

  it('only where there are two empty lines together, if nothing else says', () => {
    expect(starts('First tip\n\nMore of it\n\n\nSecond tip')).toEqual([0, 5]);
    expect(starts('Only one text\n\nwith a paragraph')).toEqual([0]);
    expect(starts('\n\n')).toEqual([]);
  });

  it('leaves out parts with no words', () => {
    expect(partsOf('Hiring A\n***\n😀😀', [0, 2])).toEqual([{ start: 0, text: 'Hiring A' }]);
    // Places staff could never choose
    expect(partsOf('Hiring A', [0, 99, -1])).toHaveLength(1);
  });
});

describe('a chat’s messages', () => {
  it('start ticked when they look like posts', () => {
    const job = 'Urgent hiring for Sales Executive in Noida, salary 20k to 25k, call 98765 43210';
    expect(looksLikePost(job)).toBe(true);
    expect(looksLikePost('Position: Sales\nLocation: Noida\nSalary: 20k to 25k')).toBe(true);
    for (const reply of ['Interested', 'Is this still open?', 'Please share the salary details']) {
      expect(looksLikePost(reply)).toBe(false);
    }
    const messages = [job, 'Ok', job, job].map((text) => ({ at: '2026-12-01T10:00', text }));
    // The newest, when there are more than a batch can have
    expect(suggestMessages(messages, 2)).toEqual([2, 3]);
  });
});

describe('a sheet’s columns', () => {
  it('are matched by the headings people use', () => {
    const { header, columns } = suggestColumns({
      rows: [
        [
          'Company Name',
          'Job Title',
          'Location',
          'CTC',
          'Exp',
          'No. of Vacancies',
          'HR Name',
          'Contact No',
          'S.No',
        ],
        ['ABC', 'Sales', 'Noida', '3 LPA', '2', '5', 'Ravi', '9876543210', '1'],
      ],
    });
    expect(header).toBe(0);
    expect(columns).toEqual([
      'company',
      'title',
      'places',
      'pay',
      'experience',
      'openings',
      'contactName',
      'phone',
      null,
    ]);
  });

  it('are found below a title, and each is used once', () => {
    const { header, columns } = suggestColumns({
      rows: [
        ['Requirements for December', '', ''],
        ['Role', 'Position', 'Skills'],
        ['Sales', 'Executive', 'Hindi'],
      ],
    });
    expect(header).toBe(1);
    expect(columns).toEqual(['title', null, 'skills']);
  });

  it('can be one message in each row, with no headings', () => {
    expect(
      suggestColumns({ rows: [['Hiring Sales in Noida, call 98765 43210'], ['Hiring Drivers']] })
    ).toEqual({ header: -1, columns: ['message'], posts: 'AUTO' });
  });

  it('read “Title” as a role in a sheet about jobs, and a headline in any other', () => {
    expect(matchHeadings(['Title', 'Location'])).toEqual(['title', 'places']);
    expect(matchHeadings(['Title', 'Text'])).toEqual(['headline', 'text']);
  });

  it('remember what staff chose, only where it’s different, and only headings', async () => {
    await rememberColumns(
      ['Job Title', 'Boss', 'Remark', '98765 43210'],
      ['title', 'contactName', null, 'phone']
    );
    const saved = await rememberedColumns();
    expect([...saved]).toEqual([
      ['boss', 'contactName'],
      ['remark', null],
    ]);
    expect(matchHeadings(['Boss', 'Remark'], saved)).toEqual(['contactName', null]);

    // Back to the usual: there's nothing to remember
    await rememberColumns(['Remark'], ['text']);
    expect([...(await rememberedColumns()).keys()]).toEqual(['boss']);
    await db.prisma.systemConfig.update({
      where: { key: COLUMN_MEMORY_KEY },
      data: { value: ['broken', ['boss', 'not-a-column']] },
    });
    expect((await rememberedColumns()).size).toBe(0);
  });

  it('are each in one group, and their own names are matched to them', () => {
    expect(COLUMN_GROUPS.flatMap((group) => group.columns)).toEqual([...COLUMN_KEYS]);
    COLUMN_KEYS.forEach((key) => expect(matchHeadings([columnOf(key).name])).toEqual([key]));
    expect(ROLE_COLUMNS.has('title') && ROLE_COLUMNS.has('benefits')).toBe(true);
    expect(ROLE_COLUMNS.has('company') || ROLE_COLUMNS.has('phone')).toBe(false);
    // The last column of the failed rows isn't one
    expect(matchHeadings([PROBLEM_COLUMN])).toEqual([null]);
    expect([0, 25, 26, 701].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'ZZ']);
  });
});

describe('rows as posts', () => {
  it('each row is a role, with its company and contact', () => {
    const { table, setup, posts } = sheet([
      ['Company', 'Role', 'Location', 'Salary', 'Phone', 'WhatsApp'],
      ['ABC Foods', 'Sales Executive', 'Noida', '20k to 25k', '98765 43210', 'Same'],
      ['XYZ', 'Driver', 'Pune', '15000', '90000 11111', ''],
    ]);
    expect(countRows(table, setup)).toBe(2);
    expect(posts.map((p) => p.ref)).toEqual(['Row 2', 'Row 3']);
    const [sales] = posts;
    expect(sales.content).toMatchObject({
      type: 'REQUIREMENT',
      requirement: {
        companyName: 'ABC Foods',
        roles: [{ title: 'Sales Executive', places: ['Noida'], payMin: 20000, payMax: 25000 }],
      },
    });
    expect(sales.content.contacts).toEqual([
      expect.objectContaining({ phone: '98765 43210', whatsapp: '98765 43210' }),
    ]);
    expect(sales.notes).toEqual([]);
  });

  it('rows with the same group are one requirement, with their contacts once', () => {
    const { table, setup, posts } = sheet([
      ['Group', 'Company', 'Role', 'Phone'],
      ['A', 'ABC', 'Sales', '98765 43210'],
      ['', 'XYZ', 'Driver', '90000 11111'],
      ['a', '', 'HR', '+91 98765 43210'],
    ]);
    expect(countRows(table, setup)).toBe(2);
    expect(posts.map((p) => p.ref)).toEqual(['Rows 2 and 4', 'Row 3']);
    expect(posts[0].content.requirement?.roles.map((r) => r.title)).toEqual(['Sales', 'HR']);
    expect(posts[0].content.requirement?.companyName).toBe('ABC');
    expect(posts[0].content.contacts).toHaveLength(1);
  });

  it('more roles than a post can have are several, each with only its own rows', () => {
    const roles = Array.from({ length: 25 }, (_, i) => [
      'A',
      i === 0 ? 'ABC' : '',
      `Role ${i + 1}`,
    ]);
    const { posts } = sheet([['Group', 'Company', 'Role'], ...roles]);
    expect(posts).toHaveLength(2);
    expect(posts[1].ref).toContain('part 2 of 2');
    expect(posts.map((p) => p.original.length)).toEqual([20, 5]);
    // So the failed rows don't repeat roles that were posted, and keep the company
    expect(posts[1].original[0]).toEqual({ group: 'A', company: 'ABC', title: 'Role 21' });
    expect(posts[1].original[1]).toEqual({ group: 'A', title: 'Role 22' });
  });

  it('a whole message fills in what the row doesn’t say', () => {
    const { posts } = sheet([
      ['Message', 'Company'],
      ['Hiring Sales Executive\nLocation: Noida\nCall 98765 43210', 'ABC Foods'],
    ]);
    expect(posts[0].content.requirement).toMatchObject({
      companyName: 'ABC Foods',
      roles: [{ title: 'Sales Executive', places: ['Noida'] }],
    });
    expect(posts[0].content.contacts[0].phone).toBe('+919876543210');
  });

  it('can be social posts, by the row or for the whole sheet', () => {
    const rows = [
      ['Type', 'Text', 'Role'],
      ['Social', 'Carry your resume', ''],
      ['Requirement', '', 'Sales'],
      ['Perhaps', 'Hello', ''],
    ];
    const { posts } = sheet(rows);
    expect(posts.map((p) => p.content.type)).toEqual(['SOCIAL', 'REQUIREMENT', 'SOCIAL']);
    expect(posts[2].notes.join()).toContain('“Perhaps” isn’t a type of post');
    // Their own columns are kept in the text
    const all = sheet(
      [
        ['Text', 'Role'],
        ['Hello', 'Sales'],
      ],
      { posts: 'SOCIAL' }
    ).posts;
    expect(all[0].content).toMatchObject({ type: 'SOCIAL', requirement: null });
    expect(all[0].content.body).toContain('Role: Sales');
  });

  it('lose nothing: what can’t be read goes in the text, and staff are told', () => {
    const { posts } = sheet([
      ['Role', 'Salary', 'Vacancies', 'Phone', 'Walk-in date'],
      ['Sales', 'As per interview', 'many', '98765', 'soon'],
    ]);
    const text = posts[0].content.body;
    expect(text).toContain('Vacancies: many');
    expect(text).toContain('Walk-in date: soon');
    expect(posts[0].notes.join()).toContain('“many” (Vacancies) couldn’t be read');
    // A number that's too short stays with the contact, where staff can fix it
    expect(posts[0].content.contacts).toEqual([expect.objectContaining({ phone: '98765' })]);
    expect(posts[0].content.requirement?.roles[0]).toMatchObject({ payNegotiable: true });
  });

  it('use the batch’s pictures, by name with or without its ending', () => {
    const { posts } = sheet([
      ['Text', 'Pictures'],
      ['One', 'Poster.JPG'],
      ['Two', 'poster'],
      ['Three', 'missing.png'],
    ]);
    expect(posts.slice(0, 2).map((p) => p.content.media.map((m) => m.id))).toEqual([
      [uuid(1)],
      [uuid(1)],
    ]);
    expect(posts[2].errors).toEqual([expect.objectContaining({ code: 'PICTURE_MISSING' })]);
  });

  it('are from a saved publisher when they name one, and never us by name', () => {
    const { posts } = sheet([
      ['Text', 'Publisher'],
      ['One', 'ravi KUMAR'],
      ['Two', 'hire adda'],
    ]);
    expect(posts[0].content.publisher).toEqual({
      name: 'Ravi Kumar',
      line: 'HR, ABC Foods',
      kind: 'PERSON',
    });
    expect(posts[1].content.publisher).toBeNull();
  });

  it('say what was wrong with them in the file', () => {
    const rows = [['Text'], ['Hello']];
    const { posts } = sheet(rows, { header: 0, columns: ['text'] }, [
      { row: 2, message: 'Cell B2 has an Excel error, so it was left out.' },
    ]);
    expect(posts[0].notes).toEqual(['Cell B2 has an Excel error, so it was left out.']);
  });

  it('read days and times as Excel and people write them', () => {
    expect(daysIn('2026-12-03', now)).toEqual(['2026-12-03']);
    expect(daysIn('2026-12-03 to 2026-12-05', now)).toEqual(['2026-12-03', '2026-12-05']);
    expect(daysIn('3rd Dec', now)).toEqual(['2026-12-03']);
    expect(timesIn('10 am to 4 pm', now)).toEqual(['10:00', '16:00']);
    expect(rowsRef([12])).toBe('Row 12');
    expect(rowsRef([12, 13, 14])).toBe('Rows 12 to 14');
    expect(rowsRef([2, 5, 9])).toBe('Rows 2, 5 and 9');
  });
});

describe('a text as a post', () => {
  it('is a requirement when it names a role, unless staff say otherwise', () => {
    const job = 'Hiring Sales Executive\nLocation: Noida';
    expect(textDraft('', job, 'AUTO', ctx).content.type).toBe('REQUIREMENT');
    expect(textDraft('', job, 'SOCIAL', ctx).content.type).toBe('SOCIAL');
    expect(textDraft('', 'Carry your resume', 'AUTO', ctx).content.type).toBe('SOCIAL');
    expect(textDraft('', 'Carry your resume', 'REQUIREMENT', ctx).content.type).toBe('REQUIREMENT');
  });

  it('can’t be posted when it’s too long to be one', () => {
    const { errors, original } = textDraft('', 'Long text. '.repeat(3_000), 'AUTO', ctx);
    expect(errors).toEqual([expect.objectContaining({ code: 'TEXT_TOO_LONG' })]);
    // All of it can still be downloaded
    expect(original[0].message?.length).toBeGreaterThan(20_000);
  });
});

describe('what each post starts as', () => {
  const error = (code: string) => ({ code, field: 'body', message: 'Why' }) as any;
  const none = { posts: [], items: [] };

  it('goes by its problems first, then its repeats', () => {
    expect(statusFor([], none)).toBe('READY');
    expect(statusFor([error('NO_ROLES')], { posts: [uuid(1)], items: [] })).toBe('NEEDS_FIX');
    expect(statusFor([error('NO_ROLES'), error('ASKS_FOR_MONEY')], none)).toBe('BLOCKED');
    expect(statusFor([error('BLOCKED_CONTACT')], none)).toBe('BLOCKED');
    expect(statusFor([], { posts: [uuid(1)], items: [] })).toBe('DUPLICATE');
    expect(statusFor([], { posts: [], items: [3] })).toBe('DUPLICATE');
  });

  it('is ticked unless it may be a repeat, or isn’t allowed', () => {
    expect((['READY', 'NEEDS_FIX', 'DUPLICATE', 'BLOCKED'] as const).map(startsTicked)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it('is compared with those before it: the same contact and role, or the same words', () => {
    const { posts } = sheet([
      ['Role', 'Location', 'Phone', 'Text'],
      ['Sales', 'Noida', '98765 43210', ''],
      ['Sales', 'Noida', '+91 98765 43210', ''],
      ['Driver', 'Noida', '98765 43210', ''],
      ['Sales', 'Pune', '98765 43210', ''],
    ]);
    const repeats = new Repeats();
    const found = posts.map((post, i) => repeats.add(i + 1, post.content));
    expect(found).toEqual([[], [1], [], []]);

    const words =
      'Carry two printed copies of your resume and reach the venue twenty minutes early.';
    const [a] = sheet([['Text'], [words]]).posts;
    expect(repeatKeys(a.content)).toHaveLength(1);
    expect(repeats.add(5, a.content)).toEqual([]);
    expect(repeats.add(6, a.content)).toEqual([5]);
  });
});

describe('the rows to fix', () => {
  it('have only the columns they use, and what went wrong last', () => {
    const sheetRows = failedSheet([
      { cells: { title: 'Sales', phone: '98' }, problem: '“98” isn’t a complete number.' },
      { cells: { message: 'Hello' }, problem: 'Add a role.' },
    ]);
    expect(sheetRows).toEqual([
      ['Whole message', 'Role', 'Phone', PROBLEM_COLUMN],
      ['', 'Sales', '98', '“98” isn’t a complete number.'],
      ['Hello', '', '', 'Add a role.'],
    ]);
    // Added again, every column is matched by itself
    const { columns } = suggestColumns({ rows: sheetRows });
    expect(columns).toEqual(['message', 'title', 'phone', null]);
  });
});
