/**
 * What someone who only writes posts can open (docs/community-feed/PLAN.md
 * 6.10), and a background that Settings has switched off (6.9). The API
 * checks both as well.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { blankContent } from '@/lib/community/post-content';
import type { PostContent, PostStatus, StaffRow } from '@/types/community-admin';
import BackToList from '../BackToList';
import { EditorProvider, type EditorContextValue } from '../editor/context';
import { BackgroundField } from '../editor/TextFields';
import { RowActions, RowTitle } from '../lists/RowParts';
import type { PostActions } from '../lists/use-post-actions';

// The text field needs a real browser, and isn't what these are about
jest.mock('@/components/ui/RichTextEditor', () => ({ __esModule: true, default: () => null }));
const granted = new Set<string>();
jest.mock('@/hooks/use-permissions', () => ({
  usePermissions: () => ({ can: (key: string) => granted.has(key) }),
}));

const { COMMUNITY } = ROUTES.SUPER_ADMIN;
const ID = '3f2b8c1e-7a45-4d0e-9b61-5f0c2a7d8e90';

const draft = {
  id: ID,
  number: 1042,
  status: 'DRAFT',
  canEdit: true,
  publishedAt: null,
  post: { pinned: false, closed: false },
} as unknown as StaffRow;
const actions = { start: jest.fn(), busy: null, running: false } as unknown as PostActions;

beforeEach(() => granted.clear());

describe('a post in a list', () => {
  const open = () => {
    const view = render(
      <>
        <RowTitle row={draft}>Sales Executive</RowTitle>
        <RowActions row={draft} actions={actions} />
      </>,
    );
    return {
      title: screen.getByRole('link', { name: 'Sales Executive' }).getAttribute('href'),
      details: view.queryByRole('link', { name: /^Details/ })?.getAttribute('href') ?? null,
      edit: view.queryByRole('link', { name: /^Edit/ })?.getAttribute('href') ?? null,
    };
  };

  it('opens its details for someone who can see posts', () => {
    granted.add(PERM.COMMUNITY_POSTS_VIEW);
    expect(open()).toEqual({
      title: COMMUNITY.POST(ID),
      details: COMMUNITY.POST(ID),
      edit: null,
    });
  });

  it('opens the editor for someone who only writes them, as they can’t see its details', () => {
    granted.add(PERM.COMMUNITY_POSTS_CREATE);
    expect(open()).toEqual({
      title: COMMUNITY.EDIT(ID),
      details: null,
      edit: COMMUNITY.EDIT(ID),
    });
  });
});

describe('the way back from a post', () => {
  const backTo = (status: PostStatus): string | null => {
    const { unmount } = render(<BackToList status={status} />);
    const name = screen.queryByRole('link')?.textContent?.trim() ?? null;
    unmount();
    return name;
  };

  it('is the post’s list, or only Drafts for someone who only writes posts', () => {
    const all: PostStatus[] = ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'TRASHED'];
    granted.add(PERM.COMMUNITY_POSTS_CREATE);
    expect(all.map(backTo)).toEqual(['Back to Drafts', null, null, null, null]);
    granted.add(PERM.COMMUNITY_POSTS_VIEW);
    expect(all.map(backTo)).toEqual([
      'Back to Drafts',
      'Back to Scheduled',
      'Back to Feed',
      'Back to Archive',
      'Back to Trash',
    ]);
    granted.clear();
    expect(all.map(backTo)).toEqual([null, null, null, null, null]);
  });
});

describe('a post’s background', () => {
  const change = jest.fn();
  const choices = (allowed: boolean, background: PostContent['background']): string[] => {
    const content = { ...blankContent('SOCIAL'), body: '<p>Hiring!</p>', background };
    const { unmount } = render(
      <EditorProvider
        value={
          {
            content,
            change,
            setup: { posting: { backgrounds: allowed } },
            readOnly: false,
            filled: new Set(),
            issues: [],
          } as unknown as EditorContextValue
        }
      >
        <BackgroundField />
      </EditorProvider>,
    );
    const names = screen.queryAllByRole('button').map((b) => b.getAttribute('aria-label') ?? '');
    const none = screen.queryByRole('button', { name: 'None' });
    if (none) fireEvent.click(none);
    unmount();
    return names;
  };

  it('can only be taken off once Settings switches backgrounds off', () => {
    expect(choices(true, null).length).toBeGreaterThan(2);
    expect(choices(false, null)).toEqual([]);
    change.mockClear();
    const left = choices(false, 'brand');
    expect(left).toHaveLength(2);
    expect(left[0]).toBe('None');
    expect(change).toHaveBeenCalledWith({ background: null });
  });
});
