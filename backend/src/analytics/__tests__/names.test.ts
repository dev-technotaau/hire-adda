/** What the records keep, as people know it; pay on one scale; the funnel of applications. */
jest.mock('../../config/prisma', () => ({ __esModule: true, prisma: {}, default: {} }));

import { many, percentOf, plain, topRows } from '../blocks';
import { groupName } from '../groups';
import { addedUp, areaName, placeOf, shortPay, sourceName, stageName } from '../names';
import { rangeOfPay } from '../pay';
import { funnelBlock, type Reached } from '../pipeline';

describe('names', () => {
  it('of where a visit came from', () => {
    const named = {
      'google.co.in': 'Google',
      google: 'Google',
      'in.search.yahoo.com': 'Yahoo',
      'm.facebook.com': 'Facebook',
      'chatgpt.com': 'ChatGPT',
      '(direct)': 'Direct',
      pwa: 'Our app on their phone',
      // One nobody has named, and one that only looks like Google's
      'example.org': 'example.org',
      'notgoogle.com': 'notgoogle.com',
    };
    for (const [source, name] of Object.entries(named)) expect(sourceName(source)).toBe(name);
  });

  it('of places, however they are written', () => {
    expect(placeOf('Jhānsi')).toBe('Jhansi');
    expect(placeOf('bangalore')).toBe('Bengaluru');
    expect(placeOf('Bengaluru, Karnataka')).toBe('Bengaluru');
    expect(placeOf('somewhere unheard of')).toBe('Somewhere Unheard Of');
  });

  it('of codes', () => {
    expect(areaName('IT_SOFTWARE')).toBe('IT / Software');
    expect(plain('FULL_TIME')).toBe('Full time');
    expect(plain('HRTech')).toBe('HRTech');
    expect(stageName('REJECTED')).toBe('Not selected');
  });

  it('of numbers, pay and weeks', () => {
    expect([many(1, 'job'), many(1200, 'job'), many(2, 'company', 'companies')]).toEqual([
      '1 job',
      '1,200 jobs',
      '2 companies',
    ]);
    expect([shortPay(45_000), shortPay(450_000), shortPay(400_000), shortPay(12_500_000)]).toEqual([
      '₹45,000',
      '₹4.5 lakh',
      '₹4 lakh',
      '₹1.3 crore',
    ]);
    expect(groupName('2026-12-28', 'week')).toBe('28 Dec – 3 Jan');
    expect(percentOf(1, 0)).toBeNull();
  });

  it('given twice are one row', () => {
    const rows = [
      { label: 'Bing', value: 3, before: null },
      { label: 'Google', value: 2, before: 1 },
      { label: 'Google', value: 5, before: 4 },
    ];
    expect(addedUp(rows)).toEqual([
      { label: 'Google', value: 7, before: 5 },
      { label: 'Bing', value: 3, before: null },
    ]);
    expect(topRows(rows, 1)).toHaveLength(1);
  });
});

describe('pay', () => {
  const job = (salaryMin: number, more = {}) => ({
    salaryMin,
    salaryType: 'ANNUAL',
    currency: 'INR',
    salaryDisclosed: true,
    ...more,
  });
  it('is yearly, the middle half and the middle of it', () => {
    const jobs = [job(300_000), job(400_000), job(500_000), job(50_000, { salaryType: 'MONTHLY' })];
    expect(rangeOfPay(jobs)).toEqual({ jobs: 4, low: 375_000, median: 450_000, high: 525_000 });
  });
  it('leaves out hidden and foreign pay, and says nothing from too few', () => {
    const jobs = [
      job(300_000, { salaryDisclosed: false }),
      job(300_000, { currency: 'USD' }),
      job(400_000),
    ];
    expect(rangeOfPay(jobs)).toMatchObject({ jobs: 1, median: 400_000 });
    expect(rangeOfPay(jobs, 2)).toBeNull();
    expect(rangeOfPay([])).toBeNull();
  });
});

describe('the funnel of applications', () => {
  const none: Reached = {
    sent: 0,
    viewed: 0,
    shortlisted: 0,
    selected: 0,
    offered: 0,
    hired: 0,
    rejected: 0,
    withdrawn: 0,
  };
  const about = { key: 'f', title: 'F', text: 'T', empty: { text: 'None sent.' } };
  const steps = (r: Reached, first?: Array<{ label: string; value: number }>) => {
    const b = funnelBlock(r, { ...about, first });
    return b.kind === 'funnel' ? b.steps.map((s) => [s.label, s.value]) : [];
  };
  it('counts those that got at least so far', () => {
    expect(steps({ ...none, sent: 9, viewed: 7, shortlisted: 3, selected: 2, offered: 1 })).toEqual(
      [
        ['Applications sent', 9],
        ['Looked at', 7],
        ['Shortlisted', 3],
        ['Selected', 2],
        ['Offer', 1],
        ['Hired', 0],
      ]
    );
  });
  it('is empty when nothing was sent, unless something came before it', () => {
    expect(steps(none)).toEqual([]);
    expect(steps(none, [{ label: 'Visits to your jobs', value: 4 }])).toHaveLength(7);
  });
});
