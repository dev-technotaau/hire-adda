import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { env } from '../config/env';
import type { EmailTemplate, WhatsappTemplate } from '../types/notification-templates';
import { workItem } from './staff-work-items';

/**
 * Who hears about an Assisted Hiring request, and how
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The employer's side is the company's team: its owner and every active
 * member who may work with hiring services (`services.manage`); a request
 * outside any company goes to the account that bought it. They get an
 * in-app note (category `assisted_hiring`, their in-app setting applies), an
 * email for the steps that matter (queued directly: it is the service they
 * paid for, with Reply-To the specialist where one is assigned), and
 * WhatsApp through the approved templates (the notification service checks
 * the verified number, the WhatsApp setting and inbox opt-outs).
 *
 * Hire Adda's side is the admins who hold the permission the alert is
 * about, and every super-admin: in-app always, email for alerts that need
 * someone to act.
 *
 * Nothing here throws: a notification failing never undoes the action.
 */

export const ASSISTED_HIRING_CATEGORY = 'assisted_hiring';

export interface Person {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
}

const base = () => (env.FRONTEND_URL ?? 'https://hireadda.in').replace(/\/$/, '');

/** The employer's page for one request. */
export const requestUrl = (id: string) => `${base()}/employer/assisted-hiring/${id}`;
/** The team's workspace for one request. */
export const staffUrl = (id: string) => `${base()}/super-admin/assisted-hiring/${id}`;
export const appUrl = (path: string) => `${base()}${path}`;

export function displayName(
  user: { firstName?: string | null; lastName?: string | null; email?: string | null } | null
): string {
  if (!user) return 'Someone';
  return (
    [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email || 'Someone'
  );
}

/** Queue an email; a failure is logged, never thrown. */
export async function queueEmail(
  to: string,
  template: EmailTemplate,
  opts: { replyTo?: string | null } = {}
): Promise<void> {
  try {
    const { emailQueue } = await import('../jobs/email.queue');
    await emailQueue.add('send-email', {
      to,
      subject: template.subject,
      html: template.html,
      text: template.text,
      ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
    });
  } catch (err) {
    logger.error('Assisted hiring email not queued', {
      subject: template.subject,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** An in-app note; with `push`, pushed to the person's browsers and devices too. Never throws. */
async function inApp(args: {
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
      category: ASSISTED_HIRING_CATEGORY,
      link: args.link,
      metadata: args.metadata,
      channels: args.push ? ['in_app', 'fcm', 'web_push'] : ['in_app'],
    });
  } catch (err) {
    logger.warn('Assisted hiring in-app note not sent', {
      userId: args.userId,
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * The employer's people for a request: the company's owner and members who
 * may use hiring services, or the buyer when there is no company.
 */
export async function employerRecipients(req: {
  companyId: string | null;
  employerId: string;
}): Promise<Person[]> {
  try {
    if (req.companyId) {
      const { teamManagers } = await import('./team-notify');
      const people = await teamManagers(req.companyId, 'services.manage');
      if (people.length) return people;
    }
    const buyer = await prisma.user.findUnique({
      where: { id: req.employerId },
      select: { id: true, email: true, firstName: true, lastName: true, isActive: true },
    });
    return buyer?.isActive
      ? [{ id: buyer.id, email: buyer.email, firstName: buyer.firstName, lastName: buyer.lastName }]
      : [];
  } catch (err) {
    logger.warn('Assisted hiring recipients not resolved', {
      err: err instanceof Error ? err.message : err,
    });
    return [];
  }
}

/**
 * Tell the employer's team: in-app for everyone, the email (built per person)
 * when given, and WhatsApp when a template is given.
 */
export async function tellEmployerTeam(
  req: { id: string; companyId: string | null; employerId: string },
  args: {
    title: string;
    message: string;
    type?: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
    email?: (person: Person) => EmailTemplate;
    replyTo?: string | null;
    whatsapp?: () => Promise<WhatsappTemplate>;
    method?: string;
    link?: string;
    /**
     * Also push it to their browsers and devices (since 11 Nov 2026): for
     * what they wait on or have to act on (shortlist delivered, the call,
     * the specialist's message, the request finished).
     */
    push?: boolean;
  }
): Promise<void> {
  const people = await employerRecipients(req);
  const link = args.link ?? `/employer/assisted-hiring/${req.id}`;
  for (const person of people) {
    await inApp({
      userId: person.id,
      title: args.title,
      message: args.message,
      link,
      type: args.type,
      metadata: { assistedHiringRequestId: req.id },
      push: args.push,
    });
    if (args.email) await queueEmail(person.email, args.email(person), { replyTo: args.replyTo });
    if (args.whatsapp) {
      try {
        const template = await args.whatsapp();
        const { notificationService } = await import('./notification.service');
        await notificationService.sendWhatsappTemplate(person.id, template, {
          category: ASSISTED_HIRING_CATEGORY,
          method: args.method ?? 'assistedHiring',
        });
      } catch (err) {
        logger.warn('Assisted hiring WhatsApp not sent', {
          method: args.method,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
  }
}

/** Active admins who hold `permission`, and every active super-admin. */
export async function staffWith(permission: string): Promise<Person[]> {
  try {
    const admins = await prisma.user.findMany({
      where: { role: { in: [Role.ADMIN, Role.SUPER_ADMIN] }, isActive: true, isSuspended: false },
      select: { id: true, email: true, firstName: true, lastName: true, role: true },
    });
    const { permissionService } = await import('./permission.service');
    const out: Person[] = [];
    for (const admin of admins) {
      const allowed =
        admin.role === Role.SUPER_ADMIN ||
        (await permissionService.can(admin.id, admin.role, permission).catch(() => false));
      if (allowed) {
        out.push({
          id: admin.id,
          email: admin.email,
          firstName: admin.firstName,
          lastName: admin.lastName,
        });
      }
    }
    return out;
  } catch (err) {
    logger.warn('Assisted hiring staff not resolved', {
      err: err instanceof Error ? err.message : err,
    });
    return [];
  }
}

/** One staff member, if they can still be told something. */
export async function staffMember(userId: string | null | undefined): Promise<Person | null> {
  if (!userId) return null;
  const user = await prisma.user
    .findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        isActive: true,
        isSuspended: true,
      },
    })
    .catch(() => null);
  if (!user || !user.isActive || user.isSuspended) return null;
  return { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName };
}

/** Tell Hire Adda's people: in-app for each, and the email when given. */
export async function tellStaff(
  people: Person[],
  args: {
    title: string;
    message: string;
    link: string;
    type?: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
    email?: (person: Person) => EmailTemplate;
    requestId?: string;
    /**
     * Sent to everyone who can claim the request (it has no owner): each
     * copy is settled once someone claims it (services/staff-work-items.ts)
     */
    claimable?: boolean;
  }
): Promise<void> {
  const seen = new Set<string>();
  for (const person of people) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    await inApp({
      userId: person.id,
      title: args.title,
      message: args.message,
      link: args.link,
      type: args.type,
      metadata: args.requestId
        ? {
            assistedHiringRequestId: args.requestId,
            ...(args.claimable ? workItem('assisted-hiring', args.requestId) : {}),
          }
        : undefined,
    });
    if (args.email) await queueEmail(person.email, args.email(person));
  }
}

// ── Calendar ──────────────────────────────────────────────────────────

const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

/** A Google Calendar "add event" link (works without signing in to Hire Adda). */
export function googleCalendarUrl(args: {
  title: string;
  start: Date;
  minutes: number;
  details: string;
  location?: string | null;
}): string {
  const end = new Date(args.start.getTime() + args.minutes * 60_000);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: args.title,
    dates: `${stamp(args.start)}/${stamp(end)}`,
    details: args.details,
    ...(args.location ? { location: args.location } : {}),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

const icsText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** An iCalendar file for the call (RFC 5545). */
export function icsEvent(args: {
  uid: string;
  title: string;
  start: Date;
  minutes: number;
  description: string;
  location?: string | null;
  url?: string | null;
}): string {
  const end = new Date(args.start.getTime() + args.minutes * 60_000);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hire Adda//Assisted Hiring//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${args.uid}@hireadda.in`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(args.start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${icsText(args.title)}`,
    `DESCRIPTION:${icsText(args.description)}`,
    ...(args.location ? [`LOCATION:${icsText(args.location)}`] : []),
    ...(args.url ? [`URL:${args.url}`] : []),
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    'DESCRIPTION:Requirement call',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.join('\r\n')}\r\n`;
}
