/**
 * What a person typed in a search box, read the way search engines read it,
 * and the OpenSearch clauses that rank by it. Shared by the job, candidate
 * and company searches (services/search.service.ts).
 *
 * Operators, all optional:
 *   "full stack"      a phrase that must appear as written
 *   -php  NOT php     must not appear (also -"cold calling")
 *   +java  java AND spring   must appear
 *   java OR python    at least one of them
 *   skill:react  title:"team lead"  -company:wipro
 *                     in one field only (each search names its fields:
 *                     SearchFields.scopes); an unknown field is just words
 * Anything else is ranked, never thrown at a strict query parser: a stray
 * quote or bracket can't fail a search, and code names keep their symbols
 * ("c++", "c#", ".net", "node.js", "full-stack" are words, not operators).
 */
import { joinedNameForms } from './company-name';

/** Longest query read; the rest is ignored (a pasted job description, say). */
export const MAX_QUERY_LENGTH = 200;
/** Words ranked one by one at most; longer queries rank on their first ones. */
const MAX_WORDS = 10;

/**
 * Typos forgiven: none in words under 5 letters ("go", "qa", "web" — one
 * edit from "web" is "we", in every description), one up to 7, two from 8
 * ("devloper"). OpenSearch's plain AUTO forgives one from 3 letters.
 */
export const TYPO_FUZZINESS = 'AUTO:5,8';

/** A word or phrase asked for in one field: "skill:react", '-title:"team lead"'. */
export interface FieldedTerm {
  /** The field as typed, lower case ("skill") */
  scope: string;
  value: string;
  /** Quoted: the words as written, in that order */
  phrase: boolean;
  /** "-skill:php": must not appear there */
  exclude: boolean;
}

export interface ParsedSearch {
  /** The words to rank by, without operators: what the relevance query reads */
  text: string;
  /** Words that must each appear */
  required: string[];
  /** Phrases that must appear as written */
  phrases: string[];
  /** Words or phrases that must not appear */
  excluded: string[];
  /** Groups of alternatives: at least one of each group must appear */
  anyOf: string[][];
  /** Words asked for in one field, the search knowing that field */
  fielded: FieldedTerm[];
}

/** Control characters and smart quotes out, spaces collapsed, length capped. */
export function cleanSearchText(input: unknown): string {
  if (typeof input !== 'string') return '';
  return (
    input
      .replace(/[“”„″]/g, '"')
      .replace(/[‘’′]/g, "'")
      // Control characters (a pasted tab or newline) are spaces
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_QUERY_LENGTH)
  );
}

interface Token {
  value: string;
  phrase: boolean;
  sign: '' | '+' | '-';
  /** "skill" in "skill:react" */
  scope?: string;
}

/**
 * The query's tokens: field:value (value quoted or not), "phrases", words.
 * A field is letters only ("skill", "title"), so "10:30" and "c++:" stay words.
 */
const TOKEN_RE = /([+-]?)([A-Za-z][A-Za-z_]{1,19}):(?:"([^"]*)"|([^\s"]+))|([+-]?)"([^"]*)"|(\S+)/g;

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const re = new RegExp(TOKEN_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[2] !== undefined) {
      const quoted = m[3] !== undefined;
      const value = (quoted ? m[3] : m[4]).replace(/"/g, '').trim();
      if (value) {
        tokens.push({
          value,
          phrase: quoted,
          sign: (m[1] as Token['sign']) || '',
          scope: m[2].toLowerCase(),
        });
      }
      continue;
    }
    if (m[6] !== undefined) {
      const value = m[6].trim();
      if (value) tokens.push({ value, phrase: true, sign: (m[5] as Token['sign']) || '' });
      continue;
    }
    let word = m[7];
    let sign: Token['sign'] = '';
    // A leading + or - is an operator only before a word ("-php"), never on
    // its own and never inside one ("full-stack", "c++")
    if ((word[0] === '-' || word[0] === '+') && /[\p{L}\p{N}]/u.test(word.slice(1, 2))) {
      sign = word[0] as Token['sign'];
      word = word.slice(1);
    }
    // A quote left unclosed is just a quote
    word = word.replace(/"/g, '');
    if (word && /[\p{L}\p{N}#+]/u.test(word)) tokens.push({ value: word, phrase: false, sign });
  }
  return tokens;
}

/**
 * The query read into what to rank by and what each operator asks for.
 * `scopes`: the fields this search knows ("skill", "title"…); a field it
 * doesn't know ("http://…", "skils:react") is read as ordinary words.
 */
export function parseSearch(input: unknown, scopes?: ReadonlySet<string>): ParsedSearch {
  const cleaned = cleanSearchText(input);
  const raw = tokenize(cleaned);
  // An unknown field is words: "skils:react" searches "skils" and "react"
  const tokens: Token[] = [];
  for (const t of raw) {
    if (t.scope && !scopes?.has(t.scope)) {
      tokens.push({ value: t.scope, phrase: false, sign: t.sign });
      tokens.push({ value: t.value, phrase: t.phrase, sign: t.sign });
    } else tokens.push(t);
  }
  const parsed: ParsedSearch = {
    text: '',
    required: [],
    phrases: [],
    excluded: [],
    anyOf: [],
    fielded: [],
  };
  const ranked: string[] = [];
  const isOp = (t: Token | undefined, op: string) =>
    Boolean(t && !t.phrase && !t.scope && t.value === op);

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.scope) {
      parsed.fielded.push({
        scope: t.scope,
        value: t.value,
        phrase: t.phrase || t.value.includes(' '),
        exclude: t.sign === '-' || isOp(tokens[i - 1], 'NOT'),
      });
      continue;
    }
    if (isOp(t, 'AND') || isOp(t, 'OR')) continue; // read with their neighbours below
    if (isOp(t, 'NOT')) {
      const next = tokens[i + 1];
      if (next && !next.scope && !isOp(next, 'AND') && !isOp(next, 'OR') && !isOp(next, 'NOT')) {
        parsed.excluded.push(next.value);
        i++;
      }
      // "NOT skill:php" is read with the fielded term (above)
      continue;
    }
    if (t.sign === '-') {
      parsed.excluded.push(t.value);
      continue;
    }

    // An OR chain: "java OR python OR go"
    if (
      isOp(tokens[i + 1], 'OR') &&
      tokens[i + 2] &&
      !tokens[i + 2].scope &&
      !isOp(tokens[i + 2], 'NOT')
    ) {
      const group = [t.value];
      let j = i + 1;
      while (
        isOp(tokens[j], 'OR') &&
        tokens[j + 1] &&
        !tokens[j + 1].scope &&
        !isOp(tokens[j + 1], 'NOT')
      ) {
        group.push(tokens[j + 1].value);
        j += 2;
      }
      parsed.anyOf.push(group);
      i = j - 1;
      continue;
    }

    const andBefore = isOp(tokens[i - 1], 'AND');
    const andAfter = isOp(tokens[i + 1], 'AND');
    if (t.phrase) parsed.phrases.push(t.value);
    else if (t.sign === '+' || andBefore || andAfter) parsed.required.push(t.value);
    ranked.push(t.value);
  }

  parsed.text = ranked.join(' ').trim();
  return parsed;
}

/** Whether the query used any operator (and so isn't plain words). */
export const hasOperators = (p: ParsedSearch) =>
  p.required.length + p.phrases.length + p.excluded.length + p.anyOf.length + p.fielded.length > 0;

/** The query's words, at most MAX_WORDS of them. */
export function searchWords(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w && /[\p{L}\p{N}#+]/u.test(w))
    .slice(0, MAX_WORDS);
}

/** Where a search looks for its words, with boosts ("title^3"). */
export interface SearchFields {
  /** Fields a phrase is matched on as written (exact words), e.g. title */
  phrase: string[];
  /** The fields that say what a result is (title, skills, name) */
  primary: string[];
  /** Every searchable field */
  all: string[];
  /** Text fields typos are forgiven on (no edge n-grams: they'd match noise) */
  fuzzy: string[];
  /** A text field the last word is completed on ("web dev" → "web developer") */
  prefix?: string;
  /** An edge n-gram field matching partial words */
  partial?: string;
  /**
   * A keyword field holding the whole name ("title.keyword"): typing it
   * exactly ("Web Developer", "Infosys") ranks that result first.
   */
  exactKeyword?: string;
  /** The fields "scope:value" searches, by the scope's names ("skill", "skills") */
  scopes?: Record<string, string[]>;
  /**
   * Name fields where words typed apart may be written together: "JP Morgan"
   * finds "JPMorgan Chase" (lib/company-name.ts joinedNameForms).
   */
  joined?: string[];
}

type Clause = Record<string, unknown>;

/**
 * Ranking by the words, best evidence first:
 *  1. the words as a phrase in the title or name;
 *  2. all of them in one main field;
 *  3. every word somewhere, a typo forgiven in longer words;
 *  4. most of them (all when there are two or fewer) anywhere;
 *  5. the same, forgiving typos;
 *  6. where the search has name fields (`joined`), words typed apart written
 *     together there ("jp morgan" → "JPMorgan Chase"), any other word typed
 *     anywhere.
 * A result must meet one of them, so "web developer" doesn't bring every job
 * that only says "developer". `requireAll` makes 4 and 5 ask for every word.
 * Then, only adding to a result that already matched: the whole name typed
 * exactly, the last word completed, and partial words. They can't match on
 * their own any more: "java" brought every JavaScript job with them.
 */
export function relevanceQuery(
  text: string,
  fields: SearchFields,
  opts: { requireAll?: boolean } = {}
): Clause {
  const words = searchWords(text);
  const msm = opts.requireAll ? '100%' : '2<75%';
  const core: Clause[] = [
    { multi_match: { query: text, type: 'phrase', fields: fields.phrase, slop: 1, boost: 10 } },
    {
      multi_match: {
        query: text,
        type: 'best_fields',
        fields: fields.primary,
        operator: 'and',
        boost: 5,
      },
    },
    {
      multi_match: {
        query: text,
        type: 'best_fields',
        fields: fields.all,
        minimum_should_match: msm,
        boost: 1.5,
      },
    },
    {
      multi_match: {
        query: text,
        type: 'best_fields',
        fields: fields.fuzzy,
        fuzziness: TYPO_FUZZINESS,
        prefix_length: 1,
        max_expansions: 20,
        minimum_should_match: msm,
        boost: 0.6,
      },
    },
  ];
  if (words.length > 1) {
    core.push({
      bool: {
        must: words.map((w) => ({
          multi_match: {
            query: w,
            type: 'best_fields',
            fields: fields.all,
            // Short words are often names of things ("go", "c", "qa"): exact only
            fuzziness: TYPO_FUZZINESS,
            prefix_length: 1,
            max_expansions: 20,
          },
        })),
        boost: 3,
      },
    });
  }
  if (fields.joined?.length) {
    for (const { form, rest } of joinedNameForms(words)) {
      const named = { multi_match: { query: form, type: 'best_fields', fields: fields.joined } };
      core.push(
        rest.length === 0
          ? { multi_match: { ...named.multi_match, boost: 4 } }
          : {
              bool: {
                must: [
                  named,
                  ...rest.map((w) => ({
                    multi_match: {
                      query: w,
                      type: 'best_fields',
                      fields: fields.all,
                      fuzziness: TYPO_FUZZINESS,
                      prefix_length: 1,
                      max_expansions: 20,
                    },
                  })),
                ],
                boost: 4,
              },
            }
      );
    }
  }
  const boosts: Clause[] = [];
  if (fields.exactKeyword) {
    boosts.push({
      term: { [fields.exactKeyword]: { value: text, case_insensitive: true, boost: 6 } },
    });
  }
  if (fields.prefix && text.length >= 3) {
    boosts.push({
      match_phrase_prefix: { [fields.prefix]: { query: text, max_expansions: 30, boost: 2 } },
    });
  }
  if (fields.partial) {
    boosts.push({ match: { [fields.partial]: { query: text, operator: 'and', boost: 0.8 } } });
  }
  const matched = { bool: { should: core, minimum_should_match: 1 } };
  return boosts.length ? { bool: { must: [matched], should: boosts } } : matched;
}

/**
 * Any of the words, typos forgiven: what a search falls back to when the
 * whole query finds nothing (the results then say so).
 */
export function relaxedQuery(text: string, fields: SearchFields): Clause {
  return {
    multi_match: {
      query: text,
      type: 'best_fields',
      fields: fields.all,
      fuzziness: TYPO_FUZZINESS,
      prefix_length: 1,
      max_expansions: 20,
      operator: 'or',
    },
  };
}

/** One word or phrase anywhere in the fields, every word of it required. */
function wordOrPhrase(value: string, fields: string[], phraseFields: string[]): Clause {
  return value.includes(' ')
    ? { multi_match: { query: value, type: 'phrase', fields: phraseFields } }
    : { multi_match: { query: value, type: 'best_fields', fields, operator: 'and' } };
}

/** A fielded term's clause: its words in that field, a typo forgiven in longer ones. */
function fieldedClause(term: FieldedTerm, fields: string[]): Clause {
  if (term.phrase) return { multi_match: { query: term.value, type: 'phrase', fields, slop: 1 } };
  return {
    multi_match: {
      query: term.value,
      type: 'best_fields',
      fields,
      operator: 'and',
      ...(term.exclude || term.value.length < 5
        ? {}
        : { fuzziness: TYPO_FUZZINESS, prefix_length: 1, max_expansions: 20 }),
    },
  };
}

/** The clauses the operators ask for: what must, and must not, appear. */
export function operatorClauses(
  parsed: ParsedSearch,
  fields: SearchFields
): { must: Clause[]; mustNot: Clause[] } {
  const phraseFields = fields.all;
  const must: Clause[] = [];
  for (const w of parsed.required) must.push(wordOrPhrase(w, fields.all, phraseFields));
  for (const p of parsed.phrases) {
    must.push({ multi_match: { query: p, type: 'phrase', fields: phraseFields } });
  }
  for (const group of parsed.anyOf) {
    must.push({
      bool: {
        should: group.map((v) => wordOrPhrase(v, fields.all, phraseFields)),
        minimum_should_match: 1,
      },
    });
  }
  const mustNot = parsed.excluded.map((v) => wordOrPhrase(v, fields.all, phraseFields));
  for (const term of parsed.fielded) {
    const scoped = fields.scopes?.[term.scope];
    if (!scoped?.length) continue;
    (term.exclude ? mustNot : must).push(fieldedClause(term, scoped));
  }
  return { must, mustNot };
}

/**
 * The full text part of a search: ranking by the words plus what the
 * operators ask for. `query` is null when there's nothing to rank by (only
 * exclusions, or nothing at all); `highlight` is what results are marked by.
 */
export function textQuery(
  input: unknown,
  fields: SearchFields,
  opts: { requireAll?: boolean; relaxed?: boolean } = {}
): { query: Clause | null; mustNot: Clause[]; highlight: Clause | null; parsed: ParsedSearch } {
  const parsed = parseSearch(input, new Set(Object.keys(fields.scopes ?? {})));
  const { must, mustNot } = operatorClauses(parsed, fields);
  const ranking = parsed.text
    ? opts.relaxed
      ? relaxedQuery(parsed.text, fields)
      : relevanceQuery(parsed.text, fields, opts)
    : null;
  // The OR groups rank too: their words aren't in `text`
  const anyOfText = parsed.anyOf.flat().join(' ');
  const parts = [...(ranking ? [ranking] : []), ...must];
  const query =
    parts.length === 0 ? null : parts.length === 1 ? parts[0] : { bool: { must: parts } };
  const highlightParts = [
    ...(ranking ? [ranking] : []),
    ...must,
    ...(anyOfText ? [relaxedQuery(anyOfText, fields)] : []),
  ];
  return {
    query,
    mustNot,
    highlight: highlightParts.length ? { bool: { should: highlightParts } } : null,
    parsed,
  };
}

/** Code names the index writes as words (see `tech_symbols`), back as people write them. */
const SYMBOL_WORDS: Record<string, string> = {
  cplusplus: 'c++',
  csharp: 'c#',
  fsharp: 'f#',
  dotnet: '.net',
  aspnet: 'asp.net',
  nodejs: 'node.js',
  nextjs: 'next.js',
  vuejs: 'vue.js',
  reactjs: 'react.js',
  expressjs: 'express.js',
  nestjs: 'nest.js',
  uiux: 'ui/ux',
  cicd: 'ci/cd',
};

/**
 * A suggested correction in the person's own writing: the words they typed
 * kept as typed (case and all), only the corrected ones replaced.
 */
export function inTheirWords(typed: string, suggestion: string): string {
  const fixed = suggestion
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SYMBOL_WORDS[w] ?? w);
  const theirs = typed.split(/\s+/).filter(Boolean);
  if (fixed.length !== theirs.length) return fixed.join(' ');
  return theirs
    .map((w, i) => (w.toLowerCase() === fixed[i].toLowerCase() ? w : fixed[i]))
    .join(' ');
}
