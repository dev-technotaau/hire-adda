import type { IntegritySeverity } from '@prisma/client';
import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import type { EmailTemplate } from '../types/notification-templates';
import type { CompanyStatusUpdate } from '../templates/whatsapp';
import { integrityCaseAdminEmail } from '../templates/email/company-integrity';
import { frontendUrl } from './company-claim-notify';
import { getIntegritySettings } from './company-integrity-settings.service';
import { workItem } from './staff-work-items';

/**
 * Who hears about company integrity, and how: reviewers (super-admins and
 * admins granted `company_integrity.view`) in-app for every new case, and by
 * email from the severity the settings name; employers by email, WhatsApp,
 * in-app and push; reporters by email.
 */

export const INTEGRITY_NOTIFICATION_CATEGORY = 'company_integrity';

const SEVERITY_ORDER: IntegritySeverity[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/** Queue an email; a failure is logged, never thrown (the action itself already succeeded). */
export async function sendIntegrityEmail(to: string, template: EmailTemplate): Promise<void> {
  try {
    const { emailQueue } = await import('../jobs/email.queue');
    await emailQueue.add('send-email', {
      to,
      subject: template.subject,
      html: template.html,
      text: template.text,
    });
  } catch (err) {
    logger.error('Company integrity email not queued', {
      subject: template.subject,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** Active reviewers: every super-admin, and admins who may view integrity cases. */
async function reviewers(): Promise<Array<{ id: string; email: string }>> {
  const admins = await prisma.user.findMany({
    where: {
      role: { in: [Role.ADMIN, Role.SUPER_ADMIN] },
      isActive: true,
      isSuspended: false,
    },
    select: { id: true, email: true, role: true },
  });
  const { permissionService } = await import('./permission.service');
  const out: Array<{ id: string; email: string }> = [];
  for (const admin of admins) {
    const allowed = await permissionService
      .can(admin.id, admin.role, 'company_integrity.view')
      .catch(() => false);
    if (allowed) out.push({ id: admin.id, email: admin.email });
  }
  return out;
}

/** A case was opened, reopened or escalated: reviewers hear in-app, and by email from the set severity. */
export async function notifyIntegrityReviewers(args: {
  caseId: string;
  reference: string;
  severity: IntegritySeverity;
  title: string;
  summary: string;
}): Promise<void> {
  try {
    const link = `/super-admin/company-integrity/${args.caseId}`;
    const [people, settings] = await Promise.all([reviewers(), getIntegritySettings()]);
    const from = settings.alerts.emailReviewersFrom;
    const email =
      from !== 'NONE' &&
      SEVERITY_ORDER.indexOf(args.severity) >= SEVERITY_ORDER.indexOf(from as IntegritySeverity)
        ? integrityCaseAdminEmail({
            reference: args.reference,
            severity: args.severity,
            title: args.title,
            summary: args.summary,
            link: frontendUrl(link),
          })
        : null;
    const { notificationService } = await import('./notification.service');
    for (const person of people) {
      await notificationService
        .send({
          userId: person.id,
          title: args.title,
          message: args.summary.slice(0, 300),
          type: args.severity === 'HIGH' || args.severity === 'CRITICAL' ? 'WARNING' : 'INFO',
          category: INTEGRITY_NOTIFICATION_CATEGORY,
          link,
          metadata: {
            caseId: args.caseId,
            reference: args.reference,
            severity: args.severity,
            ...workItem('integrity-case', args.caseId),
          },
          channels: ['in_app'],
        })
        .catch(() => {});
      if (email) await sendIntegrityEmail(person.email, email);
    }
  } catch (err) {
    logger.error('Company integrity reviewers not notified', {
      caseId: args.caseId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * A note for the company's owner, in the bell and pushed to their browsers
 * and devices: under review, check passed, restricted, restriction lifted, a
 * look-alike account (pushed since 11 Nov 2026; email and WhatsApp go
 * separately).
 */
export async function tellUser(args: {
  userId: string;
  title: string;
  message: string;
  link: string;
  type?: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const { notificationService } = await import('./notification.service');
    await notificationService.send({
      userId: args.userId,
      title: args.title,
      message: args.message,
      type: args.type ?? 'INFO',
      category: INTEGRITY_NOTIFICATION_CATEGORY,
      link: args.link,
      metadata: args.metadata,
      channels: ['in_app', 'fcm', 'web_push'],
    });
  } catch (err) {
    logger.warn('Company integrity in-app note not sent', {
      userId: args.userId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * WhatsApp to the company's owner, the template for the change
 * (`companyStatusWhatsapp`: under review, restricted, cleared, look-alike
 * account; 11 Nov 2026: these went by email and in-app only).
 * notification.service checks the verified number, the person's WhatsApp
 * setting and the inbox opt-outs. Never throws.
 */
export async function tellUserOnWhatsapp(args: {
  userId: string;
  companyName: string;
  update: CompanyStatusUpdate;
  /** The app page the button opens */
  path: string;
}): Promise<void> {
  try {
    const [{ notificationService }, { companyStatusWhatsapp }] = await Promise.all([
      import('./notification.service'),
      import('../templates/whatsapp'),
    ]);
    await notificationService.sendWhatsappTemplate(
      args.userId,
      companyStatusWhatsapp(args.update, args.companyName, frontendUrl(args.path)),
      { category: INTEGRITY_NOTIFICATION_CATEGORY, method: `companyStatus:${args.update.kind}` }
    );
  } catch (err) {
    logger.warn('Company integrity WhatsApp not sent', {
      userId: args.userId,
      err: err instanceof Error ? err.message : err,
    });
  }
}
