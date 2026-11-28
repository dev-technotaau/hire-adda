/**
 * Exporting an Assisted Hiring request's delivered candidates (27 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The employer's team takes what was delivered away from Hire Adda:
 * - CSV: one row per delivered candidate, by role, with everything the
 *   request page shows (details, contacts, their verdict and note);
 * - ZIP: the CVs, stamped as the page's downloads are ("Shared by Hire Adda
 *   with <company>"), one folder per role.
 * Both for the whole request or one role. Only delivered candidates, only
 * the request's own company (the employer service checks access).
 *
 * The ZIP is built one CV at a time and streamed, never held whole: a Word
 * CV is converted through the shared Chromium, so builds are limited (two at
 * once on this server, a set number of CVs each) to keep the VPS calm.
 */
import type { Response } from 'express';
import { AssistedHiringActor } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../exceptions';
import type { EmployerContext } from './employer-context.service';
import { getEmployerRequest, recordEvent } from './assisted-hiring.service';
import { getAssistedHiringSettings } from './assisted-hiring-settings.service';
import { readProfileCv } from './assisted-hiring-files';
import { requestUrl } from './assisted-hiring-notify';

/** Most CVs one ZIP holds (a bigger request downloads role by role) */
export const MAX_ZIP_CVS = 100;
/** ZIPs built at once on this server */
const MAX_ZIP_BUILDS = 2;
let zipBuilds = 0;

const VERDICT: Record<string, string> = {
  INTERESTED: 'Interested',
  NOT_A_FIT: 'Not a fit',
  HIRED: 'Hired',
};

/** A CSV cell: quoted when needed, and never read as a formula by a spreadsheet */
function cell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const day = (d: Date | string | null | undefined) =>
  d
    ? new Date(d).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      })
    : '';

/** A name safe in a file or folder name */
const safe = (s: string, fallback: string) =>
  s
    .replace(/[^\p{L}\p{N} ._()-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || fallback;

type RequestView = Awaited<ReturnType<typeof getEmployerRequest>>;

function pickRole(view: RequestView, roleId?: string | null) {
  if (!roleId) return null;
  const role = view.roles.find((r) => r.id === roleId);
  if (!role) throw new AppError('Role not found', 404, 'ROLE_NOT_FOUND');
  return role;
}

/**
 * Who took the candidates away, in the request's history for the team: a
 * download carries their contacts, so it never goes unrecorded.
 */
const recordExport = (
  view: RequestView,
  userId: string,
  role: { title: string } | null,
  data: { format: 'CSV' | 'ZIP'; count: number; missing?: number; part?: number; parts?: number }
) =>
  recordEvent({
    requestId: view.id,
    action: 'EXPORTED',
    actor: AssistedHiringActor.EMPLOYER,
    actorUserId: userId,
    data: { ...data, role: role?.title ?? null },
  });

const stem = (view: RequestView, role: { title: string } | null) =>
  `${safe(view.reference ?? view.id.slice(0, 8), 'Request')}${role ? ` - ${safe(role.title, 'Role')}` : ''}`;

/** The delivered candidates as CSV (one role's, or all) */
export async function deliveredCandidatesCsv(args: {
  userId: string;
  ctx: EmployerContext | null;
  requestId: string;
  roleId?: string | null;
}): Promise<{ fileName: string; body: string; count: number }> {
  const view = await getEmployerRequest(args.userId, args.ctx, args.requestId);
  const role = pickRole(view, args.roleId);
  const roles = new Map(view.roles.map((r) => [r.id, r]));
  const rows = view.profiles.filter((p) => !role || p.roleId === role.id);
  if (rows.length === 0) {
    throw new AppError('Nothing has been delivered here yet.', 404, 'NOTHING_DELIVERED');
  }
  const header = [
    'Role',
    'Level',
    'Candidate',
    'Source',
    'Current role',
    'Experience',
    'Location',
    'Skills',
    'Qualification',
    'Current company',
    'Current CTC',
    'Expected CTC',
    'Notice period',
    'Screening by Hire Adda',
    'Email',
    'Phone',
    'Batch',
    'Delivered on',
    'Your verdict',
    'Your note',
    "Specialist's note",
    'CV',
  ];
  const link = requestUrl(view.id);
  const lines = rows.map((p) => {
    const r = p.roleId ? roles.get(p.roleId) : undefined;
    return [
      r?.title || view.roleTitle,
      r?.levelLabel ?? '',
      p.candidateName,
      p.origin === 'HIRE_ADDA' ? 'Hire Adda' : 'Sourced by Hire Adda',
      p.candidateHeadline,
      p.candidateExperience,
      p.candidateLocation,
      (p.candidateSkills ?? []).join(', '),
      p.qualification,
      p.currentCompany,
      p.currentCtc,
      p.expectedCtc,
      p.noticePeriod,
      (p.screening ?? []).join('; '),
      p.candidateEmail,
      p.candidatePhone,
      p.deliveryBatch,
      day(p.deliveredAt),
      p.employerStatus ? (VERDICT[p.employerStatus] ?? p.employerStatus) : '',
      p.employerNote,
      p.notes,
      p.cvAvailable ? `On Hire Adda: ${link}` : (p.cvLink ?? ''),
    ]
      .map(cell)
      .join(',');
  });
  // A byte-order mark so spreadsheets read it as UTF-8 (names, the rupee sign)
  const body = String.fromCharCode(0xfeff) + [header.map(cell).join(','), ...lines].join('\r\n');
  await recordExport(view, args.userId, role, { format: 'CSV', count: rows.length });
  return { fileName: `${stem(view, role)} - candidates.csv`, body, count: rows.length };
}

/**
 * The delivered candidates' CVs as a ZIP, streamed to `res`: one folder per
 * role, each CV stamped as the page's downloads are. A CV that can't be read
 * is listed in a note inside rather than failing the download.
 */
export async function streamDeliveredCvs(
  args: {
    userId: string;
    ctx: EmployerContext | null;
    requestId: string;
    roleId?: string | null;
    /** Past 100 CVs: which hundred (1 = the first) */
    part?: number | null;
  },
  res: Response
): Promise<void> {
  const view = await getEmployerRequest(args.userId, args.ctx, args.requestId);
  const role = pickRole(view, args.roleId);
  const all = view.profiles.filter((p) => p.cvAvailable && (!role || p.roleId === role.id));
  if (all.length === 0) {
    throw new AppError('There are no CVs to download here yet.', 404, 'NO_CVS');
  }
  const parts = Math.ceil(all.length / MAX_ZIP_CVS);
  if (parts > 1 && !args.part) {
    throw new AppError(
      `That is ${all.length} CVs, more than one download holds (${MAX_ZIP_CVS}). Download them in ${parts} parts.`,
      413,
      'TOO_MANY_CVS'
    );
  }
  const part = parts > 1 ? (args.part ?? 1) : 1;
  if (part > parts) throw new AppError('There is no such part.', 404, 'NO_CVS');
  const offset = (part - 1) * MAX_ZIP_CVS;
  const chosen = all.slice(offset, offset + MAX_ZIP_CVS);
  if (zipBuilds >= MAX_ZIP_BUILDS) {
    throw new AppError(
      'Other downloads are being prepared right now. Please try again in a minute.',
      429,
      'ZIP_BUSY'
    );
  }
  zipBuilds += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    zipBuilds -= 1;
  };
  // A download the browser dropped frees its place at once (27 Nov 2026:
  // archiver's finalize() never settles once the response is gone, so the
  // place was held until the pod restarted)
  res.once('close', release);
  try {
    const [settings, rows] = await Promise.all([
      getAssistedHiringSettings(),
      prisma.assistedHiringMatchedProfile.findMany({
        where: {
          id: { in: chosen.map((p) => p.id) },
          requestId: view.id,
          deliveredAt: { not: null },
        },
      }),
    ]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const roles = new Map(view.roles.map((r) => [r.id, r]));
    const archiver = (await import('archiver')).default;
    const archive = archiver('zip', { zlib: { level: 6 } });
    const fileName = `${stem(view, role)} - CVs${parts > 1 ? ` (part ${part} of ${parts})` : ''}.zip`;
    const ascii = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    archive.on('warning', (err) =>
      logger.warn('Assisted hiring ZIP warning', { err: err.message })
    );
    archive.on('error', (err) => {
      logger.error('Assisted hiring ZIP failed', { requestId: view.id, err: err.message });
      res.destroy(err);
    });
    archive.pipe(res);
    // The browser went away: stop building (nothing reads it any more)
    res.once('close', () => {
      if (!res.writableFinished) archive.abort();
    });

    const used = new Set<string>();
    const skipped: string[] = [];
    let n = offset;
    // Recorded once the whole file has reached the browser
    res.once('finish', () => {
      void recordExport(view, args.userId, role, {
        format: 'ZIP',
        count: n - offset,
        ...(skipped.length ? { missing: skipped.length } : {}),
        ...(parts > 1 ? { part, parts } : {}),
      });
    });
    for (const p of chosen) {
      if (res.destroyed) break;
      const row = byId.get(p.id);
      if (!row) continue;
      const r = p.roleId ? roles.get(p.roleId) : undefined;
      const folder = view.roles.length > 1 || role ? safe(r?.title || 'Role', 'Role') : '';
      try {
        const file = await readProfileCv(row, {
          watermark: settings.delivery.watermarkCvs,
          sharedWith: view.company?.name ?? null,
          reference: view.reference,
        });
        // Gone while this CV was read: an aborted archive takes no more
        if (res.destroyed) break;
        n += 1;
        const ext = (file.fileName.match(/\.[A-Za-z0-9]{2,5}$/)?.[0] ?? '.pdf').toLowerCase();
        let name = `${folder ? `${folder}/` : ''}${String(n).padStart(2, '0')} ${safe(p.candidateName, 'Candidate')}${ext}`;
        for (let i = 2; used.has(name); i += 1) name = name.replace(/(\.[a-z0-9]+)$/i, ` (${i})$1`);
        used.add(name);
        archive.append(file.buffer, { name });
      } catch (err) {
        skipped.push(p.candidateName);
        logger.warn('Assisted hiring ZIP: a CV was left out', {
          profileId: p.id,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
    if (res.destroyed) return;
    if (skipped.length) {
      archive.append(
        `These CVs couldn't be added just now. Download them from the request page:\r\n${skipped.map((s) => `- ${s}`).join('\r\n')}\r\n\r\n${requestUrl(view.id)}\r\n`,
        { name: 'MISSING CVs.txt' }
      );
    }
    const finished = archive.finalize();
    // A failure is the 'error' handler's above; a dropped response ends the wait
    finished.catch(() => {});
    await Promise.race([finished, new Promise<void>((resolve) => res.once('close', resolve))]);
  } finally {
    release();
  }
}
