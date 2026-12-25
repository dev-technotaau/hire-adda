/**
 * The feed's cards on the page (docs/community-feed/PLAN.md 5.10): where
 * they lead, how they're counted, and hiding one for the rest of the visit.
 * Which cards people see is in lib/community/__tests__/cards.test.ts.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { GUEST, type BetweenCard, type CardFacts, type Viewer } from '@/lib/community/cards';
import { NO_FILTERS } from '@/lib/community/feed-state';
import type { Plan } from '@/types/billing';
import { CardSlot, type Cards } from '../FeedCards';
import { useHiddenCards } from '../use-hidden-cards';

jest.mock('../use-viewer', () => ({ useViewer: () => null }));
jest.mock('@/components/job-search/CandidatePremiumCard', () => ({
  __esModule: true,
  default: () => null,
  leadingFeatures: (plan: { features: unknown[] }) => plan.features,
  validityOf: () => 'for 30 days',
}));
const feedback = jest.fn();
jest.mock('@/lib/community/api', () => ({
  ...jest.requireActual<object>('@/lib/community/api'),
  communityApi: { feedback: (...args: unknown[]) => feedback(...args) },
}));

const plan = {
  name: 'Candidate Pro',
  slug: 'candidate-pro',
  badgeText: null,
  basePricePaise: 19_900,
  currency: 'INR',
  gstInclusive: true,
  gstRatePercent: 18,
  features: [{ key: 'a', label: 'Match Coach on every job', included: true, displayOrder: 1 }],
} as unknown as Plan;

const cardsOf = (viewer: Viewer = GUEST): Cards => ({
  plan,
  facts: {
    viewer,
    onSale: [],
    summary: null,
    openJobs: 5,
    feed: { filters: NO_FILTERS, facets: undefined },
  } satisfies CardFacts,
});

function Slots({
  names,
  posts = 'page 1',
  cards = cardsOf(),
}: {
  names: BetweenCard[];
  posts?: string;
  cards?: Cards;
}) {
  const hidden = useHiddenCards(posts);
  return (
    <ul>
      {names
        .filter((name) => !hidden.before.has(name))
        .map((name) => (
          <CardSlot key={name} name={name} cards={cards} hidden={hidden} />
        ))}
    </ul>
  );
}

const link = (name: RegExp) => screen.getByRole('link', { name });

beforeEach(() => {
  window.sessionStorage.clear();
  feedback.mockReset();
});

describe('where cards lead', () => {
  it('opens what was promised after guests sign up or log in', () => {
    render(<Slots names={['alerts', 'hiring']} />);
    expect(link(/Sign up free/)).toHaveAttribute(
      'href',
      '/auth/register/candidate?redirect=%2Fcandidate%2Fjob-alerts',
    );
    expect(
      screen.getAllByRole('link', { name: 'Log in' }).map((a) => a.getAttribute('href')),
    ).toEqual([
      '/auth/login/candidate?redirect=%2Fcandidate%2Fjob-alerts',
      '/auth/login/employer?redirect=%2Femployer%2Fjobs%2Fnew',
    ]);
    expect(link(/Post a job/)).toHaveAttribute(
      'href',
      '/auth/register/employer?redirect=%2Femployer%2Fjobs%2Fnew',
    );
  });

  it('takes people who are signed in straight there', () => {
    const { unmount } = render(
      <Slots
        names={['resume', 'interview', 'anonymous']}
        cards={cardsOf({ ...GUEST, kind: 'candidate' })}
      />,
    );
    expect(link(/Open the resume builder/)).toHaveAttribute('href', '/candidate/resume-builder');
    expect(link(/Open interview prep/)).toHaveAttribute('href', '/candidate/interview-prep');
    expect(link(/Open privacy settings/)).toHaveAttribute(
      'href',
      '/candidate/settings?tab=privacy',
    );
    unmount();
    render(<Slots names={['hiring']} cards={cardsOf({ ...GUEST, kind: 'employer' })} />);
    expect(link(/Post a job/)).toHaveAttribute('href', '/employer/jobs/new');
  });

  it('shows the live plan’s name and price, and links to it', () => {
    render(<Slots names={['premium', 'interview']} />);
    expect(screen.getByText('₹199')).toBeInTheDocument();
    expect(link(/Get Candidate Pro/)).toHaveAttribute('href', '/pricing/candidate-pro');
    expect(screen.getByText('With Candidate Pro')).toBeInTheDocument();
    expect(link(/See what’s included/)).toHaveAttribute('href', '/pricing/candidate-pro');
  });

  it('shows the plan’s longer option and what it saves', () => {
    const cards = cardsOf();
    cards.plan = { ...plan, terms: [{ months: 3, validityDays: 90, pricePaise: 49_900 }] };
    render(<Slots names={['premium']} cards={cards} />);
    expect(screen.getByText('or ₹499 for 3 months')).toBeInTheDocument();
    expect(screen.getByText('16% off')).toBeInTheDocument();
  });

  it('never leads job seekers to the employers’ enquiry page', () => {
    render(<Slots names={['alerts', 'resume', 'premium', 'fakeJobs', 'channel', 'hiring']} />);
    for (const a of screen.getAllByRole('link')) {
      expect(a.getAttribute('href')).not.toContain('hiring-enquiry');
    }
  });

  it('counts the clicks on every button and link', () => {
    render(<Slots names={['alerts', 'resume', 'premium', 'fakeJobs', 'channel', 'hiring']} />);
    for (const control of [...screen.getAllByRole('link'), ...screen.getAllByRole('button')]) {
      expect(control.getAttribute('data-track-cta')).toMatch(/^community_[a-zA-Z_]{1,45}$/);
      expect(control.closest('[data-track-off]')).toBeNull();
    }
  });
});

describe('hiding a card', () => {
  const hide = (title: string) =>
    fireEvent.click(screen.getByRole('button', { name: `Hide “${title}”` }));

  it('leaves its place empty, and keeps the keyboard there', () => {
    render(<Slots names={['alerts', 'resume']} />);
    hide('Get new jobs by email');
    expect(screen.queryByText('Get new jobs by email')).not.toBeInTheDocument();
    expect(screen.getByText('Build your resume')).toBeInTheDocument();
    expect(document.activeElement).toHaveTextContent('Hidden for the rest of your visit');
  });

  it('leaves it out from then on, on this page and after loading it again', () => {
    const { rerender, unmount } = render(<Slots names={['alerts', 'resume']} />);
    hide('Get new jobs by email');
    rerender(<Slots names={['alerts', 'resume']} posts="page 2" />);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    unmount();
    render(<Slots names={['alerts', 'resume']} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('ignores anything else that was saved', () => {
    window.sessionStorage.setItem('ha_community_hidden_cards', '["nonsense",4,"resume"]');
    render(<Slots names={['alerts', 'resume']} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    window.sessionStorage.setItem('ha_community_hidden_cards', '{broken');
    render(<Slots names={['resume']} />);
    expect(screen.getByText('Build your resume')).toBeInTheDocument();
  });
});

describe('the question about the feed', () => {
  it('sends one answer, says thank you, and isn’t asked again', async () => {
    feedback.mockResolvedValue({ received: true });
    const { rerender } = render(<Slots names={['feedback']} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Very useful' }));
      fireEvent.click(screen.getByRole('button', { name: 'Not useful' }));
    });
    expect(feedback.mock.calls).toEqual([[3, false]]);
    expect(screen.getByText('Thank you!')).toBeInTheDocument();
    expect(document.activeElement).toHaveTextContent('Your answer helps us');

    rerender(<Slots names={['feedback']} posts="page 2" />);
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('can be answered again if sending it fails', async () => {
    feedback.mockRejectedValueOnce(new Error('You’re offline.')).mockResolvedValueOnce({});
    render(<Slots names={['feedback']} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Not useful' }));
    });
    expect(screen.getByText('How useful is this feed?')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Somewhat useful' }));
    });
    expect(feedback).toHaveBeenLastCalledWith(2, false);
    expect(screen.getByText('Thank you!')).toBeInTheDocument();
  });
});
