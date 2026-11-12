import { TeamMemberStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { effectivePermissions } from '../../config/team-permissions';
import { coveredMemberSeats } from '../employer-context.service';
import type { EmailTemplate } from '../../types/notification-templates';
import { siteUrl } from './links';

/**
 * Who hears about a company's integrations (11 Nov 2026): its owner and
 * every active member with the Integrations permission (the people who can
 * do something about it), by email and in-app.
 */

export const INTEGRATIONS_NOTIFICATION_CATEGORY = 'integrations';
export const SETTINGS_PATH = '/employer/settings?tab=webhooks';

interface Recipient {
  userId: string;
  email: string;
  firstName: string | null;
}

/**
 * The company's owner and its active members with integrations.manage whose
 * seat the plan covers (they can do something about it).
 */
export async function integrationRecipients(companyId: string): Promise<Recipient[]> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: {
      userId: true,
      user: { select: { id: true, email: true, firstName: true, isActive: true } },
      teamMembers: {
        where: { status: TeamMemberStatus.ACTIVE, userId: { not: null } },
        select: {
          id: true,
          role: true,
          permissionGrants: true,
          permissionRevokes: true,
          user: { select: { id: true, email: true, firstName: true, isActive: true } },
        },
      },
    },
  });
  if (!company) return [];
  const out = new Map<string, Recipient>();
  if (company.user?.isActive) {
    out.set(company.user.id, {
      userId: company.user.id,
      email: company.user.email,
      firstName: company.user.firstName,
    });
  }
  const covered =
    company.userId && company.teamMembers.length
      ? await coveredMemberSeats(companyId, company.userId)
      : new Set<string>();
  for (const seat of company.teamMembers) {
    if (!seat.user?.isActive) continue;
    if (covered !== 'ALL' && !covered.has(seat.id)) continue;
    if (!effectivePermissions(seat).includes('integrations.manage')) continue;
    out.set(seat.user.id, {
      userId: seat.user.id,
      email: seat.user.email,
      firstName: seat.user.firstName,
    });
  }
  return [...out.values()];
}

async function sendEmail(to: string, template: EmailTemplate): Promise<void> {
  try {
    const { emailQueue } = await import('../../jobs/email.queue');
    await emailQueue.add('send-email', {
      to,
      subject: template.subject,
      html: template.html,
      text: template.text,
    });
  } catch (err) {
    logger.error('Integrations email not queued', {
      subject: template.subject,
      err: err instanceof Error ? err.message : err,
    });
  }
}

async function tellInApp(args: {
  userId: string;
  title: string;
  message: string;
  type: 'INFO' | 'WARNING' | 'ERROR';
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const { notificationService } = await import('../notification.service');
    await notificationService.send({
      userId: args.userId,
      title: args.title,
      message: args.message,
      type: args.type,
      category: INTEGRATIONS_NOTIFICATION_CATEGORY,
      link: SETTINGS_PATH,
      metadata: args.metadata,
      channels: ['in_app'],
    });
  } catch (err) {
    logger.warn('Integrations in-app note not sent', {
      userId: args.userId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** A company's webhook URL was switched off: after failures, or by staff. */
export async function notifyEndpointSwitchedOff(
  endpointId: string,
  info:
    | { kind: 'FAILURES'; failures: number; lastError: string }
    | { kind: 'STAFF'; reason: string }
): Promise<void> {
  try {
    const endpoint = await prisma.webhookEndpoint.findUnique({
      where: { id: endpointId },
      select: { url: true, companyId: true, company: { select: { companyName: true } } },
    });
    if (!endpoint?.companyId) return;
    const people = await integrationRecipients(endpoint.companyId);
    const { webhookSwitchedOffEmail } = await import('../../templates/email/webhooks');
    const companyName = endpoint.company?.companyName ?? 'your company';
    for (const person of people) {
      await sendEmail(
        person.email,
        webhookSwitchedOffEmail({
          name: person.firstName ?? 'there',
          companyName,
          url: endpoint.url,
          kind: info.kind,
          failures: info.kind === 'FAILURES' ? info.failures : undefined,
          lastError: info.kind === 'FAILURES' ? info.lastError : null,
          staffReason: info.kind === 'STAFF' ? info.reason : null,
          settingsUrl: siteUrl(SETTINGS_PATH),
        })
      );
      await tellInApp({
        userId: person.userId,
        title:
          info.kind === 'STAFF'
            ? 'A webhook was switched off by Hire Adda'
            : 'A webhook kept failing',
        message:
          info.kind === 'STAFF'
            ? `${endpoint.url} was switched off by our team: ${info.reason}`
            : `${endpoint.url} failed ${info.failures} times in a row and was switched off. Fix it, then switch it back on.`,
        type: info.kind === 'STAFF' ? 'ERROR' : 'WARNING',
        metadata: { webhookId: endpointId },
      });
    }
  } catch (err) {
    logger.error('Webhook switch-off not announced', {
      endpointId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * A URL or key is held back: the person it sends or reads as left the team,
 * can't use the company account just now, or lacks a permission it needs
 * (access.ts). By email and in-app, at most once a week for each.
 */
export async function notifyIntegrationHeldBack(args: {
  companyId: string;
  kind: 'WEBHOOK' | 'API_KEY';
  id: string;
  /** The URL, or the key's name */
  label: string;
  /** Why, as a clause: "Ravi Kumar, who set this URL up, is no longer on the team" */
  problem: string;
}): Promise<void> {
  try {
    const company = await prisma.companyProfile.findUnique({
      where: { id: args.companyId },
      select: { companyName: true },
    });
    const people = await integrationRecipients(args.companyId);
    const { integrationHeldBackEmail } = await import('../../templates/email/webhooks');
    const webhook = args.kind === 'WEBHOOK';
    for (const person of people) {
      await sendEmail(
        person.email,
        integrationHeldBackEmail({
          name: person.firstName ?? 'there',
          companyName: company?.companyName ?? 'your company',
          kind: args.kind,
          label: args.label,
          problem: args.problem,
          settingsUrl: siteUrl(SETTINGS_PATH),
        })
      );
      await tellInApp({
        userId: person.userId,
        title: webhook ? 'A webhook is holding events back' : 'An API key is being refused',
        message: webhook
          ? `${args.problem}, so ${args.label} isn't sent what they can't see. Someone who can see it can take the URL over.`
          : `${args.problem}, so the key “${args.label}” can't read what they can't see. Make a new key and revoke this one.`,
        type: 'WARNING',
        metadata: webhook ? { webhookId: args.id } : { apiKeyId: args.id },
      });
    }
  } catch (err) {
    logger.warn('Held-back integration notice not sent', {
      id: args.id,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** A new API key: a security note to the company's integration people. */
export async function notifyApiKeyCreated(args: {
  companyId: string;
  keyName: string;
  prefix: string;
  scopes: string[];
  createdByName: string;
}): Promise<void> {
  try {
    const company = await prisma.companyProfile.findUnique({
      where: { id: args.companyId },
      select: { companyName: true },
    });
    const people = await integrationRecipients(args.companyId);
    const { apiKeyCreatedEmail } = await import('../../templates/email/webhooks');
    for (const person of people) {
      await sendEmail(
        person.email,
        apiKeyCreatedEmail({
          name: person.firstName ?? 'there',
          companyName: company?.companyName ?? 'your company',
          keyName: args.keyName,
          prefix: args.prefix,
          createdByName: args.createdByName,
          scopes: args.scopes,
          settingsUrl: siteUrl(SETTINGS_PATH),
        })
      );
    }
  } catch (err) {
    logger.warn('API key notice not sent', { err: err instanceof Error ? err.message : err });
  }
}
