import fs from 'fs';
import path from 'path';

/**
 * Reads the backend's own source for what it audits (6 Nov 2026): the
 * actions it writes and the routes that change data. Used by the guard tests
 * (audit/__tests__) and the action catalogue (scripts/audit-catalogue.ts),
 * never by the running app.
 */

/** backend/src */
export const SRC_ROOT = path.resolve(__dirname, '..');

const SKIP_DIRS = new Set(['__tests__', 'node_modules', 'scripts']);

/** Every .ts source file under `dir`, tests and scripts left out. */
export function sourceFiles(dir: string = SRC_ROOT): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : sourceFiles(full);
    return entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.d.ts')
      ? [full]
      : [];
  });
}

/** Index just past the string or comment that starts at `i`, or `i`. */
function skip(src: string, i: number): number {
  const c = src[i];
  const n = src[i + 1];
  if (c === '/' && n === '/') {
    const end = src.indexOf('\n', i);
    return end === -1 ? src.length : end;
  }
  if (c === '/' && n === '*') {
    const end = src.indexOf('*/', i + 2);
    return end === -1 ? src.length : end + 2;
  }
  if (c === "'" || c === '"' || c === '`') {
    let j = i + 1;
    while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
    return j + 1;
  }
  return i;
}

/** The text of the call whose `(` is at `open`, up to its matching `)`. */
export function callText(src: string, open: number): string {
  let depth = 0;
  let i = open;
  while (i < src.length) {
    const next = skip(src, i);
    if (next !== i) {
      i = next;
      continue;
    }
    const c = src[i];
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') {
      depth--;
      if (depth === 0) return src.slice(open, i + 1);
    }
    i++;
  }
  return src.slice(open, open + 2000);
}

/** The calls that take the entry as an object with an `action:` key. */
const WRITERS =
  /\b(AuditService\.log|sealAuditEntry|recordAudit|auditSystem|auditRead|writeAudit)\(/g;
/** Middleware whose first argument is the action. */
const MIDDLEWARE = /\b(audit|auditReads)\(\s*'([A-Z][A-Z0-9_]+)'/g;
/** Helpers that take the action as a positional argument: name → its index. */
const POSITIONAL: Record<string, number> = {
  auditVerification: 1,
  auditRefundRequest: 0,
  logRead: 1,
  // What a scheduled job changed, record by record (audit/system-changes.ts)
  recordSystemChanges: 0,
  // The community feed's staff actions (community/audit.ts)
  communityAudit: 0,
};

/**
 * Writers whose action is worked out where the scan can't follow it, each
 * with how its actions are found. A new one fails the registry test until it
 * is listed here (audit/__tests__/registry.test.ts).
 */
export const COMPUTED_WRITERS: Record<string, string> = {
  'middleware/audit.ts': 'the action the route passes to audit(): read from the routers',
  'services/audit.service.ts': 'passes on the action it is given',
  'audit/system-activity.ts': 'SUMMARY_ACTION, read from its source',
  'services/assisted-hiring.service.ts':
    'ASSISTED_HIRING_<action> for each recordEvent({ action, audit }) call',
  'services/company-review.service.ts': 'MODERATE_COMPANY_REVIEW_<ModerationAction>',
  'services/team.service.ts': 'AUDIT_ACTION, and its SUPER_ADMIN_ forms, read from its source',
  'services/super-admin-team-vendor.service.ts': 'writeAudit({ action }) calls',
  'controllers/verification.controller.ts': 'auditVerification(req, action) calls',
  'services/refund-request.service.ts': 'auditRefundRequest(action) calls',
  'controllers/audit.controller.ts': 'logRead(req, action) calls',
  'audit/mirror.ts': 'the <MODULE>_HISTORY actions of its sources',
  'audit/reads.ts': 'the actions personalRead() picks',
  'community/audit.ts': 'communityAudit(action) calls',
};

/** The text of the argument list's `n`th argument (`open` at its `(`). */
function argumentAt(src: string, open: number, n: number): string | null {
  const call = callText(src, open);
  const args: string[] = [];
  let depth = 0;
  let start = 1;
  let i = 1;
  while (i < call.length - 1) {
    const next = skip(call, i);
    if (next !== i) {
      i = next;
      continue;
    }
    const c = call[i];
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') depth--;
    else if (c === ',' && depth === 0) {
      args.push(call.slice(start, i));
      start = i + 1;
    }
    i++;
  }
  args.push(call.slice(start, call.length - 1));
  return args[n]?.trim() ?? null;
}

/** The text after `key:` up to the next top-level comma or the object's end. */
function valueOfKey(text: string, key: string): string | null {
  const at = new RegExp(`\\b${key}:`).exec(text);
  if (!at) return null;
  let i = at.index + at[0].length;
  let depth = 0;
  const start = i;
  while (i < text.length) {
    const next = skip(text, i);
    if (next !== i) {
      i = next;
      continue;
    }
    const c = text[i];
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') {
      if (depth === 0) break;
      depth--;
    } else if (c === ',' && depth === 0) break;
    i++;
  }
  return text.slice(start, i).trim();
}

/**
 * The action names an expression can be: a literal, the branches of a
 * ternary (`a ? 'X' : b ? 'Y' : 'Z'`), or a constant naming those. Literals
 * in a condition (`status === 'APPROVED'`) are not branches and don't count.
 */
function actionsOf(expr: string, constants: Record<string, string[]>): string[] {
  const out: string[] = [];
  const literal = /(^|\?|:|\?\?|\|\|)\s*'([A-Z][A-Z0-9_]+)'/g;
  for (const m of expr.matchAll(literal)) out.push(m[2]);
  const name = /^([A-Za-z_][A-Za-z0-9_]*)$/.exec(expr.trim());
  if (name && constants[name[1]]) out.push(...constants[name[1]]);
  return out;
}

/** `const NAME = <literals or a ternary of them>;`, file-wide for each file. */
function constantsIn(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of text.matchAll(/const ([A-Za-z_][A-Za-z0-9_]*)(?::\s*string)?\s*=\s*([^;]+);/g)) {
    if (/\(|=>|\{|`/.test(m[2])) continue;
    const found = actionsOf(m[2], {});
    if (found.length) out[m[1]] = found;
  }
  return out;
}

/** The values of `const <name> ... = { KEY: 'VALUE', ... }` in a source. */
function mapValues(text: string, name: string): string[] {
  const at = new RegExp(`const ${name}\\b[^=]*=\\s*\\{`).exec(text);
  if (!at) return [];
  const body = callText(text, at.index + at[0].length - 1);
  return [...body.matchAll(/:\s*'([A-Z][A-Z0-9_]+)'/g)].map((m) => m[1]);
}

/** Actions built from a prefix and a list in the source (see COMPUTED_WRITERS). */
function builtActions(sources: Array<{ file: string; text: string }>): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const byName = (end: string) => sources.find((s) => s.file.replace(/\\/g, '/').endsWith(end));

  const system = byName('audit/system-activity.ts');
  if (system) {
    for (const a of mapValues(system.text, 'SUMMARY_ACTION')) out.push([a, system.file]);
  }
  // Files whose every action is a caps literal with an underscore in them
  for (const end of ['audit/mirror.ts', 'audit/reads.ts']) {
    const src = byName(end);
    if (!src) continue;
    for (const m of src.text.matchAll(/'([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)'/g)) {
      out.push([m[1], src.file]);
    }
  }
  const team = byName('services/team.service.ts');
  if (team) {
    for (const a of mapValues(team.text, 'AUDIT_ACTION')) {
      out.push([a, team.file], [`SUPER_ADMIN_${a}`, team.file]);
    }
    out.push(['SUPER_ADMIN_TEAM_FORCE_REVOKE', team.file]);
  }
  const review = byName('services/company-review.service.ts');
  if (review) {
    const union = /type ModerationAction\s*=\s*([^;]+);/.exec(review.text)?.[1] ?? '';
    for (const m of union.matchAll(/'([A-Z_]+)'/g)) {
      out.push([`MODERATE_COMPANY_REVIEW_${m[1]}`, review.file]);
    }
  }
  // Assisted hiring: staff events with `audit:` go to the trail as ASSISTED_HIRING_<action>
  for (const { file, text } of sources) {
    for (const m of text.matchAll(/\brecordEvent\(/g)) {
      const call = callText(text, (m.index ?? 0) + m[0].length - 1);
      if (!/\baudit:/.test(call)) continue;
      const expr = valueOfKey(call, 'action');
      for (const a of expr ? actionsOf(expr, constantsIn(text)) : []) {
        out.push([`ASSISTED_HIRING_${a}`, file]);
      }
    }
  }
  return out;
}

/**
 * Every action the code writes: the first argument of `audit(...)`; the
 * `action:` of the writers' calls (a literal, the branches of a ternary, or a
 * constant naming them); the action argument of the helpers; and the actions
 * built from a prefix or a map (COMPUTED_WRITERS).
 */
export function writtenActions(files: string[] = sourceFiles()): Map<string, string[]> {
  const sources = files.map((file) => ({ file, text: fs.readFileSync(file, 'utf8') }));
  const shared: Record<string, string[]> = {};
  for (const { text } of sources) {
    for (const [name, values] of Object.entries(constantsIn(text))) {
      if (/^[A-Z][A-Z0-9_]*$/.test(name)) shared[name] = values;
    }
  }
  const found = new Map<string, string[]>();
  const add = (action: string, file: string) => {
    const where = path.relative(SRC_ROOT, file).replace(/\\/g, '/');
    const list = found.get(action) ?? [];
    if (!list.includes(where)) list.push(where);
    found.set(action, list);
  };
  for (const { file, text } of sources) {
    const constants = { ...shared, ...constantsIn(text) };
    for (const m of text.matchAll(MIDDLEWARE)) add(m[2], file);
    for (const m of text.matchAll(WRITERS)) {
      const call = callText(text, (m.index ?? 0) + m[0].length - 1);
      const expr = valueOfKey(call, 'action');
      for (const a of expr ? actionsOf(expr, constants) : []) add(a, file);
    }
    for (const [helper, index] of Object.entries(POSITIONAL)) {
      for (const m of text.matchAll(new RegExp(`\\b${helper}\\(`, 'g'))) {
        // Not the helper's own declaration
        if (/function\s+$/.test(text.slice(Math.max(0, (m.index ?? 0) - 20), m.index))) continue;
        const arg = argumentAt(text, (m.index ?? 0) + m[0].length - 1, index);
        for (const a of arg ? actionsOf(arg, constants) : []) add(a, file);
      }
    }
  }
  for (const [action, file] of builtActions(sources)) add(action, file);
  return found;
}

/**
 * Writer calls whose action the scan can't read, outside the writers known
 * to work theirs out (COMPUTED_WRITERS): each needs listing there, with how
 * its actions are found, or a literal action.
 */
export function unreadableWrites(files: string[] = sourceFiles()): string[] {
  const out: string[] = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const where = path.relative(SRC_ROOT, file).replace(/\\/g, '/');
    if (COMPUTED_WRITERS[where]) continue;
    const constants = constantsIn(text);
    for (const m of text.matchAll(/\b(AuditService\.log|sealAuditEntry)\(/g)) {
      const call = callText(text, (m.index ?? 0) + m[0].length - 1);
      const expr = valueOfKey(call, 'action');
      // `action` alone (shorthand) or a value the scan can't name
      const shorthand = !expr && /[{,]\s*action\s*[,}]/.test(call);
      if (shorthand || (expr && actionsOf(expr, constants).length === 0)) {
        out.push(`${where}:${text.slice(0, m.index).split('\n').length}`);
      }
    }
  }
  return out;
}

export interface RouteRow {
  /** File name under routes/ */
  file: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  /** `METHOD path` within its file: what the exemption list names */
  key: string;
  line: number;
  audited: boolean;
  action: string | null;
}

/** Every route the routers declare, with whether `audit(...)` is in its chain. */
export function routeRows(dir: string = path.join(SRC_ROOT, 'routes')): RouteRow[] {
  const rows: RouteRow[] = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    const re = /\b[A-Za-z]*[rR]outer\.(get|post|put|patch|delete)\(\s*(['"`])([^'"`]*)\2/g;
    for (const m of text.matchAll(re)) {
      const open = (m.index ?? 0) + m[0].indexOf('(');
      const call = callText(text, open);
      const method = m[1].toUpperCase() as RouteRow['method'];
      const action = (/\baudit\(\s*'([A-Z][A-Z0-9_]+)'/.exec(call) ?? [])[1] ?? null;
      rows.push({
        file,
        method,
        path: m[3],
        key: `${method} ${m[3]}`,
        line: text.slice(0, m.index).split('\n').length,
        audited: action !== null || /\bauditReads\(/.test(call),
        action,
      });
    }
  }
  return rows;
}
