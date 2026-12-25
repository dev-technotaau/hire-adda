/**
 * Deleting an account, checked against the database schema (23 Dec 2026): a
 * table added later must say what becomes of it. Before, an account with a
 * refund couldn't be deleted at all, and the rest kept the person's details
 * in dozens of tables.
 */
import fs from 'fs';
import path from 'path';

jest.mock('../../config/prisma', () => ({ prisma: {} }));

import { KEPT } from '../forget';

const root = path.resolve(__dirname, '../../..');
const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
const models = new Map(
  [...schema.matchAll(/^model (\w+) \{\r?\n([\s\S]*?)^\}/gm)].map((m) => [m[1], m[2]])
);

interface Relation {
  from: string;
  field: string;
  to: string;
  onDelete: string;
}
const relations: Relation[] = [...models].flatMap(([from, body]) =>
  [...body.matchAll(/^\s+\w+\s+(\w+)(\??)\s+@relation\((.*)\)/gm)]
    .filter((m) => m[3].includes('fields:'))
    .map((m) => ({
      from,
      to: m[1],
      field: /fields:\s*\[(\w+)/.exec(m[3])![1],
      onDelete: /onDelete:\s*(\w+)/.exec(m[3])?.[1] ?? (m[2] ? 'SetNull' : 'Restrict'),
    }))
);

/** Every table whose rows go with a row of `root`; `before` are gone by then. */
const goesWith = (root: string, before: string[] = []) => {
  const going = new Set([root]);
  for (let size = 0; size !== going.size; ) {
    size = going.size;
    for (const r of relations) {
      if (going.has(r.to) && r.onDelete === 'Cascade' && !before.includes(r.from)) {
        going.add(r.from);
      }
    }
  }
  return going;
};
const goes = goesWith('User');

const steps = fs
  .readdirSync(path.join(root, 'src/account-deletion'))
  .filter((f) => f.endsWith('.ts'))
  .map((f) => fs.readFileSync(path.join(root, 'src/account-deletion', f), 'utf8'))
  .join('\n');
const handled = (model: string) => {
  const delegate = model.charAt(0).toLowerCase() + model.slice(1);
  return new RegExp(`prisma\\.${delegate}\\b`).test(steps) || steps.includes(`"${model}"`);
};

describe('deleting an account, against the schema', () => {
  it('reads the schema', () => {
    expect(models.size).toBeGreaterThan(200);
    expect(goes.size).toBeGreaterThan(50);
  });

  it('is refused by nothing in the database but what the purge clears first', () => {
    const refusing = relations.filter(
      (r) => goes.has(r.to) && ['Restrict', 'NoAction'].includes(r.onDelete)
    );
    // handover.ts gives those seats to the company's owner first
    expect(refusing.map((r) => `${r.from}.${r.field}`)).toEqual(['EmployerTeamMember.invitedById']);
    expect(steps).toMatch(/SET "invitedById" = COALESCE\(c\."userId", m\."userId"\)/);
    expect(steps).toMatch(
      /employerTeamMember\.deleteMany\(\{ where: \{ invitedById: userId \} \}\)/
    );
  });

  it('has no row that Postgres would refuse halfway', () => {
    // A row it empties two links of in one statement has all its links checked
    // again, and one to a row that is gone already stops everything (found with
    // JobReview, on a real database). So purge.ts deletes in three statements
    const statements: Array<[root: string, before: string[]]> = [
      ['JobPost', []],
      ['CompanyProfile', ['JobPost']],
      ['User', ['JobPost', 'CompanyProfile']],
    ];
    const risky = statements.flatMap(([root, before]) => {
      const going = goesWith(root, before);
      return [...models.keys()]
        .filter((model) => {
          const links = relations.filter((r) => r.from === model && going.has(r.to));
          return links.length > 2 && links.filter((r) => r.onDelete === 'SetNull').length > 1;
        })
        .map((model) => `${root}: ${model}`);
    });
    // New one? Try it on a real database, then delete what it points to first
    expect(risky.sort()).toEqual([
      // Goes with its request before its other links are looked at
      'User: AssistedHiringMatchedProfile',
      // Nothing takes them along: every link is emptied by the time they are checked
      'User: Invoice',
      'User: Order',
      // Goes with the account itself, first
      'User: UpgradeChange',
    ]);
  });

  it('leaves a company what its team member made for it', () => {
    /** Rows that go with a person and belong to a company, a list or a plan as well. */
    const shared = relations.filter(
      (r) =>
        r.to === 'User' &&
        r.onDelete === 'Cascade' &&
        relations.some(
          (o) =>
            o.from === r.from &&
            ['CompanyProfile', 'CandidateList', 'EntitlementResource'].includes(o.to)
        )
    );
    const personal = [
      // About the person, whoever the company is
      'CandidateConnectRequest.candidateUserId',
      'CandidateListMember.candidateId',
      'CompanyFollow.userId',
      'CompanyJoinRequest.requesterUserId',
      'CompanyProfile.userId',
      'CvDownload.candidateUserId',
      // Moved by assisted-hiring.service.ts prepareAccountDeletion
      'AssistedHiringRequest.employerId',
      // Always the agency's owner (vendor.service.ts)
      'VendorEmployerConnect.vendorUserId',
    ];
    const handedOver = shared
      .map((r) => `${r.from}.${r.field}`)
      .filter((name) => !personal.includes(name));
    // New one? Hand it over in handover.ts, or say above why it goes
    for (const name of handedOver) {
      const [table, column] = name.split('.');
      expect(
        `${name}: ${new RegExp(`UPDATE "${table}" AS \\w+ SET "${column}"`).test(steps)}`
      ).toBe(`${name}: true`);
    }
    expect(handedOver.sort()).toEqual([
      'CandidateConnectRequest.requestedById',
      'CandidateList.employerId',
      'CandidateListMember.addedByUserId',
      'ResourceLedger.userId',
      'WebhookEndpoint.userId',
    ]);
  });

  it('keeps orders, payments, invoices and the ledger, with no account named', () => {
    for (const model of ['Order', 'Payment', 'Invoice', 'GstInvoiceRequest', 'BillingLedger']) {
      expect(relations.find((r) => r.from === model && r.field === 'userId')).toMatchObject({
        to: 'User',
        onDelete: 'SetNull',
      });
      expect(goes.has(model)).toBe(false);
    }
  });

  it('takes out, or says why it keeps, every table that can name a person', () => {
    const naming =
      /^\s+(userId|candidateUserId|accountId|contactId|ip|lastUsedIp|userAgent|\w*(?:[eE]mail|[pP]hone|[mM]obileNumber|ipAddress|ipHash)s?)\s+String/gm;
    const unexplained = [...models]
      .filter(([model]) => !goes.has(model) && !handled(model) && !KEPT[model])
      .map(([model, body]) => [model, [...body.matchAll(naming)].map((m) => m[1])] as const)
      .filter(([, columns]) => columns.length > 0)
      .map(([model, columns]) => `${model}: ${columns.join(', ')}`);
    // New table? Clear it in forget.ts, or give its reason in KEPT there
    expect(unexplained).toEqual([]);
  });

  it('gives no reason for a table that is gone', () => {
    expect(Object.keys(KEPT).filter((model) => !models.has(model))).toEqual([]);
  });
});
