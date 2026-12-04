import path from 'path';
import { assertOpens, decodeText, isOldOffice, isPdf, isZip } from './bytes';
import { isChat, readChat } from './chat-export';
import {
  assertFits,
  IMPORT_LIMITS,
  UnreadableFile,
  type ReadResult,
  type TableData,
  type TextData,
} from './sources';

/**
 * One of Bulk Post's files as what's kept of it (PLAN.md 6.7). This runs in
 * a process of its own (reader-process.ts), with limits on its time and
 * memory: a damaged or unsafe file can only stop that.
 *
 * A file is read as what its name says it is, once its first bytes agree.
 */

/** The files it takes, as the page lists them */
export const READABLE = [
  '.xlsx',
  '.csv',
  '.tsv',
  '.docx',
  '.pdf',
  '.txt',
  '.md',
  '.html',
  '.json',
] as const;

const SAME_AS: Record<string, (typeof READABLE)[number]> = {
  '.markdown': '.md',
  '.htm': '.html',
  '.text': '.txt',
  '.tab': '.tsv',
};

const SAVE_AS: Record<string, string> = {
  '.xls':
    'This is an older Excel file. In Excel, choose Save As, then Excel Workbook (.xlsx), and add the new copy.',
  '.xlsb': 'This kind of Excel file can’t be read. Save it as .xlsx, then add the new copy.',
  '.doc':
    'This is an older Word file. In Word, choose Save As, then Word Document (.docx), and add the new copy.',
  '.ods': 'Save this sheet as .xlsx or .csv, then add the new copy.',
  '.odt': 'Save this document as .docx, then add the new copy.',
  '.rtf': 'Save this document as .docx or .txt, then add the new copy.',
  '.zip': 'Open this zip file first. For a WhatsApp chat, add the text file inside it.',
  '.numbers': 'Export this sheet as Excel (.xlsx) or CSV, then add that.',
  '.pages': 'Export this document as Word (.docx), then add that.',
};

/** What a file's name says it is, or why it can't be read */
export function fileType(name: string): (typeof READABLE)[number] {
  const ext = path.extname(name).toLowerCase();
  const type = SAME_AS[ext] ?? READABLE.find((known) => known === ext);
  if (type) return type;
  throw new UnreadableFile(
    SAVE_AS[ext] ??
      'This type of file can’t be read. Add an Excel, CSV, Word, PDF, text, Markdown, HTML or JSON file.'
  );
}

function assertText(text: string): void {
  if (text.length <= IMPORT_LIMITS.text) return;
  throw new UnreadableFile(
    `This has more than ${IMPORT_LIMITS.text.toLocaleString('en-IN')} characters. Split it into smaller files, and add each one.`
  );
}

/** A text as one source: a chat if it's one, or else the text itself. */
export function readText(name: string, data: TextData): ReadResult {
  if (isChat(data.text)) {
    const { messages, more } = readChat(data.text);
    if (messages.length > 0) {
      return {
        sources: [{ kind: 'CHAT', name, messages }],
        notes:
          more > 0
            ? [
                `Only the newest ${messages.length.toLocaleString('en-IN')} messages are here. ${more.toLocaleString('en-IN')} older ones were left out.`,
              ]
            : [],
      };
    }
  }
  if (!/[\p{L}\p{N}]/u.test(data.text)) throw new UnreadableFile('There’s no text in it.');
  assertText(data.text);
  return { sources: [{ kind: 'TEXT', name, text: data.text, headings: data.headings }], notes: [] };
}

function oneTable(name: string, table: TableData): ReadResult {
  if (table.rows.length === 0) throw new UnreadableFile('This sheet has nothing in it.');
  return { sources: [{ kind: 'TABLE', name, ...table }], notes: [] };
}

async function read(name: string, bytes: Buffer): Promise<ReadResult> {
  const type = fileType(name);
  if (bytes.length === 0) throw new UnreadableFile('This file is empty.');
  if (bytes.length > IMPORT_LIMITS.fileBytes) {
    throw new UnreadableFile('Each file can be up to 10 MB.');
  }
  if (isOldOffice(bytes)) {
    throw new UnreadableFile(
      'This file has a password, or is an older Word or Excel file. Save a copy without a password as .docx or .xlsx, then add that.'
    );
  }

  if (type === '.xlsx' || type === '.docx') {
    if (!isZip(bytes)) {
      throw new UnreadableFile(
        `This isn’t really ${type === '.xlsx' ? 'an Excel' : 'a Word'} file. Open it, save it again as ${type}, then add the new copy.`
      );
    }
    assertOpens(bytes);
    if (type === '.xlsx') {
      const { readWorkbook } = await import('./tables');
      const sheets = await readWorkbook(bytes);
      const kept = sheets.slice(0, IMPORT_LIMITS.sheets);
      return {
        sources: kept.map((sheet) => ({
          kind: 'TABLE' as const,
          name: kept.length > 1 ? `${name}: ${sheet.name}` : name,
          ...sheet.table,
        })),
        notes:
          sheets.length > kept.length
            ? [`Only the first ${kept.length} of its ${sheets.length} sheets were read.`]
            : [],
      };
    }
    const { wordText } = await import('./to-text');
    let word: TextData;
    try {
      word = await wordText(bytes);
    } catch {
      throw new UnreadableFile(
        'This Word file can’t be opened. Open it in Word, save it again as .docx, then add the new copy.'
      );
    }
    return readText(name, word);
  }

  if (type === '.pdf') {
    if (!isPdf(bytes)) throw new UnreadableFile('This isn’t really a PDF. Check the file.');
    const { pdfText } = await import('./pdf');
    const { notes, ...text } = await pdfText(bytes);
    const result = readText(name, text);
    return { ...result, notes: [...notes, ...result.notes] };
  }

  if (isZip(bytes) || isPdf(bytes)) {
    throw new UnreadableFile(
      'This file isn’t what its name says it is. Check the file, and that its name ends correctly.'
    );
  }
  const text = decodeText(bytes);
  switch (type) {
    case '.csv':
    case '.tsv': {
      const { readDelimited } = await import('./tables');
      return oneTable(name, readDelimited(text, type === '.tsv' ? '\t' : undefined));
    }
    case '.json': {
      const { readJson } = await import('./tables');
      return oneTable(name, readJson(text));
    }
    case '.html': {
      const { htmlText } = await import('./to-text');
      return readText(name, await htmlText(text));
    }
    case '.md': {
      const { markdownText } = await import('./to-text');
      return readText(name, markdownText(text));
    }
    default:
      return readText(name, { text, headings: [] });
  }
}

export async function readDocument(name: string, bytes: Buffer): Promise<ReadResult> {
  const result = await read(name, bytes);
  assertFits(result.sources);
  return result;
}
