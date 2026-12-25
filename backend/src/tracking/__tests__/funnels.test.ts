const queryRaw = jest.fn();
jest.mock('../../config/prisma', () => ({ prisma: { $queryRaw: queryRaw } }));

import { Prisma } from '@prisma/client';
import { FUNNELS, funnelById } from '../catalog';
import { formsReport, funnelReport, funnelSummaries, stepsReached } from '../reports';
import { conversionsScopeOf } from '../scope';

/** The answers, by a piece of the query that asks; every query's text and values */
const asked: { sql: string; values: unknown[] }[] = [];
function answers(byText: Record<string, unknown[]>): void {
  asked.length = 0;
  queryRaw.mockImplementation((strings: TemplateStringsArray, ...parts: unknown[]) => {
    const { sql, values } = Prisma.sql(strings, ...(parts as Prisma.Sql[]));
    asked.push({ sql, values });
    const key = Object.keys(byText).find((k) => sql.includes(k));
    return Promise.resolve(key ? byText[key] : []);
  });
}
const scope = conversionsScopeOf({});
const JOURNEYS = 'SELECT far, skipped, device';
const SHOWN = 'SELECT x.no';
const IDLE = 'SELECT COUNT(DISTINCT visit)';
const journey = (far: number, n: number, more = {}) => ({
  far,
  skipped: false,
  device: 'desktop',
  src: '(direct)',
  stage: null,
  n: BigInt(n),
  ...more,
});

describe('stepsReached', () => {
  it('adds up: those at a step, less those who stopped there, are at the next', () => {
    for (let round = 0; round < 50; round++) {
      const steps = 2 + (round % 13);
      const journeys = Array.from({ length: round % 9 }, (_, i) => ({
        far: (i * 7 + round) % steps,
        skipped: (i + round) % 3 === 0,
        n: 1 + ((i * 5) % 4),
      }));
      const rows = stepsReached(steps, journeys);
      rows.slice(0, -1).forEach((r, i) => {
        expect(r.here - r.left - r.skipped).toBe(rows[i + 1].here);
      });
      expect(rows[0].here).toBe(journeys.reduce((sum, j) => sum + j.n, 0));
      // Nobody leaves at the finish
      expect(rows[steps - 1]).toMatchObject({ left: 0, skipped: 0 });
    }
  });
});

describe('funnelReport', () => {
  it('counts someone who came back past the steps they had answered', async () => {
    // Employer onboarding, 30 days to 23 Dec 2026: one left at Welcome, four at Legal, two finished
    answers({
      [JOURNEYS]: [journey(0, 1), journey(3, 4), journey(8, 2)],
      [SHOWN]: [
        { no: 0, n: 7n, median_s: 0 },
        { no: 1, n: 5n, median_s: 26 },
      ],
      [IDLE]: [{ n: 8n }],
    });
    const r = (await funnelReport(scope, 'onboarding_employer'))!;
    expect(r).toMatchObject({ byPerson: true, started: 7, completed: 2, idleVisits: 8 });
    expect(r.steps.map((s) => s.journeys)).toEqual([7, 6, 6, 6, 2, 2, 2, 2, 2]);
    expect(r.steps.map((s) => s.leftHere)).toEqual([1, 0, 0, 4, 0, 0, 0, 0, 0]);
    // Shown to 5 of the 6 who got that far: one had answered it before
    expect(r.steps[1]).toMatchObject({ shownTo: 5, medianSeconds: 26 });
    expect(Math.max(...r.steps.map((s) => s.fromPrevious ?? 0))).toBeLessThanOrEqual(1);
  });

  it('tells "Skip for now" from leaving, and finds the finishers by device', async () => {
    answers({
      [JOURNEYS]: [
        journey(8, 1),
        journey(8, 1, { skipped: true, stage: 'experienced' }),
        journey(13, 7, { device: 'mobile', stage: 'fresher' }),
      ],
    });
    const r = (await funnelReport(scope, 'onboarding_candidate'))!;
    expect(r.steps[8]).toMatchObject({ key: 'education', leftHere: 1, skippedHere: 1 });
    // Until 23 Dec 2026 step "9" came after step "13": the seven who finished "left at Skills"
    expect(r.steps[9]).toMatchObject({ key: 'skills', journeys: 7, leftHere: 0 });
    expect(r.byDevice[0]).toEqual({ device: 'mobile', started: 7, completed: 7 });
    expect(r.byStage.map((s) => s.stage)).toEqual(['fresher', 'not chosen', 'experienced']);
  });

  it('numbers the steps as numbers, and counts by person only what is done once', async () => {
    answers({});
    await funnelReport(scope, 'onboarding_candidate');
    const steps = funnelById('onboarding_candidate')!.steps.length;
    expect(asked[0].sql.match(/\(\?::text, \?::text, \?::int\)/g)).toHaveLength(steps);
    expect(asked[0].sql).toContain('PARTITION BY e.funnel, e.visit');
    // Someone who came straight to a later step took no time to get there
    expect(asked[1].sql).toContain('FILTER (WHERE j.begins = 0)');
    await funnelReport(scope, 'login');
    expect(asked[asked.length - 1].sql).not.toContain('PARTITION BY');
  });

  it('counts applying on the employer’s own site as applied', async () => {
    answers({ [JOURNEYS]: [journey(0, 277), journey(2, 290)] });
    const r = (await funnelReport(scope, 'apply'))!;
    expect(r).toMatchObject({ started: 567, completed: 290 });
    expect(r.steps[1].leftHere).toBe(0);
    // Both events are the last step's
    expect(asked[0].values.join()).toContain(
      'apply,application_submitted,2,apply,job_apply_external,2'
    );
  });

  it('leaves nobody out when every visit is asked for', async () => {
    answers({});
    await funnelReport(scope, 'login');
    expect(asked[0].sql).toContain('HAVING SUM(p."clicks") = 0');
    await funnelReport(conversionsScopeOf({ visits: 'all' }), 'login');
    const all = asked[asked.length - 1].sql;
    expect(all).not.toContain('HAVING SUM(p."clicks") = 0');
    expect(all).toContain('idle AS (SELECT "sessionId" FROM "PageView" WHERE FALSE)');
  });

  it('has nothing for a funnel it doesn’t know', async () => {
    expect(await funnelReport(scope, 'nope')).toBeNull();
  });
});

describe('funnelSummaries', () => {
  it('names the step most left at, and says nothing when nobody did', async () => {
    answers({
      'SELECT funnel, far': [
        { funnel: 'register_candidate', far: 0, skipped: false, n: 13n },
        { funnel: 'register_candidate', far: 1, skipped: false, n: 6n },
        { funnel: 'register_candidate', far: 3, skipped: false, n: 12n },
        { funnel: 'onboarding_candidate', far: 13, skipped: false, n: 7n },
      ],
    });
    const all = await funnelSummaries(scope);
    expect(all.map((f) => f.id)).toEqual(FUNNELS.map((f) => f.id));
    const of = (id: string) => all.find((f) => f.id === id)!;
    expect(of('register_candidate')).toMatchObject({
      started: 31,
      completed: 12,
      biggestDrop: { step: 'Details', left: 13, of: 31 },
    });
    expect(of('onboarding_candidate').biggestDrop).toBeNull();
    expect(of('login')).toMatchObject({ started: 0, completionRate: null, biggestDrop: null });
  });
});

describe('formsReport', () => {
  it('counts each visit once: started is what went through and what was left', async () => {
    answers({
      'COUNT(*) AS started': [
        {
          form: 'register_candidate',
          started: 30n,
          ok: 12n,
          after_error: 5n,
          skipped: 0n,
          errors: 31n,
        },
        {
          form: 'candidate.settings',
          started: 1n,
          ok: 0n,
          after_error: 0n,
          skipped: 0n,
          errors: 0n,
        },
      ],
      'AS code': [{ form: 'register_candidate', code: 'VALIDATION', n: 27n }],
      'SELECT form, field': [{ form: 'register_candidate', field: null, n: 2n }],
    });
    const [signUp, settings] = await formsReport(scope);
    expect(signUp).toMatchObject({ starts: 30, successes: 12, abandons: 18, leftAfterError: 5 });
    expect(signUp.starts).toBe(signUp.successes + signUp.abandons);
    expect(signUp.topErrors).toEqual([{ code: 'VALIDATION', count: 27 }]);
    // The reasons are those of the visits counted, so they add up to the errors shown
    expect(asked.find((q) => q.sql.includes('AS code'))!.sql).toContain('JOIN v ON');
    expect(signUp.topAbandonFields).toEqual([{ field: '', count: 2 }]);
    // A form nobody named, in words
    expect(settings.label).toBe('Candidate settings');
  });
});
