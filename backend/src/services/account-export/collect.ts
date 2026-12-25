import { Role, type Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { htmlToPlainText } from '../../utils/rich-text';
import { CANDIDATE_MADE } from '../application-origin';
import { confidentialEmployersOf } from '../confidential-employers';
import { companyNameForCandidate, CONFIDENTIAL_COMPANY_NAME } from '../public-sanitiser';
import { extractR2KeyFromUrl } from '../storage.service';

/**
 * Everything Hire Adda holds about one account, for "Download my data"
 * (23 Dec 2026; archive.ts makes the file). Settings promised the person's
 * profile, applications and the rest: the old collection had a tenth of the
 * profile and no applications, and it was never sent.
 *
 * What goes in: what the person gave us, what they did, what we sent them and
 * whom we shared their details with. What stays out: secrets (passwords,
 * codes, keys), other people's details (an employer's candidates, an
 * applicant's employer's private notes), and the company behind a
 * confidential job. Every table linked to an account is either read here or
 * named with a reason in `LEFT_OUT`: the test reads the schema and fails when
 * a new one is in neither.
 */

/** Rows of one kind at most: far past any real account, and a stop for a runaway one. */
const MOST = 5000;

export interface AccountData {
  exportedAt: string;
  [section: string]: unknown;
}

interface Account {
  id: string;
  email: string;
  role: Role;
  mobileNumber: string | null;
  whatsappNumber: string | null;
}

interface Section {
  key: string;
  /** Only for these accounts (left out: every account) */
  roles?: Role[];
  load(account: Account): Promise<unknown>;
}

/** A job as the person knows it: its title, place and the company they may be shown. */
const JOB_NAMED = {
  title: true,
  location: true,
  isConfidential: true,
  company: { select: { companyName: true } },
} satisfies Prisma.JobPostSelect;

type NamedJob = Prisma.JobPostGetPayload<{ select: typeof JOB_NAMED }>;
const named = (job: NamedJob) => ({
  job: job.title,
  company: companyNameForCandidate(job),
  location: job.location,
});

/** Each entry of a JSON list without the given keys. */
const without = (list: unknown, keys: string[]) =>
  Array.isArray(list)
    ? list.map((entry) =>
        entry && typeof entry === 'object' && !Array.isArray(entry)
          ? Object.fromEntries(Object.entries(entry).filter(([k]) => !keys.includes(k)))
          : entry
      )
    : (list ?? null);

/** Paise as rupees, with what they are ("499.00 INR"). */
const money = (paise: number | null | undefined, currency = 'INR') =>
  paise == null ? null : `${(paise / 100).toFixed(2)} ${currency}`;

const CANDIDATE: Role[] = [Role.CANDIDATE];
const EMPLOYER: Role[] = [Role.EMPLOYER];

const SECTIONS: Section[] = [
  // ── The account ───────────────────────────────────────────────────────
  {
    key: 'account',
    load: async ({ id }) => {
      const user = await prisma.user.findUniqueOrThrow({
        where: { id },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          avatar: true,
          isEmailVerified: true,
          pendingEmail: true,
          mobileNumber: true,
          isMobileVerified: true,
          pendingMobileNumber: true,
          whatsappNumber: true,
          isWhatsappVerified: true,
          googleId: true,
          linkedinId: true,
          mfaEnabled: true,
          uiPreferences: true,
          isActive: true,
          isSuspended: true,
          lastLoginAt: true,
          lastLoginIp: true,
          lastActiveAt: true,
          createdAt: true,
          updatedAt: true,
          deletionRequestedAt: true,
        },
      });
      const { googleId, linkedinId, ...rest } = user;
      return { ...rest, signsInWithGoogle: !!googleId, signsInWithLinkedin: !!linkedinId };
    },
  },
  {
    key: 'consents',
    load: ({ id }) =>
      prisma.userConsent.findMany({
        where: { userId: id },
        select: { type: true, version: true, givenAt: true, revokedAt: true, ipAddress: true },
        orderBy: { givenAt: 'asc' },
      }),
  },

  // ── A candidate ───────────────────────────────────────────────────────
  {
    key: 'candidateProfile',
    roles: CANDIDATE,
    load: async ({ id }) => {
      const profile = await prisma.candidateProfile.findUnique({
        where: { userId: id },
        // The files themselves are in the download (archive.ts); their stored
        // addresses open nothing
        omit: {
          id: true,
          userId: true,
          resume: true,
          generatedResumeUrl: true,
          imageVariants: true,
        },
      });
      return (
        profile && { ...profile, additionalResumes: without(profile.additionalResumes, ['url']) }
      );
    },
  },
  {
    key: 'applications',
    roles: CANDIDATE,
    load: async ({ id }) => {
      const rows = await prisma.jobApplication.findMany({
        where: { candidate: { userId: id } },
        select: {
          status: true,
          source: true,
          appliedAt: true,
          viewedAt: true,
          selectedAt: true,
          offeredAt: true,
          hiredAt: true,
          updatedAt: true,
          coverLetter: true,
          candidateNotes: true,
          interviewDate: true,
          rejectionReason: true,
          offerDetails: true,
          matchScore: true,
          appliedMatchScore: true,
          resumeSnapshot: true,
          job: { select: JOB_NAMED },
          screeningAnswers: {
            select: { answer: true, question: { select: { question: true } } },
            orderBy: { question: { displayOrder: 'asc' } },
          },
          stages: { select: { status: true, at: true }, orderBy: { at: 'asc' } },
        },
        orderBy: { appliedAt: 'desc' },
        take: MOST,
      });
      return rows.map(({ job, screeningAnswers, resumeSnapshot, ...a }) => ({
        ...named(job),
        ...a,
        answers: screeningAnswers.map((s) => ({ question: s.question.question, answer: s.answer })),
        resumeSent: Boolean(resumeSnapshot),
      }));
    },
  },
  {
    key: 'applicationsOnOtherSites',
    roles: CANDIDATE,
    load: async ({ id }) => {
      const [marked, leads] = await Promise.all([
        prisma.externalApplication.findMany({
          where: { userId: id },
          select: {
            status: true,
            firstClickAt: true,
            markedAt: true,
            jobPost: { select: JOB_NAMED },
          },
          orderBy: { firstClickAt: 'desc' },
          take: MOST,
        }),
        prisma.externalApplyLead.findMany({
          where: { userId: id },
          select: {
            kind: true,
            name: true,
            email: true,
            location: true,
            mobileNumber: true,
            clicks: true,
            firstAt: true,
            lastAt: true,
            jobPost: { select: JOB_NAMED },
          },
          orderBy: { firstAt: 'desc' },
          take: MOST,
        }),
      ]);
      return {
        applied: marked.map(({ jobPost, ...a }) => ({ ...named(jobPost), ...a })),
        detailsGiven: leads.map(({ jobPost, ...l }) => ({ ...named(jobPost), ...l })),
      };
    },
  },
  {
    key: 'savedJobs',
    roles: CANDIDATE,
    load: async ({ id }) => {
      const rows = await prisma.savedJob.findMany({
        where: { userId: id },
        select: { createdAt: true, job: { select: JOB_NAMED } },
        orderBy: { createdAt: 'desc' },
        take: MOST,
      });
      return rows.map((r) => ({ ...named(r.job), savedAt: r.createdAt }));
    },
  },
  {
    key: 'jobAlerts',
    roles: CANDIDATE,
    load: ({ id }) =>
      prisma.jobAlert.findMany({
        where: { userId: id },
        omit: { id: true, userId: true },
        orderBy: { createdAt: 'desc' },
        take: MOST,
      }),
  },
  {
    key: 'followedCompanies',
    load: async ({ id }) => {
      const rows = await prisma.companyFollow.findMany({
        where: { userId: id },
        select: { createdAt: true, company: { select: { companyName: true } } },
        orderBy: { createdAt: 'desc' },
        take: MOST,
      });
      return rows.map((r) => ({ company: r.company.companyName, followedAt: r.createdAt }));
    },
  },
  {
    key: 'jobMatches',
    roles: CANDIDATE,
    load: async ({ id }) => {
      const [matches, dismissed] = await Promise.all([
        prisma.jobCandidateMatch.findMany({
          where: { candidateId: id },
          select: {
            matchScore: true,
            createdAt: true,
            notifiedAt: true,
            job: { select: JOB_NAMED },
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.dismissedRecommendation.findMany({
          where: { userId: id },
          select: { reason: true, createdAt: true, job: { select: JOB_NAMED } },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
      ]);
      return {
        suggested: matches.map(({ job, ...m }) => ({ ...named(job), ...m })),
        turnedDown: dismissed.map(({ job, ...d }) => ({ ...named(job), ...d })),
      };
    },
  },
  {
    key: 'resumeBuilder',
    roles: CANDIDATE,
    load: async ({ id }) => {
      const [versions, parses, made] = await Promise.all([
        prisma.resumeDesign.findMany({
          where: { userId: id },
          select: {
            name: true,
            templateId: true,
            settings: true,
            isDefault: true,
            lastGeneratedAt: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.resumeParseUsage.findMany({
          where: { userId: id },
          select: { status: true, createdAt: true, mimeType: true, fileSize: true },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.resumeBuilderEvent.findMany({
          where: { userId: id },
          select: { action: true, templateId: true, outcome: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
      ]);
      return { versions, resumesRead: parses, activity: made };
    },
  },
  {
    // The companies that got the person's details or their resume, and how
    key: 'sharedWith',
    roles: CANDIDATE,
    load: async ({ id }) => {
      const hidden = await confidentialEmployersOf(id);
      const companyOf = (c: { id: string; companyName: string } | null | undefined) =>
        !c ? null : hidden.has(c.id) ? CONFIDENTIAL_COMPANY_NAME : c.companyName;
      const COMPANY = { select: { id: true, companyName: true } };
      const [downloads, unlocks, connects, delivered, savedBy, views] = await Promise.all([
        prisma.cvDownload.findMany({
          where: { candidateUserId: id },
          select: { reference: true, channel: true, createdAt: true, company: COMPANY },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.resourceLedger.findMany({
          where: { refType: 'CV_UNLOCK', refId: id, reason: 'CONSUME' },
          select: { createdAt: true, user: { select: { companyProfile: COMPANY } } },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.candidateConnectRequest.findMany({
          where: { candidateUserId: id },
          select: {
            message: true,
            status: true,
            createdAt: true,
            respondedAt: true,
            unlockedAt: true,
            company: COMPANY,
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.assistedHiringMatchedProfile.findMany({
          where: { candidateUserId: id, deliveredAt: { not: null } },
          select: {
            deliveredAt: true,
            candidateHeadline: true,
            qualification: true,
            currentCtc: true,
            expectedCtc: true,
            noticePeriod: true,
            role: { select: { title: true } },
            request: { select: { reference: true, roleTitle: true, company: COMPANY } },
          },
          orderBy: { deliveredAt: 'desc' },
          take: MOST,
        }),
        prisma.savedCandidate.count({ where: { candidateId: id } }),
        prisma.profileView.count({ where: { profileUserId: id } }),
      ]);
      return {
        resumeDownloads: downloads.map(({ company, ...d }) => ({
          company: companyOf(company),
          ...d,
        })),
        contactUnlocks: unlocks.map((u) => ({
          company: companyOf(u.user.companyProfile),
          at: u.createdAt,
        })),
        // They were asked by the company, by name
        requestsToConnect: connects.map(({ company, ...c }) => ({
          company: company.companyName,
          ...c,
        })),
        // What Hire Adda's hiring team told the company about them
        sentByOurHiringTeam: delivered.map(({ role, request, ...d }) => {
          const company = companyOf(request.company);
          // The role would say which confidential job it was
          return company === CONFIDENTIAL_COMPANY_NAME
            ? { company, ...d }
            : {
                company,
                role: role?.title ?? request.roleTitle,
                reference: request.reference,
                ...d,
              };
        }),
        employersWhoSavedYou: savedBy,
        timesYourProfileWasOpened: views,
      };
    },
  },

  // ── An employer ───────────────────────────────────────────────────────
  {
    key: 'companyProfile',
    roles: EMPLOYER,
    load: ({ id }) =>
      prisma.companyProfile.findUnique({
        where: { userId: id },
        omit: {
          id: true,
          userId: true,
          logoVariants: true,
          coverVariants: true,
          // Between the reviewers and the company, told to it when it matters
          externalBranding: true,
          integrityReason: true,
          integrityUpdatedBy: true,
          integrityPrevPublic: true,
          mergedIntoId: true,
          defaultBillingAddressId: true,
        },
      }),
  },
  {
    key: 'jobsPosted',
    roles: EMPLOYER,
    load: async ({ id }) => {
      const rows = await prisma.jobPost.findMany({
        where: { OR: [{ company: { userId: id } }, { createdById: id }], origin: 'NATIVE' },
        select: {
          title: true,
          status: true,
          type: true,
          workMode: true,
          location: true,
          description: true,
          requirements: true,
          salaryMin: true,
          salaryMax: true,
          currency: true,
          skillsRequired: true,
          numberOfOpenings: true,
          isConfidential: true,
          contactPerson: true,
          contactEmail: true,
          contactPhone: true,
          publishedAt: true,
          closedAt: true,
          createdAt: true,
          views: true,
          _count: { select: { applications: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: MOST,
      });
      return rows.map(({ _count, description, requirements, views, ...j }) => ({
        ...j,
        description: htmlToPlainText(description),
        requirements: requirements ? htmlToPlainText(requirements) : null,
        visits: views,
        applications: _count.applications,
      }));
    },
  },
  {
    key: 'team',
    roles: EMPLOYER,
    load: async ({ id, email }) => {
      const [seats, requests, matches] = await Promise.all([
        prisma.employerTeamMember.findMany({
          where: {
            OR: [{ userId: id }, { invitedEmail: { equals: email, mode: 'insensitive' } }],
          },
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
          take: MOST,
        }),
        prisma.companyJoinRequest.findMany({
          where: { requesterUserId: id },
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
          take: MOST,
        }),
        prisma.teamActivity.count({ where: { actorUserId: id } }),
      ]);
      return {
        seats: seats.map(({ company, ...seat }) => ({ company: company.companyName, ...seat })),
        requestsToJoin: requests.map(({ company, ...r }) => ({
          company: company.companyName,
          ...r,
        })),
        actionsInTeams: matches,
      };
    },
  },
  {
    // Candidates are other people: how many the person kept, not who
    key: 'hiringTools',
    roles: EMPLOYER,
    load: async ({ id }) => {
      const [saved, lists, webhooks, keys, asked] = await Promise.all([
        prisma.savedCandidate.count({ where: { employerId: id } }),
        prisma.candidateList.findMany({
          where: { employerId: id },
          select: {
            name: true,
            description: true,
            createdAt: true,
            _count: { select: { members: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        // Never the signing secret, nor a key itself
        prisma.webhookEndpoint.findMany({
          where: { userId: id },
          select: {
            url: true,
            events: true,
            description: true,
            isActive: true,
            createdAt: true,
            lastSuccessAt: true,
          },
          take: MOST,
        }),
        prisma.apiKey.findMany({
          where: { createdById: id },
          select: {
            name: true,
            prefix: true,
            scopes: true,
            createdAt: true,
            lastUsedAt: true,
            revokedAt: true,
          },
          take: MOST,
        }),
        prisma.candidateConnectRequest.count({ where: { requestedById: id } }),
      ]);
      return {
        savedCandidates: saved,
        candidateLists: lists.map(({ _count, ...l }) => ({ ...l, candidates: _count.members })),
        requestsToConnectSent: asked,
        webhooks,
        apiKeys: keys,
      };
    },
  },
  {
    key: 'assistedHiring',
    roles: EMPLOYER,
    load: async ({ id }) => {
      const rows = await prisma.assistedHiringRequest.findMany({
        where: { employerId: id },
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
          // Counted: who they were is other people's
          _count: { select: { matchedProfiles: { where: { deliveredAt: { not: null } } } } },
          events: {
            where: { visibleToEmployer: true, action: 'MESSAGE' },
            orderBy: { createdAt: 'asc' },
            select: { actor: true, body: true, createdAt: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: MOST,
      });
      return rows.map(({ company, events, _count, ...r }) => ({
        company: company?.companyName ?? null,
        ...r,
        candidatesDelivered: _count.matchedProfiles,
        messages: events.map((e) => ({ from: e.actor, text: e.body, at: e.createdAt })),
      }));
    },
  },
  {
    key: 'vendor',
    roles: EMPLOYER,
    load: async ({ id }) => {
      const [profile, sent, reviews, connects, savedJobs] = await Promise.all([
        prisma.vendorProfile.findUnique({
          where: { userId: id },
          omit: { id: true, userId: true, hiddenByAdminBy: true },
        }),
        prisma.vendorLead.findMany({
          where: { employerId: id },
          select: {
            requirementText: true,
            contactEmail: true,
            contactPhone: true,
            status: true,
            responseText: true,
            respondedAt: true,
            createdAt: true,
            vendorProfile: { select: { businessName: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.vendorReview.findMany({
          where: { reviewerId: id },
          select: {
            rating: true,
            text: true,
            createdAt: true,
            vendorProfile: { select: { businessName: true } },
          },
          take: MOST,
        }),
        prisma.vendorEmployerConnect.findMany({
          where: { vendorUserId: id },
          select: { source: true, createdAt: true, company: { select: { companyName: true } } },
          take: MOST,
        }),
        prisma.savedVendorJob.count({ where: { vendorUserId: id } }),
      ]);
      return {
        profile,
        enquiriesSent: sent.map(({ vendorProfile, ...l }) => ({
          vendor: vendorProfile.businessName,
          ...l,
        })),
        reviewsWritten: reviews.map(({ vendorProfile, ...r }) => ({
          vendor: vendorProfile.businessName,
          ...r,
        })),
        employersUnlocked: connects.map(({ company, ...c }) => ({
          company: company.companyName,
          ...c,
        })),
        savedJobs,
      };
    },
  },
  {
    key: 'hiringEnquiries',
    load: async ({ id, email }) => {
      const byEmail = { equals: email, mode: 'insensitive' as const };
      const [enquiries, quotes] = await Promise.all([
        prisma.hiringEnquiry.findMany({
          where: { OR: [{ userId: id }, { email: byEmail }] },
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
            // What the hiring team emailed them; its own notes stay internal
            activities: {
              where: { type: 'EMAIL_SENT' },
              orderBy: { createdAt: 'asc' },
              select: { body: true, createdAt: true },
            },
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.quoteRequest.findMany({
          where: { OR: [{ userId: id }, { email: byEmail }] },
          select: {
            kind: true,
            companyName: true,
            contactPerson: true,
            designation: true,
            email: true,
            phone: true,
            employeeRange: true,
            hiringNeed: true,
            requiredCvCount: true,
            validityDays: true,
            expectedSeats: true,
            currentToolStack: true,
            budgetRange: true,
            additionalNotes: true,
            requirements: true,
            rolesCount: true,
            totalVacancies: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
      ]);
      return {
        enquiries: enquiries.map(({ activities, ...e }) => ({
          ...e,
          emailsFromHireAdda: activities.map((a) => ({ sentAt: a.createdAt, text: a.body })),
        })),
        quoteRequests: quotes,
      };
    },
  },

  // ── Money ─────────────────────────────────────────────────────────────
  {
    key: 'billing',
    load: async ({ id }) => {
      const plan = { select: { name: true, code: true } };
      const [
        orders,
        payments,
        invoices,
        subscriptions,
        credits,
        refunds,
        addresses,
        gstRequests,
        cards,
        mandates,
        coupons,
      ] = await Promise.all([
        prisma.order.findMany({
          where: { userId: id },
          select: {
            receiptNumber: true,
            status: true,
            quantity: true,
            termMonths: true,
            totalPaise: true,
            taxPaise: true,
            discountPaise: true,
            currency: true,
            legalName: true,
            gstNumber: true,
            buyerEmail: true,
            buyerPhone: true,
            createdAt: true,
            paidAt: true,
            refundedAt: true,
            plan,
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.payment.findMany({
          where: { userId: id },
          select: {
            razorpayPaymentId: true,
            status: true,
            method: true,
            amountPaise: true,
            currency: true,
            cardLast4: true,
            cardNetwork: true,
            vpa: true,
            bank: true,
            wallet: true,
            capturedAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.invoice.findMany({
          where: { userId: id },
          select: {
            invoiceNumber: true,
            type: true,
            status: true,
            buyerLegalName: true,
            buyerGstin: true,
            totalPaise: true,
            currency: true,
            issuedAt: true,
            voidedAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.subscription.findMany({
          where: { userId: id },
          select: {
            status: true,
            autoRenew: true,
            currentStart: true,
            currentEnd: true,
            cancelledAt: true,
            cancelReason: true,
            createdAt: true,
            plan,
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.entitlement.findMany({
          where: { userId: id },
          select: {
            status: true,
            validFrom: true,
            validUntil: true,
            plan,
            resources: { select: { unit: true, allocated: true, consumed: true } },
          },
          orderBy: { validFrom: 'desc' },
          take: MOST,
        }),
        prisma.refundRequest.findMany({
          where: { userId: id },
          select: {
            amountPaise: true,
            userReason: true,
            status: true,
            createdAt: true,
            reviewedAt: true,
          },
          take: MOST,
        }),
        prisma.billingAddress.findMany({
          where: { userId: id },
          omit: { id: true, userId: true },
          take: MOST,
        }),
        prisma.gstInvoiceRequest.findMany({
          where: { userId: id },
          select: {
            gstin: true,
            legalName: true,
            status: true,
            note: true,
            declineReason: true,
            createdAt: true,
          },
          take: MOST,
        }),
        prisma.paymentMethodToken.findMany({
          where: { userId: id },
          select: {
            type: true,
            last4: true,
            network: true,
            vpaHandle: true,
            expiryMonth: true,
            expiryYear: true,
            status: true,
            createdAt: true,
          },
          take: MOST,
        }),
        prisma.mandate.findMany({
          where: { userId: id },
          select: {
            method: true,
            status: true,
            maxAmountPaise: true,
            vpa: true,
            bankName: true,
            accountLast4: true,
            cardLast4: true,
            createdAt: true,
          },
          take: MOST,
        }),
        prisma.couponRedemption.findMany({
          where: { userId: id },
          select: {
            discountPaise: true,
            status: true,
            redeemedAt: true,
            coupon: { select: { code: true } },
          },
          take: MOST,
        }),
      ]);
      return {
        orders: orders.map(({ plan: p, totalPaise, taxPaise, discountPaise, currency, ...o }) => ({
          plan: p.name,
          total: money(totalPaise, currency),
          tax: money(taxPaise, currency),
          discount: money(discountPaise, currency),
          ...o,
        })),
        payments: payments.map(({ amountPaise, currency, ...p }) => ({
          amount: money(amountPaise, currency),
          ...p,
        })),
        invoices: invoices.map(({ totalPaise, currency, ...i }) => ({
          total: money(totalPaise, currency),
          ...i,
        })),
        subscriptions: subscriptions.map(({ plan: p, ...s }) => ({ plan: p.name, ...s })),
        plansAndCredits: credits.map(({ plan: p, ...e }) => ({ plan: p.name, ...e })),
        refundRequests: refunds.map(({ amountPaise, ...r }) => ({
          amount: money(amountPaise),
          ...r,
        })),
        billingAddresses: addresses,
        gstInvoiceRequests: gstRequests,
        savedPaymentMethods: cards,
        autopay: mandates.map(({ maxAmountPaise, ...m }) => ({
          upTo: money(maxAmountPaise),
          ...m,
        })),
        coupons: coupons.map(({ coupon, discountPaise, ...c }) => ({
          code: coupon.code,
          discount: money(discountPaise),
          ...c,
        })),
      };
    },
  },

  // ── What was said ─────────────────────────────────────────────────────
  {
    key: 'support',
    load: async ({ id, email }) => {
      const byEmail = { equals: email, mode: 'insensitive' as const };
      const [tickets, contact] = await Promise.all([
        prisma.supportTicket.findMany({
          where: { OR: [{ userId: id }, { guestEmail: byEmail }] },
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
            createdAt: true,
            resolvedAt: true,
            closedAt: true,
            // Never the team's notes to itself
            messages: {
              where: { isInternal: false },
              orderBy: { createdAt: 'asc' },
              take: MOST,
              select: {
                senderType: true,
                senderName: true,
                subject: true,
                body: true,
                channel: true,
                createdAt: true,
                attachments: {
                  where: { isInternal: false },
                  select: { fileName: true, size: true },
                },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.contactMessage.findMany({
          where: { email: byEmail },
          select: { name: true, email: true, subject: true, message: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
      ]);
      return {
        tickets: tickets.map((t) => ({
          ...t,
          messages: t.messages.map((m) => ({ ...m, body: htmlToPlainText(m.body) })),
        })),
        contactFormMessages: contact,
      };
    },
  },
  {
    key: 'notifications',
    load: ({ id }) =>
      prisma.notification.findMany({
        where: { userId: id },
        select: { title: true, message: true, category: true, isRead: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: MOST,
      }),
  },
  {
    key: 'textMessages',
    load: async ({ id }) => {
      const [sms, contact] = await Promise.all([
        prisma.smsMessage.findMany({
          where: { userId: id },
          select: { to: true, purpose: true, status: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.waContact.findUnique({
          where: { userId: id },
          select: {
            phone: true,
            // Their own name on WhatsApp; `name` is what our team calls them
            profileName: true,
            optInStatus: true,
            optInAt: true,
            optOutAt: true,
            messages: {
              where: { deletedAt: null },
              select: { direction: true, type: true, text: true, createdAt: true },
              orderBy: { createdAt: 'desc' },
              take: MOST,
            },
          },
        }),
      ]);
      return { sms, whatsapp: contact };
    },
  },
  {
    key: 'marketingEmails',
    load: async ({ id }) => {
      const contact = await prisma.emailContact.findUnique({
        where: { userId: id },
        // Its tags are our team's own labels
        select: {
          email: true,
          name: true,
          subscribeStatus: true,
          unsubscribedAt: true,
          createdAt: true,
          lastEmailedAt: true,
        },
      });
      return contact;
    },
  },

  // ── What they wrote and shared ────────────────────────────────────────
  {
    key: 'reviewsAndReports',
    load: async ({ id }) => {
      const [reviews, votes, reports] = await Promise.all([
        prisma.companyReview.findMany({
          where: { userId: id },
          select: {
            overallRating: true,
            ratingWorkLifeBalance: true,
            ratingSalary: true,
            ratingPromotions: true,
            ratingJobSecurity: true,
            ratingSkillDev: true,
            ratingWorkSatisfaction: true,
            ratingCompanyCulture: true,
            designation: true,
            department: true,
            employmentType: true,
            workPolicy: true,
            currentlyWorking: true,
            workLocation: true,
            likes: true,
            dislikes: true,
            workDetails: true,
            status: true,
            createdAt: true,
            company: { select: { companyName: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.companyReviewVote.count({ where: { userId: id } }),
        prisma.jobReport.findMany({
          where: { userId: id },
          select: {
            reason: true,
            note: true,
            status: true,
            createdAt: true,
            jobPost: { select: JOB_NAMED },
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
      ]);
      return {
        companyReviews: reviews.map(({ company, ...r }) => ({
          company: company.companyName,
          ...r,
        })),
        votesOnReviews: votes,
        jobsReported: reports.map(({ jobPost, ...r }) => ({ ...named(jobPost), ...r })),
      };
    },
  },
  {
    key: 'jobsShared',
    load: async ({ id }) => {
      const rows = await prisma.jobShare.findMany({
        where: { sharerId: id },
        select: { channel: true, createdAt: true, openCount: true, job: { select: JOB_NAMED } },
        orderBy: { createdAt: 'desc' },
        take: MOST,
      });
      return rows.map(({ job, ...s }) => ({ ...named(job), ...s }));
    },
  },
  {
    key: 'drafts',
    load: ({ id }) =>
      prisma.formDraft.findMany({
        where: { userId: id },
        select: { formType: true, name: true, data: true, createdAt: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
        take: MOST,
      }),
  },

  // ── Searches and visits ───────────────────────────────────────────────
  {
    key: 'searches',
    load: async ({ id }) => {
      const [saved, history] = await Promise.all([
        prisma.savedSearch.findMany({
          where: { userId: id },
          omit: { id: true, userId: true },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.searchHistory.findMany({
          where: { userId: id },
          select: {
            searchType: true,
            query: true,
            location: true,
            filters: true,
            lastSeenAt: true,
          },
          orderBy: { lastSeenAt: 'desc' },
          take: MOST,
        }),
      ]);
      return { saved, recent: history };
    },
  },
  {
    key: 'pagesVisited',
    load: ({ id }) =>
      prisma.pageView.findMany({
        where: { userId: id },
        select: {
          path: true,
          device: true,
          browser: true,
          city: true,
          country: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: MOST,
      }),
  },

  // ── Checks and security ───────────────────────────────────────────────
  {
    key: 'companyClaims',
    load: ({ id, email }) =>
      prisma.companyClaim.findMany({
        where: { OR: [{ userId: id }, { email: { equals: email, mode: 'insensitive' } }] },
        select: {
          reference: true,
          company: { select: { companyName: true } },
          status: true,
          firstName: true,
          lastName: true,
          email: true,
          mobileNumber: true,
          designation: true,
          relationship: true,
          linkedinUrl: true,
          legalName: true,
          gstNumber: true,
          panNumber: true,
          cinNumber: true,
          llpinNumber: true,
          website: true,
          addressLine1: true,
          addressLine2: true,
          city: true,
          state: true,
          pincode: true,
          message: true,
          decisionMessage: true,
          createdAt: true,
          completedAt: true,
          documents: { select: { fileName: true, createdAt: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: MOST,
      }),
  },
  {
    key: 'verifications',
    load: ({ id }) =>
      prisma.verificationRequest.findMany({
        where: { userId: id },
        select: {
          type: true,
          status: true,
          createdAt: true,
          reviewedAt: true,
          // As the account sees them on its own verification page
          adminComments: true,
          revokedAt: true,
          revocationReason: true,
          documents: { select: { fileName: true, createdAt: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: MOST,
      }),
  },
  {
    key: 'security',
    load: async ({ id }) => {
      const [sessions, devices, places, trusted, passkeys, push, tokens] = await Promise.all([
        prisma.session.findMany({
          where: { userId: id },
          select: {
            userAgent: true,
            ipAddress: true,
            isActive: true,
            createdAt: true,
            lastSeenAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.knownDevice.findMany({
          where: { userId: id },
          select: {
            name: true,
            ipAddress: true,
            location: true,
            lastUsedAt: true,
            createdAt: true,
          },
          take: MOST,
        }),
        prisma.loginLocation.findMany({
          where: { userId: id },
          select: { ipAddress: true, country: true, city: true, isTrusted: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: MOST,
        }),
        prisma.mfaTrustedDevice.findMany({
          where: { userId: id },
          select: { userAgent: true, ipAddress: true, createdAt: true, expiresAt: true },
          take: MOST,
        }),
        prisma.webAuthnCredential.findMany({
          where: { userId: id },
          select: { friendlyName: true, deviceType: true, createdAt: true },
          take: MOST,
        }),
        prisma.pushSubscription.findMany({
          where: { userId: id },
          select: { userAgent: true, createdAt: true },
          take: MOST,
        }),
        prisma.deviceToken.findMany({
          where: { userId: id },
          select: { platform: true, deviceName: true, createdAt: true },
          take: MOST,
        }),
      ]);
      return {
        signIns: sessions,
        knownDevices: devices,
        signInPlaces: places,
        devicesThatSkipTheCode: trusted,
        passkeys,
        browsersWithNotifications: [...push, ...tokens],
      };
    },
  },
  {
    // What they did on the site, as its audit trail has it
    key: 'activity',
    load: ({ id }) =>
      prisma.auditLog.findMany({
        where: { performedBy: id },
        select: {
          action: true,
          entity: true,
          ipAddress: true,
          city: true,
          userAgent: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: MOST,
      }),
  },
  {
    key: 'dataDownloads',
    load: ({ id }) =>
      prisma.accountDataExport.findMany({
        where: { userId: id },
        select: { requestedAt: true, readyAt: true, downloadedAt: true },
        orderBy: { requestedAt: 'desc' },
        take: MOST,
      }),
  },
];

/**
 * The tables linked to an account that the download leaves out, and why.
 * Everything else linked to one is read above: collect.test.ts checks the
 * schema against both.
 */
export const LEFT_OUT: Record<string, string> = {
  CompanyRegistrationMatch: 'a check for our team: a new company that looks like one here',
  CompanyTeamBlock: 'a company’s own list of people it won’t have on its team',
  CompanyTeamPlatformBlock: 'our team’s blocks against misuse',
  DeletedAccountRecord: 'kept only for accounts already deleted',
  JobOutboundClick: 'counts of visits to employers’ sites; their applications there are listed',
  PaymentAttempt: 'each try behind a payment listed',
  SearchEvent: 'counts of searches; their own searches are listed',
  TrackingEvent: 'counts for statistics; what they did is listed in its own section',
  RefreshToken: 'secret: signs the account in',
  AdminPermissionGrant: 'staff accounts only',
  AdminRoleAssignment: 'staff accounts only',
  AdminActivityLog: 'staff accounts only',
  ResourceLock: 'staff accounts only',
  AssistedHiringEvent: 'the messages are with their request (assistedHiring)',
  CandidateListMember: 'other people: an employer’s lists, counted (hiringTools)',
  CompanyProfile: 'read as companyProfile',
  BillingLedger: 'the accounts’ own entries for the orders and payments listed',
  BillingNotification: 'when a billing reminder went out: the notice itself is listed',
  UpgradeChange: 'the working of a plan change; both orders are listed',
  Coupon: 'staff accounts only',
  CustomPlanOffer: 'staff accounts only (who wrote an offer)',
  Plan: 'staff accounts only',
  PlanVersion: 'staff accounts only',
  PriceAdjustment: 'staff accounts only',
  RazorpayWebhookEvent: 'staff accounts only',
  Refund: 'staff accounts only (who sent it); the request is listed',
  FraudRule: 'staff accounts only',
  FraudSignalEvent: 'fraud checks: showing them would defeat them',
  EmailAccount: 'staff accounts only (the team’s mailboxes)',
  EmailCampaign: 'staff accounts only',
  EmailThread: 'staff accounts only (who answers it)',
  WaCampaign: 'staff accounts only',
  WaConversation: 'staff accounts only (who answers it)',
  GstRecheck: 'staff accounts only',
  HiringEnquiryActivity: 'staff accounts only (who wrote it); emails are with their enquiry',
  JobReview: 'the review of a job before it goes live: its result is the job’s status',
  VerificationEvent: 'the steps of a check: its result is listed (verifications)',
  JobShareEvent: 'who opened a shared link: counted on the share',
  TeamActivity: 'the company’s own log: counted (team)',
  CandidateProfile: 'read as candidateProfile',
};

/** The sections, for the readable copy and the tests. */
export const SECTION_KEYS = SECTIONS.map((s) => s.key);

/** A few at a time: a download is made in the background, never at the site's cost. */
const AT_ONCE = 4;

/** Everything held about one account (secrets and other people's details aside). */
export async function collectAccountData(userId: string): Promise<AccountData> {
  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true, mobileNumber: true, whatsappNumber: true },
  });
  if (!account) throw new Error('User not found');
  const sections = SECTIONS.filter((s) => !s.roles || s.roles.includes(account.role));
  const data: AccountData = { exportedAt: new Date().toISOString() };
  for (let i = 0; i < sections.length; i += AT_ONCE) {
    const batch = sections.slice(i, i + AT_ONCE);
    const loaded = await Promise.all(batch.map((s) => s.load(account)));
    batch.forEach((s, n) => {
      data[s.key] = loaded[n] ?? null;
    });
  }
  return data;
}

/** The files that go with it: the person's resumes, invoices and what they sent support. */
export interface AccountFile {
  /** Its place in the download, without an extension it can't know yet */
  name: string;
  /** The stored file's key, or an address it is read from (old resumes) */
  key?: string;
  url?: string;
}

/** The person's own files, by where they are stored. Never an identity document. */
export async function accountFiles(userId: string): Promise<AccountFile[]> {
  const [profile, designs, applications, attachments, invoices] = await Promise.all([
    prisma.candidateProfile.findUnique({
      where: { userId },
      select: {
        resume: true,
        resumeOriginalName: true,
        generatedResumeUrl: true,
        additionalResumes: true,
      },
    }),
    prisma.resumeDesign.findMany({
      where: { userId, generatedUrl: { not: null } },
      select: { name: true, generatedUrl: true },
    }),
    prisma.jobApplication.findMany({
      where: { candidate: { userId }, resumeSnapshot: { not: null }, ...CANDIDATE_MADE },
      select: { resumeSnapshot: true, appliedAt: true, job: { select: { title: true } } },
      orderBy: { appliedAt: 'desc' },
      take: MOST,
    }),
    prisma.ticketAttachment.findMany({
      where: { ticket: { userId }, isInternal: false },
      select: { storageKey: true, fileName: true },
      take: MOST,
    }),
    prisma.invoice.findMany({
      where: { userId, pdfUrl: { not: null } },
      select: { invoiceNumber: true, pdfUrl: true },
      orderBy: { createdAt: 'desc' },
      take: MOST,
    }),
  ]);
  const files: AccountFile[] = [];
  const seen = new Set<string>();
  const add = (file: AccountFile) => {
    const at = file.key ?? file.url;
    // The same file sent with ten applications goes in once
    if (!at || seen.has(at)) return;
    seen.add(at);
    files.push(file);
  };
  if (profile?.resume) {
    add({ name: `resumes/${profile.resumeOriginalName || 'My resume'}`, url: profile.resume });
  }
  for (const d of designs) add({ name: `resumes/${d.name}.pdf`, url: d.generatedUrl! });
  if (profile?.generatedResumeUrl) {
    add({ name: 'resumes/Generated resume.pdf', url: profile.generatedResumeUrl });
  }
  for (const extra of Array.isArray(profile?.additionalResumes) ? profile.additionalResumes : []) {
    const entry = extra as { url?: unknown; name?: unknown; label?: unknown } | null;
    if (typeof entry?.url !== 'string') continue;
    const name = [entry.name, entry.label].find((n): n is string => typeof n === 'string' && !!n);
    add({ name: `resumes/${name ?? 'Another resume'}`, url: entry.url });
  }
  for (const a of applications) {
    const day = a.appliedAt.toISOString().slice(0, 10);
    add({ name: `resumes/Sent ${day} for ${a.job.title}`, url: a.resumeSnapshot! });
  }
  for (const i of invoices) {
    const key = extractR2KeyFromUrl(i.pdfUrl!);
    if (key) add({ name: `invoices/${i.invoiceNumber}.pdf`, key });
  }
  for (const a of attachments) add({ name: `support/${a.fileName}`, key: a.storageKey });
  return files;
}
