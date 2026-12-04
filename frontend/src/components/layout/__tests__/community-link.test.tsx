/**
 * The community feed's footer link is only there while the feed is on
 * (docs/community-feed/PLAN.md D14, D17).
 */
import { render, screen } from '@testing-library/react';
import { CommunitySwitch } from '@/components/community/CommunitySwitch';
import CommunityFooterLink from '../CommunityFooterLink';

it('links to the feed while it’s on', () => {
  render(
    <CommunitySwitch on>
      <CommunityFooterLink />
    </CommunitySwitch>,
  );
  expect(screen.getByRole('link', { name: 'Community Feed' })).toHaveAttribute(
    'href',
    '/community',
  );
});

it('isn’t there while it’s off, or if that isn’t known', () => {
  render(
    <>
      <CommunitySwitch on={false}>
        <CommunityFooterLink />
      </CommunitySwitch>
      <CommunityFooterLink />
    </>,
  );
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});
