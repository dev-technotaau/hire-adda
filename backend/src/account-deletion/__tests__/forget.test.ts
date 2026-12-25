/**
 * Copies of a person's details outside their account (account-deletion/forget.ts,
 * 23 Dec 2026): their WhatsApp conversations, and what Firebase keeps.
 */
const updates: string[] = [];
/** What a table answers when it is read: nothing, unless a test says so */
const rows: Record<string, unknown[]> = {};
const waContact = { findMany: jest.fn() };
const eraseContactData = jest.fn();
const table = (name: string) =>
  new Proxy(
    {},
    {
      get: (_t, method: string) => (args: unknown) => {
        if (method === 'findMany') return Promise.resolve(rows[name] ?? []);
        updates.push(`${name}.${method} ${JSON.stringify(args)}`);
        return Promise.resolve({ count: 0 });
      },
    }
  );
jest.mock('../../config/prisma', () => ({
  prisma: new Proxy(
    {},
    {
      get: (_t, name: string) => {
        if (name === 'waContact') return waContact;
        if (name === '$transaction') return (all: Promise<unknown>[]) => Promise.all(all);
        if (name === '$executeRaw') {
          return (sql: TemplateStringsArray, ...values: unknown[]) => {
            updates.push(`sql ${sql.join('?').replace(/\s+/g, ' ')} ${JSON.stringify(values)}`);
            return Promise.resolve(0);
          };
        }
        return table(name);
      },
    }
  ),
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
const recursiveDelete = jest.fn();
const removePresence = jest.fn();
const firebaseAuth = { getUsers: jest.fn(), deleteUsers: jest.fn() };
jest.mock('../../config/firebase', () => ({
  auth: firebaseAuth,
  firestore: {
    collection: (name: string) => ({ doc: (id: string) => `${name}/${id}` }),
    recursiveDelete: (...a: unknown[]) => recursiveDelete(...a),
  },
  realtimeDb: { ref: (at: string) => ({ remove: () => removePresence(at) }) },
}));
jest.mock('../../services/whatsapp-contact.service', () => ({
  eraseContactData: (...a: unknown[]) => eraseContactData(...a),
  normalizeWaPhone: (n: string) => (n.startsWith('+') ? n : `+91${n}`),
}));

import { forgetCopies } from '../forget';

const account = {
  id: 'user-1',
  email: 'priya@example.com',
  isEmailVerified: true,
  mobileNumber: '9812345678' as string | null,
  isMobileVerified: true,
  whatsappNumber: null as string | null,
  isWhatsappVerified: true,
};

beforeEach(() => {
  jest.clearAllMocks();
  updates.length = 0;
  for (const name of Object.keys(rows)) delete rows[name];
  waContact.findMany.mockResolvedValue([]);
  eraseContactData.mockResolvedValue({});
  recursiveDelete.mockResolvedValue(undefined);
  removePresence.mockResolvedValue(undefined);
  firebaseAuth.getUsers.mockResolvedValue({ users: [] });
  firebaseAuth.deleteUsers.mockResolvedValue({});
});

const asked = () => waContact.findMany.mock.calls[0][0].where.OR;

it('erases the conversations of the account and of a number they proved is theirs', async () => {
  waContact.findMany.mockResolvedValue([{ id: 'linked' }, { id: 'before-signing-up' }]);
  await forgetCopies(account);
  expect(asked()).toEqual([
    { userId: 'user-1' },
    { userId: null, phone: { in: ['+919812345678'] } },
  ]);
  expect(eraseContactData.mock.calls.map(([id]) => id)).toEqual(['linked', 'before-signing-up']);
});

it('clears what the WhatsApp module leaves of their own words', async () => {
  waContact.findMany.mockResolvedValue([{ id: 'linked' }]);
  await forgetCopies(account);
  for (const table of ['waConversation', 'waMessage', 'waAutomationRun']) {
    expect(updates.filter((u) => u.startsWith(`${table}.updateMany`))).toEqual([
      expect.stringContaining('"contactId":"linked"'),
    ]);
  }
});

it('leaves an opened email as a count, without where it was opened', async () => {
  rows.emailContact = [{ id: 'contact-1' }, { id: 'contact-2' }];
  await forgetCopies(account);
  for (const table of ['emailEvent', 'emailLinkClick']) {
    const [visit] = updates.filter((u) => u.startsWith(`${table}.updateMany`));
    expect(visit).toContain('"contactId":{"in":["contact-1","contact-2"]}');
    expect(visit).toContain('"contactId":null,"recipientId":null,"ip":null,"userAgent":null');
  }
  // Read before the contact goes: it alone says whose the visits were
  const at = (what: string) => updates.findIndex((u) => u.startsWith(what));
  expect(at('emailEvent.updateMany')).toBeLessThan(at('emailContact.deleteMany'));
});

it('takes their name out of a company’s hiring history, and the notices about them', async () => {
  rows.assistedHiringMatchedProfile = [{ requestId: 'req-1', candidateName: 'Priya "PK" Sharma' }];
  await forgetCopies(account);
  const [history] = updates.filter((u) => u.includes('UPDATE "AssistedHiringEvent"'));
  // As the database writes it inside JSON
  expect(history).toContain(JSON.stringify(JSON.stringify('Priya "PK" Sharma')));
  expect(history).toContain('req-1');
  expect(updates).toContainEqual(
    expect.stringMatching(
      /^resourceLedger\.updateMany .*Assisted hiring: Deleted candidate delivered/
    )
  );
  const at = (what: string) => updates.findIndex((u) => u.includes(what));
  expect(at('UPDATE "AssistedHiringEvent"')).toBeLessThan(
    at('assistedHiringMatchedProfile.updateMany')
  );
  expect(updates.filter((u) => u.includes('DELETE FROM "Notification"'))).toHaveLength(1);
});

it('withdraws an invitation to join a team that they can’t answer any more', async () => {
  await forgetCopies(account);
  const [seat] = updates.filter((u) => u.startsWith('employerTeamMember.updateMany'));
  expect(seat).toContain('"in":["PENDING","EXPIRED"]');
  expect(seat).toContain('"status":"REVOKED"');
});

it('never by a number they only typed: it could be someone else’s', async () => {
  await forgetCopies({ ...account, isMobileVerified: false, isWhatsappVerified: false });
  expect(asked()).toEqual([{ userId: 'user-1' }]);
});

it('stops before anything else when a conversation can’t be erased', async () => {
  waContact.findMany.mockResolvedValue([{ id: 'linked' }]);
  eraseContactData.mockRejectedValue(new Error('storage is down'));
  await expect(forgetCopies(account)).rejects.toThrow('storage is down');
  expect(updates).toEqual([]);
});

it('deletes what Firebase keeps: their plan, their last visit and their sign-in', async () => {
  firebaseAuth.getUsers.mockResolvedValue({
    users: [
      { uid: 'user-1', emailVerified: false },
      { uid: 'google-made', emailVerified: true },
      // Someone who typed this address there without owning it
      { uid: 'stranger', emailVerified: false },
    ],
  });
  await forgetCopies(account);
  expect(recursiveDelete).toHaveBeenCalledWith('users/user-1');
  expect(removePresence).toHaveBeenCalledWith('presence/user-1');
  expect(firebaseAuth.deleteUsers).toHaveBeenCalledWith(['user-1', 'google-made']);
});

it('goes on when Firebase is switched off', async () => {
  recursiveDelete.mockRejectedValue(new Error('not enabled'));
  firebaseAuth.getUsers.mockRejectedValue(new Error('not enabled'));
  await expect(forgetCopies(account)).resolves.toBeUndefined();
  expect(removePresence).toHaveBeenCalled();
  expect(updates.length).toBeGreaterThan(10);
});

it('finds nothing by an address they never confirmed: it could be a stranger’s', async () => {
  await forgetCopies({ ...account, isEmailVerified: false });
  // Their own rows by their id still go; none is looked for by the address
  const [seats, ...others] = updates.filter((u) => u.includes('priya@example.com'));
  expect(others).toEqual([]);
  // One statement has it, switched off: "OR (false AND the address is the same)"
  expect(seats).toMatch(
    /^sql\s+UPDATE "EmployerTeamMember" .* OR \(\? AND lower\(.*\["user-1",false,/
  );
  expect(updates.filter((u) => u.includes('user-1')).length).toBeGreaterThan(10);
  expect(firebaseAuth.getUsers).toHaveBeenCalledWith([{ uid: 'user-1' }]);
});

it('matches an email whatever its capitals', async () => {
  await forgetCopies(account);
  const byEmail = updates.filter((u) => u.includes('priya@example.com'));
  expect(byEmail.length).toBeGreaterThan(8);
  expect(
    byEmail.filter(
      (u) => !u.includes('"mode":"insensitive"') && !u.includes('lower("invitedEmail")')
    )
  ).toEqual([]);
});
