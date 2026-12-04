/**
 * The anonymous profile is for experienced candidates (STAGE-FEATURES EP4).
 * Until 30 Nov 2026 a fresher saw it in the menus, Settings, the requests
 * page and their Premium features. Who may see what is the server's rule
 * (showSwitch, showRequests: backend anonymous-profile.test.ts); here, that
 * every place follows it, never shows it while it loads, and keeps what
 * someone who already uses it needs. The menus are in candidate-menu.test.tsx.
 */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils';
import ConnectRequestsPage from '@/app/candidate/connect-requests/page';
import CandidatePremiumShowcase from '@/components/billing/candidate-premium/CandidatePremiumShowcase';
import AnonymousProfileCard from '@/components/candidate/AnonymousProfileCard';
import StaffAnonymousSwitch from '@/components/super-admin/StaffAnonymousSwitch';
import { showToast } from '@/components/ui/Toast';
import { adminService } from '@/services/admin.service';
import { candidateService } from '@/services/candidate.service';
import type { AnonymousState, CandidateConnectRequest } from '@/types/anonymous-profile';

// ── What they stand on ────────────────────────────────────────────────

jest.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'user-1', role: 'CANDIDATE' }, isAuthenticated: true }),
}));
jest.mock('@/components/layout/DashboardLayout', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
const mockUpgrade = jest.fn();
jest.mock('@/components/billing/UpgradeModal', () => ({
  useUpgradeModal: () => ({ open: mockUpgrade, modal: null }),
}));
jest.mock('@/components/ui/Toast', () => ({
  showToast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));
jest.mock('@/services/candidate.service', () => ({
  candidateService: {
    getAnonymous: jest.fn(),
    setAnonymous: jest.fn(),
    getConnectRequests: jest.fn(),
    answerConnectRequest: jest.fn(),
  },
}));
jest.mock('@/services/admin.service', () => ({
  adminService: { getCandidateAnonymous: jest.fn(), setCandidateAnonymous: jest.fn() },
}));

const getAnonymous = jest.mocked(candidateService.getAnonymous);
const setAnonymous = jest.mocked(candidateService.setAnonymous);
const getConnectRequests = jest.mocked(candidateService.getConnectRequests);
const getCandidateAnonymous = jest.mocked(adminService.getCandidateAnonymous);

/** An experienced candidate's: off, and not on the plan */
const state = (over: Partial<AnonymousState> = {}): AnonymousState => ({
  on: false,
  since: null,
  entitled: false,
  available: true,
  experienced: true,
  showSwitch: true,
  showRequests: true,
  label: 'Data Analyst · 4 years',
  pendingRequests: 0,
  ...over,
});
const FRESHER = state({ experienced: false, showSwitch: false, showRequests: false });
/** It was on before they became a fresher */
const FRESHER_WITH_IT_ON = state({ on: true, entitled: true, experienced: false });

const request = (over: Partial<CandidateConnectRequest> = {}): CandidateConnectRequest => ({
  id: 'request-1',
  status: 'PENDING',
  company: { id: 'company-1', name: 'Acme', logo: null, slug: null, isVerified: false },
  job: null,
  message: null,
  createdAt: '2026-11-28T10:00:00.000Z',
  respondedAt: null,
  ...over,
});

const never = () => new Promise<never>(() => undefined);
/** The state has been answered, and what it changes is on the screen */
const answered = async () => {
  await waitFor(() => expect(getAnonymous).toHaveBeenCalled());
  await act(async () => undefined);
};

beforeEach(() => {
  jest.clearAllMocks();
  getAnonymous.mockResolvedValue(state());
  getConnectRequests.mockResolvedValue([]);
});

// ── Settings → Privacy ────────────────────────────────────────────────

describe('the Settings card', () => {
  it('shows an experienced candidate the switch, locked until they have the plan', async () => {
    render(<AnonymousProfileCard />);
    expect(await screen.findByRole('switch')).toBeDisabled();
    expect(screen.getByText('Get Candidate Premium')).toBeInTheDocument();
  });

  it('shows a fresher nothing, so there’s no plan to buy for it', async () => {
    getAnonymous.mockResolvedValue({ ...FRESHER, entitled: true });
    const { container } = render(<AnonymousProfileCard />);
    await answered();
    expect(container).toBeEmptyDOMElement();
  });

  it('lets a fresher who has it on turn it off, and says it won’t turn on again', async () => {
    getAnonymous.mockResolvedValue(FRESHER_WITH_IT_ON);
    setAnonymous.mockResolvedValue(FRESHER);
    const { container } = render(<AnonymousProfileCard />);
    const toggle = await screen.findByRole('switch');
    expect(toggle).toBeChecked();
    expect(toggle).toBeEnabled();
    expect(screen.getByText(/you can’t turn it on\s+again/)).toBeInTheDocument();

    fireEvent.click(toggle);
    await waitFor(() => expect(setAnonymous).toHaveBeenCalledWith(false));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(showToast.success).toHaveBeenCalledWith('Employers see your name and profile again');
  });

  it('tells a fresher whose plan has ended about their stage, not the plan', async () => {
    getAnonymous.mockResolvedValue({ ...FRESHER_WITH_IT_ON, entitled: false });
    render(<AnonymousProfileCard />);
    expect(await screen.findByText(/student or fresher/)).toBeInTheDocument();
    expect(screen.queryByText(/Your plan has ended/)).toBeNull();
  });

  it('says why and checks again when their career stage changed elsewhere', async () => {
    getAnonymous.mockResolvedValueOnce(state({ entitled: true })).mockResolvedValue(FRESHER);
    setAnonymous.mockRejectedValue({ code: 'EXPERIENCED_ONLY', message: 'For experienced' });
    const { container } = render(<AnonymousProfileCard />);
    fireEvent.click(await screen.findByRole('switch'));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith('For experienced'));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(mockUpgrade).not.toHaveBeenCalled();
  });
});

// ── The requests page ─────────────────────────────────────────────────

describe('the requests page', () => {
  it('offers an experienced candidate the switch', async () => {
    render(<ConnectRequestsPage />);
    expect(await screen.findByText('No requests yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Turn it on' })).toHaveAttribute(
      'href',
      '/candidate/settings?tab=privacy',
    );
  });

  it('tells a fresher who it’s for, with a way to correct their stage', async () => {
    getAnonymous.mockResolvedValue(FRESHER);
    render(<ConnectRequestsPage />);
    expect(await screen.findByText('This is for experienced candidates')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Update your career stage' })).toHaveAttribute(
      'href',
      '/candidate/profile?focus=career-stage',
    );
    expect(screen.queryByText('Turn it on')).toBeNull();
    expect(screen.queryByText('No requests yet')).toBeNull();
  });

  it('shows neither page before we know which is theirs', async () => {
    getAnonymous.mockImplementation(never);
    render(<ConnectRequestsPage />);
    await waitFor(() => expect(getConnectRequests).toHaveBeenCalled());
    await answered();
    expect(screen.queryByText('No requests yet')).toBeNull();
    expect(screen.queryByText('This is for experienced candidates')).toBeNull();
  });

  it('still lets a fresher answer a request, without offering the switch', async () => {
    getAnonymous.mockResolvedValue(
      state({ experienced: false, showSwitch: false, showRequests: true, pendingRequests: 1 }),
    );
    getConnectRequests.mockResolvedValue([request()]);
    render(<ConnectRequestsPage />);
    expect(await screen.findByText('Acme')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
    expect(screen.queryByText('Turn it on')).toBeNull();
  });

  it('never hides a request, whatever else it was told', async () => {
    getAnonymous.mockResolvedValue(FRESHER);
    getConnectRequests.mockResolvedValue([request()]);
    render(<ConnectRequestsPage />);
    expect(await screen.findByText('Acme')).toBeInTheDocument();
  });

  it('keeps a fresher who has it on a way to their switch', async () => {
    getAnonymous.mockResolvedValue(FRESHER_WITH_IT_ON);
    render(<ConnectRequestsPage />);
    expect(
      await screen.findByRole('link', { name: 'Anonymous profile settings' }),
    ).toBeInTheDocument();
  });

  it('doesn’t call an experienced candidate a fresher while the site has it off', async () => {
    getAnonymous.mockResolvedValue(
      state({ available: false, showSwitch: false, showRequests: false }),
    );
    render(<ConnectRequestsPage />);
    expect(
      await screen.findByText('The anonymous profile isn’t available right now'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Update your career stage')).toBeNull();
  });
});

// ── Premium's features ────────────────────────────────────────────────

describe('Candidate Premium’s features', () => {
  /** Which of the cards for one career stage are there */
  const stageCards = () =>
    ['Fresher toolkit', 'Career-move toolkit', 'Anonymous profile'].filter((name) =>
      screen.queryByRole('heading', { name }),
    );
  const ALL = ['Fresher toolkit', 'Career-move toolkit', 'Anonymous profile'];

  it.each<[string, AnonymousState, string[]]>([
    ['an experienced candidate', state(), ['Career-move toolkit', 'Anonymous profile']],
    ['a fresher', FRESHER, ['Fresher toolkit']],
    [
      'a fresher who has the anonymous profile on',
      FRESHER_WITH_IT_ON,
      ['Fresher toolkit', 'Anonymous profile'],
    ],
    [
      'an experienced candidate while the site has it off',
      state({ available: false, showSwitch: false, showRequests: false }),
      ['Career-move toolkit'],
    ],
  ])('lead %s only to their own, and keep the rest', async (_who, theirs, cards) => {
    getAnonymous.mockResolvedValue(theirs);
    render(<CandidatePremiumShowcase mode="use" compact />);
    // Until we know, none shows: it could be the other stage's
    expect(stageCards()).toEqual([]);
    await waitFor(() => expect(stageCards()).toEqual(cards));
    expect(screen.getByRole('heading', { name: 'Pay insights' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Stage alerts' })).toBeInTheDocument();
  });

  it('all show if we can’t tell', async () => {
    getAnonymous.mockRejectedValue({ statusCode: 500 });
    render(<CandidatePremiumShowcase mode="use" compact />);
    await waitFor(() => expect(stageCards()).toEqual(ALL));
  });

  it.each(['buy', 'discover'] as const)(
    'all show before buying (%s), saying who they’re for, and ask nothing',
    async (mode) => {
      render(<CandidatePremiumShowcase mode={mode} />);
      await act(async () => undefined);
      expect(stageCards()).toEqual(ALL);
      expect(screen.getByText(/^For experienced candidates: employers see/)).toBeInTheDocument();
      expect(getAnonymous).not.toHaveBeenCalled();
    },
  );
});

// ── The staff editor ──────────────────────────────────────────────────

describe('the staff switch', () => {
  it('turns it on for an experienced candidate, plan or not', async () => {
    getCandidateAnonymous.mockResolvedValue(state());
    render(<StaffAnonymousSwitch userId="cand-1" />);
    expect(await screen.findByRole('switch')).toBeEnabled();
    expect(screen.getByText(/staff can still turn it on/)).toBeInTheDocument();
  });

  it('won’t for a fresher, and says what to do if that’s wrong', async () => {
    getCandidateAnonymous.mockResolvedValue(FRESHER);
    render(<StaffAnonymousSwitch userId="cand-1" />);
    expect(await screen.findByRole('switch')).toBeDisabled();
    expect(screen.getByText(/change their career stage below and save/)).toBeInTheDocument();
  });

  it('still turns it off for one who has it on', async () => {
    getCandidateAnonymous.mockResolvedValue(FRESHER_WITH_IT_ON);
    render(<StaffAnonymousSwitch userId="cand-1" />);
    const toggle = await screen.findByRole('switch');
    expect(toggle).toBeChecked();
    expect(toggle).toBeEnabled();
    expect(screen.getByText(/once it’s off it can’t be turned on again/)).toBeInTheDocument();
  });
});
