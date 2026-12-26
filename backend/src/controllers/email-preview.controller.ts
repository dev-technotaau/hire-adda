import type { Request, Response, NextFunction } from 'express';

/**
 * Registry of all available email templates with sample data generators.
 * Every template exported from templates/email must be listed here, rendering
 * in the shared layout; templates/email/__tests__/preview-registry.test.ts
 * fails when one is missing or its sample doesn't render.
 */
export const TEMPLATE_REGISTRY: Record<
  string,
  {
    module: string;
    export: string;
    sampleArgs: () => unknown[];
    description: string;
  }
> = {
  // Auth templates
  'auth.welcome': {
    module: '../templates/email/auth',
    export: 'welcomeEmail',
    sampleArgs: () => ['John Doe'],
    description: 'Welcome email sent after registration',
  },
  'auth.verifyEmail': {
    module: '../templates/email/auth',
    export: 'verifyEmail',
    sampleArgs: () => ['482915', '00000000-0000-4000-8000-000000000000'],
    description: 'A new account’s email code, and a button that uses it',
  },
  'auth.changeEmailOtp': {
    module: '../templates/email/auth',
    export: 'changeEmailOtp',
    sampleArgs: () => ['730264'],
    description: 'The code sent to an account’s new email address (no link)',
  },
  'auth.passwordReset': {
    module: '../templates/email/auth',
    export: 'passwordReset',
    sampleArgs: () => ['https://hireadda.in/auth/reset-password?token=abc123def456'],
    description: 'Password reset link email',
  },
  'auth.suspiciousSignIn': {
    module: '../templates/email/auth',
    export: 'suspiciousSignIn',
    sampleArgs: () => [
      {
        name: 'Priya',
        time: '16 Feb 2026, 10:30 am IST',
        ipAddress: '203.0.113.42',
        device: 'Chrome 120 on Windows',
        travel: { distanceKm: 2140, from: 'Bengaluru', to: 'Dubai', minutes: 35 },
      },
    ],
    description: 'Suspicious sign-in alert (a sign-in too far from the last one)',
  },
  'auth.accountDeactivated': {
    module: '../templates/email/auth',
    export: 'accountDeactivated',
    sampleArgs: () => ['John Doe'],
    description: 'Account deactivation notification',
  },
  'auth.accountSuspended': {
    module: '../templates/email/auth',
    export: 'accountSuspended',
    sampleArgs: () => ['John Doe', 'Violation of community guidelines'],
    description: 'Account suspension notification',
  },
  'auth.accountReactivated': {
    module: '../templates/email/auth',
    export: 'accountReactivated',
    sampleArgs: () => ['John Doe'],
    description: 'Account reactivation notification',
  },
  'auth.passwordResetOtp': {
    module: '../templates/email/auth',
    export: 'passwordResetOtp',
    sampleArgs: () => ['847293', 60],
    description: 'Password reset OTP code',
  },
  'auth.changePasswordOtp': {
    module: '../templates/email/auth',
    export: 'changePasswordOtp',
    sampleArgs: () => ['531076'],
    description: 'Change password confirmation OTP code',
  },

  // Job templates
  'job.applicationReceived': {
    module: '../templates/email/job',
    export: 'jobApplicationReceived',
    sampleArgs: () => ['Jane Smith', 'Senior React Developer', 'TechCorp Solutions'],
    description: 'Application received confirmation (to candidate)',
  },
  'job.newApplicationForEmployer': {
    module: '../templates/email/job',
    export: 'newApplicationForEmployer',
    sampleArgs: () => [
      'Mike Johnson',
      'Jane Smith',
      'Senior React Developer',
      'https://hireadda.in/employer/applications/abc123',
    ],
    description: 'New application notification (to employer)',
  },
  'job.interviewScheduled': {
    module: '../templates/email/job',
    export: 'interviewScheduled',
    sampleArgs: () => [
      'Jane Smith',
      'Senior React Developer',
      'TechCorp India',
      'https://hireadda.in/candidate/applications',
    ],
    description:
      'Interview invitation: the employer moved the application to "interview" (date shown when one is known)',
  },
  'job.offerReceived': {
    module: '../templates/email/job',
    export: 'jobOfferReceived',
    sampleArgs: () => [
      'Jane Smith',
      'Senior React Developer',
      'TechCorp Solutions',
      'https://hireadda.in/candidate/offers/abc123',
    ],
    description: 'Job offer notification',
  },
  'job.rejection': {
    module: '../templates/email/job',
    export: 'jobRejection',
    sampleArgs: () => ['Jane Smith', 'Senior React Developer', 'TechCorp Solutions'],
    description: 'Professional rejection email',
  },
  'job.statusUpdate': {
    module: '../templates/email/job',
    export: 'applicationStatusUpdate',
    sampleArgs: () => ['Jane Smith', 'Senior React Developer', 'TechCorp Solutions', 'Shortlisted'],
    description: 'Application status update notification',
  },
  'job.alert': {
    module: '../templates/email/job',
    export: 'jobAlert',
    sampleArgs: () => [
      'Jane Smith',
      [
        {
          title: 'Senior React Developer',
          company: 'TechCorp Solutions',
          location: 'Mumbai, India',
          link: 'https://hireadda.in/jobs/1',
        },
        {
          title: 'Full Stack Engineer',
          company: 'InnovateTech',
          location: 'Bangalore, India',
          link: 'https://hireadda.in/jobs/2',
        },
        {
          title: 'Frontend Architect',
          company: 'DigitalFirst',
          location: 'Remote',
          link: 'https://hireadda.in/jobs/3',
        },
      ],
      { total: 12, alertName: 'React developer jobs' },
    ],
    description: 'Job alert with matching recommendations',
  },

  // Onboarding templates
  'onboarding.profileReminder': {
    module: '../templates/email/onboarding',
    export: 'profileCompletionReminder',
    sampleArgs: () => ['John', 65],
    description: 'Profile completion reminder with progress bar',
  },
  'onboarding.employerUnfinished': {
    module: '../templates/email/onboarding',
    export: 'employerOnboardingReminder',
    sampleArgs: () => [
      {
        name: 'Mike',
        companyName: 'TechCorp Solutions',
        missing: [
          'Your account type: a company or business, or an individual or proprietor',
          'Your industry',
          'Your PAN',
        ],
      },
    ],
    description:
      'Weekly reminder (at most 4) for an employer who signed up but never finished setting up their company',
  },
  'onboarding.employerUnfinishedLast': {
    module: '../templates/email/onboarding',
    export: 'employerOnboardingReminder',
    sampleArgs: () => [
      { name: 'Mike', companyName: 'TechCorp Solutions', missing: ['Your PAN'], last: true },
    ],
    description: 'The last of those reminders, for an employer missing only their PAN',
  },
  // For the career stage, with the one next step (27 Nov 2026)
  'onboarding.profileReminderFresher': {
    module: '../templates/email/onboarding',
    export: 'profileCompletionReminder',
    sampleArgs: () => [
      'Asha',
      60,
      { stage: 'FRESHER', nextStep: 'Add a project, an internship or a certification' },
    ],
    description: 'Profile reminder for a fresher: what freshers add, and the next step',
  },
  'onboarding.profileReminderExperienced': {
    module: '../templates/email/onboarding',
    export: 'profileCompletionReminder',
    sampleArgs: () => [
      'Ravi',
      70,
      {
        stage: 'EXPERIENCED',
        nextStep: 'Add the jobs your experience comes from, with their dates',
      },
    ],
    description: 'Profile reminder for an experienced candidate, with the next step',
  },
  'onboarding.profileReminderNotStarted': {
    module: '../templates/email/onboarding',
    export: 'profileCompletionReminder',
    sampleArgs: () => ['John', 0],
    description:
      'Profile reminder for a candidate who signed up but never saved a profile (left onboarding unfinished)',
  },
  'onboarding.employerWelcome': {
    module: '../templates/email/onboarding',
    export: 'onboardingWelcomeEmployer',
    sampleArgs: () => ['Mike Johnson', 'TechCorp Solutions'],
    description: 'Employer onboarding welcome email',
  },
  'onboarding.staleProfile': {
    module: '../templates/email/onboarding',
    export: 'staleProfileReminder',
    sampleArgs: () => ['Rahul'],
    description:
      'A candidate who signs in but has not updated their profile in three months (at most every 90 days); a year or more gets the "not updated in N years" email instead',
  },
  'whatsapp.undelivered': {
    module: '../templates/email/whatsapp-fallback',
    export: 'whatsappUndeliveredEmail',
    sampleArgs: () => [
      {
        name: 'Rahul',
        text: 'Your documents are verified. You can now apply to the open roles in Pune.',
      },
    ],
    description:
      "A message an agent or the bot sent on WhatsApp could not be delivered, to a Hire Adda user (WhatsApp settings: email when WhatsApp can't deliver; at most one a day per person, 50 a day)",
  },
  'onboarding.untouchedProfile': {
    module: '../templates/email/onboarding',
    export: 'untouchedProfileReminder',
    sampleArgs: () => [{ name: 'Rahul', years: 2, lastUpdated: new Date('2024-11-12T06:30:00Z') }],
    description:
      'A candidate who no longer signs in and has not updated their profile in a year or more: once at each full year (daily at 10:00 IST, at most 50 a day)',
  },
  'onboarding.untouchedProfileQuarterly': {
    module: '../templates/email/onboarding',
    export: 'untouchedProfileReminder',
    sampleArgs: () => [
      {
        name: 'Rahul',
        years: 1,
        lastUpdated: new Date('2025-09-03T06:30:00Z'),
        cadence: 'quarterly',
      },
    ],
    description:
      'A candidate who still signs in and has not updated their profile in a year or more: in place of the three-month reminder (at most every 90 days)',
  },

  // Security templates
  'security.2faEnabled': {
    module: '../templates/email/security',
    export: 'twoFactorEnabled',
    sampleArgs: () => ['Authenticator App (TOTP)'],
    description: '2FA enabled confirmation',
  },
  'security.2faDisabled': {
    module: '../templates/email/security',
    export: 'twoFactorDisabled',
    sampleArgs: () => ['Authenticator App (TOTP)'],
    description: '2FA disabled warning',
  },
  'security.backupCodesRegenerated': {
    module: '../templates/email/security',
    export: 'backupCodesRegenerated',
    sampleArgs: () => ['16 Feb 2026, 3:45 pm IST'],
    description: '2FA backup codes regenerated notice',
  },
  'security.passwordChanged': {
    module: '../templates/email/security',
    export: 'passwordChanged',
    sampleArgs: () => ['16 Feb 2026, 3:45 pm IST'],
    description: 'Password change confirmation',
  },
  'security.oldSignInRemoved': {
    module: '../templates/email/security',
    export: 'oldSignInRemoved',
    sampleArgs: () => [
      {
        provider: 'Google',
        mobile: '••••••3210',
        settingsUrl: 'https://hireadda.in/candidate/settings',
      },
    ],
    description:
      'A sign-in with Google or LinkedIn confirmed the email, so the password set before it was removed',
  },
  'security.emailChanged': {
    module: '../templates/email/security',
    export: 'emailChanged',
    sampleArgs: () => ['John Doe', 'john.new@example.com'],
    description: 'Email address change notification',
  },
  'security.accountLocked': {
    module: '../templates/email/security',
    export: 'accountLockedOut',
    sampleArgs: () => ['John Doe', 'February 16, 2026 at 4:15 PM IST'],
    description: 'Account locked after failed sign-in attempts',
  },
  'audit.alert': {
    module: '../templates/email/audit',
    export: 'auditAlertEmail',
    sampleArgs: () => [
      {
        title: 'Staff two-factor turned off',
        summary: 'Two-factor sign-in was turned off for an admin account.',
        severity: 'CRITICAL',
        facts: [
          { label: 'Account', value: 'priya.sharma@hireadda.in' },
          { label: 'By', value: 'Rahul Verma (SUPER_ADMIN)' },
          { label: 'IP address', value: '203.0.113.9 (Mumbai, IN)' },
        ],
        link: 'https://hireadda.in/admin/audit-logs?q=ADMIN_MFA_DISABLE',
        time: '16 Feb 2026, 3:45 pm IST',
      },
    ],
    description:
      'Audit alert raised by a rule (staff accounts, permissions, sign-in bursts, bulk deletions or exports, settings, integrity)',
  },
  'audit.weeklySummary': {
    module: '../templates/email/audit',
    export: 'auditWeeklySummaryEmail',
    sampleArgs: () => [
      {
        week: '9–15 Feb 2026',
        total: 1284,
        failed: 37,
        byCategory: [
          { label: 'Security', count: 412 },
          { label: 'Admin', count: 388 },
          { label: 'Finance', count: 64 },
          { label: 'User actions', count: 301 },
          { label: 'Data access', count: 119 },
        ],
        topActors: [
          { name: 'Rahul Verma', count: 212 },
          { name: 'Priya Sharma', count: 154 },
        ],
        alerts: 3,
        exports: 2,
        settingsChanges: 5,
        integrity: { checked: 1284, changed: 0, chainBreaks: 0, gaps: 0 },
        link: 'https://hireadda.in/admin/audit-logs',
      },
    ],
    description: 'Weekly audit summary for the super admins',
  },
  'security.sessionsRevoked': {
    module: '../templates/email/security',
    export: 'sessionRevokedAll',
    sampleArgs: () => ['John Doe'],
    description: 'All sessions revoked notification',
  },

  // Onboarding — verification submitted
  // Job — application withdrawn
  'job.applicationWithdrawn': {
    module: '../templates/email/job',
    export: 'applicationWithdrawn',
    sampleArgs: () => ['Mike Johnson', 'Jane Smith', 'Senior React Developer'],
    description: 'Application withdrawn notification (to employer)',
  },

  // Ticket templates (help desk)
  'ticket.confirmation': {
    module: '../templates/email/ticket',
    export: 'ticketConfirmation',
    sampleArgs: () => [
      {
        name: 'Jane',
        ticketNumber: 'TKT-000123',
        subject: "Payment deducted but plan didn't activate",
        categoryLabel: 'Payment failed or money deducted',
        ticketUrl: 'https://hireadda.in/employer/help/abc-123-def',
        responseTime: 'within 8 hours',
        callbackRequested: true,
        phone: '+91 98765 43210',
        attachmentNames: ['screenshot-payment.png'],
        noteHtml:
          '<p>Sorry about the payment trouble. Please reply with the payment or transaction ID from your bank or UPI app.</p>',
      },
    ],
    description: 'Ticket received: to the requester (with any auto-reply)',
  },
  'ticket.newAdmin': {
    module: '../templates/email/ticket',
    export: 'ticketNewAdmin',
    sampleArgs: () => [
      {
        ticketNumber: 'TKT-000123',
        subject: "Payment deducted but plan didn't activate",
        requesterName: 'Jane Smith',
        requesterKind: 'Employer',
        email: 'jane@acme.in',
        categoryLabel: 'Payment failed or money deducted',
        priority: 'high',
        sourceLabel: 'Contact form (pop-up) · pricing-employer',
        pageUrl: 'https://hireadda.in/pricing/employer',
        excerpt:
          'I paid ₹999 for Employer Premium by UPI and the money left my account, but the plan still shows Free.',
        attachmentCount: 1,
        ticketId: 'abc-123-def',
      },
    ],
    description: 'New ticket: to the queue (or the assignee)',
  },
  'ticket.replyAdmin': {
    module: '../templates/email/ticket',
    export: 'ticketReplyAdmin',
    sampleArgs: () => [
      {
        ticketNumber: 'TKT-000123',
        subject: 'Cannot access my profile settings',
        senderName: 'Jane Smith',
        excerpt:
          'I tried clearing my cache and it still does not work. Can you please look into this?',
        viaEmail: true,
        attachmentCount: 2,
        ticketId: 'abc-123-def',
      },
    ],
    description: 'The requester replied: to the assignee (or the queue)',
  },
  'ticket.replyUser': {
    module: '../templates/email/ticket',
    export: 'ticketReplyUser',
    sampleArgs: () => [
      {
        name: 'Jane',
        ticketNumber: 'TKT-000123',
        subject: 'Cannot access my profile settings',
        replySubject: 'Re: Cannot access my profile settings',
        messageHtml:
          '<p>Hi Jane,</p><p>Thanks for the screenshots. We found the cause and fixed it; please sign out and back in.</p><p>Asha<br>Hire Adda Support</p>',
        agentName: 'Asha Verma',
        ticketUrl: 'https://hireadda.in/candidate/help/abc-123-def',
        attachmentNames: ['steps.pdf'],
      },
    ],
    description: 'Support replied: to a registered requester',
  },
  'ticket.replyGuest': {
    module: '../templates/email/ticket',
    export: 'ticketReplyGuest',
    sampleArgs: () => [
      {
        name: 'Ravi',
        ticketNumber: 'TKT-000124',
        subject: 'Question about job posting',
        replySubject: null,
        messageHtml: '<p>The position is still open and accepting applications.</p>',
        agentName: null,
        ticketUrl:
          'https://hireadda.in/support/ticket/TKT-000124?t=0123456789abcdef0123456789abcdef',
        automated: true,
      },
    ],
    description: 'Support replied (or an auto-reply): to a guest, with the ticket link',
  },
  'ticket.statusChange': {
    module: '../templates/email/ticket',
    export: 'ticketStatusChange',
    sampleArgs: () => [
      {
        name: 'Jane',
        ticketNumber: 'TKT-000123',
        subject: 'Cannot access my profile settings',
        statusLabel: 'Closed',
        ticketUrl: 'https://hireadda.in/candidate/help/abc-123-def',
        note: "We closed it because we didn't hear back. Reply any time to reopen it.",
      },
    ],
    description: 'Ticket status changed: to the requester',
  },
  'ticket.awaitingReminder': {
    module: '../templates/email/ticket',
    export: 'ticketAwaitingReminder',
    sampleArgs: () => [
      {
        name: 'Jane',
        ticketNumber: 'TKT-000123',
        subject: 'Cannot access my profile settings',
        ticketUrl: 'https://hireadda.in/candidate/help/abc-123-def',
        closeInDays: 4,
      },
    ],
    description: 'Waiting on the requester: reply soon or it closes',
  },
  'ticket.survey': {
    module: '../templates/email/ticket',
    export: 'ticketSurvey',
    sampleArgs: () => [
      {
        name: 'Jane',
        ticketNumber: 'TKT-000123',
        subject: "Payment deducted but plan didn't activate",
        categoryLabel: 'Payment failed or money deducted',
        surveyGroup: 'billing',
        agentName: 'Asha Verma',
        resolutionExcerpt:
          'Your payment was traced and the Employer Premium plan is now active until 24 Nov.',
        satisfiedUrl: 'https://hireadda.in/support/feedback?n=TKT-000123&t=x&r=SATISFIED',
        neutralUrl: 'https://hireadda.in/support/feedback?n=TKT-000123&t=x&r=NEUTRAL',
        notSatisfiedUrl: 'https://hireadda.in/support/feedback?n=TKT-000123&t=x&r=NOT_SATISFIED',
        ticketUrl: 'https://hireadda.in/employer/help/abc-123-def',
      },
    ],
    description: 'Resolution survey (worded by category): to the requester',
  },
  'ticket.assignedAgent': {
    module: '../templates/email/ticket',
    export: 'ticketAssignedAgent',
    sampleArgs: () => [
      {
        agentName: 'Asha',
        ticketNumber: 'TKT-000123',
        subject: "Payment deducted but plan didn't activate",
        requesterName: 'Jane Smith',
        categoryLabel: 'Payment failed or money deducted',
        priority: 'high',
        dueLabel: '25 Oct, 6:30 pm IST',
        assignedBy: 'Rohit Mehra',
        ticketId: 'abc-123-def',
      },
    ],
    description: 'A ticket was assigned: to the agent',
  },
  'ticket.slaBreached': {
    module: '../templates/email/ticket',
    export: 'ticketSlaBreached',
    sampleArgs: () => [
      {
        ticketNumber: 'TKT-000123',
        subject: "Payment deducted but plan didn't activate",
        kind: 'first_response',
        dueLabel: '25 Oct, 6:30 pm IST',
        priority: 'high',
        assigneeName: 'Asha Verma',
        ticketId: 'abc-123-def',
      },
    ],
    description: 'A service-level target was missed: to the assignee (or the queue)',
  },
  'ticket.escalation': {
    module: '../templates/email/ticket',
    export: 'ticketEscalation',
    sampleArgs: () => [
      {
        ticketNumber: 'TKT-000123',
        subject: 'Cannot access my profile settings',
        categoryLabel: 'Sign-in, OTP & password',
        agentName: 'Asha Verma',
        comment: 'Still cannot log in after three tries.',
        ticketId: 'abc-123-def',
      },
    ],
    description: 'Rated "Not satisfied": to super-admins and the assignee',
  },
  'ticket.feedbackAdmin': {
    module: '../templates/email/ticket',
    export: 'ticketFeedbackAdmin',
    sampleArgs: () => [
      {
        ticketNumber: 'TKT-000123',
        subject: "Payment deducted but plan didn't activate",
        rating: 'SATISFIED',
        comment: 'Quick and clear, thank you!',
        categoryLabel: 'Payment failed or money deducted',
        agentName: 'Asha Verma',
        requesterName: 'Jane Smith',
        ticketId: 'abc-123-def',
      },
    ],
    description: 'A review arrived: to super-admins (per help desk settings)',
  },

  // Hiring enquiries (help desk)
  'hiringEnquiry.received': {
    module: '../templates/email/hiring-enquiry',
    export: 'hiringEnquiryReceived',
    sampleArgs: () => [
      {
        name: 'Neha',
        enquiryNumber: 'HE-000042',
        companyName: 'Acme Logistics',
        hiringFor: '20 delivery executives and 2 warehouse supervisors',
        contactTime: 'within 4 business hours',
        callback: { phone: '+91 98765 43210', window: 'Morning' },
        pricingUrl: 'https://hireadda.in/pricing/employer',
      },
    ],
    description: 'Hiring enquiry received: to the employer',
  },
  'hiringEnquiry.newAdmin': {
    module: '../templates/email/hiring-enquiry',
    export: 'hiringEnquiryNewAdmin',
    sampleArgs: () => [
      {
        enquiryNumber: 'HE-000042',
        companyName: 'Acme Logistics',
        contactName: 'Neha Kapoor',
        email: 'neha@acmelogistics.in',
        phone: '+91 98765 43210',
        hiringFor: '20 delivery executives and 2 warehouse supervisors',
        positions: 22,
        timeline: 'Immediately',
        services: ['Bulk hiring', 'Assisted hiring'],
        leadScore: 78,
        sourceLabel: 'contact-modal · pricing-employer',
        enquiryId: 'enq-123',
      },
    ],
    description: 'New hiring enquiry: to the hiring team',
  },
  'hiringEnquiry.assigned': {
    module: '../templates/email/hiring-enquiry',
    export: 'hiringEnquiryAssigned',
    sampleArgs: () => [
      {
        agentName: 'Rohit',
        enquiryNumber: 'HE-000042',
        companyName: 'Acme Logistics',
        contactName: 'Neha Kapoor',
        assignedBy: 'Asha Verma',
        enquiryId: 'enq-123',
      },
    ],
    description: 'A hiring enquiry was assigned: to its new owner',
  },
  'hiringEnquiry.followUpDue': {
    module: '../templates/email/hiring-enquiry',
    export: 'hiringEnquiryFollowUpDue',
    sampleArgs: () => [
      {
        agentName: 'Rohit',
        enquiryNumber: 'HE-000042',
        companyName: 'Acme Logistics',
        kind: 'first_contact',
        dueLabel: '25 Oct, 1:00 pm IST',
        enquiryId: 'enq-123',
      },
    ],
    description: 'Follow-up due or first contact overdue: to the owner',
  },
  'hiringEnquiry.message': {
    module: '../templates/email/hiring-enquiry',
    export: 'hiringEnquiryMessage',
    sampleArgs: () => [
      {
        name: 'Neha',
        enquiryNumber: 'HE-000042',
        subject: 'Your hiring plan for 22 roles',
        messageHtml:
          '<p>Thanks for the call today. As discussed, here is how we can fill the 22 roles within three weeks:</p><ul><li>Bulk job posting across Pune and Mumbai</li><li>Assisted hiring for the two supervisor roles</li></ul>',
        agentName: 'Rohit Mehra',
      },
    ],
    description: 'An email from the hiring team: to the employer',
  },

  // Data export templates
  'export.userData': {
    module: '../templates/email/data-export',
    export: 'userDataExportReady',
    sampleArgs: () => ['Rahul', '30 Dec 2026, 3:00 pm IST', 'https://hireadda.in/settings/data'],
    description: 'Download my data: the copy is ready',
  },
  'export.candidates': {
    module: '../templates/email/data-export',
    export: 'candidateExportReady',
    sampleArgs: () => [
      'Mike',
      25,
      'xlsx',
      'https://hireadda.in/employer/exports/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70',
      'candidates-1708100000.xlsx',
    ],
    description: 'Candidate export ready for download',
  },
  'export.resumes': {
    module: '../templates/email/data-export',
    export: 'resumeExportReady',
    sampleArgs: () => [
      'Mike',
      42,
      5,
      'https://hireadda.in/employer/exports/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70',
      'resumes-1708100000.zip',
    ],
    description: 'Resume export (ZIP) ready for download',
  },

  // Weekly digest
  'digest.weekly': {
    module: '../templates/email/weekly-digest',
    export: 'weeklyHiringDigest',
    sampleArgs: () => [
      'Mike Johnson',
      'TechCorp Solutions',
      { newApplications: 12, activeJobs: 5, interviewsScheduled: 3, hires: 1 },
    ],
    description: 'Weekly hiring digest for employers',
  },

  // Contact form
  'contact.formSubmission': {
    module: '../templates/email/contact',
    export: 'contactFormSubmission',
    sampleArgs: () => [
      'Priya Sharma',
      'priya@example.com',
      'Inquiry about enterprise plan',
      'Hello, I am interested in your enterprise hiring plan. Could you share pricing details and schedule a demo?',
      'msg-abc-123',
      { ticketNumber: 'TKT-000125', ticketId: 'abc-125-def' },
    ],
    description: 'Contact form submission notification to support',
  },

  // Mailing-list double opt-in
  'subscription.confirm': {
    module: '../templates/email/subscription',
    export: 'subscriptionConfirmEmail',
    sampleArgs: () => [
      {
        confirmUrl:
          'https://api.hireadda.in/api/v1/webhooks/email/confirm/eyJlIjoicHJpeWFAZXhhbXBsZS5jb20ifQ.sig',
      },
    ],
    description:
      'Double opt-in: confirm a mailing-list subscription (imported or off-platform addresses)',
  },

  // ── Jobs & matching (event-driven) ──
  'job.postedConfirmation': {
    module: '../templates/email/job',
    export: 'jobPostedConfirmation',
    sampleArgs: () => ['Acme Corp', 'Senior React Developer', 'job-123'],
    description: 'Confirms to the employer that their job is live',
  },
  // Jobs from companies that aren't verified wait for review (job-review.service.ts)
  'job.sentForReview': {
    module: '../templates/email/job-review',
    export: 'jobSentForReviewEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        jobTitle: 'Senior React Developer',
        link: 'https://hireadda.in/employer/jobs/job-123',
        verifyLink: 'https://hireadda.in/employer/verification',
      },
    ],
    description:
      "A job from a company that isn't verified is with our team: it goes live once approved",
  },
  'job.sentForReviewScheduled': {
    module: '../templates/email/job-review',
    export: 'jobSentForReviewEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        jobTitle: 'Senior React Developer',
        link: 'https://hireadda.in/employer/jobs/job-123',
        verifyLink: 'https://hireadda.in/employer/verification',
        scheduled: true,
      },
    ],
    description:
      "A scheduled job came due while its company isn't verified: it went to review, not live",
  },
  'job.notApproved': {
    module: '../templates/email/job-review',
    export: 'jobNotApprovedEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        jobTitle: 'Senior React Developer',
        reason:
          'The salary in the description and the salary range do not match. Correct one of them and send the job again.',
        editLink: 'https://hireadda.in/employer/jobs/job-123/edit',
        creditReturned: true,
      },
    ],
    description: 'Our team did not approve the job: the reason, and the job credit returned',
  },
  'job.takenDown': {
    module: '../templates/email/job-review',
    export: 'jobTakenDownEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        jobTitle: 'Senior React Developer',
        reason:
          'The job asks candidates to pay a registration fee, which our terms do not allow. Remove the fee and reopen the job.',
        link: 'https://hireadda.in/employer/jobs/job-123',
      },
    ],
    description: 'Our team took a live job down: the reason, and how to put it back',
  },
  'job.closedNotification': {
    module: '../templates/email/job',
    export: 'jobClosedNotification',
    sampleArgs: () => ['Rahul Sharma', 'Senior React Developer', 'Acme Corp'],
    description:
      'Tells applicants still in the running that a job they applied to has closed (closed, expired, filled or taken down)',
  },
  'job.expiringSoon': {
    module: '../templates/email/job',
    export: 'jobExpiringSoon',
    sampleArgs: () => [
      {
        name: 'Priya',
        jobTitle: 'Senior React Developer',
        daysLeft: 3,
        endsOn: '14 Nov 2026',
        link: 'https://hireadda.in/employer/jobs/job-123',
      },
    ],
    description: "The employer's job stops showing in a few days (once, with the first warning)",
  },
  'job.expired': {
    module: '../templates/email/job',
    export: 'jobExpired',
    sampleArgs: () => [
      {
        name: 'Priya',
        jobTitle: 'Senior React Developer',
        link: 'https://hireadda.in/employer/jobs/job-123',
      },
    ],
    description: "The employer's job reached its end date: how to post it again",
  },
  'job.noApplicationsYet': {
    module: '../templates/email/job',
    export: 'jobNoApplicationsYet',
    sampleArgs: () => [
      {
        name: 'Priya',
        jobTitle: 'Senior React Developer',
        daysLive: 7,
        link: 'https://hireadda.in/employer/jobs/job-123',
      },
    ],
    description: 'A job live for a week with no applications: what usually helps',
  },
  'job.employerJobsWaiting': {
    module: '../templates/email/job',
    export: 'employerJobsWaiting',
    sampleArgs: () => [
      {
        name: 'Priya',
        companyName: 'Acme Corp',
        openJobs: 3,
        pendingApplications: 12,
        link: 'https://hireadda.in/employer/applications',
      },
    ],
    description:
      "An employer who hasn't signed in for two weeks: applicants waiting on their live jobs",
  },
  'job.employerJobsWaiting.noApplicants': {
    module: '../templates/email/job',
    export: 'employerJobsWaiting',
    sampleArgs: () => [
      {
        name: 'Priya',
        companyName: 'Acme Corp',
        openJobs: 2,
        pendingApplications: 0,
        link: 'https://hireadda.in/employer/jobs',
      },
    ],
    description:
      "An employer who hasn't signed in for two weeks, with live jobs and no one waiting",
  },
  'job.matchFound': {
    module: '../templates/email/job',
    export: 'jobMatchFound',
    sampleArgs: () => ['Rahul Sharma', 'Senior React Developer', 'Acme Corp', 'job-123', 0.92],
    description: 'Single job match (sent when exactly one new match)',
  },
  'job.matchDigest': {
    module: '../templates/email/job',
    export: 'jobMatchDigest',
    sampleArgs: () => [
      'Rahul Sharma',
      [
        {
          title: 'Senior React Developer',
          company: 'Acme Corp',
          location: 'Bengaluru',
          link: 'https://hireadda.in/candidate/jobs/job-1',
          score: 0.94,
        },
        {
          title: 'Frontend Lead',
          company: 'Globex',
          location: 'Remote',
          link: 'https://hireadda.in/candidate/jobs/job-2',
          score: 0.88,
        },
        {
          title: 'UI Engineer',
          company: 'Initech',
          location: 'Pune',
          link: 'https://hireadda.in/candidate/jobs/job-3',
          score: 0.81,
        },
      ],
      37,
    ],
    description: 'Batched job-match digest (2+ matches): top 5 + view all',
  },
  'job.matchingCandidatesFound': {
    module: '../templates/email/job',
    export: 'matchingCandidatesFound',
    sampleArgs: () => ['Acme Corp', 'Senior React Developer', 12, 'job-123'],
    description: 'Tells an employer their new job matched candidates',
  },
  'job.strongCandidatesFound': {
    module: '../templates/email/job',
    export: 'strongCandidatesFound',
    sampleArgs: () => ['Acme Corp', 'Senior React Developer', 2, 86, 'job-123'],
    description: 'Instant (employer Premium): strong matches for a live job, counts only',
  },

  // ── Recurring digests (marketing-class, opt-out per category) ──
  'digest.followedCompanyJobs': {
    module: '../templates/email/digests',
    export: 'followedCompanyJobs',
    sampleArgs: () => [
      'Rahul Sharma',
      [
        {
          title: 'Senior React Developer',
          company: 'Acme Corp',
          location: 'Bengaluru',
          jobId: 'job-1',
        },
        { title: 'Backend Engineer', company: 'Globex', location: 'Remote', jobId: 'job-2' },
      ],
      6,
    ],
    description: 'Weekly: new roles at companies the candidate follows',
  },
  'digest.profileViews': {
    module: '../templates/email/digests',
    export: 'profileViewsDigest',
    sampleArgs: () => ['Rahul Sharma', 14, ['Acme Corp', 'Globex', 'Initech'], 'this week'],
    description: 'Weekly: how many recruiters viewed the profile',
  },
  'digest.savedJobsClosing': {
    module: '../templates/email/digests',
    export: 'savedJobsClosing',
    sampleArgs: () => [
      'Rahul Sharma',
      [
        { title: 'Senior React Developer', company: 'Acme Corp', jobId: 'job-1', daysLeft: 0 },
        { title: 'Frontend Lead', company: 'Globex', jobId: 'job-2', daysLeft: 2 },
      ],
    ],
    description: 'Daily: saved jobs that stop accepting applications soon',
  },
  'digest.similarJobsApplied': {
    module: '../templates/email/digests',
    export: 'similarJobs',
    sampleArgs: () => [
      'Rahul Sharma',
      'Senior React Developer',
      [
        { title: 'Frontend Lead', company: 'Globex', location: 'Remote', jobId: 'job-2' },
        { title: 'UI Engineer', company: 'Initech', location: 'Pune', jobId: 'job-3' },
      ],
      'applied',
    ],
    description: 'Follow-up 24h after applying: more roles like that one',
  },
  'digest.similarJobsRejected': {
    module: '../templates/email/digests',
    export: 'similarJobs',
    sampleArgs: () => [
      'Rahul Sharma',
      'Senior React Developer',
      [
        { title: 'Frontend Lead', company: 'Globex', location: 'Remote', jobId: 'job-2' },
        { title: 'UI Engineer', company: 'Initech', location: 'Pune', jobId: 'job-3' },
      ],
      'rejected',
    ],
    description: 'Same list, softened copy — sent after a rejection',
  },
  'digest.candidateRecommendations': {
    module: '../templates/email/digests',
    export: 'candidateRecommendations',
    sampleArgs: () => [
      'Acme Corp',
      [
        {
          jobTitle: 'Senior React Developer',
          jobId: 'job-1',
          count: 8,
          topNames: ['Rahul Sharma', 'Priya Verma'],
        },
        { jobTitle: 'Backend Engineer', jobId: 'job-2', count: 3, topNames: ['Amit Kumar'] },
      ],
      11,
    ],
    description: 'Weekly (employer): new candidates matching open roles',
  },
  'digest.applicationsAwaiting': {
    module: '../templates/email/digests',
    export: 'applicationsAwaiting',
    sampleArgs: () => [
      'Acme Corp',
      [
        { jobTitle: 'Senior React Developer', jobId: 'job-1', count: 14, oldestDays: 6 },
        { jobTitle: 'Backend Engineer', jobId: 'job-2', count: 3, oldestDays: 2 },
      ],
      17,
    ],
    description: 'Daily (employer): applications sitting unreviewed',
  },
  'digest.cvSearchAlerts': {
    module: '../templates/email/digests',
    export: 'cvSearchAlerts',
    sampleArgs: () => [
      'Acme Corp',
      [
        { name: 'React devs, Bengaluru, 5+ yrs', count: 12, strong: 3 },
        { name: 'DevOps, Remote', count: 4 },
      ],
      16,
    ],
    description:
      'Weekly (employer): new candidates in saved CV searches; CV Pro and Enterprise also see strong fits',
  },

  // ── Billing / payments ──
  'billing.orderConfirmation': {
    module: '../templates/email/billing',
    export: 'orderConfirmationEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Employer Premium',
        orderId: 'ord_ABC123',
        amountPaise: 499900,
        validityDays: 90,
        payUrl: 'https://hireadda.in/billing/pay/ord_ABC123',
      },
    ],
    description: 'Order created — complete your payment',
  },
  'billing.paymentCaptured': {
    module: '../templates/email/billing',
    export: 'paymentCapturedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Employer Premium',
        amountPaise: 499900,
        paymentId: 'pay_XYZ789',
        invoiceUrl: 'https://hireadda.in/billing/invoices/inv-1',
        validUntil: new Date('2026-08-05T10:30:00Z'),
      },
    ],
    description: 'Payment received — plan active',
  },
  'billing.paymentFailed': {
    module: '../templates/email/billing',
    export: 'paymentFailedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Employer Premium',
        amountPaise: 499900,
        reason: 'Card declined by issuing bank',
        retryUrl: 'https://hireadda.in/billing/pay/ord_ABC123',
      },
    ],
    description: 'Payment failed — retry link',
  },
  'billing.refundProcessed': {
    module: '../templates/email/billing',
    export: 'refundProcessedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        amountPaise: 499900,
        refundId: 'rfnd_abc123',
        paymentId: 'pay_XYZ789',
        expectedDate: '12 Aug 2026',
      },
    ],
    description: 'Refund processed confirmation',
  },
  'billing.refundRequestReceived': {
    module: '../templates/email/billing',
    export: 'refundRequestReceivedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Employer Premium',
        amountPaise: 499900,
        receiptNumber: 'RCP-2026-0042',
        orderUrl: 'https://hireadda.in/billing/orders/ord_ABC123',
      },
    ],
    description: 'Refund request acknowledged',
  },
  'billing.refundRequestRejected': {
    module: '../templates/email/billing',
    export: 'refundRequestRejectedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Employer Premium',
        amountPaise: 499900,
        receiptNumber: 'RCP-2026-0042',
        reviewNotes: 'Requested outside the 2-day refund window.',
        supportUrl: 'https://hireadda.in/support',
      },
    ],
    description: 'Refund request declined, with reason',
  },
  'billing.refundFailed': {
    module: '../templates/email/billing',
    export: 'refundFailedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Employer Premium',
        amountPaise: 499900,
        receiptNumber: 'RCP-2026-0042',
        orderUrl: 'https://hireadda.in/billing/orders/0b6f3c1e-2d4a-4e8b-9c7d-1a2b3c4d5e6f',
      },
    ],
    description: 'Refund failed at the payment provider; billing retries',
  },
  'billing.invoiceIssued': {
    module: '../templates/email/billing',
    export: 'invoiceIssuedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        invoiceNumber: 'INV-2026-0042',
        totalPaise: 499900,
        invoiceUrl: 'https://hireadda.in/billing/invoices/inv-1',
        issuedAt: new Date('2026-08-05T10:30:00Z'),
      },
    ],
    description: 'Invoice issued with PDF link',
  },
  'billing.gstInvoiceRequestDeclined': {
    module: '../templates/email/billing',
    export: 'gstInvoiceRequestDeclinedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        invoiceNumber: 'HA/2026-27/00042',
        gstin: '27ABCDE1234F1Z0',
        reason: 'The GSTIN is not active on the GST portal. Please check it and ask again.',
        invoiceUrl: 'https://hireadda.in/billing/invoices/inv-1',
      },
    ],
    description: "A past invoice couldn't be re-issued with the customer's GSTIN",
  },
  'billing.subscriptionActivated': {
    module: '../templates/email/billing',
    export: 'subscriptionActivatedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Vendor Connect',
        amountPaise: 300000,
        cycle: 'monthly',
        nextChargeAt: new Date('2026-08-05T10:30:00Z'),
        manageUrl: 'https://hireadda.in/billing/subscriptions',
      },
    ],
    description: 'Subscription is now active',
  },
  'billing.subscriptionRenewed': {
    module: '../templates/email/billing',
    export: 'subscriptionRenewedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Vendor Connect',
        amountPaise: 300000,
        invoiceUrl: 'https://hireadda.in/billing/invoices/inv-2',
        nextChargeAt: new Date('2026-08-05T10:30:00Z'),
      },
    ],
    description: 'Subscription renewed for another cycle',
  },
  'billing.subscriptionCancelled': {
    module: '../templates/email/billing',
    export: 'subscriptionCancelledEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Vendor Connect',
        validUntil: new Date('2026-08-05T10:30:00Z'),
        reactivateUrl: 'https://hireadda.in/billing/subscriptions',
      },
    ],
    description: 'Subscription cancelled — access until date',
  },
  'billing.subscriptionGrace': {
    module: '../templates/email/billing',
    export: 'subscriptionGraceEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Vendor Connect',
        amountPaise: 300000,
        retryAt: new Date('2026-08-05T10:30:00Z'),
        graceUntil: new Date('2026-08-05T10:30:00Z'),
        updateMethodUrl: 'https://hireadda.in/billing/payment-methods',
      },
    ],
    description: 'Renewal failed — grace period, update payment method',
  },
  'billing.expiry7Day': {
    module: '../templates/email/billing',
    export: 'expiry7DayEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Employer Premium',
        expiresAt: new Date('2026-08-05T10:30:00Z'),
        renewUrl: 'https://hireadda.in/billing/renew',
      },
    ],
    description: 'Plan expires in 7 days reminder',
  },
  'billing.expiry3Day': {
    module: '../templates/email/billing',
    export: 'expiry3DayEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Employer Premium',
        expiresAt: new Date('2026-08-05T10:30:00Z'),
        renewUrl: 'https://hireadda.in/billing/renew',
      },
    ],
    description: 'Plan expires in 3 days reminder',
  },
  'billing.expiry1Day': {
    module: '../templates/email/billing',
    export: 'expiry1DayEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Employer Premium',
        expiresAt: new Date('2026-08-05T10:30:00Z'),
        renewUrl: 'https://hireadda.in/billing/renew',
      },
    ],
    description: 'Plan expires tomorrow reminder',
  },
  'billing.expiryOneTime': {
    module: '../templates/email/billing',
    export: 'expiryReminderEmail',
    sampleArgs: () => [
      3,
      {
        name: 'Rahul',
        planName: 'Candidate Premium',
        expiresAt: new Date('2026-11-14T10:30:00Z'),
        renewUrl: 'https://hireadda.in/billing/plans/candidate_premium/CAND_PREMIUM',
        oneTime: true,
        daysAddUp: true,
        longerOption: 'Take 3 months for ₹499 and save ₹98 (16%).',
      },
    ],
    description:
      "A one-time plan that doesn't renew by itself ends in a few days (7, 3 or 1 ahead; plan-expiry-notices)",
  },
  'billing.planUpgraded': {
    module: '../templates/email/billing',
    export: 'planUpgradedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        fromPlanName: 'Employer Standard',
        toPlanName: 'Employer Premium',
        amountPaise: 250000,
        prorationCreditPaise: 120000,
        validUntil: new Date('2026-08-05T10:30:00Z'),
        manageUrl: 'https://hireadda.in/billing/subscriptions',
      },
    ],
    description: 'Plan upgraded with pro-rata credit',
  },
  'billing.planDowngraded': {
    module: '../templates/email/billing',
    export: 'planDowngradedEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        fromPlanName: 'Employer Premium',
        toPlanName: 'Employer Standard',
        validUntil: new Date('2026-08-05T10:30:00Z'),
        manageUrl: 'https://hireadda.in/billing/subscriptions',
      },
    ],
    description: 'Scheduled downgrade took effect',
  },
  'billing.planExpired': {
    module: '../templates/email/billing',
    export: 'planExpiredEmail',
    sampleArgs: () => [
      {
        name: 'Acme Corp',
        planName: 'Employer Premium',
        renewUrl: 'https://hireadda.in/billing/renew',
      },
    ],
    description: 'Plan has expired — renew to restore access',
  },
  'billing.customPlanOffer': {
    module: '../templates/email/billing',
    export: 'customPlanOfferEmail',
    sampleArgs: () => [
      {
        name: 'Priya Verma',
        companyName: 'Acme Corp',
        // ₹75,000 + GST (23 Nov 2026: offers can add GST on top)
        totalPaise: 8850000,
        basePricePaise: 7500000,
        gstInclusive: false,
        validityDays: 365,
        cvUnlocks: 5000,
        seats: 10,
        searchResults: 50000,
        offerExpiresAt: new Date('2026-08-05T10:30:00Z'),
        acceptUrl: 'https://hireadda.in/billing/quotes/q_123',
        inclusions: [
          'CV Database Access',
          'Access to 5,000 Database CVs',
          '50,000 Search Results',
          'Advanced Filters',
          'Team accounts for 10 people, with roles & permissions',
          'Bulk CV Download',
          'Dedicated Support',
        ],
        customerNote:
          'As discussed on the call: the price holds for a year and covers onboarding for your team.',
      },
    ],
    description: 'Custom enterprise quote ready to accept',
  },
  'billing.fraudAlert': {
    module: '../templates/email/billing',
    export: 'fraudAlertEmail',
    sampleArgs: () => [
      {
        signal: 'Multiple cards, same device',
        severity: 'HIGH',
        userId: 'user-123',
        orderId: 'ord_ABC123',
        paymentId: 'pay_XYZ789',
        reviewUrl: 'https://hireadda.in/super-admin/billing/fraud',
      },
    ],
    description: 'Internal: fraud signal raised for review',
  },
  'billing.quoteReceived': {
    module: '../templates/email/billing',
    export: 'quoteReceivedEmail',
    sampleArgs: () => [
      {
        companyName: 'Acme Corp',
        contactPerson: 'Priya Verma',
        email: 'priya@acme.com',
        phone: '+919876543210',
        hiringNeed: '10 senior engineers in Q4',
        cvCount: 5000,
        reviewUrl: 'https://hireadda.in/super-admin/billing/quotes/q_123',
      },
    ],
    description: 'Internal: new enterprise quote request',
  },
  'billing.subscriptionRenewalUpcoming': {
    module: '../templates/email/billing',
    export: 'subscriptionRenewalUpcomingEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        planName: 'Vendor Connect',
        daysLeft: 3,
        renewsOn: '2026-11-14T10:00:00.000Z',
        manageUrl: 'https://hireadda.in/billing/subscriptions/sub_123',
      },
    ],
    description:
      'An auto-renewing plan charges again in 7, 3 or 1 days (not the "expires, renew now" reminder)',
  },
  'billing.disputeOpenedStaff': {
    module: '../templates/email/billing',
    export: 'disputeOpenedStaffEmail',
    sampleArgs: () => [
      {
        disputeId: 'disp_00000000000001',
        amountPaise: 499900,
        reason: 'The customer says they did not authorise this payment',
        respondBy: '18 Nov 2026',
        reviewUrl: 'https://hireadda.in/super-admin/billing/disputes/disp_00000000000001',
      },
    ],
    description: 'Internal: a customer disputed a payment (chargeback)',
  },
  'billing.refundRequestStaff': {
    module: '../templates/email/billing',
    export: 'refundRequestStaffEmail',
    sampleArgs: () => [
      {
        customerName: 'Rahul Sharma',
        planName: 'Employer Premium',
        amountPaise: 499900,
        receiptNumber: 'HA-2026-000123',
        reason: 'Bought the wrong plan by mistake',
        withinWindow: true,
        reviewUrl: 'https://hireadda.in/super-admin/billing/refund-requests',
      },
    ],
    description: 'Internal: a customer asked for a refund',
  },
  'billing.refundRequestStaff.outsideWindow': {
    module: '../templates/email/billing',
    export: 'refundRequestStaffEmail',
    sampleArgs: () => [
      {
        customerName: 'Rahul Sharma',
        planName: 'Employer Premium',
        amountPaise: 499900,
        receiptNumber: 'HA-2026-000123',
        reason: 'We stopped hiring for this role',
        withinWindow: false,
        reviewUrl: 'https://hireadda.in/super-admin/billing/refund-requests',
      },
    ],
    description: 'Internal: a refund request outside the refund window (a goodwill decision)',
  },
  'billing.refundFailedStaff': {
    module: '../templates/email/billing',
    export: 'refundFailedStaffEmail',
    sampleArgs: () => [
      {
        planName: 'Employer Premium',
        amountPaise: 499900,
        receiptNumber: 'HA-2026-000123',
        refundId: 'rfnd_00000000000001',
        reviewUrl: 'https://hireadda.in/super-admin/billing/transactions/pay_00000000000001',
      },
    ],
    description: "Internal: the payment provider didn't complete a refund",
  },

  // ── Team / vendor / assisted hiring ──
  'team.invite': {
    module: '../templates/email/team',
    export: 'teamInviteEmail',
    sampleArgs: () => [
      {
        recipientName: 'Priya Verma',
        companyName: 'Acme Corp',
        inviterName: 'Rahul Sharma',
        role: 'RECRUITER',
        acceptUrl: 'https://hireadda.in/team/accept?token=abc',
        expiresInDays: 7,
        title: 'Talent Acquisition Lead',
        message: "Welcome aboard! You'll be running our Pune hiring from here.",
        permissionLabels: [
          'See jobs',
          'Post and edit jobs',
          'See applicants',
          'Manage applicants',
          'Search candidates',
        ],
      },
    ],
    description: 'Invite to join an employer team',
  },
  'team.inviteAccepted': {
    module: '../templates/email/team',
    export: 'teamInviteAcceptedEmail',
    sampleArgs: () => [
      {
        name: 'Rahul Sharma',
        companyName: 'Acme Corp',
        memberName: 'Priya Verma',
        memberEmail: 'priya.verma@acme.in',
        role: 'RECRUITER',
        teamUrl: 'https://hireadda.in/employer/team',
      },
    ],
    description: "To the inviter and the team's managers: an invitation was accepted",
  },
  'team.inviteDeclined': {
    module: '../templates/email/team',
    export: 'teamInviteDeclinedEmail',
    sampleArgs: () => [
      {
        name: 'Rahul Sharma',
        companyName: 'Acme Corp',
        inviteeEmail: 'priya.verma@acme.in',
        reason: "I've joined another company, sorry!",
        requestsUrl: 'https://hireadda.in/employer/team/requests',
      },
    ],
    description: 'To the inviter: an invitation was declined',
  },
  'team.inviteRevoked': {
    module: '../templates/email/team',
    export: 'teamInviteRevokedEmail',
    sampleArgs: () => [{ companyName: 'Acme Corp' }],
    description: 'To the invitee: the company withdrew its invitation',
  },
  'team.accessChanged': {
    module: '../templates/email/team',
    export: 'teamAccessChangedEmail',
    sampleArgs: () => [
      {
        name: 'Priya Verma',
        companyName: 'Acme Corp',
        changedBy: 'Rahul Sharma',
        previousRole: 'VIEWER',
        role: 'HIRING_MANAGER',
        permissionLabels: ['See jobs', 'See applicants', 'Manage applicants', 'Search candidates'],
        dashboardUrl: 'https://hireadda.in/employer',
      },
    ],
    description: 'To a team member: their role or permissions changed',
  },
  'team.memberSuspended': {
    module: '../templates/email/team',
    export: 'teamMemberSuspendedEmail',
    sampleArgs: () => [
      {
        name: 'Priya Verma',
        companyName: 'Acme Corp',
        reason: 'On leave until the audit is finished.',
      },
    ],
    description: 'To a team member: the company suspended their access',
  },
  'team.memberReactivated': {
    module: '../templates/email/team',
    export: 'teamMemberReactivatedEmail',
    sampleArgs: () => [
      {
        name: 'Priya Verma',
        companyName: 'Acme Corp',
        dashboardUrl: 'https://hireadda.in/employer',
      },
    ],
    description: 'To a team member: the company reactivated their access',
  },
  'team.memberRemoved': {
    module: '../templates/email/team',
    export: 'teamMemberRemovedEmail',
    sampleArgs: () => [
      {
        name: 'Priya Verma',
        companyName: 'Acme Corp',
        reason: 'Moved to our sister company.',
        dashboardUrl: 'https://hireadda.in/employer',
      },
    ],
    description: 'To a former team member: the company removed them',
  },
  'team.memberLeft': {
    module: '../templates/email/team',
    export: 'teamMemberLeftEmail',
    sampleArgs: () => [
      {
        name: 'Rahul Sharma',
        companyName: 'Acme Corp',
        memberName: 'Priya Verma',
        memberEmail: 'priya.verma@acme.in',
        reason: 'Last day at Acme today, thanks for everything.',
        teamUrl: 'https://hireadda.in/employer/team',
      },
    ],
    description: "To the company's owner and admins: someone left the team",
  },
  'team.ownershipTransferred': {
    module: '../templates/email/team',
    export: 'teamOwnershipTransferredEmail',
    sampleArgs: () => [
      {
        recipientName: 'Priya Verma',
        companyName: 'Acme Corp',
        previousOwnerName: 'Rahul Sharma',
        dashboardUrl: 'https://hireadda.in/employer/team',
        autopayStopped: true,
      },
    ],
    description: 'To the new owner: the company was handed over to them',
  },
  'team.ownershipHandedOver': {
    module: '../templates/email/team',
    export: 'teamOwnershipHandedOverEmail',
    sampleArgs: () => [
      {
        name: 'Rahul Sharma',
        companyName: 'Acme Corp',
        newOwnerName: 'Priya Verma',
        newOwnerEmail: 'priya.verma@acme.in',
        at: new Date(),
        dashboardUrl: 'https://hireadda.in/employer/team',
      },
    ],
    description: 'To the previous owner: confirmation of the handover',
  },
  'team.ownershipReassigned': {
    module: '../templates/email/team',
    export: 'teamOwnershipReassignedEmail',
    sampleArgs: () => [
      {
        name: 'Rahul Sharma',
        companyName: 'Acme Corp',
        newOwnerName: 'Priya Verma',
        newOwnerEmail: 'priya.verma@acme.in',
        reason:
          'Rahul left Acme in September; Acme’s directors asked for Priya to take over (ticket SUP-4821).',
        at: new Date(),
        kept: false,
        dashboardUrl: 'https://hireadda.in/employer',
      },
    ],
    description: "To the previous owner: Hire Adda's support team moved the company to a member",
  },
  'team.platformChange': {
    module: '../templates/email/team',
    export: 'teamPlatformChangeEmail',
    sampleArgs: () => [
      {
        name: 'Rahul Sharma',
        companyName: 'Acme Corp',
        summary: 'suspended Priya Verma (priya.verma@acme.in)',
        reason:
          'Reported for contacting candidates outside Hire Adda; on hold while we look into it.',
        teamUrl: 'https://hireadda.in/employer/team',
      },
    ],
    description: "To the company's owner: Hire Adda's support team changed their team",
  },
  'team.platformRemovalKeptOff': {
    module: '../templates/email/team',
    export: 'teamPlatformChangeEmail',
    sampleArgs: () => [
      {
        name: 'Rahul Sharma',
        companyName: 'Acme Corp',
        summary: 'removed Priya Verma (priya.verma@acme.in) from the team',
        reason: 'Contacted candidates outside Hire Adda after a warning.',
        note: "It keeps them off the team: invitations to them, and requests to join from them, are refused until Hire Adda's support team lifts that.",
        teamUrl: 'https://hireadda.in/employer/team',
      },
    ],
    description:
      "To the company's owner: Hire Adda's support team removed a member and keeps them off the team",
  },
  'team.memberRemovedKeptOff': {
    module: '../templates/email/team',
    export: 'teamMemberRemovedEmail',
    sampleArgs: () => [
      {
        name: 'Priya Verma',
        companyName: 'Acme Corp',
        reason: 'Contacted candidates outside Hire Adda after a warning.',
        dashboardUrl: 'https://hireadda.in/employer',
        byPlatform: true,
        keptOff: true,
      },
    ],
    description:
      "To a former team member: Hire Adda's support team removed them and keeps them off the team",
  },
  'team.accessPaused': {
    module: '../templates/email/team',
    export: 'teamAccessPausedEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        companyName: 'Acme Corp',
        canRenew: false,
        renewUrl: 'https://hireadda.in/billing/quote',
      },
    ],
    description:
      "To a team member: the company's plan with team seats ended (or has fewer seats), so their access is paused",
  },
  'team.accessPausedCanRenew': {
    module: '../templates/email/team',
    export: 'teamAccessPausedEmail',
    sampleArgs: () => [
      {
        name: 'Neha',
        companyName: 'Acme Corp',
        canRenew: true,
        renewUrl: 'https://hireadda.in/billing/quote',
      },
    ],
    description:
      'To a team member who looks after billing: their access is paused, and they can renew the plan',
  },
  'team.accessRestored': {
    module: '../templates/email/team',
    export: 'teamAccessRestoredEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        companyName: 'Acme Corp',
        dashboardUrl: 'https://hireadda.in/employer',
      },
    ],
    description: "To a team member: the company's plan covers their seat again",
  },
  'team.seatsEnded': {
    module: '../templates/email/team',
    export: 'teamSeatsEndedEmail',
    sampleArgs: () => [
      {
        name: 'Rahul',
        companyName: 'Acme Corp',
        planName: 'Enterprise — Acme Corp',
        members: ['Priya Verma', 'Arjun Mehta', 'Sana Khan'],
        renewUrl: 'https://hireadda.in/billing/quote',
      },
    ],
    description:
      'To the owner and billing members: the plan with team seats ended and these members lost access',
  },
  'team.seatsEnding': {
    module: '../templates/email/team',
    export: 'teamSeatsEndingEmail',
    sampleArgs: () => [
      {
        name: 'Rahul',
        companyName: 'Acme Corp',
        planName: 'Enterprise — Acme Corp',
        endsAt: new Date('2026-11-18T18:29:00.000Z'),
        members: ['Priya Verma', 'Arjun Mehta', 'Sana Khan', 'Vikram Rao', 'Isha Gupta'],
        renewUrl: 'https://hireadda.in/billing/quote',
      },
    ],
    description:
      'To the owner and billing members, 7 days and 1 day ahead: who loses access when the plan with team seats ends',
  },
  'vendor.newLead': {
    module: '../templates/email/vendor',
    export: 'vendorNewLeadEmail',
    sampleArgs: () => [
      {
        recipientName: 'Priya Verma',
        employerName: 'Acme Corp',
        jobTitle: 'Senior React Developer',
        requirementPreview: 'Looking for 3 senior React engineers, Bengaluru, immediate joiners.',
        inboxUrl: 'https://hireadda.in/employer/vendor/leads',
      },
    ],
    description: 'Vendor received a new hiring lead',
  },
  'assistedHiring.delivered': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringDeliveryEmail',
    sampleArgs: () => [
      {
        recipientName: 'Priya',
        roleTitle: 'Senior React Developer',
        reference: 'AH-000042',
        batch: 1,
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
        profiles: [
          {
            candidateName: 'Rahul Sharma',
            candidateHeadline: 'Senior Frontend Engineer at Flipkart',
            candidateExperience: '6 years',
            candidateLocation: 'Bengaluru',
            candidateSkills: ['React', 'TypeScript', 'Node.js', 'GraphQL'],
            notes: 'Led the checkout rebuild; open to a 30-day notice buy-out.',
          },
          {
            candidateName: 'Ananya Iyer',
            candidateHeadline: 'Frontend Lead',
            candidateExperience: '8 years',
            candidateLocation: 'Remote (Chennai)',
            candidateSkills: ['React', 'Next.js', 'Design systems'],
            notes: null,
          },
        ],
        customMessage: 'Two strong fits against your brief. Ananya can start in 15 days.',
      },
    ],
    description: 'Assisted Hiring: the shortlist delivered to the employer (each batch)',
  },
  'assistedHiring.deliveredMore': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringDeliveryEmail',
    sampleArgs: () => [
      {
        recipientName: 'Priya',
        roleTitle: 'Senior React Developer',
        reference: 'AH-000042',
        batch: 2,
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
        profiles: [
          {
            candidateName: 'Vikram Rao',
            candidateHeadline: 'React Developer',
            candidateExperience: '5 years',
            candidateLocation: 'Pune',
            candidateSkills: ['React', 'Redux'],
            notes: 'Replacement for the candidate who withdrew.',
          },
        ],
      },
    ],
    description: 'Assisted Hiring: more profiles after the first shortlist',
  },
  // ── Quotes and offers for both kinds (27 Nov 2026) ──
  'quotes.received': {
    module: '../templates/email/quotes',
    export: 'quoteReceivedCustomerEmail',
    sampleArgs: () => [
      {
        kind: 'ASSISTED_HIRING',
        name: 'Priya Verma',
        companyName: 'Acme Corp',
        url: 'https://hireadda.in/billing/quote/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
        signedIn: true,
        email: 'priya@acme.example',
        roles: [
          { title: 'Senior React Developer', vacancies: 2, detail: 'Senior · ₹15–30 lakh a year' },
          { title: 'Accountant', vacancies: 1, detail: 'Mid level · Pune' },
        ],
        respondBy: new Date(Date.now() + 86_400_000),
      },
    ],
    description:
      'Quote received: to the address on the form (one nobody proved gets a plain notice)',
  },
  'quotes.assistedHiringOffer': {
    module: '../templates/email/quotes',
    export: 'assistedHiringOfferEmail',
    sampleArgs: () => [
      {
        name: 'Priya Verma',
        companyName: 'Acme Corp',
        totalPaise: 2950000,
        basePricePaise: 2500000,
        gstInclusive: false,
        validityDays: 5,
        roles: [
          { title: 'Senior React Developer', vacancies: 2, profiles: 6 },
          { title: 'Accountant', vacancies: 1, profiles: 5 },
        ],
        offerExpiresAt: new Date(Date.now() + 7 * 86_400_000),
        acceptUrl: 'https://hireadda.in/billing/quote/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
        inclusions: ['Dedicated hiring specialist', 'Screened candidates for each role'],
        customerNote: 'Priced for both roles together, delivered within five days.',
      },
    ],
    description: 'Assisted Hiring: the offer, its price and the candidates per role',
  },
  'quotes.cvEnterpriseGuestOffer': {
    module: '../templates/email/quotes',
    export: 'cvEnterpriseGuestOfferEmail',
    sampleArgs: () => [
      {
        name: 'Priya Verma',
        companyName: 'Acme Corp',
        totalPaise: 8850000,
        offerExpiresAt: new Date(Date.now() + 7 * 86_400_000),
        signupUrl: 'https://hireadda.in/employer/register?email=priya%40acme.example',
        email: 'priya@acme.example',
        inclusions: ['CV Database Access', 'Access to 5,000 Database CVs'],
        customerNote: null,
      },
    ],
    description: 'CV Enterprise: an offer for a guest (sign up with the quote email to accept)',
  },
  'quotes.offerExpiring': {
    module: '../templates/email/quotes',
    export: 'offerExpiringEmail',
    sampleArgs: () => [
      {
        kind: 'ASSISTED_HIRING',
        name: 'Priya Verma',
        companyName: 'Acme Corp',
        totalPaise: 2950000,
        expiresAt: new Date(Date.now() + 36 * 3_600_000),
        url: 'https://hireadda.in/billing/quote/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
        accepted: false,
      },
    ],
    description: 'An offer ends soon (either kind)',
  },
  'quotes.offerExpired': {
    module: '../templates/email/quotes',
    export: 'offerExpiredEmail',
    sampleArgs: () => [
      {
        kind: 'CV_ENTERPRISE',
        name: 'Priya Verma',
        companyName: 'Acme Corp',
        url: 'https://hireadda.in/billing/quote/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
      },
    ],
    description: 'An offer ended unpaid (either kind)',
  },
  'quotes.assistedHiringStaff': {
    module: '../templates/email/quotes',
    export: 'assistedHiringQuoteStaffEmail',
    sampleArgs: () => [
      {
        companyName: 'Acme Corp',
        contactPerson: 'Priya Verma',
        email: 'priya@acme.example',
        phone: '+91 98765 43210',
        roles: [
          { title: 'Senior React Developer', vacancies: 2, detail: 'Senior · ₹15–30 lakh a year' },
          { title: 'Accountant', vacancies: 1, detail: 'Mid level · Pune' },
        ],
        timeline: 'Within 2 weeks',
        respondBy: new Date(Date.now() + 86_400_000),
        reviewUrl:
          'https://hireadda.in/super-admin/billing/quotes/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
      },
    ],
    description: 'Assisted Hiring: a new quote request, for super admins',
  },
  'assistedHiring.opened': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringOpenedEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        reference: 'AH-000042',
        expiresAt: new Date(Date.now() + 5 * 86_400_000),
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
        roles: 2,
      },
    ],
    description:
      "Assisted Hiring: the request is open, fill in each role's brief (employer's team)",
  },
  'assistedHiring.specialist': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringSpecialistEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        reference: 'AH-000042',
        roleTitle: 'Senior React Developer',
        specialistName: 'Neha Kapoor',
        specialistEmail: 'neha@hireadda.in',
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
      },
    ],
    description: 'Assisted Hiring: meet your specialist',
  },
  'assistedHiring.callScheduled': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringCallScheduledEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        reference: 'AH-000042',
        roleTitle: 'Senior React Developer',
        callAt: new Date(Date.now() + 2 * 86_400_000),
        durationMinutes: 30,
        meetingLink: 'https://meet.google.com/abc-defg-hij',
        specialistName: 'Neha Kapoor',
        rescheduled: false,
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
        calendarUrl: 'https://calendar.google.com/calendar/render?action=TEMPLATE',
      },
    ],
    description: 'Assisted Hiring: the requirement call is booked (or moved)',
  },
  'assistedHiring.callReminder': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringCallReminderEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        reference: 'AH-000042',
        roleTitle: 'Senior React Developer',
        callAt: new Date(Date.now() + 2 * 3_600_000),
        meetingLink: null,
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
        calendarUrl: 'https://calendar.google.com/calendar/render?action=TEMPLATE',
      },
    ],
    description: 'Assisted Hiring: reminder before the requirement call',
  },
  'assistedHiring.jobPosted': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringJobPostedEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        reference: 'AH-000042',
        roleTitle: 'Senior React Developer',
        jobTitle: 'Senior React Developer (Bengaluru)',
        jobUrl: 'https://hireadda.in/employer/jobs/2a7b1e8d-4c6a-9b0f-9e2d-7c4a1b8e6f1c',
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
      },
    ],
    description: "Assisted Hiring: the team set up the company's job post",
  },
  'assistedHiring.message': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringMessageEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        reference: 'AH-000042',
        roleTitle: 'Senior React Developer',
        fromName: 'Neha Kapoor',
        message:
          'Could you confirm whether a 60-day notice period works?\nTwo strong candidates are on 60 days.',
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
      },
    ],
    description: 'Assisted Hiring: a message from the specialist',
  },
  'assistedHiring.extended': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringExtendedEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        reference: 'AH-000042',
        roleTitle: 'Senior React Developer',
        expiresAt: new Date(Date.now() + 10 * 86_400_000),
        reason: 'We moved your call at your request; the extra days keep the full sourcing window.',
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
      },
    ],
    description: "Assisted Hiring: the request's validity was extended",
  },
  'assistedHiring.completed': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringCompletedEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        reference: 'AH-000042',
        roleTitle: 'Senior React Developer',
        automatic: true,
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
      },
    ],
    description: 'Assisted Hiring: completed, rate the service',
  },
  'assistedHiring.cancelled': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringCancelledEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        reference: 'AH-000042',
        roleTitle: 'Senior React Developer',
        reason: 'The order was refunded.',
        refunded: true,
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
      },
    ],
    description: 'Assisted Hiring: the request was cancelled (here: refunded)',
  },
  'assistedHiring.briefNudge': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringBriefNudgeEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        reference: 'AH-000042',
        expiresAt: new Date(Date.now() + 6 * 86_400_000),
        requestUrl:
          'https://hireadda.in/employer/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
      },
    ],
    description: 'Assisted Hiring: nudge to fill in the brief',
  },
  'assistedHiring.staffAlert': {
    module: '../templates/email/assisted-hiring',
    export: 'assistedHiringStaffAlertEmail',
    sampleArgs: () => [
      {
        name: 'Neha',
        reference: 'AH-000042',
        roleTitle: 'Senior React Developer',
        companyName: 'Acme Technologies',
        headline: 'Overdue',
        detail:
          'The engagement ended 28 Oct, 6:00 pm IST without a delivery. Deliver, extend it with a reason, or cancel it.',
        tone: 'danger',
        link: 'https://hireadda.in/super-admin/assisted-hiring/6f1c2a7b-1e8d-4c6a-9b0f-9e2d7c4a1b8e',
      },
    ],
    description:
      "Assisted Hiring: an alert to Hire Adda's team (new, unclaimed, due, overdue, employer updates)",
  },

  // ── Security & account ──
  'security.mfaRecoveryOtp': {
    module: '../templates/email/security',
    export: 'mfaRecoveryOtp',
    sampleArgs: () => ['483920', 10],
    description: 'MFA recovery one-time code',
  },
  'auth.accountDeletionRequested': {
    module: '../templates/email/auth',
    export: 'accountDeletionRequested',
    sampleArgs: () => ['Rahul Sharma', '21 Jan 2027'],
    description: 'Account deletion asked for: the date, and how to keep the account',
  },
  'auth.accountKept': {
    module: '../templates/email/auth',
    export: 'accountKept',
    sampleArgs: () => ['Rahul Sharma'],
    description: 'Account deletion taken back: the account stays',
  },
  'auth.accountDeleted': {
    module: '../templates/email/auth',
    export: 'accountDeleted',
    sampleArgs: () => ['Rahul'],
    description: 'The account has been deleted, as its owner asked',
  },
  'security.accountDeletionReauthCode': {
    module: '../templates/email/security',
    export: 'accountDeletionReauthCode',
    sampleArgs: () => ['604381'],
    description: 'Code to confirm deleting the account',
  },
  'security.newDeviceLogin': {
    module: '../templates/email/new-device-login',
    export: 'newDeviceLoginEmail',
    sampleArgs: () => [
      {
        name: 'Rahul Sharma',
        device: 'Chrome on Windows',
        location: 'Bengaluru, India',
        ipAddress: '203.0.113.42',
        time: '5 Aug 2026, 10:30 am IST',
        securityUrl: 'https://hireadda.in/candidate/settings?tab=security',
      },
    ],
    description: "Sign-in from a device the account hasn't used before",
  },
  'security.sessionReauthCode': {
    module: '../templates/email/security',
    export: 'sessionReauthCode',
    sampleArgs: () => ['604381'],
    description: 'Code to confirm signing out of all other devices',
  },
  'security.mobileNumberReauthCode': {
    module: '../templates/email/security',
    export: 'mobileNumberReauthCode',
    sampleArgs: () => ['604381'],
    description: 'Code to confirm adding or changing the mobile number (no password or 2FA)',
  },
  'verification.employmentRequest': {
    module: '../templates/email/employment-verification',
    export: 'employmentVerificationRequest',
    sampleArgs: () => [
      'Priya Verma',
      'Rahul Sharma',
      'Acme Corp',
      'Senior React Developer',
      'Jan 2022 – Mar 2026',
      'https://hireadda.in/verify/emp/confirm?token=abc',
      'https://hireadda.in/verify/emp/deny?token=abc',
    ],
    description: 'Asks a former employer to confirm employment',
  },
  'verification.adminRequestReceived': {
    module: '../templates/email/admin-verification',
    export: 'verificationRequestReceivedEmailTemplate',
    sampleArgs: () => ['GST', 'Priya Verma', 'Employer', ' from Acme Corp'],
    description: 'Internal: a verification request is waiting for admins',
  },
  'verification.adminRequestUpdated': {
    module: '../templates/email/admin-verification',
    export: 'verificationRequestReceivedEmailTemplate',
    sampleArgs: () => [
      'GST',
      'Priya Verma',
      'Employer',
      ' from Acme Corp',
      { requestId: '5f0c6b1e-2d4a-4c1b-9a51-3c2e8f6d7a90', resubmitted: true, reviewHours: 48 },
    ],
    description: 'Internal: a request returned for changes was updated',
  },
  'verification.adminEscalated': {
    module: '../templates/email/admin-verification',
    export: 'verificationRequestReceivedEmailTemplate',
    sampleArgs: () => [
      'GST',
      'Priya Verma',
      'Employer',
      ' from Acme Corp',
      {
        requestId: '5f0c6b1e-2d4a-4c1b-9a51-3c2e8f6d7a90',
        escalation: {
          by: 'Rahul Admin',
          reason: 'The GST certificate looks edited; needs a second look.',
        },
      },
    ],
    description: 'Internal: an admin escalated a verification request (to super-admins)',
  },
  'verification.adminSlaBreached': {
    module: '../templates/email/admin-verification',
    export: 'verificationSlaBreachedEmailTemplate',
    sampleArgs: () => [3],
    description: 'Internal: verification requests passed their review deadline',
  },
  'verification.submitted': {
    module: '../templates/email/verification',
    export: 'verificationSubmittedEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        typeLabel: 'GST',
        link: 'https://hireadda.in/employer/verification',
        reviewHours: 48,
      },
    ],
    description: 'Verification request received — to the requester',
  },
  'verification.approved': {
    module: '../templates/email/verification',
    export: 'verificationDecisionEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        typeLabel: 'GST',
        outcome: 'approved',
        link: 'https://hireadda.in/employer/verification',
        companyBadge: true,
      },
    ],
    description: 'Company verification approved — the Verified badge is on',
  },
  'verification.rejected': {
    module: '../templates/email/verification',
    export: 'verificationDecisionEmail',
    sampleArgs: () => [
      {
        name: 'Rahul',
        typeLabel: 'identity',
        outcome: 'rejected',
        comments: 'The name on the ID does not match the name on your account.',
        link: 'https://hireadda.in/candidate/verification',
        companyBadge: false,
      },
    ],
    description: 'Verification not approved, with the reason',
  },
  'verification.changesRequested': {
    module: '../templates/email/verification',
    export: 'verificationDecisionEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        typeLabel: 'GST',
        outcome: 'changes_requested',
        comments: 'Upload the full GST registration certificate (all pages), not a screenshot.',
        link: 'https://hireadda.in/employer/verification',
        companyBadge: true,
      },
    ],
    description: 'Changes requested — the requester updates and resubmits',
  },
  'verification.revoked': {
    module: '../templates/email/verification',
    export: 'verificationDecisionEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        typeLabel: 'company',
        outcome: 'revoked',
        comments: 'The GSTIN on your company profile changed.',
        link: 'https://hireadda.in/employer/verification',
        companyBadge: true,
      },
    ],
    description: 'Verification revoked — the company badge is off',
  },
  'verification.renewalDue': {
    module: '../templates/email/verification',
    export: 'verificationRenewalEmail',
    sampleArgs: () => [
      {
        name: 'Priya',
        expiresOn: '12 March 2028',
        link: 'https://hireadda.in/employer/verification',
      },
    ],
    description: 'Verified badge runs out in 30 days: renew (every two years)',
  },

  // ── Company claims ──
  'companyClaim.received': {
    module: '../templates/email/company-claim',
    export: 'claimReceivedEmail',
    sampleArgs: () => [
      { name: 'Asha Rao', companyName: 'Acme Technologies', reference: 'CLM-7KQ2M9XA' },
    ],
    description: 'Claim received — receipt to the claimant',
  },
  'companyClaim.infoRequested': {
    module: '../templates/email/company-claim',
    export: 'claimInfoRequestedEmail',
    sampleArgs: () => [
      {
        name: 'Asha Rao',
        companyName: 'Acme Technologies',
        reference: 'CLM-7KQ2M9XA',
        message:
          "Thank you for your claim. The name on the GST certificate doesn't match the company's registered name.\nPlease send the items below.",
        items: [
          {
            type: 'DOCUMENT',
            label: 'GST registration certificate (Form REG-06)',
            hint: 'All pages, as one PDF',
          },
          { type: 'TEXT', label: 'Your role at the company', hint: null },
        ],
        link: `https://hireadda.in/company-claim/info/${'a'.repeat(64)}`,
        expiresAt: new Date('2026-11-06T10:30:00Z'),
      },
    ],
    description: 'More information needed — with the claimant’s one-time link',
  },
  'companyClaim.resubmitted': {
    module: '../templates/email/company-claim',
    export: 'claimResubmittedEmail',
    sampleArgs: () => [
      { name: 'Asha Rao', companyName: 'Acme Technologies', reference: 'CLM-7KQ2M9XA' },
    ],
    description: 'The claimant sent the requested information — receipt',
  },
  'companyClaim.approved': {
    module: '../templates/email/company-claim',
    export: 'claimApprovedEmail',
    sampleArgs: () => [
      {
        name: 'Asha Rao',
        companyName: 'Acme Technologies',
        reference: 'CLM-7KQ2M9XA',
        link: `https://hireadda.in/company-claim/onboard/${'b'.repeat(64)}`,
        expiresAt: new Date('2026-10-30T10:30:00Z'),
        message: null,
        takeover: false,
      },
    ],
    description: 'Claim approved — set up the company account',
  },
  'companyClaim.approvedTakeover': {
    module: '../templates/email/company-claim',
    export: 'claimApprovedEmail',
    sampleArgs: () => [
      {
        name: 'Asha Rao',
        companyName: 'Acme Technologies',
        reference: 'CLM-7KQ2M9XA',
        link: `https://hireadda.in/company-claim/onboard/${'b'.repeat(64)}`,
        expiresAt: new Date('2026-10-30T10:30:00Z'),
        message: 'Welcome aboard — your documents checked out.',
        takeover: true,
      },
    ],
    description: 'Claim approved for a registered company — its account passes to the claimant',
  },
  'companyClaim.rejected': {
    module: '../templates/email/company-claim',
    export: 'claimRejectedEmail',
    sampleArgs: () => [
      {
        name: 'Asha Rao',
        companyName: 'Acme Technologies',
        reference: 'CLM-7KQ2M9XA',
        reason: 'The GSTIN on the certificate belongs to a different company.',
      },
    ],
    description: 'Claim not approved, with the reason',
  },
  'companyClaim.expiredInfo': {
    module: '../templates/email/company-claim',
    export: 'claimExpiredEmail',
    sampleArgs: () => [
      {
        name: 'Asha Rao',
        companyName: 'Acme Technologies',
        reference: 'CLM-7KQ2M9XA',
        stage: 'info',
      },
    ],
    description: 'Claim expired — the requested information never came',
  },
  'companyClaim.expiredOnboarding': {
    module: '../templates/email/company-claim',
    export: 'claimExpiredEmail',
    sampleArgs: () => [
      {
        name: 'Asha Rao',
        companyName: 'Acme Technologies',
        reference: 'CLM-7KQ2M9XA',
        stage: 'onboarding',
      },
    ],
    description: 'Claim expired — the account was not set up in time',
  },
  'companyClaim.cancelled': {
    module: '../templates/email/company-claim',
    export: 'claimCancelledEmail',
    sampleArgs: () => [
      { name: 'Asha Rao', companyName: 'Acme Technologies', reference: 'CLM-7KQ2M9XA' },
    ],
    description: 'Claim closed — another representative completed a claim',
  },
  'companyClaim.otp': {
    module: '../templates/email/company-claim',
    export: 'claimOtpEmail',
    sampleArgs: () => [{ otp: '482915', companyName: 'Acme Technologies', minutes: 10 }],
    description: 'Email code for setting up the claimed company',
  },
  'companyClaim.completed': {
    module: '../templates/email/company-claim',
    export: 'claimCompletedEmail',
    sampleArgs: () => [
      {
        name: 'Asha Rao',
        companyName: 'Acme Technologies',
        dashboardUrl: 'https://hireadda.in/employer',
        companyUrl: 'https://hireadda.in/companies/acme-technologies',
      },
    ],
    description: 'Claim complete — the company account is the claimant’s',
  },
  'companyClaim.accountTakenOver': {
    module: '../templates/email/company-claim',
    export: 'claimAccountTakenOverEmail',
    sampleArgs: () => [
      { name: 'Rahul Sharma', companyName: 'Acme Technologies', reference: 'CLM-7KQ2M9XA' },
    ],
    description: 'To the previous holder: the account passed to the verified representative',
  },
  'companyClaim.adminNew': {
    module: '../templates/email/company-claim',
    export: 'adminClaimEmail',
    sampleArgs: () => [
      {
        companyName: 'Acme Technologies',
        claimantName: 'Asha Rao',
        reference: 'CLM-7KQ2M9XA',
        link: 'https://hireadda.in/super-admin/company-claims/claim-123',
        resubmission: false,
      },
    ],
    description: 'Internal: a new company claim to review',
  },
  'companyClaim.adminResubmitted': {
    module: '../templates/email/company-claim',
    export: 'adminClaimEmail',
    sampleArgs: () => [
      {
        companyName: 'Acme Technologies',
        claimantName: 'Asha Rao',
        reference: 'CLM-7KQ2M9XA',
        link: 'https://hireadda.in/super-admin/company-claims/claim-123',
        resubmission: true,
      },
    ],
    description: 'Internal: a claimant answered an information request',
  },

  // ── Company integrity ──
  'companyIntegrity.joinRequestReceived': {
    module: '../templates/email/company-integrity',
    export: 'joinRequestReceivedEmail',
    sampleArgs: () => [
      {
        name: 'Rahul Sharma',
        companyName: 'Acme Technologies',
        requesterName: 'Asha Rao',
        requesterEmail: 'asha.rao@acme.in',
        message: "I'm the new HR lead for our Pune office.",
        link: 'https://hireadda.in/employer/team/requests?tab=join-requests',
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
      },
    ],
    description: "To a company's owner and admins: someone asked to join their team",
  },
  'companyIntegrity.joinRequestApproved': {
    module: '../templates/email/company-integrity',
    export: 'joinRequestApprovedEmail',
    sampleArgs: () => [
      {
        name: 'Asha Rao',
        companyName: 'Acme Technologies',
        role: 'HIRING_MANAGER',
        note: 'Welcome aboard! Start with the open Sales roles.',
        dashboardUrl: 'https://hireadda.in/employer',
      },
    ],
    description: 'To the requester: the company added them to its team',
  },
  'companyIntegrity.joinRequestDeclined': {
    module: '../templates/email/company-integrity',
    export: 'joinRequestDeclinedEmail',
    sampleArgs: () => [
      {
        name: 'Asha Rao',
        companyName: 'Acme Technologies',
        note: "We don't have anyone by this name in HR.",
        link: 'https://hireadda.in/employer/join-request',
      },
    ],
    description: 'To the requester: the company declined the request to join',
  },
  'companyIntegrity.identityAlert': {
    module: '../templates/email/company-integrity',
    export: 'identityAlertEmail',
    sampleArgs: () => [
      {
        name: 'Rahul Sharma',
        companyName: 'Acme Technologies',
        otherName: 'Acme Technologies Pvt Ltd',
        matchedOn: 'the same name',
        createdAt: new Date(),
        link: 'https://hireadda.in/employer/verification?alert=case-123',
        reference: 'INT-7KQ2M9XA',
      },
    ],
    description: "To a verified company's owner: a new account looks like their company",
  },
  'companyIntegrity.underReview': {
    module: '../templates/email/company-integrity',
    export: 'companyUnderReviewEmail',
    sampleArgs: () => [
      {
        name: 'Vikram Mehta',
        companyName: 'Acme Technologies',
        verifyUrl: 'https://hireadda.in/employer/verification',
        reason: 'Its name is like that of a company already verified on Hire Adda.',
        pausedJobs: 2,
        hidden: true,
      },
    ],
    description:
      'Held for review (a verified, unclaimed or protected look-alike): page hidden, open jobs paused',
  },
  'webhooks.switchedOff': {
    module: '../templates/email/webhooks',
    export: 'webhookSwitchedOffEmail',
    sampleArgs: () => [
      {
        name: 'Vikram Mehta',
        companyName: 'Acme Technologies',
        url: 'https://hooks.acme.in/hireadda',
        kind: 'FAILURES',
        failures: 25,
        lastError: 'HTTP 503',
        settingsUrl: 'https://hireadda.in/employer/settings?tab=webhooks',
      },
    ],
    description:
      "To a company's owner and Integrations members: a webhook URL failed too often and was switched off",
  },
  'webhooks.switchedOffByStaff': {
    module: '../templates/email/webhooks',
    export: 'webhookSwitchedOffEmail',
    sampleArgs: () => [
      {
        name: 'Vikram Mehta',
        companyName: 'Acme Technologies',
        url: 'https://hooks.acme.in/hireadda',
        kind: 'STAFF',
        staffReason: 'It sent thousands of requests a minute to a site that is not yours.',
        settingsUrl: 'https://hireadda.in/employer/settings?tab=webhooks',
      },
    ],
    description:
      "To a company's owner and Integrations members: our team switched a webhook URL off",
  },
  'webhooks.apiKeyCreated': {
    module: '../templates/email/webhooks',
    export: 'apiKeyCreatedEmail',
    sampleArgs: () => [
      {
        name: 'Vikram Mehta',
        companyName: 'Acme Technologies',
        keyName: 'ATS sync',
        prefix: 'ha_live_Xk3q',
        createdByName: 'Rahul Verma',
        scopes: ['jobs:read', 'applications:read'],
        settingsUrl: 'https://hireadda.in/employer/settings?tab=webhooks',
      },
    ],
    description:
      "To a company's owner and Integrations members: a new API key was made (security notice)",
  },
  'webhooks.heldBack': {
    module: '../templates/email/webhooks',
    export: 'integrationHeldBackEmail',
    sampleArgs: () => [
      {
        name: 'Vikram Mehta',
        companyName: 'Acme Technologies',
        kind: 'WEBHOOK',
        label: 'https://hooks.acme.in/hireadda',
        problem: 'Rahul Verma, who set this URL up, is no longer on the team',
        settingsUrl: 'https://hireadda.in/employer/settings?tab=webhooks',
      },
    ],
    description:
      "To a company's owner and Integrations members: a webhook URL holds events back because the person who set it up left or lost access",
  },
  'webhooks.apiKeyHeldBack': {
    module: '../templates/email/webhooks',
    export: 'integrationHeldBackEmail',
    sampleArgs: () => [
      {
        name: 'Vikram Mehta',
        companyName: 'Acme Technologies',
        kind: 'API_KEY',
        label: 'ATS sync',
        problem: 'Rahul Verma, who made this key, doesn’t have "See applicants"',
        settingsUrl: 'https://hireadda.in/employer/settings?tab=webhooks',
      },
    ],
    description:
      "To a company's owner and Integrations members: an API key's requests are refused because the person who made it left or lost access",
  },
  'companyIntegrity.restricted': {
    module: '../templates/email/company-integrity',
    export: 'companyRestrictedEmail',
    sampleArgs: () => [
      {
        name: 'Vikram Mehta',
        companyName: 'Acme Technologies',
        reason:
          'This profile presents itself as Acme Technologies, which is already verified on Hire Adda, and its owner told us it is not theirs.',
        reference: 'INT-7KQ2M9XA',
        pausedJobs: 3,
        supportUrl: 'https://hireadda.in/employer/help',
      },
    ],
    description: 'Restricted by a reviewer: hidden, jobs paused, nothing new goes live',
  },
  'companyIntegrity.restrictionLifted': {
    module: '../templates/email/company-integrity',
    export: 'companyRestrictionLiftedEmail',
    sampleArgs: () => [
      {
        name: 'Vikram Mehta',
        companyName: 'Acme Technologies',
        reopenedJobs: 2,
        dashboardUrl: 'https://hireadda.in/employer',
      },
    ],
    description: 'The restriction was lifted; paused jobs are live again',
  },
  'companyIntegrity.holdCleared': {
    module: '../templates/email/company-integrity',
    export: 'companyHoldClearedEmail',
    sampleArgs: () => [
      {
        name: 'Vikram Mehta',
        companyName: 'Acme Technologies',
        dashboardUrl: 'https://hireadda.in/employer/jobs/new',
        reopenedJobs: 2,
      },
    ],
    description: 'A reviewer cleared the identity hold; paused jobs are live again',
  },
  'companyIntegrity.adminCase': {
    module: '../templates/email/company-integrity',
    export: 'integrityCaseAdminEmail',
    sampleArgs: () => [
      {
        reference: 'INT-7KQ2M9XA',
        severity: 'HIGH',
        title: 'Possible impersonation of Acme Technologies',
        summary:
          'Acme Technologies Pvt Ltd registered with the same name as Acme Technologies (verified). The owner confirmed it is a different business, so it is held for review.',
        link: 'https://hireadda.in/super-admin/company-integrity/case-123',
      },
    ],
    description: 'Internal: a company integrity case needs a reviewer',
  },
  'companyIntegrity.reportReceived': {
    module: '../templates/email/company-integrity',
    export: 'companyReportReceivedEmail',
    sampleArgs: () => [
      { name: 'Neha Gupta', companyName: 'Acme Technologies', reference: 'INT-7KQ2M9XA' },
    ],
    description: 'Receipt to someone who reported a company',
  },

  // ── External jobs ──
  'externalJobs.optOutConfirm': {
    module: '../templates/email/external-jobs',
    export: 'optOutRequestConfirmEmail',
    sampleArgs: () => [
      {
        kind: 'OPT_OUT',
        companyName: 'Acme Technologies',
        link: 'https://hireadda.in/employers/opt-out/confirm/abc123',
        days: 7,
      },
    ],
    description: 'Confirm an opt-out request made on the /bot form',
  },
  'externalJobs.takedownConfirm': {
    module: '../templates/email/external-jobs',
    export: 'optOutRequestConfirmEmail',
    sampleArgs: () => [
      {
        kind: 'TAKEDOWN',
        companyName: 'Acme Technologies',
        link: 'https://hireadda.in/employers/opt-out/confirm/abc123',
        days: 7,
      },
    ],
    description: 'Confirm a takedown request made on the /bot form',
  },
  'externalJobs.reportReply': {
    module: '../templates/email/external-jobs',
    export: 'jobReportReplyEmail',
    sampleArgs: () => [
      {
        name: 'Rahul',
        jobTitle: 'Senior React Developer',
        message:
          'Thank you for your report.\nWe checked the listing and removed it: the role had already been filled.',
      },
    ],
    description: 'A super-admin’s reply to someone who reported a job',
  },
  'externalJobs.atsConnectApproved': {
    module: '../templates/email/external-jobs',
    export: 'atsConnectApprovedEmail',
    sampleArgs: () => [
      {
        recipientName: 'Rahul',
        companyName: 'Acme Technologies',
        atsLabel: 'Lever',
        board: 'acme',
        connectionsUrl: 'https://hireadda.in/employer/ats-connections',
      },
    ],
    description:
      'Connect your ATS: the board was connected (by a reviewer, or found on the company’s own website)',
  },
  'externalJobs.atsConnectDeclined': {
    module: '../templates/email/external-jobs',
    export: 'atsConnectDeclinedEmail',
    sampleArgs: () => [
      {
        recipientName: 'Rahul',
        companyName: 'Acme Technologies',
        atsLabel: 'Lever',
        board: 'acme',
        note: 'This board belongs to Acme Corporation (acme.com). Your team’s verified emails are on acme-tech.in.',
        connectionsUrl: 'https://hireadda.in/employer/ats-connections',
      },
    ],
    description: 'Connect your ATS: a reviewer declined the connection, with the reason',
  },
  'externalJobs.atsDisconnectedByStaff': {
    module: '../templates/email/external-jobs',
    export: 'atsDisconnectedByStaffEmail',
    sampleArgs: () => [
      {
        recipientName: 'Rahul',
        companyName: 'Acme Technologies',
        atsLabel: 'Lever',
        board: 'acme',
        reason: 'The board belongs to another company with the same name.',
        closed: 12,
        connectionsUrl: 'https://hireadda.in/employer/ats-connections',
      },
    ],
    description: 'Connect your ATS: Hire Adda’s team disconnected the connection, with the reason',
  },
  'externalJobs.changeDigest': {
    module: '../templates/email/external-jobs',
    export: 'externalJobsChangeDigestEmail',
    sampleArgs: () => [
      {
        total: 42,
        routes: [
          {
            name: 'R1 · Public ATS boards',
            sources: [
              {
                name: 'Greenhouse',
                count: 30,
                summary: '18 titles, 9 salaries, 3 closures',
                examples: ['Senior React Developer', 'Data Analyst'],
              },
              {
                name: 'Lever',
                count: 8,
                summary: '8 locations',
                examples: ['Product Designer'],
              },
            ],
          },
          {
            name: 'R3 · Government notices',
            sources: [
              {
                name: 'UPSC',
                count: 4,
                summary: '4 deadlines',
                examples: ['Assistant Engineer (Civil)'],
              },
            ],
          },
        ],
        link: 'https://hireadda.in/super-admin/external-jobs/changes',
      },
    ],
    description: 'Internal: daily digest of automatic changes to external jobs',
  },
  'externalJobs.weeklyReport': {
    module: '../templates/email/external-jobs',
    export: 'externalJobsWeeklyReportEmail',
    sampleArgs: () => [
      {
        from: '2026-10-12',
        to: '2026-10-18',
        rows: [
          {
            label: 'Live external jobs (end of week)',
            current: '12,480',
            previous: '11,902',
            change: '+5%',
          },
          { label: 'Jobs added', current: '2,310', previous: '2,004', change: '+15%' },
          { label: 'Apply clicks', current: '1,842', previous: '1,610', change: '+14%' },
          { label: 'Failed runs', current: '3', previous: '5', change: '-40%' },
        ],
        facts: [
          'External share of live jobs: 64%',
          'Engine uptime: 99.6%',
          'Dead-link rate: 1.2% (target under 3%)',
        ],
        link: 'https://hireadda.in/super-admin/external-jobs/analytics?from=2026-10-12&to=2026-10-18',
      },
    ],
    description: 'Internal: weekly external jobs report',
  },

  // ── Onboarding drip (days 1, 3 and 7) ──
  'onboardingDrip.candidateDay1': {
    module: '../templates/email/onboarding-drip',
    export: 'onboardingDripEmail',
    sampleArgs: () => [{ role: 'CANDIDATE', step: 'day1', name: 'Rahul' }],
    description: 'Candidate, day 1: complete your profile',
  },
  'onboardingDrip.candidateDay3': {
    module: '../templates/email/onboarding-drip',
    export: 'onboardingDripEmail',
    sampleArgs: () => [{ role: 'CANDIDATE', step: 'day3', name: 'Rahul' }],
    description: 'Candidate, day 3: browse jobs matching your skills',
  },
  'onboardingDrip.candidateDay7': {
    module: '../templates/email/onboarding-drip',
    export: 'onboardingDripEmail',
    sampleArgs: () => [{ role: 'CANDIDATE', step: 'day7', name: 'Rahul' }],
    description: 'Candidate, day 7: get noticed by employers',
  },
  'onboardingDrip.employerDay1': {
    module: '../templates/email/onboarding-drip',
    export: 'onboardingDripEmail',
    sampleArgs: () => [{ role: 'EMPLOYER', step: 'day1', name: 'Priya' }],
    description: 'Employer, day 1: post your first job',
  },
  'onboardingDrip.employerDay3': {
    module: '../templates/email/onboarding-drip',
    export: 'onboardingDripEmail',
    sampleArgs: () => [{ role: 'EMPLOYER', step: 'day3', name: 'Priya' }],
    description: 'Employer, day 3: complete your company profile',
  },
  'onboardingDrip.employerDay7': {
    module: '../templates/email/onboarding-drip',
    export: 'onboardingDripEmail',
    sampleArgs: () => [{ role: 'EMPLOYER', step: 'day7', name: 'Priya' }],
    description: 'Employer, day 7: candidate matching',
  },
  'onboardingDrip.vendorConnectDay1': {
    module: '../templates/email/onboarding-drip',
    export: 'onboardingDripEmail',
    sampleArgs: () => [{ role: 'VENDOR_CONNECT', step: 'day1', name: 'Priya' }],
    description: 'Vendor Connect, day 1: set up your vendor profile',
  },
  'onboardingDrip.vendorConnectDay3': {
    module: '../templates/email/onboarding-drip',
    export: 'onboardingDripEmail',
    sampleArgs: () => [{ role: 'VENDOR_CONNECT', step: 'day3', name: 'Priya' }],
    description: 'Vendor Connect, day 3: browse the hiring job board',
  },
  'onboardingDrip.vendorConnectDay7': {
    module: '../templates/email/onboarding-drip',
    export: 'onboardingDripEmail',
    sampleArgs: () => [{ role: 'VENDOR_CONNECT', step: 'day7', name: 'Priya' }],
    description: 'Vendor Connect, day 7: win more clients',
  },

  // ── Requests to connect with an anonymous candidate (STAGE-FEATURES EP4) ──
  'connect.request': {
    module: '../templates/email/connect-request',
    export: 'connectRequestEmail',
    sampleArgs: () => [
      {
        candidateName: 'Priya',
        companyName: 'Acme Analytics Pvt Ltd',
        jobTitle: 'Senior Data Analyst',
        message: 'We liked your retail analytics work and would love to talk about our new team.',
        requestsUrl: 'https://hireadda.in/candidate/connect-requests',
      },
    ],
    description: 'An employer asked to connect with an anonymous candidate',
  },
  'connect.accepted': {
    module: '../templates/email/connect-request',
    export: 'connectAnsweredEmail',
    sampleArgs: () => [
      {
        recipientName: 'Rahul',
        candidateName: 'Priya Sharma',
        accepted: true,
        unlocked: true,
        profileUrl: 'https://hireadda.in/employer/candidates/00000000-0000-0000-0000-000000000000',
      },
    ],
    description: 'An anonymous candidate accepted the employer’s request to connect',
  },
  'connect.declined': {
    module: '../templates/email/connect-request',
    export: 'connectAnsweredEmail',
    sampleArgs: () => [
      {
        recipientName: 'Rahul',
        candidateName: 'Senior Data Analyst · 6 years · Retail · Pune',
        accepted: false,
        unlocked: false,
        profileUrl: 'https://hireadda.in/employer/candidates/00000000-0000-0000-0000-000000000000',
      },
    ],
    description: 'An anonymous candidate declined the employer’s request to connect',
  },
  // ── Vendor Connect (employer side) ──
  'vendor.leadResponse': {
    module: '../templates/email/vendor',
    export: 'vendorLeadResponseEmail',
    sampleArgs: () => [
      {
        vendorName: 'TalentBridge Staffing',
        verb: 'accepted',
        jobTitle: 'Senior React Developer',
        responseText:
          'Happy to help — we have three shortlisted candidates ready to share this week.',
        requestsUrl: 'https://hireadda.in/employer/vendor/requests',
      },
    ],
    description: 'A recruitment partner answered the employer’s hiring request',
  },
  'vendor.contactRevealed': {
    module: '../templates/email/vendor',
    export: 'vendorContactRevealedEmail',
    sampleArgs: () => [
      {
        vendorName: 'TalentBridge Staffing',
        jobTitle: 'Senior React Developer',
        vendorUrl: 'https://hireadda.in/vendors/talentbridge-staffing',
        marketplaceUrl:
          'https://hireadda.in/employer/profile?section=contact&focus=vendor-marketplace',
        settingsUrl: 'https://hireadda.in/employer/settings?tab=notifications',
      },
    ],
    description: 'A recruitment partner connected with the employer (unlocked its contact details)',
  },
  'vendor.hireFollowUp': {
    module: '../templates/email/vendor',
    export: 'vendorHireFollowUpEmail',
    sampleArgs: () => [
      {
        recipientName: 'Rahul',
        vendorName: 'TalentBridge Staffing',
        jobTitle: 'Senior React Developer',
        requestsUrl: 'https://hireadda.in/employer/vendor/requests?tab=ACCEPTED',
      },
    ],
    description:
      'A month after a recruitment partner accepted the employer’s request: did they hire through them?',
  },
  'vendor.placement': {
    module: '../templates/email/vendor',
    export: 'vendorPlacementEmail',
    sampleArgs: () => [
      {
        recipientName: 'Priya',
        employerName: 'Acme Corp',
        jobTitle: 'Senior React Developer',
        leadsUrl: 'https://hireadda.in/employer/vendor/leads',
        profileUrl: 'https://hireadda.in/vendors/talentbridge-staffing',
      },
    ],
    description: 'To a recruitment partner: an employer recorded a hire through them',
  },

  // ── Operations ──
  'notice.platformNotice': {
    module: '../templates/email/notice',
    export: 'platformNoticeEmail',
    sampleArgs: () => [
      {
        name: 'Rahul',
        title: 'Scheduled maintenance on Sunday',
        message:
          'Hire Adda will be unavailable on Sunday, 16 Nov, from 2:00 am to 3:00 am IST while we upgrade our servers.\nYour data and applications are safe.',
        type: 'WARNING',
      },
    ],
    description: "A message staff sent from User Management's bulk Notify",
  },
};

/**
 * GET /api/v1/admin/email-templates
 */
export const listTemplates = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const templates = Object.entries(TEMPLATE_REGISTRY).map(([key, config]) => ({
      key,
      description: config.description,
    }));
    res.status(200).json({ status: 'success', data: templates });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/admin/email-templates/preview
 */
export const previewTemplate = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { templateName } = req.body;
    const config = TEMPLATE_REGISTRY[templateName];

    if (!config) {
      res.status(404).json({
        status: 'error',
        message: `Template '${templateName}' not found`,
      });
      return;
    }

    const mod = await import(config.module);
    const templateFn = mod[config.export];

    if (!templateFn || typeof templateFn !== 'function') {
      res.status(404).json({
        status: 'error',
        message: `Template function '${config.export}' not found in module`,
      });
      return;
    }

    const args = config.sampleArgs();
    const result = templateFn(...args);

    res.status(200).json({
      status: 'success',
      data: {
        subject: result.subject,
        html: result.html,
        text: result.text,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/admin/email-templates/test
 */
export const sendTestEmail = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { templateName, toEmail } = req.body;
    const config = TEMPLATE_REGISTRY[templateName];

    if (!config) {
      res.status(404).json({
        status: 'error',
        message: `Template '${templateName}' not found`,
      });
      return;
    }

    const mod = await import(config.module);
    const templateFn = mod[config.export];
    const args = config.sampleArgs();
    const result = templateFn(...args);

    const { emailQueue } = await import('../jobs/email.queue');
    await emailQueue.add('send-test-email', {
      to: toEmail,
      subject: `[TEST] ${result.subject}`,
      html: result.html,
      text: result.text,
    });

    res.status(200).json({
      status: 'success',
      message: `Test email queued for ${toEmail}`,
    });
  } catch (error) {
    next(error);
  }
};
