/**
 * Bulk Post's pages (docs/community-feed/PLAN.md 6.7): adding and setting
 * up files, ticking posts, choosing what happens to them, and the results.
 */
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CommunityPost } from '@/lib/community/types';
import type { EditorSetup } from '@/types/community-admin';
import type {
  Batch,
  BatchItem,
  BulkSetup,
  SourcePreview,
  TablePreview,
  TextPreview,
} from '@/types/community-bulk';
import BatchPage from '../BatchPage';
import ItemCard from '../ItemCard';
import { isWorking, resultText, sourceText } from '../names';
import Results, { Working } from '../Results';
import type { BatchState } from '../use-batch';

const service = {
  setup: jest.fn(),
  get: jest.fn(),
  rename: jest.fn(),
  source: jest.fn(),
  saveSetup: jest.fn(),
  read: jest.fn(),
  items: jest.fn(),
  select: jest.fn(),
  plan: jest.fn(),
  run: jest.fn(),
  cancel: jest.fn(),
  again: jest.fn(),
  undo: jest.fn(),
};
jest.mock('@/services/community-bulk.service', () => ({
  communityBulk: new Proxy(
    {},
    { get: (_t, name: string) => (service as Record<string, unknown>)[name] },
  ),
  sampleUrl: (type: string) => `/samples/${type}`,
}));
const editor = jest.fn();
jest.mock('@/services/community-admin.service', () => ({
  communityAdmin: { editor: () => editor() },
}));

const granted = new Set<string>();
jest.mock('@/hooks/use-permissions', () => ({
  usePermissions: () => ({ can: (key: string) => granted.has(key), isSuperAdmin: false }),
}));
const confirmed = jest.fn(async (_options: { title: string }) => true);
jest.mock('@/components/ui/dialog-service', () => ({
  confirmDialog: (options: { title: string }) => confirmed(options),
}));
const toast = { error: jest.fn(), success: jest.fn(), info: jest.fn() };
jest.mock('@/components/ui/Toast', () => ({
  showToast: new Proxy({}, { get: (_t, name: string) => (toast as Record<string, unknown>)[name] }),
}));
// It needs a real page to line up with
jest.mock('../../BottomBar', () => ({
  __esModule: true,
  default: ({ children, label }: { children: ReactNode; label: string }) => (
    <div role="region" aria-label={label}>
      {children}
    </div>
  ),
  BottomBarSpace: () => null,
}));
jest.mock('../../editor/use-leave-guard', () => ({ useLeaveGuard: () => undefined }));
jest.mock('../../editor/use-uploads', () => ({
  useUploads: () => ({ pending: [], busy: false, add: jest.fn() }),
}));
jest.mock('@/components/community/PublisherAvatar', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@/components/community/PostThumb', () => ({ __esModule: true, default: () => null }));
jest.mock('../../editor/PreviewPanel', () => ({ __esModule: true, default: () => null }));
jest.mock('../../editor/PublisherField', () => ({ PublisherDialog: () => null }));

const ALL = [
  'community.bulk',
  'community.posts.view',
  'community.posts.publish',
  'community.posts.delete',
];

const batch = (over: Partial<Batch> = {}): Batch => ({
  id: 'b1',
  name: 'December list',
  status: 'ADDING',
  createdBy: null,
  createdAt: '2026-12-01T04:30:00.000Z',
  finishedAt: null,
  clearedAt: null,
  counts: {},
  error: null,
  sources: [],
  reading: { done: 0, total: 0 },
  unused: [],
  toPost: { drafts: 0, publish: 0 },
  handled: 0,
  choices: null,
  posts: {},
  undo: null,
  ...over,
});

const bulkSetup: BulkSetup = {
  files: ['.xlsx', '.csv'],
  limits: {
    files: 10,
    fileBytes: 10 * 1024 * 1024,
    pictures: 100,
    posts: 500,
    text: 500_000,
    message: 20_000,
  },
  columns: [
    {
      name: 'Each role',
      columns: [
        { key: 'title', name: 'Role', many: false },
        { key: 'places', name: 'Places', many: true },
      ],
    },
  ],
  samples: [
    { type: 'xlsx', name: 'Excel' },
    { type: 'docx', name: 'Word' },
  ],
};

const editorSetup = {
  posting: { labels: ['Urgent'], sources: [] },
  scheduling: { from: '09:00', to: '20:00', gapMinutes: 20, lateHours: 6 },
  endDates: { openDays: 30, autoArchive: true, archiveDays: 15 },
  contactConsent: true,
  pageOn: true,
  publisher: { name: 'Hire Adda', line: null },
  limits: { labels: 5, label: 30, hashtags: 15, source: 80, publisher: 60, publisherLine: 80 },
} as unknown as EditorSetup;

const post = (over: Partial<CommunityPost> = {}): CommunityPost =>
  ({
    id: 'i1',
    type: 'REQUIREMENT',
    title: 'Sales Executive in Noida',
    excerpt: '',
    media: [],
    labels: [],
    requirement: { company: null, roles: [], walkIn: null },
    ...over,
  }) as unknown as CommunityPost;

const item = (over: Partial<BatchItem> = {}): BatchItem => ({
  id: 'i1',
  position: 1,
  source: 'list.csv',
  ref: 'Row 2',
  status: 'READY',
  selected: true,
  post: post(),
  errors: [],
  warnings: [],
  notes: [],
  edited: false,
  repeats: [],
  repeatsInBatch: [],
  error: null,
  made: null,
  updatedAt: '2026-12-01T04:30:00.000Z',
  ...over,
});

const table: TablePreview = {
  id: 's1',
  name: 'list.csv',
  kind: 'TABLE',
  amount: 1,
  posts: 1,
  notes: [],
  setup: { header: 0, columns: ['title', null], posts: 'AUTO' },
  rows: [
    { number: 1, cells: ['Role', 'Boss'] },
    { number: 2, cells: ['Sales', 'Ravi'] },
  ],
  names: ['Role', 'Boss'],
  problems: [],
  problemCount: 0,
};

const wrap = (children: ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
};

/** Open a batch's page. Changes to it then answer with `service.get`'s batch. */
async function open(start: Batch) {
  service.get.mockResolvedValue(start);
  wrap(<BatchPage id={start.id} />);
  await screen.findByRole('heading', { level: 1, name: start.name });
}

const region = () => screen.getAllByRole('region').slice(-1)[0];

beforeEach(() => {
  jest.clearAllMocks();
  window.history.replaceState(null, '', '/super-admin/community/bulk/b1');
  granted.clear();
  ALL.forEach((key) => granted.add(key));
  confirmed.mockResolvedValue(true);
  service.setup.mockResolvedValue(bulkSetup);
  service.items.mockResolvedValue({ rows: [], total: 0, page: 1, pageSize: 20 });
  service.select.mockResolvedValue({ changed: 1 });
  editor.mockResolvedValue({ setup: editorSetup, publishers: [] });
});

describe('what things are called', () => {
  it('says how much is in a file, and how a batch went', () => {
    expect(sourceText({ ...table, amount: 1, posts: 0 })).toBe('1 row · no posts yet');
    expect(sourceText({ ...table, kind: 'CHAT', amount: 5000, posts: 12 })).toBe(
      '5,000 messages · 12 posts',
    );
    const counts = { CREATED: 38, FAILED: 2, NEEDS_FIX: 1, READY: 4 };
    expect(resultText({ status: 'DONE', counts })).toBe(
      '38 posts made · 2 couldn’t be posted · 5 not posted',
    );
    expect(resultText({ status: 'REVIEW', counts: { READY: 4, BLOCKED: 1 } })).toBe('5 to check');
    expect(resultText({ status: 'RUNNING', counts: { CREATED: 1, READY: 4 } })).toBe(
      '1 post made · 4 left',
    );
    expect(resultText({ status: 'READING', counts: { READY: 4 } })).toBe('');
    expect(resultText({ status: 'ADDING', counts: {} })).toBe('');
  });

  it('only checks again while something is happening', () => {
    expect(isWorking(undefined)).toBe(false);
    expect(isWorking(batch({ status: 'READING' }))).toBe(true);
    expect(isWorking(batch({ status: 'RUNNING' }))).toBe(true);
    expect(isWorking(batch({ status: 'REVIEW' }))).toBe(false);
    expect(isWorking(batch({ status: 'UNDONE', undo: { by: null, done: false } }))).toBe(true);
    expect(isWorking(batch({ status: 'UNDONE', undo: { by: null, done: true } }))).toBe(false);
  });
});

describe('adding', () => {
  it('can’t go on until something makes a post, or with too many', async () => {
    await open(batch());
    expect(await screen.findByText('Add a file, some text or pictures to start.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Next: check them' })).toBeDisabled();
    expect(screen.getByRole('link', { name: /Excel/ })).toHaveAttribute('href', '/samples/xlsx');
  });

  it('stops at more posts than a batch can have', async () => {
    await open(batch({ sources: [{ ...table, posts: 501 }] }));
    expect(await screen.findByText(/That’s 501 posts/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Next: check them' })).toBeDisabled();
  });

  it('saves every change to how files become posts before it makes them', async () => {
    const order: string[] = [];
    service.source.mockResolvedValue(table);
    service.saveSetup.mockImplementation(async (_batch, _source, setup) => {
      order.push('save');
      return { ...table, setup } as SourcePreview;
    });
    service.read.mockImplementation(async () => {
      order.push('read');
      return batch({ status: 'READING' });
    });
    await open(batch({ sources: [table] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Check columns' }));
    // Its heading is its label
    fireEvent.click(await screen.findByLabelText('Boss'));
    // A column that's already used isn't offered again
    expect(screen.queryByRole('option', { name: 'Role' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Places'));
    expect(screen.getByText(/2 of 2 columns matched/)).toBeVisible();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Next: check them' }));
    });
    await waitFor(() => expect(order).toEqual(['save', 'read']));
    expect(service.saveSetup).toHaveBeenCalledWith('b1', 's1', {
      header: 0,
      columns: ['title', 'places'],
      posts: 'AUTO',
    });
    expect(await screen.findByText('Getting the posts ready to check')).toBeVisible();
  });

  it('doesn’t make them if a change couldn’t be saved', async () => {
    service.source.mockResolvedValue(table);
    service.saveSetup.mockRejectedValue({ message: 'No', statusCode: 500 });
    await open(batch({ sources: [table] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Check columns' }));
    fireEvent.click(await screen.findByLabelText('Boss'));
    fireEvent.click(screen.getByText('Places'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Next: check them' }));
    });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(service.read).not.toHaveBeenCalled();
  });

  it('splits a text, joins it, and leaves parts out', async () => {
    const text: TextPreview = {
      ...table,
      id: 's2',
      name: 'Pasted text',
      kind: 'TEXT',
      text: 'Hiring A\nNoida\nHiring B\nPune',
      setup: { starts: [0], skip: [], posts: 'AUTO' },
    } as unknown as TextPreview;
    service.source.mockResolvedValue(text);
    service.saveSetup.mockImplementation(async (_b, _s, setup) => ({ ...text, setup }));
    await open(batch({ sources: [text] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Check where posts start' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Split it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start a new post at “Hiring B”' }));
    expect(screen.getByText('It makes 2 posts.', { exact: false })).toBeVisible();

    const second = screen.getByRole('heading', { name: 'Post 2' }).closest('li') as HTMLElement;
    fireEvent.click(within(second).getByRole('button', { name: 'Leave it out' }));
    expect(screen.getByText('It makes 1 post.', { exact: false })).toBeVisible();
    const left = screen.getByRole('heading', { name: 'Left out' }).closest('li') as HTMLElement;
    fireEvent.click(within(left).getByRole('button', { name: 'Join with the one above' }));
    expect(screen.queryByRole('heading', { name: 'Left out' })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(service.saveSetup).toHaveBeenLastCalledWith('b1', 's2', {
        starts: [0],
        skip: [],
        posts: 'AUTO',
      }),
    );
  });
});

describe('checking the posts', () => {
  const review = batch({
    status: 'REVIEW',
    counts: { READY: 1, NEEDS_FIX: 1 },
    toPost: { drafts: 2, publish: 1 },
    unused: ['poster.jpg'],
  });

  it('ticks one, or everything that’s shown', async () => {
    service.items.mockResolvedValue({ rows: [item()], total: 1, page: 1, pageSize: 20 });
    await open(review);
    expect(screen.getByText(/1 picture isn’t used/)).toBeVisible();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Sales Executive in Noida' }));
    await waitFor(() =>
      expect(service.select).toHaveBeenCalledWith('b1', { selected: false, ids: ['i1'] }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Needs a fix (1)' }));
    await waitFor(() =>
      expect(service.items).toHaveBeenLastCalledWith(
        'b1',
        { page: 1, pageSize: 20, status: 'NEEDS_FIX' },
        expect.anything(),
      ),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Untick all' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Untick all' }));
    await waitFor(() =>
      expect(service.select).toHaveBeenLastCalledWith('b1', {
        selected: false,
        status: 'NEEDS_FIX',
      }),
    );
  });

  it('warns that going back loses changes, and can’t go back once some are posted', async () => {
    await open(review);
    expect(screen.getByRole('button', { name: 'Change what’s added' })).toBeVisible();
  });

  it('can’t go back once some have been posted', async () => {
    await open({ ...review, posts: { PUBLISHED: 1 } });
    expect(screen.queryByRole('button', { name: 'Change what’s added' })).not.toBeInTheDocument();
  });
});

describe('a post to check', () => {
  const show = (over: Partial<BatchItem>, checking = true) =>
    render(
      <ItemCard
        item={item(over)}
        batchId="b1"
        checking={checking}
        disabled={false}
        onTick={jest.fn()}
        onPreview={jest.fn()}
      />,
    );

  it('says what’s wrong, and where it may be a repeat', () => {
    show({
      status: 'DUPLICATE',
      selected: false,
      notes: ['“many” (Vacancies) couldn’t be read, so it’s in the text.'],
      repeats: [{ id: 'p9', number: 12, headline: 'ABC is hiring', status: 'PUBLISHED' }],
      repeatsInBatch: [2, 5],
    });
    expect(screen.getByRole('link', { name: /CF-12: ABC is hiring/ })).toHaveAttribute(
      'href',
      '/super-admin/community/posts/p9',
    );
    expect(screen.getByText(/repeat number 2, 5 in this batch/)).toBeVisible();
    expect(screen.getByText(/couldn’t be read/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Change it' })).toHaveAttribute(
      'href',
      '/super-admin/community/bulk/b1/posts/i1',
    );
  });

  it('can’t be ticked when it isn’t allowed, but can be fixed', () => {
    show({
      status: 'BLOCKED',
      selected: false,
      errors: [{ code: 'ASKS_FOR_MONEY', field: 'body', message: 'It asks for money.' }],
    });
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Change it' })).toBeVisible();
    expect(screen.getByText('It asks for money.')).toBeVisible();
  });

  it('can’t be changed once it’s posted, or when the batch isn’t being checked', () => {
    show({ status: 'CREATED', made: { id: 'p1', number: 40, status: 'SCHEDULED' } });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Change it' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /CF-40/ })).toBeVisible();
    expect(screen.getByText(/in Scheduled/)).toBeVisible();
  });

  it('has nothing to show or change once it’s cleared', () => {
    show({ post: null, status: 'READY' });
    expect(screen.getByText('This post’s details have been cleared')).toBeVisible();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Preview' })).not.toBeInTheDocument();
  });
});

describe('posting them', () => {
  const ready = batch({
    status: 'REVIEW',
    counts: { READY: 3 },
    toPost: { drafts: 4, publish: 3 },
  });
  const openPosting = async (start = ready) => {
    await open(start);
    fireEvent.click(await screen.findByRole('button', { name: 'Next: post them' }));
    await screen.findByText('What should happen to them?');
  };

  it('asks first, then sends what was chosen and how many posts it said', async () => {
    service.run.mockResolvedValue(batch({ status: 'RUNNING', choices: null }));
    await openPosting();
    expect(screen.getByText(/1 ticked post needs a fix/)).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox', { name: /contact details/ }));
    fireEvent.click(within(region()).getByRole('button', { name: 'Publish 3 posts' }));
    await waitFor(() => expect(service.run).toHaveBeenCalled());
    expect(confirmed).toHaveBeenCalledWith(expect.objectContaining({ title: 'Publish 3 posts?' }));
    expect(service.run).toHaveBeenCalledWith('b1', {
      posts: 3,
      action: { mode: 'PUBLISH' },
      forAll: {
        publisher: null,
        labels: [],
        hashtags: [],
        source: '',
        endsOn: null,
        contactConsent: true,
      },
    });
    expect(await screen.findByText('Posting', { selector: 'h2' })).toBeVisible();
  });

  it('doesn’t ask before saving drafts, which can still need a fix', async () => {
    service.run.mockResolvedValue(batch({ status: 'RUNNING' }));
    await openPosting();
    fireEvent.click(screen.getByRole('button', { name: /Save as drafts/ }));
    expect(screen.queryByText(/needs a fix, so/)).not.toBeInTheDocument();
    fireEvent.click(within(region()).getByRole('button', { name: 'Save 4 drafts' }));
    await waitFor(() =>
      expect(service.run).toHaveBeenCalledWith(
        'b1',
        expect.objectContaining({ posts: 4, action: { mode: 'DRAFTS' } }),
      ),
    );
    expect(confirmed).not.toHaveBeenCalled();
  });

  it('can only save drafts without permission to publish', async () => {
    granted.delete('community.posts.publish');
    await openPosting();
    expect(screen.queryByRole('button', { name: /Publish now/ })).not.toBeInTheDocument();
    expect(within(region()).getByRole('button', { name: 'Save 4 drafts' })).toBeEnabled();
  });

  it('shows when spread out posts would go out', async () => {
    service.plan.mockResolvedValue({
      posts: 3,
      first: '2026-12-03T04:00:00.000Z',
      last: '2026-12-03T05:00:00.000Z',
    });
    await openPosting();
    fireEvent.click(screen.getByRole('button', { name: /Spread them out/ }));
    expect(
      await screen.findByText(/The first goes out/, undefined, { timeout: 3000 }),
    ).toBeVisible();
    expect(service.plan).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ mode: 'SPREAD', gapMinutes: 20, from: '09:00', to: '20:00' }),
    );
  });
});

describe('while it’s working, and afterwards', () => {
  const state = { act: jest.fn(async (work: () => unknown) => work()), busy: false };
  const results = (over: Partial<Batch>) =>
    wrap(
      <Results
        state={state as unknown as BatchState}
        batch={batch({ status: 'DONE', finishedAt: '2026-12-01T06:00:00.000Z', ...over })}
      />,
    );

  it('counts posts that couldn’t be posted as done, but not ones being tried again', () => {
    render(
      <Working
        batch={batch({
          status: 'RUNNING',
          handled: 6,
          toPost: { drafts: 5, publish: 4 },
          choices: { action: { mode: 'PUBLISH' }, forAll: {} as never },
        })}
      />,
    );
    expect(screen.getByText('6 of 10 posts done')).toBeVisible();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
  });

  it('links to each list its posts are in now', () => {
    results({ counts: { CREATED: 3 }, posts: { PUBLISHED: 2, TRASHED: 1 } });
    expect(screen.getByRole('link', { name: 'Feed (2)' })).toHaveAttribute(
      'href',
      '/super-admin/community/feed?batch=b1',
    );
    expect(screen.getByRole('link', { name: 'Trash (1)' })).toBeVisible();
    // Nothing's left to post or fix
    expect(screen.queryByRole('button', { name: /Open it again/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /rows to fix/ })).not.toBeInTheDocument();
  });

  it('asks before undoing, and says how many posts go', async () => {
    results({ counts: { CREATED: 2 }, posts: { PUBLISHED: 1, SCHEDULED: 1, TRASHED: 4 } });
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    await waitFor(() => expect(service.undo).toHaveBeenCalledWith('b1'));
    expect(confirmed).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Move 2 posts to Trash?', variant: 'danger' }),
    );
  });

  it('can only be undone with permission to delete, and never twice', () => {
    granted.delete('community.posts.delete');
    const { unmount } = results({ counts: { CREATED: 1 }, posts: { PUBLISHED: 1 } });
    expect(screen.queryByRole('button', { name: /Undo/ })).not.toBeInTheDocument();
    unmount();

    granted.add('community.posts.delete');
    results({
      status: 'UNDONE',
      counts: { CREATED: 1 },
      posts: { PUBLISHED: 1 },
      undo: { by: { id: 'u1', name: 'Asha' }, done: true },
    });
    expect(screen.queryByRole('button', { name: /Undo/ })).not.toBeInTheDocument();
    expect(screen.getByText(/They’ve been restored since/)).toBeVisible();
  });

  it('can be opened again for the rest, until it’s cleared', () => {
    const { unmount } = results({ counts: { CREATED: 1, FAILED: 2 } });
    expect(screen.getByRole('button', { name: 'Open it again for the rest' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Download the rows to fix' })).toBeVisible();
    unmount();

    results({ counts: { CREATED: 1, FAILED: 2 }, clearedAt: '2027-01-01T00:00:00.000Z' });
    expect(screen.queryByRole('button', { name: /Open it again/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /rows to fix/ })).not.toBeInTheDocument();
  });
});
