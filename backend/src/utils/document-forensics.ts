/**
 * What an uploaded document says about itself
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Read once, when the file arrives, and stored with it for the reviewer:
 *
 *   type      the bytes' real type against the one the browser declared
 *   PDF       producer and creator (the software that made it), creation and
 *             modification dates, revisions saved on top of the original,
 *             digital signatures
 *   image     size, and the editing software named in its EXIF
 *
 * A GST certificate comes from the GST portal and an e-PAN from the tax
 * department; one last saved by Photoshop or Canva, or saved again after it
 * was signed, deserves a closer look. These are signals, never a verdict:
 * an honest person may well re-save a scan. Nothing here throws.
 */

import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';

export type ForensicLevel = 'info' | 'warn' | 'fail';

export interface ForensicFlag {
  code: string;
  level: ForensicLevel;
  detail: string;
}

export interface DocumentForensics {
  version: 1;
  detectedType: 'pdf' | 'jpeg' | 'png' | 'webp' | 'unknown';
  declaredType: string;
  typeMatches: boolean;
  pdf?: {
    producer: string | null;
    creator: string | null;
    createdAt: string | null;
    modifiedAt: string | null;
    pages: number | null;
    encrypted: boolean;
    /** Saves made on top of the original file (1 = never re-saved) */
    revisions: number;
    signatures: number;
  };
  image?: {
    width: number | null;
    height: number | null;
    software: string | null;
    hasExif: boolean;
  };
  flags: ForensicFlag[];
}

/** Software that edits the look of a page or picture. */
const EDITORS: Array<[RegExp, string]> = [
  [/photoshop/i, 'Adobe Photoshop'],
  [/illustrator/i, 'Adobe Illustrator'],
  [/lightroom/i, 'Adobe Lightroom'],
  [/\bgimp\b/i, 'GIMP'],
  [/canva/i, 'Canva'],
  [/inkscape/i, 'Inkscape'],
  [/pixelmator/i, 'Pixelmator'],
  [/affinity/i, 'Affinity'],
  [/corel/i, 'CorelDRAW'],
  [/paint\.net/i, 'Paint.NET'],
  [/picsart/i, 'PicsArt'],
  [/snapseed/i, 'Snapseed'],
  [/pdfescape/i, 'PDFescape'],
  [/sejda/i, 'Sejda'],
  [/smallpdf/i, 'Smallpdf'],
  [/pdf-?xchange\s*editor/i, 'PDF-XChange Editor'],
  [/pdfelement/i, 'PDFelement'],
  [/foxit\s*(phantom|pdf\s*editor)/i, 'Foxit PDF Editor'],
  [/nitro\s*pro/i, 'Nitro Pro'],
  [/pdf\s*editor/i, 'a PDF editor'],
];

/** Word processors: normal for a letter, odd for a government certificate. */
const WORD_PROCESSORS: Array<[RegExp, string]> = [
  [/microsoft.*word|\bword\b.*microsoft/i, 'Microsoft Word'],
  [/libreoffice/i, 'LibreOffice'],
  [/openoffice/i, 'OpenOffice'],
  [/google docs/i, 'Google Docs'],
  [/\bwps\b/i, 'WPS Office'],
];

function detectType(buf: Buffer): DocumentForensics['detectedType'] {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf.subarray(1, 4).toString('latin1') === 'PNG' &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a
  ) {
    return 'png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'webp';
  }
  return 'unknown';
}

const DECLARED: Record<string, DocumentForensics['detectedType']> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return count;
    count++;
    from = at + needle.length;
  }
}

const iso = (d: Date | undefined | null): string | null =>
  d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;

function named(text: string | null, list: Array<[RegExp, string]>): string | null {
  if (!text) return null;
  for (const [re, name] of list) if (re.test(text)) return name;
  return null;
}

async function inspectPdf(
  buf: Buffer,
  official: boolean,
  flags: ForensicFlag[]
): Promise<DocumentForensics['pdf']> {
  // Each save on top of a PDF appends a new end-of-file marker; a linearised
  // ("fast web view") file has one extra by design, a signature adds one.
  const raw = buf.toString('latin1');
  const eofs = countOccurrences(raw, '%%EOF');
  const linearised = raw.slice(0, 2048).includes('/Linearized');
  const signatures = countOccurrences(raw, '/ByteRange');
  const revisions = Math.max(1, eofs - (linearised ? 1 : 0));

  let producer: string | null = null;
  let creator: string | null = null;
  let created: Date | undefined;
  let modified: Date | undefined;
  let pages: number | null = null;
  let encrypted = false;
  try {
    const doc = await PDFDocument.load(buf, {
      ignoreEncryption: true,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
    encrypted = doc.isEncrypted;
    producer = doc.getProducer()?.trim() || null;
    creator = doc.getCreator()?.trim() || null;
    created = doc.getCreationDate();
    modified = doc.getModificationDate();
    pages = doc.getPageCount();
  } catch {
    flags.push({
      code: 'PDF_UNREADABLE',
      level: 'warn',
      detail: "The PDF's structure couldn't be read. It may be damaged or deliberately malformed.",
    });
  }

  const software = [producer, creator].filter(Boolean).join(' / ') || null;
  const editor = named(software, EDITORS);
  if (editor) {
    flags.push({
      code: 'EDITED_WITH_TOOL',
      level: 'warn',
      detail: `The PDF was made or last saved with ${editor}.`,
    });
  } else {
    const processor = named(software, WORD_PROCESSORS);
    if (processor) {
      flags.push({
        code: 'WORD_PROCESSOR',
        level: official ? 'warn' : 'info',
        detail: official
          ? `Made with ${processor}. Official certificates come from government portals, not word processors.`
          : `Made with ${processor}.`,
      });
    }
  }
  if (!producer && !creator && !created) {
    flags.push({
      code: 'NO_METADATA',
      level: 'info',
      detail: 'The PDF carries no producer or dates (they were removed, or never written).',
    });
  }
  if (created && modified && modified.getTime() - created.getTime() > 24 * 3600 * 1000) {
    flags.push({
      code: 'MODIFIED_AFTER_CREATION',
      level: 'warn',
      detail: `Created ${created.toISOString().slice(0, 10)}, modified ${modified.toISOString().slice(0, 10)}.`,
    });
  }
  if (created && created.getTime() > Date.now() + 24 * 3600 * 1000) {
    flags.push({
      code: 'FUTURE_DATE',
      level: 'warn',
      detail: `The PDF says it was created on ${created.toISOString().slice(0, 10)}, in the future.`,
    });
  }
  const expectedRevisions = 1 + signatures;
  if (revisions > expectedRevisions) {
    flags.push({
      code: 'INCREMENTAL_UPDATES',
      level: 'warn',
      detail:
        signatures > 0
          ? `Saved again after it was signed (${revisions} revisions, ${signatures} signature${signatures === 1 ? '' : 's'}): something may have been added on top.`
          : `Saved ${revisions} times on top of the original: something may have been changed or added.`,
    });
  }
  if (signatures > 0) {
    flags.push({
      code: 'SIGNED',
      level: 'info',
      detail: `Carries ${signatures} digital signature${signatures === 1 ? '' : 's'} (not validated here).`,
    });
  }
  if (encrypted) {
    flags.push({ code: 'ENCRYPTED', level: 'info', detail: 'The PDF is encrypted.' });
  }

  return {
    producer: producer?.slice(0, 200) ?? null,
    creator: creator?.slice(0, 200) ?? null,
    createdAt: iso(created),
    modifiedAt: iso(modified),
    pages,
    encrypted,
    revisions,
    signatures,
  };
}

async function inspectImage(
  buf: Buffer,
  flags: ForensicFlag[]
): Promise<DocumentForensics['image']> {
  try {
    const meta = await sharp(buf, { failOn: 'none' }).metadata();
    // The EXIF "Software" tag, read as text: enough to spot an editor's name
    const exifText = meta.exif ? meta.exif.toString('latin1') : '';
    const editor = named(exifText, EDITORS);
    const width = meta.width ?? null;
    const height = meta.height ?? null;
    if (editor) {
      flags.push({
        code: 'EDITED_WITH_TOOL',
        level: 'warn',
        detail: `The image was saved with ${editor}.`,
      });
    }
    if (width && height && Math.max(width, height) < 600) {
      flags.push({
        code: 'LOW_RESOLUTION',
        level: 'info',
        detail: `Only ${width}×${height} pixels: details may be hard to read.`,
      });
    }
    return { width, height, software: editor, hasExif: Boolean(meta.exif) };
  } catch {
    flags.push({
      code: 'IMAGE_UNREADABLE',
      level: 'warn',
      detail: "The image couldn't be decoded. It may be damaged or not an image at all.",
    });
    return { width: null, height: null, software: null, hasExif: false };
  }
}

/**
 * Inspect a file. `official`: a document a government body issues (GST
 * certificate, PAN, certificate of incorporation), judged more strictly.
 */
export async function inspectDocument(
  buffer: Buffer,
  declaredMime: string,
  opts: { official?: boolean } = {}
): Promise<DocumentForensics> {
  const flags: ForensicFlag[] = [];
  const detectedType = detectType(buffer);
  const declared = DECLARED[declaredMime.toLowerCase()] ?? 'unknown';
  const typeMatches = detectedType !== 'unknown' && detectedType === declared;
  if (!typeMatches) {
    flags.push({
      code: 'TYPE_MISMATCH',
      level: 'fail',
      detail:
        detectedType === 'unknown'
          ? `Sent as ${declaredMime}, but the file isn't a PDF or an image we recognise.`
          : `Sent as ${declaredMime}, but the file is really a ${detectedType.toUpperCase()}.`,
    });
  }
  const out: DocumentForensics = {
    version: 1,
    detectedType,
    declaredType: declaredMime,
    typeMatches,
    flags,
  };
  try {
    if (detectedType === 'pdf') {
      out.pdf = await inspectPdf(buffer, Boolean(opts.official), flags);
    } else if (detectedType !== 'unknown') {
      out.image = await inspectImage(buffer, flags);
    }
  } catch {
    // Signals only: a file we can't inspect is still a file the reviewer can open.
  }
  return out;
}

/** Stored forensics, read back defensively (older rows have none). */
export function forensicsOf(value: unknown): DocumentForensics | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<DocumentForensics>;
  if (v.version !== 1 || !Array.isArray(v.flags)) return null;
  return v as DocumentForensics;
}

/** The flags worth a reviewer's attention (warn and fail). */
export function forensicConcerns(value: unknown): ForensicFlag[] {
  return forensicsOf(value)?.flags.filter((f) => f.level !== 'info') ?? [];
}
