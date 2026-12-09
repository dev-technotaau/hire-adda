/** @jest-environment node */
/**
 * /llms.txt and /llms-full.txt as responses (lib/llms/serve.ts): made from
 * the live plans, counts and community switch, kept an hour when complete
 * and a minute when a read failed.
 */
import { PLANS } from './plan-fixtures';

const mockPlans = jest.fn();
const mockCounts = jest.fn();
const mockCommunity = jest.fn();

jest.mock('@/lib/pricing.server', () => ({ fetchPublicPlans: () => mockPlans() }));
jest.mock('@/lib/public-counts', () => ({ fetchPublicCounts: () => mockCounts() }));
jest.mock('@/lib/community/switch', () => ({ communityOn: () => mockCommunity() }));

import { llmsResponse, READ_WAIT_MS } from '../serve';

const env = process.env as Record<string, string | undefined>;
const savedUrl = env.NEXT_PUBLIC_APP_URL;

beforeEach(() => {
  env.NEXT_PUBLIC_APP_URL = 'https://hireadda.in';
  mockPlans.mockResolvedValue(PLANS);
  mockCounts.mockResolvedValue({ activeJobs: 40_312, companies: 768, cities: 905, roles: 4912 });
  mockCommunity.mockResolvedValue(true);
});

afterAll(() => {
  env.NEXT_PUBLIC_APP_URL = savedUrl;
});

it('answers the short and the full guide as text, kept an hour', async () => {
  const short = await llmsResponse('llms.txt');
  expect(short.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
  expect(short.headers.get('Cache-Control')).toBe(
    'public, max-age=3600, stale-while-revalidate=86400',
  );
  const text = await short.text();
  expect(text.startsWith('# Hire Adda\n')).toBe(true);
  expect(text).toContain('[Candidate Premium](https://hireadda.in/pricing/candidate-premium)');
  expect(text).toContain('## Optional');

  const full = await (await llmsResponse('llms-full.txt')).text();
  expect(full).toContain('## Every kind of public page');
  expect(full.length).toBeGreaterThan(text.length);
});

it('keeps a copy made without the plans or the counts a minute only', async () => {
  mockPlans.mockResolvedValue([]);
  const noPlans = await llmsResponse('llms.txt');
  expect(noPlans.headers.get('Cache-Control')).toBe('public, max-age=60');
  expect(await noPlans.text()).toContain('The prices are on the pricing pages.');

  mockPlans.mockResolvedValue(PLANS);
  mockCounts.mockResolvedValue(null);
  expect((await llmsResponse('llms-full.txt')).headers.get('Cache-Control')).toBe(
    'public, max-age=60',
  );
});

it('answers without a read that takes too long, and keeps that copy a minute', async () => {
  jest.useFakeTimers();
  try {
    mockPlans.mockReturnValue(new Promise(() => {}));
    const answer = llmsResponse('llms.txt');
    await jest.advanceTimersByTimeAsync(READ_WAIT_MS);
    const response = await answer;
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60');
    expect(await response.text()).toContain('The prices are on the pricing pages.');
  } finally {
    jest.useRealTimers();
  }
});

it('leaves the community feed out while it’s off', async () => {
  mockCommunity.mockResolvedValue(false);
  const text = await (await llmsResponse('llms.txt')).text();
  expect(text).not.toContain('](https://hireadda.in/community)');
});
