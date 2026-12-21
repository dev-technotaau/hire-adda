/**
 * The staff mailbox's attachments (found 21 Dec 2026): the sender chooses a
 * received file's type, and the API used to send it in place as that type
 * when asked, so an HTML attachment opened through the website ran as a page
 * on hireadda.in. Now only a PDF, an image, text or video is shown in place;
 * anything else downloads, sandboxed (utils/send-document.ts).
 */
const getAttachment = jest.fn();

jest.mock('../../services/email-account.service', () => ({
  getAccountRow: jest.fn().mockResolvedValue({ id: 'acc-1' }),
}));
jest.mock('../../services/email-image.service', () => ({ fetchEmailImage: jest.fn() }));
jest.mock('../../services/email-mailbox.service', () => ({
  getAttachment: (...args: unknown[]) => getAttachment(...args),
}));
jest.mock('../../services/storage.service', () => ({
  putBufferToR2: jest.fn(),
  getObjectStream: jest.fn(),
  StorageFileMissingError: class extends Error {},
}));

import type { NextFunction, Request, Response } from 'express';
import { getAttachment as handler } from '../email-mailbox.controller';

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
    removeHeader(name: string) {
      delete headers[name.toLowerCase()];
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

async function open(file: { filename: string; mime: string }, inline: boolean) {
  getAttachment.mockResolvedValue({ ...file, content: Buffer.from('<html>x</html>') });
  const res = fakeResponse();
  const next = jest.fn();
  const req = {
    user: { id: 'staff-1' },
    params: { id: 'acc-1' },
    query: { folder: 'INBOX', uid: '7', index: '0', ...(inline ? { inline: 'true' } : {}) },
  } as unknown as Request;
  await handler(req, res as unknown as Response, next as unknown as NextFunction);
  expect(next).not.toHaveBeenCalled();
  return res;
}

describe('a staff mailbox attachment', () => {
  it('never shows an HTML file in place, even when asked: it downloads, sandboxed', async () => {
    const res = await open({ filename: 'invoice.html', mime: 'text/html' }, true);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/html');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="invoice.html"/);
    expect(res.headers['content-security-policy']).toContain('sandbox');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('nor an SVG image', async () => {
    const res = await open({ filename: 'logo.svg', mime: 'image/svg+xml' }, true);
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
  });

  it('shows a PDF in place when asked', async () => {
    const res = await open({ filename: 'offer.pdf', mime: 'application/pdf' }, true);
    expect(res.headers['content-disposition']).toMatch(/^inline;/);
  });

  it('keeps a non-ASCII name', async () => {
    const res = await open({ filename: 'résumé.pdf', mime: 'application/pdf' }, false);
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="r_sum_.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf`
    );
  });
});
