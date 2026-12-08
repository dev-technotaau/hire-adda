/** @jest-environment node */
/**
 * Reading an agent's question (lib/agent/search/request.ts): from the address
 * or from a POST/QUERY body (text, JSON, form), never past MAX_BODY bytes.
 */
import {
  LIMIT_DEFAULT,
  LIMIT_MAX,
  MAX_BODY,
  QUESTION_MAX,
  readBody,
  readSearchRequest,
  SEARCH_TYPES,
  tidyQuestion,
} from '../request';

const BASE = 'https://hireadda.in/.well-known/search';

const ask = (method: string, query = '', body?: string, headers: Record<string, string> = {}) =>
  readSearchRequest(
    new Request(`${BASE}${query}`, {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
    }),
  );

describe('readSearchRequest', () => {
  it('reads a GET question and its options', async () => {
    expect(
      await ask('GET', '?q=python%20developer%20in%20pune&limit=5&type=jobs,help&format=json'),
    ).toEqual({
      ok: true,
      request: { q: 'python developer in pune', limit: 5, types: ['jobs', 'help'], format: 'json' },
    });
  });

  it('defaults everything but the question', async () => {
    expect(await ask('GET', '?q=sales')).toEqual({
      ok: true,
      request: { q: 'sales', limit: LIMIT_DEFAULT, types: [...SEARCH_TYPES], format: 'markdown' },
    });
    expect(await ask('GET')).toMatchObject({ ok: true, request: { q: null } });
  });

  it('keeps the limit in range and the types to those it knows', async () => {
    expect(await ask('GET', '?q=a&limit=500&type=nonsense')).toMatchObject({
      request: { limit: LIMIT_MAX, types: [...SEARCH_TYPES] },
    });
    expect(await ask('GET', '?q=a&limit=-3&type=help&type=pages')).toMatchObject({
      request: { limit: LIMIT_DEFAULT, types: ['pages', 'help'] },
    });
  });

  it('reads a QUERY or POST body as text, JSON or a form', async () => {
    expect(
      await ask('QUERY', '', 'data entry in Jaipur', { 'content-type': 'text/plain' }),
    ).toMatchObject({
      ok: true,
      request: { q: 'data entry in Jaipur' },
    });
    expect(await ask('QUERY', '', 'walk-in in Noida')).toMatchObject({
      request: { q: 'walk-in in Noida' },
    });
    expect(
      await ask(
        'POST',
        '',
        JSON.stringify({ q: 'nurse', limit: 3, type: ['jobs'], format: 'json' }),
        {
          'content-type': 'application/json; charset=utf-8',
        },
      ),
    ).toEqual({ ok: true, request: { q: 'nurse', limit: 3, types: ['jobs'], format: 'json' } });
    expect(
      await ask('POST', '', 'q=driver&limit=2', {
        'content-type': 'application/x-www-form-urlencoded',
      }),
    ).toMatchObject({ request: { q: 'driver', limit: 2 } });
  });

  it('lets the body win over the address', async () => {
    expect(
      await ask('QUERY', '?q=old&limit=4', 'new', { 'content-type': 'text/plain' }),
    ).toMatchObject({
      request: { q: 'new', limit: 4 },
    });
  });

  it('asks for JSON by Accept too, but only when JSON is named above Markdown', async () => {
    expect(await ask('GET', '?q=a', undefined, { accept: 'application/json' })).toMatchObject({
      request: { format: 'json' },
    });
    expect(
      await ask('GET', '?q=a', undefined, { accept: 'application/json, text/plain, */*' }),
    ).toMatchObject({ request: { format: 'markdown' } });
  });

  it('refuses a body it can’t read', async () => {
    expect(await ask('POST', '', '{oops', { 'content-type': 'application/json' })).toMatchObject({
      ok: false,
      status: 400,
      code: 'BAD_JSON',
    });
    expect(await ask('POST', '', '["a"]', { 'content-type': 'application/json' })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(await ask('POST', '', '<q>a</q>', { 'content-type': 'application/xml' })).toMatchObject({
      ok: false,
      status: 415,
    });
  });

  it('refuses a body over the limit without reading it all', async () => {
    expect(
      await ask('POST', '', 'x'.repeat(MAX_BODY + 1), { 'content-type': 'text/plain' }),
    ).toMatchObject({
      ok: false,
      status: 413,
      code: 'BODY_TOO_LARGE',
    });
  });

  it('refuses a question that is too long, answering in the format asked', async () => {
    expect(await ask('GET', `?q=${'a'.repeat(QUESTION_MAX + 1)}&format=json`)).toMatchObject({
      ok: false,
      status: 400,
      code: 'QUERY_TOO_LONG',
      format: 'json',
    });
    expect((await ask('GET', `?q=${'a'.repeat(QUESTION_MAX)}`)).ok).toBe(true);
  });
});

describe('readBody', () => {
  it('stops at the limit even without a Content-Length', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 20; i += 1) controller.enqueue(new Uint8Array(1024).fill(97));
        controller.close();
      },
    });
    const request = new Request(BASE, {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as RequestInit);
    expect(await readBody(request, 4096)).toBe('too-large');
  });
});

describe('tidyQuestion', () => {
  it('drops invisible characters and runs of space', () => {
    expect(tidyQuestion(`a${String.fromCharCode(0)}  b${String.fromCharCode(0x200b)}c\n`)).toBe(
      'a b c',
    );
    expect(tidyQuestion('   ')).toBeNull();
    expect(tidyQuestion(5)).toBeNull();
  });
});
