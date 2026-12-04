/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * What visitors get (PLAN.md 5.4, 5.7, 7.7, D2): only the allowed fields, and
 * never a contact detail before the tap, or at all once a post is closed.
 */
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));
jest.mock('../../config/redis', () => ({ __esModule: true, redis: { status: 'end' } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../services/storage.service', () => ({
  getFileUrl: (key: string) => `https://assets.hireadda.in/${key}`,
}));
jest.mock('../../services/moderation.service', () => ({
  moderationService: { screenContent: () => ({ flaggedTerms: [] }) },
}));

import type { CommunityMedia } from '@prisma/client';
import type { CommunityContent } from '../content';
import { publicPost, VIEW_COLUMNS, type ViewContext, type ViewFacts } from '../public-view';
import { DEFAULT_SETTINGS } from '../settings';
import { requirement, role, social, uuid } from './fixtures';

const NOW = new Date('2026-11-30T10:00:00Z');

const facts = (over: Partial<ViewFacts> = {}): ViewFacts => ({
  id: uuid(1),
  number: 1042,
  slug: 'sales-executive-in-noida-ab12cd34',
  publishedAt: NOW,
  feedAt: NOW,
  repostedAt: null,
  editedAt: null,
  endsAt: new Date('2026-12-30T18:29:59Z'),
  closedAt: null,
  pinnedAt: null,
  ...over,
});

const upload = (n: number, over: Partial<CommunityMedia> = {}): [string, CommunityMedia] => [
  uuid(n),
  {
    id: uuid(n),
    postId: uuid(1),
    kind: 'IMAGE',
    status: 'READY',
    fileName: 'Ravi 98765 43210.jpg',
    mimeType: 'image/webp',
    size: 1000,
    storedBytes: 3000,
    width: 1200,
    height: 1600,
    durationMs: null,
    pages: null,
    files: {
      main: 'community/2026-11/a.webp',
      w480: 'community/2026-11/b.webp',
      incoming: 'community/incoming/raw',
      other: 'resumes/someone.pdf',
    },
    blur: null,
    error: null,
    createdById: uuid(99),
    createdAt: NOW,
    updatedAt: NOW,
    detachedAt: null,
    deleteAfter: null,
    ...over,
  } as CommunityMedia,
];

const context = (over: Partial<ViewContext> = {}): ViewContext => ({
  settings: DEFAULT_SETTINGS,
  media: new Map([upload(5), upload(6, { kind: 'FILE', mimeType: 'application/pdf' })]),
  endedPolls: new Set(),
  now: NOW,
  ...over,
});

const NUMBER = '98765 43210';

const post = (over: any = {}, part: any = {}): CommunityContent =>
  requirement(
    {
      body: `<p>Call ${NUMBER} #Noida</p>`,
      labels: ['Urgent'],
      hashtags: ['noida', 'sales'],
      media: [{ id: uuid(5), alt: 'Poster' }],
      files: [{ id: uuid(6), title: '' }],
      source: 'Noida Jobs group',
      notes: `Spoke to Meena on ${NUMBER}`,
      contacts: [
        { name: 'Ravi Kumar', title: 'HR', phone: NUMBER, whatsapp: NUMBER, email: 'Ravi@ABC.in' },
      ],
      button: { text: 'Chat', url: 'https://wa.me/919876543210' },
      ...over,
    },
    {
      applyUrl: 'https://careers.abc.in/1',
      applyNote: `<p>Or call ${NUMBER}</p>`,
      website: 'https://abc.in',
      about: 'A food company',
      walkIn: { on: true, from: '2026-12-05', venue: `Sector 62, ask for ${NUMBER}` },
      ...part,
    }
  );

/** Every field name anywhere in a value */
const keysIn = (value: any, found = new Set<string>()): Set<string> => {
  if (Array.isArray(value)) value.forEach((v) => keysIn(v, found));
  else if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, v]) => {
      found.add(key);
      keysIn(v, found);
    });
  }
  return found;
};

const ALLOWED = new Set(
  (
    'id number slug type title showTitle excerpt publisher body background labels hashtags place ' +
    'media files poll video link button requirement contact contacts publishedAt feedAt ' +
    'repostedAt editedAt endsAt closed pinned ' +
    // the publisher
    'name line logo letter gradient official kind ' +
    // media and files
    'url sizes width height still durationMs mimeType blur alt caption cover size pages ' +
    // polls
    'question options key text multiple results closesAt ' +
    // links
    'site description picture ' +
    // the requirement
    'company companyHidden industry about website agency roles walkIn interviewRounds ' +
    'interviewMode apply applyText applyBy applyNote reference from to timeFrom timeTo venue ' +
    'mapUrl documents over ' +
    // its roles
    'openings department jobType workMode shift places experience freshers education degrees ' +
    'subjects batches skills goodSkills languages certificates licence joining ageMin ageMax ' +
    'gender pay incentives responsibilities requirements benefits benefitItems group note ' +
    'travel accommodation bond ' +
    // the kinds of contact there are, and the details themselves
    'call whatsapp email people phone bestTime hash start'
  ).split(' ')
);

describe('what visitors get', () => {
  it('has only the allowed fields', () => {
    const content = post({
      poll: { question: 'Q?', options: [{ text: 'A' }, { text: 'B' }] },
      video: 'https://youtu.be/dQw4w9WgXcQ',
      link: { url: 'https://abc.in', title: 'ABC', pictureId: uuid(5) },
    });
    for (const view of [
      publicPost(content, facts(), context()),
      publicPost(content, facts(), context(), { reveal: true }),
    ]) {
      const extra = [...keysIn(view)].filter((key) => !ALLOWED.has(key));
      expect(extra).toEqual([]);
    }
  });

  it('reads no staff ids, search texts or notes from the database', () => {
    expect(Object.keys(VIEW_COLUMNS).sort()).toEqual(
      [
        'id',
        'number',
        'slug',
        'content',
        'mediaIds',
        'publishedAt',
        'feedAt',
        'repostedAt',
        'editedAt',
        'endsAt',
        'closedAt',
        'pinnedAt',
      ].sort()
    );
  });

  it('never includes the source, notes or who uploaded a file', () => {
    const everything = JSON.stringify([
      publicPost(post(), facts(), context()),
      publicPost(post(), facts(), context(), { reveal: true }),
    ]);
    expect(everything).not.toMatch(/Noida Jobs group|Meena/);
    expect(everything).not.toContain(uuid(99));
    expect(everything).not.toContain('incoming');
    expect(everything).not.toContain('resumes/');
  });
});

describe('contact details (D2)', () => {
  it('are nowhere in a post before the tap', () => {
    const view = publicPost(post(), facts(), context());
    expect(JSON.stringify(view)).not.toMatch(/98765|43210|9876543210|ravi/i);
    expect(view.contact).toEqual({ call: true, whatsapp: true, email: true, people: 1 });
    expect(view.contacts).toBeNull();
    expect(view.body).toContain('data-contact-hidden');
    // Where the button goes is the detail itself, so only what it opens is shown
    expect(view.button).toEqual({ text: 'Chat', url: null, site: 'WhatsApp' });
    expect(view.requirement?.apply).toEqual({
      url: 'https://careers.abc.in/1',
      site: 'careers.abc.in',
    });
  });

  it('come with the tap, with numbers people can call', () => {
    const view = publicPost(post(), facts(), context(), { reveal: true });
    expect(view.contacts).toEqual([
      {
        name: 'Ravi Kumar',
        title: 'HR',
        phone: '+919876543210',
        whatsapp: '+919876543210',
        email: 'ravi@abc.in',
        bestTime: '',
      },
    ]);
    expect(view.body).toContain(NUMBER);
    expect(view.button?.url).toBe('https://wa.me/919876543210');
    expect(view.requirement?.walkIn?.venue).toContain(NUMBER);
  });

  it.each([
    ['closed by staff', { closedAt: NOW }],
    ['past its end date', { endsAt: new Date(NOW.getTime() - 1) }],
  ])('are never given out for a post %s', (_why, over) => {
    const alwaysShown = {
      ...DEFAULT_SETTINGS,
      safety: { ...DEFAULT_SETTINGS.safety, oneTapContact: false },
    };
    for (const view of [
      publicPost(post(), facts(over), context(), { reveal: true }),
      publicPost(post(), facts(over), context({ settings: alwaysShown }), { reveal: true }),
    ]) {
      expect(view.closed).toBe(true);
      expect(view.contact).toBeNull();
      expect(view.contacts).toBeNull();
      expect(view.button).toBeNull();
      expect(view.requirement?.apply).toBeNull();
      expect(view.requirement?.walkIn?.mapUrl).toBeNull();
      expect(view.body).toContain('[contact hidden]');
      expect(view.body).not.toContain('data-contact-hidden');
      expect(JSON.stringify(view)).not.toMatch(/98765|43210|ravi/i);
    }
  });

  it('are shown straight away only when one-tap contact is off', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      safety: { ...DEFAULT_SETTINGS.safety, oneTapContact: false },
    };
    const view = publicPost(post(), facts(), context({ settings }));
    expect(view.contacts?.[0].phone).toBe('+919876543210');
  });
});

describe('the rest of a post', () => {
  it('hides the company’s name, website and About together', () => {
    const { requirement: hidden } = publicPost(
      post({}, { companyHidden: true }),
      facts(),
      context()
    );
    expect(hidden).toMatchObject({ company: null, website: null, about: '', companyHidden: true });
  });

  it('shows a title above a social post only when staff wrote one', () => {
    expect(publicPost(social(), facts(), context()).showTitle).toBe(false);
    expect(publicPost(social({ headline: 'News' }), facts(), context())).toMatchObject({
      showTitle: true,
      title: 'News',
    });
    expect(publicPost(requirement(), facts(), context()).showTitle).toBe(true);
  });

  it('links hashtags in the text, and lists only the others, as they were typed', () => {
    const view = publicPost(post(), facts(), context());
    expect(view.body).toContain('href="/community?tag=noida"');
    expect(view.hashtags).toEqual(['sales']);
    const tags = ['#NoidaJobs', 'noidajobs', 'Walk-in', '2026'];
    expect(publicPost(social({ hashtags: tags }), facts(), context()).hashtags).toEqual([
      'NoidaJobs',
      'Walkin',
    ]);
  });

  it('only shows uploads that are ready, and no file name with a number in it', () => {
    const view = publicPost(post(), facts(), context());
    expect(view.media[0]).toMatchObject({
      url: 'https://assets.hireadda.in/community/2026-11/a.webp',
      sizes: [{ width: 360, url: 'https://assets.hireadda.in/community/2026-11/b.webp' }],
    });
    // It has their name too
    expect(view.files[0].name).toBe('File');
    const plain = context({
      media: new Map([upload(6, { kind: 'FILE', fileName: 'Job description.pdf' })]),
    });
    expect(publicPost(post({ media: [] }), facts(), plain).files[0].name).toBe(
      'Job description.pdf'
    );
    const busy = context({ media: new Map([upload(5, { status: 'PROCESSING' })]) });
    expect(publicPost(post(), facts(), busy).media).toEqual([]);
  });

  it('ends a poll at its time, early, or with its post', () => {
    const content = social({
      poll: {
        question: 'Q?',
        options: [{ text: 'A' }, { text: 'B' }],
        closesAt: '2026-12-01T00:00:00Z',
      },
    });
    const closed = (over: Partial<ViewFacts>, ctx: Partial<ViewContext> = {}) =>
      publicPost(content, facts(over), context(ctx)).poll?.closed;
    expect(closed({})).toBe(false);
    expect(closed({}, { now: new Date('2026-12-02T00:00:00Z') })).toBe(true);
    expect(closed({}, { endedPolls: new Set([uuid(1)]) })).toBe(true);
    expect(closed({ closedAt: NOW })).toBe(true);
  });

  it('marks a walk-in over once its last day in India has passed', () => {
    const over = (now: string) =>
      publicPost(
        post({}, { walkIn: { on: true, from: '2026-12-05', to: '2026-12-06', venue: 'Noida' } }),
        facts(),
        context({ now: new Date(now) })
      ).requirement?.walkIn?.over;
    expect(over('2026-12-06T18:00:00Z')).toBe(false);
    expect(over('2026-12-06T18:30:00Z')).toBe(true);
  });

  it('shows a remote role as Remote', () => {
    const content = requirement({}, { roles: [role({ places: [], workMode: 'REMOTE' })] });
    expect(publicPost(content, facts(), context()).requirement?.roles[0].places).toEqual([
      'Remote',
    ]);
  });
});
