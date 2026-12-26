/**
 * Super Admin → Company Integrity (26 Dec 2026): cases about the same
 * companies are one row that unfolds, and the case page says why the nightly
 * check closed a case nobody had worked on.
 */
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CaseCompanyBrief, CaseGroup, CaseRow } from '@/types/company-integrity';

jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  useParams: () => ({ id: 'case-7' }),
}));
jest.mock('@/components/layout/DashboardLayout', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
jest.mock('@/components/company-integrity/admin/IdentityChecks', () => ({
  __esModule: true,
  default: () => null,
  RegistryPanel: () => null,
}));
jest.mock('@/components/audit/AuditHistoryLink', () => ({
  __esModule: true,
  default: () => null,
}));
const mockGet = jest.fn();
jest.mock('@/lib/api', () => ({
  __esModule: true,
  default: { get: (url: string, config?: { params?: unknown }) => mockGet(url, config?.params) },
}));

import CompanyIntegrityPage from '@/app/super-admin/company-integrity/page';
import IntegrityCasePage from '@/app/super-admin/company-integrity/[id]/page';

const company = (id: string, companyName: string): CaseCompanyBrief => ({
  id,
  companyName,
  slug: id,
  logo: null,
  isVerified: false,
  integrityStatus: 'CLEAR',
  origin: 'NATIVE',
  claimStatus: 'OWNED',
});
const first = company('first', 'KAVI PVT LTD');
const row = (n: number, subject: CaseCompanyBrief, matched: CaseCompanyBrief | null): CaseRow => ({
  id: `case-${n}`,
  reference: `INT-CASE000${n}`,
  kind: 'DUPLICATE',
  status: 'OPEN',
  severity: 'MEDIUM',
  source: 'REGISTRATION',
  reasonCodes: ['NAME_EXACT'],
  ownerResponse: null,
  resolution: null,
  createdAt: `2026-12-${10 + n}T06:00:00.000Z`,
  updatedAt: `2026-12-${10 + n}T06:00:00.000Z`,
  subject,
  matched,
});
const KAVI: CaseGroup = {
  id: 'case-1',
  main: first,
  companies: 3,
  total: 2,
  cases: [
    row(1, company('third', 'Kavi private limited'), first),
    {
      ...row(5, company('fourth', 'Kavi Pvt. Ltd.'), first),
      severity: 'HIGH',
      reasonCodes: ['NAME_EXACT', 'DOMAIN'],
    },
  ],
};
const orbit = row(3, company('orbit2', 'Orbit Technologies'), company('orbit', 'Orbit Tech'));
const OVERVIEW = {
  openBySeverity: { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 0 },
  byStatus: { OPEN: 3, RESOLVED: 5, DISMISSED: 0 },
  held: { underReview: 0, restricted: 0 },
  unclaimedMatches: { open: 0, employerConfirmed: 0 },
  pendingJoinRequests: 0,
  blocklist: 0,
  lastSweep: {
    at: new Date().toISOString(),
    scanned: 20,
    pairs: 2,
    opened: 0,
    updated: 0,
    closed: 5,
  },
  registryConfigured: true,
};
const page = (items: unknown[], over: object = {}) => ({
  items,
  total: items.length,
  cases: 3,
  partial: false,
  page: 1,
  limit: 25,
  pages: 1,
  ...over,
});

let list: unknown;
let detail: unknown;
beforeEach(() => {
  list = page([
    KAVI,
    { id: orbit.id, main: orbit.matched, companies: 2, total: 1, cases: [orbit] },
  ]);
  mockGet.mockReset().mockImplementation(async (url: string) => {
    const data = url.endsWith('/overview') ? OVERVIEW : url.endsWith('/cases') ? list : detail;
    return { data: { success: true, data } };
  });
});

const show = (ui: ReactNode) => {
  window.history.replaceState(null, '', '/super-admin/company-integrity');
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );
};
const rowOf = (text: string | RegExp) => screen.getByText(text).closest('tr')!;

describe('the list', () => {
  it('shows companies of one name as one row, which unfolds to its cases', async () => {
    show(<CompanyIntegrityPage />);
    const button = await screen.findByRole('button', { name: '2 cases' });
    const group = button.closest('tr')!;
    expect(button).toHaveAttribute('aria-expanded', 'false');
    // Who looks like whom, the gravest of the two, and everything that matched
    expect(within(group).getByText('2 companies')).toBeInTheDocument();
    expect(within(group).getByText('Kavi private limited, Kavi Pvt. Ltd.')).toBeInTheDocument();
    expect(within(group).getByText('KAVI PVT LTD')).toBeInTheDocument();
    expect(within(group).getByText('High')).toBeInTheDocument();
    expect(within(group).getByText('Same name')).toBeInTheDocument();
    expect(within(group).getByText('Same domain')).toBeInTheDocument();
    expect(screen.queryByText('INT-CASE0001')).not.toBeInTheDocument();

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'INT-CASE0001' })).toHaveAttribute(
      'href',
      '/super-admin/company-integrity/case-1',
    );
    expect(screen.getByRole('link', { name: 'INT-CASE0005' })).toBeInTheDocument();
    expect(document.getElementById(button.getAttribute('aria-controls')!)).toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.queryByText('INT-CASE0001')).not.toBeInTheDocument();
  });

  it('shows a case on its own as it always did, and says how many cases the rows hold', async () => {
    show(<CompanyIntegrityPage />);
    const single = (await screen.findByRole('link', { name: 'INT-CASE0003' })).closest('tr')!;
    expect(within(single).getByText('Orbit Technologies')).toBeInTheDocument();
    expect(within(single).getByText('Orbit Tech')).toBeInTheDocument();
    expect(within(single).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(/^3 cases in 2 rows/)).toBeInTheDocument();
    expect(screen.getByText('20 companies · 0 new case(s) · 5 closed')).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledWith(
      expect.stringMatching(/\/cases$/),
      expect.objectContaining({ grouped: 1, status: 'OPEN', page: 1, limit: 25 }),
    );
  });

  it('still works while the old server answers, with the cases themselves', async () => {
    // Before the groups it sent neither `cases` nor `partial`
    list = { items: [orbit], total: 1, page: 1, limit: 25, pages: 1 };
    show(<CompanyIntegrityPage />);
    expect(await screen.findByRole('link', { name: 'INT-CASE0003' })).toBeInTheDocument();
    expect(rowOf('Orbit Technologies')).toHaveTextContent('Orbit Tech');
    expect(screen.queryByText(/cases in/)).not.toBeInTheDocument();
  });

  it('puts several reports about one company in a row that looks like nobody', async () => {
    const report = {
      ...row(8, first, null),
      kind: 'REPORT' as const,
      reasonCodes: ['REPORT_SCAM'],
    };
    list = page(
      [
        {
          id: report.id,
          main: first,
          companies: 1,
          total: 2,
          cases: [report, row(9, first, null)],
        },
      ],
      { cases: 2 },
    );
    show(<CompanyIntegrityPage />);
    const group = (await screen.findByRole('button', { name: '2 cases' })).closest('tr')!;
    expect(within(group).getAllByText('KAVI PVT LTD')).toHaveLength(1);
    expect(within(group).getByText('Report, Duplicate')).toBeInTheDocument();
    expect(within(group).getByText('—')).toBeInTheDocument();
  });
});

describe('a case', () => {
  const person = {
    ...first,
    counts: {},
    verifications: [],
    identityChecks: [],
    userId: 'user-1',
    user: null,
    publicSearchable: true,
  };
  const open = (over: object, sharedNow: string[] = []) => {
    detail = {
      case: {
        ...orbit,
        id: 'case-7',
        reference: 'INT-CASE0007',
        signals: [{ code: 'PAN', label: 'Same PAN', detail: '••••••111A', at: orbit.createdAt }],
        decidedBy: null,
        decidedByName: null,
        decidedAt: null,
        decisionNote: null,
        ...over,
      },
      subject: person,
      matched: { ...person, id: 'other', companyName: 'Other Foods' },
      sharedNow,
      events: [
        {
          id: 'e1',
          type: 'REOPENED',
          message: 'What had closed it no longer holds.',
          data: null,
          actorName: null,
          createdAt: orbit.createdAt,
        },
        { id: 'e2', type: 'REOPENED', message: null, data: null, createdAt: orbit.createdAt },
      ],
      related: [KAVI.cases[1]],
      unclaimedMatches: [],
      registry: { configured: true, portalUrl: 'https://services.gst.gov.in' },
    };
    show(<IntegrityCasePage />);
    return waitFor(() => expect(screen.getByText('INT-CASE0007')).toBeInTheDocument());
  };

  it.each([
    ['NO_LONGER_MATCHES', 'What the two companies shared was changed or removed.'],
    ['COVERED', 'Another case asks the same.'],
    ['NEVER_CONFIRMED', 'The account behind one of the two never confirmed its email.'],
  ])('closed by the nightly check says so, and why: %s', async (resolution, why) => {
    await open({ status: 'RESOLVED', resolution, decidedAt: '2026-12-27T03:40:00.000Z' });
    expect(screen.getByText(/^Closed by the nightly check on /)).toHaveTextContent(why);
    expect(screen.queryByText(/^Resolved —/)).not.toBeInTheDocument();
    // It came back by itself once, and once with something new
    expect(screen.getByText('Reopened')).toBeInTheDocument();
    expect(screen.getByText('Reopened with new evidence')).toBeInTheDocument();
  });

  it('and names the case that asks the same, with a link', async () => {
    await open({
      status: 'RESOLVED',
      resolution: 'COVERED',
      decisionNote: 'The nightly check closed it: another case asks the same (INT-CASE0005).',
    });
    expect(screen.getAllByRole('link', { name: 'INT-CASE0005' })[0]).toHaveAttribute(
      'href',
      '/super-admin/company-integrity/case-5',
    );
  });

  it('closed by a person keeps their decision and note', async () => {
    await open({
      status: 'DISMISSED',
      resolution: 'NOT_DUPLICATE',
      decidedBy: 'reviewer',
      decidedByName: 'Asha',
      decisionNote: 'Two real companies',
    });
    expect(screen.getByText(/Not a duplicate/)).toHaveTextContent('by Asha: Two real companies');
    expect(screen.queryByText(/nightly check/)).not.toBeInTheDocument();
  });

  it('says when the two share nothing any more, and what they do', async () => {
    await open({});
    expect(screen.getByText(/^Shared now: nothing/)).toBeInTheDocument();
  });
  it('names a shared PAN among what they share now', async () => {
    await open({}, ['PAN']);
    expect(screen.queryByText(/^Shared now: nothing/)).not.toBeInTheDocument();
    expect(screen.getByText('Shared now:').parentElement).toHaveTextContent('Same PAN');
  });
});
