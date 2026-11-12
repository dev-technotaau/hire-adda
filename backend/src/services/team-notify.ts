import { TeamMemberStatus, TeamRole } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { env } from '../config/env';
import type { EmailTemplate, WhatsappTemplate } from '../types/notification-templates';
import type { TeamPermission } from '../config/team-permissions';

/**
 * How team events reach people: email (queued, never blocking the action),
 * an in-app note in the "team" category (pushed too when it changes the
 * person's access or waits on their answer), and WhatsApp only through the
 * approved team templates (invitation, handover, and since 11 Nov 2026 a
 * request to join: company-join-request.service; notification.service
 * checks the number and the person's settings).
 */

export const TEAM_NOTIFICATION_CATEGORY = 'team';

export function appUrl(path: string): string {
  return `${env.FRONTEND_URL ?? 'https://hireadda.in'}${path}`;
}

export function displayName(
  user: { firstName?: string | null; lastName?: string | null; email?: string | null } | null
): string {
  if (!user) return 'Someone';
  return (
    [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email || 'Someone'
  );
}

/** Queue an email; a failure is logged, never thrown (the action already happened). */
export async function sendTeamEmail(to: string, template: EmailTemplate): Promise<void> {
  try {
    const { emailQueue } = await import('../jobs/email.queue');
    await emailQueue.add('send-email', {
      to,
      subject: template.subject,
      html: template.html,
      text: template.text,
    });
  } catch (err) {
    logger.error('Team email not queued', {
      subject: template.subject,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * An in-app note in the team category; with `push`, also a push to the
 * person's browsers and devices (for what changes their access or needs an
 * answer: since 11 Nov 2026). Never throws.
 */
export async function tellTeamUser(args: {
  userId: string;
  title: string;
  message: string;
  link: string;
  type?: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  metadata?: Record<string, unknown>;
  push?: boolean;
}): Promise<void> {
  try {
    const { notificationService } = await import('./notification.service');
    await notificationService.send({
      userId: args.userId,
      title: args.title,
      message: args.message,
      type: args.type ?? 'INFO',
      category: TEAM_NOTIFICATION_CATEGORY,
      link: args.link,
      metadata: args.metadata,
      channels: args.push ? ['in_app', 'fcm', 'web_push'] : ['in_app'],
    });
  } catch (err) {
    logger.warn('Team in-app note not sent', {
      userId: args.userId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * The people who look after a company's team: its owner and every active
 * member who may manage the team (or invite, for invitation news; or hold
 * another permission, such as `services.manage` for hiring services news).
 * Only members who can work in the company now: a seat the plan doesn't
 * cover (its plan with team seats ended) is left out, as the dashboard is
 * closed to them too.
 */
export async function teamManagers(
  companyId: string,
  permission: TeamPermission = 'team.manage'
): Promise<
  Array<{ id: string; email: string; firstName: string | null; lastName: string | null }>
> {
  const { effectivePermissions } = await import('../config/team-permissions');
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: {
      userId: true,
      user: { select: { id: true, email: true, firstName: true, lastName: true, isActive: true } },
      teamMembers: {
        where: { status: TeamMemberStatus.ACTIVE, userId: { not: null } },
        select: {
          id: true,
          role: true,
          permissionGrants: true,
          permissionRevokes: true,
          user: {
            select: { id: true, email: true, firstName: true, lastName: true, isActive: true },
          },
        },
      },
    },
  });
  if (!company) return [];
  const people: Array<{
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    isActive: boolean;
  }> = [];
  if (company.user) people.push(company.user);
  const { coveredMemberSeats } = await import('./employer-context.service');
  const covered =
    company.userId && company.teamMembers.length
      ? await coveredMemberSeats(companyId, company.userId)
      : new Set<string>();
  for (const seat of company.teamMembers) {
    if (!seat.user || seat.user.id === company.userId) continue;
    if (covered !== 'ALL' && !covered.has(seat.id)) continue;
    const role = seat.role === TeamRole.OWNER ? TeamRole.ADMIN : seat.role;
    if (effectivePermissions({ ...seat, role }).includes(permission)) people.push(seat.user);
  }
  const seen = new Set<string>();
  return people
    .filter((p) => p.isActive && !seen.has(p.id) && Boolean(seen.add(p.id)))
    .map(({ isActive: _active, ...p }) => p);
}

/** WhatsApp through an approved template; never throws. */
export async function sendTeamWhatsapp(
  userId: string,
  build: () => Promise<WhatsappTemplate>,
  method: string
): Promise<void> {
  try {
    const template = await build();
    const { notificationService } = await import('./notification.service');
    await notificationService.sendWhatsappTemplate(userId, template, { category: 'team', method });
  } catch (err) {
    logger.error(`Team WhatsApp not sent (${method})`, err);
  }
}
