/**
 * Private files sent by the API from the website's own origin
 * (docs/r2-storage/PLAN.md §2.5): only PDFs, raster images and plain text are
 * shown in place, everything else downloads, nothing is sniffed or cached,
 * and anything but a PDF shown in place gets a sandboxing policy.
 */
import { Readable, Writable } from 'stream';

const getObjectStream = jest.fn();

jest.mock('../../services/storage.service', () => {
  class StorageFileMissingError extends Error {
    constructor(readonly key: string) {
      super('missing');
    }
  }
  return {
    getObjectStream: (...args: unknown[]) => getObjectStream(...args),
    StorageFileMissingError,
  };
});

import type { Response } from 'express';
import { StorageFileMissingError } from '../../services/storage.service';
import { sendDocument, sendStoredFile, setFileHeaders } from '../send-document';

/** Enough of an Express response to send a file to */
class FakeResponse extends Writable {
  headers: Record<string, string> = { 'content-security-policy': "default-src 'self'" };
  statusCode = 0;
  body: Buffer[] = [];
  headersSent = false;
  setHeader(name: string, value: string) {
    this.headers[name.toLowerCase()] = value;
    return this;
  }
  removeHeader(name: string) {
    delete this.headers[name.toLowerCase()];
  }
  status(code: number) {
    this.statusCode = code;
    return this;
  }
  override end(chunk?: unknown) {
    if (Buffer.isBuffer(chunk)) this.body.push(chunk);
    return super.end();
  }
  override _write(chunk: Buffer, _enc: BufferEncoding, done: () => void) {
    this.headersSent = true;
    this.body.push(chunk);
    done();
  }
}

const headersFor = (mimeType: string, disposition: 'inline' | 'attachment' = 'inline') => {
  const res = new FakeResponse();
  setFileHeaders(res as unknown as Response, { fileName: 'file', mimeType }, disposition);
  return res.headers;
};

beforeEach(() => jest.clearAllMocks());

describe('setFileHeaders', () => {
  it('shows a PDF in place, keeping the API’s own policy (a sandbox stops the PDF viewer)', () => {
    const h = headersFor('application/pdf');
    expect(h['content-disposition']).toMatch(/^inline;/);
    expect(h['content-security-policy']).toBe("default-src 'self'");
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['cache-control']).toBe('private, no-store');
  });

  it('shows raster images and text in place, sandboxed', () => {
    for (const type of [
      'image/png',
      'image/jpeg',
      'image/webp',
      'text/plain; charset=utf-8',
      'video/mp4',
    ]) {
      const h = headersFor(type);
      expect(h['content-disposition']).toMatch(/^inline;/);
      expect(h['content-security-policy']).toContain('sandbox');
    }
  });

  it('never shows a type that can run script: it downloads, sandboxed', () => {
    for (const type of ['text/html', 'image/svg+xml', 'application/xhtml+xml', 'application/xml']) {
      const h = headersFor(type);
      expect(h['content-disposition']).toMatch(/^attachment;/);
      expect(h['content-security-policy']).toContain('sandbox');
    }
  });

  it('downloads Office files and anything unknown', () => {
    expect(headersFor('application/msword')['content-disposition']).toMatch(/^attachment;/);
    expect(headersFor('application/octet-stream')['content-disposition']).toMatch(/^attachment;/);
  });

  it('downloads even a PDF when asked to, sandboxed', () => {
    const h = headersFor('application/pdf', 'attachment');
    expect(h['content-disposition']).toMatch(/^attachment;/);
    expect(h['content-security-policy']).toContain('sandbox');
  });

  it('keeps the real name in filename* and an ASCII one in filename', () => {
    const res = new FakeResponse();
    setFileHeaders(
      res as unknown as Response,
      { fileName: 'Résumé "final".pdf', mimeType: 'application/pdf' },
      'attachment'
    );
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="R_sum_ final.pdf"; filename*=UTF-8''R%C3%A9sum%C3%A9%20%22final%22.pdf`
    );
  });
});

describe('sendDocument', () => {
  it('sends the bytes with their length', () => {
    const res = new FakeResponse();
    sendDocument(res as unknown as Response, {
      buffer: Buffer.from('%PDF'),
      fileName: 'a.pdf',
      mimeType: 'application/pdf',
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-length']).toBe('4');
    expect(Buffer.concat(res.body)).toEqual(Buffer.from('%PDF'));
  });
});

describe('sendStoredFile', () => {
  it('streams the file with its headers', async () => {
    getObjectStream.mockResolvedValue({
      body: Readable.from([Buffer.from('%PDF-1.7')]),
      contentLength: 8,
      contentType: 'application/pdf',
      status: 200,
    });
    const res = new FakeResponse();
    await sendStoredFile(res as unknown as Response, {
      key: 'invoices/pdf/a.pdf',
      fileName: 'INV-1.pdf',
    });
    expect(getObjectStream).toHaveBeenCalledWith('invoices/pdf/a.pdf');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-length']).toBe('8');
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^inline; filename="INV-1.pdf"/);
    expect(Buffer.concat(res.body)).toEqual(Buffer.from('%PDF-1.7'));
  });

  it('sends the type it was given over the one stored', async () => {
    getObjectStream.mockResolvedValue({
      body: Readable.from([Buffer.from('<svg/>')]),
      contentType: 'application/pdf',
      status: 200,
    });
    const res = new FakeResponse();
    await sendStoredFile(res as unknown as Response, {
      key: 'email-inbound/x.svg',
      fileName: 'x.svg',
      mimeType: 'image/svg+xml',
    });
    expect(res.headers['content-type']).toBe('image/svg+xml');
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
  });

  it('lets the storage stream go when the request was answered meanwhile', async () => {
    const body = Readable.from([Buffer.from('%PDF')]);
    const destroy = jest.spyOn(body, 'destroy');
    getObjectStream.mockResolvedValue({ body, contentType: 'application/pdf', status: 200 });
    const res = new FakeResponse();
    res.headersSent = true;
    await sendStoredFile(res as unknown as Response, {
      key: 'invoices/pdf/a.pdf',
      fileName: 'a.pdf',
    });
    expect(destroy).toHaveBeenCalled();
    expect(res.body).toEqual([]);
  });

  it('answers 404 for a file no longer in storage', async () => {
    getObjectStream.mockRejectedValue(new StorageFileMissingError('resumes/gone.pdf'));
    await expect(
      sendStoredFile(new FakeResponse() as unknown as Response, {
        key: 'resumes/gone.pdf',
        fileName: 'a.pdf',
      })
    ).rejects.toMatchObject({ statusCode: 404, code: 'FILE_MISSING' });
  });

  it('passes any other storage failure on', async () => {
    getObjectStream.mockRejectedValue(new Error('Failed to stream file from storage'));
    await expect(
      sendStoredFile(new FakeResponse() as unknown as Response, {
        key: 'resumes/a.pdf',
        fileName: 'a.pdf',
      })
    ).rejects.toThrow('Failed to stream file from storage');
  });
});
