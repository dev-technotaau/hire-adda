import { Role } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { jobService } from '../job.service';
import { sanitiseJobForCandidate } from '../public-sanitiser';
import { verifiedAccountFor } from './account';
import {
  APPLICATIONS_SHOWN,
  applicationScreen,
  applicationStatusDesign,
  applicationsScreen,
  type ApplicationsState,
  type StatusApplication,
} from './application-status.design';
import { closeForm, field, type FlowDataSource, type FlowSourceContext } from './types';

/**
 * Application status: a candidate checks their applications from WhatsApp.
 *
 * Only for an account that has verified this WhatsApp number (account.ts): the
 * form is sent to a number, and an unverified link would show one person's
 * applications to whoever owns the number they typed. The list is the
 * candidate's own (jobService.getAppliedJobs), so confidential employers stay
 * masked exactly as on the site, and a picked application is re-checked against
 * the candidate on every request: the id comes from the phone and is never
 * trusted on its own.
 */

async function stateFor(ctx: FlowSourceContext): Promise<{
  state: ApplicationsState;
  candidateProfileId: string | null;
}> {
  const account = await verifiedAccountFor(ctx.contactId);
  if (!account) return { state: { kind: 'no_account' }, candidateProfileId: null };
  if (account.role !== Role.CANDIDATE || !account.candidateProfileId) {
    return { state: { kind: 'not_candidate' }, candidateProfileId: null };
  }
  const page = await jobService.getAppliedJobs(account.id, 1, APPLICATIONS_SHOWN);
  const items = (page.items ?? []) as unknown as StatusApplication[];
  return {
    state:
      items.length === 0
        ? { kind: 'none', firstName: account.firstName }
        : { kind: 'list', firstName: account.firstName, items, total: page.total ?? items.length },
    candidateProfileId: account.candidateProfileId,
  };
}

export const applicationStatus: FlowDataSource = {
  key: 'application_status',
  label: 'Application status',
  description:
    'Candidates see their applications and the stage each is at. Only for accounts that verified this WhatsApp number.',
  defaultName: 'My applications',
  categories: ['CUSTOMER_SUPPORT'],
  flowJson: applicationStatusDesign,
  answerFields: {
    application_id: { label: 'Application', lookup: 'application' },
    // Set when the form closed itself (closeForm below)
    outcome: {
      label: 'Outcome',
      values: { nothing_to_show: 'Closed: no verified account, or no applications to show' },
    },
  },

  async init(ctx) {
    return applicationsScreen((await stateFor(ctx)).state);
  },

  async exchange(ctx, screen, data) {
    if (screen !== 'APPLICATIONS') {
      logger.warn(
        `Application status: data exchange from unknown screen "${screen}" (flow ${ctx.flow.id})`
      );
      return applicationsScreen((await stateFor(ctx)).state);
    }
    const { state, candidateProfileId } = await stateFor(ctx);
    // Nothing to pick (no account, an employer, no applications): Continue closes
    if (state.kind !== 'list' || !candidateProfileId) {
      return closeForm(ctx, { outcome: 'nothing_to_show' });
    }

    const applicationId = field(data, 'application_id');
    if (!applicationId || applicationId === 'none') {
      return applicationsScreen(state, 'Pick an application first.');
    }
    const row = await prisma.jobApplication.findFirst({
      where: { id: applicationId, candidateId: candidateProfileId },
      include: { job: { include: { company: { select: { companyName: true } } } } },
    });
    if (!row) return applicationsScreen(state, 'That application is no longer on your account.');
    return applicationScreen({
      ...row,
      job: sanitiseJobForCandidate(row.job),
    } as unknown as StatusApplication);
  },
};
