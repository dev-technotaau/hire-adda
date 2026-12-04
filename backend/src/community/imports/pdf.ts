import { IMPORT_LIMITS, UnreadableFile, type TextData } from './sources';

/**
 * A PDF's text (PLAN.md 6.7, D4). A PDF only says where each piece of text
 * goes on the page. So lines, the gaps between paragraphs and the headings
 * are worked out from that. It can't read pictures, so not a scan either.
 */

/** Only what's read here of a page's pieces of text */
interface Piece {
  str?: string;
  hasEOL?: boolean;
  height?: number;
  /** The last two are how far across and up the page it is */
  transform?: number[];
}

interface Line {
  text: string;
  /** How far up the page, and how tall its letters are */
  y: number;
  size: number;
}

/** A page's pieces as its lines */
export function linesOf(pieces: readonly Piece[]): Line[] {
  const lines: Line[] = [];
  let now: Line = { text: '', y: 0, size: 0 };
  const end = () => {
    const text = now.text.replace(/\s+/g, ' ').trim();
    if (text) lines.push({ ...now, text });
    now = { text: '', y: 0, size: 0 };
  };
  for (const piece of pieces) {
    if (piece.str === undefined) continue;
    const y = piece.transform?.[5] ?? now.y;
    const size = piece.height ?? 0;
    // Some PDFs only show a new line by where it is
    if (now.text.trim() && piece.str.trim() && Math.abs(y - now.y) > Math.max(2, now.size * 0.6)) {
      end();
    }
    if (piece.str.trim()) {
      if (!now.text.trim()) now.y = y;
      now.size = Math.max(now.size, size);
    }
    now.text += piece.str;
    if (piece.hasEOL) end();
  }
  end();
  return lines;
}

/** The number this far up the list, from the smallest (0.5 is the middle one) */
const ranked = (numbers: number[], part: number): number =>
  [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length * part)] ?? 0;

/** Pages' lines as text: an empty line where there's a wide gap, and the larger lines as headings. */
export function pagesText(pages: ReadonlyArray<readonly Line[]>): TextData {
  const all = pages.flat();
  const usual = ranked(
    all.map((l) => l.size).filter((s) => s > 0),
    0.5
  );
  // The smaller steps are from one line of a paragraph to the next
  const step = ranked(
    pages.flatMap((page) =>
      page
        .slice(1)
        .map((l, i) => page[i].y - l.y)
        .filter((by) => by > 0)
    ),
    0.15
  );
  const out: string[] = [];
  const large: Array<{ line: number; size: number }> = [];
  for (const page of pages) {
    page.forEach((line, i) => {
      const gap = i > 0 ? page[i - 1].y - line.y : 0;
      if (i > 0 && step > 0 && gap > step * 1.45) out.push('');
      if (usual > 0 && line.size >= usual * 1.2 && line.text.length <= 120) {
        large.push({ line: out.length, size: Math.round(line.size) });
      }
      out.push(line.text);
    });
  }
  const sizes = [...new Set(large.map((l) => l.size))].sort((a, b) => b - a);
  const size = sizes.find((s) => large.filter((l) => l.size === s).length > 1);
  return {
    text: out.join('\n'),
    headings: large.filter((l) => l.size === size).map((l) => l.line),
  };
}

const INDIAN_LETTERS =
  /\p{Script=Devanagari}|\p{Script=Bengali}|\p{Script=Gurmukhi}|\p{Script=Gujarati}|\p{Script=Oriya}|\p{Script=Tamil}|\p{Script=Telugu}|\p{Script=Kannada}|\p{Script=Malayalam}/u;

export async function pdfText(bytes: Buffer): Promise<TextData & { notes: string[] }> {
  const { getDocumentProxy } = await import('unpdf');
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch (err) {
    throw new UnreadableFile(
      (err as { name?: string } | null)?.name === 'PasswordException'
        ? 'This PDF has a password. Save a copy without one, then add that.'
        : 'This PDF is damaged. Open it, save it again, then add the new copy.'
    );
  }
  const count = Math.min(pdf.numPages, IMPORT_LIMITS.pages);
  const pages: Line[][] = [];
  for (let n = 1; n <= count; n += 1) {
    const page = await pdf.getPage(n);
    const { items } = await page.getTextContent();
    pages.push(linesOf(items as Piece[]));
    page.cleanup();
  }
  const read = pagesText(pages);
  if (!/[\p{L}\p{N}]{2}/u.test(read.text)) {
    throw new UnreadableFile(
      'This PDF has no text that can be read. It may be a scan or a photo. Paste its text instead, or add it as a picture.'
    );
  }
  const notes: string[] = [];
  if (pdf.numPages > count) {
    notes.push(
      `Only the first ${count} of its ${pdf.numPages.toLocaleString('en-IN')} pages were read.`
    );
  }
  if (INDIAN_LETTERS.test(read.text)) {
    notes.push(
      'Check any Hindi or other Indian-language text. PDFs often mix up its letters, but a Word file or pasted text is read correctly.'
    );
  }
  return { ...read, notes };
}
