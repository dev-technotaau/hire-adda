/**
 * Employer lists read from a spreadsheet, for External Jobs → Boards →
 * Discovery seeds → Add employers. A CSV, TSV or Excel (.xlsx) file is read in
 * the browser and becomes the same `{ name, website, scope }` list the paste box
 * sends (POST /discovery/seeds): nothing new on the server.
 *
 * The header row is found rather than assumed (a title line or blank rows may
 * sit above it), and the columns for the company's name, its website or
 * careers URL and (optionally) its scope are guessed from the header's words
 * and the values under them; the person can change any of them before adding.
 * A row is never sent with a value that isn't a web address as its website
 * (an "Industry" or "URL Type" cell would otherwise become one).
 */

export type SeedScope = 'INDIA' | 'GLOBAL';

/** One sheet of a file: its cells as text, and the links behind them (Excel) */
export interface Sheet {
  name: string;
  rows: string[][];
  /** A cell's hyperlink, where it has one (an Excel link whose text is a label) */
  links: Array<Array<string | undefined>>;
}

export interface ColumnChoice {
  /** Index of the header row in `rows`; null when the sheet has none */
  header: number | null;
  name: number | null;
  url: number | null;
  scope: number | null;
}

export type RowIssue = 'no-url' | 'not-a-url' | 'job-board' | 'duplicate';

export interface EmployerRow {
  /** The row's number in the sheet (1 = its first row), for the preview */
  line: number;
  name: string;
  website?: string;
  scope: SeedScope;
  issue?: RowIssue;
}

/** The server takes at most this many in one request (seedCreateSchema) */
export const SEEDS_PER_REQUEST = 5000;
/** A file with more rows than this is refused: it is not an employer list */
export const MAX_ROWS = 50_000;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const NAME_MAX = 200;
const WEBSITE_MAX = 500;
/** Rows looked at for a header row */
const HEADER_SCAN = 10;

/* ── Reading files ─────────────────────────────────────────────────────── */

/**
 * CSV or TSV text as rows of cells: quoted cells may hold the separator, a
 * line break or `""` (a quote). The separator is the tab, semicolon or comma
 * the first line uses most (Excel saves with semicolons in some locales).
 */
export function parseDelimited(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const sep = guessSeparator(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim()));
}

function guessSeparator(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  const count = (ch: string) => {
    let n = 0;
    let quoted = false;
    for (const c of firstLine) {
      if (c === '"') quoted = !quoted;
      else if (c === ch && !quoted) n++;
    }
    return n;
  };
  const tabs = count('\t');
  if (tabs > 0) return '\t';
  return count(';') > count(',') ? ';' : ',';
}

/** An Excel cell's value as text (rich text, links and formula results included) */
export function cellText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if (Array.isArray(v.richText)) {
      return (v.richText as Array<{ text?: unknown }>)
        .map((part) => (typeof part.text === 'string' ? part.text : ''))
        .join('')
        .trim();
    }
    // A hyperlink: { text, hyperlink }, its text plain or rich
    if ('text' in v) return cellText(v.text);
    // A formula: { formula, result }
    if ('result' in v) return cellText(v.result);
    if (typeof v.hyperlink === 'string') return v.hyperlink.trim();
  }
  return '';
}

/** The link behind an Excel cell, when it is a web link */
export function cellLink(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const link = (value as Record<string, unknown>).hyperlink;
  return typeof link === 'string' && /^https?:\/\//i.test(link.trim()) ? link.trim() : undefined;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/** A text file's contents: UTF-8, or Windows-1252 when it isn't (an older Excel CSV) */
async function readText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  if (!utf8.includes('�')) return utf8;
  try {
    return new TextDecoder('windows-1252').decode(bytes);
  } catch {
    return utf8;
  }
}

/** The sheets of a CSV, TSV or Excel (.xlsx) file */
export async function readSheetFile(file: File): Promise<Sheet[]> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('The file is over 10 MB: an employer list is much smaller.');
  }
  const ext = extensionOf(file.name);
  if (ext === 'xlsx') return readXlsx(file);
  if (ext === 'xls') {
    throw new Error('Old Excel files (.xls) can’t be read: save it as .xlsx or CSV.');
  }
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt' || file.type.startsWith('text/')) {
    const rows = parseDelimited(await readText(file));
    if (rows.length > MAX_ROWS) throw new Error(`The file has more than ${MAX_ROWS} rows.`);
    return [{ name: file.name, rows, links: [] }];
  }
  throw new Error('Use a CSV, TSV or Excel (.xlsx) file.');
}

async function readXlsx(file: File): Promise<Sheet[]> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const sheets: Sheet[] = [];
  for (const ws of wb.worksheets) {
    const rows: string[][] = [];
    const links: Array<Array<string | undefined>> = [];
    ws.eachRow((row, rowNumber) => {
      if (rowNumber > MAX_ROWS) return;
      // `row.values` is 1-indexed, with an empty slot first
      const values = row.values as unknown[];
      const cells: string[] = [];
      const cellLinks: Array<string | undefined> = [];
      for (let i = 1; i < values.length; i++) {
        cells.push(cellText(values[i]));
        cellLinks.push(cellLink(values[i]));
      }
      // Kept at their sheet row, so the preview's row numbers are Excel's
      rows[rowNumber - 1] = cells;
      links[rowNumber - 1] = cellLinks;
    });
    for (let i = 0; i < rows.length; i++) {
      rows[i] ??= [];
      links[i] ??= [];
    }
    if (rows.some((r) => r.some(Boolean))) sheets.push({ name: ws.name, rows, links });
  }
  if (sheets.length === 0) throw new Error('The file has no rows.');
  return sheets;
}

/* ── Finding the columns ───────────────────────────────────────────────── */

const NAME_HEADER = /\b(company|employer|organi[sz]ation|business|brand|firm)\b|^\s*name\s*$/i;
const URL_HEADER = /\b(url|website|web\s*site|site|link|domain|homepage|careers?|jobs?)\b/i;
const CAREERS_HEADER = /\b(careers?|jobs?|openings?|vacanc(y|ies))\b/i;
const SCOPE_HEADER = /\bscope\b/i;

/** Whether a value is a web address (`https://…`, or a bare `acme.com/careers`) */
export function looksLikeUrl(value: string): boolean {
  const v = value.trim();
  if (!v || /\s/.test(v)) return false;
  if (!/^https?:\/\//i.test(v) && !/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#].*)?$/i.test(v)) {
    return false;
  }
  try {
    const url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return /\.[a-z]{2,}$/i.test(url.hostname);
  } catch {
    return false;
  }
}

function columnCount(rows: string[][]): number {
  return rows.reduce((n, r) => Math.max(n, r.length), 0);
}

/** A column's letter, as Excel names it (0 → A, 26 → AA) */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** The header row: among the first rows, the first that names a company or a URL column */
export function findHeaderRow(rows: string[][]): number | null {
  let seen = 0;
  for (let i = 0; i < rows.length && seen < HEADER_SCAN; i++) {
    const cells = rows[i].filter((c) => c.trim() !== '');
    if (cells.length === 0) continue;
    seen++;
    if (cells.length < 2) continue;
    const words = cells.some((c) => NAME_HEADER.test(c) || URL_HEADER.test(c));
    // A header has words, not web addresses
    if (words && !cells.some(looksLikeUrl)) return i;
  }
  return null;
}

/** Share of a column's values (below the header) that are web addresses */
function urlShare(rows: string[][], links: Sheet['links'], col: number, from: number): number {
  let filled = 0;
  let urls = 0;
  for (let i = from; i < rows.length && filled < 200; i++) {
    const v = rows[i]?.[col]?.trim() ?? '';
    if (!v) continue;
    filled++;
    if (looksLikeUrl(v) || links[i]?.[col]) urls++;
  }
  return filled ? urls / filled : 0;
}

/** Share of a column's values that read as names: letters, not numbers or web addresses */
function nameShare(rows: string[][], col: number, from: number): number {
  let filled = 0;
  let names = 0;
  for (let i = from; i < rows.length && filled < 200; i++) {
    const v = rows[i]?.[col]?.trim() ?? '';
    if (!v) continue;
    filled++;
    if (/\p{L}/u.test(v) && !looksLikeUrl(v)) names++;
  }
  return filled ? names / filled : 0;
}

/**
 * The likely columns: the company name, the website or careers URL (a careers
 * URL is the better start for finding the employer's ATS), and a scope column
 * when there is one. Judged by the header's words and by the values below it,
 * so a "URL Type" column of words loses to the column that holds the links.
 */
export function guessColumns(
  sheet: Sheet,
  header: number | null = findHeaderRow(sheet.rows),
): ColumnChoice {
  const { rows, links } = sheet;
  const width = columnCount(rows);
  const from = header === null ? 0 : header + 1;
  const head = header === null ? [] : rows[header];
  let url: number | null = null;
  let urlScore = 0;
  for (let c = 0; c < width; c++) {
    const share = urlShare(rows, links, c, from);
    if (share < 0.5) continue;
    const h = head[c] ?? '';
    const score = share * 10 + (CAREERS_HEADER.test(h) ? 3 : URL_HEADER.test(h) ? 2 : 0);
    if (score > urlScore) {
      url = c;
      urlScore = score;
    }
  }
  let name: number | null = null;
  let nameScore = 0;
  for (let c = 0; c < width; c++) {
    if (c === url) continue;
    const h = head[c] ?? '';
    if (URL_HEADER.test(h) && !NAME_HEADER.test(h)) continue;
    const share = nameShare(rows, c, from);
    if (share < 0.5) continue;
    const score =
      share * 5 + (/company\s*name|employer\s*name/i.test(h) ? 6 : NAME_HEADER.test(h) ? 4 : 0);
    if (score > nameScore) {
      name = c;
      nameScore = score;
    }
  }
  let scope: number | null = null;
  for (let c = 0; c < head.length; c++) {
    if (SCOPE_HEADER.test(head[c] ?? '')) {
      scope = c;
      break;
    }
  }
  return { header, name, url, scope };
}

/* ── Rows to employers ─────────────────────────────────────────────────── */

/**
 * Job boards: never an employer's own site, so the server refuses an employer
 * given one (rule L2). Mirrors backend ingest/discovery/ats-fingerprints.ts
 * JOB_BOARDS, for the preview only.
 */
const JOB_BOARD_HOSTS: RegExp[] = [
  /(^|\.)naukri\.com$/,
  /(^|\.)indeed\.(com|co\.in)$/,
  /(^|\.)foundit\.in$/,
  /(^|\.)monsterindia\.com$/,
  /(^|\.)shine\.com$/,
  /(^|\.)apna\.co$/,
  /(^|\.)iimjobs\.com$/,
  /(^|\.)hirist\.(com|tech)$/,
  /(^|\.)instahyre\.com$/,
  /(^|\.)timesjobs\.com$/,
  /(^|\.)glassdoor\.(com|co\.in)$/,
  /(^|\.)wellfound\.com$/,
  /(^|\.)angel\.co$/,
  /(^|\.)cutshort\.io$/,
];

function hostOf(url: string): string | null {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isJobBoardUrl(url: string): boolean {
  const host = hostOf(url);
  if (!host) return false;
  if (/(^|\.)linkedin\.com$/.test(host)) {
    // LinkedIn company pages are fine; its jobs pages are a job board
    try {
      const path = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).pathname;
      return /^\/(jobs|company\/[^/]+\/jobs)/.test(path);
    } catch {
      return false;
    }
  }
  return JOB_BOARD_HOSTS.some((re) => re.test(host));
}

function scopeOf(value: string | undefined, fallback: SeedScope): SeedScope {
  const v = (value ?? '').trim();
  if (/global|world|international/i.test(v)) return 'GLOBAL';
  if (/india/i.test(v)) return 'INDIA';
  return fallback;
}

/**
 * The sheet's employers under the chosen columns. Rows without a name are left
 * out; a URL that isn't a web address is dropped (the company is still added);
 * the second row for the same site (or, without one, the same name) is marked
 * a duplicate and not sent.
 */
export function sheetEmployers(
  sheet: Sheet,
  choice: ColumnChoice,
  defaultScope: SeedScope,
): EmployerRow[] {
  if (choice.name === null) return [];
  const out: EmployerRow[] = [];
  const seen = new Set<string>();
  const from = choice.header === null ? 0 : choice.header + 1;
  for (let i = from; i < sheet.rows.length; i++) {
    const cells = sheet.rows[i] ?? [];
    const name = (cells[choice.name] ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
    if (name.length < 2 || !/\p{L}/u.test(name)) continue;
    const row: EmployerRow = {
      line: i + 1,
      name,
      scope: scopeOf(choice.scope === null ? undefined : cells[choice.scope], defaultScope),
    };
    if (choice.url !== null) {
      const text = (cells[choice.url] ?? '').trim().replace(/^<|>$/g, '');
      const link = sheet.links[i]?.[choice.url];
      const value = looksLikeUrl(text) ? text : (link ?? text);
      if (!value) row.issue = 'no-url';
      else if (!looksLikeUrl(value) || value.length > WEBSITE_MAX) row.issue = 'not-a-url';
      else {
        row.website = value;
        if (isJobBoardUrl(value)) row.issue = 'job-board';
      }
    } else {
      row.issue = 'no-url';
    }
    const host = row.website ? hostOf(row.website)?.replace(/^www\./, '') : null;
    const key = host ? `site:${host}` : `name:${name.toLowerCase()}`;
    if (seen.has(key)) row.issue = 'duplicate';
    else seen.add(key);
    out.push(row);
  }
  return out;
}

/** What is sent: everything but the duplicates within the file */
export function seedsOf(
  rows: EmployerRow[],
): Array<{ name: string; website?: string; scope: SeedScope }> {
  return rows
    .filter((r) => r.issue !== 'duplicate')
    .map((r) => ({ name: r.name, ...(r.website ? { website: r.website } : {}), scope: r.scope }));
}

export const ISSUE_LABEL: Record<RowIssue, string> = {
  'no-url': 'No website: found by its name only, which works less well',
  'not-a-url': 'Not a web address: added without a website',
  'job-board': 'A job board, not their site: the server refuses it',
  duplicate: 'Already above in the file: left out',
};
