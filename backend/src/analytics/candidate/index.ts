/** A candidate's Analytics page: GET /candidates/me/analytics. */
import type { Report } from '../run';
import { ACTIVITY } from './activity';
import { APPLICATIONS } from './applications';
import type { CandidateContext } from './context';
import { MARKET } from './market';
import { OVERVIEW } from './overview';
import { VISIBILITY } from './visibility';

export { candidateContext } from './context';

export const CANDIDATE_REPORT: Report<CandidateContext> = {
  name: 'candidate',
  lane: 'members',
  tabs: [
    { key: 'overview', label: 'Overview', parts: OVERVIEW },
    { key: 'applications', label: 'Applications', parts: APPLICATIONS },
    { key: 'visibility', label: 'Who sees you', parts: VISIBILITY },
    { key: 'market', label: 'Your market', parts: MARKET },
    { key: 'activity', label: 'Your activity', parts: ACTIVITY },
  ],
};
