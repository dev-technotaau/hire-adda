import type { Job } from 'bullmq';
import logger from '../config/logger';
import { collectUserData } from '../services/data-export.service';
import {
  deleteOldExports,
  EXPORT_DELETE_DAYS,
  exportKey,
  exportPagePath,
  newExportId,
} from '../services/data-export-files';
import { emailQueue } from './email.queue';
import { prisma } from '../config/prisma';
import {
  userDataExportReady,
  candidateExportReady,
  resumeExportReady,
} from '../templates/email/data-export';
import { notificationService } from '../services/notification.service';
import { NotificationType } from '@prisma/client';
import { istDate } from '../utils/ist-time';

const APP_URL = (process.env.FRONTEND_URL || 'https://hireadda.in').replace(/\/+$/, '');

/**
 * WhatsApp that an export went to the person's email (data_export_ready),
 * through the notification service: verified number, WhatsApp setting, inbox
 * opt-outs. Fire-and-forget.
 */
function notifyExportReady(userId: string, exportType: string, appUrl: string): void {
  void import('../templates/whatsapp')
    .then(({ dataExportReadyWhatsapp }) =>
      notificationService.sendWhatsappTemplate(
        userId,
        dataExportReadyWhatsapp(exportType, appUrl),
        {
          category: 'export',
          method: 'handleDataExport',
        }
      )
    )
    .catch((err) => logger.error('Failed to enqueue WhatsApp data export ready', err));
}

interface DataExportJob {
  userId: string;
  email?: string;
  exportType: 'USER_DATA' | 'CANDIDATE_EXPORT' | 'RESUME_EXPORT';
  format?: 'csv' | 'xlsx' | 'json';
  candidateIds?: string[];
  /** Requester's role — admins bypass the contact paywall in exports. */
  requesterRole?: string;
}

export async function handleDataExport(job: Job<DataExportJob>) {
  const TIMEOUT_MS = 120_000;
  const timeoutId = setTimeout(() => {
    /* safety net */
  }, TIMEOUT_MS);
  try {
    const { userId, email, exportType, format, candidateIds } = job.data;
    logger.info(`Processing ${exportType} export for user ${userId}`);

    const processExport = async () => {
      switch (exportType) {
        case 'USER_DATA': {
          const data = await collectUserData(userId);
          const jsonStr = JSON.stringify(data, null, 2);

          const exportEmail = userDataExportReady(data.exportedAt);
          await emailQueue.add('send-email', {
            to: email!,
            subject: exportEmail.subject,
            html: exportEmail.html,
            attachments: [
              {
                filename: `hire-adda-data-export-${new Date().toISOString().split('T')[0]}.json`,
                content: jsonStr,
                contentType: 'application/json',
              },
            ],
          });

          notificationService
            .send({
              userId,
              title: 'Data Export Ready',
              message: 'Your personal data export has been sent to your email.',
              type: NotificationType.SUCCESS,
              category: 'export',
              // Role-less: proxy.ts sends each role to its own settings page
              link: '/settings',
              // Pushed too (11 Nov 2026): they asked for it and may have left the page
              channels: ['in_app', 'fcm', 'web_push'],
            })
            .catch(() => {});

          // Also notify via WhatsApp (fire-and-forget)
          notifyExportReady(userId, 'account data', `${APP_URL}/settings`);

          logger.info(`User data export completed and emailed for user ${userId}`);
          return { success: true };
        }

        case 'CANDIDATE_EXPORT': {
          if (!candidateIds || candidateIds.length === 0) {
            throw new Error('candidateIds required for CANDIDATE_EXPORT');
          }

          // The ids are user ids (the saved list) or profile ids (search
          // results): either finds the candidate. Only user ids did before,
          // so an export from Find Candidates came out empty.
          const candidates = await prisma.candidateProfile.findMany({
            where: { OR: [{ userId: { in: candidateIds } }, { id: { in: candidateIds } }] },
            include: {
              user: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                  mobileNumber: true,
                  lastActiveAt: true,
                },
              },
            },
          });

          // Contact paywall — same rule as search/detail. Email/phone only
          // for candidates the exporter unlocked (or who applied to them);
          // everyone else exports as "Locked". Admins bypass.
          const exporterIsAdmin =
            job.data.requesterRole === 'ADMIN' || job.data.requesterRole === 'SUPER_ADMIN';
          let contactVisible = (_id: string) => true;
          // Anonymous candidates the exporter may not see: their stand-in,
          // never their name, company or contact (anonymous-profile.service.ts)
          let anonymous = new Map<string, { label: string }>();
          if (!exporterIsAdmin) {
            const { getContactVisibilitySet } = await import('../services/cv-unlock.service');
            const { all, visible } = await getContactVisibilitySet(
              userId,
              candidates.map((c) => c.userId)
            );
            contactVisible = (id: string) => all || visible.has(id);
            const { hiddenCandidates } = await import('../services/anonymous-profile.service');
            anonymous = await hiddenCandidates(
              userId,
              candidates.map((c) => c.userId)
            );
          }

          const ExcelJS = (await import('exceljs')).default;
          const workbook = new ExcelJS.Workbook();
          const sheet = workbook.addWorksheet('Candidates');

          sheet.columns = [
            { header: 'Name', key: 'name', width: 25 },
            { header: 'Email', key: 'email', width: 30 },
            { header: 'Phone', key: 'phone', width: 15 },
            { header: 'Location', key: 'location', width: 20 },
            { header: 'Experience (yrs)', key: 'experience', width: 15 },
            { header: 'Current Company', key: 'company', width: 25 },
            { header: 'Current Role', key: 'role', width: 25 },
            { header: 'Skills', key: 'skills', width: 50 },
            { header: 'Expected Salary Min', key: 'salaryMin', width: 18 },
            { header: 'Expected Salary Max', key: 'salaryMax', width: 18 },
            { header: 'Notice Period', key: 'notice', width: 15 },
            { header: 'Last Active', key: 'lastActive', width: 20 },
          ];

          sheet.getRow(1).font = { bold: true };
          sheet.getRow(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFE0E0E0' },
          };

          for (const c of candidates) {
            const hidden = anonymous.get(c.userId);
            const showContact = !hidden && contactVisible(c.userId);
            sheet.addRow({
              name: hidden
                ? `${hidden.label} (anonymous)`
                : `${c.user?.firstName || ''} ${c.user?.lastName || ''}`.trim() || '-',
              email: showContact ? c.user?.email || '-' : hidden ? 'Anonymous' : 'Locked',
              phone: showContact
                ? c.phone || c.user?.mobileNumber || '-'
                : hidden
                  ? 'Anonymous'
                  : 'Locked',
              location: c.currentLocation || '-',
              experience: c.experienceYears || 0,
              company: hidden ? 'Hidden' : c.currentCompany || '-',
              role: c.currentRole || '-',
              skills: ((c.skills as string[]) || []).join(', ') || '-',
              salaryMin: c.expectedSalaryMin
                ? `${c.salaryCurrency} ${Number(c.expectedSalaryMin).toLocaleString()}`
                : '-',
              salaryMax: c.expectedSalaryMax
                ? `${c.salaryCurrency} ${Number(c.expectedSalaryMax).toLocaleString()}`
                : '-',
              notice: c.noticePeriod || '-',
              lastActive: c.user?.lastActiveAt ? istDate(c.user.lastActiveAt) : '-',
            });
          }

          const buffer =
            format === 'csv' ? await workbook.csv.writeBuffer() : await workbook.xlsx.writeBuffer();

          const filename = `candidates-${Date.now()}.${format === 'csv' ? 'csv' : 'xlsx'}`;
          const contentType =
            format === 'csv'
              ? 'text/csv'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

          // Kept under its owner and its own id; the email links the signed-in
          // page it downloads from (services/data-export-files.ts)
          const { putBufferToR2 } = await import('../services/storage.service');
          const exportId = newExportId();
          await putBufferToR2(
            Buffer.from(buffer),
            exportKey('exports', userId, exportId, filename),
            contentType
          );
          const pageUrl = `${APP_URL}${exportPagePath(exportId)}`;

          const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { email: true, firstName: true },
          });

          if (!user?.email) {
            throw new Error('User email not found');
          }

          const candidateEmail = candidateExportReady(
            user.firstName,
            candidates.length,
            format || 'xlsx',
            pageUrl,
            filename
          );
          await emailQueue.add('send-email', {
            to: user.email,
            subject: candidateEmail.subject,
            html: candidateEmail.html,
          });

          notificationService
            .send({
              userId,
              title: 'Candidate Export Ready',
              message: `Your candidate export (${candidates.length} candidates) is ready to download.`,
              type: NotificationType.SUCCESS,
              category: 'export',
              link: exportPagePath(exportId),
              // Pushed too (11 Nov 2026): they asked for it and may have left the page
              channels: ['in_app', 'fcm', 'web_push'],
            })
            .catch(() => {});
          notifyExportReady(userId, 'candidate list', pageUrl);

          logger.info(
            `Candidate export completed for user ${userId}: ${candidates.length} candidates, format: ${format}`
          );
          return { exportId, filename, count: candidates.length };
        }

        case 'RESUME_EXPORT': {
          if (!candidateIds || candidateIds.length === 0) {
            throw new Error('candidateIds required for RESUME_EXPORT');
          }

          // User ids or profile ids, as for CANDIDATE_EXPORT
          const resumeCandidates = await prisma.candidateProfile.findMany({
            where: { OR: [{ userId: { in: candidateIds } }, { id: { in: candidateIds } }] },
            select: {
              resume: true,
              resumeOriginalName: true,
              user: { select: { id: true, firstName: true, lastName: true } },
            },
          });

          const { extractR2KeyFromUrl, downloadFileFromR2, putBufferToR2 } =
            await import('../services/storage.service');
          const archiver = (await import('archiver')).default;
          const path = await import('path');
          // Each CV carries the employer's footer and its own reference
          // (cv-trace.service); staff exports go out as they are
          const { companyOf, stampAndRecord } = await import('../services/cv-trace.service');
          const staff =
            job.data.requesterRole === 'ADMIN' || job.data.requesterRole === 'SUPER_ADMIN';
          const company = staff ? null : await companyOf(userId);

          // Create ZIP archive in memory
          const archive = archiver('zip', { zlib: { level: 6 } });
          const zipChunks: Buffer[] = [];
          archive.on('data', (chunk: Buffer) => zipChunks.push(chunk));

          const nameCountMap = new Map<string, number>();
          let resumeCount = 0;
          let skippedCount = 0;

          // Anonymous to this employer now (turned on after the export was
          // asked for): their CV names them, so it stays out
          // (anonymous-profile.service.ts). Staff exports hold everyone.
          const { identityHiddenFrom } = await import('../services/anonymous-profile.service');
          const anonymousNow = staff
            ? new Set<string>()
            : await identityHiddenFrom(
                userId,
                resumeCandidates.map((c) => c.user?.id).filter((id): id is string => Boolean(id))
              );

          for (const c of resumeCandidates) {
            if (!c.resume || (c.user?.id && anonymousNow.has(c.user.id))) {
              skippedCount++;
              continue;
            }

            const r2Key = extractR2KeyFromUrl(c.resume);
            if (!r2Key) {
              skippedCount++;
              continue;
            }

            try {
              let fileBuffer = await downloadFileFromR2(r2Key);
              let ext = c.resumeOriginalName
                ? path.extname(c.resumeOriginalName)
                : path.extname(r2Key) || '.pdf';
              if (company && c.user?.id) {
                const stamped = await stampAndRecord(fileBuffer, {
                  company,
                  userId,
                  candidateUserId: c.user.id,
                  candidateName:
                    [c.user.firstName, c.user.lastName].filter(Boolean).join(' ') || 'Candidate',
                  originalName: c.resumeOriginalName,
                  applicationId: null,
                  channel: 'bulk',
                });
                fileBuffer = stamped.buffer;
                ext = path.extname(stamped.fileName) || ext;
              }
              const baseName =
                `${c.user?.firstName || 'Unknown'}_${c.user?.lastName || 'Candidate'}`.replace(
                  /[^a-zA-Z0-9_-]/g,
                  '_'
                );

              // Deduplicate filenames
              const count = nameCountMap.get(baseName) || 0;
              nameCountMap.set(baseName, count + 1);
              const fileName = count > 0 ? `${baseName}_${count}${ext}` : `${baseName}${ext}`;

              archive.append(fileBuffer, { name: fileName });
              resumeCount++;
            } catch (err) {
              logger.warn(
                `Failed to download resume for candidate ${c.user?.id}: ${(err as Error).message}`
              );
              skippedCount++;
            }
          }

          archive.finalize();
          await new Promise<void>((resolve, reject) => {
            archive.on('end', resolve);
            archive.on('error', reject);
          });

          const zipBuffer = Buffer.concat(zipChunks);

          if (resumeCount === 0) {
            throw new Error('No resumes available to export');
          }

          const zipFilename = `resumes-${Date.now()}.zip`;
          const exportId = newExportId();
          await putBufferToR2(
            zipBuffer,
            exportKey('resume-exports', userId, exportId, zipFilename),
            'application/zip'
          );
          const pageUrl = `${APP_URL}${exportPagePath(exportId)}`;

          const resumeUser = await prisma.user.findUnique({
            where: { id: userId },
            select: { email: true, firstName: true },
          });

          if (!resumeUser?.email) {
            throw new Error('User email not found');
          }

          const resumeEmail = resumeExportReady(
            resumeUser.firstName,
            resumeCount,
            skippedCount,
            pageUrl,
            zipFilename
          );
          await emailQueue.add('send-email', {
            to: resumeUser.email,
            subject: resumeEmail.subject,
            html: resumeEmail.html,
          });

          notificationService
            .send({
              userId,
              title: 'Resume Export Ready',
              message: `Your resume export (${resumeCount} resumes) is ready to download.`,
              type: NotificationType.SUCCESS,
              category: 'export',
              link: exportPagePath(exportId),
              // Pushed too (11 Nov 2026): they asked for it and may have left the page
              channels: ['in_app', 'fcm', 'web_push'],
            })
            .catch(() => {});
          notifyExportReady(userId, 'resume', pageUrl);

          logger.info(
            `Resume export completed for user ${userId}: ${resumeCount} resumes, ${skippedCount} skipped`
          );
          return { exportId, filename: zipFilename, count: resumeCount };
        }

        default:
          throw new Error(`Unknown export type: ${exportType}`);
      }
    };

    await Promise.race([
      processExport(),
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error('Data export worker timeout after 120s')), TIMEOUT_MS)
      ),
    ]);
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Cleanup handler — deletes export files older than EXPORT_DELETE_DAYS (a day
 * after the page stops offering them), from `exports/` (CSV/XLSX) and
 * `resume-exports/` (ZIP), in whichever bucket they are.
 */
export async function handleExportCleanup(
  job: Job
): Promise<{ success: boolean; deleted: number }> {
  const CLEANUP_TIMEOUT_MS = 120_000;
  const timeoutId = setTimeout(() => {}, CLEANUP_TIMEOUT_MS);
  try {
    logger.info(`Processing export cleanup ${job.id}`);
    const deleted = await deleteOldExports();
    logger.info(
      `Export cleanup completed: deleted ${deleted} file(s) older than ${EXPORT_DELETE_DAYS} days`
    );
    return { success: true, deleted };
  } catch (error) {
    logger.error('Export cleanup failed:', error);
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
