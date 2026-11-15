import { checkFlowJson, checkReply } from '../flow-json-check';
import {
  ANY,
  JOB_RESULTS_SHOWN,
  jobFinderDesign,
  jobScreen,
  resultsScreen,
  searchScreen,
  type FinderJob,
} from '../job-finder.design';
import {
  APPLICATIONS_SHOWN,
  applicationScreen,
  applicationStatusDesign,
  applicationsScreen,
  type StatusApplication,
} from '../application-status.design';
import {
  EMPTY_ABOUT,
  PLANS_SHOWN,
  TALK_ID,
  aboutOf,
  aboutProblem,
  aboutScreen,
  hiringEnquiryDesign,
  planPrice,
  planScreen,
  recommend,
  type EnquiryAbout,
  type EnquiryPlan,
} from '../hiring-enquiry.design';
import { closeForm, type FlowScreenReply } from '../types';

/**
 * Every built-in form's design follows Meta's Flow JSON rules, and every reply
 * its endpoint can build fits that design: a reply that breaks a limit only fails
 * on the customer's phone, as a generic error, so it has to fail here instead.
 */

const LONG = 'Senior full-stack software engineer for payments and lending platforms '.repeat(4);

function ok(design: Record<string, unknown>, reply: FlowScreenReply) {
  expect(checkReply(design, reply as { screen: string; data: Record<string, unknown> })).toEqual(
    []
  );
}

describe('designs', () => {
  it.each([
    ['job finder', jobFinderDesign],
    ['application status', applicationStatusDesign],
    ['hiring enquiry', hiringEnquiryDesign],
  ])('%s follows the Flow JSON rules', (_name, design) => {
    expect(checkFlowJson(design())).toEqual([]);
  });

  it('the checker itself catches a broken design', () => {
    const broken = jobFinderDesign() as { screens: Array<Record<string, unknown>> };
    broken.screens[2].terminal = false;
    expect(checkFlowJson(broken).length).toBeGreaterThan(0);
  });

  it('closing a form from the endpoint carries the token', () => {
    const ctx = {
      flow: { id: 'f', metaId: 'm', name: 'n' },
      conversationId: 'c',
      contactId: 'k',
      phone: '919876543210',
      flowToken: 'hfd1.x',
    };
    ok(applicationStatusDesign(), closeForm(ctx, { outcome: 'nothing_to_show' }));
  });
});

describe('job finder replies', () => {
  const design = jobFinderDesign();
  const job = (i: number, extra: Partial<FinderJob> = {}): FinderJob => ({
    id: `job-${String(i).padStart(4, '0')}`,
    title: i % 2 ? LONG : 'Driver',
    companyName:
      i % 3 ? 'Acme Logistics Private Limited, a very long registered name indeed' : null,
    location: 'Ludhiana, Punjab',
    type: 'FULL_TIME',
    workMode: 'ON_SITE',
    salaryMin: 18000,
    salaryMax: 22000,
    salaryType: 'MONTHLY',
    currency: 'INR',
    experienceMin: 1,
    experienceMax: 3,
    ...extra,
  });

  it('SEARCH with and without cities, and after a miss', () => {
    ok(design, searchScreen([]));
    const cities = Array.from({ length: 250 }, (_, i) => ({ id: `city-${i}`, title: `City ${i}` }));
    const reply = searchScreen(cities, 'No open jobs match that.');
    ok(design, reply);
    expect((reply.data.cities as unknown[]).length).toBeLessThanOrEqual(200);
  });

  it('RESULTS for one job, many jobs and odd data', () => {
    const query = { keyword: 'driver', area: ANY, city: ANY };
    ok(design, resultsScreen([job(1)], 1, query));
    ok(
      design,
      resultsScreen(
        Array.from({ length: 30 }, (_, i) => job(i)),
        4821,
        query
      )
    );
    ok(
      design,
      resultsScreen(
        [job(2, { title: '', companyName: '', location: null, salaryMin: null, salaryMax: null })],
        1,
        query,
        'That job has just closed. Pick another one.'
      )
    );
    const many = resultsScreen(
      Array.from({ length: 30 }, (_, i) => job(i)),
      30,
      query
    );
    expect((many.data.jobs as unknown[]).length).toBe(JOB_RESULTS_SHOWN);
  });

  it('JOB with everything, and with nothing', () => {
    ok(
      design,
      jobScreen(job(1, { salaryType: 'ANNUAL', salaryMin: 600000, salaryMax: 900000 }), LONG)
    );
    ok(
      design,
      jobScreen(
        {
          id: 'job-empty1',
          title: null,
          companyName: null,
          location: null,
          salaryNotDisclosed: true,
        },
        ''
      )
    );
  });
});

describe('application status replies', () => {
  const design = applicationStatusDesign();
  const app = (i: number, status = 'SHORTLISTED'): StatusApplication => ({
    id: `app-${String(i).padStart(4, '0')}`,
    status,
    appliedAt: new Date(Date.UTC(2026, 10, 1 + (i % 10))),
    updatedAt: new Date(Date.UTC(2026, 10, 12)),
    job: { title: i % 2 ? LONG : 'Accountant', companyName: i % 3 ? 'Confidential Company' : null },
  });

  it.each([
    ['no account', { kind: 'no_account' as const }],
    ['an employer', { kind: 'not_candidate' as const }],
    ['no applications', { kind: 'none' as const, firstName: 'Priya' }],
    ['one application', { kind: 'list' as const, firstName: null, items: [app(1)], total: 1 }],
    [
      'more than are shown',
      {
        kind: 'list' as const,
        firstName: LONG,
        items: Array.from({ length: 25 }, (_, i) => app(i)),
        total: 61,
      },
    ],
    ['an empty list', { kind: 'list' as const, firstName: 'Priya', items: [], total: 0 }],
  ])('APPLICATIONS for %s', (_name, state) => {
    ok(design, applicationsScreen(state));
    ok(design, applicationsScreen(state, 'Pick an application first.'));
  });

  it('never lists more than a RadioButtonsGroup takes', () => {
    const reply = applicationsScreen({
      kind: 'list',
      firstName: null,
      items: Array.from({ length: 40 }, (_, i) => app(i)),
      total: 40,
    });
    expect((reply.data.applications as unknown[]).length).toBe(APPLICATIONS_SHOWN);
  });

  it.each([
    'APPLIED',
    'VIEWED',
    'SHORTLISTED',
    'SELECTED',
    'INTERVIEW_SCHEDULED',
    'OFFERED',
    'HIRED',
    'REJECTED',
    'WITHDRAWN',
    'SOMETHING_NEW',
  ])('APPLICATION at %s', (status) => {
    const reply = applicationScreen(app(3, status));
    ok(design, reply);
    // No interview step on Hire Adda (an old INTERVIEW_SCHEDULED row reads as in progress)
    expect(JSON.stringify(reply.data).toLowerCase()).not.toContain('interview');
  });

  it('APPLICATION with the job gone', () => {
    ok(
      design,
      applicationScreen({ id: 'app-nojob1', status: 'APPLIED', appliedAt: 'not a date', job: null })
    );
  });
});

describe('hiring enquiry', () => {
  const design = hiringEnquiryDesign();
  const about: EnquiryAbout = {
    company: 'Acme Logistics',
    name: 'Priya Sharma',
    email: 'priya@acme.in',
    role: 'Delivery drivers',
    city: 'Ludhiana',
    openings: 'n6_10',
    timeline: 'IMMEDIATE',
  };
  const plan = (i: number, extra: Partial<EnquiryPlan> = {}): EnquiryPlan => ({
    id: `plan-${String(i).padStart(4, '0')}`,
    name: i % 2 ? `${LONG} plan` : 'Standard',
    category: 'EMPLOYER_JOB_POST',
    billingCycle: 'ONE_TIME',
    basePricePaise: 499900,
    currency: 'INR',
    gstRatePercent: 18,
    gstInclusive: true,
    validityDays: 30,
    requiresQuote: false,
    shortDescription: i % 3 ? LONG : null,
    ...extra,
  });

  it('ABOUT empty, pre-filled, and after a problem', () => {
    ok(design, aboutScreen(EMPTY_ABOUT));
    ok(design, aboutScreen(about));
    ok(design, aboutScreen(about, 'Enter a valid email address.'));
  });

  it.each(['JOB_POSTING', 'ASSISTED_HIRING', 'BULK_HIRING'] as const)('PLAN for %s', (service) => {
    ok(design, planScreen(about, service, []));
    const reply = planScreen(
      about,
      service,
      Array.from({ length: 9 }, (_, i) => plan(i))
    );
    ok(design, reply);
    const options = reply.data.plans as Array<{ id: string }>;
    expect(options).toHaveLength(PLANS_SHOWN + 1);
    expect(options[options.length - 1].id).toBe(TALK_ID);
  });

  it('suggests by size and urgency', () => {
    expect(recommend('n1', 'IMMEDIATE')).toBe('JOB_POSTING');
    expect(recommend('n2_5', 'WITHIN_MONTH')).toBe('JOB_POSTING');
    expect(recommend('n2_5', 'IMMEDIATE')).toBe('ASSISTED_HIRING');
    expect(recommend('n6_10', 'EXPLORING')).toBe('ASSISTED_HIRING');
    expect(recommend('n11_25', 'WITHIN_QUARTER')).toBe('ASSISTED_HIRING');
    expect(recommend('n26_plus', 'IMMEDIATE')).toBe('BULK_HIRING');
  });

  it('checks answers the way the enquiry service does', () => {
    expect(aboutProblem(about)).toBeNull();
    expect(aboutProblem({ ...about, company: 'A' })).toMatch(/company/i);
    expect(aboutProblem({ ...about, name: ' ' })).toMatch(/name/i);
    expect(aboutProblem({ ...about, email: 'priya@acme' })).toMatch(/email/i);
    expect(aboutProblem({ ...about, role: 'IT' })).toMatch(/roles/i);
    expect(aboutProblem({ ...about, openings: 'lots' })).toMatch(/how many/i);
    expect(aboutProblem({ ...about, timeline: 'SOON' })).toMatch(/when/i);
    expect(aboutOf({ company: '  Acme   Logistics ', email: ' Priya@Acme.IN ', role: 42 })).toEqual(
      {
        ...EMPTY_ABOUT,
        company: 'Acme Logistics',
        email: 'priya@acme.in',
      }
    );
  });

  it('prices plans as the pricing page does', () => {
    expect(planPrice(plan(0))).toBe('₹4,999 one-time incl. GST');
    expect(planPrice(plan(0, { billingCycle: 'MONTHLY', gstInclusive: false }))).toBe(
      '₹4,999 a month + GST'
    );
    expect(planPrice(plan(0, { basePricePaise: 0 }))).toBe('Free');
    expect(planPrice(plan(0, { requiresQuote: true }))).toBe('Price on request');
    expect(planPrice(plan(0, { gstRatePercent: 0, basePricePaise: 12345678 }))).toBe(
      '₹1,23,457 one-time'
    );
  });
});
