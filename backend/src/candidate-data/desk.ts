/**
 * The candidate data desk (9 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Hire Adda's team takes candidate data offline from here: find candidates
 * (name, skills, place, experience, notice, education, activity...), tick
 * the ones wanted or take everyone who matches up to a number, choose the
 * fields, and download them as CSV, Excel, JSON or PDF, or their CVs together
 * in one ZIP. Page: /super-admin/candidate-data; routes:
 * routes/super-admin-candidate-data.routes.ts; role: Candidate Data
 * Specialist (services/permission.service.ts).
 *
 * Permissions `candidate_data.*`: `view` the search and the preview,
 * `private` contact details, salary and personal details (and searching by
 * email or phone), `export` the data files, `cvs` the CV bundle. Each export
 * is in the audit trail (CANDIDATE_DATA_EXPORTED, CANDIDATE_DATA_CVS_EXPORTED)
 * with its filters, fields and counts; each search is a staff read
 * (audit/reads.ts).
 *
 * Bounds: the frontend's proxy holds a download in memory and its ingress
 * gives up on a minute without bytes, so a file is at most 20,000 candidates
 * (1,000 in a PDF) and a CV bundle at most 200 CVs (30 watermarked), 60 MB
 * and about 40 seconds of gathering; what didn't fit is listed in the
 * bundle's README.
 */
import path from 'path';
import archiver from 'archiver';
import ExcelJS from 'exceljs';
import {
  EducationLevel,
  ExperienceLevel,
  JobType,
  NoticePeriod,
  OpenToWorkStatus,
  type Prisma,
  WorkMode,
  WorkStatus,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError, BadRequestError } from '../exceptions';
import { safeCsvCell } from '../utils/whatsapp-csv';
import { fetchResumeBuffer, watermarkResume } from '../services/resume-watermark.service';
import {
  MAX_PAGE_SIZE,
  MAX_SELECTED,
  SORTS,
  candidateOrder,
  candidateWhere,
  filtersInUse,
  type CandidateFilter,
  type CandidateSort,
} from './filters';
import { placeListDecisions } from '../services/places/list-decisions';
import {
  EDUCATION_LABEL,
  FIELDS,
  GROUPS,
  NOTICE_LABEL,
  PRESETS,
  day,
  isPrivateField,
  resolveFields,
  selectFor,
  words,
  type CandidateRecord,
  type Cell,
  type FieldDef,
} from './fields';

export const LIMITS = {
  /** Candidates in one data file */
  rows: 20_000,
  /** Candidates in one PDF (a card each) */
  pdfRows: 1_000,
  /** CVs in one bundle, as uploaded */
  cvs: 200,
  /** CVs in one bundle when watermarked: each is stamped, a Word file converted first */
  watermarkedCvs: 30,
  /** What one bundle may hold */
  bundleMb: 60,
  /** Candidates ticked by hand in one export */
  selected: MAX_SELECTED,
  /** Candidates on one search page */
  pageSize: MAX_PAGE_SIZE,
} as const;

const BUNDLE_BYTES = LIMITS.bundleMb * 1024 * 1024;
const FULL = `Left out: the bundle reached ${LIMITS.bundleMb} MB (make another for the rest)`;
/** Time to gather a bundle's CVs, under the ingress's quiet minute */
const BUNDLE_MS = 40_000;
const BATCH = 500;
/** Excel keeps at most 32,767 characters in a cell */
const XLSX_CELL_MAX = 32_000;

export type ExportFormat = 'csv' | 'xlsx' | 'json' | 'pdf';
export type CvKind = 'uploaded' | 'built' | 'any';

export interface Who {
  canPrivate: boolean;
}

export interface FileOut {
  buffer: Buffer;
  mime: string;
  filename: string;
}

const MIME: Record<ExportFormat | 'zip', string> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  json: 'application/json; charset=utf-8',
  pdf: 'application/pdf',
  zip: 'application/zip',
};

const stamp = () => day(new Date()) ?? new Date().toISOString().slice(0, 10);

const nameOf = (u: { firstName: string | null; lastName: string | null }) =>
  [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || null;

// ═══════════════════════════════════════════════════════════════════════
// What the page offers
// ═══════════════════════════════════════════════════════════════════════

const choices = <E extends Record<string, string>>(
  e: E,
  label: (v: string) => string | null = words
) => Object.values(e).map((value) => ({ value, label: label(value) ?? value }));

/** The fields, sets, filter choices and limits, as this admin may use them. */
export function deskOptions(can: { private: boolean; export: boolean; cvs: boolean }) {
  const usable = (f: FieldDef) => can.private || !isPrivateField(f);
  return {
    groups: GROUPS.map((g) => ({
      key: g.key,
      label: g.label,
      private: 'private' in g && g.private === true,
      fields: FIELDS.filter((f) => f.group === g.key).map((f) => ({
        key: f.key,
        label: f.label,
        essential: f.essential === true,
        private: isPrivateField(f),
      })),
    })),
    presets: PRESETS.map((p) => ({
      ...p,
      fields: p.fields.filter((k) => {
        const f = FIELDS.find((x) => x.key === k);
        return !!f && usable(f);
      }),
    })),
    choices: {
      noticePeriods: choices(NoticePeriod, (v) => NOTICE_LABEL[v] ?? words(v)),
      workStatuses: choices(WorkStatus),
      openToWork: choices(OpenToWorkStatus),
      educationLevels: choices(EducationLevel, (v) => EDUCATION_LABEL[v] ?? words(v)),
      experienceLevels: choices(ExperienceLevel),
      jobTypes: choices(JobType),
      workModes: choices(WorkMode),
    },
    sorts: Object.entries(SORTS).map(([value, label]) => ({ value, label })),
    limits: LIMITS,
    can,
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Search
// ═══════════════════════════════════════════════════════════════════════

const LIST_SELECT = {
  userId: true,
  headline: true,
  currentRole: true,
  currentCompany: true,
  currentLocation: true,
  city: true,
  state: true,
  experienceYears: true,
  skills: true,
  noticePeriod: true,
  openToWork: true,
  profileCompleteness: true,
  resume: true,
  generatedResumeUrl: true,
  user: {
    select: {
      firstName: true,
      lastName: true,
      email: true,
      mobileNumber: true,
      avatar: true,
      isActive: true,
      isSuspended: true,
      createdAt: true,
      lastActiveAt: true,
    },
  },
} satisfies Prisma.CandidateProfileSelect;

type ListRecord = Prisma.CandidateProfileGetPayload<{ select: typeof LIST_SELECT }>;

const SKILLS_SHOWN = 8;

function deskRow(r: ListRecord, canPrivate: boolean) {
  return {
    userId: r.userId,
    name: nameOf(r.user),
    avatar: r.user.avatar,
    headline: r.headline,
    currentRole: r.currentRole,
    currentCompany: r.currentCompany,
    location: r.currentLocation ?? ([r.city, r.state].filter(Boolean).join(', ') || null),
    experienceYears: Math.round(r.experienceYears * 10) / 10,
    skills: r.skills.slice(0, SKILLS_SHOWN),
    moreSkills: Math.max(0, r.skills.length - SKILLS_SHOWN),
    noticePeriod: r.noticePeriod ? (NOTICE_LABEL[r.noticePeriod] ?? words(r.noticePeriod)) : null,
    openToWork: words(r.openToWork),
    completeness: r.profileCompleteness,
    cv: r.resume ? ('uploaded' as const) : r.generatedResumeUrl ? ('built' as const) : null,
    registeredAt: r.user.createdAt.toISOString(),
    lastActiveAt: r.user.lastActiveAt?.toISOString() ?? null,
    status: r.user.isSuspended
      ? ('Suspended' as const)
      : r.user.isActive
        ? ('Active' as const)
        : ('Deactivated' as const),
    // Only with the private-details grant: the key is absent otherwise
    ...(canPrivate ? { email: r.user.email, mobile: r.user.mobileNumber } : {}),
  };
}

export type DeskRow = ReturnType<typeof deskRow>;

export async function searchCandidates(args: {
  filter: CandidateFilter;
  sort?: CandidateSort;
  page: number;
  limit: number;
  canPrivate: boolean;
}) {
  // Staff's merges in the Places list: other names for places (the Locations filter)
  if (args.filter.locations?.length) await placeListDecisions();
  const where = candidateWhere(args.filter, { canPrivate: args.canPrivate });
  const limit = Math.min(Math.max(1, args.limit), MAX_PAGE_SIZE);
  const page = Math.max(1, args.page);
  const [total, rows] = await Promise.all([
    prisma.candidateProfile.count({ where }),
    prisma.candidateProfile.findMany({
      where,
      orderBy: candidateOrder(args.sort),
      skip: (page - 1) * limit,
      take: limit,
      select: LIST_SELECT,
    }),
  ]);
  return {
    items: rows.map((r) => deskRow(r, args.canPrivate)),
    total,
    page,
    limit,
    pages: Math.max(1, Math.ceil(total / limit)),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// Reading the candidates for an export
// ═══════════════════════════════════════════════════════════════════════

export interface Selection {
  filter: CandidateFilter;
  /** Candidates ticked by hand (user ids): only these, still within the filter */
  ids?: string[];
  sort?: CandidateSort;
}

/** The fields asked for; an unknown or private one (without the grant) refuses the export. */
function checkedFields(keys: string[], canPrivate: boolean): FieldDef[] {
  const { fields, unknown, refused } = resolveFields(keys, canPrivate);
  if (unknown.length) {
    throw new BadRequestError(`Unknown fields: ${unknown.slice(0, 10).join(', ')}`);
  }
  if (refused.length) {
    throw new AppError(
      `Private details need the "Private details" permission (${refused.join(', ')}).`,
      403,
      'PRIVATE_FIELDS_NOT_ALLOWED'
    );
  }
  if (!fields.length) throw new BadRequestError('Choose at least one field to export.');
  return fields;
}

/**
 * The candidates, in order: their ids first (one query, so a sign-up during
 * the export can't shift a batch), then their records in batches.
 */
async function readCandidates(
  where: Prisma.CandidateProfileWhereInput,
  sort: CandidateSort | undefined,
  take: number,
  fields: FieldDef[],
  onBatch: (records: CandidateRecord[]) => void | Promise<void>
): Promise<number> {
  const ordered = await prisma.candidateProfile.findMany({
    where,
    orderBy: candidateOrder(sort),
    take,
    select: { id: true },
  });
  const select = selectFor(fields);
  let read = 0;
  for (let i = 0; i < ordered.length; i += BATCH) {
    const ids = ordered.slice(i, i + BATCH).map((r) => r.id);
    const found = (await prisma.candidateProfile.findMany({
      where: { id: { in: ids } },
      select,
    })) as unknown as CandidateRecord[];
    const byId = new Map(found.map((r) => [r.id, r]));
    // In the export's order; anyone deleted since the first query is skipped
    const batch = ids.map((id) => byId.get(id)).filter((r): r is CandidateRecord => !!r);
    read += batch.length;
    await onBatch(batch);
  }
  return read;
}

const cellsOf = (r: CandidateRecord, fields: FieldDef[]): Record<string, Cell> =>
  Object.fromEntries(fields.map((f) => [f.key, f.value(r)]));

// ═══════════════════════════════════════════════════════════════════════
// Writing files
// ═══════════════════════════════════════════════════════════════════════

interface Column {
  key: string;
  label: string;
}

interface About {
  title: string;
  matched: number;
  rows: number;
  truncated: boolean;
  filters: Record<string, unknown>;
  selected: number;
}

function aboutLines(a: About): Array<[string, string]> {
  const filters = Object.entries(a.filters)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
    .join('; ');
  return [
    ['Exported', `${new Date().toISOString()} (Hire Adda candidate data desk)`],
    ['Candidates in this file', String(a.rows)],
    ['Candidates matching', String(a.matched)],
    ['Cut short by the limit', a.truncated ? 'Yes' : 'No'],
    ['Picked by hand', a.selected ? String(a.selected) : 'No (everyone matching)'],
    ['Filters', filters || 'None'],
    [
      'Handle with care',
      'Personal data of Hire Adda candidates: use it only for the purpose it was exported for, keep it off shared drives and delete it when done.',
    ],
  ];
}

function csvFile(columns: Column[], rows: Array<Record<string, Cell>>): Buffer {
  const lines = [columns.map((c) => safeCsvCell(c.label)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => safeCsvCell(row[c.key])).join(','));
  // BOM: Excel on Windows opens UTF-8 (₹, names in any script) correctly
  return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf-8');
}

async function xlsxFile(
  columns: Column[],
  rows: Array<Record<string, Cell>>,
  about: About
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Hire Adda';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet('Candidates', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.columns = columns.map((c) => ({ header: c.label, key: c.key, width: 14 }));
  const widths = columns.map((c) => Math.min(60, Math.max(10, c.label.length + 2)));
  for (const row of rows) {
    const values: Record<string, Cell> = {};
    columns.forEach((c, i) => {
      let v = row[c.key];
      if (typeof v === 'string' && v.length > XLSX_CELL_MAX) v = `${v.slice(0, XLSX_CELL_MAX)}…`;
      values[c.key] = v;
      const len = v == null ? 0 : String(v).length;
      if (len + 2 > widths[i]) widths[i] = Math.min(60, len + 2);
    });
    sheet.addRow(values);
  }
  sheet.columns.forEach((col, i) => {
    col.width = widths[i];
  });
  const head = sheet.getRow(1);
  head.font = { bold: true };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } };
  if (columns.length) {
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  }

  const info = workbook.addWorksheet('About this export');
  info.columns = [
    { header: 'What', key: 'what', width: 26 },
    { header: 'Value', key: 'value', width: 100 },
  ];
  info.getRow(1).font = { bold: true };
  for (const [what, value] of aboutLines(about)) info.addRow({ what, value });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function jsonFile(columns: Column[], rows: Array<Record<string, Cell>>, about: About): Buffer {
  return Buffer.from(
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        source: 'Hire Adda candidate data desk',
        candidates: about.rows,
        matching: about.matched,
        truncated: about.truncated,
        pickedByHand: about.selected,
        filters: about.filters,
        fields: columns,
        rows: rows.map((r) => Object.fromEntries(columns.map((c) => [c.key, r[c.key] ?? null]))),
      },
      null,
      2
    ),
    'utf-8'
  );
}

/** The PDF's built-in font draws Latin text only: ₹ as Rs, anything else it can't as ?. */
const pdfText = (s: string) =>
  s
    .replace(/₹/g, 'Rs ')
    .replace(/[^\t\n\r\u0020-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/g, '?');

/** One card per candidate: the name, then each field that has a value. */
async function pdfFile(
  fields: FieldDef[],
  rows: Array<Record<string, Cell>>,
  about: About
): Promise<Buffer> {
  const PDFDocument = (await import('pdfkit')).default;
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: false });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font('Helvetica-Bold').fontSize(16).fillColor('#111').text(about.title);
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#555')
      .text(
        `Exported ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${about.rows} of ${about.matched} matching candidates${about.truncated ? ' (cut short by the limit)' : ''}`
      );
    doc.moveDown(0.8);

    const nameField = fields.find((f) => f.key === 'name');
    const shown = fields.filter((f) => f !== nameField);
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    rows.forEach((row, i) => {
      // Keep a card's heading with its first lines
      if (doc.y > doc.page.height - doc.page.margins.bottom - 90) doc.addPage();
      const title = (nameField && row.name ? String(row.name) : null) ?? `Candidate ${i + 1}`;
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#111').text(pdfText(title), { width });
      doc.moveDown(0.2);
      for (const f of shown) {
        const v = row[f.key];
        if (v === null || v === undefined || v === '') continue;
        doc
          .font('Helvetica-Bold')
          .fontSize(9)
          .fillColor('#333')
          .text(`${pdfText(f.label)}: `, { continued: true, width })
          .font('Helvetica')
          .fillColor('#111')
          .text(pdfText(String(v)), { width });
      }
      doc.moveDown(0.4);
      const y = doc.y;
      doc
        .moveTo(doc.page.margins.left, y)
        .lineTo(doc.page.margins.left + width, y)
        .strokeColor('#dddddd')
        .stroke();
      doc.moveDown(0.6);
    });
    if (!rows.length) doc.font('Helvetica').fontSize(11).text('No candidates matched.');
    doc.end();
  });
}

async function dataFile(
  format: ExportFormat,
  fields: FieldDef[],
  rows: Array<Record<string, Cell>>,
  about: About,
  extra: Column[] = []
): Promise<Buffer> {
  const columns: Column[] = [...fields.map((f) => ({ key: f.key, label: f.label })), ...extra];
  switch (format) {
    case 'csv':
      return csvFile(columns, rows);
    case 'xlsx':
      return xlsxFile(columns, rows, about);
    case 'json':
      return jsonFile(columns, rows, about);
    case 'pdf':
      return pdfFile(fields, rows, about);
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Data files
// ═══════════════════════════════════════════════════════════════════════

export interface ExportSpec extends Selection {
  fields: string[];
  format: ExportFormat;
  limit: number;
}

export interface ExportResult {
  file: FileOut;
  rows: number;
  matched: number;
  truncated: boolean;
  fields: string[];
  privateFields: string[];
}

export async function exportCandidates(spec: ExportSpec, who: Who): Promise<ExportResult> {
  const fields = checkedFields(spec.fields, who.canPrivate);
  const cap = spec.format === 'pdf' ? LIMITS.pdfRows : LIMITS.rows;
  const limit = Math.min(Math.max(1, spec.limit), cap);
  const where = candidateWhere(spec.filter, { canPrivate: who.canPrivate, ids: spec.ids });
  const matched = await prisma.candidateProfile.count({ where });

  const rows: Array<Record<string, Cell>> = [];
  await readCandidates(where, spec.sort, Math.min(matched, limit), fields, (batch) => {
    for (const r of batch) rows.push(cellsOf(r, fields));
  });

  const truncated = matched > rows.length;
  const about: About = {
    title: 'Hire Adda candidates',
    matched,
    rows: rows.length,
    truncated,
    filters: filtersInUse(spec.filter),
    selected: spec.ids?.length ?? 0,
  };
  const buffer = await dataFile(spec.format, fields, rows, about);
  return {
    file: {
      buffer,
      mime: MIME[spec.format],
      filename: `hire-adda-candidates-${stamp()}.${spec.format}`,
    },
    rows: rows.length,
    matched,
    truncated,
    fields: fields.map((f) => f.key),
    privateFields: fields.filter(isPrivateField).map((f) => f.key),
  };
}

// ═══════════════════════════════════════════════════════════════════════
// CV bundles
// ═══════════════════════════════════════════════════════════════════════

export interface CvBundleSpec extends Selection {
  limit: number;
  /** Which CV: the one uploaded, the one built on Hire Adda, or whichever there is */
  cv: CvKind;
  watermark: boolean;
  /** A sheet of the candidates beside the CVs */
  sheet: 'xlsx' | 'csv' | 'none';
  fields: string[];
}

export interface CvBundleResult {
  file: FileOut;
  candidates: number;
  matched: number;
  cvs: number;
  /** CVs that couldn't be read or stamped */
  failed: number;
  /** Candidates left out by the size or time limit */
  leftOut: number;
  fields: string[];
  privateFields: string[];
}

/** One bundle at a time for each person (on this server): each is heavy. */
const bundling = new Set<string>();

const MIME_EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

/** Characters Windows, macOS or Linux won't take in a file name. */
const UNSAFE_IN_NAMES = '\\/:*?"<>|';

/** A name a file system takes (letters in any script kept; control characters dropped). */
const fileSafe = (s: string) =>
  Array.from(s, (ch) => (ch.charCodeAt(0) < 32 || UNSAFE_IN_NAMES.includes(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'candidate';

interface CvSource {
  url: string;
  mime: string;
  originalName: string;
  size: number | null;
}

function cvOf(r: CandidateRecord, kind: CvKind): CvSource | null {
  const uploaded: CvSource | null = r.resume
    ? {
        url: r.resume,
        mime: r.resumeMimeType || 'application/pdf',
        originalName: r.resumeOriginalName || 'resume.pdf',
        size: r.resumeSize,
      }
    : null;
  const built: CvSource | null = r.generatedResumeUrl
    ? { url: r.generatedResumeUrl, mime: 'application/pdf', originalName: 'resume.pdf', size: null }
    : null;
  if (kind === 'uploaded') return uploaded;
  if (kind === 'built') return built;
  return uploaded ?? built;
}

function extensionOf(cv: CvSource): string {
  const fromName = path.extname(cv.originalName).replace('.', '').toLowerCase();
  if (['pdf', 'doc', 'docx'].includes(fromName)) return fromName;
  return MIME_EXT[cv.mime] ?? 'pdf';
}

/** Run `work` over the items, `size` at a time. */
async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  let next = 0;
  const runners = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await work(item);
    }
  });
  await Promise.all(runners);
}

export async function cvBundle(
  spec: CvBundleSpec,
  who: Who & { adminId: string }
): Promise<CvBundleResult> {
  // No fields chosen for the sheet: the essentials this admin may see
  const sheetKeys = spec.fields.length
    ? spec.fields
    : FIELDS.filter((f) => f.essential && (who.canPrivate || !isPrivateField(f))).map((f) => f.key);
  const sheetFields = spec.sheet === 'none' ? [] : checkedFields(sheetKeys, who.canPrivate);
  if (bundling.has(who.adminId)) {
    throw new AppError(
      'Your last CV bundle is still being made. Try again when it has downloaded.',
      409,
      'BUNDLE_IN_PROGRESS'
    );
  }
  bundling.add(who.adminId);
  try {
    const cap = spec.watermark ? LIMITS.watermarkedCvs : LIMITS.cvs;
    const limit = Math.min(Math.max(1, spec.limit), cap);
    const hasCv: Prisma.CandidateProfileWhereInput =
      spec.cv === 'uploaded'
        ? { resume: { not: null } }
        : spec.cv === 'built'
          ? { generatedResumeUrl: { not: null } }
          : { OR: [{ resume: { not: null } }, { generatedResumeUrl: { not: null } }] };
    const where: Prisma.CandidateProfileWhereInput = {
      AND: [candidateWhere(spec.filter, { canPrivate: who.canPrivate, ids: spec.ids }), hasCv],
    };
    const matched = await prisma.candidateProfile.count({ where });

    const records: CandidateRecord[] = [];
    await readCandidates(where, spec.sort, Math.min(matched, limit), sheetFields, (batch) => {
      records.push(...batch);
    });

    const archive = archiver('zip', { zlib: { level: 6 } });
    const chunks: Buffer[] = [];
    const zipped = new Promise<Buffer>((resolve, reject) => {
      archive.on('data', (c: Buffer) => chunks.push(c));
      archive.on('warning', (err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') reject(err);
      });
      archive.on('error', reject);
      archive.on('end', () => resolve(Buffer.concat(chunks)));
    });
    // Settled below; this only keeps an early failure from going unhandled
    zipped.catch(() => undefined);

    const started = Date.now();
    const width = String(records.length).length;
    const outcome = new Map<string, { file?: string; note?: string }>();
    let bytes = 0;
    let cvs = 0;
    let failed = 0;
    let leftOut = 0;
    let stopped: string | null = null;

    try {
      await pool(
        records.map((r, i) => ({ r, i })),
        spec.watermark ? 2 : 4,
        async ({ r, i }) => {
          if (stopped) {
            leftOut += 1;
            outcome.set(r.id, { note: `Left out: ${stopped}` });
            return;
          }
          if (Date.now() - started > BUNDLE_MS) {
            stopped = 'time ran out for one bundle (make another for the rest)';
            leftOut += 1;
            outcome.set(r.id, { note: `Left out: ${stopped}` });
            return;
          }
          const cv = cvOf(r, spec.cv);
          if (!cv) {
            outcome.set(r.id, { note: 'No CV of the kind asked for' });
            return;
          }
          if (cv.size && bytes + cv.size > BUNDLE_BYTES) {
            leftOut += 1;
            outcome.set(r.id, { note: FULL });
            return;
          }
          try {
            let buffer = await fetchResumeBuffer(cv.url);
            let ext = extensionOf(cv);
            if (spec.watermark) {
              const stamped = await watermarkResume(buffer, cv.mime, cv.originalName);
              buffer = stamped.buffer;
              ext = stamped.extension;
            }
            if (bytes + buffer.length > BUNDLE_BYTES) {
              leftOut += 1;
              outcome.set(r.id, { note: FULL });
              return;
            }
            bytes += buffer.length;
            const number = String(i + 1).padStart(width, '0');
            const file = `CVs/${number} ${fileSafe(nameOf(r.user) ?? 'candidate')}.${ext}`;
            archive.append(buffer, { name: file });
            cvs += 1;
            outcome.set(r.id, { file });
          } catch (err) {
            failed += 1;
            // (The watermark service's AppError is middleware/error's, not this one)
            const why =
              (err as { code?: unknown }).code === 'WATERMARK_UNSUPPORTED_FORMAT'
                ? 'Not included: this file type can’t be watermarked (old .doc)'
                : 'Not included: the CV file couldn’t be read';
            outcome.set(r.id, { note: why });
            logger.warn('Candidate data CV bundle: a CV was skipped', {
              profileId: r.id,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      );

      const rows = records.map((r) => ({
        ...cellsOf(r, sheetFields),
        cvFile: outcome.get(r.id)?.file ?? null,
        cvNote: outcome.get(r.id)?.note ?? null,
      }));
      const about: About = {
        title: 'Hire Adda candidates and their CVs',
        matched,
        rows: records.length,
        truncated: matched > records.length,
        filters: filtersInUse(spec.filter),
        selected: spec.ids?.length ?? 0,
      };
      if (spec.sheet !== 'none') {
        const sheet = await dataFile(spec.sheet, sheetFields, rows, about, [
          { key: 'cvFile', label: 'CV file' },
          { key: 'cvNote', label: 'Note' },
        ]);
        archive.append(sheet, { name: `candidates.${spec.sheet}` });
      }
      const notes = records
        .map((r) => ({ r, note: outcome.get(r.id)?.note }))
        .filter((x): x is { r: CandidateRecord; note: string } => !!x.note)
        .map((x) => `- ${nameOf(x.r.user) ?? x.r.userId}: ${x.note}`);
      const lines = [
        'Hire Adda candidate CVs',
        '',
        ...aboutLines(about).map(([k, v]) => `${k}: ${v}`),
        `CVs in this bundle: ${cvs}${spec.watermark ? ' (watermarked)' : ' (as uploaded)'}`,
        ...(notes.length ? ['', 'Not in this bundle:', ...notes] : []),
        '',
      ];
      archive.append(lines.join('\r\n'), { name: 'README.txt' });
      await archive.finalize();
    } catch (err) {
      // Nothing half-made is kept or sent
      archive.abort();
      throw err;
    }
    const buffer = await zipped;

    return {
      file: { buffer, mime: MIME.zip, filename: `hire-adda-cvs-${stamp()}.zip` },
      candidates: records.length,
      matched,
      cvs,
      failed,
      leftOut,
      fields: sheetFields.map((f) => f.key),
      privateFields: sheetFields.filter(isPrivateField).map((f) => f.key),
    };
  } finally {
    bundling.delete(who.adminId);
  }
}
