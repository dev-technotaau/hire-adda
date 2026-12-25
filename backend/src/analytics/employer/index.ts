/** An employer's Analytics page: GET /employers/analytics. */
import type { Report } from '../run';
import { APPLICANTS } from './applicants';
import { COMPANY } from './company';
import type { EmployerReportContext } from './context';
import { DATABASE } from './database';
import { JOBS } from './jobs';
import { OVERVIEW } from './overview';
import { SERVICES } from './services';
import { TEAM } from './team';

export { employerReportContext } from './context';

/** Each tab for those whose role includes the page it is about (config/team-permissions.ts) */
export const EMPLOYER_REPORT: Report<EmployerReportContext> = {
  name: 'employer',
  lane: 'members',
  tabs: [
    { key: 'overview', label: 'Overview', parts: OVERVIEW },
    { key: 'jobs', label: 'Jobs', can: (c) => c.may('jobs.view'), parts: JOBS },
    {
      key: 'applicants',
      label: 'Applicants',
      can: (c) => c.may('applications.view'),
      parts: APPLICANTS,
    },
    {
      key: 'database',
      label: 'CV database',
      can: (c) => c.may('candidates.search'),
      parts: DATABASE,
    },
    { key: 'company', label: 'Company page', parts: COMPANY },
    {
      key: 'team',
      label: 'Team and plan',
      can: (c) => c.may('team.view') || c.may('billing.view'),
      parts: TEAM,
    },
    {
      key: 'services',
      label: 'Services',
      can: (c) =>
        c.may('services.manage') || c.may('vendors.manage') || c.may('integrations.manage'),
      parts: SERVICES,
    },
  ],
};
