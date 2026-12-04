/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';

/**
 * A small in-memory stand-in for the database, for the community feed's
 * tests. It keeps the three things that code relies on: transactions run one
 * at a time (as two that lock the same post do), one that fails leaves
 * nothing behind, and `updateMany` changes only rows that still match.
 *
 * Not a copy of Postgres: the queries it doesn't know throw, so a test can't
 * pass by accident.
 */

export type Row = Record<string, any>;

const OPERATORS: Record<string, (value: any, arg: any) => boolean> = {
  equals: (v, a) => matches(v, a),
  // As in SQL, "not X" leaves out empty values too
  not: (v, a) => (a === null ? v != null : v != null && !matches(v, a)),
  in: (v, a) => a.some((x: any) => matches(v, x)),
  notIn: (v, a) => v != null && !a.some((x: any) => matches(v, x)),
  lt: (v, a) => v != null && v < a,
  lte: (v, a) => v != null && v <= a,
  gt: (v, a) => v != null && v > a,
  gte: (v, a) => v != null && v >= a,
  has: (v, a) => Array.isArray(v) && v.includes(a),
  hasSome: (v, a) => Array.isArray(v) && a.some((x: any) => v.includes(x)),
  contains: (v, a) => typeof v === 'string' && v.includes(a),
  startsWith: (v, a) => typeof v === 'string' && v.startsWith(a),
  // None of its related rows match: `sources: { none: {} }`
  none: (v, a) => !(v ?? []).some((x: Row) => rowMatches(x, a)),
};

function matches(value: any, want: any): boolean {
  if (want === undefined) return true;
  if (want === null) return value === null || value === undefined;
  if (want instanceof Date) return value instanceof Date && value.getTime() === want.getTime();
  if (typeof want === 'object') {
    return Object.entries(want).every(([op, arg]) => {
      const test = OPERATORS[op];
      if (!test) throw new Error(`The fake database doesn't know "${op}"`);
      return arg === undefined || test(value, arg);
    });
  }
  return value === want;
}

function rowMatches(row: Row, where: Row | undefined): boolean {
  return Object.entries(where ?? {}).every(([key, want]) => {
    if (want === undefined) return true;
    if (key === 'AND') {
      return (Array.isArray(want) ? want : [want]).every((w: Row) => rowMatches(row, w));
    }
    if (key === 'OR') return want.some((w: Row) => rowMatches(row, w));
    if (key === 'NOT') return !rowMatches(row, want);
    // A unique pair: { postId_number: { postId, number } }
    if (key.includes('_') && want && typeof want === 'object' && !(key in row)) {
      return rowMatches(row, want);
    }
    return matches(row[key], want);
  });
}

function changed(row: Row, data: Row): Row {
  const next = { ...row };
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (value === Prisma.DbNull || value === Prisma.JsonNull) next[key] = null;
    else if (value && typeof value === 'object' && 'increment' in value) {
      next[key] = (row[key] ?? 0) + value.increment;
    } else if (value && typeof value === 'object' && 'decrement' in value) {
      next[key] = (row[key] ?? 0) - value.decrement;
    } else next[key] = value;
  }
  if ('updatedAt' in row && data.updatedAt === undefined) next.updatedAt = new Date();
  return next;
}

/** Its own copy of a row. In Jest, structuredClone's dates aren't `instanceof Date`. */
function copy<T>(value: T): T {
  if (value instanceof Date) return new Date(value) as T;
  if (Array.isArray(value)) return value.map(copy) as T;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, copy(v)])) as T;
  }
  return value;
}

/** Only the columns asked for, as from the real one */
function pick<T extends Row | null>(row: T, select: Row | undefined): T {
  if (!row || !select) return row;
  return Object.fromEntries(Object.entries(row).filter(([key]) => select[key])) as T;
}

type OrderBy = Row | Row[] | undefined;

function sorted(rows: Row[], orderBy: OrderBy): Row[] {
  const keys = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : []).flatMap((o) =>
    Object.entries(o).map(([key, dir]) => ({
      key,
      sign: (typeof dir === 'object' ? (dir as Row).sort : dir) === 'desc' ? -1 : 1,
    }))
  );
  return [...rows].sort((a, b) => {
    for (const { key, sign } of keys) {
      const [x, y] = [a[key], b[key]];
      if (x == null && y == null) continue;
      if (x == null) return 1;
      if (y == null) return -1;
      if (x < y) return -sign;
      if (x > y) return sign;
    }
    return 0;
  });
}

/** One table: its rows, and the client's methods for it. */
export function table(defaults: () => Row) {
  let rows: Row[] = [];
  const find = (where: Row) => rows.find((r) => rowMatches(r, where));
  const add = (data: Row): Row => {
    const row = changed({ ...defaults() }, data);
    if (row.id !== undefined && rows.some((r) => r.id === row.id)) {
      throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['id'] },
      });
    }
    rows.push(row);
    return row;
  };
  return {
    rows: () => rows,
    replace: (next: Row[]) => {
      rows = next;
    },
    client: {
      findUnique: jest.fn(async ({ where, select }: Row) =>
        copy(pick(find(where) ?? null, select))
      ),
      findUniqueOrThrow: jest.fn(async ({ where, select }: Row) => {
        const row = find(where);
        if (!row) throw new Error('Not found');
        return copy(pick(row, select));
      }),
      findFirst: jest.fn(async ({ where, orderBy, select }: Row = {}) =>
        copy(
          pick(
            sorted(
              rows.filter((r) => rowMatches(r, where)),
              orderBy
            )[0] ?? null,
            select
          )
        )
      ),
      findMany: jest.fn(async ({ where, orderBy, take, skip, select }: Row = {}) =>
        sorted(
          rows.filter((r) => rowMatches(r, where)),
          orderBy
        )
          .slice(skip ?? 0, take === undefined ? undefined : (skip ?? 0) + take)
          .map((row) => copy(pick(row, select)))
      ),
      count: jest.fn(
        async ({ where }: Row = {}) => rows.filter((r) => rowMatches(r, where)).length
      ),
      aggregate: jest.fn(async ({ where, _max = {}, _sum = {} }: Row) => {
        const found = rows.filter((r) => rowMatches(r, where));
        const most = (key: string) =>
          found.reduce(
            (max, r) => (r[key] != null && (max == null || r[key] > max) ? r[key] : max),
            null
          );
        return {
          _max: Object.fromEntries(Object.keys(_max).map((key) => [key, most(key)])),
          _sum: sums(found, _sum),
        };
      }),
      create: jest.fn(async ({ data }: Row) => copy(add(data))),
      createMany: jest.fn(async ({ data, skipDuplicates }: Row) => {
        // A shared link's code is the only unique value that's saved this way
        const fresh = (data as Row[]).filter(
          (d) => !skipDuplicates || !rows.some((r) => r.code !== undefined && r.code === d.code)
        );
        fresh.forEach(add);
        return { count: fresh.length };
      }),
      update: jest.fn(async ({ where, data }: Row) => {
        const i = rows.findIndex((r) => rowMatches(r, where));
        if (i === -1) throw new Error('Not found');
        rows[i] = changed(rows[i], data);
        return copy(rows[i]);
      }),
      updateMany: jest.fn(async ({ where, data }: Row) => {
        let count = 0;
        rows = rows.map((r) => {
          if (!rowMatches(r, where)) return r;
          count += 1;
          return changed(r, data);
        });
        return { count };
      }),
      upsert: jest.fn(async ({ where, create, update }: Row) => {
        const i = rows.findIndex((r) => rowMatches(r, where));
        if (i === -1) return copy(add(create));
        rows[i] = changed(rows[i], update);
        return copy(rows[i]);
      }),
      delete: jest.fn(async ({ where }: Row) => {
        const row = find(where);
        if (!row) throw new Error('Not found');
        rows = rows.filter((r) => r !== row);
        return copy(row);
      }),
      deleteMany: jest.fn(async ({ where }: Row = {}) => {
        const kept = rows.filter((r) => !rowMatches(r, where));
        const count = rows.length - kept.length;
        rows = kept;
        return { count };
      }),
      groupBy: jest.fn(async () => []),
    },
  };
}

/** Some rows' totals; null for none, as in SQL */
const sums = (rows: Row[], keys: Row): Row =>
  Object.fromEntries(
    Object.keys(keys).map((key) => [
      key,
      rows.length > 0 ? rows.reduce((total, r) => total + (r[key] ?? 0), 0) : null,
    ])
  );

/** Rows in groups, as `groupBy` gives them: counted, with any sums it's asked for */
export function countGroups(
  rows: Row[],
  { by, where, _sum = {}, orderBy, skip, take }: Row
): Row[] {
  const groups = new Map<string, Row[]>();
  for (const row of rows.filter((r) => rowMatches(r, where))) {
    const key = JSON.stringify(by.map((name: string) => row[name]));
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const found = [...groups.values()].map((group) => ({
    ...Object.fromEntries(by.map((name: string) => [name, group[0][name]])),
    _count: { _all: group.length },
    _sum: sums(group, _sum),
  }));
  // { _sum: { views: 'desc' } } sorts by a total
  const [first] = Array.isArray(orderBy) ? orderBy : [];
  const [total, dir] = Object.entries(first?._sum ?? {})[0] ?? [];
  if (total) {
    found.sort(
      (a: Row, b: Row) =>
        (dir === 'desc' ? -1 : 1) * (a._sum[total] - b._sum[total]) ||
        (a[by[0]] < b[by[0]] ? -1 : 1)
    );
  }
  return found.slice(skip ?? 0, (skip ?? 0) + (take ?? Infinity));
}

const now = () => new Date();
let lastNumber = 1000;

/** Every community table, and what their code needs from the others. */
export function fakeDb() {
  const tables = {
    communityPost: table(() => ({
      id: randomUUID(),
      number: (lastNumber += 1),
      slug: null,
      status: 'DRAFT',
      version: 1,
      pending: null,
      pendingAt: null,
      pendingById: null,
      publishedAt: null,
      publishedById: null,
      feedAt: null,
      repostedAt: null,
      editedAt: null,
      pinnedAt: null,
      endsAt: null,
      closedAt: null,
      closedReason: null,
      archiveDueAt: null,
      scheduledAt: null,
      scheduledById: null,
      scheduleProblem: null,
      scheduleNote: null,
      archivedAt: null,
      archivedFrom: null,
      trashedAt: null,
      trashedFrom: null,
      hiddenByReportsAt: null,
      contactConsentAt: null,
      contactConsentById: null,
      overrideReason: null,
      overriddenById: null,
      overriddenAt: null,
      shareImages: null,
      importId: null,
      mediaIds: [],
      usefulCount: 0,
      notUsefulCount: 0,
      createdById: null,
      updatedById: null,
      createdAt: now(),
      updatedAt: now(),
    })),
    communityPostVersion: table(() => ({ id: randomUUID(), changed: [], createdAt: now() })),
    communityRequirement: table(() => ({})),
    communityRequirementRole: table(() => ({ id: randomUUID() })),
    communityPostContact: table(() => ({ id: randomUUID() })),
    communityMedia: table(() => ({
      id: randomUUID(),
      postId: null,
      status: 'READY',
      storedBytes: 0,
      detachedAt: null,
      deleteAfter: null,
      createdAt: now(),
      updatedAt: now(),
    })),
    communityPollOption: table(() => ({ id: randomUUID(), voteCount: 0 })),
    communityPollVote: table(() => ({ id: randomUUID(), createdAt: now(), updatedAt: now() })),
    communityReaction: table(() => ({
      id: randomUUID(),
      reason: null,
      createdAt: now(),
      updatedAt: now(),
    })),
    communityShare: table(() => ({ id: randomUUID(), openCount: 0, byStaff: false })),
    communityPostDaily: table(() => ({})),
    communityReport: table(() => ({
      id: randomUUID(),
      status: 'OPEN',
      outcome: null,
      note: null,
      handledById: null,
      handledAt: null,
      createdAt: now(),
    })),
    communityBlockedContact: table(() => ({ id: randomUUID(), createdAt: now() })),
    communityFeedback: table(() => ({ id: randomUUID(), filtered: false, createdAt: now() })),
    communityPublisher: table(() => ({ id: randomUUID(), useCount: 0, lastUsedAt: null })),
    communityImport: table(() => ({
      id: randomUUID(),
      name: '',
      status: 'ADDING',
      options: null,
      result: null,
      error: null,
      createdById: null,
      startedAt: null,
      finishedAt: null,
      clearedAt: null,
      createdAt: now(),
      updatedAt: now(),
    })),
    communityImportSource: table(() => ({ id: randomUUID(), size: 0, data: null, setup: null })),
    communityImportItem: table(() => ({
      id: randomUUID(),
      sourceRef: null,
      rawText: null,
      selected: true,
      duplicateOf: null,
      postId: null,
      error: null,
      mediaIds: [],
      updatedAt: now(),
    })),
    systemConfig: table(() => ({ id: randomUUID(), createdAt: now(), updatedAt: now() })),
    user: table(() => ({ id: randomUUID() })),
    auditLog: table(() => ({ id: randomUUID(), createdAt: now() })),
  };

  // A poll comes with its options
  const polls = table(() => ({
    id: randomUUID(),
    multiple: false,
    closesAt: null,
    closedAt: null,
    voterCount: 0,
  }));
  const withOptions = (poll: Row | null) =>
    poll && {
      ...poll,
      options: sorted(
        tables.communityPollOption.rows().filter((o) => o.pollId === poll.id),
        { position: 'asc' }
      ).map(copy),
    };
  const communityPoll = {
    ...polls.client,
    findUnique: jest.fn(async ({ where }: Row) =>
      withOptions(await polls.client.findUnique({ where }))
    ),
    findMany: jest.fn(async ({ select: _, ...args }: Row) =>
      (await polls.client.findMany(args)).map((poll: Row) => withOptions(poll))
    ),
    create: jest.fn(async ({ data }: Row) => {
      const { options, ...poll } = data;
      const row = await polls.client.create({ data: poll });
      await tables.communityPollOption.client.createMany({
        data: options.create.map((o: Row) => ({ ...o, pollId: row.id })),
      });
      return withOptions(row);
    }),
  };

  // A batch comes with its files and texts
  const batches = ({ where, orderBy }: Row = {}) =>
    sorted(
      tables.communityImport
        .rows()
        .map((batch) => ({
          ...copy(batch),
          sources: sorted(
            tables.communityImportSource.rows().filter((s) => s.importId === batch.id),
            { position: 'asc' }
          ).map(copy),
        }))
        .filter((batch) => rowMatches(batch, where)),
      orderBy
    );
  const communityImport = {
    ...tables.communityImport.client,
    findUnique: jest.fn(async (args: Row) => batches(args)[0] ?? null),
    findFirst: jest.fn(async (args: Row) => batches(args)[0] ?? null),
    findMany: jest.fn(async (args: Row = {}) =>
      batches(args).slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? Infinity))
    ),
    count: jest.fn(async (args: Row) => batches(args).length),
  };
  const communityImportItem = {
    ...tables.communityImportItem.client,
    groupBy: jest.fn(async (args: Row) => countGroups(tables.communityImportItem.rows(), args)),
  };

  const all = { ...tables, communityPoll: polls };
  /** Raw SQL that was run, as one line, with the values it was given */
  const executed: Array<{ sql: string; values: any[] }> = [];

  /** The text and values of a tagged query, with any pieces put into it */
  const flatten = (strings: TemplateStringsArray | Prisma.Sql, values: any[]) => {
    const sql = 'raw' in strings ? Prisma.sql(strings as any, ...values) : (strings as Prisma.Sql);
    return {
      sql: sql.strings.join(' ? ').replace(/\s+/g, ' ').trim(),
      values: sql.values as any[],
    };
  };
  const onQuery: { answer: ((sql: string, values: any[]) => any[] | undefined) | null } = {
    answer: null,
  };

  let last: Promise<unknown> = Promise.resolve();
  const prisma: Row = {
    ...Object.fromEntries(Object.entries(tables).map(([name, t]) => [name, t.client])),
    communityPoll,
    communityImport,
    communityImportItem,
    $queryRaw: jest.fn(async (strings: any, ...values: any[]) => {
      const query = flatten(strings, values);
      executed.push(query);
      const answer = onQuery.answer?.(query.sql, query.values);
      if (answer) return answer;
      const locked =
        /FROM "(CommunityPost|CommunityPoll)" WHERE "(id|postId)" = \? FOR UPDATE/.exec(query.sql);
      if (locked) {
        const rows = locked[1] === 'CommunityPost' ? tables.communityPost.rows() : polls.rows();
        return rows.filter((r) => r[locked[2]] === query.values[0]).map((r) => ({ id: r.id }));
      }
      return [];
    }),
    $executeRaw: jest.fn(async (strings: any, ...values: any[]) => {
      executed.push(flatten(strings, values));
      return 0;
    }),
    $transaction: jest.fn((work: any): Promise<any> => {
      if (Array.isArray(work)) return Promise.all(work);
      const run = last.then(async () => {
        const before = Object.entries(all).map(([, t]) => ({ t, rows: copy(t.rows()) }));
        try {
          return await work(prisma);
        } catch (err) {
          before.forEach(({ t, rows }) => t.replace(rows));
          throw err;
        }
      });
      last = run.catch(() => undefined);
      return run;
    }),
  };

  return {
    prisma,
    tables: all,
    executed,
    onQuery,
    reset() {
      Object.values(all).forEach((t) => t.replace([]));
      executed.length = 0;
      onQuery.answer = null;
    },
  };
}
