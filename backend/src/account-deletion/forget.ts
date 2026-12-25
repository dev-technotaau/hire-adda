import { Prisma, TeamMemberStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { goneEmail } from './gone-email';

/**
 * The copies of a person's details that don't go with their account: rows
 * that stay for someone else (a support ticket's place in the statistics, a
 * company's shortlist, a published review), and tables that name a person by
 * email or id with no link to the account. The personal details in them are
 * taken out, or the row goes. Run before the account is deleted, while they
 * can still be found; safe to run again.
 *
 * Tables that can name a person and are left as they are say why in `KEPT`:
 * the test reads the schema and fails when a new one is in neither place.
 */

export const KEPT: Record<string, string> = {
  AuditLog: 'its personal details are pseudonymised once the account is gone (audit/retention.ts)',
  Order: 'a payment record: the buyer’s details stay on it',
  Payment: 'a payment record',
  PaymentAttempt: 'a payment record',
  GstInvoiceRequest: 'a payment record: the GST details an invoice was asked for with',
  BillingLedger: 'a payment record: amounts only',
  EmailSuppression: 'who must not be written to: forgetting it would start that again',
  EmailUnsubscribe: 'who must not be written to',
  SmsOptOut: 'who must not be written to',
  WaSuppression: 'who must not be written to',
  EmailCampaignRecipient: 'goes with the email contact',
  EmailMessage: 'goes with the email contact',
  EmailInboundMessage: 'deleted by age (jobs/email-cron.worker.ts)',
  EmailThread: 'goes with the email contact',
  EmailContactSetMember: 'goes with the email contact',
  WaWebhookEvent: 'erased with the WhatsApp contact',
  WaFlowResponse: 'erased with the WhatsApp contact',
  WaConversationNote: 'erased with the WhatsApp contact',
  WaCampaignRecipient: 'erased with the WhatsApp contact: the row stays as a count',
  WaLinkClick: 'erased with the WhatsApp contact: the row stays as a count',
  WaConsentEvent: 'erased with the WhatsApp contact: that they opted out stays',
  WaScoreEvent: 'points given to a WhatsApp contact that names nobody any more',
  WaApiSend: 'whether a message was sent, to a WhatsApp contact that names nobody any more',
  WaConversion: 'a sale, by a WhatsApp contact that names nobody any more',
  ResumeBuilderEvent: 'a count: the database empties whose it was',
  CompanyTeamPlatformBlock: 'our team’s block against misuse',
  AdminActivityLog: 'staff accounts only',
  EmailSender: 'our own addresses',
  WaChannel: 'our own numbers',
  WaApiKey: 'our team’s keys, and the servers that used them',
  AgentEvent: 'visits by AI agents, not people',
  WaGroupMessage: 'our team’s WhatsApp groups',
  RazorpayWebhookEvent: 'a payment record, as Razorpay sent it (the account it names is ours)',
  EmployerNotice: 'our notices to companies about jobs from other sites',
  EmployerOptOutRequest: 'a company asking us to stop showing its jobs',
  CommunityPostContact: 'a recruiter’s details on a public post, removed on request there',
};

const REMOVED = 'Removed: the account was deleted at the person’s request.';
const REMOVED_NAME = 'Deleted candidate';

/**
 * Finds what is theirs by their address, in tables with no link to an
 * account, but only once the address is proven: anyone can sign up with
 * somebody else's, and that person's tickets and papers must not go with it.
 */
export const emailFilter = (account: { email: string; isEmailVerified: boolean }) =>
  account.isEmailVerified
    ? { equals: account.email, mode: 'insensitive' as const }
    : // Matches nobody
      { in: [] as string[] };
type ByEmail = ReturnType<typeof emailFilter>;

export interface ForgottenAccount {
  id: string;
  email: string;
  isEmailVerified: boolean;
  mobileNumber: string | null;
  isMobileVerified: boolean;
  /** Empty: WhatsApp is on the mobile number */
  whatsappNumber: string | null;
  isWhatsappVerified: boolean;
}

/**
 * Conversations on WhatsApp: scrubbed with their media, and the number is free
 * for another account (whatsapp-contact.service). The contact linked to the
 * account, and one no account is linked to that has a number they proved is
 * theirs: someone who wrote to us before signing up.
 */
async function forgetWhatsApp(account: ForgottenAccount): Promise<void> {
  const { eraseContactData, normalizeWaPhone } =
    await import('../services/whatsapp-contact.service');
  const theirs = [
    account.isMobileVerified ? account.mobileNumber : null,
    account.isWhatsappVerified ? (account.whatsappNumber ?? account.mobileNumber) : null,
  ].filter((n): n is string => Boolean(n));
  const contacts = await prisma.waContact.findMany({
    where: {
      OR: [
        { userId: account.id },
        ...(theirs.length > 0
          ? [{ userId: null, phone: { in: [...new Set(theirs.map(normalizeWaPhone))] } }]
          : []),
      ],
    },
    select: { id: true },
  });
  for (const { id: contactId } of contacts) {
    await eraseContactData(contactId);
    // Their own words that the module's erasure leaves: what they told a bot,
    // why they gave a rating, what a message answered, and automations' notes
    await prisma.$transaction([
      prisma.waConversation.updateMany({
        where: { contactId },
        data: { flowState: Prisma.DbNull, csatComment: null, followUpReason: null },
      }),
      prisma.waMessage.updateMany({
        where: { contactId },
        data: { contextData: Prisma.DbNull, referral: Prisma.DbNull, reactions: Prisma.DbNull },
      }),
      prisma.waAutomationRun.updateMany({
        where: { contactId },
        data: { facts: Prisma.DbNull, log: Prisma.DbNull, error: null },
      }),
    ]);
  }
}

/**
 * Our emails to them: an opened or clicked one stays as a count, without the
 * address and browser it was read with. Before their contact goes, which is
 * all that says whose it was.
 */
async function forgetEmailVisits(id: string, byEmail: ByEmail): Promise<void> {
  const contacts = await prisma.emailContact.findMany({
    where: { OR: [{ userId: id }, { email: byEmail }] },
    select: { id: true },
  });
  if (contacts.length === 0) return;
  const where = { contactId: { in: contacts.map((c) => c.id) } };
  const nobody = { contactId: null, recipientId: null, ip: null, userAgent: null };
  await prisma.$transaction([
    prisma.emailEvent.updateMany({ where, data: { ...nobody, payload: Prisma.DbNull } }),
    prisma.emailLinkClick.updateMany({ where, data: nobody }),
  ]);
}

/**
 * Their name where a company reads it: the history of a hiring request they
 * were put forward for, the credit that used, and the notices about their
 * applications (which go with the account, so the notices lead nowhere).
 * Before the shortlist's own copy of the name is taken out.
 */
async function forgetNameAtCompanies(id: string): Promise<void> {
  const putForward = await prisma.assistedHiringMatchedProfile.findMany({
    where: { candidateUserId: id, candidateName: { not: REMOVED_NAME } },
    select: { requestId: true, candidateName: true },
  });
  for (const { requestId, candidateName } of putForward) {
    // As it is written inside the event's data: "candidateName": "…" or in a list
    const written = JSON.stringify(candidateName);
    await prisma.$transaction([
      prisma.$executeRaw`
        UPDATE "AssistedHiringEvent"
        SET "data" = replace("data"::text, ${written}, ${JSON.stringify(REMOVED_NAME)})::jsonb
        WHERE "requestId" = ${requestId} AND position(${written} IN "data"::text) > 0`,
      prisma.resourceLedger.updateMany({
        where: {
          refType: 'ASSISTED_HIRING',
          refId: requestId,
          notes: `Assisted hiring: ${candidateName} delivered`,
        },
        data: { notes: `Assisted hiring: ${REMOVED_NAME} delivered` },
      }),
    ]);
  }
  await prisma.$executeRaw`
    WITH "applied" AS (
      SELECT a."id", j."id" AS "jobId", j."companyId",
             concat_ws(' ', nullif(u."firstName", ''), nullif(u."lastName", '')) AS "name"
      FROM "JobApplication" a
      JOIN "CandidateProfile" p ON p."id" = a."candidateId"
      JOIN "User" u ON u."id" = p."userId"
      JOIN "JobPost" j ON j."id" = a."jobId"
      WHERE p."userId" = ${id}
    ), "told" AS (
      SELECT c."userId" FROM "CompanyProfile" c JOIN "applied" x ON x."companyId" = c."id"
      UNION
      SELECT m."userId" FROM "EmployerTeamMember" m JOIN "applied" x ON x."companyId" = m."companyId"
    )
    DELETE FROM "Notification" n
    WHERE n."userId" IN (SELECT "userId" FROM "told" WHERE "userId" IS NOT NULL)
      AND n."category" = 'application_update'
      AND EXISTS (
        SELECT 1 FROM "applied" x
        WHERE n."metadata"->>'applicationId' = x."id"
           OR (n."metadata"->>'jobId' = x."jobId" AND n."metadata"->>'candidateName' = x."name")
      )`;
}

const FIREBASE_WAIT_MS = 15_000;

/**
 * What Google's Firebase keeps: the copy of their plan, when they were last
 * online, and the sign-in made for them there. It never holds the deletion
 * up: with the account gone these name nobody, and a service that is switched
 * off would hold it up for good.
 */
async function forgetFirebase({ id, email, isEmailVerified }: ForgottenAccount): Promise<void> {
  const { auth, firestore, realtimeDb } = await import('../config/firebase');
  const parts: Array<[string, () => Promise<unknown> | undefined]> = [
    [
      'plan copy',
      () => firestore?.recursiveDelete(firestore.collection('users').doc(id)) ?? undefined,
    ],
    ['last online', () => realtimeDb?.ref(`presence/${id}`).remove()],
    [
      'sign-in',
      async () => {
        const found = await auth?.getUsers([{ uid: id }, ...(isEmailVerified ? [{ email }] : [])]);
        // By the address only where it is proven there too
        const theirs = found?.users.filter((u) => u.uid === id || u.emailVerified) ?? [];
        if (theirs.length > 0) await auth?.deleteUsers(theirs.map((u) => u.uid));
      },
    ],
  ];
  for (const [what, run] of parts) {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        run(),
        new Promise((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('no answer')), FIREBASE_WAIT_MS);
        }),
      ]);
    } catch (err) {
      logger.warn('A copy in Firebase of an account being deleted was not deleted', {
        userId: id,
        what,
        err: err instanceof Error ? err.message : err,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}

export async function forgetCopies(account: ForgottenAccount): Promise<void> {
  const { id, email, isEmailVerified } = account;
  const byEmail = emailFilter(account);

  await forgetWhatsApp(account);
  await forgetFirebase(account);
  await forgetEmailVisits(id, byEmail);
  await forgetNameAtCompanies(id);

  const tickets = { OR: [{ userId: id }, { guestEmail: byEmail }] };
  await prisma.$transaction([
    // The support ticket stays as a number in the team's figures, without a word of it
    prisma.ticketAttachment.deleteMany({ where: { ticket: tickets } }),
    prisma.ticketMessage.updateMany({
      where: { ticket: tickets },
      data: { body: REMOVED, subject: null, senderName: 'Removed' },
    }),
    prisma.supportTicket.updateMany({
      where: tickets,
      data: {
        subject: 'Removed',
        description: REMOVED,
        guestName: null,
        guestEmail: null,
        requesterPhone: null,
        emailDomain: null,
        satisfactionComment: null,
        clientMeta: Prisma.DbNull,
        sourceUrl: null,
        previousUrl: null,
        referrer: null,
        // A link to the conversation that was emailed stops working
        accessTokenVersion: { increment: 1 },
      },
    }),
    prisma.contactMessage.deleteMany({ where: { email: byEmail } }),
    prisma.hiringEnquiry.deleteMany({ where: { OR: [{ userId: id }, { email: byEmail }] } }),
    prisma.quoteRequest.updateMany({
      where: { OR: [{ userId: id }, { email: byEmail }] },
      data: {
        contactPerson: 'Removed',
        designation: null,
        email: goneEmail(id),
        phone: '',
        additionalNotes: null,
        ipAddress: null,
        userAgent: null,
        metadata: Prisma.DbNull,
      },
    }),

    // Marketing and message logs. A contact's email conversations go with it
    prisma.emailContact.deleteMany({ where: { OR: [{ userId: id }, { email: byEmail }] } }),
    prisma.emailSendLog.deleteMany({ where: { toEmail: byEmail } }),
    prisma.smsMessage.updateMany({ where: { userId: id }, data: { to: '' } }),

    // A company's shortlist keeps its place for a candidate, not who it was
    prisma.assistedHiringMatchedProfile.updateMany({
      where: { candidateUserId: id },
      data: {
        candidateName: REMOVED_NAME,
        candidateHeadline: null,
        candidateExperience: null,
        candidateLocation: null,
        candidateEmail: null,
        candidatePhone: null,
        candidateSkills: [],
        currentCompany: null,
        currentCtc: null,
        expectedCtc: null,
        noticePeriod: null,
        qualification: null,
        notes: null,
        employerNote: null,
        resumeUrl: null,
        resumeKey: null,
        resumeFileName: null,
        resumeMimeType: null,
      },
    }),
    // A published review stays, as it always was: with no name
    prisma.companyReview.updateMany({
      where: { OR: [{ userId: id }, { guestEmail: byEmail }] },
      data: { guestEmail: null, ipAddress: null, userAgent: null },
    }),
    prisma.companyReviewReport.updateMany({
      where: { reporterUserId: id },
      data: { reporterUserId: null },
    }),
    prisma.jobReport.updateMany({
      where: { OR: [{ userId: id }, { reporterEmail: byEmail }] },
      data: { reporterEmail: null },
    }),
    prisma.communityReport.updateMany({ where: { email: byEmail }, data: { email: null } }),
    // A CV our team kept under their email (its files: files.ts)
    prisma.offPlatformCandidate.deleteMany({ where: { email: byEmail } }),
    // What a fraud check saw (an email, an address); that it happened stays
    prisma.fraudSignalEvent.updateMany({
      where: { userId: id },
      data: { evidence: Prisma.DbNull, notes: null },
    }),
    // Their claims to a company's page, with the details and papers they gave
    prisma.companyClaim.deleteMany({ where: { OR: [{ userId: id }, { email: byEmail }] } }),
    prisma.companyRegistrationMatch.deleteMany({ where: { userId: id } }),
    prisma.companyIdentityCase.updateMany({
      where: { OR: [{ reporterUserId: id }, { reporterEmail: byEmail }] },
      data: { reporterUserId: null, reporterEmail: null },
    }),

    // A company's own list of people it won't have on its team
    prisma.companyTeamBlock.deleteMany({ where: { OR: [{ userId: id }, { email: byEmail }] } }),
    // An invitation nobody can answer any more
    prisma.employerTeamMember.updateMany({
      where: {
        userId: null,
        invitedEmail: byEmail,
        status: { in: [TeamMemberStatus.PENDING, TeamMemberStatus.EXPIRED] },
      },
      data: {
        status: TeamMemberStatus.REVOKED,
        revokedAt: new Date(),
        removeReason: 'The account was closed',
        inviteToken: null,
        inviteTokenHash: null,
      },
    }),
    // Their place in other companies' teams: the history stays, not the address
    prisma.$executeRaw`
      UPDATE "EmployerTeamMember"
      SET "invitedEmail" = 'deleted-' || "id" || '@deleted.invalid',
          "title" = NULL, "inviteMessage" = NULL, "notificationPreferences" = NULL
      WHERE "userId" = ${id}
        OR (${isEmailVerified} AND lower("invitedEmail") = lower(${email}))`,
    prisma.teamActivity.updateMany({
      where: { OR: [{ targetUserId: id }, { targetEmail: byEmail }] },
      data: { targetEmail: null },
    }),

    // Visits and searches: counted, and nobody's any more
    prisma.pageView.updateMany({ where: { userId: id }, data: { userId: null } }),
    prisma.trackingEvent.updateMany({ where: { userId: id }, data: { userId: null } }),
    prisma.searchEvent.updateMany({ where: { userId: id }, data: { userId: null } }),
    prisma.jobOutboundClick.updateMany({ where: { userId: id }, data: { userId: null } }),
  ]);
}
