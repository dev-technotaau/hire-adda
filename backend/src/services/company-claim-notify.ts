import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { env } from '../config/env';
import type { EmailTemplate } from '../types/notification-templates';
import { adminClaimEmail } from '../templates/email/company-claim';
import { workItem } from './staff-work-items';

/**
 * Who hears about a company claim, and how: the claimant by email at every
 * step, and reviewers (super-admins, and admins granted
 * `company_claims.view`) in-app and by email when a claim needs them.
 */

export const CLAIM_NOTIFICATION_CATEGORY = 'company_claim';

export function frontendUrl(path: string): string {
  const base = (env.FRONTEND_URL ?? 'https://hireadda.in').replace(/\/$/, '');
  return `${base}${path}`;
}

/** Queue an email; a failure is logged, never thrown (the claim itself already succeeded). */
export async function sendClaimEmail(to: string, template: EmailTemplate): Promise<void> {
  try {
    const { emailQueue } = await import('../jobs/email.queue');
    await emailQueue.add('send-email', {
      to,
      subject: template.subject,
      html: template.html,
      text: template.text,
    });
  } catch (err) {
    logger.error('Company claim email not queued', {
      subject: template.subject,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** Active reviewers: every super-admin, and admins who may view claims. */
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
      .can(admin.id, admin.role, 'company_claims.view')
      .catch(() => false);
    if (allowed) out.push({ id: admin.id, email: admin.email });
  }
  return out;
}

/** A claim (or the claimant's answer to an information request) waits for review. */
export async function notifyReviewers(args: {
  claimId: string;
  reference: string;
  companyName: string;
  claimantName: string;
  resubmission: boolean;
}): Promise<void> {
  try {
    const link = `/super-admin/company-claims/${args.claimId}`;
    const people = await reviewers();
    const { notificationService } = await import('./notification.service');
    const email = adminClaimEmail({
      companyName: args.companyName,
      claimantName: args.claimantName,
      reference: args.reference,
      link: frontendUrl(link),
      resubmission: args.resubmission,
    });
    for (const person of people) {
      await notificationService
        .send({
          userId: person.id,
          title: args.resubmission
            ? `Claim ${args.reference}: information received`
            : `New company claim: ${args.companyName}`,
          message: args.resubmission
            ? `${args.claimantName} answered your request on the claim for ${args.companyName}.`
            : `${args.claimantName} claimed ${args.companyName}. Review the documents and decide.`,
          type: 'INFO',
          category: CLAIM_NOTIFICATION_CATEGORY,
          link,
          metadata: {
            claimId: args.claimId,
            reference: args.reference,
            ...workItem('company-claim', args.claimId),
          },
          channels: ['in_app'],
        })
        .catch(() => {});
      await sendClaimEmail(person.email, email);
    }
  } catch (err) {
    logger.error('Company claim reviewers not notified', {
      claimId: args.claimId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** An in-app note to reviewers that needs no action (a claim was completed). */
export async function tellReviewers(args: {
  claimId: string;
  title: string;
  message: string;
}): Promise<void> {
  try {
    const people = await reviewers();
    const { notificationService } = await import('./notification.service');
    for (const person of people) {
      await notificationService
        .send({
          userId: person.id,
          title: args.title,
          message: args.message,
          type: 'SUCCESS',
          category: CLAIM_NOTIFICATION_CATEGORY,
          link: `/super-admin/company-claims/${args.claimId}`,
          metadata: { claimId: args.claimId },
          channels: ['in_app'],
        })
        .catch(() => {});
    }
  } catch (err) {
    logger.warn('Company claim reviewers not told', {
      claimId: args.claimId,
      err: err instanceof Error ? err.message : err,
    });
  }
}
