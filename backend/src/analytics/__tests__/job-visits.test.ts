/**
 * Every job's visits (`JobPost.views`): the Analytics pages' own rule, over
 * the job's whole life, and a number that never falls when old records go.
 * The queries are read, not run: these tests touch no database.
 */
import { Prisma } from '@prisma/client';

const mockRun = jest.fn();
const mockMove = jest.fn();
jest.mock('../../config/prisma', () => ({
  __esModule: true,
  prisma: {
    $executeRaw: (strings: TemplateStringsArray, ...values: Prisma.Sql[]) =>
      mockRun(Prisma.sql(strings, ...values)),
    pageView: { updateMany: (args: unknown) => mockMove(args) },
  },
}));
jest.mock('../../tracking/settings', () => ({
  readTrackingSettings: () => Promise.resolve({ retentionDays: 180 }),
}));

import {
  clearOldJobPageViews,
  countJobVisits,
  countSourceVisits,
  moveJobVisits,
} from '../job-visits';
import { periodOf } from '../period';
import { jobViewsCte, MEMBER_PAGE, OPENED, PUBLIC_PAGE } from '../visits';

/** The one query sent, on one line, with its values */
const sent = () => {
  expect(mockRun).toHaveBeenCalledTimes(1);
  const q = mockRun.mock.calls[0][0] as Prisma.Sql;
  return { text: q.sql.replace(/\s+/g, ' '), values: q.values };
};

beforeEach(() => {
  mockRun.mockReset().mockResolvedValue(3);
  mockMove.mockReset().mockResolvedValue({ count: 2 });
});

describe('a job’s visits', () => {
  it('follow the rule of the Analytics pages', async () => {
    await countJobVisits();
    const { text } = sent();
    const page = jobViewsCte('company', ['owner'], periodOf({ range: '30d' })).sql.replace(
      /\s+/g,
      ' '
    );
    // Both pages of a job, opened, and not for our staff: the same words in both
    for (const part of [OPENED, PUBLIC_PAGE, MEMBER_PAGE]) {
      expect(text).toContain(part.sql);
      expect(page).toContain(part.sql);
    }
    // Automated visits left out by the shared rule (tracking/real-visits.ts)
    const idle = 'HAVING SUM(p."clicks") = 0 AND NOT COALESCE(BOOL_OR(p."acted"), FALSE)';
    expect(text).toContain(idle);
    expect(page).toContain(idle);
  });

  it('leave out the company’s own people: its account, and every seat it has or had', async () => {
    await countJobVisits();
    const { text } = sent();
    expect(text).toContain(
      'NOT EXISTS ( SELECT 1 FROM "CompanyProfile" c WHERE c."id" = j."companyId" AND c."userId" = v."userId" )'
    );
    // A seat that ended still tells whose visit it was: its status isn't asked
    expect(text).toContain(
      'NOT EXISTS ( SELECT 1 FROM "EmployerTeamMember" m WHERE m."companyId" = j."companyId" AND m."userId" = v."userId" )'
    );
  });

  it('count a visit once however often it opens the job', async () => {
    await countJobVisits();
    expect(sent().text).toMatch(
      /made AS MATERIALIZED \( SELECT o\."jobId", o\."sessionId", .* GROUP BY 1, 2 \)/
    );
  });

  it('are set, not added to, and don’t make the job look edited', async () => {
    await expect(countJobVisits()).resolves.toBe(3);
    const { text } = sent();
    expect(text).toContain('UPDATE "JobPost" AS k SET "views" = t."visits" FROM');
    expect(text).toContain('k."views" <> t."visits"');
    expect(text).not.toContain('updatedAt');
  });

  it('are counted for every job, or for those opened lately', async () => {
    const since = new Date('2026-12-23T06:00:00Z');
    await countJobVisits();
    const every = sent();
    expect(every.values).not.toContainEqual(since);
    expect(every.text).toContain(
      'jobs AS MATERIALIZED (SELECT j."id", j."slug", j."companyId" FROM "JobPost" j)'
    );

    mockRun.mockClear();
    await countJobVisits(since);
    const lately = sent();
    expect(lately.values.filter((v) => v instanceof Date && +v === +since)).toHaveLength(2);
    expect(lately.text).toContain(`v."route" = '/jobs/[job]' AND v."createdAt" >=`);
    expect(lately.text).toContain(`v."route" = '/candidate/jobs/[id]' AND v."createdAt" >=`);
  });

  it('read the job’s part of an address from the right letter on', async () => {
    await countJobVisits(new Date('2026-12-23T06:00:00Z'));
    const { text } = sent();
    expect(text).toContain(`substr(v."path", ${'/jobs/'.length + 1}) AS "slug"`);
    expect(text).toContain(`substr(v."path", ${'/candidate/jobs/'.length + 1}) AS "id"`);
  });

  it('include those whose records are gone', async () => {
    await countJobVisits();
    expect(sent().text).toContain(
      'COALESCE(counted."n", 0) + COALESCE(past."visits", 0) AS "visits"'
    );
  });
});

describe('clearing old records of job pages', () => {
  const now = new Date('2027-06-20T00:00:00Z');
  /** A day before the other records go (180 days) */
  const before = new Date('2026-12-23T00:00:00Z');

  it('counts the visits that go with them, in the same statement', async () => {
    await clearOldJobPageViews(180, now);
    const { text, values } = sent();
    expect(text).toContain('INSERT INTO "JobPastVisits" AS past ("jobId", "visits")');
    expect(text).toContain('DO UPDATE SET "visits" = past."visits" + EXCLUDED."visits"');
    expect(text).toContain(
      `DELETE FROM "PageView" v WHERE v."route" IN ('/jobs/[job]', '/candidate/jobs/[id]')`
    );
    // Which visits, which jobs (both pages) and which records: one and the same moment
    expect(values.filter((v) => v instanceof Date && +v === +before)).toHaveLength(5);
  });

  it('takes a visit whole, once all of it is over: half a visit can look automated', async () => {
    await clearOldJobPageViews(180, now);
    const { text } = sent();
    expect(text).toContain('GROUP BY 1 HAVING MAX(p."createdAt") <');
    const ended = 'IN (SELECT e."sessionId" FROM ended e)';
    expect(text).toContain(`WHERE m."sessionId" ${ended}`);
    expect(text).toContain(`AND v."sessionId" ${ended}`);
  });
});

describe('visits to the external jobs of a source', () => {
  it('are kept by the day of India they began on, for the days wholly on record', async () => {
    // Half past midnight of 21 June in India: the records of 24 December are being cleared
    await countSourceVisits(new Date('2027-06-20T19:00:00Z'));
    const { text, values } = sent();
    expect(text).toContain('WHERE j."sourceId" IS NOT NULL');
    expect(text).toContain('m."first" AT TIME ZONE \'UTC\') AT TIME ZONE');
    expect(text).toContain('SET "detailViews" = t."n"');
    // A day nobody came is 0, whatever was there before
    expect(text).toContain('COALESCE(d."n", 0) AS "n"');
    // Neither the day being cleared nor the one the records begin on
    expect(text).toContain('s."day" > ?::date AND s."day" > (SELECT');
    expect(values).toContain('2026-12-24');
  });
});

describe('a job’s new address', () => {
  it('takes the visits to its old one along', async () => {
    await moveJobVisits('cook-acme-pune-ab12cd34', 'cook-pune-ab12cd34');
    expect(mockMove).toHaveBeenCalledWith({
      where: { path: '/jobs/cook-acme-pune-ab12cd34' },
      data: { path: '/jobs/cook-pune-ab12cd34' },
    });
  });
});
