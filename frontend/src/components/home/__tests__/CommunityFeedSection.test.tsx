/**
 * The homepage's Community Feed section (8 Dec 2026): shown only while the
 * feed is switched on (D17; switched off, the feed is a closed page), with
 * the way into the feed and its walk-ins, each counted by AutoTracker.
 */
import { render, screen } from '@/test/utils';
import { CommunitySwitch } from '@/components/community/CommunitySwitch';
import CommunityFeedSection from '../CommunityFeedSection';

const withFeed = (on: boolean) =>
  render(
    <CommunitySwitch on={on}>
      <CommunityFeedSection />
    </CommunitySwitch>,
  );

describe('CommunityFeedSection', () => {
  it('shows nothing while the feed is switched off', () => {
    const { container } = withFeed(false);
    expect(container).toBeEmptyDOMElement();
  });

  it('leads into the feed and its walk-ins while it is on', () => {
    withFeed(true);
    expect(
      screen.getByRole('region', { name: /fresh openings and walk-ins, shared every day/i }),
    ).toBeInTheDocument();

    const feed = screen.getByRole('link', { name: /browse the feed/i });
    expect(feed).toHaveAttribute('href', '/community');
    expect(feed).toHaveAttribute('data-track-cta', 'home_community_feed');

    const walkIns = screen.getByRole('link', { name: /see walk-ins/i });
    expect(walkIns).toHaveAttribute('href', '/community?walkIn=any');
    expect(walkIns).toHaveAttribute('data-track-cta', 'home_community_walkins');
  });

  it('says what the feed lets people do', () => {
    withFeed(true);
    for (const point of [
      'Call, WhatsApp or email recruiters without an account',
      'Walk-in interviews with dates and directions',
      'Filter by city, role, experience and pay',
    ]) {
      expect(screen.getByText(point)).toBeInTheDocument();
    }
  });
});
