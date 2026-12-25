/**
 * What Postgres answers when nothing is in any table: no rows for a list, and
 * for totals the one row it always gives, its counts 0 and the rest null. That
 * is enough to run every report without a database, and each query asked is
 * kept, so its tables and columns can be checked against the schema.
 */
import { Prisma } from '@prisma/client';

export const asked: string[] = [];

const TOTAL = /\b(COUNT|SUM|AVG|MIN|MAX|BOOL_OR|PERCENTILE_CONT)\s*\(/i;

/** The same length, with everything inside brackets or quotes blanked out */
function outside(sql: string): string {
  let depth = 0;
  let quote = '';
  let out = '';
  for (let i = 0; i < sql.length; i += 1) {
    const c = sql[i];
    if (quote) {
      if (c === quote) quote = '';
      out += depth === 0 ? c : ' ';
      continue;
    }
    if (c === "'" || c === '"') quote = c;
    if (c === ')') depth -= 1;
    out += depth === 0 && c !== '(' && c !== ')' ? c : ' ';
    if (c === '(') depth += 1;
  }
  return out;
}

/** A column without the queries inside it: their totals aren't this query's */
function own(column: string): string {
  let text = column;
  for (let at = text.search(/\(\s*SELECT\b/i); at >= 0; at = text.search(/\(\s*SELECT\b/i)) {
    let depth = 0;
    let end = at;
    do {
      if (text[end] === '(') depth += 1;
      if (text[end] === ')') depth -= 1;
      end += 1;
    } while (depth > 0 && end < text.length);
    text = `${text.slice(0, at)} ${text.slice(end)}`;
  }
  return text;
}

export function emptyAnswer(query: string): Array<Record<string, number | null>> {
  const sql = query.replace(/--[^\n]*/g, '');
  const top = outside(sql);
  const start = top.toUpperCase().lastIndexOf('SELECT') + 'SELECT'.length;
  const from = top.slice(start).search(/(?<!DISTINCT\s)\bFROM\b/i);
  const end = from < 0 ? sql.length : start + from;
  if (/\bGROUP\s+BY\b/i.test(top.slice(end))) return [];

  const columns: string[] = [];
  let begun = start;
  for (let i = start; i <= end; i += 1) {
    if (i < end && top[i] !== ',') continue;
    columns.push(sql.slice(begun, i));
    begun = i + 1;
  }
  // "FROM (SELECT 1) one": a row there always is
  const always = from < 0 || /^FROM\s*\(\s*SELECT 1\s*\)/i.test(sql.slice(end));
  if (!always && !columns.some((c) => TOTAL.test(own(c)))) return [];
  return [
    Object.fromEntries(
      columns.map((c) => [
        /"(\w+)"\s*$/.exec(c)?.[1] ?? '',
        /\bCOUNT\s*\(|\bCOALESCE\s*\([\s\S]*,\s*0\s*\)/i.test(c) ? 0 : null,
      ])
    ),
  ];
}

const model = {
  findMany: async () => [],
  findFirst: async () => null,
  findUnique: async () => null,
  groupBy: async () => [],
  count: async () => 0,
  aggregate: async () => ({ _count: 0, _sum: {}, _avg: {}, _min: {}, _max: {} }),
};

/** In place of config/prisma */
export function emptyPrisma() {
  const queryRaw = async (query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]) => {
    const q = 'raw' in query ? Prisma.sql(query, ...values) : query;
    const text = q.strings.join('?');
    asked.push(text);
    return emptyAnswer(text);
  };
  const others: Record<string, unknown> = {
    $queryRaw: queryRaw,
    $transaction: (all: Array<Promise<unknown>>) => Promise.all(all),
    // Awaited, it isn't a promise
    then: undefined,
  };
  const prisma = new Proxy(
    {},
    { get: (_target, name: string) => (name in others ? others[name] : model) }
  );
  return { __esModule: true, prisma, default: prisma };
}
