/**
 * No query may bring a whole account along (30 Nov 2026): `include: { user:
 * true }` loads its password hash, two-factor secret and code hashes, and
 * saving a candidate's profile answered with them. A query picks the account
 * fields it needs. This reads every source file, and fails on a new one.
 *
 * (middleware/account-secrets is the check on answers as they're sent.)
 */
import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const ROOT = path.resolve(__dirname, '../../..');

/** They use the whole account on the server, and send none of it */
const SERVER_ONLY = new Set([
  // The account behind a refresh token, or a passkey, as it signs in
  'src/services/token.service.ts',
  'src/services/webauthn.service.ts',
  // The name and address an invoice is made out to
  'src/services/invoice.service.ts',
]);

/** Relation fields that lead to User, and never to anything else, in the schema. */
function accountRelations(): Set<string> {
  const schema = fs.readFileSync(path.join(ROOT, 'prisma/schema.prisma'), 'utf8');
  const models = new Set([...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]));
  const targets = new Map<string, Set<string>>();
  for (const [, field, type] of schema.matchAll(/^[ \t]+(\w+)[ \t]+(\w+)(?:\?|\[\])?(?=\s)/gm)) {
    if (!models.has(type)) continue;
    targets.set(field, (targets.get(field) ?? new Set()).add(type));
  }
  return new Set(
    [...targets].filter(([, types]) => types.size === 1 && types.has('User')).map(([f]) => f)
  );
}

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [full] : [];
  });
}

/** Where an `include` takes an account whole: `user: true`, or `user: { … }` without a select. */
function wholeAccounts(file: string, text: string, relations: Set<string>): string[] {
  const found: string[] = [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText(source) === 'include' &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const part of node.initializer.properties) {
        if (!ts.isPropertyAssignment(part)) continue;
        const name = part.name.getText(source);
        if (!relations.has(name)) continue;
        const value = part.initializer;
        const whole =
          value.kind === ts.SyntaxKind.TrueKeyword ||
          (ts.isObjectLiteralExpression(value) &&
            !value.properties.some((p) =>
              ['select', 'omit'].includes(p.name?.getText(source) ?? '')
            ));
        if (whole) {
          const { line } = source.getLineAndCharacterOfPosition(part.getStart(source));
          found.push(`${file}:${line + 1} (${name})`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('queries that bring an account along', () => {
  const relations = accountRelations();

  it('are told by the schema', () => {
    for (const name of ['user', 'requester', 'assignee', 'invitedBy']) {
      expect(relations).toContain(name);
    }
    // A candidate is a profile on an application, so it isn't always an account
    expect(relations).not.toContain('candidate');
  });

  it('are found when they take it whole, and not when they pick its fields', () => {
    const check = (code: string) => wholeAccounts('x.ts', code, relations);
    expect(check('q({ include: { user: true } })')).toEqual(['x.ts:1 (user)']);
    expect(check('q({\n include: { user: { include: { company: true } } } })')).toEqual([
      'x.ts:2 (user)',
    ]);
    expect(check('q({ include: { user: { select: { id: true } }, plan: true } })')).toEqual([]);
    expect(check('q({ include: { user: PROFILE_USER } })')).toEqual([]);
  });

  it('pick its fields, everywhere one could be sent', () => {
    const named = new RegExp(`\\b(?:${[...relations].join('|')})\\s*:\\s*(?:true|\\{)`);
    const found = sources(path.join(ROOT, 'src')).flatMap((full) => {
      const file = path.relative(ROOT, full).replace(/\\/g, '/');
      if (SERVER_ONLY.has(file)) return [];
      const text = fs.readFileSync(full, 'utf8');
      return text.includes('include') && named.test(text)
        ? wholeAccounts(file, text, relations)
        : [];
    });
    expect(found).toEqual([]);
  }, 120_000);

  it('have no exception that isn’t needed', () => {
    for (const file of SERVER_ONLY) {
      const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
      expect(wholeAccounts(file, text, relations)).not.toEqual([]);
    }
  });
});
