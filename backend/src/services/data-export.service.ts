import prisma from '../config/prisma';
import logger from '../config/logger';
import { dataExportQueue } from '../jobs/data-export.queue';
import { htmlToPlainText } from '../utils/rich-text';

interface ExportedData {
  exportedAt: string;
  user: Record<string, unknown>;
  candidateProfile: Record<string, unknown> | null;
  companyProfile: Record<string, unknown> | null;
  savedJobs: unknown[];
  verificationRequests: unknown[];
  notifications: unknown[];
  consents: unknown[];
  knownDevices: unknown[];
  loginLocations: unknown[];
  auditLogs: unknown[];
  supportTickets: unknown[];
  hiringEnquiries: unknown[];
  contactMessages: unknown[];
  /** Employer teams: the seats the person holds or held, and the requests to join they made */
  teamSeats: unknown[];
  teamJoinRequests: unknown[];
  /** Assisted Hiring: the requests the account bought or had opened, with what it wrote and was told */
  assistedHiringRequests: unknown[];
  /** A candidate: where Hire Adda's team shared their profile through Assisted Hiring */
  assistedHiringShares: unknown[];
  /** A candidate: their saved resume designs (the resume builder), with any title or summary written for one */
  resumeDesigns: unknown[];
  /** A candidate: employers' requests to connect with their anonymous profile, and their answers */
  connectRequests: unknown[];
}

/**
 * Collect all user data for GDPR export.
 */
export async function collectUserData(userId: string): Promise<ExportedData> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      avatar: true,
      mobileNumber: true,
      isMobileVerified: true,
      isWhatsappVerified: true,
      isActive: true,
      isEmailVerified: true,
      mfaEnabled: true,
      lastLoginAt: true,
      lastActiveAt: true,
      createdAt: true,
      updatedAt: true,
      deletionRequestedAt: true,
    },
  });

  if (!user) throw new Error('User not found');

  const [
    candidateProfile,
    companyProfile,
    savedJobs,
    verificationRequests,
    notifications,
    consents,
    knownDevices,
    loginLocations,
    auditLogs,
  ] = await Promise.all([
    prisma.candidateProfile.findUnique({
      where: { userId },
      select: {
        headline: true,
        bio: true,
        currentLocation: true,
        preferredLocations: true,
        resume: true,
        city: true,
        state: true,
        country: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.companyProfile.findUnique({
      where: { userId },
      select: {
        companyName: true,
        description: true,
        industry: true,
        website: true,
        locations: true,
        companySize: true,
        logo: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.savedJob.findMany({
      where: { userId },
      select: { jobId: true, createdAt: true },
    }),
    prisma.verificationRequest.findMany({
      where: { userId },
      select: { type: true, status: true, createdAt: true, reviewedAt: true },
    }),
    prisma.notification.findMany({
      where: { userId },
      select: { title: true, message: true, type: true, isRead: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    }),
    prisma.userConsent.findMany({
      where: { userId },
      select: { type: true, version: true, givenAt: true, revokedAt: true },
    }),
    prisma.knownDevice.findMany({
      where: { userId },
      select: { name: true, ipAddress: true, location: true, lastUsedAt: true, createdAt: true },
    }),
    prisma.loginLocation.findMany({
      where: { userId },
      select: { ipAddress: true, country: true, city: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    prisma.auditLog.findMany({
      where: { performedBy: userId },
      select: { action: true, entity: true, entityId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    }),
  ]);

  // Help desk: tickets on the account or sent from its address while signed
  // out, with what the person and the team wrote to each other (never
  // internal notes); hiring enquiries; contact messages. File contents stay
  // out, as everywhere in this export.
  const byEmail = { equals: user.email, mode: 'insensitive' as const };
  const [
    tickets,
    enquiries,
    contactMessages,
    teamSeats,
    teamJoinRequests,
    assistedRequests,
    assistedShares,
  ] = await Promise.all([
    prisma.supportTicket.findMany({
      where: { OR: [{ userId }, { guestEmail: byEmail }] },
      select: {
        ticketNumber: true,
        subject: true,
        description: true,
        category: true,
        status: true,
        priority: true,
        requesterPhone: true,
        preferredContact: true,
        callbackWindow: true,
        sourceUrl: true,
        satisfaction: true,
        satisfactionComment: true,
        satisfactionAt: true,
        createdAt: true,
        resolvedAt: true,
        closedAt: true,
        messages: {
          where: { isInternal: false },
          orderBy: { createdAt: 'asc' },
          take: 500,
          select: {
            senderType: true,
            senderName: true,
            subject: true,
            body: true,
            channel: true,
            createdAt: true,
            attachments: {
              where: { isInternal: false },
              select: { fileName: true, mimeType: true, size: true, createdAt: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
    prisma.hiringEnquiry.findMany({
      where: { OR: [{ userId }, { email: byEmail }] },
      select: {
        enquiryNumber: true,
        status: true,
        contactName: true,
        email: true,
        phone: true,
        designation: true,
        companyName: true,
        companyWebsite: true,
        companySize: true,
        industry: true,
        hiringFor: true,
        positions: true,
        locations: true,
        timeline: true,
        workMode: true,
        experienceLevel: true,
        budgetRange: true,
        services: true,
        message: true,
        preferredContact: true,
        callbackWindow: true,
        createdAt: true,
        closedAt: true,
        // What the hiring team emailed them; the team's own notes stay internal
        activities: {
          where: { type: 'EMAIL_SENT' },
          orderBy: { createdAt: 'asc' },
          select: { body: true, createdAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    prisma.contactMessage.findMany({
      where: { email: byEmail },
      select: { name: true, email: true, subject: true, message: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
    // Seats on companies' teams (and invitations to this address), with what
    // the person wrote or was told: titles, notes, reasons
    prisma.employerTeamMember.findMany({
      where: { OR: [{ userId }, { invitedEmail: byEmail }] },
      select: {
        company: { select: { companyName: true } },
        invitedEmail: true,
        role: true,
        status: true,
        title: true,
        inviteMessage: true,
        invitedAt: true,
        respondedAt: true,
        declineReason: true,
        joinedAt: true,
        suspendedAt: true,
        suspendReason: true,
        revokedAt: true,
        removeReason: true,
        permissionGrants: true,
        permissionRevokes: true,
        notificationPreferences: true,
        source: true,
      },
      orderBy: { invitedAt: 'desc' },
      take: 100,
    }),
    prisma.companyJoinRequest.findMany({
      where: { requesterUserId: userId },
      select: {
        company: { select: { companyName: true } },
        status: true,
        title: true,
        message: true,
        role: true,
        decisionNote: true,
        createdAt: true,
        decidedAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    // Requests the account bought (the brief, messages both ways, the
    // delivered shortlist's names, its verdicts); the team's notes stay internal
    prisma.assistedHiringRequest.findMany({
      where: { employerId: userId },
      select: {
        reference: true,
        status: true,
        roleTitle: true,
        requirementText: true,
        preferredSkills: true,
        preferredLocation: true,
        budgetRange: true,
        noticePeriod: true,
        contactEmail: true,
        contactPhone: true,
        callScheduledAt: true,
        createdAt: true,
        expiresAt: true,
        deliveredAt: true,
        completedAt: true,
        cancelledAt: true,
        cancelReason: true,
        employerRating: true,
        employerFeedback: true,
        company: { select: { companyName: true } },
        // Each role it hired for, with its brief (27 Nov 2026)
        roles: {
          orderBy: { position: 'asc' },
          select: {
            title: true,
            vacancies: true,
            level: true,
            ctcBand: true,
            profilesCommitted: true,
            requirementText: true,
            mustHaveSkills: true,
            niceToHaveSkills: true,
            education: true,
            experienceMin: true,
            experienceMax: true,
            locations: true,
            workMode: true,
            employmentType: true,
            noticePeriod: true,
            ctcMin: true,
            ctcMax: true,
            joinBy: true,
            notes: true,
          },
        },
        matchedProfiles: {
          where: { deliveredAt: { not: null } },
          select: {
            candidateName: true,
            deliveredAt: true,
            employerStatus: true,
            employerNote: true,
            role: { select: { title: true } },
          },
        },
        events: {
          where: { visibleToEmployer: true, action: 'MESSAGE' },
          orderBy: { createdAt: 'asc' },
          select: { actor: true, body: true, createdAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    // A candidate: the companies their profile went to (delivered only)
    prisma.assistedHiringMatchedProfile.findMany({
      where: { candidateUserId: userId, deliveredAt: { not: null } },
      select: {
        deliveredAt: true,
        // What the team wrote about them for the company (27 Nov 2026)
        candidateHeadline: true,
        qualification: true,
        currentCtc: true,
        expectedCtc: true,
        noticePeriod: true,
        role: { select: { title: true } },
        request: {
          select: { reference: true, roleTitle: true, company: { select: { companyName: true } } },
        },
      },
      orderBy: { deliveredAt: 'desc' },
      take: 200,
    }),
  ]);

  // Files are kept private (docs/r2-storage/PLAN.md): their stored addresses
  // are not served, so the export says where to download them instead
  const filesAt = `Kept with your account: sign in at ${(process.env.FRONTEND_URL || 'https://hireadda.in').replace(/\/+$/, '')}/candidate/profile to download it`;

  return {
    exportedAt: new Date().toISOString(),
    user: user as Record<string, unknown>,
    candidateProfile: candidateProfile
      ? ({
          ...candidateProfile,
          resume: candidateProfile.resume ? filesAt : null,
        } as Record<string, unknown>)
      : null,
    companyProfile: companyProfile as Record<string, unknown> | null,
    savedJobs,
    verificationRequests,
    notifications,
    consents,
    knownDevices,
    loginLocations,
    auditLogs,
    supportTickets: tickets.map((t) => ({
      ...t,
      messages: t.messages.map((m) => ({ ...m, body: htmlToPlainText(m.body) })),
    })),
    hiringEnquiries: enquiries.map(({ activities, ...e }) => ({
      ...e,
      emailsFromHireAdda: activities.map((a) => ({ sentAt: a.createdAt, text: a.body })),
    })),
    contactMessages,
    teamSeats: teamSeats.map(({ company, ...seat }) => ({ company: company.companyName, ...seat })),
    teamJoinRequests: teamJoinRequests.map(({ company, ...r }) => ({
      company: company.companyName,
      ...r,
    })),
    assistedHiringRequests: assistedRequests.map(({ company, events, matchedProfiles, ...r }) => ({
      company: company?.companyName ?? null,
      ...r,
      deliveredProfiles: matchedProfiles.map(({ role, ...p }) => ({
        ...p,
        role: role?.title ?? null,
      })),
      messages: events.map((e) => ({ from: e.actor, text: e.body, at: e.createdAt })),
    })),
    assistedHiringShares: assistedShares.map((s) => ({
      company: s.request.company?.companyName ?? null,
      role: s.role?.title ?? s.request.roleTitle,
      reference: s.request.reference,
      sharedAt: s.deliveredAt,
      // What the company was told about them
      shared: {
        headline: s.candidateHeadline,
        qualification: s.qualification,
        currentCtc: s.currentCtc,
        expectedCtc: s.expectedCtc,
        noticePeriod: s.noticePeriod,
      },
    })),
    resumeDesigns: (
      await prisma.resumeDesign.findMany({
        where: { userId },
        select: {
          name: true,
          templateId: true,
          settings: true,
          isDefault: true,
          lastGeneratedAt: true,
          // Each version's own PDF (26 Nov 2026)
          generatedUrl: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'asc' },
      })
    ).map(({ generatedUrl, ...design }) => ({ ...design, pdf: generatedUrl ? filesAt : null })),
    // The anonymous profile (STAGE-FEATURES EP4): who asked, about what, and the answer
    connectRequests: (
      await prisma.candidateConnectRequest.findMany({
        where: { candidateUserId: userId },
        select: {
          company: { select: { companyName: true } },
          jobId: true,
          message: true,
          status: true,
          createdAt: true,
          respondedAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      })
    ).map(({ company, ...r }) => ({ company: company.companyName, ...r })),
  };
}

/**
 * Queue a data export job for async processing.
 * The worker will collect data, generate JSON, and email a download link.
 */
export async function requestDataExport(userId: string, email: string): Promise<void> {
  await dataExportQueue.add('export-user-data', { userId, email });
  logger.info(`Data export queued for user ${userId}`);
}
