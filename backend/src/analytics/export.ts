/**
 * An Analytics page as a file: one tab as CSV, or every tab the person may
 * open as an Excel workbook, a sheet for each. The same blocks as the page.
 */
import { safeCsvCell } from '../utils/whatsapp-csv';
import type { Block, CellValue, Unit } from './blocks';
import type { Period } from './period';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const UNIT_NAME: Record<Unit, string> = {
  count: '',
  percent: '%',
  rupees: 'rupees',
  paise: 'rupees',
  hours: 'hours',
  days: 'days',
  seconds: 'seconds',
  score: 'out of 100',
  rating: 'out of 5',
};

/** A number as a spreadsheet wants it: money in rupees, no long tails */
function figure(value: number | null | undefined, unit: Unit = 'count'): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const n = unit === 'paise' ? value / 100 : value;
  return Math.round(n * 100) / 100;
}

const headed = (label: string, unit?: Unit) =>
  unit && UNIT_NAME[unit] ? `${label} (${UNIT_NAME[unit]})` : label;

/** "24 Dec 2026, 3:05 pm", India time */
export const inIndia = (at: Date | string): string =>
  new Date(at).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

type Cell = string | number | null;
export interface Sheet {
  title: string;
  note?: string;
  columns: string[];
  rows: Cell[][];
}

/** A block as rows and columns; null for one that has nothing to put in a file */
export function sheetOf(block: Block, p: Period): Sheet | null {
  const base = { title: block.title, note: block.text };
  switch (block.kind) {
    case 'tiles':
      return {
        ...base,
        columns: ['Figure', 'This period', 'Before', 'Unit', 'Note'],
        rows: block.tiles.map((t) => [
          t.label,
          figure(t.value, t.unit),
          figure(t.before, t.unit),
          t.unit ? UNIT_NAME[t.unit] : '',
          t.note ?? '',
        ]),
      };
    case 'trend': {
      const compared = block.series.filter((s) => s.before);
      return {
        ...base,
        columns: [
          p.by === 'day' ? 'Day' : p.by === 'week' ? 'Week' : 'Month',
          ...block.series.map((s) => headed(s.label, block.unit)),
          ...compared.map((s) => `${headed(s.label, block.unit)}, before`),
        ],
        rows: p.buckets.map((b, i) => [
          b.label,
          ...block.series.map((s) => figure(s.points[i], block.unit)),
          ...compared.map((s) => figure(s.before?.[i], block.unit)),
        ]),
      };
    }
    case 'bars': {
      const compared = block.rows.some((r) => typeof r.before === 'number');
      const marked = block.rows.some((r) => r.mark);
      const noted = block.rows.some((r) => r.note);
      return {
        ...base,
        columns: [
          'Name',
          headed(block.valueName, block.unit),
          ...(compared ? ['Before'] : []),
          ...(marked ? ['On your profile'] : []),
          ...(noted ? ['Note'] : []),
        ],
        rows: block.rows.map((r) => [
          r.label,
          figure(r.value, block.unit),
          ...(compared ? [figure(r.before, block.unit)] : []),
          ...(marked ? [r.mark === 'have' ? 'Yes' : 'No'] : []),
          ...(noted ? [r.note ?? ''] : []),
        ]),
      };
    }
    case 'columns':
      return {
        ...base,
        columns: ['Group', headed(block.valueName, block.unit)],
        rows: block.rows.map((r) => [r.label, figure(r.value, block.unit)]),
      };
    case 'split':
      return {
        ...base,
        columns: ['Part', block.valueName],
        rows: block.parts.map((r) => [r.label, r.value]),
      };
    case 'funnel': {
      const first = block.steps[0]?.value ?? 0;
      return {
        ...base,
        columns: ['Step', 'How many', 'Of the first step (%)'],
        rows: block.steps.map((s) => [
          s.label,
          s.value,
          first ? figure((s.value / first) * 100) : null,
        ]),
      };
    }
    case 'hours': {
      const at = new Map(block.cells.map((c) => [`${c.dow}:${c.hour}`, c.value]));
      return {
        ...base,
        columns: [
          'Day',
          ...Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`),
        ],
        rows: block.cells.length
          ? DAYS.map((day, i) => [
              day,
              ...Array.from({ length: 24 }, (_, h) => at.get(`${i + 1}:${h}`) ?? 0),
            ])
          : [],
      };
    }
    case 'table':
      return {
        ...base,
        columns: block.columns.map((c) => headed(c.label, c.unit)),
        rows: block.rows.map((r) =>
          block.columns.map((c): Cell => {
            const v: CellValue = r[c.key] ?? null;
            if (c.date && typeof v === 'string') return inIndia(v);
            return typeof v === 'number' ? figure(v, c.unit) : v;
          })
        ),
      };
    case 'pay':
      return {
        ...base,
        columns: [
          'Group',
          'A quarter pay less than',
          'Middle',
          'A quarter pay more than',
          'Yours',
          'Note',
        ],
        rows: block.rows.map((r) => [
          r.label,
          figure(r.low),
          figure(r.median),
          figure(r.high),
          r.mark
            ? r.mark.high && r.mark.high !== r.mark.low
              ? `${figure(r.mark.low)} to ${figure(r.mark.high)}`
              : figure(r.mark.low)
            : null,
          r.note ?? '',
        ]),
      };
    case 'steps':
      return {
        ...base,
        columns: ['What', 'Details'],
        rows: block.items.map((s) => [s.title, s.text]),
      };
    case 'failed':
      return { ...base, note: 'Couldn’t be worked out this time.', columns: [], rows: [] };
  }
}

interface Exported {
  /** "Hire Adda analytics: Employer" */
  title: string;
  period: Period;
  tabs: Array<{ key: string; label: string; blocks: Block[] }>;
}

const spanText = (first: string, last: string) => (first === last ? first : `${first} to ${last}`);
const about = ({ title, period: p }: Exported): Cell[][] => [
  [title],
  ['Period', spanText(p.firstDay, p.lastDay)],
  ['Compared with', p.before ? spanText(p.before.firstDay, p.before.lastDay) : 'Nothing'],
  ['Days are', 'India’s'],
  ['Made', inIndia(p.now)],
];

export function toCsv(e: Exported): string {
  const line = (cells: Cell[]) => cells.map(safeCsvCell).join(',');
  const lines = about(e).map(line);
  for (const tab of e.tabs) {
    for (const block of tab.blocks) {
      const sheet = sheetOf(block, e.period);
      if (!sheet || (!sheet.rows.length && !sheet.note)) continue;
      lines.push('', line([sheet.title]));
      if (sheet.note) lines.push(line([sheet.note]));
      if (sheet.rows.length) lines.push(line(sheet.columns), ...sheet.rows.map(line));
      else lines.push(line(['Nothing in this period']));
    }
  }
  // The mark at the front has Excel read ₹ and ’ as they are
  return `${String.fromCharCode(0xfeff)}${lines.join('\r\n')}\r\n`;
}

const HEAD = 'FFE8EEF7';
/** Excel allows 31 letters in a sheet's name, and not these */
const sheetName = (label: string) => label.replace(/[\\/*?:[\]]/g, ' ').slice(0, 31);

export async function toXlsx(e: Exported): Promise<Buffer> {
  const ExcelJS = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.creator = 'Hire Adda';
  book.created = e.period.now;
  const first = book.addWorksheet('About');
  for (const row of about(e)) first.addRow(row);
  first.getRow(1).font = { bold: true, size: 14 };
  first.getColumn(1).width = 20;
  first.getColumn(2).width = 44;

  for (const tab of e.tabs) {
    const page = book.addWorksheet(sheetName(tab.label));
    const widths: number[] = [];
    const wide = (cells: Cell[]) =>
      cells.forEach((c, i) => {
        widths[i] = Math.min(48, Math.max(widths[i] ?? 10, String(c ?? '').length + 2));
      });
    for (const block of tab.blocks) {
      const sheet = sheetOf(block, e.period);
      if (!sheet) continue;
      page.addRow([sheet.title]).font = { bold: true, size: 13 };
      if (sheet.note) {
        page.addRow([sheet.note]).font = { italic: true, color: { argb: 'FF666666' } };
      }
      if (sheet.rows.length) {
        const head = page.addRow(sheet.columns);
        head.font = { bold: true };
        head.eachCell((cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
        });
        wide(sheet.columns);
        for (const row of sheet.rows) {
          // Text is written as text: a name that begins with "=" is never a formula
          page.addRow(row);
          wide(row);
        }
      } else if (block.kind !== 'failed') {
        page.addRow(['Nothing in this period']);
      }
      page.addRow([]);
    }
    widths.forEach((w, i) => {
      page.getColumn(i + 1).width = w;
    });
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** "hire-adda-analytics-jobs-2026-11-25-to-2026-12-24.csv" */
export const fileNameOf = (what: string, p: Period, format: 'csv' | 'xlsx'): string =>
  `hire-adda-analytics-${what}-${p.firstDay}-to-${p.lastDay}.${format}`;
