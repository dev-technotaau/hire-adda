/**
 * What Bulk Post reads from each kind of file (PLAN.md 6.7): its text, rows
 * and messages, what's wrong with it, and what it must never keep.
 */
jest.mock('../../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));
jest.mock('../../../config/redis', () => ({ __esModule: true, redis: { status: 'end' } }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../../config/env', () => ({
  env: { NODE_ENV: 'test', JWT_SECRET: 'a-test-secret-that-is-long-enough-to-use' },
}));
jest.mock('../../../services/storage.service', () => ({ getFileUrl: (key: string) => key }));
jest.mock('../../../services/audit.service', () => ({ AuditService: { log: jest.fn() } }));

import { Workbook } from 'exceljs';
import { assertOpens, decodeText } from '../bytes';
import { isChat, readChat } from '../chat-export';
import { sampleFile, sampleRows } from '../downloads';
import type { DraftContext } from '../drafts';
import { linesOf, pagesText } from '../pdf';
import { fileType, readDocument, readText } from '../read-document';
import { draftsFrom, suggestSetup, type Source } from '../setup';
import { IMPORT_LIMITS, type ReadSource } from '../sources';
import { cellText, readDelimited, readJson } from '../tables';
import { htmlText, markdownText } from '../to-text';

const bytes = (text: string) => Buffer.from(text, 'utf8');
const now = new Date('2026-12-01T10:00:00+05:30');

describe('what a file is', () => {
  it('goes by its name, and says how to save the kinds it can’t read', () => {
    expect(fileType('Jobs.XLSX')).toBe('.xlsx');
    expect(fileType('notes.markdown')).toBe('.md');
    expect(() => fileType('old.xls')).toThrow('Excel Workbook (.xlsx)');
    expect(() => fileType('old.doc')).toThrow('Word Document (.docx)');
    expect(() => fileType('photo.png')).toThrow('can’t be read');
    expect(() => fileType('no-ending')).toThrow('can’t be read');
  });

  it('must be what its name says', async () => {
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
    await expect(readDocument('jobs.csv', zip)).rejects.toThrow('isn’t what its name says');
    await expect(readDocument('jobs.xlsx', bytes('a,b'))).rejects.toThrow('isn’t really an Excel');
    await expect(readDocument('jobs.docx', bytes('hello'))).rejects.toThrow('isn’t really a Word');
    await expect(readDocument('jobs.pdf', bytes('hello'))).rejects.toThrow('isn’t really a PDF');
  });

  it('can’t be empty, too big, or have a password', async () => {
    await expect(readDocument('a.txt', Buffer.alloc(0))).rejects.toThrow('empty');
    await expect(
      readDocument('a.txt', Buffer.alloc(IMPORT_LIMITS.fileBytes + 1, 'a'))
    ).rejects.toThrow('up to 10 MB');
    const locked = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1]);
    await expect(readDocument('a.xlsx', locked)).rejects.toThrow('password');
  });

  it('is never opened when it would open into something huge', async () => {
    const { file } = await sampleFile('xlsx', now);
    expect(() => assertOpens(file)).not.toThrow();
    // Say that its first part opens into 4 GB
    const entry = file.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    file.writeUInt32LE(0xfffffff0, entry + 24);
    expect(() => assertOpens(file)).toThrow('too large once it’s opened');
    await expect(readDocument('a.xlsx', file)).rejects.toThrow('too large once it’s opened');
    expect(() => assertOpens(Buffer.from('PK'))).toThrow('damaged');
  });
});

describe('text', () => {
  it('is read in the encodings people save', () => {
    const hindi = 'नोएडा में भर्ती';
    expect(decodeText(bytes(hindi))).toBe(hindi);
    expect(decodeText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes(hindi)]))).toBe(hindi);
    const utf16 = Buffer.from(hindi, 'utf16le');
    expect(decodeText(Buffer.concat([Buffer.from([0xff, 0xfe]), utf16]))).toBe(hindi);
    expect(decodeText(Buffer.from('Sales, Noida', 'utf16le'))).toBe('Sales, Noida');
    expect(decodeText(Buffer.from([0x43, 0x61, 0x66, 0xe9]))).toBe('Café');
    expect(decodeText(bytes('a\r\nb\rc'))).toBe('a\nb\nc');
  });

  it('isn’t a program or picture with a text file’s name', () => {
    expect(() => decodeText(Buffer.from([0x41, 0x00, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47]))).toThrow(
      'isn’t a text file'
    );
  });

  it('must have words, and can’t be too long', () => {
    expect(() => readText('a', { text: '--- ***', headings: [] })).toThrow('no text');
    const long = 'a'.repeat(IMPORT_LIMITS.text + 1);
    expect(() => readText('a', { text: long, headings: [] })).toThrow('5,00,000 characters');
  });
});

describe('sheets', () => {
  it('keeps commas, quotes and new lines inside quotes', () => {
    const { rows, numbers, problems } = readDelimited(
      'Role,Details\nSales,"Noida, ""field"" work\nFull time"\n\nDriver,Pune\n'
    );
    expect(rows).toEqual([
      ['Role', 'Details'],
      ['Sales', 'Noida, "field" work\nFull time'],
      ['Driver', 'Pune'],
    ]);
    // Rows are counted as records, and the empty one still counts
    expect(numbers).toEqual([1, 2, 4]);
    expect(problems).toEqual([]);
  });

  it('works out what separates the cells, or goes by the file', () => {
    expect(readDelimited('a;b;c\n1;2;3').rows[1]).toEqual(['1', '2', '3']);
    expect(readDelimited('a\tb\n1, 2\t3').rows[1]).toEqual(['1, 2', '3']);
    expect(readDelimited('sep=|\na|b\n1|2').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('reads on after a quote that’s never closed, and says which row it’s in', () => {
    const { rows, problems } = readDelimited('Role,Place\n"Sales,Noida\nDriver,Pune');
    expect(rows).toHaveLength(3);
    expect(rows[2]).toEqual(['Driver', 'Pune']);
    expect(problems).toEqual([expect.objectContaining({ row: 2 })]);
    expect(problems[0].message).toContain('never closed');
  });

  it('turns every kind of Excel value into text', () => {
    expect(cellText(919876543210)).toBe('919876543210');
    expect(cellText(0.1 + 0.2)).toBe('0.3');
    expect(cellText(true)).toBe('Yes');
    expect(cellText(new Date('2026-12-05T00:00:00Z'))).toBe('2026-12-05');
    expect(cellText(new Date('2026-12-05T14:30:00Z'))).toBe('2026-12-05 14:30');
    expect(cellText(new Date('1899-12-30T10:00:00Z'))).toBe('10:00');
    expect(cellText({ formula: 'A1+1', result: 5 })).toBe('5');
    expect(cellText({ richText: [{ text: 'Field ' }, { text: 'Sales' }] })).toBe('Field Sales');
    expect(cellText({ text: 'Write to us', hyperlink: 'mailto:hr@example.com' })).toBe(
      'Write to us'
    );
    expect(cellText({ text: 'hr@example.com', hyperlink: 'mailto:hr@example.com' })).toBe(
      'hr@example.com'
    );
    expect(cellText({ error: '#REF!' })).toBeNull();
    expect(cellText(undefined)).toBe('');
  });

  it('reads each sheet of a workbook, with its broken cells', async () => {
    const book = new Workbook();
    const jobs = book.addWorksheet('Jobs');
    jobs.addRow(['Role', 'Place']);
    jobs.addRow(['Sales', 'Noida']);
    jobs.addRow([{ error: '#N/A' }, 'Pune']);
    jobs.addRow(['Driver', null]);
    jobs.mergeCells('B3:B4');
    book.addWorksheet('Empty');
    const hidden = book.addWorksheet('Old');
    hidden.addRow(['Secret']);
    hidden.state = 'hidden';
    const more = book.addWorksheet('More');
    more.addRow(['Role']);
    const { sources } = await readDocument('list.xlsx', Buffer.from(await book.xlsx.writeBuffer()));
    expect(sources.map((s) => s.name)).toEqual(['list.xlsx: Jobs', 'list.xlsx: More']);
    const [first] = sources;
    if (first.kind !== 'TABLE') throw new Error('Not a sheet');
    // A value for several rows is each of theirs
    expect(first.rows).toEqual([
      ['Role', 'Place'],
      ['Sales', 'Noida'],
      ['', 'Pune'],
      ['Driver', 'Pune'],
    ]);
    expect(first.problems).toEqual([expect.objectContaining({ row: 3 })]);
  });

  it('refuses more rows or columns than it can check', () => {
    const rows = Array.from({ length: IMPORT_LIMITS.rows + 1 }, (_, i) => `Role ${i},Noida`);
    expect(() => readDelimited(rows.join('\n'))).toThrow('5,001 rows');
    const wide = Array.from({ length: IMPORT_LIMITS.columns + 1 }, (_, i) => `c${i}`).join(',');
    expect(() => readDelimited(wide)).toThrow('101 columns');
  });

  it('reads JSON: each post is a row, and each of its roles one of its own', () => {
    const { rows } = readJson(
      JSON.stringify({
        version: 2,
        posts: [
          {
            companyName: 'ABC Foods',
            contact: { phone: 9876543210 },
            roles: [{ jobTitle: 'Sales' }, { jobTitle: 'Driver' }],
          },
          { companyName: 'XYZ', skills: ['Hindi', 'Excel'] },
        ],
      })
    );
    expect(rows).toEqual([
      ['company Name', 'contact phone', 'group', 'job Title', 'skills'],
      ['ABC Foods', '9876543210', '1', 'Sales', ''],
      ['ABC Foods', '9876543210', '1', 'Driver', ''],
      ['XYZ', '', '', '', 'Hindi, Excel'],
    ]);
    expect(() => readJson('{ not json')).toThrow('has a mistake in it');
    expect(() => readJson('{"a":1}')).toThrow('no list of posts');
  });
});

describe('documents', () => {
  it('keeps a web page’s text and headings, never its scripts', async () => {
    const { text, headings } = await htmlText(
      '<html><head><style>p{}</style></head><body><script>alert(1)</script>' +
        '<h1>Sales Executive</h1><p>Noida<br>20k</p><ul><li>PF</li><li>ESI</li></ul>' +
        '<h1>Driver</h1><p>Pune</p></body></html>'
    );
    expect(text).not.toMatch(/alert|p\{\}/);
    const lines = text.split('\n');
    expect(headings.map((at) => lines[at])).toEqual([
      expect.stringContaining('Sales Executive'),
      expect.stringContaining('Driver'),
    ]);
    expect(text).toContain('Noida\n20k');
    expect(text).toMatch(/PF[\s\S]*ESI/);
    // Only one is a title, so no posts start there
    expect((await htmlText('<h1>Jobs</h1><p>Sales</p>')).headings).toEqual([]);
  });

  it('reads Markdown’s headings and lists', () => {
    const { text, headings } = markdownText('# Sales\n\n- Noida\n- 20k\n\n# Driver\n\nPune');
    const lines = text.split('\n');
    expect(headings.map((at) => lines[at])).toEqual([
      expect.stringContaining('Sales'),
      expect.stringContaining('Driver'),
    ]);
    expect(text).not.toContain('#');
  });

  it('puts a PDF’s pieces back into lines, wherever the next one starts', () => {
    const piece = (str: string, y: number, hasEOL = false) => ({
      str,
      hasEOL,
      height: 12,
      transform: [1, 0, 0, 1, 0, y],
    });
    const lines = linesOf([
      piece('Sales ', 700),
      piece('Executive', 700, true),
      // No line end: only its place says it's a new line
      piece('Noida', 680),
      piece('20k', 660),
    ]);
    expect(lines.map((line) => line.text)).toEqual(['Sales Executive', 'Noida', '20k']);
    expect(pagesText([lines]).text.split('\n')[0]).toContain('Sales Executive');
  });
});

describe('a WhatsApp chat', () => {
  const android = [
    '01/12/2026, 10:15 am - Messages and calls are end-to-end encrypted. Only people in this chat can read them.',
    '01/12/2026, 10:16 am - Priya HR: *Urgent hiring*',
    'Sales Executive, Noida',
    'Call 98765 43210',
    '01/12/2026, 10:20 am - +91 90000 11111: Interested',
    '01/12/2026, 10:21 am - Ravi Kumar: <Media omitted>',
    '13/12/2026, 9:05 pm - Priya HR: Driver in Pune <This message was edited>',
    '13/12/2026, 9:06 pm - Priya HR: This message was deleted',
    '13/12/2026, 9:07 pm - Amit changed the group name from "A: B" to "C"',
  ].join('\n');

  it('becomes separate messages, without anyone’s name or number', () => {
    expect(isChat(android)).toBe(true);
    const { messages, more } = readChat(android);
    expect(messages).toEqual([
      {
        at: '2026-12-01T10:16',
        text: '*Urgent hiring*\nSales Executive, Noida\nCall 98765 43210',
      },
      { at: '2026-12-01T10:20', text: 'Interested' },
      { at: '2026-12-13T21:05', text: 'Driver in Pune' },
    ]);
    expect(more).toBe(0);
    const kept = JSON.stringify(messages);
    expect(kept).not.toMatch(/Priya|Ravi|Amit|90000/);
  });

  it('is read from an iPhone and from WhatsApp Web too', () => {
    const iphone = readChat(
      '[12/31/26, 10:15:32 PM] Priya: Sales in Noida\n[12/31/26, 10:16:00 PM] Ravi: Driver in Pune'
    );
    expect(iphone.messages[0]).toEqual({ at: '2026-12-31T22:15', text: 'Sales in Noida' });
    const web = readChat(
      '[10:15 AM, 1/12/2026] Priya: Sales in Noida\n[10:16 AM, 1/12/2026] Ravi: Driver in Pune'
    );
    expect(web.messages[1]).toEqual({ at: '2026-12-01T10:16', text: 'Driver in Pune' });
  });

  it('is found in pasted text, and an ordinary message isn’t one', () => {
    const [source] = readText('Pasted', { text: android, headings: [] }).sources;
    expect(source.kind).toBe('CHAT');
    const message = 'Hiring Sales Executive\nInterview: 01/12/2026, 10:15 am - Noida';
    expect(isChat(message)).toBe(false);
  });
});

// The first file of each kind also loads what reads it
jest.setTimeout(60_000);

describe('the sample files', () => {
  const ctx: DraftContext = {
    now,
    skills: null,
    labels: ['Urgent', 'Walk-in'],
    publisher: 'Hire Adda',
    publishers: new Map(),
    pictures: new Map(),
  };
  const postsFrom = (read: ReadSource) => {
    const { kind, name, ...data } = read;
    const setup = suggestSetup({ kind, data } as Pick<Source, 'kind' | 'data'>, new Map());
    const source = { id: '1', name, position: 100, kind, data, setup } as unknown as Source;
    return [...draftsFrom(source, ctx)].flat();
  };

  it.each(['xlsx', 'csv'])('%s: two roles in one requirement, and a social post', async (type) => {
    const { file, name } = await sampleFile(type, now);
    const { sources } = await readDocument(name, file);
    const posts = postsFrom(sources[0]);
    expect(posts.map((p) => p.content.type)).toEqual(['REQUIREMENT', 'SOCIAL']);
    expect(posts.flatMap((p) => [...p.notes, ...p.errors])).toEqual([]);
    const [job] = posts;
    expect(job.content.requirement?.roles.map((r) => r.title)).toEqual([
      'Field Sales Executive',
      'Area Sales Manager',
    ]);
    expect(job.content.requirement?.companyName).toBe('ABC Foods');
    expect(job.content.contacts[0]).toMatchObject({
      name: 'Ravi Kumar',
      whatsapp: '98765 43210',
      email: 'hr@example.com',
    });
  });

  it.each(['docx', 'txt', 'md'])('%s: two requirements and a social post', async (type) => {
    const { file, name } = await sampleFile(type, now);
    const { sources } = await readDocument(name, file);
    const posts = postsFrom(sources[0]);
    expect(posts.map((p) => p.content.type)).toEqual(['REQUIREMENT', 'REQUIREMENT', 'SOCIAL']);
    const [sales, walkIn] = posts.map((p) => p.content);
    expect(sales.contacts).toEqual([
      expect.objectContaining({ name: 'Ravi Kumar', title: 'HR Manager' }),
    ]);
    expect(walkIn.requirement?.walkIn).toMatchObject({
      on: true,
      from: '2026-12-15',
      timeFrom: '10:00',
    });
    // Everything in them has a field
    expect([sales.body, walkIn.body]).toEqual(['', '']);
  });

  it('have a heading for each value, and nothing Excel would run', () => {
    const [headings, ...rows] = sampleRows();
    rows.forEach((row) => expect(row).toHaveLength(headings.length));
    rows.flat().forEach((cell) => expect(cell).not.toMatch(/^[=+\-@]/));
  });
});
