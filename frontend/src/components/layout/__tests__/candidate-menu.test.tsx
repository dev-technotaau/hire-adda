/**
 * The links only some candidates have, in the sidebar, the mobile menu and the
 * command palette (hooks/use-candidate-menu; 30 Nov 2026): Interview Prep for
 * freshers, and Requests to Connect mostly for experienced candidates. Who has
 * which is the server's rule (backend candidate-menu.test.ts); here, that every
 * menu follows it, shows neither before it knows, and remembers this account's
 * last answer, never another's.
 */
import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils';
import AnonymousProfileCard from '@/components/candidate/AnonymousProfileCard';
import KeyboardShortcuts from '@/components/common/KeyboardShortcuts';
import MobileSidebar from '@/components/layout/MobileSidebar';
import Sidebar from '@/components/layout/Sidebar';
import { QUERY_KEYS } from '@/constants/config';
import { candidateService } from '@/services/candidate.service';
import { useAuthStore } from '@/store/auth.store';
import type { AnonymousState } from '@/types/anonymous-profile';
import type { User } from '@/types/auth';
import type { CandidateMenu } from '@/types/candidate-menu';

// Sign-out and sockets load it, and it needs a browser's fetch as it loads
jest.mock('@/lib/firebase', () => ({}));

let mockRole = 'CANDIDATE';
jest.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({
    user: { id: 'user-1', role: mockRole, firstName: 'Asha', lastName: 'Rao' },
    isAuthenticated: true,
    isLoading: false,
    logout: jest.fn(),
  }),
}));
jest.mock('@/hooks/use-assisted-hiring', () => ({
  useNavEntitlements: () => ({ hasFeature: () => false, isLoading: false }),
}));
jest.mock('@/hooks/use-permissions', () => ({
  usePermissions: () => ({
    can: () => false,
    canAny: () => false,
    isSuperAdmin: false,
    isLoading: false,
  }),
}));
jest.mock('@/hooks/use-team-context', () => ({
  useTeamContext: () => ({ can: () => true, isLoading: false, inCompany: true, pending: 0 }),
}));
// Both pages pinned: a pinned link goes when its page isn't theirs
jest.mock('@/hooks/use-sidebar-prefs', () => ({
  useSidebarPrefs: () => ({
    pins: ['/candidate/connect-requests', '/candidate/interview-prep'],
    isPinned: () => false,
    togglePin: jest.fn(),
    movePin: jest.fn(),
    setExpanded: jest.fn(),
  }),
}));
jest.mock('@/hooks/use-nav-counters', () => ({
  useNavCounters: () => ({ data: { counts: {} } }),
  useNavCountersLive: () => undefined,
}));
jest.mock('@/hooks/use-notifications', () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock('@/hooks/use-socket', () => ({ useSocket: () => ({ socket: null }) }));
jest.mock('@/hooks/use-box-smooth-scroll', () => ({ useBoxSmoothScroll: () => undefined }));
jest.mock('@/components/ui/Toast', () => ({
  showToast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));
jest.mock('@/services/candidate.service', () => ({
  candidateService: { getMenu: jest.fn(), getAnonymous: jest.fn(), setAnonymous: jest.fn() },
}));

const getMenu = jest.mocked(candidateService.getMenu);

const FRESHER: CandidateMenu = { connectRequests: false, interviewPrep: true };
const EXPERIENCED: CandidateMenu = { connectRequests: true, interviewPrep: false };
const NEITHER: CandidateMenu = { connectRequests: false, interviewPrep: false };

const REMEMBERED = 'ha:candidate-menu';
const remember = (userId: string, menu: CandidateMenu) =>
  localStorage.setItem(REMEMBERED, JSON.stringify({ userId, menu }));

const never = () => new Promise<never>(() => undefined);
/** It's been asked for, and whatever came back is on the screen */
const answered = async () => {
  await waitFor(() => expect(getMenu).toHaveBeenCalled());
  await act(async () => undefined);
};

function signInAs(role: string) {
  mockRole = role;
  act(() => {
    useAuthStore.setState({
      user: { id: 'user-1', role, firstName: 'Asha', lastName: 'Rao' } as unknown as User,
    });
  });
}

const PREP = 'Interview Prep';
const REQUESTS = 'Requests to Connect';
const shows = (label: string) => screen.queryAllByText(label).length > 0;

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  Element.prototype.scrollIntoView = jest.fn();
  signInAs('CANDIDATE');
  getMenu.mockResolvedValue(NEITHER);
});

const openPalette = () => fireEvent.keyDown(document, { key: 'k', ctrlKey: true });

const MENUS: Array<[string, () => void]> = [
  ['the sidebar', () => void render(<Sidebar />)],
  ['the mobile menu', () => void render(<MobileSidebar />)],
  [
    'the command palette',
    () => {
      render(<KeyboardShortcuts />);
      openPalette();
    },
  ],
];

describe.each(MENUS)('%s', (_menu, open) => {
  it('has Interview Prep for a fresher, and not Requests to Connect', async () => {
    getMenu.mockResolvedValue(FRESHER);
    open();
    expect((await screen.findAllByText(PREP)).length).toBeGreaterThan(0);
    expect(shows(REQUESTS)).toBe(false);
  });

  it('has Requests to Connect for an experienced candidate, and not Interview Prep', async () => {
    getMenu.mockResolvedValue(EXPERIENCED);
    open();
    expect((await screen.findAllByText(REQUESTS)).length).toBeGreaterThan(0);
    expect(shows(PREP)).toBe(false);
  });

  it('has both for a fresher who has requests', async () => {
    getMenu.mockResolvedValue({ connectRequests: true, interviewPrep: true });
    open();
    expect((await screen.findAllByText(REQUESTS)).length).toBeGreaterThan(0);
    expect(shows(PREP)).toBe(true);
  });

  it.each([
    ['before it knows', never],
    ['when it can’t find out', () => Promise.reject(new Error('offline'))],
  ])('has neither %s, pinned or not', async (_when, answer) => {
    getMenu.mockImplementation(answer);
    open();
    await answered();
    expect(shows(PREP)).toBe(false);
    expect(shows(REQUESTS)).toBe(false);
  });

  it.each([
    ['until the new one comes', never],
    ['when a new one can’t be had', () => Promise.reject(new Error('offline'))],
  ])('shows what this account’s last answer said %s', async (_when, answer) => {
    remember('user-1', FRESHER);
    getMenu.mockImplementation(answer);
    open();
    await answered();
    expect(shows(PREP)).toBe(true);
    expect(shows(REQUESTS)).toBe(false);
  });
});

describe('the rest of a candidate’s menu', () => {
  it.each([
    ['a fresher', FRESHER],
    ['an experienced candidate', EXPERIENCED],
  ])('is the same for %s', async (_who, menu) => {
    getMenu.mockResolvedValue(menu);
    render(<Sidebar />);
    await answered();
    for (const label of [
      'Dashboard',
      'Profile',
      'Resume Builder',
      'Search Jobs',
      'Job Alerts',
      'Applications',
      'Following',
      'My Reviews',
      'Settings',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });
});

describe('what’s remembered', () => {
  it('is asked for again each time, and replaced by the answer', async () => {
    remember('user-1', EXPERIENCED);
    getMenu.mockResolvedValue(FRESHER);
    render(<Sidebar />);
    expect(shows(REQUESTS)).toBe(true);
    expect((await screen.findAllByText(PREP)).length).toBeGreaterThan(0);
    expect(shows(REQUESTS)).toBe(false);
    expect(JSON.parse(localStorage.getItem(REMEMBERED) ?? '')).toEqual({
      userId: 'user-1',
      menu: FRESHER,
    });
  });

  it('is never another account’s', async () => {
    remember('user-2', { connectRequests: true, interviewPrep: true });
    getMenu.mockImplementation(never);
    render(<Sidebar />);
    await answered();
    expect(shows(PREP)).toBe(false);
    expect(shows(REQUESTS)).toBe(false);
  });

  it.each([
    ['isn’t JSON', '{broken'],
    ['isn’t what we saved', '"hello"'],
    ['has no links', JSON.stringify({ userId: 'user-1' })],
    [
      'has something else as a link',
      JSON.stringify({ userId: 'user-1', menu: { interviewPrep: 'yes', connectRequests: 1 } }),
    ],
  ])('shows no link when it %s', async (_what, saved) => {
    localStorage.setItem(REMEMBERED, saved);
    getMenu.mockImplementation(never);
    render(<Sidebar />);
    await answered();
    expect(shows(PREP)).toBe(false);
    expect(shows(REQUESTS)).toBe(false);
  });

  it('isn’t needed: the menu works when it can’t be kept', async () => {
    const { getItem, setItem } = Storage.prototype;
    const refuse = (key: string) => {
      if (key === REMEMBERED) throw new Error('storage is full or off');
    };
    const get = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(function (
      this: Storage,
      key: string,
    ) {
      refuse(key);
      return getItem.call(this, key);
    });
    const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      refuse(key);
      setItem.call(this, key, value);
    });
    try {
      getMenu.mockResolvedValue(FRESHER);
      render(<Sidebar />);
      expect((await screen.findAllByText(PREP)).length).toBeGreaterThan(0);
      expect(set).toHaveBeenCalledWith(REMEMBERED, expect.any(String));
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});

describe('asking', () => {
  it('is once for all the menus, and waits for the palette to open', async () => {
    const { unmount } = render(<KeyboardShortcuts />);
    await act(async () => undefined);
    // The palette is on every page of the site
    expect(getMenu).not.toHaveBeenCalled();
    openPalette();
    await answered();
    expect(getMenu).toHaveBeenCalledTimes(1);
    unmount();

    getMenu.mockClear();
    render(
      <>
        <Sidebar />
        <MobileSidebar />
        <KeyboardShortcuts />
      </>,
    );
    openPalette();
    await answered();
    expect(getMenu).toHaveBeenCalledTimes(1);
  });

  it.each(['EMPLOYER', 'ADMIN', 'SUPER_ADMIN'])('is only for candidates (%s)', async (role) => {
    remember('user-1', { connectRequests: true, interviewPrep: true });
    signInAs(role);
    render(<Sidebar />);
    await act(async () => undefined);
    expect(getMenu).not.toHaveBeenCalled();
    expect(shows(PREP)).toBe(false);
    expect(shows(REQUESTS)).toBe(false);
  });

  it('happens again when the anonymous profile is turned off', async () => {
    const on: AnonymousState = {
      on: true,
      since: '2026-11-28T10:00:00.000Z',
      entitled: true,
      available: true,
      experienced: false,
      showSwitch: true,
      showRequests: true,
      label: 'Fresher',
      pendingRequests: 0,
    };
    jest.mocked(candidateService.getAnonymous).mockResolvedValue(on);
    jest
      .mocked(candidateService.setAnonymous)
      .mockResolvedValue({ ...on, on: false, showSwitch: false, showRequests: false });
    getMenu
      .mockResolvedValueOnce({ connectRequests: true, interviewPrep: true })
      .mockResolvedValue(FRESHER);
    render(
      <>
        <Sidebar />
        <AnonymousProfileCard />
      </>,
    );
    expect((await screen.findAllByText(REQUESTS)).length).toBeGreaterThan(0);
    fireEvent.click(await screen.findByRole('switch'));
    await waitFor(() => expect(shows(REQUESTS)).toBe(false));
    expect(shows(PREP)).toBe(true);
  });
});

// Everything that depends on the career stage is under the profile's key
describe('saving the profile', () => {
  it.each<[string, readonly unknown[]]>([
    ['the menus', [...QUERY_KEYS.CANDIDATES.MENU, 'user-1']],
    ['the anonymous profile', QUERY_KEYS.CANDIDATES.ANONYMOUS],
    ['Interview Prep', QUERY_KEYS.CANDIDATES.INTERVIEW_PREP(null)],
    ['Interview Prep for a kind of role', QUERY_KEYS.CANDIDATES.INTERVIEW_PREP('sales')],
    ['the dashboard’s cards for their stage', QUERY_KEYS.CANDIDATES.STAGE_INSIGHTS],
    ['the stage alerts', QUERY_KEYS.CANDIDATES.STAGE_ALERTS],
    ['the pay card', QUERY_KEYS.CANDIDATES.PAY_INSIGHTS],
    ['the stage coach', QUERY_KEYS.RECOMMENDATIONS.STAGE_COACH],
  ])('refreshes %s, so a new career stage shows at once', async (_what, queryKey) => {
    const client = new QueryClient();
    client.setQueryData(queryKey, { old: true });
    await client.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.PROFILE });
    expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true);
    client.clear();
  });
});
