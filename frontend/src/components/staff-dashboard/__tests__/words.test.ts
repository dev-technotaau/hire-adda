/** How the dashboard says its numbers and times (24 Dec 2026). */
import type { ActivityItem } from '@/types/staff-dashboard';
import {
  ago,
  agoInSentence,
  changeOf,
  howLong,
  money,
  namedSources,
  placesAsked,
  sentenceOf,
  shortDate,
  sourceName,
} from '../words';

const NOW = new Date('2026-12-24T06:00:00Z');

describe('a change', () => {
  it('names what it was, not a percentage of three people', () => {
    expect(changeOf({ now: 54, before: 48 }, 7)).toEqual({ direction: 'up', text: 'Up from 48' });
    expect(changeOf({ now: 337, before: 1460 }, 7)).toEqual({
      direction: 'down',
      text: 'Down from 1,460',
    });
    expect(changeOf({ now: 0, before: 119700 }, 30, money).text).toBe('Down from ₹1,197');
  });
  it('tells the same, none, and no record apart', () => {
    expect(changeOf({ now: 4, before: 4 }, 7).text).toBe('Same as before');
    expect(changeOf({ now: 0, before: 0 }, 1).text).toBe('None in the 24 hours before either');
    expect(changeOf({ now: 9, before: null }, 30)).toEqual({
      direction: 'unknown',
      text: 'No record of the 30 days before',
    });
  });
});

describe('a time', () => {
  it.each([
    ['2026-12-24T05:59:40Z', 'Just now'],
    ['2026-12-24T05:20:00Z', '40 min ago'],
    ['2026-12-24T01:00:00Z', '5 h ago'],
    // 1 am and 11 pm in India: today's and yesterday's, whatever UTC says
    ['2026-12-23T12:00:00Z', 'Yesterday'],
    ['2026-12-21T12:00:00Z', '21 Dec'],
    ['2025-12-21T12:00:00Z', '21 Dec 2025'],
  ])('%s is “%s”', (at, said) => {
    expect(ago(at, NOW)).toBe(said);
  });
  it('is India’s day', () => {
    expect(shortDate('2026-12-20T20:00:00Z', NOW)).toBe('21 Dec');
  });
  it('fits in a sentence', () => {
    expect(
      ['2026-12-24T05:20:00Z', '2026-12-23T12:00:00Z', '2026-12-21T12:00:00Z'].map((at) =>
        agoInSentence(at, NOW),
      ),
    ).toEqual(['40 min ago', 'yesterday', 'on 21 Dec']);
  });
  it('says how long a reply took', () => {
    expect([20, 1500, 7200, 12000, 200000].map(howLong)).toEqual([
      'under a minute',
      '25 min',
      '2 h',
      '3 h 20 min',
      '2 days',
    ]);
  });
});

describe('what people did', () => {
  const item = (more: Partial<ActivityItem>): ActivityItem => ({
    kind: 'candidate',
    id: '1',
    at: NOW.toISOString(),
    who: 'Asha K',
    what: null,
    company: null,
    ...more,
  });
  it('is a sentence for each', () => {
    const said = (more: Partial<ActivityItem>) => Object.values(sentenceOf(item(more)));
    expect(said({})).toEqual(['Asha K joined', 'New candidate']);
    expect(said({ kind: 'employer', company: 'Acme' })).toEqual([
      'Asha K joined',
      'New employer, Acme',
    ]);
    expect(said({ kind: 'employerSiteApply', what: 'Cook', company: 'Acme' })).toEqual([
      'Asha K went to apply on the employer’s site',
      'Cook at Acme',
    ]);
    expect(said({ kind: 'payment', company: 'Acme', what: 'Job Slots', paise: 119700 })).toEqual([
      'Acme paid ₹1,197',
      'Job Slots',
    ]);
    expect(said({ who: null })[0]).toBe('Someone joined');
  });
});

it('reads the places a search asked for', () => {
  expect(placesAsked('Noida, Uttar Pradesh|Gurugram, Haryana')).toBe('Noida or Gurugram');
  expect(placesAsked('Delhi Ncr')).toBe('Delhi NCR');
});

it('names a source as people know it, or as recorded', () => {
  expect(sourceName('chatgpt.com')).toBe('ChatGPT');
  expect(sourceName('google.co.in')).toBe('Google');
  // A site that only has the name in it isn't it
  expect(sourceName('notgoogle.com')).toBe('notgoogle.com');
  expect(sourceName('example.org')).toBe('example.org');
  expect(
    namedSources([
      { source: 'google.com', visits: 5 },
      { source: 'search.yahoo.com', visits: 4 },
      { source: 'in.search.yahoo.com', visits: 2 },
    ]),
  ).toEqual([
    { name: 'Yahoo', visits: 6 },
    { name: 'Google', visits: 5 },
  ]);
});
