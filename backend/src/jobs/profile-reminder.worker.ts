import type { Job } from 'bullmq';
import type { Prisma } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { notificationService } from '../services/notification.service';
import { profileCompletionReminder } from '../templates/email/onboarding';
import { profileCompletionWhatsapp } from '../templates/whatsapp';
import { getProfileCompleteness } from '../services/profile-completeness';

export async function handleProfileReminder(job: Job) {
  logger.info(`Processing profile completion reminders ${job.id}`);

  // Candidates with incomplete profiles (< 80%) who registered > 3 days ago,
  // their account active and not suspended (13 Nov 2026: suspended and
  // deactivated accounts were reminded too)
  const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  const eligible = {
    role: 'CANDIDATE',
    isActive: true,
    isSuspended: false,
    deletionRequestedAt: null,
    isEmailVerified: true,
    createdAt: { lt: threeDaysAgo },
  } satisfies Prisma.UserWhereInput;
  const contact = {
    email: true,
    firstName: true,
    mobileNumber: true,
    whatsappNumber: true,
    isWhatsappVerified: true,
  } satisfies Prisma.UserSelect;
  const [withProfile, notStarted] = await Promise.all([
    prisma.candidateProfile.findMany({
      where: { profileCompleteness: { lt: 80 }, user: eligible },
      select: { userId: true, profileCompleteness: true, user: { select: contact } },
      take: 200,
    }),
    // Those who never saved anything (they left onboarding before finishing
    // or skipping it) have no profile record, so the query above never found
    // them: reminded too, at 0% (13 Nov 2026)
    prisma.user.findMany({
      where: { ...eligible, candidateProfile: { is: null } },
      select: { id: true, ...contact },
      take: 200,
    }),
  ]);
  const candidates = [
    ...withProfile,
    ...notStarted.map(({ id, ...user }) => ({ userId: id, profileCompleteness: 0, user })),
  ];

  let sentCount = 0;
  for (const candidate of candidates) {
    try {
      // The score as it stands, for their career stage, with the one thing to
      // do next (27 Nov 2026; services/profile-completeness.ts). A profile the
      // version-2 score puts at 80% or more isn't reminded.
      const now = await getProfileCompleteness(candidate.userId);
      const progress = now.percentage;
      if (progress >= 80) continue;
      const nextStep = now.nextSteps[0]?.action ?? null;
      const name = candidate.user.firstName || 'Candidate';
      const emailTmpl = profileCompletionReminder(name, progress, {
        stage: now.essentials.length ? now.stage.stage : undefined,
        nextStep,
      });

      const channels: ('in_app' | 'email' | 'whatsapp')[] = ['in_app', 'email'];
      let whatsappOptions;

      const whatsappTarget = candidate.user.whatsappNumber || candidate.user.mobileNumber;
      if (candidate.user.isWhatsappVerified && whatsappTarget) {
        channels.push('whatsapp');
        const waTmpl = profileCompletionWhatsapp(name, progress);
        whatsappOptions = {
          to: whatsappTarget,
          templateName: waTmpl.templateName,
          components: waTmpl.components,
        };
      }

      await notificationService.send({
        userId: candidate.userId,
        title: progress > 0 ? 'Complete Your Profile' : 'Set Up Your Profile',
        message:
          progress > 0
            ? `Your profile is ${progress}% complete.${nextStep ? ` Next: ${nextStep}.` : ' Complete it to get more job matches.'}`
            : "You haven't set up your profile yet. Add your skills and experience so employers can find you.",
        type: 'INFO',
        category: 'onboarding',
        // Not started: the guided set-up, where they left off
        link: progress > 0 ? '/candidate/profile' : '/candidate/onboarding',
        channels,
        emailOptions: {
          to: candidate.user.email,
          subject: emailTmpl.subject,
          html: emailTmpl.html,
          text: emailTmpl.text,
        },
        whatsappOptions,
      });
      sentCount++;
    } catch {
      logger.debug(`Failed to send profile reminder to ${candidate.userId}`);
    }
  }

  logger.info(`Profile completion reminders sent: ${sentCount}/${candidates.length}`);
  return { sent: sentCount, total: candidates.length };
}
