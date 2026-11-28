/**
 * CVs that leave Hire Adda say where they came from (26 Nov 2026,
 * services/cv-trace.service): the reference, the footer's wording, the
 * footer drawn into PDFs and written into Word files' own footers, files
 * that can't take it sent as they are, and the CV links that lead to it.
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({
  env: {
    JWT_SECRET: 'test-secret-for-cv-links',
    FRONTEND_URL: 'https://hireadda.in',
    EMAIL_TRACKING_BASE_URL: 'https://api.hireadda.in',
  },
}));
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));

import zlib from 'zlib';
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream, StandardFonts } from 'pdf-lib';
import {
  footerText,
  newReference,
  normalizeReference,
  pdfSafe,
  stampCv,
  stampDocx,
  stampPdf,
} from '../cv-trace.service';
import { readZip, writeZip } from '../../utils/zip';
import { cvLink, readCvToken } from '../webhooks/links';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const at = new Date('2026-11-26T06:00:00Z');

describe('the reference', () => {
  it('reads back without mistakes: HA-XXXX-XXXX in letters that look like no other', () => {
    for (let i = 0; i < 200; i++) {
      const ref = newReference();
      expect(ref).toMatch(/^HA-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
      expect(normalizeReference(ref)).toBe(ref);
    }
  });

  it('takes a reference as people type it', () => {
    expect(normalizeReference('ha 7f3k 2q9m')).toBe('HA-7F3K-2Q9M');
    expect(normalizeReference('7F3K2Q9M')).toBe('HA-7F3K-2Q9M');
    // O read as 0, I and L as 1
    expect(normalizeReference('HA-7F3K-2QOL')).toBe('HA-7F3K-2Q01');
    expect(normalizeReference('HA-123')).toBeNull();
    expect(normalizeReference('anything else at all')).toBeNull();
  });
});

describe('the footer', () => {
  it('names the company, the day in India and the reference', () => {
    expect(footerText('Acme Pvt Ltd', at, 'HA-7F3K-2Q9M')).toBe(
      'Downloaded via Hire Adda by Acme Pvt Ltd · 26 Nov 2026 · Ref HA-7F3K-2Q9M'
    );
    expect(footerText(null, at, 'HA-7F3K-2Q9M')).toBe(
      'Downloaded via Hire Adda · 26 Nov 2026 · Ref HA-7F3K-2Q9M'
    );
  });

  it('keeps to what a PDF’s standard font can draw', () => {
    expect(pdfSafe('Downloaded via Hire Adda by Rao’s “Café” — ₹ Labs · 26 Nov 2026')).toBe(
      'Downloaded via Hire Adda by Rao\'s "Café" - Rs Labs · 26 Nov 2026'
    );
    // A name in another script: the line still names the date and the reference
    expect(pdfSafe(footerText('हायर अड्डा', at, 'HA-7F3K-2Q9M'))).toBe(
      'Downloaded via Hire Adda · 26 Nov 2026 · Ref HA-7F3K-2Q9M'
    );
  });
});

/** Every page's content streams, decoded, as text */
async function pageTexts(pdf: Buffer): Promise<string[]> {
  const doc = await PDFDocument.load(pdf);
  return doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const streams =
      contents instanceof PDFArray
        ? contents.asArray().map((ref) => doc.context.lookup(ref))
        : [contents];
    return streams
      .filter((s): s is PDFRawStream => s instanceof PDFRawStream)
      .map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1'))
      .join('\n');
  });
}

const hex = (text: string) => Buffer.from(text, 'latin1').toString('hex').toUpperCase();

describe('a PDF', () => {
  it('gets the line at the foot of every page', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < 3; i++)
      {doc.addPage([595, 842]).drawText(`Page ${i + 1}`, { x: 50, y: 700, font });}
    const original = Buffer.from(await doc.save());
    const text = footerText('Acme Pvt Ltd', at, 'HA-7F3K-2Q9M');
    const stamped = await stampPdf(original, text);
    expect(stamped).not.toBeNull();
    const texts = await pageTexts(stamped!);
    expect(texts).toHaveLength(3);
    for (const t of texts) expect(t.toUpperCase()).toContain(hex('Ref HA-7F3K-2Q9M'));
  });

  it('is sent as it was when it can’t be read', async () => {
    expect(await stampPdf(Buffer.from('%PDF-1.7 not really a pdf'), 'x')).toBeNull();
    const out = await stampCv(Buffer.from('%PDF-1.7 not really a pdf'), 'x');
    expect(out).toMatchObject({ stamped: false, mimeType: 'application/pdf' });
  });
});

/** A small .docx as Word writes one: its document, relationships and types */
function docx(parts: { body?: string; rels?: string; extra?: Array<[string, string]> } = {}) {
  const files: Array<[string, string]> = [
    [
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ],
    [
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ],
    [
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${
        parts.body ??
        '<w:p><w:r><w:t>Priya Sharma</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>'
      }</w:body></w:document>`,
    ],
    [
      'word/_rels/document.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${parts.rels ?? ''}</Relationships>`,
    ],
    ...(parts.extra ?? []),
  ];
  return writeZip(files.map(([name, text]) => ({ name, data: Buffer.from(text, 'utf8') })));
}

const part = (zip: Buffer, name: string) =>
  readZip(zip)
    ?.find((e) => e.name === name)
    ?.data.toString('utf8');

describe('a Word file', () => {
  const line = footerText('Acme Pvt Ltd', at, 'HA-7F3K-2Q9M');

  it('gets a footer of ours when it has none, every part wired in', () => {
    const out = stampDocx(docx(), line)!;
    expect(out).not.toBeNull();
    expect(part(out, 'word/footerHireAdda1.xml')).toContain('Ref HA-7F3K-2Q9M');
    expect(part(out, 'word/document.xml')).toContain(
      '<w:sectPr><w:footerReference w:type="default" r:id="rIdHireAdda1"/><w:pgSz'
    );
    expect(part(out, 'word/_rels/document.xml.rels')).toContain(
      'Id="rIdHireAdda1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footerHireAdda1.xml"'
    );
    expect(part(out, '[Content_Types].xml')).toContain('PartName="/word/footerHireAdda1.xml"');
    // The candidate's own text is untouched, and the file still reads
    expect(part(out, 'word/document.xml')).toContain('<w:t>Priya Sharma</w:t>');
    expect(readZip(out)?.length).toBe(5);
  });

  it('adds the line to its own footers, a first-page one included', () => {
    const out = stampDocx(
      docx({
        body: '<w:p><w:r><w:t>CV</w:t></w:r></w:p><w:sectPr><w:footerReference w:type="default" r:id="rId9"/><w:titlePg/></w:sectPr>',
        rels: `<Relationship Id="rId9" Type="${R}/footer" Target="footer1.xml"/>`,
        extra: [
          [
            'word/footer1.xml',
            `<w:ftr xmlns:w="${W}" xmlns:r="${R}"><w:p><w:r><w:t>Page 1</w:t></w:r></w:p></w:ftr>`,
          ],
        ],
      }),
      line
    )!;
    expect(part(out, 'word/footer1.xml')).toMatch(/Page 1<\/w:t>.*Ref HA-7F3K-2Q9M.*<\/w:ftr>$/s);
    // The first page shows a first-page footer: ours, since it had none
    expect(part(out, 'word/document.xml')).toContain(
      '<w:footerReference w:type="first" r:id="rIdHireAdda1"/>'
    );
    expect(part(out, 'word/footerHireAdda1.xml')).toContain('Ref HA-7F3K-2Q9M');
  });

  it('escapes the company’s name', () => {
    const out = stampDocx(docx(), footerText('R&D <Labs>', at, 'HA-7F3K-2Q9M'))!;
    expect(part(out, 'word/footerHireAdda1.xml')).toContain('R&amp;D &lt;Labs&gt;');
  });

  it('is left as it was when it isn’t a Word document', async () => {
    const zip = writeZip([{ name: 'notes.txt', data: Buffer.from('hi') }]);
    expect(stampDocx(zip, line)).toBeNull();
    expect(await stampCv(zip, line)).toMatchObject({ stamped: false });
    // An old .doc (OLE) can't take a footer
    const ole = Buffer.from('d0cf11e0a1b11ae1' + '00'.repeat(64), 'hex');
    expect(await stampCv(ole, line)).toMatchObject({
      stamped: false,
      mimeType: 'application/msword',
    });
  });
});

describe('the ZIP reader and writer', () => {
  it('round-trips names (UTF-8 too) and contents', () => {
    const entries = [
      { name: 'a.txt', data: Buffer.from('hello') },
      { name: 'प्रिया/cv.xml', data: Buffer.from('<x/>'.repeat(1000)) },
    ];
    const back = readZip(writeZip(entries));
    expect(back?.map((e) => [e.name, e.data.toString()])).toEqual(
      entries.map((e) => [e.name, e.data.toString()])
    );
  });

  it('reads stored entries and refuses what it can’t read', () => {
    const z = writeZip([{ name: 'x', data: Buffer.from('abc') }]);
    expect(readZip(Buffer.from('not a zip'))).toBeNull();
    expect(readZip(z.subarray(0, z.length - 30))).toBeNull();
    expect(zlib.inflateRawSync(zlib.deflateRawSync(Buffer.from('abc'))).toString()).toBe('abc');
  });
});

describe('CV links', () => {
  it('say which kind of download they are, older ones counting as webhook links', () => {
    const api = cvLink('app-1', 'co-1', new Date(), { ttlSeconds: 300, source: 'api' });
    const token = api.url.split('/integrations/cv/')[1];
    expect(readCvToken(token)).toEqual({
      applicationId: 'app-1',
      companyId: 'co-1',
      source: 'api',
    });
    expect(new Date(api.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(300_000);

    const hook = cvLink('app-2', 'co-1');
    expect(readCvToken(hook.url.split('/integrations/cv/')[1])).toEqual({
      applicationId: 'app-2',
      companyId: 'co-1',
      source: 'link',
    });
  });

  it('expire, and refuse a token that was changed', () => {
    const old = cvLink('app-1', 'co-1', new Date(Date.now() - 400_000), { ttlSeconds: 300 });
    expect(readCvToken(old.url.split('/integrations/cv/')[1])).toBe('expired');
    const good = cvLink('app-1', 'co-1').url.split('/integrations/cv/')[1];
    expect(readCvToken(`${good.slice(0, -2)}xx`)).toBeNull();
  });
});
