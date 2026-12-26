/**
 * Careers-site boards that read jobs another way (19 Nov 2026): a board read
 * from a platform's whole list (Keka, Freshteam, Zoho Recruit) closes its jobs
 * by absence, so a check never needs markup on their pages (Keka's are a script
 * app); a board read from page content has its jobs checked by that content.
 */
const findLink = jest.fn();
const findSource = jest.fn();
const linkUpdate = jest.fn();
const request = jest.fn();
const queueAdd = jest.fn().mockResolvedValue({});
const budget = { taken: 0 };

jest.mock('../../../config/prisma', () => ({
  prisma: {
    externalJobLink: {
      findUnique: (...args: unknown[]) => findLink(...args),
      update: (...args: unknown[]) => linkUpdate(...args),
    },
    jobSource: { findUnique: (...args: unknown[]) => findSource(...args) },
  },
}));
jest.mock('../../../config/redis', () => ({
  redis: {
    incr: async () => ++budget.taken,
    decr: async () => --budget.taken,
    expire: async () => 1,
  },
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../http/client', () => ({
  ingestHttp: { request: (...args: unknown[]) => request(...args) },
}));
jest.mock('../../policy/global-settings', () => ({
  getGlobalSettings: async () => ({
    livenessBudgetPerDay: 1000,
    publicApiFullText: true,
    ranking: { defaultExternalWeight: 1 },
  }),
}));
jest.mock('../../metrics', () => ({
  livenessChecksTotal: { inc: jest.fn() },
  ingestDeadLinkRate: { set: jest.fn() },
}));
jest.mock('../../queues', () => ({
  ingestLivenessQueue: { add: (...args: unknown[]) => queueAdd(...args) },
}));
jest.mock('../../persist/lifecycle', () => ({
  ExternalCloseReason: { LINK_GONE: 'LINK_GONE' },
  closeRecord: jest.fn(),
}));
jest.mock('../../warehouse/actions', () => ({ promoteDuplicate: jest.fn() }));
jest.mock('../../notify/admin', () => ({ notifyAdmins: jest.fn() }));
jest.mock('../../reports', () => ({ hideIfReportedClosed: jest.fn().mockResolvedValue(false) }));
jest.mock('../../connectors/registry', () => ({
  connectorFor: () => ({ capabilities: () => ({ clickUrlIsTracking: false }) }),
}));

import { CrawlHeldError } from '../../http/held';
import { checkLink, readsPostingPages } from '../liveness';

const DAY = 86_400_000;
const PAGE = 'https://www.acme.in/careers/sales-officer-mumbai';
const SOURCE = {
  key: 'careers-jsonld',
  category: 'CAREERS_SITE',
  kind: 'JSONLD',
  config: { mode: 'sites' },
};

const link = (board: { config: Record<string, unknown> } | null) => ({
  id: 'l1',
  state: 'ACTIVE',
  sourceId: 's1',
  applyUrl: PAGE,
  sourceUrl: PAGE,
  sourcePostedAt: new Date(Date.now() - 10 * DAY),
  sourceExpiresAt: null,
  firstSeenAt: new Date(Date.now() - 10 * DAY),
  ttlExpiresAt: new Date(Date.now() + DAY),
  livenessGoneAt: null,
  clusterId: null,
  source: SOURCE,
  board,
});

const jobPage = (extra = '') => `<html><head><title>Sales Officer | Acme</title></head><body>
  <main><h1>Sales Officer</h1>${extra}
  <div class="job-description"><p>Job Location: Mumbai</p><p>Experience: 2-4 years</p>
  <h3>Responsibilities</h3><p>${'Grow dealer sales across the western suburbs and meet targets. '.repeat(6)}</p>
  <h3>Qualifications</h3><p>Graduate in any discipline.</p></div>
  <button>Apply now</button></main></body></html>`;

beforeEach(() => {
  jest.clearAllMocks();
  linkUpdate.mockResolvedValue({});
  findSource.mockResolvedValue({
    id: 's1',
    category: 'CAREERS_SITE',
    legalBasis: 'PUBLIC_CAREERS_API',
    policy: {},
    route: { defaults: {} },
  });
});

describe('readsPostingPages', () => {
  it('is false for a careers-site board read from a platform list', () => {
    expect(readsPostingPages(SOURCE as never, { config: { platform: 'keka' } })).toBe(false);
    expect(readsPostingPages(SOURCE as never, { config: { extraction: 'page' } })).toBe(true);
    expect(readsPostingPages(SOURCE as never, null)).toBe(true);
  });
});

describe('a check of a job read from its page content', () => {
  it('is LIVE while its page still describes it', async () => {
    findLink.mockResolvedValue(link({ config: { extraction: 'page' } }));
    request.mockResolvedValue({ outcome: 'ok', status: 200, url: PAGE, body: jobPage() });
    await expect(checkLink('l1')).resolves.toBe('LIVE');
  });

  it('is GONE when its page says the role is filled', async () => {
    findLink.mockResolvedValue(link({ config: { extraction: 'page' } }));
    request.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      url: PAGE,
      body: jobPage('<p>This position has been filled.</p>'),
    });
    await expect(checkLink('l1')).resolves.toBe('GONE');
  });

  it('is GONE on a markup board, where the page content never decides', async () => {
    findLink.mockResolvedValue(link({ config: {} }));
    request.mockResolvedValue({ outcome: 'ok', status: 200, url: PAGE, body: jobPage() });
    await expect(checkLink('l1')).resolves.toBe('GONE');
  });
});

describe('a check the engine held back (26 Dec 2026)', () => {
  beforeEach(() => {
    budget.taken = 0;
    queueAdd.mockResolvedValue({});
    request.mockRejectedValue(new CrawlHeldError('stopped', 'The engine is stopped'));
  });

  it('leaves the job as it was, and the day’s budget too', async () => {
    findLink.mockResolvedValue(link({ config: {} }));
    await expect(checkLink('l1')).resolves.toBeNull();
    expect(linkUpdate).not.toHaveBeenCalled();
    expect(queueAdd).not.toHaveBeenCalled();
    expect(budget.taken).toBe(0);
  });

  it('is asked again in an hour for a job seen gone once: it would stay hidden otherwise', async () => {
    findLink.mockResolvedValue({
      ...link({ config: {} }),
      state: 'HIDDEN_TEMP',
      livenessGoneAt: new Date(Date.now() - DAY),
    });
    await expect(checkLink('l1')).resolves.toBeNull();
    expect(linkUpdate).not.toHaveBeenCalled();
    expect(queueAdd).toHaveBeenCalledWith(
      'check',
      { linkId: 'l1', reason: 'confirm' },
      expect.objectContaining({ delay: 60 * 60_000 })
    );
  });
});

describe('a check of a job read from a platform list', () => {
  it('needs no markup on its page, and leaves its time-to-live to the runs', async () => {
    findLink.mockResolvedValue(link({ config: { platform: 'keka' } }));
    request.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      url: PAGE,
      body: '<html><body><div id="app"></div></body></html>',
    });
    await expect(checkLink('l1')).resolves.toBe('LIVE');
    expect(linkUpdate.mock.calls[0][0].data.ttlExpiresAt).toBeUndefined();
  });
});

describe('jobs read from a whole list the site serves', () => {
  it('are no posting-page jobs: a feed or data board closes them by absence', () => {
    expect(
      readsPostingPages(SOURCE as never, { config: { feedUrls: ['https://x.in/jobs/feed/'] } })
    ).toBe(false);
    expect(
      readsPostingPages(SOURCE as never, {
        config: { dataSource: { kind: 'wp', url: 'https://x.in/wp-json/wp/v2/jobs' } },
      })
    ).toBe(false);
    expect(readsPostingPages(SOURCE as never, { config: { feedUrls: [] } })).toBe(true);
  });
});

describe('a role its page lists among others', () => {
  const ROLES_PAGE = (roles: string[]) => `<html><body><main>
    ${roles
      .map(
        (r) =>
          `<div><h2>${r}</h2></div><div><p>Qualification : B.com / CA Inter</p><p>Experience : 2 to 4 years</p></div>`
      )
      .join('')}
    <form><input type="file" name="cv"><button>Submit</button></form></main></body></html>`;
  const ROLE_URL = 'https://www.lexellence.in/career#account-executive';
  const roleLink = () => ({
    ...link({ config: { extraction: 'page', listingUrls: ['https://www.lexellence.in/career'] } }),
    applyUrl: ROLE_URL,
    sourceUrl: ROLE_URL,
  });

  it('is LIVE while its page still lists it', async () => {
    findLink.mockResolvedValue(roleLink());
    request.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      url: ROLE_URL,
      body: ROLES_PAGE(['Account Executive', 'Audit Officer']),
    });
    await expect(checkLink('l1')).resolves.toBe('LIVE');
  });

  it('is GONE when its page lists others but no longer it', async () => {
    findLink.mockResolvedValue(roleLink());
    request.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      url: ROLE_URL,
      body: ROLES_PAGE(['Audit Officer']),
    });
    await expect(checkLink('l1')).resolves.toBe('GONE');
  });
});
