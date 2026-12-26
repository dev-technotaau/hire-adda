/**
 * Companies and their cases in two plain lists, behind the few Prisma calls
 * the integrity code makes: enough to follow a case from the night it opens
 * to the night it closes, without a database.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- rows and queries of any shape */
type Row = Record<string, any>;

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
const low = (v: unknown) => String(v ?? '').toLowerCase();

const OPS: Record<string, (value: any, want: any, loose: boolean) => boolean> = {
  in: (value, want) => want.includes(value),
  not: (value, want) => !same(value, want),
  equals: (value, want, loose) => (loose ? low(value) === low(want) : same(value, want)),
  contains: (value, want, loose) =>
    loose ? low(value).includes(low(want)) : String(value ?? '').includes(want),
};

/** Whether a row answers a Prisma `where`, relations included. */
export function fits(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (want === undefined) return true;
    if (key === 'OR') return want.some((w: Row) => fits(row, w));
    const value = row[key];
    if (want === null || typeof want !== 'object') return same(value, want);
    if (Array.isArray(value)) {
      return want.none
        ? !value.some((v) => fits(v, want.none))
        : value.some((v) => fits(v, want.some));
    }
    const ops = Object.keys(want).filter((k) => k !== 'mode');
    if (ops.every((k) => k in OPS)) {
      return ops.every((k) => OPS[k](value, want[k], want.mode === 'insensitive'));
    }
    return Boolean(value) && fits(value, want);
  });
}

export class IntegrityStore {
  companies: Row[] = [];
  cases: Row[] = [];
  events: Row[] = [];
  private made = 0;

  /** A registered company whose owner has confirmed their email and signed in */
  company(id: string, over: Row = {}): Row {
    const { user, ...rest } = over;
    const row: Row = {
      id,
      companyName: id,
      slug: id,
      logo: null,
      userId: `user-${id}`,
      origin: 'NATIVE',
      claimStatus: 'OWNED',
      isVerified: false,
      mergedIntoId: null,
      integrityStatus: 'CLEAR',
      integrityReason: null,
      integrityUpdatedBy: null,
      publicSearchable: true,
      primaryDomain: null,
      website: null,
      gstNumber: null,
      panNumber: null,
      cinNumber: null,
      llpinNumber: null,
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, this.companies.length)),
      aliases: [],
      user: {
        id: `user-${id}`,
        email: `${id}@gmail.com`,
        firstName: 'Asha',
        role: 'EMPLOYER',
        isActive: true,
        isSuspended: false,
        isEmailVerified: true,
        lastLoginAt: new Date('2026-12-20T10:00:00Z'),
        ...user,
      },
      ...rest,
    };
    if (row.userId === null) row.user = null;
    this.companies.push(row);
    return row;
  }

  /** An open duplicate case the system opened: the subject looks like the matched one */
  case(subject: string, matched: string | null, over: Row = {}): Row {
    const n = ++this.made;
    const kind = over.kind ?? 'DUPLICATE';
    const row: Row = {
      id: `case-${n}`,
      reference: `INT-${n}`,
      kind,
      status: 'OPEN',
      severity: 'MEDIUM',
      source: 'REGISTRATION',
      subjectCompanyId: subject,
      matchedCompanyId: matched,
      pairKey: `${subject}:${matched ?? '-'}:${kind}`,
      signals: [],
      reasonCodes: ['NAME_EXACT'],
      ownerResponse: null,
      ownerAlertedAt: null,
      resolution: null,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: new Date(Date.UTC(2026, 11, 15, 0, 0, n)),
      updatedAt: new Date(Date.UTC(2026, 11, 15, 0, 0, n)),
      ...over,
    };
    this.cases.push(row);
    return row;
  }

  event(caseId: string, type: string, actorId: string | null = null): void {
    this.events.push({
      id: `event-${this.events.length + 1}`,
      caseId,
      type,
      actorId,
      message: null,
    });
  }

  /** "subject > matched" of the open cases */
  open(): string[] {
    return this.cases
      .filter((c) => c.status === 'OPEN')
      .map((c) => `${c.subjectCompanyId} > ${c.matchedCompanyId ?? '-'}`)
      .sort();
  }

  private readonly whole = {
    case: (c: Row): Row => ({
      ...c,
      subject: this.companies.find((x) => x.id === c.subjectCompanyId) ?? null,
      matched: this.companies.find((x) => x.id === c.matchedCompanyId) ?? null,
      events: this.events.filter((e) => e.caseId === c.id),
    }),
    company: (c: Row): Row => ({
      ...c,
      identityCasesAsSubject: this.cases.filter((x) => x.subjectCompanyId === c.id),
    }),
  };

  /** The Prisma client, as far as the integrity code uses it */
  client(): Row {
    const page = (rows: Row[], args: Row): Row[] => {
      const from = args.cursor ? rows.findIndex((r) => r.id === args.cursor.id) : 0;
      const start = from + (args.skip ?? 0);
      return rows.slice(start, args.take ? start + args.take : undefined);
    };
    const client: Row = {
      companyIdentityCase: {
        findMany: async (args: Row = {}) =>
          page(
            this.cases.map(this.whole.case).filter((c) => fits(c, args.where)),
            args
          ),
        findUnique: async ({ where }: Row) =>
          this.cases.map(this.whole.case).find((c) => fits(c, where)) ?? null,
        count: async ({ where }: Row = {}) =>
          this.cases.map(this.whole.case).filter((c) => fits(c, where)).length,
        create: async ({ data }: Row) =>
          this.case(data.subjectCompanyId, data.matchedCompanyId, {
            ...data,
            createdAt: new Date(),
          }),
        update: async ({ where, data }: Row) =>
          Object.assign(this.cases.find((c) => c.id === where.id)!, data),
        updateMany: async ({ where, data }: Row) => {
          const rows = this.cases.filter((c) => fits(this.whole.case(c), where));
          rows.forEach((c) => Object.assign(c, data));
          return { count: rows.length };
        },
      },
      companyIdentityCaseEvent: {
        create: async ({ data }: Row) => {
          this.events.push({ id: `event-${this.events.length + 1}`, ...data });
        },
      },
      companyProfile: {
        findMany: async (args: Row = {}) =>
          page(
            this.companies.map(this.whole.company).filter((c) => fits(c, args.where)),
            args
          ),
        findUnique: async ({ where }: Row) => this.companies.find((c) => fits(c, where)) ?? null,
      },
      companyIdentityBlock: { findMany: async () => [] },
      companyRegistrationMatch: { findMany: async () => [] },
      companyJoinRequest: { findMany: async () => [] },
      jobPost: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
      systemConfig: { upsert: async () => ({}) },
    };
    client.$transaction = async (work: unknown) =>
      typeof work === 'function' ? work(client) : Promise.all(work as Promise<unknown>[]);
    return client;
  }
}

/** The settings as they are on a new platform */
export const SETTINGS = {
  enforcement: {
    enabled: true,
    holdOnVerifiedNameMatch: true,
    holdOnUnclaimedNameMatch: true,
    blockVerifiedDomainReuse: true,
    blockVerifiedPanReuse: true,
  },
  matching: { similarNameThreshold: 0.88 },
  alerts: { notifyVerifiedOwners: true, restrictOnOwnerDenial: true, emailReviewersFrom: 'HIGH' },
  claims: { blockDisposableEmail: true },
  registry: { autoCheck: false },
  sweep: { enabled: true },
  joinRequests: { expiryDays: 30 },
};
