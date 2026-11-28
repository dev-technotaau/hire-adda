/**
 * Every JSON route's largest valid body against the body parser that reaches it.
 * Run from backend/: `npm run audit:body-limits`.
 *
 * The global JSON parser is 10 KB (app.ts). A route whose schemas allow more
 * needs its path in config/body-limits.ts, or a valid request is refused with
 * "The request body is larger than 10 KB" (16 Nov 2026: 48 routes were). This
 * loads every router with the infrastructure stubbed (nothing connects, nothing
 * is written), records the schema each validate() is handed, and sizes it from
 * Zod's own definitions.
 *
 * Free text is sized at 1 byte a character and at 3 (Hindi in UTF-8; ids,
 * emails and other formats stay at 1). Exits 1 when a valid body in English is
 * past its parser, unless ACCEPTED says why, or when a router can't be checked.
 * The ones past only in Hindi are listed to read: a field may only ever hold
 * ASCII (ids, URLs). Fields with no max at all are sized as empty and listed.
 */
import fs from 'fs';
import path from 'path';
import Module, { createRequire } from 'module';
import { LARGER_JSON_BODIES } from '../config/body-limits';

const SRC = path.resolve(__dirname, '..').replace(/\\/g, '/');
const load = createRequire(__filename);
const KB = 1024;

/** The narrower parsers app.ts mounts before LARGER_JSON_BODIES (keep in step with it) */
const OWN_PARSERS: Array<{ path: string; limit: string }> = [
  { path: '/api/v1/webhooks/flows-data', limit: '256kb' },
  { path: '/api/v1/whatsapp-proxy', limit: '256kb' },
  { path: '/api/v1/partner', limit: '5mb' },
  { path: '/api/v1/whatsapp/ingest', limit: '64kb' },
  { path: '/api/v1/internal/alertmanager', limit: '512kb' },
  ...[
    '/api/v1/jobs',
    '/api/v1/super-admin/jobs',
    '/api/v1/drafts',
    '/api/v1/employers/job-templates',
    '/api/v1/super-admin/plans',
    '/api/v1/super-admin/coupons',
  ].map((p) => ({ path: p, limit: '256kb' })),
  { path: '/api/v1/super-admin/email/suppressions/import', limit: '16mb' },
  { path: '/api/v1/super-admin/email/contacts/import-rows', limit: '16mb' },
  { path: '/api/v1/super-admin/email', limit: '1mb' },
  { path: '/api/v1/super-admin/whatsapp/contacts/import', limit: '8mb' },
  ...['contacts/bulk', 'conversations/bulk', 'suppressions'].map((p) => ({
    path: `/api/v1/super-admin/whatsapp/${p}`,
    limit: '2mb',
  })),
  { path: '/api/v1/super-admin/whatsapp/campaigns', limit: '8mb' },
  { path: '/api/v1/super-admin/external-jobs', limit: '8mb' },
];

/** Past their parser on paper only, and why that's fine */
const ACCEPTED: Record<string, string> = {
  'POST /api/v1/super-admin/external-jobs/sources/:id/manual-jobs':
    '200 jobs at full length (~42 MB); staff type a few, and the Next proxy stops at 20 MB',
  'POST /api/v1/super-admin/assisted-hiring':
    '25 roles with every brief field full (~888 KB); staff open a request with a few roles and a line each, and each brief comes later, role by role',
};

const WA_CONTENT =
  "each reply content's caps add up to ~0.9 MB, but WhatsApp's own limits keep a message to a few KB";
const WA_AUDIENCE = 'the audience is phone numbers (ASCII): 20,000 personalised rows are ~2 MB';
/** Past their parser only if every capped field held Hindi: read, and why that's fine */
const REVIEWED_HINDI: Record<string, string> = {
  'PUT /api/v1/super-admin/admin-control/admins/:id/permissions': 'permission ids are ASCII',
  'POST /api/v1/super-admin/email/suppressions/import':
    'reasons are short or empty: 50,000 rows with a 20-character reason are ~3.5 MB',
  'POST /api/v1/super-admin/plans': 'staff write plans in English (~115 KB)',
  'POST /api/v1/billing/quotes/assisted-hiring':
    'titles, places and skills are short: 25 full roles in English are ~105 KB, a few roles in Hindi ~20 KB',
  'PATCH /api/v1/super-admin/plans/:id': 'staff write plans in English (~115 KB)',
  'POST /api/v1/super-admin/external-jobs/discovery/seeds':
    'websites are ASCII; with names in Hindi a full request is ~5.7 MB',
  'PUT /api/v1/super-admin/whatsapp/settings': WA_CONTENT,
  'POST /api/v1/super-admin/whatsapp/bot-flows/:id/steps': WA_CONTENT,
  'PATCH /api/v1/super-admin/whatsapp/bot-flows/:id/steps/:stepId': WA_CONTENT,
  'POST /api/v1/super-admin/whatsapp/campaigns': WA_AUDIENCE,
  'PATCH /api/v1/super-admin/whatsapp/campaigns/:id': WA_AUDIENCE,
  'POST /api/v1/super-admin/whatsapp/campaigns/preview-audience': WA_AUDIENCE,
};

// ── Stubs: anything that would connect, read secrets or start work ───────────

/** Modules under src/ replaced by a stub */
const STUB_INTERNAL = new Set(
  [
    'bigquery',
    'cloudinary',
    'csrf',
    'database',
    'document-ai',
    'elasticsearch',
    'env',
    'feature-flags',
    'firebase',
    'kafka',
    'logger',
    'passport',
    'prisma',
    'r2',
    'razorpay',
    'redis',
    'service-init',
    'service-status',
    'swagger',
    'telemetry',
    'web-push',
  ].map((name) => `config/${name}`)
);
/** Packages loaded for real: everything else imported from src/ is a stub */
const KEEP_PACKAGES = new Set([
  'zod',
  'express',
  'multer',
  '@prisma/client',
  '.prisma',
  'date-fns',
  'validator',
  'lodash',
  'slugify',
  'ms',
  'uuid',
  'nanoid',
  'he',
]);

/** Answers every property, call and `new` with itself, so module set-up runs through */
function makeStub(label: string): unknown {
  let stub: unknown = null;
  const handler: ProxyHandler<() => void> = {
    get(_target, prop) {
      if (prop === Symbol.toPrimitive) return () => 0;
      if (prop === 'then') return undefined; // not a promise
      if (prop === '__esModule') return true;
      if (prop === Symbol.iterator) {
        return function* empty() {
          // nothing to iterate
        };
      }
      if (prop === 'toString' || prop === 'toJSON') return () => `[stub ${label}]`;
      if (prop === 'prototype') return {};
      return stub;
    },
    apply: () => stub,
    construct: () => stub as object,
    has: () => true,
  };
  stub = new Proxy(function stubbed(): void {
    // stands in for the real export
  }, handler);
  return stub;
}

/** The middleware validate() returns, with the schemas it was handed */
const VALIDATORS = new WeakMap<object, unknown>();
const validateMock = {
  validate(schema: unknown) {
    const mw = (_req: unknown, _res: unknown, next: () => void) => next();
    VALIDATORS.set(mw, schema);
    return mw;
  },
};
/** Env values that a module needs as text at load (a signing key), on a second try */
const textEnv = new Proxy(
  {},
  {
    get: (_t, k) =>
      k === '__esModule'
        ? true
        : typeof k === 'string'
          ? 'audit-0123456789abcdef0123456789abcdef'
          : undefined,
  }
);

type LoadFn = (request: string, parent: { filename?: string } | null, isMain: boolean) => unknown;
const internals = Module as unknown as {
  _load: LoadFn;
  _resolveFilename: (request: string, parent: unknown, isMain: boolean) => string;
};

function installStubs(): { useTextEnv: (on: boolean) => void } {
  const stubs = new Map<string, unknown>();
  let envAsText = false;
  const stubOf = (key: string) => {
    if (key === 'config/env' && envAsText) {
      return { __esModule: true, env: textEnv, default: textEnv };
    }
    if (!stubs.has(key)) stubs.set(key, makeStub(key));
    return stubs.get(key);
  };
  const realLoad = internals._load;
  internals._load = function (request, parent, isMain) {
    const from = parent?.filename ? parent.filename.replace(/\\/g, '/') : '';
    if (from.startsWith(SRC)) {
      if (!request.startsWith('.') && !path.isAbsolute(request)) {
        const pkg = request.startsWith('@')
          ? request.split('/').slice(0, 2).join('/')
          : request.split('/')[0];
        if (!Module.isBuiltin(request) && !KEEP_PACKAGES.has(pkg)) return stubOf(pkg);
      } else {
        let resolved = '';
        try {
          resolved = internals._resolveFilename(request, parent, isMain).replace(/\\/g, '/');
        } catch {
          return realLoad.call(this, request, parent, isMain);
        }
        const rel = path
          .relative(SRC, resolved)
          .replace(/\\/g, '/')
          .replace(/\.(ts|js)$/, '');
        if (rel === 'validators/validate') return validateMock;
        if (STUB_INTERNAL.has(rel)) return stubOf(rel);
      }
    }
    return realLoad.call(this, request, parent, isMain);
  };
  return { useTextEnv: (on) => (envAsText = on) };
}

// ── Sizing a Zod 4 schema: the largest JSON a valid body can be ──────────────

interface ZodNode {
  _zod: { def: ZodDef };
}
interface ZodDef {
  type: string;
  checks?: Array<{
    _zod: { def: { check: string; maximum?: unknown; length?: unknown; format?: string } };
  }>;
  format?: string;
  shape?: Record<string, ZodNode>;
  element?: ZodNode;
  valueType?: ZodNode;
  keyType?: ZodNode;
  innerType?: ZodNode;
  in?: ZodNode;
  out?: ZodNode;
  getter?: () => ZodNode;
  options?: ZodNode[];
  left?: ZodNode;
  right?: ZodNode;
  items?: ZodNode[];
  rest?: ZodNode | null;
  entries?: Record<string, string | number>;
  values?: unknown[];
  catchall?: ZodNode;
}
const isZod = (s: unknown): s is ZodNode =>
  !!s && typeof (s as ZodNode)._zod?.def?.type === 'string';

/** Lengths of the string formats Zod knows */
const FORMAT_LEN: Record<string, number> = {
  uuid: 36,
  guid: 36,
  cuid: 25,
  cuid2: 32,
  ulid: 26,
  nanoid: 21,
  xid: 20,
  ksuid: 27,
  email: 254,
  datetime: 35,
  date: 10,
  time: 18,
  duration: 40,
  ipv4: 15,
  ipv6: 45,
  cidrv4: 18,
  cidrv6: 49,
  e164: 16,
};

interface Size {
  /** Bytes, counting fields with no max as empty */
  bytes: number;
  /** Fields with no max */
  open: string[];
}
function maxOf(def: ZodDef): number {
  let max = Infinity;
  for (const c of def.checks ?? []) {
    const d = c._zod.def;
    if ((d.check === 'max_length' || d.check === 'max_size') && typeof d.maximum === 'number') {
      max = Math.min(max, d.maximum);
    }
    if (d.check === 'length_equals' && typeof d.length === 'number') max = Math.min(max, d.length);
  }
  return max;
}

function sizeOf(s: unknown, where: string, perChar: number, seen = new Set<unknown>()): Size {
  if (!isZod(s)) return { bytes: 2, open: [`${where}: not a schema`] };
  const def = s._zod.def;
  const next = (x: unknown, w: string) => sizeOf(x, w, perChar, seen);
  const open = (why: string): Size => ({ bytes: 2, open: [why] });
  switch (def.type) {
    case 'string': {
      let max = maxOf(def);
      let format = def.format ?? null;
      for (const c of def.checks ?? []) {
        if (c._zod.def.check === 'string_format') format = format ?? c._zod.def.format ?? null;
      }
      if (max === Infinity && format && FORMAT_LEN[format]) max = FORMAT_LEN[format];
      if (max === Infinity) return open(`${where}: text with no max`);
      return { bytes: max * (format ? 1 : perChar) + 2, open: [] };
    }
    case 'number':
    case 'int':
    case 'bigint':
      return { bytes: 24, open: [] };
    case 'boolean':
      return { bytes: 5, open: [] };
    case 'null':
    case 'undefined':
    case 'void':
    case 'never':
    case 'nan':
      return { bytes: 4, open: [] };
    case 'date':
      return { bytes: 30, open: [] };
    case 'enum': {
      const longest = Math.max(
        ...Object.values(def.entries ?? {}).map((v) => JSON.stringify(v).length)
      );
      return { bytes: longest, open: [] };
    }
    case 'literal': {
      const longest = Math.max(...(def.values ?? []).map((v) => JSON.stringify(v ?? null).length));
      return { bytes: longest, open: [] };
    }
    case 'template_literal':
      return { bytes: 200, open: [] };
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'catch':
    case 'readonly':
    case 'nonoptional':
    case 'success':
      return next(def.innerType, where);
    case 'pipe': {
      // A preprocess takes anything in: size what it hands on instead
      const takesAnything = def.in?._zod?.def?.type === 'transform';
      return next(takesAnything ? def.out : def.in, where);
    }
    case 'transform':
      return open(`${where}: anything (transform)`);
    case 'lazy': {
      if (seen.has(s)) return open(`${where}: recursive`);
      seen.add(s);
      const inner = next(def.getter?.(), where);
      seen.delete(s);
      return inner;
    }
    case 'object': {
      const out: Size = { bytes: 2, open: [] };
      for (const [key, field] of Object.entries(def.shape ?? {})) {
        const r = next(field, `${where}.${key}`);
        out.bytes += key.length + 4 + r.bytes;
        out.open.push(...r.open);
      }
      if (def.catchall && def.catchall._zod.def.type !== 'never') {
        out.open.push(`${where}: any extra keys`);
      }
      return out;
    }
    case 'array':
    case 'set': {
      const max = maxOf(def);
      const item = next(def.element ?? def.valueType, `${where}[]`);
      if (max === Infinity) {
        return { bytes: 2, open: [`${where}[]: list with no max`, ...item.open] };
      }
      return { bytes: 2 + max * (item.bytes + 1), open: item.open };
    }
    case 'tuple': {
      const out: Size = { bytes: 2, open: [] };
      for (const [i, it] of (def.items ?? []).entries()) {
        const r = next(it, `${where}[${i}]`);
        out.bytes += r.bytes + 1;
        out.open.push(...r.open);
      }
      if (def.rest) out.open.push(`${where}: tuple with a rest`);
      return out;
    }
    case 'record':
    case 'map': {
      const value = next(def.valueType, `${where}{}`);
      const keyDef = def.keyType?._zod?.def;
      if (keyDef?.type === 'enum') {
        const keys = Object.values(keyDef.entries ?? {});
        return {
          bytes: 2 + keys.reduce<number>((n, k) => n + String(k).length + 4 + value.bytes, 0),
          open: value.open,
        };
      }
      return { bytes: 2, open: [`${where}{}: free-form keys`, ...value.open] };
    }
    case 'union': {
      let best: Size = { bytes: 0, open: [] };
      for (const option of def.options ?? []) {
        const r = next(option, where);
        if (r.bytes > best.bytes) best = { bytes: r.bytes, open: [...best.open, ...r.open] };
        else best.open.push(...r.open);
      }
      return best;
    }
    case 'intersection': {
      const a = next(def.left, where);
      const b = next(def.right, where);
      return { bytes: a.bytes + b.bytes, open: [...a.open, ...b.open] };
    }
    case 'any':
    case 'unknown':
    case 'custom':
    case 'json':
      return open(`${where}: ${def.type}`);
    default:
      return open(`${where}: ${def.type}?`);
  }
}

// ── Routers, their mounts and the parser each path meets ─────────────────────

interface RouteLike {
  path: string | string[];
  methods: Record<string, boolean>;
  stack: Array<{ handle: unknown }>;
}
interface RouterLike {
  stack: Array<{ route?: RouteLike }>;
}
const isRouter = (v: unknown): v is RouterLike =>
  typeof v === 'function' && Array.isArray((v as { stack?: unknown }).stack);

/** Where app.ts mounts each router export: `${file}#${exportName}` -> prefixes */
function mountsFromApp(): Map<string, string[]> {
  const text = fs.readFileSync(path.join(SRC, 'app.ts'), 'utf8');
  const imported = new Map<string, string>(); // local name -> file#export
  for (const m of text.matchAll(/import\s+([\w\s{},]+?)\s+from\s+'\.\/routes\/([\w.-]+)'/g)) {
    const file = `${m[2]}.ts`;
    const named = /\{([^}]*)\}/.exec(m[1]);
    for (const part of named ? named[1].split(',') : []) {
      const [orig, alias] = part.trim().split(/\s+as\s+/);
      if (orig) imported.set((alias ?? orig).trim(), `${file}#${orig.trim()}`);
    }
    const byDefault = m[1]
      .replace(/\{[^}]*\}/, '')
      .replace(/,/g, ' ')
      .trim();
    if (/^\w+$/.test(byDefault)) imported.set(byDefault, `${file}#default`);
  }
  const mounts = new Map<string, string[]>();
  for (const m of text.matchAll(/\b(apiV1Router|app)\.use\(\s*'([^']*)'\s*,([\s\S]*?)\);/g)) {
    const ids = m[3].match(/\b[A-Za-z_]\w*\b/g) ?? [];
    const id = [...ids].reverse().find((x) => imported.has(x));
    if (!id) continue;
    const key = imported.get(id) as string;
    const prefix = (m[1] === 'apiV1Router' ? '/api/v1' : '') + m[2];
    mounts.set(key, [...(mounts.get(key) ?? []), prefix]);
  }
  return mounts;
}

const toBytes = (limit: string): number => {
  const m = /^(\d+)(kb|mb)$/.exec(limit);
  if (!m) throw new Error(`Unreadable body limit "${limit}"`);
  return Number(m[1]) * (m[2] === 'mb' ? KB * KB : KB);
};
const PARSERS = [
  ...OWN_PARSERS,
  ...LARGER_JSON_BODIES.flatMap(({ limit, paths }) => paths.map((p) => ({ path: p, limit }))),
].map((p) => ({ path: p.path, bytes: toBytes(p.limit) }));
const limitFor = (full: string) =>
  PARSERS.find((p) => full === p.path || full.startsWith(`${p.path}/`))?.bytes ?? 10 * KB;
const fmt = (n: number) =>
  n >= KB * KB ? `${(n / KB / KB).toFixed(1)} MB` : `${Math.ceil(n / KB)} KB`;

interface Row {
  key: string;
  limit: number;
  english: number;
  hindi: number;
  open: string[];
}

function main(): number {
  const appText = fs.readFileSync(path.join(SRC, 'app.ts'), 'utf8');
  const drifted = OWN_PARSERS.filter((p) => !appText.includes(`'${p.path}`));
  for (const p of drifted) {
    console.warn(`! OWN_PARSERS lists ${p.path}, which app.ts no longer names`);
  }

  const { useTextEnv } = installStubs();
  process.on('unhandledRejection', () => undefined); // background work of stubbed modules
  const mounts = mountsFromApp();
  const rows: Row[] = [];
  const failed: string[] = [];
  let unvalidated = 0;

  const routeDir = path.join(SRC, 'routes');
  for (const file of fs.readdirSync(routeDir).filter((f) => f.endsWith('.ts'))) {
    let mod: Record<string, unknown>;
    try {
      mod = load(path.join(routeDir, file));
    } catch {
      useTextEnv(true);
      try {
        mod = load(path.join(routeDir, file));
      } catch (err) {
        failed.push(`${file}: ${String((err as Error)?.message).split('\n')[0]}`);
        continue;
      } finally {
        useTextEnv(false);
      }
    }
    // One router can be exported twice (default and by name): its mounts are both
    const prefixesOf = new Map<RouterLike, Set<string>>();
    for (const [name, value] of Object.entries(mod)) {
      if (!isRouter(value)) continue;
      const set = prefixesOf.get(value) ?? new Set<string>();
      for (const p of mounts.get(`${file}#${name}`) ?? []) set.add(p);
      prefixesOf.set(value, set);
    }
    for (const [router, prefixes] of prefixesOf) {
      for (const layer of router.stack) {
        const route = layer.route;
        if (!route) continue;
        const methods = Object.keys(route.methods).filter(
          (m) => m !== 'get' && m !== 'head' && m !== 'options'
        );
        if (methods.length === 0) continue;
        const handles = route.stack.map((l) => l.handle);
        // Multipart routes don't meet the JSON parser
        if (handles.some((h) => typeof h === 'function' && h.name === 'multerMiddleware')) continue;
        // A params-only validate() can come before the one with the body
        const body = handles
          .map((h) => (typeof h === 'function' ? VALIDATORS.get(h) : undefined))
          .map((schema) => {
            if (!schema) return undefined;
            const b = isZod(schema)
              ? schema._zod.def.shape?.body
              : (schema as { body?: unknown }).body;
            return isZod(b) ? b : undefined;
          })
          .find(Boolean);
        for (const prefix of prefixes.size ? prefixes : new Set([`(not mounted: ${file})`])) {
          for (const p of Array.isArray(route.path) ? route.path : [route.path]) {
            const full = `${prefix}${p === '/' ? '' : p}`;
            for (const method of methods) {
              if (!body) {
                unvalidated++;
                continue;
              }
              const english = sizeOf(body, 'body', 1);
              rows.push({
                key: `${method.toUpperCase()} ${full}`,
                limit: limitFor(full),
                english: english.bytes,
                hindi: sizeOf(body, 'body', 3).bytes,
                open: [...new Set(english.open)],
              });
            }
          }
        }
      }
    }
  }

  const refused = rows.filter((r) => r.english > r.limit).sort((a, b) => b.english - a.english);
  const failing = refused.filter((r) => !ACCEPTED[r.key]);
  const hindiOnly = rows.filter((r) => r.english <= r.limit && r.hindi > r.limit);
  const openPast = rows.filter((r) => r.open.length && r.limit === 10 * KB && r.english > 8 * KB);

  const say = (line: string) => console.info(line);
  say(
    `${rows.length} JSON routes with a body schema (${unvalidated} without one); ` +
      `${failed.length} router file(s) couldn't be checked`
  );
  for (const f of failed) say(`  ✗ ${f}`);
  say(`\nPast their parser in English text (${refused.length}):`);
  for (const r of refused) {
    const note = ACCEPTED[r.key] ? `  [accepted: ${ACCEPTED[r.key]}]` : '';
    say(`  ${fmt(r.english).padStart(8)} > ${fmt(r.limit).padStart(6)}  ${r.key}${note}`);
  }
  const unread = hindiOnly.filter((r) => !REVIEWED_HINDI[r.key]);
  say(
    `\nPast their parser only in Hindi (${hindiOnly.length}, ${unread.length} not yet read: ` +
      'do their fields hold free text?):'
  );
  for (const r of hindiOnly) {
    const note = REVIEWED_HINDI[r.key] ? `  [read: ${REVIEWED_HINDI[r.key]}]` : '';
    say(`  ${fmt(r.hindi).padStart(8)} > ${fmt(r.limit).padStart(6)}  ${r.key}${note}`);
  }
  say(`\nOn the 10 KB parser with fields that have no max, near it already (${openPast.length}):`);
  for (const r of openPast) {
    say(`  ${fmt(r.english).padStart(8)} + ${r.open.slice(0, 3).join('; ')}  ${r.key}`);
  }

  if (failing.length || failed.length) {
    say('\nAdd these paths to config/body-limits.ts (or explain them in ACCEPTED).');
    return 1;
  }
  say('\nEvery capped JSON body fits the parser in front of it.');
  return 0;
}

process.exit(main());
