/**
 * CVs that leave Hire Adda say where they came from (26 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every CV an employer takes out (from the dashboard, the bulk export, the
 * API or a webhook's CV link) carries a quiet footer on every page:
 *
 *   Downloaded via Hire Adda by Acme Pvt Ltd · 26 Nov 2026 · Ref HA-7F3K-2Q9M
 *
 * and a CvDownload row under that reference. A CV found where it shouldn't
 * be names the company that took it out; the reference says who, when, and
 * through which application or channel (super-admin: Resume Watermark,
 * "Trace a CV"). It discourages passing CVs on; it can't stop it.
 *
 * How each kind of file gets its footer, nothing re-rendered:
 * - PDF: a line of small grey text at the foot of every page (pdf-lib).
 * - Word (.docx): a paragraph in the document's own footer, in every
 *   section (first-page and even-page footers too), so the file stays the
 *   candidate's document rather than a conversion.
 * - Anything else (an old .doc), or a file that can't be changed (an
 *   encrypted or damaged PDF): sent as it is, still recorded
 *   (stamped: false), so the reference trail is complete.
 * Cheap: no browser and no conversion; a few milliseconds a CV.
 *
 * Candidates' own downloads and staff's are not stamped (staff tools have
 * their own watermark: resume-watermark.service).
 */
import crypto from 'crypto';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import prisma from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { readZip, writeZip } from '../utils/zip';

export type CvChannel = 'dashboard' | 'bulk' | 'api' | 'link';

const MIME_PDF = 'application/pdf';
const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MIME_DOC = 'application/msword';

// ── The reference and the footer ────────────────────────────────────────

/** Crockford's base32: no I, L, O or U, so a reference reads back without mistakes */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** "HA-7F3K-2Q9M": 40 random bits, unique in the table. */
export function newReference(): string {
  const bytes = crypto.randomBytes(5);
  let bits = 0n;
  for (const b of bytes) bits = (bits << 8n) | BigInt(b);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out = ALPHABET[Number(bits & 31n)] + out;
    bits >>= 5n;
  }
  return `HA-${out.slice(0, 4)}-${out.slice(4)}`;
}

/** A reference as someone may type it: any case, spaces or no dashes. */
export function normalizeReference(input: string): string | null {
  const s = input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/^HA/, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (!/^[0-9A-HJKMNP-TV-Z]{8}$/.test(s)) return null;
  return `HA-${s.slice(0, 4)}-${s.slice(4)}`;
}

/** "26 Nov 2026", India time */
function dayInIndia(d: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

/** The footer line (Unicode; the PDF's own font takes the Latin part only: pdfSafe). */
export function footerText(company: string | null, at: Date, reference: string): string {
  const name = (company ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return [
    name ? `Downloaded via Hire Adda by ${name}` : 'Downloaded via Hire Adda',
    dayInIndia(at),
    `Ref ${reference}`,
  ].join(' · ');
}

/**
 * The text in what PDF's standard Helvetica can draw (Windows-1252): curly
 * quotes and dashes made plain, the rupee sign as "Rs", anything else
 * outside Latin-1 left out (a company name in another script then reads as
 * the reference alone, which still traces it).
 */
export function pdfSafe(text: string): string {
  const plain = text
    .replace(/[\u2018\u2019\u201a\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u20b9/g, 'Rs ')
    .replace(/[\u00a0\u2000-\u200b\u202f]/g, ' ');
  return [...plain]
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return (c >= 0x20 && c <= 0x7e) || (c >= 0xa1 && c <= 0xff);
    })
    .join('')
    .replace(/by\s+·/, '·')
    .replace(/\s+/g, ' ')
    .trim();
}

// ── Stamping ────────────────────────────────────────────────────────────

/** What kind of file it is, by its first bytes (the stored type can be wrong) */
function kindOf(buf: Buffer): 'pdf' | 'zip' | 'ole' | 'other' {
  if (buf.subarray(0, 1024).includes('%PDF-')) return 'pdf';
  if (buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50) return 'zip';
  if (buf.length > 8 && buf.readUInt32BE(0) === 0xd0cf11e0) return 'ole';
  return 'other';
}

/**
 * The PDF with the line at the foot of every page (centred, small, grey, 6
 * points above the page's visible bottom edge), or null when it can't be
 * changed (encrypted, damaged).
 */
export async function stampPdf(pdf: Buffer, text: string): Promise<Buffer | null> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(pdf, { updateMetadata: false });
  } catch {
    return null;
  }
  try {
    const line = pdfSafe(text);
    if (!line) return null;
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const page of doc.getPages()) {
      const box = page.getCropBox();
      let size = 6.5;
      let width = font.widthOfTextAtSize(line, size);
      // A narrow page: the line shrinks to fit (never below 5 points)
      if (width > box.width - 24) {
        size = Math.max(5, (size * (box.width - 24)) / width);
        width = font.widthOfTextAtSize(line, size);
      }
      page.drawText(line, {
        x: box.x + Math.max(12, (box.width - width) / 2),
        y: box.y + 6,
        size,
        font,
        color: rgb(0.42, 0.45, 0.5),
      });
    }
    return Buffer.from(await doc.save());
  } catch (err) {
    logger.warn('CV footer: PDF not stamped', { err: (err as Error).message });
    return null;
  }
}

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const FOOTER_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer';
const FOOTER_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml';

const xmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The footer's paragraph: centred, 6.5 points, grey Arial */
function footerParagraph(text: string): string {
  return (
    '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="0"/></w:pPr>' +
    '<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>' +
    '<w:color w:val="6B7280"/><w:sz w:val="13"/><w:szCs w:val="13"/></w:rPr>' +
    `<w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p>`
  );
}

/** An attribute's value from a start tag ('w:type' etc.) */
function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m?.[1];
}

/**
 * The .docx with the line in its footers, or null when its parts aren't as
 * Word writes them (then it goes out as it is).
 *
 * Each section shows its default footer, its first-page footer when it has
 * a different first page (w:titlePg), and its even-page footer when the
 * document has different odd and even pages: the line goes in each of
 * those footers, and a section without one of them gets a footer of ours.
 */
export function stampDocx(docx: Buffer, text: string): Buffer | null {
  const entries = readZip(docx);
  if (!entries) return null;
  const byName = new Map(entries.map((e) => [e.name, e]));
  const read = (name: string) => byName.get(name)?.data.toString('utf8');
  let doc = read('word/document.xml');
  let rels = read('word/_rels/document.xml.rels');
  let types = read('[Content_Types].xml');
  if (!doc || !rels || !types) return null;
  // Word's usual prefixes, or nothing is touched
  if (!doc.includes(`xmlns:w="${W_NS}"`)) return null;
  if (!doc.includes(`xmlns:r="${R_NS}"`)) {
    doc = doc.replace(/<w:document\b/, `<w:document xmlns:r="${R_NS}"`);
  }
  const settings = read('word/settings.xml') ?? '';
  const evenAndOdd = /<w:evenAndOddHeaders\b(?![^>]*w:val="(?:0|false|off)")[^>]*\/?>/.test(
    settings
  );

  // Footer parts by relationship id
  const targets = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*\/?>/g)) {
    const tag = m[0];
    if (attr(tag, 'Type') !== FOOTER_TYPE) continue;
    const id = attr(tag, 'Id');
    const target = attr(tag, 'Target');
    if (!id || !target || /^[a-z]+:/i.test(target)) continue;
    const path = target.startsWith('/') ? target.slice(1) : `word/${target.replace(/^\.\//, '')}`;
    targets.set(id, path);
  }

  const paragraph = footerParagraph(text);
  const toAppend = new Set<string>();
  // Our footer's relationship id, once a section needs it
  const ours: { id: string | null } = { id: null };
  const relsText = rels;
  const ourRef = () => {
    if (!ours.id) {
      let n = 1;
      while (relsText.includes(`Id="rIdHireAdda${n}"`)) n++;
      ours.id = `rIdHireAdda${n}`;
    }
    return ours.id;
  };

  const sections = [...doc.matchAll(/<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g)];
  if (!sections.length) return null;
  const state = { failed: false };
  doc = doc.replace(/<w:sectPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:sectPr>)/g, (section) => {
    const refs = [...section.matchAll(/<w:footerReference\b[^>]*\/>/g)].map((m) => ({
      type: attr(m[0], 'w:type') ?? 'default',
      id: attr(m[0], 'r:id'),
    }));
    const titlePg = /<w:titlePg\b(?![^>]*w:val="(?:0|false|off)")[^>]*\/?>/.test(section);
    const needed = ['default', ...(titlePg ? ['first'] : []), ...(evenAndOdd ? ['even'] : [])];
    const added: string[] = [];
    for (const type of needed) {
      const ref = refs.find((r) => r.type === type);
      const path = ref?.id ? targets.get(ref.id) : undefined;
      if (ref && !path) {
        state.failed = true; // a footer we can't find
        continue;
      }
      if (path) toAppend.add(path);
      else added.push(`<w:footerReference w:type="${type}" r:id="${ourRef()}"/>`);
    }
    if (!added.length) return section;
    // Header and footer references come first in a section's properties
    return section.endsWith('/>')
      ? section.replace(/\s*\/>$/, `>${added.join('')}</w:sectPr>`)
      : section.replace(/^<w:sectPr\b[^>]*>/, (open) => open + added.join(''));
  });
  if (state.failed) return null;

  for (const path of toAppend) {
    const footer = read(path);
    if (!footer || !footer.includes('</w:ftr>') || !footer.includes(`xmlns:w="${W_NS}"`)) {
      return null;
    }
    byName.set(path, {
      name: path,
      data: Buffer.from(footer.replace(/<\/w:ftr>\s*$/, `${paragraph}</w:ftr>`), 'utf8'),
    });
  }

  let newPart: { name: string; data: Buffer } | null = null;
  const ourId = ours.id;
  if (ourId) {
    let n = 1;
    while (byName.has(`word/footerHireAdda${n}.xml`)) n++;
    const name = `word/footerHireAdda${n}.xml`;
    newPart = {
      name,
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr xmlns:w="${W_NS}" xmlns:r="${R_NS}">${paragraph}</w:ftr>`,
        'utf8'
      ),
    };
    rels = rels.replace(
      /<\/Relationships>\s*$/,
      `<Relationship Id="${ourId}" Type="${FOOTER_TYPE}" Target="footerHireAdda${n}.xml"/></Relationships>`
    );
    if (!types.includes(`PartName="/${name}"`)) {
      types = types.replace(
        /<\/Types>\s*$/,
        `<Override PartName="/${name}" ContentType="${FOOTER_CONTENT_TYPE}"/></Types>`
      );
    }
  }

  byName.set('word/document.xml', { name: 'word/document.xml', data: Buffer.from(doc, 'utf8') });
  byName.set('word/_rels/document.xml.rels', {
    name: 'word/_rels/document.xml.rels',
    data: Buffer.from(rels, 'utf8'),
  });
  byName.set('[Content_Types].xml', {
    name: '[Content_Types].xml',
    data: Buffer.from(types, 'utf8'),
  });
  const out = entries.map((e) => byName.get(e.name)!);
  if (newPart) out.push(newPart);
  const zipped = writeZip(out);
  // Never send a file we can't read back
  return readZip(zipped) ? zipped : null;
}

/** The file with the footer when it can take one (PDF, .docx), else as it was. */
export async function stampCv(
  buffer: Buffer,
  text: string
): Promise<{ buffer: Buffer; mimeType: string | null; stamped: boolean }> {
  const kind = kindOf(buffer);
  if (kind === 'pdf') {
    const out = await stampPdf(buffer, text);
    return { buffer: out ?? buffer, mimeType: MIME_PDF, stamped: Boolean(out) };
  }
  if (kind === 'zip') {
    const out = stampDocx(buffer, text);
    return { buffer: out ?? buffer, mimeType: MIME_DOCX, stamped: Boolean(out) };
  }
  return { buffer, mimeType: kind === 'ole' ? MIME_DOC : null, stamped: false };
}

// ── A CV handed to an employer ──────────────────────────────────────────

export interface CvHandout {
  /** The stored file's URL (CandidateProfile.resume, JobApplication.resumeSnapshot) */
  url: string;
  /** The company taking it out, and who (a team member, or the owner for API and links) */
  company: { id: string; name: string } | null;
  userId: string | null;
  candidateUserId: string;
  /** For the file's name: "Priya Sharma" */
  candidateName: string;
  /** The name it was uploaded with, for its extension */
  originalName?: string | null;
  applicationId?: string | null;
  channel: CvChannel;
}

/** "Priya_Sharma_CV.pdf" */
function fileNameFor(candidateName: string, mimeType: string, originalName?: string | null) {
  const base =
    candidateName
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 60) || 'Candidate';
  const ext =
    mimeType === MIME_PDF
      ? '.pdf'
      : mimeType === MIME_DOCX
        ? '.docx'
        : mimeType === MIME_DOC
          ? '.doc'
          : (/\.[a-z0-9]{2,5}$/i.exec(originalName ?? '')?.[0]?.toLowerCase() ?? '');
  return `${base}_CV${ext}`;
}

/** A stored resume's file. 404 RESUME_FILE_MISSING when it is gone. */
export async function readResume(url: string, applicationId?: string | null): Promise<Buffer> {
  const { fetchResumeBuffer } = await import('./resume-watermark.service');
  const { StorageFileMissingError, extractR2KeyFromUrl } = await import('./storage.service');
  // Only our storage, or Cloudinary for resumes from before it: the server
  // fetches this address, so never one from anywhere else (only our uploads
  // set it, and this keeps it that way)
  if (!extractR2KeyFromUrl(url)) {
    let host = '';
    try {
      const u = new URL(url);
      host = u.protocol === 'https:' ? u.hostname : '';
    } catch {
      host = '';
    }
    if (!/(^|\.)cloudinary\.com$/.test(host)) {
      throw new AppError('This resume can’t be downloaded.', 404, 'RESUME_FILE_MISSING');
    }
  }
  try {
    return await fetchResumeBuffer(url);
  } catch (err) {
    if (err instanceof StorageFileMissingError) {
      throw new AppError(
        applicationId
          ? 'The resume sent with this application is no longer available.'
          : "This candidate's resume is no longer available: they may have replaced it.",
        404,
        'RESUME_FILE_MISSING'
      );
    }
    throw err;
  }
}

/**
 * The CV an employer takes out: fetched, stamped and recorded under a new
 * reference. 404 when the file is gone; the record is written before the
 * file goes out, so every reference on a CV can be traced.
 */
export async function handOutCv(h: CvHandout): Promise<{
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  reference: string;
  stamped: boolean;
}> {
  return stampAndRecord(await readResume(h.url, h.applicationId), h);
}

/** The same for a file already in hand (the bulk export reads its own). */
export async function stampAndRecord(
  original: Buffer,
  h: Omit<CvHandout, 'url'>
): Promise<{
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  reference: string;
  stamped: boolean;
}> {
  const reference = newReference();
  const now = new Date();
  const stamped = await stampCv(original, footerText(h.company?.name ?? null, now, reference));
  await prisma.cvDownload.create({
    data: {
      reference,
      companyId: h.company?.id ?? null,
      userId: h.userId,
      candidateUserId: h.candidateUserId,
      applicationId: h.applicationId ?? null,
      channel: h.channel,
      stamped: stamped.stamped,
      createdAt: now,
    },
  });
  // Reading the resume sent with an application is looking at it
  if (h.company && h.applicationId) {
    const { markApplicationsSeen } = await import('./application-seen');
    await markApplicationsSeen(h.company.id, { applicationId: h.applicationId });
  }
  const mimeType = stamped.mimeType ?? 'application/octet-stream';
  return {
    buffer: stamped.buffer,
    fileName: fileNameFor(h.candidateName, mimeType, h.originalName),
    mimeType,
    reference,
    stamped: stamped.stamped,
  };
}

/** The company an employer works in, as the footer names it. */
export async function companyOf(userId: string): Promise<{ id: string; name: string } | null> {
  const { findAccessibleCompany } = await import('./employer-context.service');
  const company = await findAccessibleCompany(userId, { id: true, companyName: true });
  return company ? { id: company.id, name: company.companyName } : null;
}

/** Super-admin: whose download a reference is (Resume Watermark → Trace a CV). */
export async function traceReference(input: string) {
  const reference = normalizeReference(input);
  if (!reference) {
    throw new AppError(
      'That isn’t a CV reference (it looks like HA-7F3K-2Q9M)',
      400,
      'BAD_REFERENCE'
    );
  }
  const row = await prisma.cvDownload.findUnique({
    where: { reference },
    include: {
      company: { select: { id: true, companyName: true, slug: true } },
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
      candidate: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          candidateProfile: { select: { id: true } },
        },
      },
    },
  });
  if (!row) throw new AppError('No CV was downloaded with that reference', 404, 'NOT_FOUND');
  const application = row.applicationId
    ? await prisma.jobApplication.findUnique({
        where: { id: row.applicationId },
        select: { id: true, job: { select: { id: true, title: true } } },
      })
    : null;
  const name = (p: { firstName: string | null; lastName: string | null } | null) =>
    p ? [p.firstName, p.lastName].filter(Boolean).join(' ') || null : null;
  return {
    reference: row.reference,
    at: row.createdAt,
    channel: row.channel,
    stamped: row.stamped,
    company: row.company
      ? { id: row.company.id, name: row.company.companyName, slug: row.company.slug }
      : null,
    downloadedBy: row.user
      ? { id: row.user.id, name: name(row.user), email: row.user.email }
      : null,
    candidate: {
      userId: row.candidateUserId,
      profileId: row.candidate.candidateProfile?.id ?? null,
      name: name(row.candidate),
    },
    application: application
      ? { id: application.id, jobId: application.job.id, jobTitle: application.job.title }
      : row.applicationId
        ? { id: row.applicationId, jobId: null, jobTitle: null }
        : null,
  };
}
