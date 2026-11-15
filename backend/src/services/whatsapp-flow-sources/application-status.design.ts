import { clip, filled, shortDate } from './format';
import type { FlowOption, FlowScreenReply } from './types';

/**
 * Application status: the form's design and its screen builders (pure).
 *
 * APPLICATIONS  the candidate's recent applications, one picked. ONE entry
 *               screen for every case (no account, no applications, a list):
 *               the routing model wants a single way in, so the cases differ
 *               in data, not in screens, and "Continue" with nothing to show
 *               closes the form from the endpoint.
 * APPLICATION   where that application stands (terminal).
 *
 * Stages are the ones candidates already see on the site (frontend
 * APPLICATION_STATUS_LABELS). Hire Adda offers no interview step, so an
 * old INTERVIEW_SCHEDULED row reads as plainly in progress, never "interview".
 */

/** Applications listed: RadioButtonsGroup's limit. */
export const APPLICATIONS_SHOWN = 20;

export const STATUS_TEXT: Record<string, { label: string; text: string }> = {
  APPLIED: {
    label: 'Applied',
    text: "Your application has been sent. The employer hasn't opened it yet.",
  },
  VIEWED: { label: 'Viewed', text: 'The employer has looked at your application.' },
  SHORTLISTED: {
    label: 'Shortlisted',
    text: "You're on the employer's shortlist. They may get in touch with you.",
  },
  SELECTED: {
    label: 'Selected',
    text: "The employer has selected you. They'll be in touch about what comes next.",
  },
  INTERVIEW_SCHEDULED: {
    label: 'In progress',
    text: 'The employer is moving your application forward.',
  },
  OFFERED: {
    label: 'Offered',
    text: 'The employer has made you an offer. Check your email and your Hire Adda account.',
  },
  HIRED: { label: 'Hired', text: "You've been hired. Congratulations!" },
  REJECTED: {
    label: 'Rejected',
    text: 'The employer has decided not to go ahead this time. Keep going: new jobs are added every day.',
  },
  WITHDRAWN: { label: 'Withdrawn', text: 'You withdrew this application.' },
};

function statusOf(status: string): { label: string; text: string } {
  return (
    STATUS_TEXT[status] ?? { label: 'In progress', text: 'Your application is with the employer.' }
  );
}

const OPTION_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      id: { type: 'string' },
      title: { type: 'string' },
      description: { type: 'string' },
    },
  },
};

export function applicationStatusDesign(): Record<string, unknown> {
  return {
    version: '7.0',
    data_api_version: '3.0',
    routing_model: { APPLICATIONS: ['APPLICATION'], APPLICATION: [] },
    screens: [
      {
        id: 'APPLICATIONS',
        title: 'Your applications',
        data: {
          intro: {
            type: 'string',
            __example__:
              'Your 3 most recent applications on Hire Adda. Pick one to see where it stands.',
          },
          has_applications: { type: 'boolean', __example__: true },
          applications: {
            ...OPTION_SCHEMA,
            __example__: [
              {
                id: 'app-1',
                title: 'Delivery driver',
                description: 'Acme Logistics · Shortlisted',
              },
            ],
          },
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            { type: 'TextBody', text: '${data.intro}' },
            {
              type: 'RadioButtonsGroup',
              name: 'application',
              label: 'Pick an application',
              'data-source': '${data.applications}',
              required: false,
              visible: '${data.has_applications}',
            },
            {
              type: 'Footer',
              label: 'Continue',
              'on-click-action': {
                name: 'data_exchange',
                payload: { application_id: '${form.application}' },
              },
            },
          ],
        },
      },
      {
        id: 'APPLICATION',
        title: 'Application status',
        terminal: true,
        data: {
          application_id: { type: 'string', __example__: 'app-1' },
          heading: { type: 'string', __example__: 'Delivery driver' },
          company: { type: 'string', __example__: 'Acme Logistics' },
          status: { type: 'string', __example__: 'Status: Shortlisted' },
          explanation: {
            type: 'string',
            __example__: "You're on the employer's shortlist. They may get in touch with you.",
          },
          dates: { type: 'string', __example__: 'Applied 3 Nov 2026 · Last update 10 Nov 2026' },
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            { type: 'TextHeading', text: '${data.heading}' },
            { type: 'TextSubheading', text: '${data.company}' },
            { type: 'TextBody', text: '${data.status}' },
            { type: 'TextBody', text: '${data.explanation}' },
            { type: 'TextCaption', text: '${data.dates}' },
            {
              type: 'Footer',
              label: 'Done',
              'on-click-action': {
                name: 'complete',
                payload: { application_id: '${data.application_id}' },
              },
            },
          ],
        },
      },
    ],
  };
}

/** An application as the candidate's own lists carry it (job sanitised for candidates). */
export interface StatusApplication {
  id: string;
  status: string;
  appliedAt: Date | string;
  updatedAt?: Date | string | null;
  job?: {
    title?: string | null;
    companyName?: string | null;
    company?: { companyName?: string | null } | null;
  } | null;
}

function employerOf(app: StatusApplication): string | null {
  return app.job?.companyName || app.job?.company?.companyName || null;
}

export type ApplicationsState =
  | { kind: 'no_account' }
  | { kind: 'not_candidate' }
  | { kind: 'none'; firstName: string | null }
  | { kind: 'list'; firstName: string | null; items: StatusApplication[]; total: number };

/** A RadioButtonsGroup must have an option even while hidden. */
const PLACEHOLDER: FlowOption = { id: 'none', title: 'No applications' };

/** APPLICATIONS for whichever case this person is. */
export function applicationsScreen(
  state: ApplicationsState,
  errorMessage?: string
): FlowScreenReply {
  const hi = (name: string | null) => (name ? `Hi ${clip(name, 40)}! ` : '');
  let intro: string;
  let options: FlowOption[] = [PLACEHOLDER];
  let has = false;
  switch (state.kind) {
    case 'no_account':
      intro =
        "We couldn't find a Hire Adda account with this WhatsApp number verified. " +
        'Sign in at hireadda.in, verify this number under your account settings, then open this form again.';
      break;
    case 'not_candidate':
      intro =
        'This WhatsApp number belongs to an employer account. ' +
        'Application status is for candidates; employers can see their applicants on hireadda.in.';
      break;
    case 'none':
      intro = `${hi(state.firstName)}You haven't applied to any jobs on Hire Adda yet.`;
      break;
    case 'list': {
      has = state.items.length > 0;
      const shown = state.items.slice(0, APPLICATIONS_SHOWN);
      options = has
        ? shown.map((app) => ({
            id: app.id,
            title: filled(clip(app.job?.title, 30), 'Job application'),
            description: clip(
              [
                employerOf(app),
                statusOf(app.status).label,
                `Applied ${shortDate(app.appliedAt) ?? ''}`.trim(),
              ]
                .filter(Boolean)
                .join(' · '),
              300
            ),
          }))
        : [PLACEHOLDER];
      intro =
        state.total > shown.length
          ? `${hi(state.firstName)}Your ${shown.length} most recent applications (of ${state.total}). Pick one to see where it stands.`
          : shown.length === 1
            ? `${hi(state.firstName)}Your application on Hire Adda. Pick it to see where it stands.`
            : `${hi(state.firstName)}Your ${shown.length} applications on Hire Adda. Pick one to see where it stands.`;
      if (!has) intro = `${hi(state.firstName)}You haven't applied to any jobs on Hire Adda yet.`;
      break;
    }
  }
  return {
    screen: 'APPLICATIONS',
    data: {
      intro,
      has_applications: has,
      applications: options,
      ...(errorMessage ? { error_message: errorMessage } : {}),
    },
  };
}

/** APPLICATION: one application's stage, in words. */
export function applicationScreen(app: StatusApplication): FlowScreenReply {
  const status = statusOf(app.status);
  const applied = shortDate(app.appliedAt);
  const updated = shortDate(app.updatedAt ?? null);
  const dates = [
    applied ? `Applied ${applied}` : null,
    updated && updated !== applied ? `Last update ${updated}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    screen: 'APPLICATION',
    data: {
      application_id: app.id,
      heading: filled(clip(app.job?.title, 80), 'Your application'),
      company: filled(clip(employerOf(app), 80), 'Employer on Hire Adda'),
      status: `Status: ${status.label}`,
      explanation: status.text,
      dates: filled(dates, 'Dates are on your Hire Adda account.'),
    },
  };
}
