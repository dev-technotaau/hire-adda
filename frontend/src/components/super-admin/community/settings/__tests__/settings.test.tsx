/**
 * The community feed's Settings (docs/community-feed/PLAN.md 6.9): what's
 * checked before saving, switching the page on or off, two people at once,
 * and who can change what.
 */
import fs from 'fs';
import path from 'path';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  NUMBER_LIMITS,
  serverProblems,
  settingsProblems,
  TEXT_LIMITS,
  type SettingsForm,
} from '@/lib/community/settings-form';
import type { CommunitySettings } from '@/types/community-admin';
import SettingsPage from '../SettingsPage';

const load = jest.fn();
const save = jest.fn();
jest.mock('@/services/community-admin.service', () => ({
  communityAdmin: {
    settings: () => load(),
    saveSettings: (...args: unknown[]) => save(...args),
    storage: async () => ({ files: 0, bytes: 0, byKind: [], cleanUp: null }),
    publishers: async () => ({ publishers: [] }),
  },
  uploadPhoto: jest.fn(),
}));
const granted = new Set<string>();
jest.mock('@/hooks/use-permissions', () => ({
  usePermissions: () => ({ can: (key: string) => granted.has(key) }),
}));
const confirmed = jest.fn(async (_options: { title: string }) => true);
jest.mock('@/components/ui/dialog-service', () => ({
  confirmDialog: (options: { title: string }) => confirmed(options),
}));
const toast = { error: jest.fn(), success: jest.fn() };
jest.mock('@/components/ui/Toast', () => ({
  showToast: new Proxy({}, { get: (_t, name: string) => (toast as Record<string, unknown>)[name] }),
}));
jest.mock('../../BottomBar', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  BottomBarSpace: () => null,
}));
jest.mock('../../editor/use-leave-guard', () => ({ useLeaveGuard: () => undefined }));

const settings: CommunitySettings = {
  page: {
    on: false,
    offMessage: 'Back soon.',
    heading: 'Fresh requirements',
    intro: 'New openings every day.',
    seoTitle: 'Community Feed',
    seoDescription: 'New hiring requirements.',
  },
  publisher: { name: 'Hire Adda', line: '', logoId: null },
  feed: { pageSize: 20, sort: 'newest', view: 'full', cards: true, cardEvery: 5 },
  reactions: {
    useful: true,
    notUseful: true,
    share: true,
    polls: true,
    showUseful: true,
    showNotUseful: false,
    showShares: true,
  },
  posting: {
    maxMedia: 10,
    maxText: 10_000,
    photos: true,
    videos: true,
    audio: true,
    files: true,
    polls: true,
    videoLinks: true,
    linkPreviews: true,
    buttons: true,
    backgrounds: true,
    labels: ['Urgent'],
    sources: [],
    duplicateDays: 30,
  },
  endDates: { openDays: 30, autoArchive: true, archiveDays: 15 },
  scheduling: { from: '09:00', to: '20:00', gapMinutes: 20, lateHours: 6 },
  safety: {
    oneTapContact: true,
    contactConsent: true,
    message: 'Never pay for a job.',
    hideAfterReports: 0,
  },
  seo: { list: 'REQUIREMENTS_AND_LONG', minWords: 50 },
  trash: { days: 30 },
  storage: { deleteUnused: false },
};
const page = (over: Partial<CommunitySettings> = {}, updatedAt = '2026-12-01T04:00:00.000Z') => ({
  settings: { ...settings, ...over },
  updatedAt,
  updatedBy: { id: 'u1', name: 'Asha' },
  publisher: { name: 'Hire Adda', line: null, logo: null, letter: 'H', gradient: 0 },
});

async function open(): Promise<void> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SettingsPage />
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { level: 1 });
}
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pressSave = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

beforeEach(() => {
  jest.clearAllMocks();
  Element.prototype.scrollIntoView = jest.fn();
  granted.clear();
  ['community.settings.view', 'community.settings.edit'].forEach((key) => granted.add(key));
  confirmed.mockResolvedValue(true);
  load.mockResolvedValue(page());
  save.mockImplementation(async (next: CommunitySettings) => ({ ...page(), settings: next }));
});

describe('what’s checked', () => {
  const problems = (over: object) =>
    settingsProblems({ ...settings, ...over } as unknown as SettingsForm);

  it('finds nothing wrong with the settings it starts with', () => {
    expect(problems({})).toEqual({});
  });

  it('is every text, number and time, in plain words', () => {
    expect(
      problems({ page: { ...settings.page, heading: '  ', seoTitle: 'x'.repeat(71) } }),
    ).toEqual({
      'page.heading': 'Write something here.',
      'page.seoTitle': 'Use up to 70 characters.',
    });
    expect(problems({ publisher: { ...settings.publisher, name: 'H' } })).toEqual({
      'publisher.name': 'Use at least 2 characters.',
    });
    expect(problems({ trash: { days: null } })).toEqual({
      'trash.days': 'Choose a number from 1 to 365.',
    });
    expect(problems({ posting: { ...settings.posting, maxText: 20_001 } })).toEqual({
      'posting.maxText': 'Choose a number from 500 to 20,000.',
    });
    expect(problems({ scheduling: { ...settings.scheduling, to: '09:00' } })).toEqual({
      'scheduling.to': 'Posting hours must end after they start.',
    });
  });

  it('leaves out a number that’s hidden while its switch is off', () => {
    const noDays = { ...settings.endDates, archiveDays: null };
    expect(problems({ endDates: noDays })).toEqual({
      'endDates.archiveDays': 'Choose a number from 0 to 365.',
    });
    expect(problems({ endDates: { ...noDays, autoArchive: false } })).toEqual({});
    expect(problems({ feed: { ...settings.feed, cards: false, cardEvery: null } })).toEqual({});
  });

  it('uses the API’s own limits', () => {
    const api = fs.readFileSync(
      path.resolve(process.cwd(), '../backend/src/community/settings.ts'),
      'utf8',
    );
    const schema = api.slice(api.indexOf('settingsSchema'), api.indexOf('DEFAULT_SETTINGS'));
    const number = (n: number) => `(?:${n}|${n.toLocaleString('en-US').replace(/,/g, '_')})`;
    for (const [name, [least, most]] of Object.entries(NUMBER_LIMITS)) {
      const key = name.split('.')[1];
      // Some of the most are named: the editor's own limits
      expect(schema).toMatch(
        new RegExp(
          `${key}: z\\.number\\(\\)\\.int\\(\\)\\.min\\(${number(least)}\\)\\.max\\((?:${number(most)}|CONTENT_LIMITS\\.\\w+)\\)`,
        ),
      );
    }
    for (const [name, [min, max]] of Object.entries(TEXT_LIMITS)) {
      const key = name.split('.')[1];
      const least = min > 0 ? `, ${min}` : '';
      expect(schema).toMatch(
        new RegExp(`${key}: words\\((?:${max}|CONTENT_LIMITS\\.\\w+)${least}\\)`),
      );
    }
  });

  it('shows the API’s complaints beside their fields too', () => {
    expect(
      serverProblems([
        { field: 'settings.page.heading', message: 'Too long' },
        { field: 'settings.posting.labels.3', message: 'Too long as well' },
        { field: 12 },
        null,
      ]),
    ).toEqual({ 'page.heading': 'Too long', 'posting.labels': 'Too long as well' });
    expect(serverProblems('nonsense')).toEqual({});
  });
});

describe('saving', () => {
  it('is offered once something changes, and can be undone', async () => {
    await open();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    type('Heading on the banner', 'New heading');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByLabelText('Heading on the banner')).toHaveValue('Fresh requirements');
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('sends everything, with when it was loaded', async () => {
    await open();
    type('Days a post stays in Trash', '45');
    pressSave();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Settings saved'));
    expect(save).toHaveBeenCalledWith(
      { ...settings, trash: { days: 45 } },
      '2026-12-01T04:00:00.000Z',
    );
    expect(confirmed).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('keeps closed posts when Move closed posts to Archive is off', async () => {
    await open();
    const days = 'Days before a closed post moves to Archive';
    expect(screen.getByLabelText(days)).toHaveValue('15');
    fireEvent.click(screen.getByRole('switch', { name: /^Move closed posts to Archive/ }));
    expect(screen.queryByLabelText(days)).not.toBeInTheDocument();
    pressSave();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Settings saved'));
    expect(save).toHaveBeenCalledWith(
      { ...settings, endDates: { openDays: 30, autoArchive: false, archiveDays: 15 } },
      '2026-12-01T04:00:00.000Z',
    );
  });

  it('saves a hidden number that isn’t right as it was', async () => {
    await open();
    type('Days before a closed post moves to Archive', '');
    fireEvent.click(screen.getByRole('switch', { name: /^Move closed posts to Archive/ }));
    pressSave();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Settings saved'));
    expect(toast.error).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        endDates: { openDays: 30, autoArchive: false, archiveDays: 15 },
      }),
      expect.anything(),
    );
  });

  it('stops at a problem, says where it is, and shows it there', async () => {
    await open();
    type('Days a post stays in Trash', '');
    pressSave();
    expect(toast.error).toHaveBeenCalledWith('Trash and storage: Choose a number from 1 to 365.');
    expect(await screen.findByText('Choose a number from 1 to 365.')).toBeVisible();
    expect(save).not.toHaveBeenCalled();
  });

  it('asks before the page goes on or off', async () => {
    confirmed.mockResolvedValueOnce(false);
    await open();
    fireEvent.click(screen.getByRole('switch', { name: /^Community Feed/ }));
    pressSave();
    await waitFor(() =>
      expect(confirmed).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Switch the Community Feed on?' }),
      ),
    );
    expect(save).not.toHaveBeenCalled();

    pressSave();
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({ page: { ...settings.page, on: true } }),
        expect.anything(),
      ),
    );
  });

  it('never replaces someone else’s changes: it offers to load them instead', async () => {
    save.mockRejectedValueOnce({
      code: 'STALE_WRITE',
      message: 'Someone else changed the settings.',
      statusCode: 409,
    });
    await open();
    type('Heading on the banner', 'Mine');
    pressSave();
    expect(await screen.findByText('Your changes weren’t saved')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    load.mockResolvedValue(page({ page: { ...settings.page, heading: 'Theirs' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Load the new settings' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Heading on the banner')).toHaveValue('Theirs'),
    );
    expect(screen.queryByText('Your changes weren’t saved')).not.toBeInTheDocument();
  });

  it('warns before personal details are protected less', async () => {
    await open();
    expect(screen.queryByText('Check with your lawyer first')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: /Staff must confirm contact/ }));
    expect(screen.getByText('Check with your lawyer first')).toBeVisible();
  });
});

describe('who can see and change them', () => {
  it('can be looked at without changing anything', async () => {
    granted.delete('community.settings.edit');
    await open();
    expect(screen.getByText(/You can look at these settings/)).toBeVisible();
    expect(screen.getByLabelText('Heading on the banner')).toBeDisabled();
    expect(screen.getByRole('switch', { name: /^Community Feed/ })).toBeDisabled();
  });

  it('is only the publishers, for someone who manages just those', async () => {
    granted.clear();
    granted.add('community.publishers.manage');
    await open();
    expect(screen.getByRole('heading', { level: 1, name: 'Publishers' })).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Add a publisher' })).toBeVisible();
    expect(load).not.toHaveBeenCalled();
  });
});
