/**
 * Address-bar suggestions for browsers that added Hire Adda as a search
 * engine (frontend/public/opensearch.xml, 6 Nov 2026): the job suggestions the
 * site's search box shows, in the OpenSearch suggestions format, `[query,
 * [completions]]`.
 */
const autocomplete = jest.fn();

jest.mock('../../services/search.service', () => ({
  searchService: { autocomplete: (...args: unknown[]) => autocomplete(...args) },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import type { NextFunction, Request, Response } from 'express';
import { openSearchSuggestions } from '../search.controller';

function run(q: string | undefined) {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  const next = jest.fn() as unknown as NextFunction;
  return openSearchSuggestions(
    { query: q === undefined ? {} : { q } } as unknown as Request,
    res as unknown as Response,
    next
  ).then(() => ({ res, next }));
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('openSearchSuggestions', () => {
  it('answers [query, completions]: job titles first, each word once', async () => {
    autocomplete.mockResolvedValue([
      { text: 'Java Developer', type: 'job_title', count: 12 },
      { text: 'java developer', type: 'skill', count: 3 },
      { text: 'Java', type: 'skill', count: 40 },
      { text: '  ', type: 'skill', count: 1 },
      { text: 'Pune', type: 'location', count: 9 },
    ]);
    const { res } = await run('java');
    expect(autocomplete).toHaveBeenCalledWith('java', 'jobs', 8);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(['java', ['Java Developer', 'Java', 'Pune']]);
  });

  it('gives a browser at most 8', async () => {
    autocomplete.mockResolvedValue(
      Array.from({ length: 20 }, (_, i) => ({ text: `Role ${i}`, type: 'job_title', count: 1 }))
    );
    const { res } = await run('role');
    const [, completions] = res.json.mock.calls[0][0] as [string, string[]];
    expect(completions).toHaveLength(8);
    expect(completions[0]).toBe('Role 0');
  });

  it('echoes the query as typed, and answers an empty list for too little text', async () => {
    autocomplete.mockResolvedValue([]);
    const { res } = await run(' j');
    expect(autocomplete).toHaveBeenCalledWith('j', 'jobs', 8);
    expect(res.json).toHaveBeenCalledWith([' j', []]);
  });

  it('passes a failure on', async () => {
    autocomplete.mockRejectedValue(new Error('search down'));
    const { res, next } = await run('java');
    expect(res.json).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.any(Error));
  });
});
