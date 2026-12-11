/** @jest-environment node */
/**
 * The search's limits as the website states them (request.ts: the docs page,
 * the usage answer, OpenAPI, the MCP tool, llms.txt) and as the API keeps
 * them (backend). Two apps, one set of numbers: 120 questions a minute and 50
 * results an answer since 11 Dec 2026 (30 and 20 before; owner: "too low").
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LIMIT_DEFAULT, LIMIT_MAX, QUESTION_MAX, QUESTIONS_PER_MINUTE } from '../request';

const REPO = path.resolve(__dirname, '../../../../../..');

/** The number a backend file sets one of its constants to */
function backendNumber(file: string, name: string): number {
  const found = new RegExp(`export const ${name} = (\\d+);`).exec(
    readFileSync(path.join(REPO, file), 'utf8'),
  );
  if (!found) throw new Error(`${name} isn't set to a number in ${file}`);
  return Number(found[1]);
}

describe('the search’s limits, website and API', () => {
  it('are 120 questions a minute and 50 results an answer', () => {
    expect(QUESTIONS_PER_MINUTE).toBe(120);
    expect(LIMIT_MAX).toBe(50);
  });

  it.each<[string, number, string, string]>([
    [
      'questions a minute',
      QUESTIONS_PER_MINUTE,
      'backend/src/middleware/rate-limit.ts',
      'AGENT_SEARCH_PER_MINUTE',
    ],
    [
      'results an answer',
      LIMIT_MAX,
      'backend/src/services/agent-search/query.ts',
      'AGENT_LIMIT_MAX',
    ],
    [
      'jobs the API finds for one',
      LIMIT_MAX,
      'backend/src/services/public-jobs.service.ts',
      'MAX_AGENT_PAGE_SIZE',
    ],
    [
      'results when none are asked for',
      LIMIT_DEFAULT,
      'backend/src/services/agent-search/query.ts',
      'AGENT_LIMIT_DEFAULT',
    ],
    [
      'characters a question',
      QUESTION_MAX,
      'backend/src/services/agent-search/query.ts',
      'AGENT_QUERY_MAX',
    ],
  ])('%s: %d here, the same in the API', (_, website, file, name) => {
    expect(backendNumber(file, name)).toBe(website);
  });
});
