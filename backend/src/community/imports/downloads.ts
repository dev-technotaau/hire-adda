import { csvCell } from '../../audit/export';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { cutText } from '../../utils/savable';
import type { Actor } from '../access';
import { communityAudit } from '../audit';
import { escapeHtml } from '../chat-text';
import { addDays, dateColumn, indiaDay } from '../india-time';
import { originalOf } from './batch-items';
import { noBatch } from './batch-state';
import { COLUMN_KEYS, columnOf, PROBLEM_COLUMN, type ColumnKey } from './columns';
import type { Cells } from './drafts';
import { readIssues } from './items';

/**
 * What staff can download for Bulk Post (PLAN.md 6.7): samples of each kind
 * of file, and the rows of a batch that couldn't be posted. Both use the
 * page's own column names, so they're matched by themselves when added.
 */

/** The most an Excel cell can hold is 32,767 characters */
const CELL_MAX = 32_000;

/** A sheet as an Excel file. Every cell is text, so none is read as a formula. */
async function workbook(name: string, rows: string[][]): Promise<Buffer> {
  const { Workbook } = await import('exceljs');
  const book = new Workbook();
  book.creator = 'Hire Adda';
  const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  for (const row of rows) sheet.addRow(row.map((cell) => cutText(cell, CELL_MAX)));
  rows[0].forEach((_, i) => {
    const column = sheet.getColumn(i + 1);
    const longest = Math.max(...rows.map((row) => row[i].length));
    column.width = Math.min(50, Math.max(12, longest + 2));
    column.alignment = { vertical: 'top', wrapText: true };
    column.numFmt = '@';
  });
  sheet.getRow(1).font = { bold: true };
  return Buffer.from(await book.xlsx.writeBuffer());
}

// ── The rows that couldn't be posted ──────────────────────────────────

/** Each one's columns, and why it wasn't posted */
export interface FailedRow {
  cells: Cells;
  problem: string;
}

/** A sheet with only the columns they use, and what went wrong at the end */
export function failedSheet(rows: readonly FailedRow[]): string[][] {
  const columns = COLUMN_KEYS.filter((key) => rows.some((row) => row.cells[key]));
  return [
    [...columns.map((key) => columnOf(key).name), PROBLEM_COLUMN],
    ...rows.map(({ cells, problem }) => [...columns.map((key) => cells[key] ?? ''), problem]),
  ];
}

const EDITED = 'It was changed on the page, and those changes aren’t in this file.';

/** The rows and texts that haven't been posted because something's wrong, to fix and add again */
export async function failedRows(
  importId: string,
  actor: Actor
): Promise<{ file: Buffer; rows: number }> {
  const batch = await prisma.communityImport.findUnique({
    where: { id: importId },
    select: { id: true },
  });
  if (!batch) throw noBatch();
  const items = await prisma.communityImportItem.findMany({
    // One that's already a draft is fixed there instead
    where: { importId, postId: null, status: { in: ['FAILED', 'NEEDS_FIX', 'BLOCKED'] } },
    select: { rawText: true, issues: true, error: true },
    orderBy: { position: 'asc' },
  });
  const rows = items.flatMap((item): FailedRow[] => {
    const { errors, edited } = readIssues(item.issues);
    const why = item.error ? [item.error] : errors.map((e) => e.message);
    const problem = [...why, ...(edited ? [EDITED] : [])].join(' ');
    return originalOf(item).map((cells) => ({ cells, problem }));
  });
  if (rows.length === 0) {
    throw new AppError(
      'There’s nothing to download: no rows have a problem, or they’ve been cleared.',
      404,
      'COMMUNITY_BATCH_NO_ROWS'
    );
  }
  await communityAudit('COMMUNITY_BATCH_FAILED_ROWS_DOWNLOADED', {
    actor,
    entity: 'CommunityImport',
    entityId: importId,
    details: { rows: rows.length },
  });
  return { file: await workbook('To fix', failedSheet(rows)), rows: rows.length };
}

// ── Samples ───────────────────────────────────────────────────────────

/** A second role for the first row's requirement: they have the same group */
const SECOND_ROLE: Cells = {
  type: 'Requirement',
  group: 'A',
  title: 'Area Sales Manager',
  openings: '1',
  places: 'Noida, Uttar Pradesh',
  pay: '45,000 to 60,000 a month',
  experience: '4 to 6 years',
  education: 'Graduate',
  skills: 'Team management, Sales',
};

/** A requirement with two roles, and a social post */
export function sampleRows(): string[][] {
  const columns = COLUMN_KEYS.filter((key) => columnOf(key).sample || columnOf(key).social);
  const row = (value: (key: ColumnKey) => string | undefined) =>
    columns.map((key) => value(key) ?? '');
  return [
    columns.map((key) => columnOf(key).name),
    row((key) => columnOf(key).sample),
    row((key) => SECOND_ROLE[key]),
    row((key) => columnOf(key).social),
  ];
}

/** Two requirements and a social post, as people send them */
export const sampleTexts = (now: Date): Array<{ title: string; lines: string[] }> => {
  const walkIn = dateColumn(addDays(indiaDay(now), 14)).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return [
    {
      title: 'Hiring: Field Sales Executive',
      lines: [
        'Company: ABC Foods',
        'Location: Noida, Uttar Pradesh',
        'Openings: 5',
        'Salary: 20,000 to 25,000 a month',
        'Experience: 1 to 3 years',
        'Qualification: 12th pass',
        'Contact person: Ravi Kumar, HR Manager',
        'Phone: 98765 43210',
      ],
    },
    {
      title: 'Walk-in interview: Customer Support Executive',
      lines: [
        'Company: XYZ Services',
        'Location: Pune, Maharashtra',
        'Openings: 10',
        'Salary: 18,000 to 22,000 a month',
        'Experience: Freshers can apply',
        `Interview date: ${walkIn}`,
        'Time: 10 am to 4 pm',
        'Venue: 2nd Floor, Example Tower, Baner Road, Pune',
        'Documents to bring: Resume, Aadhaar card',
        'Email: hr@example.com',
      ],
    },
    {
      title: 'Five things to carry to every walk-in interview',
      lines: [
        'Take two printed copies of your resume, your ID, your certificates and a pen. Reach 20 minutes early.',
      ],
    },
  ];
};

const PART = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WORD = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

/** A small Word file: each text with its title as a heading */
async function wordFile(texts: ReturnType<typeof sampleTexts>): Promise<Buffer> {
  const paragraph = (text: string, style = '') =>
    `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t xml:space="preserve">${escapeHtml(text)}</w:t></w:r></w:p>`;
  const body = texts
    .flatMap(({ title, lines }) => [
      paragraph(title, 'Heading1'),
      ...lines.map((line) => paragraph(line)),
    ])
    .join('');
  const style = (id: string, name: string, more: string) =>
    `<w:style w:type="paragraph" w:styleId="${id}"${id === 'Normal' ? ' w:default="1"' : ''}><w:name w:val="${name}"/>${more}</w:style>`;
  const files: Record<string, string> = {
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${PART}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${PART}.styles+xml"/></Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`,
    'word/styles.xml': `${XML}<w:styles ${WORD}>${style(
      'Normal',
      'Normal',
      '<w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/></w:rPr>'
    )}${style(
      'Heading1',
      'heading 1',
      '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr>'
    )}</w:styles>`,
    'word/document.xml': `${XML}<w:document ${WORD}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  };

  const { default: archiver } = await import('archiver');
  return new Promise((resolve, reject) => {
    const zip = archiver('zip');
    const parts: Buffer[] = [];
    zip.on('data', (part: Buffer) => parts.push(part));
    zip.on('end', () => resolve(Buffer.concat(parts)));
    zip.on('error', reject);
    for (const [name, text] of Object.entries(files)) zip.append(text, { name });
    zip.finalize().catch(reject);
  });
}

interface Sample {
  /** What the page calls it */
  name: string;
  type: string;
  make: (now: Date) => Promise<Buffer>;
}

const textFile = (text: string) => Promise.resolve(Buffer.from(text, 'utf8'));

export const SAMPLES: Readonly<Record<string, Sample>> = {
  xlsx: {
    name: 'Excel',
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    make: () => workbook('Posts', sampleRows()),
  },
  csv: {
    name: 'CSV',
    type: 'text/csv; charset=utf-8',
    // Excel needs the first character to read the rest as UTF-8
    make: () =>
      textFile(
        `${String.fromCharCode(0xfeff)}${sampleRows()
          .map((row) => `${row.map(csvCell).join(',')}\r\n`)
          .join('')}`
      ),
  },
  docx: {
    name: 'Word',
    type: `${PART}.document`,
    make: (now) => wordFile(sampleTexts(now)),
  },
  txt: {
    name: 'Text',
    type: 'text/plain; charset=utf-8',
    make: (now) =>
      textFile(
        sampleTexts(now)
          .map(({ title, lines }) => `*${title}*\n\n${lines.join('\n')}`)
          .join('\n\n-----\n\n')
      ),
  },
  md: {
    name: 'Markdown',
    type: 'text/markdown; charset=utf-8',
    make: (now) =>
      textFile(
        sampleTexts(now)
          .map(({ title, lines }) => {
            const points = lines.length > 1 ? lines.map((line) => `- ${line}`) : lines;
            return `# ${title}\n\n${points.join('\n')}\n`;
          })
          .join('\n')
      ),
  },
};

/** A sample file, by what its name ends with */
export async function sampleFile(
  ext: string,
  now: Date = new Date()
): Promise<{ file: Buffer; type: string; name: string }> {
  const sample = Object.hasOwn(SAMPLES, ext) ? SAMPLES[ext] : undefined;
  if (!sample) throw new AppError('There’s no sample of this kind.', 404);
  return { file: await sample.make(now), type: sample.type, name: `bulk-post-sample.${ext}` };
}
