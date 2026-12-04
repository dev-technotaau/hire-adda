/**
 * Assisted Hiring's forms, used as people use them (30 Nov 2026;
 * docs/assisted-hiring-quotes/PLAN.md "Third pass"): the candidates each role
 * gets by its level, the second look at an unusual level and salary (which
 * never blocks), and a brief that starts from the right role of the quote.
 * The rules themselves: constants/__tests__/assisted-hiring-roles.test.ts.
 */
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils';
import AssistedHiringQuoteForm from '@/app/billing/quote/assisted-hiring/AssistedHiringQuoteForm';
import AssistedHiringSettingsPage from '@/app/super-admin/assisted-hiring/settings/page';
import AssistedHiringOfferModal from '@/components/super-admin/billing/AssistedHiringOfferModal';
import { RolesCard } from '@/components/assisted-hiring/EmployerRoles';
import { RolesSection } from '@/components/assisted-hiring/staff/RolesSection';
import { DEFAULT_PROFILE_RULE } from '@/constants/assisted-hiring-roles';
import { showToast } from '@/components/ui/Toast';
import {
  assistedHiringService,
  type AssistedEmployerRequest,
  type AssistedRole,
  type AssistedSettings,
  type AssistedStaffRequest,
} from '@/services/assisted-hiring.service';
import { quoteService } from '@/services/quote.service';
import {
  superAdminBillingService,
  type AdminQuoteRow,
} from '@/services/super-admin-billing.service';

// ── What the forms stand on ───────────────────────────────────────────

// Sign-out and sockets load it, and it needs a browser's fetch as it loads
jest.mock('@/lib/firebase', () => ({}));

const mockPass = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
jest.mock('@/components/layout/DashboardLayout', () => ({
  __esModule: true,
  default: (p: { children?: ReactNode }) => mockPass(p),
}));
jest.mock('@/components/layout/PublicLayout', () => ({
  __esModule: true,
  default: (p: { children?: ReactNode }) => mockPass(p),
}));
jest.mock('@/components/ui/Modal', () => ({
  __esModule: true,
  default: ({ children, footer }: { children?: ReactNode; footer?: ReactNode }) => (
    <div role="dialog">
      {children}
      {footer}
    </div>
  ),
}));
jest.mock('@/components/ui/DatePicker', () => ({
  __esModule: true,
  default: (p: { label?: string; helperText?: string }) => (
    <p>
      {p.label} {p.helperText}
    </p>
  ),
}));
jest.mock('@/components/ui/ServerAutoSuggest', () => ({
  __esModule: true,
  default: (p: { label?: string; value?: string | string[] }) => (
    <p>
      {p.label}: {Array.isArray(p.value) ? p.value.join(', ') : p.value}
    </p>
  ),
}));
jest.mock('@/components/ui/ServerSuggestionInput', () => ({
  __esModule: true,
  default: (p: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="Role name" value={p.value} onChange={(e) => p.onChange(e.target.value)} />
  ),
}));
jest.mock('@/components/ui/PhoneInput', () => ({
  __esModule: true,
  default: (p: { label?: string; value?: string; onValueChange: (v: string) => void }) => (
    <input
      aria-label={p.label}
      value={p.value ?? ''}
      onChange={(e) => p.onValueChange(e.target.value)}
    />
  ),
}));
jest.mock('@/components/common/Breadcrumbs', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/auth/Turnstile', () => ({
  __esModule: true,
  default: (p: { onSuccess: (token: string) => void }) => (
    <button type="button" onClick={() => p.onSuccess('solved')}>
      Security check
    </button>
  ),
}));
jest.mock('@/components/ui/Toast', () => ({
  showToast: { success: jest.fn(), error: jest.fn() },
}));
jest.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: null, isAuthenticated: false, isLoading: false }),
}));
jest.mock('@/hooks/use-team-context', () => ({
  useTeamContext: () => ({ isMember: false, can: () => true }),
}));
jest.mock('@/hooks/use-permissions', () => ({ usePermissions: () => ({ can: () => true }) }));
jest.mock('@/lib/pricing-href', () => ({ usePricingHref: () => '/pricing' }));
jest.mock('@/lib/analytics/track', () => ({ analytics: { track: jest.fn() } }));
jest.mock('@/lib/analytics/funnel', () => ({
  errorCodeOf: () => 'error',
  formFailed: jest.fn(),
  formSucceeded: jest.fn(),
}));
jest.mock('@/services/employer.service', () => ({ employerService: { getCompany: jest.fn() } }));
jest.mock('@/services/quote.service', () => ({
  quoteService: {
    assistedHiringCandidates: jest.fn(),
    submitAssistedHiring: jest.fn(),
    list: jest.fn(),
  },
}));
jest.mock('@/services/super-admin-billing.service', () => ({
  superAdminBillingService: { assistedHiringOfferFeatures: jest.fn(), createOffer: jest.fn() },
}));
jest.mock('@/services/assisted-hiring.service', () => ({
  openBlob: jest.fn(),
  assistedHiringService: {
    updateRoleBrief: jest.fn(),
    superAdmin: {
      settings: jest.fn(),
      saveSettings: jest.fn(),
      addRole: jest.fn(),
      updateRole: jest.fn(),
    },
  },
}));

const quotes = jest.mocked(quoteService);
const billing = jest.mocked(superAdminBillingService);
const employer = jest.mocked(assistedHiringService);
const staff = jest.mocked(assistedHiringService.superAdmin);

beforeEach(() => {
  jest.clearAllMocks();
  quotes.assistedHiringCandidates.mockResolvedValue(DEFAULT_PROFILE_RULE);
  quotes.submitAssistedHiring.mockResolvedValue({ id: 'q1', status: 'NEW', slaDueAt: null });
  billing.assistedHiringOfferFeatures.mockResolvedValue([]);
  billing.createOffer.mockResolvedValue({
    offerId: 'o1',
    planCode: 'AH_1',
    planId: 'p1',
    expiresAt: null,
  });
});

/** Choose an option in one of our dropdowns (its list opens at the end of the page) */
function pick(scope: HTMLElement, label: RegExp, option: RegExp) {
  fireEvent.click(within(scope).getByLabelText(label));
  fireEvent.click(screen.getByRole('button', { name: option }));
}
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const valueOf = (scope: HTMLElement, label: RegExp) =>
  (within(scope).getByLabelText(label) as HTMLInputElement).value;
const checkNote = () => screen.queryByText('Please check the level and salary.');
/**
 * Every field on the page has its own id, so each label goes to its own
 * field (components/ui/__tests__/field-ids.test.tsx). They were the labels'
 * words: with several roles, "Level" on the second opened the first's list.
 */
function expectOwnIds() {
  const ids = [...document.body.querySelectorAll('[id]')].map((el) => el.id);
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
}

// ── The employer's quote form ─────────────────────────────────────────

describe('the quote form', () => {
  const hint = (n: number) =>
    screen.findByText(`We usually put forward about ${n} screened candidates for this`);

  it('gives the candidates for the level, which follows the salary range until chosen', async () => {
    const { container } = render(<AssistedHiringQuoteForm />);
    // No level yet: no number
    await screen.findByText('Choose the level to see how many candidates we usually put forward');
    pick(container, /^Salary range/, /^₹15–30 lakh$/);
    await hint(3);
    pick(container, /^Salary range/, /^Up to ₹3 lakh$/);
    await hint(5);
    type(within(container).getByLabelText(/^Vacancies/), '2');
    await hint(6);
    pick(container, /^Level/, /^Specialized/);
    await hint(4);
    // Chosen: another range leaves it
    pick(container, /^Salary range/, /^₹70 lakh and above$/);
    await hint(4);
    expect(checkNote()).toBeNull();
  });

  it('shows Settings’ numbers, and none at all when they can’t be read', async () => {
    quotes.assistedHiringCandidates.mockResolvedValueOnce({
      ...DEFAULT_PROFILE_RULE,
      byLevel: { ...DEFAULT_PROFILE_RULE.byLevel, SENIOR: { perVacancy: 1, min: 2 } },
    });
    const first = render(<AssistedHiringQuoteForm />);
    pick(first.container, /^Salary range/, /^₹15–30 lakh$/);
    await hint(2);
    first.unmount();

    quotes.assistedHiringCandidates.mockRejectedValueOnce(new Error('offline'));
    const second = render(<AssistedHiringQuoteForm />);
    await waitFor(() => expect(quotes.assistedHiringCandidates).toHaveBeenCalledTimes(2));
    pick(second.container, /^Salary range/, /^₹15–30 lakh$/);
    expect(screen.queryByText(/put forward/)).toBeNull();
  });

  it('asks for a second look at an unusual pair, with a one-tap fix, and still sends', async () => {
    const { container } = render(<AssistedHiringQuoteForm />);
    pick(container, /^Level/, /^Entry level/);
    pick(container, /^Salary range/, /^₹70 lakh and above$/);
    expect(checkNote()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'change the level to Executive' }));
    expect(checkNote()).toBeNull();
    // Back to the unusual pair, and sent as it is
    pick(container, /^Level/, /^Entry level/);
    expect(checkNote()).toBeInTheDocument();

    type(within(container).getByLabelText(/^Company name/), 'Acme Corp');
    type(within(container).getByLabelText(/^Your name/), 'Jane Doe');
    type(within(container).getByLabelText(/^Work email/), 'jane@example.com');
    type(within(container).getByLabelText(/^Phone/), '+919876543210');
    type(within(container).getByLabelText('Role name'), 'Trader');
    pick(container, /^When do you need them/, /^Within a month$/);
    fireEvent.click(screen.getByRole('button', { name: 'Security check' }));
    fireEvent.click(screen.getByRole('button', { name: /Request a quote/ }));
    await waitFor(() => expect(quotes.submitAssistedHiring).toHaveBeenCalledTimes(1));
    expect(quotes.submitAssistedHiring.mock.calls[0][0].roles).toEqual([
      expect.objectContaining({ title: 'Trader', level: 'ENTRY', ctcBand: '70+' }),
    ]);
  });

  it('takes the budget in rupees, digits only, grouped as in India', async () => {
    const { container } = render(<AssistedHiringQuoteForm />);
    const budget = within(container).getByLabelText(/^Budget for the service/) as HTMLInputElement;
    type(budget, '25abc000');
    expect(budget.value).toBe('25,000');
    type(budget, '250000');
    expect(budget.value).toBe('2,50,000');

    type(within(container).getByLabelText(/^Company name/), 'Acme Corp');
    type(within(container).getByLabelText(/^Your name/), 'Jane Doe');
    type(within(container).getByLabelText(/^Work email/), 'jane@example.com');
    type(within(container).getByLabelText(/^Phone/), '+919876543210');
    type(within(container).getByLabelText('Role name'), 'Trader');
    pick(container, /^Salary range/, /^₹5–10 lakh$/);
    pick(container, /^When do you need them/, /^Within a month$/);
    fireEvent.click(screen.getByRole('button', { name: 'Security check' }));
    fireEvent.click(screen.getByRole('button', { name: /Request a quote/ }));
    await waitFor(() => expect(quotes.submitAssistedHiring).toHaveBeenCalledTimes(1));
    expect(quotes.submitAssistedHiring.mock.calls[0][0].budgetRange).toBe('₹2,50,000');
  });

  it('keeps each role to its own fields, level and candidates', async () => {
    render(<AssistedHiringQuoteForm />);
    fireEvent.click(screen.getByRole('button', { name: 'Add another role' }));
    expectOwnIds();
    const card = (n: number) => screen.getByText(`Role ${n}`).closest('.rounded-xl') as HTMLElement;
    pick(card(1), /^Salary range/, /^Up to ₹3 lakh$/);
    pick(card(2), /^Salary range/, /^₹30–50 lakh$/);
    expect(within(card(1)).getByLabelText(/^Level/)).toHaveTextContent('Entry level');
    expect(within(card(2)).getByLabelText(/^Level/)).toHaveTextContent('Executive');
    await within(card(1)).findByText(/about 5 screened candidates/);
    await within(card(2)).findByText(/about 3 screened candidates/);
  });
});

// ── Staff price the quote ─────────────────────────────────────────────

describe('the offer', () => {
  const role = { vacancies: 1, locations: [], skills: [] };
  const quote = {
    id: 'quote-1',
    companyName: 'Acme Corp',
    email: 'jane@example.com',
    userId: null,
    offers: [],
    requirements: {
      hiringTimeline: 'WITHIN_A_MONTH',
      roles: [
        { ...role, title: 'Sales Executive', level: 'MID', ctcBand: '5-10', locations: ['Delhi'] },
        { ...role, title: 'Sales Executive', level: 'MID', ctcBand: '5-10', locations: ['Mumbai'] },
        { ...role, title: 'CTO', level: 'EXECUTIVE', ctcBand: '50-70', vacancies: 2 },
      ],
    },
    assisted: {
      suggestedRoles: [],
      defaultValidityDays: 5,
      profileRule: DEFAULT_PROFILE_RULE,
    },
  } as unknown as AdminQuoteRow;

  /** The offer's roles as boxes on the page */
  const cards = () =>
    screen
      .getAllByText(/^Suggested candidates:/)
      .map((p) => p.closest('.rounded-lg') as HTMLElement);
  const open = () =>
    render(<AssistedHiringOfferModal quote={quote} onClose={jest.fn()} onSent={jest.fn()} />);
  /** Send it, and read the roles the API was sent */
  const send = async () => {
    type(screen.getByLabelText('Price (₹)'), '25000');
    fireEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    await waitFor(() => expect(billing.createOffer).toHaveBeenCalledTimes(1));
    return billing.createOffer.mock.calls[0][1].hiringRoles;
  };

  it('suggests each role’s candidates by its level', () => {
    open();
    expectOwnIds();
    expect(cards().map((c) => valueOf(c, /^Candidates/))).toEqual(['5', '5', '4']);
    expect(
      within(cards()[2]).getByText(/2 per vacancy, at least 3 for an executive role/),
    ).toBeInTheDocument();
  });

  it('keeps each brief’s role when another is removed or it is renamed', async () => {
    open();
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove Sales Executive' })[0]);
    // The Mumbai role is now first, still with its own details
    expect(cards()).toHaveLength(2);
    type(within(cards()[0]).getByLabelText('Role'), 'Senior Sales Executive');
    expect(await send()).toEqual([
      expect.objectContaining({ title: 'Senior Sales Executive', quoteRole: 1 }),
      expect.objectContaining({ title: 'CTO', quoteRole: 2, profilesCommitted: 4 }),
    ]);
  });

  it('can start a brief blank, or from another role, and an added one is blank', async () => {
    open();
    pick(cards()[0], /^Their brief starts from/, /^A blank brief$/);
    pick(cards()[1], /^Their brief starts from/, /^Quote role 1: Sales Executive \(Delhi\)$/);
    fireEvent.click(screen.getByRole('button', { name: 'Add a role' }));
    type(within(cards()[3]).getByLabelText('Role'), 'Driver');
    const sent = await send();
    expect(sent?.map((r) => r.quoteRole)).toEqual([null, 0, 2, null]);
    // What the plan will list doesn't depend on it
    const previewed = billing.assistedHiringOfferFeatures.mock.calls.at(-1)![0];
    expect(JSON.stringify(previewed)).not.toContain('quoteRole');
  });

  it('moves the level and candidates with the band until staff choose their own', async () => {
    open();
    const card = () => cards()[0];
    pick(card(), /^CTC band/, /^₹30–50 lakh$/);
    expect(within(card()).getByLabelText('Level')).toHaveTextContent('Executive');
    expect(valueOf(card(), /^Candidates/)).toBe('3');
    pick(card(), /^Level/, /^Entry level$/);
    expect(valueOf(card(), /^Candidates/)).toBe('5');
    expect(within(card()).getByText('Please check the level and salary.')).toBeInTheDocument();
    // A number staff type stays, until they go back to the suggestion
    type(within(card()).getByLabelText(/^Candidates/), '9');
    type(within(card()).getByLabelText(/^Vacancies/), '4');
    expect(valueOf(card(), /^Candidates/)).toBe('9');
    fireEvent.click(within(card()).getByRole('button', { name: 'Use 12' }));
    expect(valueOf(card(), /^Candidates/)).toBe('12');
    const sent = await send();
    expect(sent?.[0]).toMatchObject({
      level: 'ENTRY',
      ctcBand: '30-50',
      vacancies: 4,
      profilesCommitted: 12,
    });
  });
});

// ── A request's roles ─────────────────────────────────────────────────

const role = (over: Partial<AssistedRole> = {}, brief: Partial<AssistedRole['brief']> = {}) =>
  ({
    id: 'r1',
    position: 0,
    title: 'Engineering Manager',
    vacancies: 1,
    level: 'SENIOR',
    levelLabel: 'Senior',
    ctcBand: '15-30',
    ctcBandLabel: '₹15–30 lakh',
    profilesCommitted: 5,
    more: { requestedAt: null, note: null, fulfilledAt: null },
    progress: {
      delivered: 0,
      waiting: 0,
      committed: 5,
      cap: 10,
      fulfilled: false,
      moreOpen: false,
      hired: 0,
    },
    jobPost: null,
    ...over,
    brief: {
      requirementText: '',
      mustHaveSkills: ['Python'],
      niceToHaveSkills: [],
      education: null,
      experienceMin: 6,
      experienceMax: 10,
      locations: ['Pune'],
      workMode: 'HYBRID',
      employmentType: 'FULL_TIME',
      noticePeriod: null,
      ctcMin: 15,
      ctcMax: 30,
      joinBy: null,
      notes: null,
      submittedAt: null,
      ...brief,
    },
  }) as AssistedRole;

describe('the team’s role form', () => {
  const open = (r: AssistedRole) => {
    const req = {
      id: 'req-1',
      offerId: 'offer-1',
      status: 'IN_PROGRESS',
      legacy: false,
      roles: [r],
      totals: { roles: 1, vacancies: r.vacancies, profilesCommitted: r.profilesCommitted },
      limits: { profileRule: DEFAULT_PROFILE_RULE },
    } as unknown as AssistedStaffRequest;
    staff.updateRole.mockResolvedValue(req);
    staff.addRole.mockResolvedValue(req);
    render(
      <RolesSection req={req} canEdit canAdd={false} onAddFor={jest.fn()} onDone={jest.fn()} />,
    );
  };
  const dialog = () => screen.getByRole('dialog');

  it('keeps the candidates a role was sold with, while its level and salary follow the band', async () => {
    open(role());
    fireEvent.click(screen.getByRole('button', { name: 'Edit Engineering Manager' }));
    // Nothing suggests fewer than the 5 it promised
    expect(within(dialog()).queryByText(/^Suggested candidates/)).toBeNull();
    type(within(dialog()).getByLabelText('CTC band'), '5-10');
    expect(valueOf(dialog(), /^Level/)).toBe('MID');
    expect(valueOf(dialog(), /^Salary from/)).toBe('5');
    expect(valueOf(dialog(), /^…to \(lakh\)/)).toBe('10');
    expect(valueOf(dialog(), /^Candidates/)).toBe('5');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(staff.updateRole).toHaveBeenCalledTimes(1));
    const sent = staff.updateRole.mock.calls[0][2];
    expect(sent).toMatchObject({ level: 'MID', ctcBand: '5-10', ctcMin: 5, ctcMax: 10 });
    expect(sent).not.toHaveProperty('profilesCommitted');
  });

  it('leaves a salary of the company’s own, and flags it outside the band', () => {
    open(role({}, { ctcMin: 20, ctcMax: 40, submittedAt: '2026-11-30T10:00:00Z' }));
    expect(screen.getByText('Salary in the brief is outside ₹15–30 lakh')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Engineering Manager' }));
    type(within(dialog()).getByLabelText('CTC band'), '50-70');
    expect(valueOf(dialog(), /^Salary from/)).toBe('20');
    expect(
      within(dialog()).getByText('Outside the CTC band above (₹50–70 lakh).'),
    ).toBeInTheDocument();
  });

  it('leaves a salary the company left empty in a brief it has sent', () => {
    open(role({}, { ctcMin: null, ctcMax: null, submittedAt: '2026-11-30T10:00:00Z' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Engineering Manager' }));
    type(within(dialog()).getByLabelText('CTC band'), '50-70');
    expect(valueOf(dialog(), /^Salary from/)).toBe('');
  });

  it('suggests a new role’s candidates, level and salary from its band', async () => {
    open(role());
    fireEvent.click(screen.getByRole('button', { name: 'Add a role' }));
    expect(valueOf(dialog(), /^Candidates/)).toBe('5');
    type(within(dialog()).getByLabelText('Role'), 'CTO');
    type(within(dialog()).getByLabelText('CTC band'), '70+');
    expect(valueOf(dialog(), /^Candidates/)).toBe('3');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add role' }));
    await waitFor(() => expect(staff.addRole).toHaveBeenCalledTimes(1));
    expect(staff.addRole.mock.calls[0][1]).toMatchObject({
      title: 'CTO',
      level: 'EXECUTIVE',
      profilesCommitted: 3,
      ctcMin: 70,
      ctcMax: null,
    });
  });
});

describe('the company’s brief', () => {
  const open = (r: AssistedRole, over: Partial<AssistedEmployerRequest> = {}) => {
    const req = {
      id: 'req-1',
      source: 'ORDER',
      quoteRequestId: 'quote-1',
      fromQuote: { hiringTimeline: 'WITHIN_A_MONTH', note: 'Two of these are replacements' },
      contactPhone: null,
      roles: [r],
      totals: { roles: 1, vacancies: 1, profilesCommitted: 5, delivered: 0 },
      can: {
        editBrief: false,
        roles: { r1: { editBrief: true, requestMore: false, rename: false } },
      },
      ...over,
    } as unknown as AssistedEmployerRequest;
    employer.updateRoleBrief.mockResolvedValue(req);
    render(<RolesCard req={req} onSaved={jest.fn()} onMore={jest.fn()} />);
  };
  const told = () => screen.queryByText(/We filled in what you told us on your quote/);

  it('says what came from the quote, and when they said they need people', () => {
    open(role());
    expect(told()).toBeInTheDocument();
    expect(screen.getByText('Must-have skills: Python')).toBeInTheDocument();
    expect(screen.getByText('Two of these are replacements')).toBeInTheDocument();
    expect(screen.getByText('Join by On your quote you said: Within a month')).toBeInTheDocument();
    expect(valueOf(document.body, /^Salary from/)).toBe('15');
    expect(screen.queryByText(/You can still send it/)).toBeNull();
  });

  it('says a salary is outside the range, and still sends it', async () => {
    open(role());
    type(screen.getByLabelText(/^…to \(₹ lakh a year\)/), '40');
    expect(
      screen.getByText(/outside the range\s+your offer was priced on \(₹15–30 lakh a year\)/),
    ).toBeInTheDocument();
    type(
      screen.getByLabelText(/^What the person will do/),
      'Leads the platform team of eight engineers.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send the brief' }));
    await waitFor(() => expect(employer.updateRoleBrief).toHaveBeenCalledTimes(1));
    expect(employer.updateRoleBrief.mock.calls[0][2]).toMatchObject({
      ctcMin: 15,
      ctcMax: 40,
      mustHaveSkills: ['Python'],
    });
  });

  it('says nothing came from a quote for a blank brief, or a request the team opened', () => {
    const blank = {
      mustHaveSkills: [],
      locations: [],
      workMode: null,
      employmentType: null,
      experienceMin: null,
      experienceMax: null,
    };
    open(role({}, blank));
    expect(told()).toBeNull();
  });

  it('keeps two open briefs to their own fields', () => {
    const roles = [role(), role({ id: 'r2', title: 'Analyst' }, { ctcMin: 5, ctcMax: 10 })];
    const may = { editBrief: true, requestMore: false, rename: false };
    open(roles[0], {
      roles,
      can: { editBrief: false, roles: { r1: may, r2: may } },
    } as unknown as Partial<AssistedEmployerRequest>);
    expectOwnIds();
    expect(
      screen.getAllByLabelText(/^Salary from/).map((el) => (el as HTMLInputElement).value),
    ).toEqual(['15', '5']);
  });

  it('shows nothing from a quote on a request without one', () => {
    open(role(), { quoteRequestId: null, fromQuote: null, source: 'MANUAL' });
    expect(told()).toBeNull();
    expect(screen.queryByText(/^From your quote/)).toBeNull();
    type(screen.getByLabelText(/^…to \(₹ lakh a year\)/), '40');
    expect(screen.getByText(/outside the range\s+set for this role/)).toBeInTheDocument();
  });
});

// ── Settings ──────────────────────────────────────────────────────────

describe('the settings', () => {
  const saved: AssistedSettings = {
    sla: { claimWithinHours: 4, callWithinHours: 24, dueSoonHours: 24 },
    automation: {
      enabled: true,
      callReminderHours: 2,
      briefNudgeHours: 24,
      autoCompleteAfterDays: 3,
    },
    delivery: {
      maxProfiles: 10,
      byLevel: DEFAULT_PROFILE_RULE.byLevel,
      profilesPerVacancy: 3,
      minProfilesPerRole: 5,
      maxProfilesPerRole: 60,
      watermarkCvs: true,
      allowMoreRequest: true,
    },
    extension: { maxDays: 14 },
    defaults: { validityDays: 5 },
  };
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));

  beforeEach(() => {
    staff.settings.mockResolvedValue(saved);
    staff.saveSettings.mockResolvedValue(saved);
  });

  it('set each level’s candidates, showing what they give', async () => {
    render(<AssistedHiringSettingsPage />);
    // Entry, Mid and no level; then Senior, Executive and Specialized
    expect(await screen.findAllByText('1 vacancy: 5 · 2: 6 · 5: 15')).toHaveLength(3);
    expect(screen.getAllByText('1 vacancy: 3 · 2: 4 · 5: 10')).toHaveLength(3);
    type(screen.getByLabelText('At least, Senior'), '2');
    expect(screen.getByText('1 vacancy: 2 · 2: 4 · 5: 10')).toBeInTheDocument();
    save();
    await waitFor(() => expect(staff.saveSettings).toHaveBeenCalledTimes(1));
    expect(staff.saveSettings.mock.calls[0][0].delivery).toMatchObject({
      byLevel: {
        ...DEFAULT_PROFILE_RULE.byLevel,
        SENIOR: { perVacancy: 2, min: 2 },
      },
      profilesPerVacancy: 3,
      minProfilesPerRole: 5,
    });
  });

  it('refuse a number out of range, and a least above the most', async () => {
    render(<AssistedHiringSettingsPage />);
    const least = await screen.findByLabelText('At least, Executive');
    type(least, '0');
    save();
    expect(showToast.error).toHaveBeenLastCalledWith('Fix the highlighted numbers');
    type(least, '8');
    type(screen.getByLabelText(/^At most/), '7');
    save();
    expect(showToast.error).toHaveBeenLastCalledWith(
      '"At least" must not be more than the most for any role',
    );
    expect(staff.saveSettings).not.toHaveBeenCalled();
  });
});
