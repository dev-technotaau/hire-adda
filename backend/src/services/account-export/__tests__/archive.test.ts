/**
 * The ZIP "Download my data" gives (services/account-export/archive.ts and
 * readable.ts, 23 Dec 2026).
 */
class StorageFileMissingError extends Error {}
const collectAccountData = jest.fn();
const accountFiles = jest.fn();
const downloadFileFromR2 = jest.fn();
const fetchResumeBuffer = jest.fn();
const readablePdf = jest.fn();

jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../storage.service', () => ({
  StorageFileMissingError,
  // Ours are kept under our own address; anything else is from before that
  extractR2KeyFromUrl: (url: string) => (url.startsWith('https://old.example/') ? null : url),
  downloadFileFromR2: (...a: unknown[]) => downloadFileFromR2(...a),
}));
jest.mock('../../resume-watermark.service', () => ({
  fetchResumeBuffer: (...a: unknown[]) => fetchResumeBuffer(...a),
  // The entries themselves, for the tests to read
  buildZip: (entries: unknown) => entries,
}));
jest.mock('../collect', () => ({
  collectAccountData: (...a: unknown[]) => collectAccountData(...a),
  accountFiles: (...a: unknown[]) => accountFiles(...a),
}));
jest.mock('../readable', () => ({
  ...jest.requireActual('../readable'),
  readablePdf: (...a: unknown[]) => readablePdf(...a),
}));

import { buildAccountArchive } from '../archive';
import { labelOf, readableHtml } from '../readable';

const PDF = Buffer.from('%PDF-1.7 …');
type Entry = { name: string; buffer: Buffer };
const make = async () => (await buildAccountArchive('user-1')) as unknown as Entry[];
const text = (entries: Entry[], name: string) =>
  entries.find((e) => e.name === name)?.buffer.toString('utf8') ?? '';

beforeEach(() => {
  jest.clearAllMocks();
  collectAccountData.mockResolvedValue({
    exportedAt: '2026-12-23T06:30:00.000Z',
    account: { email: 'priya@example.com', createdAt: new Date('2026-01-02T00:00:00Z') },
  });
  accountFiles.mockResolvedValue([]);
  readablePdf.mockResolvedValue(PDF);
  downloadFileFromR2.mockResolvedValue(PDF);
  fetchResumeBuffer.mockResolvedValue(PDF);
});

describe('the ZIP', () => {
  it('has a note, the data, the same to read, and their files', async () => {
    accountFiles.mockResolvedValue([
      { name: 'resumes/Priya CV.pdf', url: 'https://files.example/now.pdf' },
      { name: 'support/photo.png', key: 'tickets/photo.png' },
    ]);
    const entries = await make();
    expect(entries.map((e) => e.name)).toEqual([
      'READ ME.txt',
      'your-data.json',
      'your-data.pdf',
      'files/resumes/Priya CV.pdf',
      'files/support/photo.png',
    ]);
    expect(JSON.parse(text(entries, 'your-data.json')).account).toEqual({
      email: 'priya@example.com',
      createdAt: '2026-01-02T00:00:00.000Z',
    });
  });

  it('gives a file names every computer can save', async () => {
    accountFiles.mockResolvedValue([
      { name: 'invoices/HA/2026-27/00012.pdf', key: 'a' },
      { name: 'resumes/Sent 2026-06-01 for C++ / C# "Lead": Pune', url: 'b' },
      { name: '../../escape/../x.pdf', key: 'c' },
    ]);
    const names = (await make()).slice(3).map((e) => e.name);
    expect(names[0]).toBe('files/invoices/HA-2026-27-00012.pdf');
    // Its first bytes say it is a PDF: a name without one gets it
    expect(names[1]).toMatch(/^files\/resumes\/[^/\\:*?"<>|]+\.pdf$/);
    for (const name of names) expect(name.split('/')).toHaveLength(3);
  });

  it('isn’t misled by a job title with a dot in it', async () => {
    accountFiles.mockResolvedValue([
      { name: 'resumes/Sent 2026-12-10 for Sr. Developer', url: 'a' },
      { name: 'resumes/Sent 2026-11-02 for Node.js Developer', url: 'b' },
    ]);
    expect((await make()).slice(3).map((e) => e.name)).toEqual([
      'files/resumes/Sent 2026-12-10 for Sr. Developer.pdf',
      'files/resumes/Sent 2026-11-02 for Node.js Developer.pdf',
    ]);
  });

  it('goes on without an old resume kept elsewhere that can’t be read', async () => {
    accountFiles.mockResolvedValue([
      { name: 'resumes/2019.pdf', url: 'https://old.example/2019.pdf' },
      { name: 'resumes/Now.pdf', url: 'now' },
    ]);
    fetchResumeBuffer.mockImplementation(async (url: string) => {
      if (url.startsWith('https://old.example/')) throw new Error('401');
      return PDF;
    });
    const entries = await make();
    expect(entries.map((e) => e.name)).toContain('files/resumes/Now.pdf');
    expect(text(entries, 'READ ME.txt')).toContain('2019.pdf (could not be read)');
  });

  it('says which files it could not put in, instead of failing', async () => {
    accountFiles.mockResolvedValue([
      { name: 'resumes/Old.pdf', url: 'gone' },
      { name: 'resumes/Huge.pdf', url: 'huge' },
      { name: 'resumes/Fine.pdf', url: 'fine' },
    ]);
    fetchResumeBuffer.mockImplementation(async (url: string) => {
      if (url === 'gone') throw new StorageFileMissingError('gone');
      return url === 'huge' ? Buffer.alloc(26 * 1024 * 1024) : PDF;
    });
    const entries = await make();
    expect(entries.map((e) => e.name)).toContain('files/resumes/Fine.pdf');
    const note = text(entries, 'READ ME.txt');
    expect(note).toContain('Old.pdf (no longer stored)');
    expect(note).toContain('Huge.pdf (too large: download it from the site)');
  });

  it('fails, to be tried again, when storage can’t be read', async () => {
    accountFiles.mockResolvedValue([{ name: 'resumes/Now.pdf', url: 'now' }]);
    fetchResumeBuffer.mockRejectedValue(new Error('storage is down'));
    await expect(make()).rejects.toThrow('storage is down');
  });

  it('gives a page to read when the PDF can’t be drawn', async () => {
    readablePdf.mockRejectedValue(new Error('no browser'));
    const entries = await make();
    expect(entries.map((e) => e.name)).toContain('your-data.html');
    expect(text(entries, 'READ ME.txt')).toContain('open it in your browser');
  });
});

describe('the copy to read', () => {
  it('puts nothing a person typed into the page as code', () => {
    const html = readableHtml({
      exportedAt: '2026-12-23T06:30:00.000Z',
      candidateProfile: { headline: '<script>alert(1)</script>', '<b>key</b>': 'x' },
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>key</b>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('reads codes, dates and field names as words, and leaves empty parts out', () => {
    const html = readableHtml({
      exportedAt: '2026-12-23T06:30:00.000Z',
      savedJobs: [],
      account: { isEmailVerified: true, availability: 'NOT_DISCLOSED', avatar: null },
    });
    expect(html).toContain('Email verified');
    expect(html).toContain('Not disclosed');
    expect(html).not.toContain('Saved jobs');
    expect(html).not.toContain('Avatar');
    expect(labelOf('panNumber')).toBe('PAN');
    expect(labelOf('preferredWorkMode')).toBe('Preferred work mode');
  });

  it('shows a long list’s newest rows and says how many there are', () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ path: `/p${i}`, device: 'mobile' }));
    const html = readableHtml({ exportedAt: '2026-12-23T06:30:00.000Z', pagesVisited: rows });
    expect(html).toContain('/p199');
    expect(html).not.toContain('/p200<');
    expect(html).toContain('The newest 200 of 250');
  });
});
