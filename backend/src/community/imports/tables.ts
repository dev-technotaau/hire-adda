import { IMPORT_LIMITS, UnreadableFile, type RowProblem, type TableData } from './sources';

/** Sheets: CSV and TSV text, a workbook's sheets and JSON lists, as rows of text (PLAN.md 6.7). */

/** A cell on one line, unless it's a longer text with lines of its own */
const tidyCell = (cell: string): string =>
  cell
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Rows as they're kept: without empty rows, or empty columns at the end. */
export function makeTable(
  raw: ReadonlyArray<{ row: number; cells: string[] }>,
  problems: RowProblem[] = []
): TableData {
  const kept = raw
    .map(({ row, cells }) => ({ row, cells: cells.map(tidyCell) }))
    .filter(({ cells }) => cells.some(Boolean));
  if (kept.length > IMPORT_LIMITS.rows) {
    throw new UnreadableFile(
      `This sheet has ${kept.length.toLocaleString('en-IN')} rows, and up to ${IMPORT_LIMITS.rows.toLocaleString('en-IN')} can be read. Split it into smaller files.`
    );
  }
  // As wide as the row whose last filled cell is furthest along
  const width = Math.max(
    0,
    ...kept.map(({ cells }) => cells.reduce((end, cell, i) => (cell ? i + 1 : end), 0))
  );
  if (width > IMPORT_LIMITS.columns) {
    throw new UnreadableFile(
      `This sheet has ${width} columns, and up to ${IMPORT_LIMITS.columns} can be read. Remove the ones you don’t need.`
    );
  }
  const found = [...problems];
  const rows = kept.map(({ row, cells }) =>
    Array.from({ length: width }, (_, i) => {
      const cell = cells[i] ?? '';
      if (cell.length <= IMPORT_LIMITS.cell) return cell;
      found.push({
        row,
        message: `Cell ${i + 1} is very long, so only its first ${IMPORT_LIMITS.cell.toLocaleString('en-IN')} characters were kept.`,
      });
      return cell.slice(0, IMPORT_LIMITS.cell);
    })
  );
  return { rows, numbers: kept.map(({ row }) => row), problems: found };
}

// ── CSV and TSV ───────────────────────────────────────────────────────

interface Parsed {
  rows: Array<{ row: number; cells: string[]; start: number }>;
  /** Which row has a quote that's never closed */
  unclosed: number | null;
}

/** Rows separated by new lines, and cells by `separator`, which can also be inside quotes. */
function parse(text: string, separator: string, opts: { quotes: boolean; from?: number }): Parsed {
  const rows: Parsed['rows'] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let start = opts.from ?? 0;
  const end = (at: number) => {
    cells.push(cell);
    rows.push({ row: rows.length + 1, cells, start });
    cells = [];
    cell = '';
    start = at + 1;
  };
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (opts.quotes && ch === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (ch === separator) {
      cells.push(cell);
      cell = '';
    } else if (ch === '\n') end(i);
    else cell += ch;
  }
  if (cell || cells.length > 0) end(text.length);
  return { rows, unclosed: quoted ? rows.length : null };
}

const SEPARATORS = [',', '\t', ';', '|'] as const;

/** The one that splits the first rows into the most columns, the same number each time */
function separatorOf(text: string): string {
  const sample = text.slice(0, 20_000);
  let best = { separator: ',', score: 0 };
  for (const separator of SEPARATORS) {
    const widths = parse(sample, separator, { quotes: true })
      .rows.slice(0, 20)
      .map(({ cells }) => cells.length)
      .filter((n) => n > 1);
    if (widths.length === 0) continue;
    const usual = widths[0];
    const same = widths.filter((n) => n === usual).length;
    const score = same * Math.min(usual, 10);
    if (score > best.score) best = { separator, score };
  }
  return best.separator;
}

/** A CSV or TSV file. `separator`: what its name says it uses; left out, it's worked out. */
export function readDelimited(text: string, separator?: string): TableData {
  // Excel's own first line, which says what separates the cells
  const stated = /^sep=(.)\n/i.exec(text);
  const body = stated ? text.slice(stated[0].length) : text;
  const before = stated ? 1 : 0;
  const by = stated?.[1] ?? separator ?? separatorOf(body);

  const read = parse(body, by, { quotes: true });
  const { unclosed } = read;
  let { rows } = read;
  const problems: RowProblem[] = [];
  if (unclosed !== null) {
    // The rest of the file was read as one cell: read it again, with quotes as ordinary characters
    const bad = rows[unclosed - 1];
    const rest = parse(body, by, { quotes: false, from: bad.start }).rows;
    rows = [
      ...rows.slice(0, unclosed - 1),
      ...rest.map((r) => ({ ...r, row: r.row + bad.row - 1 })),
    ];
    problems.push({
      row: bad.row + before,
      message:
        'It has a quote mark (") that’s never closed, so check this row and the ones after it.',
    });
  }
  return makeTable(
    rows.map(({ row, cells }) => ({ row: row + before, cells })),
    problems
  );
}

// ── Excel ─────────────────────────────────────────────────────────────

const pad = (n: number): string => String(n).padStart(2, '0');

/** A date as Excel keeps it: a day, a time of day (on its first day), or both. */
function dateText(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  const day = date.toISOString().slice(0, 10);
  const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
  if (date.getUTCFullYear() < 1901) return time;
  return time === '00:00' ? day : `${day} ${time}`;
}

/** Any value a cell can have, as text; null for one of Excel's errors. */
export function cellText(value: unknown): string | null {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return dateText(value);
  if (typeof value === 'number') {
    // A phone number is a number to Excel, and must stay whole. Others can
    // come out as 0.30000000000000004.
    return Number.isInteger(value)
      ? value.toLocaleString('en-US', { useGrouping: false })
      : String(Math.round(value * 1e6) / 1e6);
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value !== 'object') return String(value);
  const v = value as Record<string, unknown>;
  if ('error' in v) return null;
  if (Array.isArray(v.richText)) {
    return v.richText.map((part: { text?: unknown }) => cellText(part?.text) ?? '').join('');
  }
  // A formula's answer, when it was saved
  if ('formula' in v || 'sharedFormula' in v) return cellText(v.result);
  if ('hyperlink' in v) {
    const text = cellText(v.text) ?? '';
    const link =
      typeof v.hyperlink === 'string' ? v.hyperlink.replace(/^(?:mailto|tel):/i, '') : '';
    return !text || link.includes(text) ? link || text : text;
  }
  return 'text' in v ? cellText(v.text) : '';
}

/** A workbook's sheets that can be seen, as rows. */
export async function readWorkbook(
  bytes: Buffer
): Promise<Array<{ name: string; table: TableData }>> {
  const { Workbook } = await import('exceljs');
  const book = new Workbook();
  try {
    await book.xlsx.load(bytes as unknown as Parameters<typeof book.xlsx.load>[0]);
  } catch {
    throw new UnreadableFile(
      'This Excel file can’t be opened. Open it in Excel, save it again as .xlsx, then add the new copy.'
    );
  }
  const sheets = book.worksheets.filter((s) => !s.state || s.state === 'visible');
  const out: Array<{ name: string; table: TableData }> = [];
  for (const sheet of sheets) {
    const rows: Array<{ row: number; cells: string[] }> = [];
    const problems: RowProblem[] = [];
    sheet.eachRow({ includeEmpty: false }, (row, number) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: false }, (cell, column) => {
        if (column > IMPORT_LIMITS.columns * 2) return;
        // A value merged down several rows is for each of them. One merged
        // across columns is only for the first.
        const master = cell.master;
        if (master && master.address !== cell.address && master.col !== cell.col) return;
        const text = cellText(master ? master.value : cell.value);
        if (text === null) {
          problems.push({
            row: number,
            message: `Cell ${cell.address} has an Excel error, so it was left out.`,
          });
        }
        cells[column - 1] = text ?? '';
      });
      rows.push({ row: number, cells: Array.from(cells, (c) => c ?? '') });
    });
    const table = makeTable(rows, problems);
    if (table.rows.length > 0) out.push({ name: sheet.name, table });
  }
  if (out.length === 0) throw new UnreadableFile('This Excel file has nothing in it.');
  return out;
}

// ── JSON ──────────────────────────────────────────────────────────────

type Entry = Record<string, unknown>;
const isEntry = (v: unknown): v is Entry =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** "walkInDate" and "walk_in_date" as "walk in date" */
const readable = (key: string): string =>
  key
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/[_.-]+/g, ' ')
    .trim();

/** Lists in a post that are its roles, so each becomes a row */
const ROLES = /^(?:roles?|positions?|openings?|jobs?|vacanc(?:y|ies)|designations?)$/i;

function flatten(entry: Entry, name = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(entry)) {
    const label = [name, readable(key)].filter(Boolean).join(' ');
    if (Array.isArray(value)) {
      out.set(
        label,
        value
          .map((v) =>
            isEntry(v)
              ? [...flatten(v)].map(([k, t]) => `${k}: ${t}`).join(', ')
              : (cellText(v) ?? '')
          )
          .filter(Boolean)
          .join(isEntry(value[0]) ? '\n' : ', ')
      );
    } else if (isEntry(value)) {
      flatten(value, label).forEach((text, sub) => out.set(sub, text));
    } else out.set(label, cellText(value) ?? '');
  }
  return out;
}

/** A JSON list of posts, as a sheet with a heading for each field. */
export function readJson(text: string): TableData {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new UnreadableFile(
      'This JSON file has a mistake in it, so it can’t be read. Check it, then add it again.'
    );
  }
  const lists = Array.isArray(data)
    ? [data]
    : isEntry(data)
      ? Object.values(data).filter((v): v is unknown[] => Array.isArray(v) && v.length > 0)
      : [];
  const list = lists.find((l) => l.some(isEntry)) ?? lists[0];
  if (!list || list.length === 0) {
    throw new UnreadableFile('This JSON file has no list of posts in it.');
  }

  const rows: Array<Map<string, string>> = list.flatMap((item, i) => {
    if (!isEntry(item)) return [new Map([['message', cellText(item) ?? '']])];
    const roles = Object.entries(item).find(
      ([key, value]) => ROLES.test(key) && Array.isArray(value) && value.some(isEntry)
    );
    if (!roles) return [flatten(item)];
    const [key, value] = roles as [string, unknown[]];
    const { [key]: _, ...post } = item;
    // Rows with the same group become one post
    return value.filter(isEntry).map((role) => {
      const row = flatten(post);
      if (!row.has('group')) row.set('group', String(i + 1));
      flatten(role).forEach((t, label) => row.set(label, t));
      return row;
    });
  });
  const headings = [...new Set(rows.flatMap((row) => [...row.keys()]))];
  return makeTable([
    { row: 0, cells: headings },
    ...rows.map((row, i) => ({ row: i + 1, cells: headings.map((h) => row.get(h) ?? '') })),
  ]);
}
