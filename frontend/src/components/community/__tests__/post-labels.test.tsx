/**
 * A post's labels (docs/community-feed/PLAN.md 5.4): an open requirement says
 * Open and a closed post says Closed, before Pinned and the labels staff
 * chose. A social post has nothing to apply to, so it never says Open.
 */
import { render, screen, within } from '@testing-library/react';
import type { CommunityPost } from '@/lib/community/types';
import { PostLabels } from '../PostHeader';

const post = (over: Partial<CommunityPost> = {}): CommunityPost =>
  ({
    type: 'REQUIREMENT',
    closed: false,
    pinned: false,
    labels: [],
    ...over,
  }) as unknown as CommunityPost;

const shown = () =>
  within(screen.getByRole('list', { name: 'Labels' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent?.trim());

it('says an open requirement is Open, first', () => {
  render(<PostLabels post={post({ pinned: true, labels: ['Urgent'] })} />);
  expect(shown()).toEqual(['Open', 'Pinned', 'Urgent']);
});

it('says Closed instead once it closes', () => {
  render(<PostLabels post={post({ closed: true, labels: ['Urgent'] })} />);
  expect(shown()).toEqual(['Closed', 'Urgent']);
});

it('never says Open on a social post', () => {
  const { container, unmount } = render(<PostLabels post={post({ type: 'SOCIAL' })} />);
  expect(container).toBeEmptyDOMElement();
  unmount();
  render(<PostLabels post={post({ type: 'SOCIAL', closed: true })} />);
  expect(shown()).toEqual(['Closed']);
});
