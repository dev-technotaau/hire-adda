import { prisma } from '../config/prisma';
import { NotificationType } from '@prisma/client';
import logger from '../config/logger';
import { emailQueue } from '../jobs/email.queue';
import { whatsappQueue } from '../jobs/whatsapp.queue';
import { normalizeWaPhone } from './whatsapp-contact.service';
import {
  adminAlertWhatsapp,
  securityAlertWhatsapp,
  applicationStatusWhatsapp,
  documentRequestWhatsapp,
  newApplicationWhatsapp,
  applicationSubmittedWhatsapp,
  accountStatusChangedWhatsapp,
  jobPostedWhatsapp,
  applicationWithdrawnWhatsapp,
  verificationResultWhatsapp,
  interviewWhatsapp,
  jobOfferWhatsapp,
  jobMatchWhatsapp,
  jobMatchDigestWhatsapp,
  candidatesMatchedWhatsapp,
} from '../templates/whatsapp';
import type { WhatsappTemplate } from '../types/notification-templates';
import { fcmQueue } from '../jobs/fcm.queue';
import { webPushQueue } from '../jobs/web-push.queue';
// In-app notifications are emitted directly via Socket.IO in dispatchInApp()
import { trace, SpanStatusCode } from '@opentelemetry/api';
import { DIGEST_CATEGORIES } from './digest-policy.service';
import { workItem } from './staff-work-items';
import { describeUserAgent } from '../utils/user-agent';
import { istTime } from '../utils/ist-time';
import {
  applicationStatusUpdate as appStatusEmailTemplate,
  newApplicationForEmployer as newAppEmailTemplate,
  jobApplicationReceived as appReceivedEmailTemplate,
  jobPostedConfirmation as jobPostedEmailTemplate,
  jobClosedNotification as jobClosedEmailTemplate,
  jobMatchFound as jobMatchEmailTemplate,
  jobMatchDigest as jobMatchDigestEmailTemplate,
  matchingCandidatesFound as matchingCandidatesFoundEmailTemplate,
  interviewScheduled as interviewEmailTemplate,
  jobOfferReceived as offerEmailTemplate,
  jobRejection as rejectionEmailTemplate,
} from '../templates/email/job';
import {
  accountSuspended as suspendedEmailTemplate,
  accountReactivated as reactivatedEmailTemplate,
  accountDeactivated as deactivatedEmailTemplate,
  accountDeletionRequested as deletionRequestedEmailTemplate,
  suspiciousSignIn as suspiciousSignInEmailTemplate,
} from '../templates/email/auth';
import {
  passwordChanged as passwordChangedEmailTemplate,
  accountLockedOut as lockedOutEmailTemplate,
} from '../templates/email/security';
import {
  verificationDecisionEmail,
  verificationSubmittedEmail,
} from '../templates/email/verification';
import { applicationWithdrawn as appWithdrawnEmailTemplate } from '../templates/email/job';
import {
  notificationCategoryLabel,
  notificationsDispatchedTotal,
} from '../utils/notification-metrics';

const tracer = trace.getTracer('notification-service');

/**
 * What a candidate reads for an application status in the generic WhatsApp
 * update ("…has been updated to: Shortlisted"), instead of the raw value.
 */
const APPLICATION_STATUS_LABEL: Record<string, string> = {
  APPLIED: 'Applied',
  VIEWED: 'Viewed by the employer',
  SHORTLISTED: 'Shortlisted',
  SELECTED: 'Selected for the next round',
  INTERVIEW_SCHEDULED: 'Interview scheduled',
  REJECTED: 'Not selected',
  OFFERED: 'Offer extended',
  HIRED: 'Hired',
  WITHDRAWN: 'Withdrawn',
  closed: 'Job closed',
};

/** The requester's own verification page. */
function verificationPageFor(role: string): string {
  return role === 'EMPLOYER' ? '/employer/verification' : '/candidate/verification';
}

const VERIFICATION_LABELS: Record<string, string> = {
  GST: 'GST',
  IDENTITY: 'identity',
  EMPLOYMENT: 'employment',
  COMPANY: 'company',
};
const verificationLabel = (type: string) => VERIFICATION_LABELS[type] ?? type.toLowerCase();

const frontendBase = () => (process.env.FRONTEND_URL || 'https://hireadda.in').replace(/\/$/, '');

/** Map user role to their dashboard settings path */
function settingsLinkForRole(role: string): string {
  switch (role) {
    case 'EMPLOYER':
      return '/employer/settings';
    case 'ADMIN':
      return '/admin/settings';
    case 'SUPER_ADMIN':
      return '/super-admin/settings';
    default:
      return '/candidate/settings';
  }
}

/** Where a role manages sign-in security: sessions, password, two-factor. Admin settings is one page. */
function securitySettingsLinkForRole(role: string): string {
  return role === 'ADMIN' ? '/admin/settings' : `${settingsLinkForRole(role)}?tab=security`;
}

/**
 * Channels a NOTIFICATION may use.
 *
 * `sms` is deliberately absent. SMS is reserved for one-time passwords and
 * mobile verification, which send straight to `smsQueue` from auth.service /
 * super-admin.service — they are identity flows, not notifications, and must
 * not be subject to notification preferences or channel filtering.
 *
 * Removing it from this union is the enforcement: a notification physically
 * cannot opt into SMS any more, so the per-message cost cannot creep back in
 * one `channels.push('sms')` at a time.
 */
export type NotificationChannel = 'email' | 'whatsapp' | 'fcm' | 'web_push' | 'in_app';

interface SendNotificationParams {
  userId: string;
  title: string;
  message: string;
  type?: NotificationType;
  category?: string;
  link?: string;
  metadata?: Record<string, any>;
  channels: NotificationChannel[];
  emailOptions?: {
    to: string;
    subject: string;
    html: string;
    text?: string;
  };

  whatsappOptions?: {
    to: string;
    templateName: string;
    languageCode?: string;
    components?: any[];
  };
  /** If true, ALL channels bypass user preferences (security/account critical). */
  isEssential?: boolean;
  /** No `notification.sent` event: for alerts about Kafka itself, which must not feed Kafka. */
  skipKafkaEvent?: boolean;
}

class NotificationService {
  /**
   * Categories that are MARKETING-class and must go out as bulk mail.
   *
   * Derived from the digest registry itself rather than hand-copied, so
   * adding a digest category automatically makes its mail bulk-class — a new
   * sender cannot forget the compliance headers. (`digest-policy` imports
   * only prisma + logger, so there is no import cycle.)
   */
  static readonly BULK_CATEGORIES: ReadonlySet<string> = new Set(Object.keys(DIGEST_CATEGORIES));

  /**
   * Send a notification via specified channels
   */
  async send(params: SendNotificationParams): Promise<void> {
    return tracer.startActiveSpan('notification.dispatch', async (span) => {
      span.setAttribute('notification.channels', params.channels.join(','));
      span.setAttribute('notification.userId', params.userId);
      const {
        userId,
        title,
        message,
        type = NotificationType.INFO,
        category,
        link,
        metadata,
        channels,
      } = params;

      // 1. Always save to DB for in-app persistence
      try {
        await prisma.notification.create({
          data: {
            userId,
            title,
            message,
            type,
            category,
            link,
            metadata: metadata || undefined,
          },
        });
      } catch (error) {
        logger.error('Failed to save notification to DB:', error);
      }

      // 2. Check user notification preferences and filter channels
      // Essential notifications (security alerts) bypass user preferences for ALL channels
      const allowedChannels = await this.filterByPreferences(
        userId,
        channels,
        params.isEssential,
        category
      );

      // 3. Dispatch to each allowed channel
      // Priority 1 = highest (security/essential), undefined = normal
      const priority = params.isEssential ? 1 : undefined;
      const categoryLabel = notificationCategoryLabel(category);
      for (const channel of allowedChannels) {
        notificationsDispatchedTotal.inc({ channel, category: categoryLabel });
      }
      const dispatches: Promise<void>[] = [];

      for (const channel of allowedChannels) {
        switch (channel) {
          case 'email':
            if (params.emailOptions) {
              // ── Delivery class is decided HERE, from the category ──
              // Recurring digests are marketing-class mail and must carry the
              // compliance headers + pass the suppression gate; everything
              // else stays transactional and is never suppressed. Deriving it
              // from the category means a new digest cannot forget to opt in.
              const isDigest = !!category && NotificationService.BULK_CATEGORIES.has(category);
              dispatches.push(
                this.dispatchEmail(
                  isDigest
                    ? {
                        ...params.emailOptions,
                        deliveryClass: 'bulk',
                        userId,
                        digestCategory: category,
                      }
                    : params.emailOptions,
                  priority
                )
              );
            }
            break;
          case 'whatsapp':
            if (params.whatsappOptions) {
              dispatches.push(this.dispatchWhatsApp(params.whatsappOptions, priority));
            }
            break;
          case 'fcm':
            dispatches.push(this.dispatchFcm(userId, title, message, link, metadata, priority));
            break;
          case 'web_push':
            dispatches.push(this.dispatchWebPush(userId, title, message, link, priority));
            break;
          case 'in_app':
            dispatches.push(this.dispatchInApp(userId, title, message, type, link));
            break;
        }
      }

      await Promise.allSettled(dispatches);

      // Publish Kafka event for analytics pipeline
      if (!params.skipKafkaEvent) {
        Promise.all([import('../kafka/producer'), import('../kafka/topics')])
          .then(([{ publishEvent }, { KafkaTopics }]) =>
            publishEvent(KafkaTopics.NOTIFICATION_SENT, userId, {
              userId,
              type,
              channels: allowedChannels,
            })
          )
          .catch(() => {});
      }

      span.setStatus({ code: SpanStatusCode.OK });
      span.end();
    });
  }

  /**
   * Notify candidate about a job match
   */
  async notifyJobMatch(
    candidateUserId: string,
    jobTitle: string,
    companyName: string,
    jobId: string,
    matchScore: number
  ): Promise<void> {
    // Dedup: skip if candidate was already notified about this job
    const existing = await prisma.notification.findFirst({
      where: {
        userId: candidateUserId,
        category: 'job_match',
        metadata: { path: ['jobId'], equals: jobId },
      },
      select: { id: true },
    });
    if (existing) return;

    const user = await prisma.user.findUnique({
      where: { id: candidateUserId },
      select: {
        firstName: true,
        email: true,
        mobileNumber: true,
        whatsappNumber: true,
        isWhatsappVerified: true,
        isEmailVerified: true,
      },
    });

    if (!user) return;

    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
    const tmpl = jobMatchEmailTemplate(
      user.firstName || 'Candidate',
      jobTitle,
      companyName,
      jobId,
      matchScore
    );
    const emailOptions = user.isEmailVerified
      ? { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text }
      : undefined;

    if (emailOptions) channels.push('email');

    const whatsappTarget = this.getWhatsappTarget(user, candidateUserId, 'notifyJobMatch');
    let whatsappOptions;
    if (whatsappTarget) {
      const waTmpl = jobMatchWhatsapp(jobTitle, companyName, `${Math.round(matchScore * 100)}%`);
      whatsappOptions = {
        to: whatsappTarget,
        templateName: waTmpl.templateName,
        components: waTmpl.components,
      };
    }

    if (whatsappOptions) channels.push('whatsapp');

    await this.send({
      userId: candidateUserId,
      title: 'New Job Match',
      message: `${jobTitle} at ${companyName} matches your profile (${Math.round(matchScore * 100)}% match)`,
      type: NotificationType.SUCCESS,
      category: 'job_match',
      link: `/candidate/jobs/${jobId}`,
      metadata: { jobId, matchScore },
      channels,
      emailOptions,
      whatsappOptions,
    });
  }

  /**
   * ONE notification covering every new job match for a candidate.
   * ═════════════════════════════════════════════════════════════════════
   *
   * The candidate-side matcher (`match-jobs`) resolves N matches in a single
   * pass. It used to call `notifyJobMatch` in a loop, so a candidate whose
   * profile matched 100 open roles received 100 emails, 100 WhatsApp
   * templates and 100 SMS in one burst — expensive, unreadable, and the
   * fastest way to get the WhatsApp sender blocked for unsolicited volume.
   *
   * `matches` must already be sorted best-first and already de-duplicated
   * against what the candidate was told before — the caller owns that, using
   * the `JobCandidateMatch` ledger, because it also has to mark the rows sent.
   *
   * `topN` bounds what is enumerated inline; everything else lives behind the
   * "view all" link.
   */
  async notifyJobMatchDigest(
    candidateUserId: string,
    matches: Array<{
      jobId: string;
      title: string;
      companyName: string;
      location?: string | null;
      score: number;
    }>,
    topN = 5,
    /**
     * Notification category. Defaults to the event-driven `job_match`; the
     * recurring "Jobs for you" cron passes `job_recommendations` so the
     * shared digest budget and the per-category cadence see it as its own
     * class rather than as an event notification.
     */
    category: 'job_match' | 'job_recommendations' = 'job_match',
    /**
     * `more`: the search stopped at its limit, so more jobs may match than
     * `matches` holds; the count reads "20+" (mayHaveMoreMatches)
     */
    opts: { more?: boolean } = {}
  ): Promise<void> {
    if (!matches.length) return;

    // ── A digest of one is just a job match ──
    // Delegate rather than render "we found 1 new job(s)". WhatsApp template
    // bodies are fixed at approval time, so `job_match_digest` cannot phrase
    // the singular case naturally — but `job_match` already exists, is
    // already approved, and says exactly the right thing. Email and in-app
    // get their single-job wording and a direct job link for free.
    if (matches.length === 1 && category === 'job_match') {
      const only = matches[0]!;
      await this.notifyJobMatch(
        candidateUserId,
        only.title,
        only.companyName,
        only.jobId,
        only.score
      );
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: candidateUserId },
      select: {
        firstName: true,
        email: true,
        mobileNumber: true,
        whatsappNumber: true,
        isWhatsappVerified: true,
        isEmailVerified: true,
      },
    });
    if (!user) return;

    const name = user.firstName || 'Candidate';
    const total = matches.length;
    const count = opts.more ? `${total}+` : String(total);
    const top = matches.slice(0, topN);
    const frontendUrl = process.env.FRONTEND_URL || 'https://hireadda.in';
    const viewAllUrl = `${frontendUrl}/candidate/recommendations`;

    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];

    const tmpl = jobMatchDigestEmailTemplate(
      name,
      top.map((m) => ({
        title: m.title,
        company: m.companyName,
        location: m.location ?? undefined,
        link: `${frontendUrl}/candidate/jobs/${m.jobId}`,
        score: m.score,
      })),
      total,
      opts.more
    );
    const emailOptions = user.isEmailVerified
      ? { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text }
      : undefined;
    if (emailOptions) channels.push('email');

    const whatsappTarget = this.getWhatsappTarget(user, candidateUserId, 'notifyJobMatchDigest');
    let whatsappOptions;
    if (whatsappTarget) {
      const waTmpl = jobMatchDigestWhatsapp(
        name,
        count,
        top.map((m) => ({ title: m.title, company: m.companyName })),
        viewAllUrl
      );
      whatsappOptions = {
        to: whatsappTarget,
        templateName: waTmpl.templateName,
        components: waTmpl.components,
      };
      channels.push('whatsapp');
    }

    await this.send({
      userId: candidateUserId,
      title: total === 1 ? 'New Job Match' : `${count} New Job Matches`,
      message:
        total === 1
          ? `${top[0]!.title} at ${top[0]!.companyName} matches your profile (${Math.round(top[0]!.score * 100)}% match)`
          : `${count} new jobs match your profile, including ${top[0]!.title} at ${top[0]!.companyName}.`,
      type: NotificationType.SUCCESS,
      category,
      link: total === 1 ? `/candidate/jobs/${top[0]!.jobId}` : '/candidate/recommendations',
      // Every jobId is recorded so the in-app entry can deep-link, and so the
      // digest is self-describing in the notification history.
      metadata: {
        jobIds: matches.map((m) => m.jobId),
        total,
        digest: true,
        ...(opts.more ? { more: true } : {}),
      },
      channels,
      emailOptions,
      whatsappOptions,
    });
  }

  /**
   * Notify employer about a new job application
   */
  async notifyNewApplication(
    employerUserId: string,
    candidateName: string,
    jobTitle: string,
    jobId: string,
    applicationId: string
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: employerUserId },
      select: {
        email: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });

    if (!user) return;

    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const appLink = `${process.env.FRONTEND_URL}/employer/jobs/${jobId}/applications/${applicationId}`;
      const tmpl = newAppEmailTemplate(
        user.firstName || 'Hiring Manager',
        candidateName,
        jobTitle,
        appLink
      );
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(user, employerUserId, 'notifyNewApplication');
    if (whatsappTarget) {
      channels.push('whatsapp');
      const tmpl = newApplicationWhatsapp(candidateName, jobTitle);
      whatsappOptions = {
        to: whatsappTarget,
        templateName: tmpl.templateName,
        components: tmpl.components,
      };
    }

    await this.send({
      userId: employerUserId,
      title: 'New Application',
      message: `${candidateName} applied for ${jobTitle}`,
      type: NotificationType.INFO,
      category: 'application_update',
      link: `/employer/jobs/${jobId}/applications`,
      metadata: { jobId, applicationId },
      channels,
      emailOptions,
      whatsappOptions,
    });
  }

  /**
   * Notify candidate about application status change
   */
  async notifyApplicationStatusChange(
    candidateUserId: string,
    jobTitle: string,
    companyName: string,
    newStatus: string,
    jobId: string
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: candidateUserId },
      select: {
        email: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });

    if (!user) return;

    const statusMessages: Record<string, string> = {
      VIEWED: 'Your application has been viewed',
      SHORTLISTED: 'You have been shortlisted!',
      SELECTED: 'You have been selected for further evaluation!',
      INTERVIEW_SCHEDULED: 'An interview has been scheduled',
      REJECTED: 'Your application was not selected',
      OFFERED: 'You have received a job offer!',
      HIRED: 'Congratulations! You have been hired!',
    };

    const statusMessage = statusMessages[newStatus] || `Application status updated to ${newStatus}`;

    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
    let emailOptions;
    let whatsappOptions;

    const frontend = process.env.FRONTEND_URL || 'https://hireadda.in';
    const applicationsLink = `${frontend}/candidate/applications`;

    if (user.isEmailVerified) {
      channels.push('email');
      const name = user.firstName || 'Candidate';
      // Interviews, offers and rejections have their own emails; every other
      // status uses the general update
      const tmpl =
        newStatus === 'INTERVIEW_SCHEDULED'
          ? interviewEmailTemplate(name, jobTitle, companyName, applicationsLink)
          : newStatus === 'OFFERED'
            ? offerEmailTemplate(name, jobTitle, companyName, applicationsLink)
            : newStatus === 'REJECTED'
              ? rejectionEmailTemplate(name, jobTitle, companyName)
              : appStatusEmailTemplate(name, jobTitle, companyName, newStatus.toLowerCase());
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const statusWhatsappTarget = this.getWhatsappTarget(
      user,
      candidateUserId,
      'notifyApplicationStatusChange'
    );
    if (statusWhatsappTarget) {
      channels.push('whatsapp');
      const jobLink = `${frontend}/candidate/jobs/${jobId}`;
      // Use specific templates for interview/offer, generic for other statuses
      if (newStatus === 'INTERVIEW_SCHEDULED') {
        const tmpl = interviewWhatsapp(jobTitle, companyName, jobLink);
        whatsappOptions = {
          to: statusWhatsappTarget,
          templateName: tmpl.templateName,
          components: tmpl.components,
        };
      } else if (newStatus === 'OFFERED') {
        const tmpl = jobOfferWhatsapp(jobTitle, companyName, jobLink);
        whatsappOptions = {
          to: statusWhatsappTarget,
          templateName: tmpl.templateName,
          components: tmpl.components,
        };
      } else {
        const tmpl = applicationStatusWhatsapp(
          APPLICATION_STATUS_LABEL[newStatus] ?? newStatus.toLowerCase().replace(/_/g, ' '),
          companyName,
          jobTitle
        );
        whatsappOptions = {
          to: statusWhatsappTarget,
          templateName: tmpl.templateName,
          components: tmpl.components,
        };
      }
    }

    await this.send({
      userId: candidateUserId,
      title: 'Application Update',
      message: `${statusMessage} - ${jobTitle} at ${companyName}`,
      type: newStatus === 'REJECTED' ? NotificationType.WARNING : NotificationType.SUCCESS,
      category: 'application_update',
      link: `/candidate/applications`,
      metadata: { jobId, status: newStatus },
      channels,
      emailOptions,
      whatsappOptions,
    });
  }

  /**
   * Notify candidate that their application was submitted successfully
   */
  async notifyApplicationSubmitted(
    candidateUserId: string,
    jobTitle: string,
    companyName: string,
    jobId: string
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: candidateUserId },
      select: {
        email: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const tmpl = appReceivedEmailTemplate(user.firstName || 'Candidate', jobTitle, companyName);
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(
      user,
      candidateUserId,
      'notifyApplicationSubmitted'
    );
    if (whatsappTarget) {
      channels.push('whatsapp');
      const tmpl = applicationSubmittedWhatsapp(jobTitle, companyName);
      whatsappOptions = {
        to: whatsappTarget,
        templateName: tmpl.templateName,
        components: tmpl.components,
      };
    }

    await this.send({
      userId: candidateUserId,
      title: 'Application Submitted',
      message: `Your application for ${jobTitle} at ${companyName} has been submitted successfully.`,
      type: NotificationType.SUCCESS,
      category: 'application_update',
      link: '/candidate/applications',
      metadata: { jobId },
      channels,
      emailOptions,
      whatsappOptions,
    });
  }

  /**
   * Notify user that their password was changed
   */
  async notifyPasswordChanged(userId: string): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        role: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    // India time, saying so: the server's own zone (UTC) read 5½ hours early.
    const time = istTime();
    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const tmpl = passwordChangedEmailTemplate(time);
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(user, userId, 'notifyPasswordChanged');
    if (whatsappTarget) {
      channels.push('whatsapp');
      const tmpl = securityAlertWhatsapp(`Password changed on ${time}`);
      whatsappOptions = {
        to: whatsappTarget,
        templateName: tmpl.templateName,
        components: tmpl.components,
      };
    }

    await this.send({
      userId,
      title: 'Password Changed',
      message: `Your password was successfully changed on ${time}.`,
      type: NotificationType.WARNING,
      category: 'security',
      link: settingsLinkForRole(user.role),
      channels,
      emailOptions,
      whatsappOptions,
      isEssential: true, // Security alert - always send
    });
  }

  /**
   * Notify user that their account was suspended
   */
  async notifyUserSuspended(userId: string, reason?: string): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    const channels: NotificationChannel[] = ['in_app'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const tmpl = suspendedEmailTemplate(user.firstName || 'User', reason);
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(user, userId, 'notifyUserSuspended');
    if (whatsappTarget) {
      channels.push('whatsapp');
      const tmpl = accountStatusChangedWhatsapp(
        `Your account has been suspended${reason ? `. Reason: ${reason}` : ''}`
      );
      whatsappOptions = {
        to: whatsappTarget,
        templateName: tmpl.templateName,
        components: tmpl.components,
      };
    }

    await this.send({
      userId,
      title: 'Account Suspended',
      message: `Your account has been suspended.${reason ? ` Reason: ${reason}` : ''}`,
      type: NotificationType.ERROR,
      category: 'account',
      channels,
      emailOptions,
      whatsappOptions,
      isEssential: true, // Account status - always send
    });
  }

  /**
   * Notify user that their account was reactivated
   */
  async notifyUserActivated(userId: string): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    const channels: NotificationChannel[] = ['in_app'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const tmpl = reactivatedEmailTemplate(user.firstName || 'User');
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(user, userId, 'notifyUserActivated');
    if (whatsappTarget) {
      channels.push('whatsapp');
      const tmpl = accountStatusChangedWhatsapp(
        'Your account has been reactivated. You can now sign in'
      );
      whatsappOptions = {
        to: whatsappTarget,
        templateName: tmpl.templateName,
        components: tmpl.components,
      };
    }

    await this.send({
      userId,
      title: 'Account Reactivated',
      message: 'Your account has been reactivated. You can now sign in.',
      type: NotificationType.SUCCESS,
      category: 'account',
      channels,
      emailOptions,
      whatsappOptions,
      isEssential: true, // Account status - always send
    });
  }

  /**
   * Notify user that a super-admin deactivated their account. They can no
   * longer sign in, so it goes by email and WhatsApp only.
   */
  async notifyUserDeactivated(userId: string): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    const channels: NotificationChannel[] = [];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const tmpl = deactivatedEmailTemplate(user.firstName || 'User');
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(user, userId, 'notifyUserDeactivated');
    if (whatsappTarget) {
      channels.push('whatsapp');
      const tmpl = accountStatusChangedWhatsapp('Your account has been deactivated');
      whatsappOptions = {
        to: whatsappTarget,
        templateName: tmpl.templateName,
        components: tmpl.components,
      };
    }
    if (!channels.length) return;

    await this.send({
      userId,
      title: 'Account Deactivated',
      message: 'Your account has been deactivated.',
      type: NotificationType.ERROR,
      category: 'account',
      channels,
      emailOptions,
      whatsappOptions,
      isEssential: true, // Account status - always send
    });
  }

  /**
   * Too many failed sign-in attempts locked the account until `lockUntil`.
   * Called once per lock (sign-in refuses a locked account before it counts).
   */
  async notifyAccountLocked(userId: string, lockUntil: Date): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        firstName: true,
        role: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    const unlockTime = lockUntil.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const tmpl = lockedOutEmailTemplate(user.firstName || 'there', `${unlockTime} IST`);
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(user, userId, 'notifyAccountLocked');
    if (whatsappTarget) {
      channels.push('whatsapp');
      const tmpl = securityAlertWhatsapp(
        'Several failed sign-in attempts (your account is locked for now)'
      );
      whatsappOptions = {
        to: whatsappTarget,
        templateName: tmpl.templateName,
        components: tmpl.components,
      };
    }

    await this.send({
      userId,
      title: 'Account Temporarily Locked',
      message: `Too many failed sign-in attempts. Your account is locked until ${unlockTime} IST.`,
      type: NotificationType.WARNING,
      category: 'security',
      link: securitySettingsLinkForRole(user.role),
      channels,
      emailOptions,
      whatsappOptions,
      isEssential: true, // Security alert - always send
    });
  }

  /**
   * A sign-in from somewhere the account couldn't have travelled to since the
   * last one (utils/impossible-travel).
   */
  async notifySuspiciousSignIn(
    userId: string,
    details: {
      ipAddress: string;
      userAgent?: string | null;
      /** What the check saw (utils/impossible-travel), stated in the email */
      travel?: { distanceKm: number; from: string; to: string; minutes: number } | null;
    }
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        firstName: true,
        role: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    const time = istTime();
    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      // Its own email and subject (6 Nov 2026). The device is described
      // ("Chrome 130 on Windows"), not the raw User-Agent the signer chose.
      const tmpl = suspiciousSignInEmailTemplate({
        name: user.firstName ?? null,
        time,
        ipAddress: details.ipAddress,
        device: describeUserAgent(details.userAgent)?.label ?? null,
        travel: details.travel ?? null,
      });
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(user, userId, 'notifySuspiciousSignIn');
    if (whatsappTarget) {
      channels.push('whatsapp');
      const tmpl = securityAlertWhatsapp(
        `A sign-in from an unusual location (IP ${details.ipAddress})`
      );
      whatsappOptions = {
        to: whatsappTarget,
        templateName: tmpl.templateName,
        components: tmpl.components,
      };
    }

    await this.send({
      userId,
      title: 'Suspicious Sign-in',
      message: `Someone signed in to your account from an unusual location (IP ${details.ipAddress}). If this wasn't you, change your password now.`,
      type: NotificationType.WARNING,
      category: 'security',
      link: securitySettingsLinkForRole(user.role),
      channels,
      emailOptions,
      whatsappOptions,
      isEssential: true, // Security alert - always send
    });
  }

  /**
   * WhatsApp on its own, for senders that build their own email and in-app
   * messages. It goes the way every other WhatsApp notification does: to a
   * verified number, honouring the person's WhatsApp setting (unless the
   * message is essential) and the inbox's opt-out and block list.
   */
  async sendWhatsappTemplate(
    userId: string,
    tmpl: WhatsappTemplate,
    opts: { category?: string; isEssential?: boolean; method?: string } = {}
  ): Promise<boolean> {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { whatsappNumber: true, mobileNumber: true, isWhatsappVerified: true },
      });
      if (!user) return false;
      const to = this.getWhatsappTarget(user, userId, opts.method ?? 'sendWhatsappTemplate');
      if (!to) return false;
      const allowed = await this.filterByPreferences(
        userId,
        ['whatsapp'],
        opts.isEssential,
        opts.category
      );
      if (!allowed.includes('whatsapp')) return false;
      notificationsDispatchedTotal.inc({
        channel: 'whatsapp',
        category: notificationCategoryLabel(opts.category),
      });
      await this.dispatchWhatsApp(
        {
          to,
          templateName: tmpl.templateName,
          languageCode: tmpl.languageCode,
          components: tmpl.components,
        },
        opts.isEssential ? 1 : undefined
      );
      return true;
    } catch (error) {
      logger.error(`WhatsApp ${tmpl.templateName} for user ${userId} failed:`, error);
      return false;
    }
  }

  /**
   * Notify user that their verification request was submitted
   */
  async notifyVerificationSubmitted(
    userId: string,
    verificationType: string,
    opts: { reviewHours?: number } = {}
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        email: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    // Each role has its own verification page; employers were sent to the
    // candidate one, which they cannot open.
    const link = verificationPageFor(user.role);
    const label = verificationLabel(verificationType);
    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const verifyEmail = verificationSubmittedEmail({
        name: user.firstName,
        typeLabel: label,
        link: `${frontendBase()}${link}`,
        reviewHours: opts.reviewHours ?? 48,
      });
      emailOptions = {
        to: user.email,
        subject: verifyEmail.subject,
        html: verifyEmail.html,
        text: verifyEmail.text,
      };
    }

    const whatsappTarget = this.getWhatsappTarget(user, userId, 'notifyVerificationSubmitted');
    if (whatsappTarget) {
      channels.push('whatsapp');
      // "Your {type} verification has been {submitted for review}." The
      // document_request template asked them to upload what they just had.
      const waTmpl = verificationResultWhatsapp(label, 'submitted for review');
      whatsappOptions = {
        to: whatsappTarget,
        templateName: waTmpl.templateName,
        components: waTmpl.components,
      };
    }

    await this.send({
      userId,
      title: 'Verification Request Submitted',
      message: `Your ${label} verification request has been submitted and is under review.`,
      type: NotificationType.INFO,
      category: 'verification',
      link,
      channels,
      emailOptions,
      whatsappOptions,
    });
  }

  /**
   * Notify user about verification review result (with proper email)
   *
   * `verificationType` COMPANY is a company's verified badge as a whole (a
   * revocation can cover several requests).
   */
  async notifyVerificationReviewed(
    userId: string,
    verificationType: string,
    status: 'approved' | 'rejected' | 'changes_requested' | 'revoked',
    comments?: string
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        email: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    const link = verificationPageFor(user.role);
    const label = verificationLabel(verificationType);
    const companyBadge =
      user.role === 'EMPLOYER' && ['GST', 'IDENTITY', 'COMPANY'].includes(verificationType);
    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const tmpl = verificationDecisionEmail({
        name: user.firstName,
        typeLabel: label,
        outcome: status,
        comments,
        link: `${frontendBase()}${link}`,
        companyBadge,
      });
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(user, userId, 'notifyVerificationReviewed');
    if (whatsappTarget) {
      channels.push('whatsapp');
      const tmpl =
        status === 'changes_requested'
          ? documentRequestWhatsapp(`${label} verification document`, `${frontendBase()}${link}`)
          : verificationResultWhatsapp(label, status);
      whatsappOptions = {
        to: whatsappTarget,
        templateName: tmpl.templateName,
        components: tmpl.components,
      };
    }

    const note = comments ? ` Note: ${comments}` : '';
    const copy = {
      approved: {
        title: 'Verification Approved',
        message: `Your ${label} verification has been approved.${companyBadge ? ' Your company now shows the Verified badge.' : ''}${note}`,
        type: NotificationType.SUCCESS,
      },
      rejected: {
        title: 'Verification Not Approved',
        message: `Your ${label} verification could not be approved.${note}`,
        type: NotificationType.ERROR,
      },
      changes_requested: {
        title: 'Changes Requested on Your Verification',
        message: `Our team asked for changes to your ${label} verification. Update the request to send it back for review.${note}`,
        type: NotificationType.WARNING,
      },
      revoked: {
        title: 'Verification Revoked',
        message: `Your ${label} verification was revoked.${companyBadge ? ' Your company no longer shows the Verified badge.' : ''}${note}`,
        type: NotificationType.ERROR,
      },
    }[status];

    await this.send({
      userId,
      title: copy.title,
      message: copy.message,
      type: copy.type,
      category: 'verification',
      link,
      channels,
      emailOptions,
      whatsappOptions,
    });
  }

  /**
   * Notify the admins who review this kind of request (multi-channel)
   *
   * Only super-admins and admins granted the subject's view key: every
   * active admin was told about every request, whether or not they could
   * open it.
   */
  async notifyAdminsNewVerification(
    userId: string,
    verificationType: string,
    requestId: string,
    opts: { resubmitted?: boolean; reviewHours?: number } = {}
  ): Promise<void> {
    // Get user details
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        companyProfile: { select: { companyName: true } },
      },
    });

    if (!user) return;

    const userName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email;
    const companyInfo = user.companyProfile?.companyName
      ? ` from ${user.companyProfile.companyName}`
      : '';
    const userRole = user.role === 'EMPLOYER' ? 'Employer' : 'Candidate';
    const link = `/admin/verifications?request=${requestId}`;

    const { verificationReviewers } = await import('./verification.service');
    const admins = await verificationReviewers([user.role]);

    // Import admin email template
    const { verificationRequestReceivedEmailTemplate } =
      await import('../templates/email/admin-verification');

    // Notify each admin
    for (const admin of admins) {
      const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
      let emailOptions;
      let whatsappOptions;

      // Email notification
      if (admin.isEmailVerified) {
        channels.push('email');
        const tmpl = verificationRequestReceivedEmailTemplate(
          verificationType,
          userName,
          userRole,
          companyInfo,
          { requestId, resubmitted: opts.resubmitted, reviewHours: opts.reviewHours }
        );
        emailOptions = {
          to: admin.email,
          subject: tmpl.subject,
          html: tmpl.html,
          text: tmpl.text,
        };
      }

      // WhatsApp notification
      const whatsappTarget = this.getWhatsappTarget(admin, admin.id, 'notifyAdminsNewVerification');
      if (whatsappTarget) {
        channels.push('whatsapp');
        const tmpl = adminAlertWhatsapp(
          `${verificationType} verification request ${opts.resubmitted ? 'updated by' : 'from'} ${userName}`
        );
        whatsappOptions = {
          to: whatsappTarget,
          templateName: tmpl.templateName,
          components: tmpl.components,
        };
      }

      await this.send({
        userId: admin.id,
        title: opts.resubmitted ? 'Verification Request Updated' : 'New Verification Request',
        message: opts.resubmitted
          ? `${userRole} ${userName}${companyInfo} made the changes you asked for on their ${verificationType} verification request.`
          : `${userRole} ${userName}${companyInfo} submitted ${verificationType} verification request.`,
        type: NotificationType.INFO,
        category: 'admin',
        link,
        metadata: {
          requestId,
          verificationType,
          submitterId: userId,
          ...workItem('verification', requestId),
        },
        channels,
        emailOptions,
        whatsappOptions,
      });
    }
  }

  /**
   * Notify user that their account deletion was requested (inline email + in-app)
   */
  async notifyAccountDeletionRequested(userId: string): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        role: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    const channels: NotificationChannel[] = ['in_app'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const tmpl = deletionRequestedEmailTemplate(user.firstName || 'there');
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(user, userId, 'notifyAccountDeletionRequested');
    if (whatsappTarget) {
      channels.push('whatsapp');
      const waTmpl = accountStatusChangedWhatsapp(
        'Your account deletion request has been received. It will be deleted in 30 days. Log in to cancel'
      );
      whatsappOptions = {
        to: whatsappTarget,
        templateName: waTmpl.templateName,
        components: waTmpl.components,
      };
    }

    await this.send({
      userId,
      title: 'Account Deletion Requested',
      message:
        'Your account deletion request has been received. Your account will be deleted in 30 days. Log in to cancel.',
      type: NotificationType.WARNING,
      category: 'account',
      link: settingsLinkForRole(user.role),
      channels,
      emailOptions,
      whatsappOptions,
      isEssential: true,
    });
  }

  /**
   * Notify employer that their job was posted successfully (email + in-app)
   */
  async notifyJobPosted(employerUserId: string, jobTitle: string, jobId: string): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: employerUserId },
      select: {
        email: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    const channels: NotificationChannel[] = ['in_app'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const tmpl = jobPostedEmailTemplate(user.firstName || 'Hiring Manager', jobTitle, jobId);
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(user, employerUserId, 'notifyJobPosted');
    if (whatsappTarget) {
      channels.push('whatsapp');
      const waTmpl = jobPostedWhatsapp(
        jobTitle,
        `${process.env.FRONTEND_URL}/employer/jobs/${jobId}`
      );
      whatsappOptions = {
        to: whatsappTarget,
        templateName: waTmpl.templateName,
        components: waTmpl.components,
      };
    }

    await this.send({
      userId: employerUserId,
      title: 'Job Posted',
      message: `Your job posting "${jobTitle}" is now live.`,
      type: NotificationType.SUCCESS,
      category: 'job',
      link: `/employer/jobs/${jobId}`,
      metadata: { jobId },
      channels,
      emailOptions,
      whatsappOptions,
    });
  }

  /**
   * The employer's job waits for our team before going live: the company
   * isn't verified (job-review.service.ts, 10 Nov 2026). In-app and email;
   * going live is `notifyJobPosted`.
   */
  async notifyJobSentForReview(
    employerUserId: string,
    jobTitle: string,
    jobId: string,
    opts: { scheduled?: boolean } = {}
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: employerUserId },
      select: { email: true, firstName: true, isEmailVerified: true },
    });
    if (!user) return;

    const link = `/employer/jobs/${jobId}`;
    const channels: NotificationChannel[] = ['in_app'];
    let emailOptions;
    if (user.isEmailVerified) {
      channels.push('email');
      const { jobSentForReviewEmail } = await import('../templates/email/job-review');
      const tmpl = jobSentForReviewEmail({
        name: user.firstName,
        jobTitle,
        link: `${frontendBase()}${link}`,
        verifyLink: `${frontendBase()}/employer/verification`,
        scheduled: opts.scheduled,
      });
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    await this.send({
      userId: employerUserId,
      title: 'Job sent for review',
      message: opts.scheduled
        ? `"${jobTitle}" reached its scheduled time. Your company isn't verified yet, so our team checks it first: it goes live as soon as it's approved.`
        : `"${jobTitle}" goes live as soon as our team approves it. Verify your company and your jobs go live without review.`,
      type: NotificationType.INFO,
      category: 'job',
      link,
      metadata: { jobId },
      channels,
      emailOptions,
    });
  }

  /**
   * Our team didn't approve the employer's job: it's a draft again, with the
   * reason (job-review.service.ts). In-app and email.
   */
  async notifyJobNotApproved(
    employerUserId: string,
    jobTitle: string,
    jobId: string,
    reason: string,
    opts: { creditReturned?: boolean } = {}
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: employerUserId },
      select: { email: true, firstName: true, isEmailVerified: true },
    });
    if (!user) return;

    const link = `/employer/jobs/${jobId}/edit`;
    const channels: NotificationChannel[] = ['in_app'];
    let emailOptions;
    if (user.isEmailVerified) {
      channels.push('email');
      const { jobNotApprovedEmail } = await import('../templates/email/job-review');
      const tmpl = jobNotApprovedEmail({
        name: user.firstName,
        jobTitle,
        reason,
        editLink: `${frontendBase()}${link}`,
        creditReturned: Boolean(opts.creditReturned),
      });
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    await this.send({
      userId: employerUserId,
      title: 'Job not approved',
      message: `"${jobTitle}" wasn't approved: ${reason}${opts.creditReturned ? ' The job credit it used is back on your plan.' : ''} Edit it and send it again.`,
      type: NotificationType.WARNING,
      category: 'job',
      link,
      metadata: { jobId },
      channels,
      emailOptions,
    });
  }

  /**
   * Notify applicants that a job has been closed (email + in-app)
   */
  async notifyJobClosed(jobId: string, jobTitle: string, companyName: string): Promise<void> {
    // Find all applicants for this job
    const applications = await prisma.jobApplication.findMany({
      where: { jobId },
      select: { candidate: { select: { userId: true } } },
    });

    if (applications.length === 0) return;

    const uniqueUserIds = [...new Set(applications.map((a) => a.candidate.userId))];

    for (const applicantUserId of uniqueUserIds) {
      const user = await prisma.user.findUnique({
        where: { id: applicantUserId },
        select: {
          email: true,
          firstName: true,
          mobileNumber: true,
          whatsappNumber: true,
          isEmailVerified: true,
          isWhatsappVerified: true,
        },
      });
      if (!user) continue;

      const channels: NotificationChannel[] = ['in_app'];
      let emailOptions;
      let whatsappOptions;

      if (user.isEmailVerified) {
        channels.push('email');
        const tmpl = jobClosedEmailTemplate(user.firstName || 'Candidate', jobTitle, companyName);
        emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
      }

      const whatsappTarget = this.getWhatsappTarget(user, applicantUserId, 'notifyJobClosed');
      if (whatsappTarget) {
        channels.push('whatsapp');
        const waTmpl = applicationStatusWhatsapp(
          APPLICATION_STATUS_LABEL.closed,
          companyName,
          jobTitle
        );
        whatsappOptions = {
          to: whatsappTarget,
          templateName: waTmpl.templateName,
          components: waTmpl.components,
        };
      }

      await this.send({
        userId: applicantUserId,
        title: 'Position Closed',
        message: `The ${jobTitle} position at ${companyName} has been closed.`,
        type: NotificationType.INFO,
        category: 'job',
        link: '/candidate/jobs',
        metadata: { jobId },
        channels,
        emailOptions,
        whatsappOptions,
      }).catch(() => {});
    }
  }

  /**
   * Notify employer that all openings for a job have been filled
   */
  async notifyAllOpeningsFilled(
    employerUserId: string,
    jobTitle: string,
    jobId: string,
    hiredCount: number,
    totalOpenings: number
  ): Promise<void> {
    await this.send({
      userId: employerUserId,
      title: 'All Openings Filled',
      message: `All ${totalOpenings} opening${totalOpenings > 1 ? 's' : ''} for "${jobTitle}" ${totalOpenings > 1 ? 'have' : 'has'} been filled (${hiredCount} hired). Consider closing this job to stop receiving new applications.`,
      type: NotificationType.INFO,
      category: 'job',
      link: `/employer/jobs/${jobId}`,
      metadata: { jobId, hiredCount, totalOpenings },
      channels: ['in_app', 'fcm', 'web_push'],
    }).catch(() => {});
  }

  /**
   * Notify employer that matching candidates were found for their job
   */
  async notifyMatchingCandidatesFound(
    employerUserId: string,
    jobId: string,
    jobTitle: string,
    matchCount: number
  ): Promise<void> {
    if (matchCount === 0) return;
    const user = await prisma.user.findUnique({
      where: { id: employerUserId },
      select: {
        email: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const tmpl = matchingCandidatesFoundEmailTemplate(
        user.firstName || 'Hiring Manager',
        jobTitle,
        matchCount,
        jobId
      );
      emailOptions = { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };
    }

    const whatsappTarget = this.getWhatsappTarget(
      user,
      employerUserId,
      'notifyMatchingCandidatesFound'
    );
    if (whatsappTarget) {
      channels.push('whatsapp');
      // The employer's own template (admin_alert told them to open "the admin dashboard")
      const waTmpl = candidatesMatchedWhatsapp(
        matchCount,
        jobTitle,
        `${process.env.FRONTEND_URL || 'https://hireadda.in'}/employer/jobs/${jobId}/applications`
      );
      whatsappOptions = {
        to: whatsappTarget,
        templateName: waTmpl.templateName,
        components: waTmpl.components,
      };
    }

    await this.send({
      userId: employerUserId,
      title: 'Matching Candidates Found',
      message: `${matchCount} matching candidate${matchCount === 1 ? '' : 's'} found for "${jobTitle}".`,
      type: NotificationType.SUCCESS,
      category: 'job_match',
      link: `/employer/jobs/${jobId}/applications`,
      metadata: { jobId, matchCount },
      channels,
      emailOptions,
      whatsappOptions,
    });
  }

  /**
   * Notify employer that a candidate withdrew their application
   */
  async notifyApplicationWithdrawn(
    employerUserId: string,
    candidateName: string,
    jobTitle: string,
    jobId: string
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: employerUserId },
      select: {
        email: true,
        firstName: true,
        mobileNumber: true,
        whatsappNumber: true,
        isEmailVerified: true,
        isWhatsappVerified: true,
      },
    });
    if (!user) return;

    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push'];
    let emailOptions;
    let whatsappOptions;

    if (user.isEmailVerified) {
      channels.push('email');
      const withdrawnEmail = appWithdrawnEmailTemplate(
        user.firstName || 'Hiring Manager',
        candidateName,
        jobTitle
      );
      emailOptions = {
        to: user.email,
        subject: withdrawnEmail.subject,
        html: withdrawnEmail.html,
        text: withdrawnEmail.text,
      };
    }

    const whatsappTarget = this.getWhatsappTarget(
      user,
      employerUserId,
      'notifyApplicationWithdrawn'
    );
    if (whatsappTarget) {
      channels.push('whatsapp');
      const waTmpl = applicationWithdrawnWhatsapp(candidateName, jobTitle);
      whatsappOptions = {
        to: whatsappTarget,
        templateName: waTmpl.templateName,
        components: waTmpl.components,
      };
    }

    await this.send({
      userId: employerUserId,
      title: 'Application Withdrawn',
      message: `${candidateName} withdrew their application for "${jobTitle}".`,
      type: NotificationType.INFO,
      category: 'application_update',
      link: `/employer/jobs/${jobId}/applications`,
      metadata: { jobId, candidateName },
      channels,
      emailOptions,
      whatsappOptions,
    });
  }

  /**
   * Get user's notifications (paginated)
   */
  async getNotifications(
    userId: string,
    filters: { isRead?: boolean; category?: string; type?: string; page?: number; limit?: number }
  ) {
    const page = filters.page || 1;
    const limit = filters.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = { userId };
    if (filters.isRead !== undefined) where.isRead = filters.isRead;
    if (filters.category) where.category = filters.category;
    if (filters.type) where.type = filters.type;

    const [notifications, total] = await prisma.$transaction([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.notification.count({ where }),
    ]);

    const totalPages = Math.ceil(total / limit);
    return {
      items: notifications,
      total,
      page,
      limit,
      totalPages,
      hasMore: page < totalPages,
    };
  }

  /**
   * Mark a notification as read
   */
  async markAsRead(userId: string, notificationId: string): Promise<void> {
    await prisma.notification.updateMany({
      where: { id: notificationId, userId },
      data: { isRead: true, readAt: new Date() },
    });
  }

  /**
   * Mark all notifications as read
   */
  async markAllAsRead(userId: string): Promise<void> {
    await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  }

  /**
   * Get unread notification count
   */
  async getUnreadCount(userId: string, category?: string): Promise<number> {
    return prisma.notification.count({
      where: {
        userId,
        isRead: false,
        ...(category ? { category } : {}),
      },
    });
  }

  // ===========================
  // WhatsApp target resolution
  // ===========================

  /** Resolve the WhatsApp target number for a user. Returns the number if verified, or null. */
  private getWhatsappTarget(
    user: {
      whatsappNumber: string | null;
      mobileNumber: string | null;
      isWhatsappVerified: boolean;
    },
    userId: string,
    method: string
  ): string | null {
    const target = user.whatsappNumber || user.mobileNumber;
    if (user.isWhatsappVerified && !target) {
      logger.warn(
        `[${method}] WhatsApp verified but no target number for user ${userId} ` +
          `(whatsappNumber=${user.whatsappNumber}, mobileNumber=${user.mobileNumber})`
      );
    }
    return user.isWhatsappVerified && target ? target : null;
  }

  // ===========================
  // Preference filtering
  // ===========================

  /** Map channel names to preference keys for candidate and employer profiles */
  private static readonly CHANNEL_PREF_MAP: Record<
    NotificationChannel,
    { candidate: string; employer: string }
  > = {
    email: { candidate: 'emailNotifications', employer: 'emailApplications' },
    whatsapp: { candidate: 'whatsappNotifications', employer: 'whatsappNotifications' },
    in_app: { candidate: 'inAppNotifications', employer: 'inAppNotifications' },
    fcm: { candidate: 'fcmNotifications', employer: 'fcmNotifications' },
    web_push: { candidate: 'webPushNotifications', employer: 'webPushNotifications' },
  };

  /** Map notification categories to employer email preference keys */
  private static readonly EMPLOYER_EMAIL_CATEGORY_MAP: Record<string, string> = {
    application_update: 'emailApplications',
    job_match: 'emailApplications',
    job: 'emailApplications',
    support_ticket: 'emailMessages',
    verification: 'emailMessages',
    onboarding: 'emailMarketing',
    marketing: 'emailMarketing',
  };

  /**
   * Filter notification channels based on user's saved preferences.
   * If no preferences are saved (null), all channels are allowed (opt-in by default).
   * Essential notifications (security alerts) bypass user preferences for ALL channels.
   */
  private async filterByPreferences(
    userId: string,
    channels: NotificationChannel[],
    isEssential = false,
    category?: string
  ): Promise<NotificationChannel[]> {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      });
      if (!user) return channels;

      let prefs: Record<string, boolean> | null = null;

      if (user.role === 'CANDIDATE') {
        const profile = await prisma.candidateProfile.findUnique({
          where: { userId },
          select: { notificationPreferences: true },
        });
        prefs = profile?.notificationPreferences as Record<string, boolean> | null;
      } else if (user.role === 'EMPLOYER') {
        // The owner's are the company's; a team member has their own
        const { employerNotificationPreferences } = await import('./employer-context.service');
        prefs = (await employerNotificationPreferences(userId)) as Record<string, boolean> | null;
      }

      // No preferences saved → all channels allowed (default on)
      if (!prefs) return channels;

      const isEmployer = user.role === 'EMPLOYER';

      return channels.filter((channel) => {
        // Essential notifications (security alerts) bypass ALL channel preferences
        if (isEssential) return true;

        let prefKey: string | undefined;

        if (channel === 'email' && isEmployer && category) {
          // Employer email: use category-specific preference key
          prefKey =
            NotificationService.EMPLOYER_EMAIL_CATEGORY_MAP[category] || 'emailApplications';
        } else {
          const roleKey = isEmployer ? 'employer' : 'candidate';
          prefKey = NotificationService.CHANNEL_PREF_MAP[channel]?.[roleKey];
        }

        // If no mapping or preference not explicitly set, allow the channel
        if (!prefKey || prefs![prefKey] === undefined) return true;
        return prefs![prefKey] === true;
      });
    } catch (error) {
      logger.error('Failed to check notification preferences, sending to all channels:', error);
      return channels; // Fail open — send notification rather than silently drop
    }
  }

  // ===========================
  // Private dispatch methods
  // ===========================

  private async dispatchEmail(
    options: {
      to: string;
      subject: string;
      html: string;
      text?: string;
      deliveryClass?: 'transactional' | 'bulk';
      userId?: string;
      digestCategory?: string;
    },
    priority?: number
  ): Promise<void> {
    try {
      await emailQueue.add('send-email', options, priority ? { priority } : {});
    } catch (error) {
      logger.error('Failed to enqueue email notification:', error);
    }
  }

  private async dispatchWhatsApp(
    options: {
      to: string;
      templateName: string;
      languageCode?: string;
      components?: any[];
    },
    priority?: number
  ): Promise<void> {
    try {
      // Audit P0 #2: legacy transactional WhatsApp path bypasses inbox opt-out/block checks.
      // Before enqueueing, look up the WaContact by normalized phone. If that contact is
      // explicitly blocked or has opted out, SKIP the send. Utility/transactional messages
      // remain allowed for UNKNOWN/OPTED_IN contacts (including those with no contact row).
      try {
        const normalizedTo = normalizeWaPhone(options.to);
        const contact = await prisma.waContact.findUnique({
          where: { phone: normalizedTo },
          select: { isBlocked: true, optInStatus: true },
        });
        if (contact && (contact.isBlocked || contact.optInStatus === 'OPTED_OUT')) {
          logger.info(
            `Skipping WhatsApp notification to ${normalizedTo}: contact is ` +
              `${contact.isBlocked ? 'blocked' : 'opted out'} (template=${options.templateName})`
          );
          return;
        }
      } catch (lookupError) {
        // Never let the consent lookup break delivery of transactional messages; log and proceed.
        logger.error('WhatsApp opt-out/block lookup failed; proceeding with send:', lookupError);
      }

      await whatsappQueue.add('send-whatsapp', options, priority ? { priority } : {});
    } catch (error) {
      logger.error('Failed to enqueue WhatsApp notification:', error);
    }
  }

  private async dispatchFcm(
    userId: string,
    title: string,
    body: string,
    link?: string,
    data?: Record<string, any>,
    priority?: number
  ): Promise<void> {
    try {
      const deviceTokens = await prisma.deviceToken.findMany({
        where: { userId },
        select: { token: true },
      });

      if (deviceTokens.length === 0) return;

      await fcmQueue.add(
        'send-fcm',
        {
          tokens: deviceTokens.map((d) => d.token),
          title,
          body,
          data: {
            ...(data
              ? Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)]))
              : {}),
            ...(link ? { link } : {}),
          },
        },
        priority ? { priority } : {}
      );
    } catch (error) {
      logger.error('Failed to enqueue FCM notification:', error);
    }
  }

  private async dispatchWebPush(
    userId: string,
    title: string,
    body: string,
    link?: string,
    priority?: number
  ): Promise<void> {
    try {
      const subscriptions = await prisma.pushSubscription.findMany({
        where: { userId },
      });

      for (const sub of subscriptions) {
        await webPushQueue.add(
          'send-web-push',
          {
            subscription: {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload: JSON.stringify({ title, body, url: link }),
          },
          priority ? { priority } : {}
        );
      }
    } catch (error) {
      logger.error('Failed to enqueue Web Push notification:', error);
    }
  }

  private async dispatchInApp(
    userId: string,
    title: string,
    message: string,
    type: NotificationType,
    link?: string
  ): Promise<void> {
    // Try direct Socket.IO emit first (runs in main app process where io is initialized)
    try {
      const { getIO } = await import('../socket');
      const io = getIO();
      const room = io.sockets.adapter.rooms.get(`user:${userId}`);
      if (room && room.size > 0) {
        // User is connected — emit directly
        io.to(`user:${userId}`).emit('notification', {
          title,
          message,
          type: type.toLowerCase(),
          link,
          createdAt: new Date().toISOString(),
        });
        return;
      }
    } catch {
      // Socket.IO not available
    }

    // Fallback: queue via BullMQ in-app worker (handles retry + user will see on next page load)
    try {
      const { inAppQueue } = await import('../jobs/in-app.queue');
      await inAppQueue.add('send-in-app', {
        userId,
        title,
        message,
        type: type.toLowerCase() as 'info' | 'success' | 'warning' | 'error',
        link,
      });
    } catch (error) {
      logger.debug(`In-app queue fallback failed for user ${userId}:`, error);
    }
  }
  /**
   * Tell the account's owner it was signed in to from a device it hasn't used
   * before (multi-channel). `location` is null when the IP couldn't be placed.
   */
  async sendNewDeviceAlert(
    userId: string,
    email: string,
    name: string,
    deviceName: string,
    location: string | null,
    ipAddress: string | null = null
  ): Promise<void> {
    const time = `${new Date().toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    })} IST`;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, mobileNumber: true, whatsappNumber: true, isWhatsappVerified: true },
    });
    const where = location ?? ipAddress ?? 'an unknown location';

    const { newDeviceLoginEmail } = await import('../templates/email/new-device-login');
    const tmpl = newDeviceLoginEmail({
      name,
      device: deviceName,
      location,
      ipAddress,
      time,
      securityUrl: `${process.env.FRONTEND_URL || 'https://hireadda.in'}${securitySettingsLinkForRole(user?.role ?? 'CANDIDATE')}`,
    });

    const channels: NotificationChannel[] = ['in_app', 'fcm', 'web_push', 'email'];
    const emailOptions = { to: email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text };

    let whatsappOptions;
    const whatsappTarget = user ? this.getWhatsappTarget(user, userId, 'sendNewDeviceAlert') : null;
    if (whatsappTarget) {
      channels.push('whatsapp');
      const tmpl = securityAlertWhatsapp(`New login from ${deviceName} at ${where}`);
      whatsappOptions = {
        to: whatsappTarget,
        templateName: tmpl.templateName,
        components: tmpl.components,
      };
    }

    await this.send({
      userId,
      title: 'New Device Login',
      message: `Login from ${deviceName} at ${where}`,
      type: NotificationType.WARNING,
      category: 'security',
      link: securitySettingsLinkForRole(user?.role ?? 'CANDIDATE'),
      channels,
      emailOptions,
      whatsappOptions,
      isEssential: true, // Security alert - always send
    });
  }
}

export const notificationService = new NotificationService();
