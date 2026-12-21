/**
 * Private files fetched through the API (docs/r2-storage/PLAN.md, 21 Dec 2026):
 * a file keeps the name the API sent, and only a type that can't act as a page
 * is ever shown in place (a `blob:` address runs with this site's origin).
 */
import { blobFromResponse, canShowInPlace, fileNameOf } from '../open-document';

describe('fileNameOf', () => {
  it('reads the UTF-8 name first', () => {
    expect(
      fileNameOf(`attachment; filename="r_sum_.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf`),
    ).toBe('résumé.pdf');
  });

  it('reads a plain name, quoted or not', () => {
    expect(fileNameOf('inline; filename="INV-2026-0001.pdf"')).toBe('INV-2026-0001.pdf');
    expect(fileNameOf('attachment; filename=export.zip')).toBe('export.zip');
  });

  it('falls back to the plain name when the UTF-8 one is malformed', () => {
    expect(fileNameOf(`attachment; filename="a.pdf"; filename*=UTF-8''%E0%A4%A`)).toBe('a.pdf');
  });

  it('is null without a name', () => {
    expect(fileNameOf('inline')).toBeNull();
  });
});

describe('canShowInPlace', () => {
  it('shows PDFs, raster images and plain text', () => {
    for (const type of [
      'application/pdf',
      'image/png',
      'image/jpeg',
      'text/plain; charset=utf-8',
      'video/mp4',
    ]) {
      expect(canShowInPlace(new Blob(['x'], { type }))).toBe(true);
    }
  });

  it('never shows a type that can run script or isn’t a document', () => {
    for (const type of [
      'text/html',
      'image/svg+xml',
      'application/xhtml+xml',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/octet-stream',
      '',
    ]) {
      expect(canShowInPlace(new Blob(['x'], { type }))).toBe(false);
    }
  });
});

describe('blobFromResponse', () => {
  it('keeps the name the API sent with the file', async () => {
    const file = await blobFromResponse({
      status: 200,
      data: new Blob(['%PDF'], { type: 'application/pdf' }),
      headers: { 'content-disposition': 'inline; filename="INV-1.pdf"' },
    });
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe('INV-1.pdf');
    expect(file.type).toBe('application/pdf');
  });

  it('is the plain blob when no name was sent', async () => {
    const blob = new Blob(['x'], { type: 'text/plain' });
    await expect(blobFromResponse({ status: 200, data: blob, headers: {} })).resolves.toBe(blob);
  });

  it('turns an error answer into its message', async () => {
    // A browser Blob's text() (jsdom's Blob has none)
    const body = {
      text: async () => JSON.stringify({ error: { message: 'This file is no longer available.' } }),
    };
    await expect(blobFromResponse({ status: 404, data: body })).rejects.toMatchObject({
      message: 'This file is no longer available.',
      statusCode: 404,
    });
  });
});
