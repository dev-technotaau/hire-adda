/**
 * What "Download my data" puts in the file (services/account-export/collect.ts,
 * 23 Dec 2026).
 */
import fs from 'fs';
import path from 'path';

/** Every table answers "nothing" unless a test gives it rows. */
const rows: Record<string, unknown> = {};
const calls: Array<{ table: string; method: string; args: unknown }> = [];
const table = (name: string) =>
  new Proxy(
    {},
    {
      get: (_t, method: string) => async (args: unknown) => {
        calls.push({ table: name, method, args });
        const given = rows[`${name}.${method}`];
        if (given !== undefined) return given;
        if (method === 'count') return 0;
        if (method.startsWith('find') && method !== 'findMany') return null;
        return [];
      },
    }
  );
jest.mock('../../../config/prisma', () => ({
  prisma: new Proxy(
    {},
    { get: (_t, name: string) => (name.startsWith('$') ? async () => [] : table(name)) }
  ),
}));
const confidentialEmployersOf = jest.fn();
jest.mock('../../confidential-employers', () => ({
  confidentialEmployersOf: (...a: unknown[]) => confidentialEmployersOf(...a),
}));
jest.mock('../../storage.service', () => ({
  extractR2KeyFromUrl: (url: string) => url.replace('https://files.example/', ''),
}));

import { accountFiles, collectAccountData, LEFT_OUT } from '../collect';

const root = path.resolve(__dirname, '../../../..');
const source = fs.readFileSync(path.join(root, 'src/services/account-export/collect.ts'), 'utf8');

const signedUp = (role: 'CANDIDATE' | 'EMPLOYER') => {
  const user = {
    id: 'user-1',
    email: 'priya@example.com',
    role,
    mobileNumber: null,
    whatsappNumber: null,
    googleId: 'google-secret-id',
    linkedinId: null,
  };
  rows['user.findUniqueOrThrow'] = user;
  rows['user.findUnique'] = user;
};

beforeEach(() => {
  for (const key of Object.keys(rows)) delete rows[key];
  calls.length = 0;
  confidentialEmployersOf.mockResolvedValue(new Set());
});

describe('every table linked to an account', () => {
  it('is read, or left out with a reason', () => {
    const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
    const linked = [...schema.matchAll(/^model (\w+) \{\r?\n([\s\S]*?)^\}/gm)].filter(
      ([, , body]) =>
        /^\s+\w+\s+User\??\s+@relation\([^)]*fields:/m.test(body) ||
        /^\s+(userId|candidateUserId|employerUserId|accountId)\s+String/m.test(body)
    );
    expect(linked.length).toBeGreaterThan(80);
    const missing = linked
      .map(([, model]) => model)
      .filter((model) => {
        const delegate = model.charAt(0).toLowerCase() + model.slice(1);
        return !new RegExp(`prisma\\s*\\.${delegate}\\b`).test(source) && !LEFT_OUT[model];
      });
    // New table? Read it in collect.ts, or give its reason in LEFT_OUT there
    expect(missing).toEqual([]);
  });

  it('never reads a password, a code or a key', () => {
    expect(source).not.toMatch(
      /\b(password|mfaSecret|backupCodes|tokenHash|inviteToken|infoTokenHash|onboardTokenHash|otpHash|hashedKey|secret|accessToken|refreshToken): true/
    );
  });
});

describe('a candidate’s data', () => {
  it('names no company behind a confidential job they applied to', async () => {
    signedUp('CANDIDATE');
    const job = (title: string, isConfidential: boolean, companyName: string) => ({
      title,
      location: 'Pune',
      isConfidential,
      company: { companyName },
    });
    rows['jobApplication.findMany'] = [
      {
        appliedAt: new Date('2026-12-01'),
        screeningAnswers: [{ question: { question: 'Can you relocate?' }, answer: 'Yes' }],
        job: job('Plant Head', true, 'Secret Steel Ltd'),
      },
      {
        appliedAt: new Date('2026-11-01'),
        screeningAnswers: [],
        job: job('Supervisor', false, 'Open Works'),
      },
    ];
    const text = JSON.stringify(await collectAccountData('user-1'));
    expect(text).toContain('Plant Head');
    expect(text).toContain('Can you relocate?');
    expect(text).toContain('Open Works');
    expect(text).not.toContain('Secret Steel Ltd');
  });

  it('names no confidential company our hiring team sent them to either', async () => {
    signedUp('CANDIDATE');
    confidentialEmployersOf.mockResolvedValue(new Set(['co-secret']));
    const sent = (id: string, companyName: string, roleTitle: string) => ({
      deliveredAt: new Date('2026-12-01'),
      candidateHeadline: 'Plant Head',
      role: null,
      request: { reference: `AH-${id}`, roleTitle, company: { id, companyName } },
    });
    rows['assistedHiringMatchedProfile.findMany'] = [
      sent('co-secret', 'Secret Steel Ltd', 'Head of the new Pune plant'),
      sent('co-open', 'Open Works', 'Supervisor'),
    ];
    const text = JSON.stringify(await collectAccountData('user-1'));
    expect(text).toContain('Open Works');
    // Nor the role or the reference: they would say which job it was
    for (const word of ['Secret Steel Ltd', 'new Pune plant', 'AH-co-secret']) {
      expect(text).not.toContain(word);
    }
  });

  it('says how they sign in without the provider’s id', async () => {
    signedUp('CANDIDATE');
    const data = await collectAccountData('user-1');
    expect(data.account).toMatchObject({ signsInWithGoogle: true, signsInWithLinkedin: false });
    expect(JSON.stringify(data)).not.toContain('google-secret-id');
  });

  it('asks every table for this account’s rows only', async () => {
    signedUp('CANDIDATE');
    await collectAccountData('user-1');
    const wide = calls.filter(
      (c) => c.method === 'findMany' && !(c.args as { where?: unknown } | undefined)?.where
    );
    expect(wide.map((c) => c.table)).toEqual([]);
    expect(calls.length).toBeGreaterThan(40);
  });
});

describe('what our team and others keep to themselves', () => {
  it('leaves out our labels on them, and the people sent to an employer', () => {
    // `name` on a WhatsApp contact is what our team calls them; `profileName` is theirs
    const whatsapp = source.slice(source.indexOf('prisma.waContact.findUnique'));
    expect(whatsapp.slice(0, whatsapp.indexOf('messages:'))).not.toMatch(/\bname: true/);
    const marketing = source.slice(source.indexOf('prisma.emailContact.findUnique'));
    expect(marketing.slice(0, 400)).not.toMatch(/\btags: true/);
    expect(source).not.toMatch(/\b(candidateName|employerNote): true/);
  });
});

describe('the files in the download', () => {
  it('has each resume once, named after what it was sent for, and the invoices', async () => {
    rows['candidateProfile.findUnique'] = {
      resume: 'https://files.example/resumes/now.pdf',
      resumeOriginalName: 'Priya CV.pdf',
      generatedResumeUrl: null,
      additionalResumes: [{ url: 'https://files.example/resumes/second.pdf', name: 'Second' }],
    };
    rows['jobApplication.findMany'] = [
      // The same file as the profile's: not again
      {
        resumeSnapshot: 'https://files.example/resumes/now.pdf',
        appliedAt: new Date('2026-12-10'),
        job: { title: 'Plant Head' },
      },
      {
        resumeSnapshot: 'https://files.example/resumes/june.pdf',
        appliedAt: new Date('2026-06-01'),
        job: { title: 'Supervisor' },
      },
    ];
    rows['invoice.findMany'] = [
      { invoiceNumber: 'HA/2026-27/00012', pdfUrl: 'https://files.example/invoices/pdf/12.pdf' },
    ];
    rows['ticketAttachment.findMany'] = [{ storageKey: 'tickets/a.png', fileName: 'a.png' }];
    const files = await accountFiles('user-1');
    expect(files).toEqual([
      { name: 'resumes/Priya CV.pdf', url: 'https://files.example/resumes/now.pdf' },
      { name: 'resumes/Second', url: 'https://files.example/resumes/second.pdf' },
      {
        name: 'resumes/Sent 2026-06-01 for Supervisor',
        url: 'https://files.example/resumes/june.pdf',
      },
      { name: 'invoices/HA/2026-27/00012.pdf', key: 'invoices/pdf/12.pdf' },
      { name: 'support/a.png', key: 'tickets/a.png' },
    ]);
  });
});
