/**
 * An agent's question, read (services/agent-search/query.ts, 8 Dec 2026):
 * tidied, limited, and a place at its end split off when the place search
 * knows it as a town or wider.
 */
const mockPlaces = jest.fn();
jest.mock('../../places/locate', () => ({
  placesInText: (text: string) => mockPlaces(text),
}));

import {
  AGENT_LIMIT_DEFAULT,
  AGENT_LIMIT_MAX,
  AGENT_QUERY_MAX,
  AGENT_SOURCES,
  questionKey,
  readAgentQuery,
  readLimit,
  readSources,
  splitPlace,
  tidyQuestion,
} from '../query';

const at = (level: string) => ({ places: [{ id: 'p', level, name: 'P' }], remote: false });
const nowhere = { places: [], remote: false };

beforeEach(() => {
  mockPlaces.mockReset();
  mockPlaces.mockReturnValue(nowhere);
});

describe('tidyQuestion', () => {
  it('drops control and invisible characters and keeps one space between words', () => {
    const nul = String.fromCharCode(0);
    const zeroWidth = String.fromCharCode(0x200b);
    const rtl = String.fromCharCode(0x202e);
    expect(tidyQuestion(`  python${nul}  dev${zeroWidth}eloper \n\t in ${rtl}Pune  `)).toBe(
      'python dev eloper in Pune'
    );
  });

  it('gives nothing for no text', () => {
    expect(tidyQuestion(undefined)).toBeNull();
    expect(tidyQuestion(42)).toBeNull();
    expect(tidyQuestion('   ')).toBeNull();
    expect(tidyQuestion(['a'])).toBeNull();
  });

  it('keeps every script', () => {
    expect(tidyQuestion('पुणे में नौकरी')).toBe('पुणे में नौकरी');
  });
});

describe('readLimit and readSources', () => {
  it('takes 1 to the most, the default for anything else', () => {
    expect(readLimit(undefined)).toBe(AGENT_LIMIT_DEFAULT);
    expect(readLimit('5')).toBe(5);
    // 50 since 11 Dec 2026 (20 before)
    expect(AGENT_LIMIT_MAX).toBe(50);
    expect(readLimit('50')).toBe(50);
    expect(readLimit('500')).toBe(AGENT_LIMIT_MAX);
    for (const bad of ['0', '-1', 'abc', '1e3', '2.5', '', ' ']) {
      expect(readLimit(bad)).toBe(AGENT_LIMIT_DEFAULT);
    }
  });

  it('keeps the sources named, in their own order; every one when none is known', () => {
    expect(readSources('companies, JOBS')).toEqual(['jobs', 'companies']);
    expect(readSources('nonsense')).toEqual([...AGENT_SOURCES]);
    expect(readSources(undefined)).toEqual([...AGENT_SOURCES]);
  });

  it('reads "none" as no source: a question only to be counted (8 Dec 2026)', () => {
    expect(readSources('none')).toEqual([]);
    expect(readSources(' NONE ')).toEqual([]);
    // Only on its own: with a real source it means nothing
    expect(readSources('none,jobs')).toEqual(['jobs']);
  });
});

describe('splitPlace', () => {
  it('splits off a known town at the end', () => {
    mockPlaces.mockReturnValue(at('city'));
    expect(splitPlace('python developer jobs in Pune')).toEqual({
      words: 'python developer jobs',
      place: 'Pune',
    });
    expect(mockPlaces).toHaveBeenCalledWith('Pune');
  });

  it('takes the last "in", so a field named first stays in the words', () => {
    mockPlaces.mockImplementation((text: string) => (text === 'Pune' ? at('city') : nowhere));
    expect(splitPlace('jobs in IT in Pune')).toEqual({ words: 'jobs in IT', place: 'Pune' });
  });

  it('understands near, at and around, and a question mark', () => {
    mockPlaces.mockReturnValue(at('locality'));
    expect(splitPlace('walk-in interviews near Andheri?')).toEqual({
      words: 'walk-in interviews',
      place: 'Andheri',
    });
  });

  it('keeps the words whole when the place search doesn’t know the place', () => {
    expect(splitPlace('jobs in marketing')).toEqual({ words: 'jobs in marketing', place: null });
  });

  it('never takes a village (they share words with jobs), nor a long phrase', () => {
    mockPlaces.mockReturnValue(at('village'));
    expect(splitPlace('jobs in sales')).toEqual({ words: 'jobs in sales', place: null });
    mockPlaces.mockReturnValue(at('city'));
    expect(splitPlace('jobs in one two three four five six').place).toBeNull();
  });

  it('keeps the words whole when the place search fails', () => {
    mockPlaces.mockImplementation(() => {
      throw new Error('no model');
    });
    expect(splitPlace('jobs in Pune')).toEqual({ words: 'jobs in Pune', place: null });
  });

  it('needs words before the place', () => {
    mockPlaces.mockReturnValue(at('city'));
    expect(splitPlace('in Pune')).toEqual({ words: 'in Pune', place: null });
  });
});

describe('readAgentQuery', () => {
  it('reads a question', () => {
    mockPlaces.mockReturnValue(at('city'));
    const read = readAgentQuery({ q: ' data entry in Jaipur ', limit: '5', sources: 'jobs' });
    expect(read).toEqual({
      ok: true,
      query: {
        q: 'data entry in Jaipur',
        words: 'data entry',
        place: 'Jaipur',
        limit: 5,
        sources: ['jobs'],
      },
    });
  });

  it('takes the first of a repeated q', () => {
    const read = readAgentQuery({ q: ['first', 'second'] });
    expect(read.ok && read.query.q).toBe('first');
  });

  it('refuses no question, and one that is too long', () => {
    expect(readAgentQuery({})).toMatchObject({ ok: false, code: 'QUERY_MISSING' });
    expect(readAgentQuery({ q: '  ' })).toMatchObject({ ok: false, code: 'QUERY_MISSING' });
    expect(readAgentQuery({ q: 'a'.repeat(AGENT_QUERY_MAX) }).ok).toBe(true);
    expect(readAgentQuery({ q: 'a'.repeat(AGENT_QUERY_MAX + 1) })).toMatchObject({
      ok: false,
      code: 'QUERY_TOO_LONG',
    });
  });
});

describe('questionKey', () => {
  it('names the same question the same, however it was spaced or cased', () => {
    const a = readAgentQuery({ q: 'Python  Developer', sources: 'companies,jobs' });
    const b = readAgentQuery({ q: 'python developer', sources: 'jobs,companies' });
    if (!a.ok || !b.ok) throw new Error('unread');
    expect(questionKey(a.query)).toBe(questionKey(b.query));
    const c = readAgentQuery({ q: 'python developer', limit: '3' });
    if (!c.ok) throw new Error('unread');
    expect(questionKey(c.query)).not.toBe(questionKey(a.query));
  });
});
