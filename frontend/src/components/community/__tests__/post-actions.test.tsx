/**
 * What visitors do with a post (docs/community-feed/PLAN.md 5.5 to 5.7):
 * getting the contact details in one tap, Useful and Not useful, polls, and
 * moving through its photos. Nobody signs in for any of it.
 */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CommunityError } from '@/lib/community/api';
import type { CommunityPost, PostLive, PostMedia, PostPoll } from '@/lib/community/types';
import { CommunityUiProvider, type CardSettings } from '../CommunityUi';
import ContactBlock from '../ContactBlock';
import MediaSlider from '../media/MediaSlider';
import PollBlock from '../PollBlock';
import PostCard from '../PostCard';
import ReactionBar from '../ReactionBar';
import { useContact } from '../use-contact';

const api = {
  contact: jest.fn(),
  react: jest.fn(),
  vote: jest.fn(),
  live: jest.fn(),
};
const countEvent = jest.fn();
jest.mock('@/lib/community/api', () => ({
  ...jest.requireActual<object>('@/lib/community/api'),
  countEvent: (id: string, type: string) => countEvent(id, type),
  communityApi: new Proxy(
    {},
    { get: (_t, name: string) => (api as Record<string, unknown>)[name] },
  ),
}));
const reach = jest.fn();
jest.mock('@/lib/community/reach', () => ({
  ...jest.requireActual<object>('@/lib/community/reach'),
  reach: (href: string) => reach(href),
}));
const toast = { error: jest.fn(), success: jest.fn() };
jest.mock('@/components/ui/Toast', () => ({
  showToast: new Proxy({}, { get: (_t, name: string) => (toast as Record<string, unknown>)[name] }),
}));
// The dialogs and the photo viewer
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => () => null }));
jest.mock('../media/MediaItem', () => ({
  __esModule: true,
  LoadingCopy: () => null,
  default: ({ media, active }: { media: PostMedia; active: boolean }) => (
    <p>{active ? `${media.id} showing` : media.id}</p>
  ),
}));

let made = 0;
/** Each test gets its own post: live numbers are kept by post */
const newPost = (): CommunityPost => {
  made += 1;
  return {
    id: `post-${made}`,
    number: 1042,
    slug: 'sales',
    type: 'REQUIREMENT',
    title: 'Sales Executive',
    editedAt: null,
    closed: false,
    contact: { call: true, whatsapp: true, email: false, people: 1 },
    contacts: null,
    requirement: null,
  } as unknown as CommunityPost;
};

const numbers = (over: Partial<PostLive> = {}): PostLive => ({
  useful: 4,
  notUseful: null,
  shares: 0,
  reaction: null,
  reason: null,
  poll: null,
  ...over,
});

const settings: CardSettings = {
  reactions: { useful: true, notUseful: true, share: true, polls: true },
  oneTapContact: true,
  safetyMessage: 'Never pay money to get a job.',
};

const inProvider = (children: ReactNode, inert = false) => (
  <CommunityUiProvider settings={settings} inert={inert}>
    {children}
  </CommunityUiProvider>
);

/** A promise the test settles itself */
function later<T>() {
  let give: (value: T) => void = () => undefined;
  let fail: (err: Error) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    give = resolve;
    fail = reject;
  });
  return { promise, give, fail };
}

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  api.live.mockResolvedValue({});
});

describe('Show contact', () => {
  function Contact({ post }: { post: CommunityPost }) {
    return <ContactBlock contact={useContact(post)} />;
  }
  const withDetails = (post: CommunityPost): CommunityPost => ({
    ...post,
    contacts: [
      {
        name: 'Ravi Kumar',
        title: 'HR',
        phone: '+919876543210',
        whatsapp: '',
        email: '',
        bestTime: '',
      },
    ],
  });
  const button = () => screen.getByRole('button', { name: /Show contact/ });

  it('gets the details in one tap, and each has its own button', async () => {
    const post = newPost();
    api.contact.mockResolvedValue(withDetails(post));
    const { container } = render(inProvider(<Contact post={post} />));
    expect(container.innerHTML).not.toContain('98765');
    expect(screen.getByText('Never pay money to get a job.')).toBeVisible();

    fireEvent.click(button());
    expect(await screen.findByText('Ravi Kumar, HR')).toBeVisible();
    expect(screen.getByRole('group', { name: 'Contact details' })).toHaveFocus();
    expect(api.contact).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /Show contact/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Call' }));
    expect(countEvent).toHaveBeenCalledWith(post.id, 'call');
    expect(reach).toHaveBeenCalledWith(expect.stringMatching(/^tel:.*9876543210$/));
  });

  it('asks only once, however fast it’s tapped', async () => {
    const post = newPost();
    const answer = later<CommunityPost>();
    api.contact.mockReturnValue(answer.promise);
    render(inProvider(<Contact post={post} />));
    fireEvent.click(button());
    fireEvent.click(button());
    expect(api.contact).toHaveBeenCalledTimes(1);
    await act(async () => answer.give(withDetails(post)));
    expect(screen.getByText('Ravi Kumar, HR')).toBeVisible();
  });

  it('says what went wrong, and can be tried again', async () => {
    api.contact.mockRejectedValueOnce(new CommunityError('You’re offline.', 0, null));
    render(inProvider(<Contact post={newPost()} />));
    fireEvent.click(button());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('You’re offline.'));
    await waitFor(() => expect(button()).not.toHaveAttribute('aria-disabled'));
  });

  it('hides them again once the post changes, and is gone once it closes', async () => {
    const post = newPost();
    api.contact.mockResolvedValue(withDetails(post));
    const { rerender } = render(inProvider(<Contact post={post} />));
    fireEvent.click(button());
    await screen.findByText('Ravi Kumar, HR');
    rerender(inProvider(<Contact post={{ ...post, editedAt: '2026-12-01T10:00:00.000Z' }} />));
    expect(screen.queryByText('Ravi Kumar, HR')).not.toBeInTheDocument();
    expect(button()).toBeVisible();
    rerender(inProvider(<Contact post={{ ...post, closed: true }} />));
    expect(screen.queryByText('Ravi Kumar, HR')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Show contact/ })).not.toBeInTheDocument();
  });

  it('shows the whole post when they’re only in its words, whichever view it’s in', async () => {
    const HIDDEN = '<span data-contact-hidden="">Show contact</span>';
    const said = (where: string) =>
      `<p>${'Interviews this week. '.repeat(40)}</p><p>Ask for Ravi on ${where}</p>`;
    const role = {
      title: 'Sales Executive',
      openings: null,
      places: ['Noida'],
      experience: '',
      pay: '',
      responsibilities: said(HIDDEN),
      requirements: '',
      benefits: '',
      incentives: '',
      joining: '',
      bond: '',
      travel: false,
      accommodation: false,
      ...Object.fromEntries(
        [
          'skills',
          'goodSkills',
          'subjects',
          'batches',
          'languages',
          'certificates',
          'degrees',
          'benefitItems',
        ].map((list) => [list, []]),
      ),
    };
    const whole = (over: object = {}): CommunityPost =>
      ({
        ...newPost(),
        type: 'SOCIAL',
        showTitle: true,
        title: 'Walk-in interviews',
        excerpt: 'Interviews this week.',
        body: said(HIDDEN),
        publisher: { name: 'Hire Adda', line: null, logo: null, letter: 'H', gradient: 0 },
        labels: [],
        hashtags: [],
        media: [],
        files: [],
        place: '',
        poll: null,
        video: null,
        link: null,
        button: null,
        background: null,
        pinned: false,
        publishedAt: '2026-11-30T10:00:00Z',
        repostedAt: null,
        ...over,
      }) as unknown as CommunityPost;
    const requirementOf = (responsibilities: string) => ({
      company: 'ABC Foods',
      companyHidden: false,
      industry: '',
      agency: '',
      about: '',
      website: null,
      roles: [{ ...role, responsibilities }],
      walkIn: null,
      apply: null,
      applyBy: null,
      applyNote: '',
      applyText: '',
      interviewMode: '',
      interviewRounds: '',
      reference: '',
    });

    for (const view of ['compact', 'grid', 'full'] as const) {
      for (const make of [
        (text: string) => whole({ body: text }),
        // Behind "Show details" until now
        (text: string) =>
          whole({ type: 'REQUIREMENT', body: '', requirement: requirementOf(text) }),
      ]) {
        const post = make(said(HIDDEN));
        api.contact.mockResolvedValue({
          ...make(said('98765 43210')),
          id: post.id,
          contacts: null,
        });
        const { container, unmount } = render(inProvider(<PostCard post={post} view={view} />));
        expect(container.textContent).not.toContain('98765');
        fireEvent.click(screen.getAllByRole('button', { name: /^Show contact \(/ })[0]);
        expect(await screen.findByText(/Ask for Ravi on 98765 43210/)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^(Show more|Show details)/ })).toBeNull();
        // It could be another number, so it isn't one to call
        expect(screen.queryByRole('button', { name: 'Call' })).toBeNull();
        unmount();
      }
    }
  });

  it('does nothing in the panel’s previews', () => {
    render(inProvider(<Contact post={newPost()} />, true));
    fireEvent.click(button());
    expect(api.contact).not.toHaveBeenCalled();
  });
});

describe('Useful and Not useful', () => {
  const open = async (now: PostLive): Promise<CommunityPost> => {
    const post = newPost();
    api.live.mockResolvedValue({ [post.id]: now });
    render(inProvider(<ReactionBar post={post} />));
    await screen.findByRole('button', { name: 'Useful, 4' });
    return post;
  };
  const useful = (count: number) => screen.getByRole('button', { name: `Useful, ${count}` });

  it('shows straight away, and goes back if it can’t be saved', async () => {
    const post = await open(numbers());
    const answer = later<PostLive>();
    api.react.mockReturnValue(answer.promise);
    fireEvent.click(useful(4));
    expect(useful(5)).toHaveAttribute('aria-pressed', 'true');
    expect(api.react).toHaveBeenCalledWith(
      post.id,
      expect.objectContaining({ value: 'USEFUL', reason: null }),
      undefined,
    );
    await act(async () => answer.fail(new CommunityError('Too many requests.', 429, null)));
    expect(useful(4)).toHaveAttribute('aria-pressed', 'false');
    expect(toast.error).toHaveBeenCalledWith('Too many requests.');
  });

  it('can be taken back', async () => {
    await open(numbers({ reaction: 'USEFUL' }));
    api.react.mockResolvedValue(numbers({ useful: 3 }));
    fireEvent.click(useful(4));
    expect(await screen.findByText('Your choice has been removed')).toBeInTheDocument();
    expect(useful(3)).toHaveAttribute('aria-pressed', 'false');
    expect(api.react.mock.calls[0][1]).toMatchObject({ value: null });
  });

  it('follows only the newest choice when someone quickly changes their mind', async () => {
    await open(numbers());
    const first = later<PostLive>();
    const second = later<PostLive>();
    api.react.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    fireEvent.click(useful(4));
    fireEvent.click(useful(5));
    expect(useful(4)).toHaveAttribute('aria-pressed', 'false');
    await act(async () => first.give(numbers({ useful: 5, reaction: 'USEFUL' })));
    expect(useful(4)).toHaveAttribute('aria-pressed', 'false');
    await act(async () => second.give(numbers({ useful: 6 })));
    expect(useful(6)).toHaveAttribute('aria-pressed', 'false');
  });

  it('asks why after Not useful, and offers to report one that looks fake', async () => {
    await open(numbers());
    api.react.mockImplementation(async (_id: string, { reason }: Partial<PostLive>) =>
      numbers({ reaction: 'NOT_USEFUL', reason }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Not useful' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Looks fake' }));
    expect(await screen.findByRole('button', { name: /Report this post/ })).toBeVisible();
    expect(api.react.mock.calls[1][1]).toMatchObject({
      value: 'NOT_USEFUL',
      reason: 'LOOKS_FAKE',
    });
  });
});

describe('polls', () => {
  const poll = (over: Partial<PostPoll> = {}): PostPoll => ({
    question: 'Which city?',
    options: [
      { key: 'a', text: 'Noida' },
      { key: 'b', text: 'Pune' },
    ],
    multiple: false,
    results: 'AFTER_VOTE',
    closesAt: null,
    closed: false,
    ...over,
  });
  const voted = numbers({
    poll: { mine: ['b'], results: { voters: 4, votes: { a: 1, b: 3 } }, closed: false },
  });

  it('take one vote in one tap, then show the results', async () => {
    const post = newPost();
    api.vote.mockResolvedValue(voted);
    render(inProvider(<PollBlock post={post} poll={poll()} />));
    expect(screen.getByText('You’ll see the results after you vote.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Pune/ }));
    expect(await screen.findByText('4 people have voted')).toBeVisible();
    expect(screen.getByText('75%')).toBeVisible();
    expect(screen.getByText('(your vote)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change my vote' })).toBeVisible();
    expect(api.vote).toHaveBeenCalledWith(
      post.id,
      expect.objectContaining({ options: ['b'] }),
      undefined,
    );
  });

  it('keep a vote when counts asked for before it arrive late', async () => {
    const post = newPost();
    const old = later<Record<string, PostLive>>();
    api.live.mockReturnValue(old.promise);
    api.vote.mockResolvedValue(voted);
    render(inProvider(<PollBlock post={post} poll={poll()} />));
    await waitFor(() => expect(api.live).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Pune/ }));
    await screen.findByText('4 people have voted');
    await act(async () =>
      old.give({
        [post.id]: numbers({ poll: { mine: null, results: null, closed: false } }),
      }),
    );
    expect(screen.getByText('(your vote)')).toBeInTheDocument();
  });

  it('can have several answers, sent together', async () => {
    api.vote.mockResolvedValue(
      numbers({ poll: { mine: ['a', 'b'], results: null, closed: false } }),
    );
    render(inProvider(<PollBlock post={newPost()} poll={poll({ multiple: true })} />));
    const send = screen.getByRole('button', { name: 'Vote' });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Noida' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pune' }));
    fireEvent.click(send);
    expect(await screen.findByText('Thanks for voting.')).toBeVisible();
    expect(api.vote.mock.calls[0][1]).toMatchObject({ options: ['a', 'b'] });
  });

  it('can’t be voted in once they’ve ended', () => {
    render(inProvider(<PollBlock post={newPost()} poll={poll({ closed: true })} />));
    expect(screen.queryByRole('button', { name: /Noida/ })).not.toBeInTheDocument();
    expect(screen.getByText('This poll has ended.')).toBeVisible();
  });
});

describe('several photos', () => {
  const photo = (id: string): PostMedia =>
    ({
      id,
      kind: 'IMAGE',
      alt: '',
      caption: `${id} caption`,
      width: 4,
      height: 5,
    }) as unknown as PostMedia;

  beforeEach(() => {
    // jsdom can't scroll
    Element.prototype.scrollTo = jest.fn();
  });

  it('move with the arrows, dots and keyboard, and stop at each end', () => {
    render(<MediaSlider media={[photo('one'), photo('two'), photo('three')]} />);
    const slider = screen.getByRole('group', { name: 'Photos and videos' });
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByText('one showing')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('two showing')).toBeInTheDocument();
    expect(screen.getByText('two caption')).toBeVisible();
    fireEvent.keyDown(slider, { key: 'End' });
    expect(screen.getByText('three showing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(screen.getByText('3/3')).toBeInTheDocument();
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(screen.getByText('1/3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show Photo 2 of 3: two caption' }));
    expect(screen.getByText('2/3')).toBeInTheDocument();
  });

  it('aren’t each shown on the way to a later one, until a finger takes over', () => {
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
      run(0);
      return 0;
    });
    const { container } = render(
      <MediaSlider media={[photo('one'), photo('two'), photo('three')]} />,
    );
    const track = container.querySelector('[aria-roledescription="slide"]')!.parentElement!;
    Object.defineProperty(track, 'clientWidth', { value: 400 });
    const slideTo = (left: number) => {
      track.scrollLeft = left;
      fireEvent.scroll(track);
    };

    fireEvent.click(screen.getByRole('button', { name: /Show Photo 3/ }));
    // Past the second: the slider would change its shape for it and back
    slideTo(180);
    slideTo(420);
    expect(screen.getByText('3/3')).toBeInTheDocument();
    slideTo(800);
    expect(screen.getByText('3/3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Show Photo 1/ }));
    fireEvent.pointerDown(track);
    slideTo(420);
    expect(screen.getByText('2/3')).toBeInTheDocument();
    jest.restoreAllMocks();
  });

  it('keep the ones that aren’t showing away from the keyboard', () => {
    const { container } = render(<MediaSlider media={[photo('one'), photo('two')]} />);
    const slides = [...container.querySelectorAll('[aria-roledescription="slide"]')];
    expect(slides.map((slide) => slide.hasAttribute('inert'))).toEqual([false, true]);
  });

  it('have nothing to move through when there’s only one', () => {
    render(<MediaSlider media={[photo('one')]} />);
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.getByText('one caption')).toBeVisible();
  });
});
