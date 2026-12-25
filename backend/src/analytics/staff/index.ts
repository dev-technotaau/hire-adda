/** The staff's Analytics page, for super admins and admins alike: GET /admin/analytics. */
import type { Report } from '../run';
import { AGENTS } from './agents';
import { CANDIDATES } from './candidates';
import { COMMUNITY } from './community';
import type { StaffContext } from './context';
import { EMPLOYERS } from './employers';
import { ENGINE } from './engine';
import { FEATURES_TAB } from './features';
import { HIRING } from './hiring';
import { JOBS } from './jobs';
import { MESSAGES } from './messages';
import { MONEY } from './money';
import { OVERVIEW } from './overview';
import { SEARCH } from './search';
import { canServices, SERVICES } from './services';
import { canSupport, SUPPORT } from './support';
import { VISITORS } from './visitors';

export { staffContext } from './context';

/** Each tab, and each part of it, for those who may open the page it is about (config/permissions.ts) */
export const STAFF_REPORT: Report<StaffContext> = {
  name: 'staff',
  lane: 'staff',
  tabs: [
    { key: 'overview', label: 'Overview', parts: OVERVIEW },
    {
      key: 'visitors',
      label: 'Visitors',
      can: (c) => c.can('analytics.conversions'),
      parts: VISITORS,
    },
    {
      key: 'candidates',
      label: 'Candidates',
      can: (c) => c.can('analytics.users'),
      parts: CANDIDATES,
    },
    {
      key: 'employers',
      label: 'Employers',
      can: (c) => c.can('analytics.users'),
      parts: EMPLOYERS,
    },
    { key: 'jobs', label: 'Jobs', can: (c) => c.can('analytics.jobs'), parts: JOBS },
    {
      key: 'hiring',
      label: 'Applications',
      can: (c) => c.can('analytics.applications'),
      parts: HIRING,
    },
    { key: 'search', label: 'Search', can: (c) => c.can('analytics.search'), parts: SEARCH },
    {
      key: 'features',
      label: 'Features',
      can: (c) => c.can('analytics.overview'),
      parts: FEATURES_TAB,
    },
    {
      key: 'messages',
      label: 'Messages',
      can: (c) => c.can('analytics.overview'),
      parts: MESSAGES,
    },
    {
      key: 'community',
      label: 'Community',
      can: (c) => c.can('community.insights.view'),
      parts: COMMUNITY,
    },
    { key: 'services', label: 'Hiring services', can: canServices, parts: SERVICES },
    { key: 'support', label: 'Support and checks', can: canSupport, parts: SUPPORT },
    { key: 'money', label: 'Money', can: (c) => c.can('billing.dashboard'), parts: MONEY },
    { key: 'agents', label: 'AI agents', can: (c) => c.can('analytics.agents'), parts: AGENTS },
    {
      key: 'engine',
      label: 'Collected jobs',
      can: (c) => c.can('external_jobs.overview.view'),
      parts: ENGINE,
    },
  ],
};
