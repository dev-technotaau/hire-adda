/**
 * The Resume Watermark Toolkit's downloads (found 21 Dec 2026 in the storage
 * smoke checks): its résumés, single and zipped, went out with no
 * Cache-Control, unlike every other file the API sends. They now go out under
 * the one rule for files (utils/send-document.ts): a download, nosniff, never
 * cached, sandboxed.
 */
const getOffPlatformResume = jest.fn();
const resolveOffPlatformBulk = jest.fn();
const resolveOnPlatformResume = jest.fn();

jest.mock('../../services/resume-toolkit.service', () => ({
  getOffPlatformResume: (...a: unknown[]) => getOffPlatformResume(...a),
  resolveOffPlatformBulk: (...a: unknown[]) => resolveOffPlatformBulk(...a),
  resolveOnPlatformResume: (...a: unknown[]) => resolveOnPlatformResume(...a),
  resolveOnPlatformBulk: jest.fn(),
}));
jest.mock('../../services/resume-watermark.service', () => ({
  getWatermarkConfig: jest.fn(),
  setWatermarkConfig: jest.fn(),
  fetchResumeBuffer: jest.fn().mockResolvedValue(Buffer.from('%PDF-source')),
  watermarkResume: jest.fn().mockResolvedValue({
    buffer: Buffer.from('%PDF-watermarked'),
    mimeType: 'application/pdf',
    extension: 'pdf',
  }),
  makeWatermarkedEntry: jest.fn().mockResolvedValue({ name: 'a.pdf', buffer: Buffer.from('x') }),
  buildZip: jest.fn().mockResolvedValue(Buffer.from('PK-zip')),
  WATERMARK_POSITIONS: ['center'],
}));
jest.mock('../../services/storage.service', () => ({
  getObjectStream: jest.fn(),
  StorageFileMissingError: class extends Error {},
}));

import type { NextFunction, Request, Response } from 'express';
import {
  bulkDownloadOffPlatform,
  downloadOffPlatformResume,
  downloadOnPlatform,
} from '../super-admin-resume-watermark.controller';

function fakeResponse() {
  const headers: Record<string, string> = {};
  const res = {
    headers,
    statusCode: 0,
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return res;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    end(body: unknown) {
      res.body = body;
      return res;
    },
  };
  return res;
}

async function call(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
  req: Partial<Request>
) {
  const res = fakeResponse();
  const next = jest.fn();
  await handler(
    { query: {}, body: {}, params: {}, ...req } as Request,
    res as unknown as Response,
    next
  );
  expect(next).not.toHaveBeenCalled();
  return res;
}

function expectTheFileRule(headers: Record<string, string>, type: string) {
  expect(headers['content-type']).toBe(type);
  expect(headers['content-disposition']).toMatch(/^attachment; filename="/);
  expect(headers['cache-control']).toBe('private, no-store');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['content-security-policy']).toContain('sandbox');
}

beforeEach(() => jest.clearAllMocks());

describe('the Resume Watermark Toolkit sends every download under the one rule for files', () => {
  it('an off-platform résumé', async () => {
    getOffPlatformResume.mockResolvedValue({
      url: 'https://assets.example.test/off-platform-resumes/a.pdf',
      mimeType: 'application/pdf',
      originalName: 'cv.pdf',
      candidate: { name: 'Asha Verma' },
    });
    const res = await call(downloadOffPlatformResume, { params: { id: 'c1', resumeId: 'r1' } });

    expect(res.statusCode).toBe(200);
    expectTheFileRule(res.headers, 'application/pdf');
    expect(res.headers['content-disposition']).toContain('filename="Asha Verma.pdf"');
    expect(res.headers['content-length']).toBe(String(Buffer.from('%PDF-watermarked').length));
    expect(res.body).toEqual(Buffer.from('%PDF-watermarked'));
  });

  it('a name in another script keeps its real name, with a safe ASCII fallback', async () => {
    getOffPlatformResume.mockResolvedValue({
      url: 'https://assets.example.test/off-platform-resumes/b.pdf',
      mimeType: 'application/pdf',
      originalName: 'cv.pdf',
      candidate: { name: 'आशा "A"\r\nX' },
    });
    const res = await call(downloadOffPlatformResume, { params: { id: 'c1', resumeId: 'r2' } });

    const cd = res.headers['content-disposition'];
    expect(cd).not.toMatch(/[\r\n]/);
    expect(cd).toContain(`filename*=UTF-8''${encodeURIComponent('आशा "A"\r\nX.pdf')}`);
    expect(cd).toMatch(/^attachment; filename="[\x20-\x7E]*"; filename\*=/);
  });

  it('a zip of several', async () => {
    resolveOffPlatformBulk.mockResolvedValue([
      { url: 'u1', mimeType: 'application/pdf', originalName: 'a.pdf', label: 'A' },
    ]);
    const res = await call(bulkDownloadOffPlatform, { body: { ids: ['c1'] } });

    expect(res.statusCode).toBe(200);
    expectTheFileRule(res.headers, 'application/zip');
    expect(res.headers['content-disposition']).toContain('filename="watermarked-resumes.zip"');
  });

  it("an on-platform candidate's résumé", async () => {
    resolveOnPlatformResume.mockResolvedValue({
      url: 'https://assets.example.test/resumes/c.pdf',
      mimeType: 'application/pdf',
      originalName: 'cv.pdf',
      label: 'Candidate',
    });
    const res = await call(downloadOnPlatform, { params: { id: 'u1' } });

    expectTheFileRule(res.headers, 'application/pdf');
  });
});
