/** @jest-environment node */
/**
 * One ranked list for the agent search (lib/agent/search/rank.ts, results.ts):
 * results that name what was asked come first, whatever their kind; nothing
 * weak is shown; no kind crowds out the jobs.
 */
import { coverage, ownRelevance, precision, relevance, terms, THRESHOLD } from '../rank';
import {
  dateOf,
  experienceText,
  landingTitle,
  payText,
  rankResults,
  type ApiAnswer,
  type ApiJob,
} from '../results';

const ORIGIN = 'https://hireadda.in';

const job = (over: Partial<ApiJob> = {}): ApiJob => ({
  slug: 'python-developer-acme-pune-abc123',
  title: 'Python Developer',
  company: 'Acme',
  location: 'Pune, Maharashtra',
  morePlaces: 0,
  workMode: 'HYBRID',
  jobType: 'FULL_TIME',
  experience: { min: 1, max: 3 },
  pay: { min: 400000, max: 600000, currency: 'INR', period: 'year' },
  walkIn: null,
  postedAt: '2026-12-05T10:00:00.000Z',
  source: null,
  skills: ['Python', 'Django'],
  snippet: 'Build APIs in Python.',
  engine: 1,
  ...over,
});

const api = (over: Partial<ApiAnswer> = {}): ApiAnswer => ({
  query: { q: 'python developer in pune', words: 'python developer', place: 'Pune' },
  placeSearched: true,
  corrected: null,
  jobs: [job()],
  companies: [],
  community: [],
  landings: [],
  communityOn: false,
  unavailable: [],
  ...over,
});

describe('rank', () => {
  it('reads the words that matter', () => {
    expect(terms('Find me Python Developer jobs in Pune, please!')).toEqual([
      'python',
      'developer',
      'pune',
    ]);
    expect(terms('jobs')).toEqual([]);
    expect(terms('नौकरी पुणे में')).toEqual(['नौकरी', 'पुणे', 'में']);
  });

  it('counts the words a result holds: whole in its main fields, half in its text', () => {
    const asked = terms('python developer pune');
    expect(coverage(asked, 'Python Developer Pune')).toBe(1);
    expect(coverage(asked, 'Python Engineer', 'developer role')).toBeCloseTo(0.5);
    expect(coverage(asked, 'Developers wanted')).toBeCloseTo(1 / 3);
    expect(coverage([], 'anything')).toBe(0);
  });

  it('scores 0 to 1, mostly by what a result covers', () => {
    expect(relevance(1, 1)).toBe(1);
    expect(relevance(0, 1)).toBe(0.45);
    expect(relevance(0.5, 0.5)).toBe(0.5);
    expect(ownRelevance(0, 1)).toBe(0);
    expect(ownRelevance(1, 1)).toBe(1);
    expect(precision(terms('privacy policy'), 'Privacy Policy')).toBe(1);
    expect(THRESHOLD).toBeGreaterThan(0);
  });
});

describe('formatting', () => {
  it('writes pay with its period, or says it isn’t disclosed', () => {
    expect(payText(job().pay)).toBe('₹4,00,000 to ₹6,00,000 a year');
    expect(payText({ min: 15000, max: null, currency: 'INR', period: 'month' })).toBe(
      'From ₹15,000 a month',
    );
    expect(payText({ min: null, max: 500, currency: 'USD', period: 'hour' })).toBe(
      'Up to USD 500 an hour',
    );
    expect(payText({ min: 20000, max: 20000, currency: 'INR', period: 'month' })).toBe(
      '₹20,000 a month',
    );
    expect(payText({ min: 5, max: 9, currency: '&AM', period: 'year' })).toBe('5 to 9 a year');
    expect(payText(null)).toBe('Not disclosed');
  });

  it('writes experience as people say it', () => {
    expect(experienceText({ min: 1, max: 3 })).toBe('1 to 3 years');
    expect(experienceText({ min: 0, max: 0 })).toBe('Freshers welcome');
    expect(experienceText({ min: 5, max: null })).toBe('5 years or more');
    expect(experienceText({ min: null, max: 1 })).toBe('Up to 1 year');
    expect(experienceText(null)).toBeNull();
  });

  it('writes dates as dates, and names landing pages as they name themselves', () => {
    expect(dateOf('2026-12-05T23:59:00.000Z')).toBe('2026-12-05');
    expect(dateOf('nope')).toBeNull();
    expect(landingTitle('/jobs/in/pune')).toMatch(/Pune/);
  });
});

describe('rankResults', () => {
  it('puts the job that names what was asked first, with its facts and link', () => {
    const [first] = rankResults({
      question: 'python developer in pune',
      api: api(),
      types: ['jobs', 'companies', 'community', 'pages', 'help'],
      limit: 10,
      origin: ORIGIN,
    });
    expect(first).toMatchObject({
      kind: 'job',
      title: 'Python Developer at Acme',
      url: 'https://hireadda.in/jobs/python-developer-acme-pune-abc123',
      score: 1,
    });
    expect(first.facts).toEqual([
      ['Company', 'Acme'],
      ['Location', 'Pune, Maharashtra'],
      ['Pay', '₹4,00,000 to ₹6,00,000 a year'],
      ['Experience', '1 to 3 years'],
      ['Type', 'Hybrid, Full time'],
      ['Posted', '2026-12-05'],
      ['Skills', 'Python, Django'],
    ]);
  });

  it('answers a policy question with the page, and no unrelated job', () => {
    const results = rankResults({
      question: 'privacy policy',
      api: api({ jobs: [job({ engine: 0.2 })] }),
      types: ['jobs', 'pages', 'help'],
      limit: 10,
      origin: ORIGIN,
    });
    expect(results[0]).toMatchObject({
      kind: 'page',
      url: 'https://hireadda.in/privacy',
      score: 1,
    });
    expect(results.some((r) => r.kind === 'job')).toBe(false);
  });

  it('answers a how-to question from the help answers', () => {
    const results = rankResults({
      question: 'how do I reset my password',
      api: null,
      types: ['help'],
      limit: 5,
      origin: ORIGIN,
    });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].kind).toBe('help');
    expect(results[0].url).toMatch(/^https:\/\/hireadda\.in\/help#faq-/);
    expect(results[0].title.toLowerCase()).toContain('password');
  });

  it('shows nothing under the threshold, no kind past its cap, and nothing twice', () => {
    const companies = Array.from({ length: 8 }, (_v, i) => ({
      slug: `acme-${i}`,
      name: `Acme ${i}`,
      tagline: null,
      industry: null,
      location: null,
      size: null,
      verified: false,
      rating: null,
      engine: 1,
    }));
    const results = rankResults({
      question: 'acme',
      api: api({
        jobs: [job({ title: 'Cook', company: 'Other', skills: [], snippet: '', engine: 0.1 })],
        companies,
      }),
      types: ['jobs', 'companies'],
      limit: 20,
      origin: ORIGIN,
    });
    expect(results.filter((r) => r.kind === 'company')).toHaveLength(5);
    expect(results.some((r) => r.kind === 'job')).toBe(false);
    expect(new Set(results.map((r) => r.url)).size).toBe(results.length);
    expect(results.every((r) => r.score >= THRESHOLD)).toBe(true);
  });

  it('keeps to the limit and the kinds asked for', () => {
    const jobs = Array.from({ length: 15 }, (_v, i) =>
      job({ slug: `python-${i}`, engine: 1 - i / 20 }),
    );
    const results = rankResults({
      question: 'python developer',
      api: api({ jobs }),
      types: ['jobs'],
      limit: 4,
      origin: ORIGIN,
    });
    expect(results).toHaveLength(4);
    expect(results.every((r) => r.kind === 'job')).toBe(true);
    expect(results.map((r) => r.url)).toEqual(
      jobs.slice(0, 4).map((j) => `${ORIGIN}/jobs/${j.slug}`),
    );
  });

  it('offers the community page only while the feed is on', () => {
    const ask = (communityOn: boolean) =>
      rankResults({
        question: 'walk-in interviews',
        api: api({ jobs: [], communityOn }),
        types: ['pages'],
        limit: 10,
        origin: ORIGIN,
      }).map((r) => r.url);
    expect(ask(true)).toContain(`${ORIGIN}/community`);
    expect(ask(false)).not.toContain(`${ORIGIN}/community`);
  });
});
