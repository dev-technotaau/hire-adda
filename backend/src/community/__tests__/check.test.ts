/**
 * What a post needs before it's published, and the allowed moves (PLAN.md
 * 6.2, 6.3, 7.3, D9, D10).
 */
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));
jest.mock('../../config/redis', () => ({ __esModule: true, redis: { status: 'end' } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../services/moderation.service', () => ({
  moderationService: {
    screenContent: (text: string) => ({
      flaggedTerms: /casino/i.test(text) ? ['casino'] : [],
    }),
  },
}));

import type { CommunityPostStatus } from '@prisma/client';
import { contactsToOffer, contactValue } from '../blocked';
import { checkContent, showsBackground, type CheckContext } from '../check';
import type { CommunityContent } from '../content';
import { canMove, assertMove, type PostMove } from '../moves';
import { DEFAULT_SETTINGS } from '../settings';
import { fancy } from './fancy';
import { requirement, role, social, uuid } from './fixtures';

const NOW = new Date('2026-11-30T10:00:00Z');

const context = (over: Partial<CheckContext> = {}): CheckContext => ({
  settings: DEFAULT_SETTINGS,
  postId: uuid(1),
  media: new Map(),
  blocked: [],
  now: NOW,
  ...over,
});

const errors = (content: CommunityContent, over: Partial<CheckContext> = {}) =>
  checkContent(content, context(over)).errors.map((e) => e.code);
const warnings = (content: CommunityContent, over: Partial<CheckContext> = {}) =>
  checkContent(content, context(over)).warnings.map((w) => w.code);

describe('social posts', () => {
  it('can be text only, media only, or any mix, but never empty', () => {
    const photo = new Map([
      [uuid(5), { id: uuid(5), postId: null, kind: 'IMAGE' as const, status: 'READY' as const }],
    ]);
    expect(errors(social())).toEqual([]);
    expect(
      errors(social({ body: '', media: [{ id: uuid(5), alt: 'A poster' }] }), { media: photo })
    ).toEqual([]);
    expect(errors(social({ body: '', video: 'https://youtu.be/dQw4w9WgXcQ' }))).toEqual([]);
    expect(errors(social({ body: '<p></p>' }))).toEqual(['EMPTY']);
  });

  it('counts what readers see against the limit, not the HTML', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      posting: { ...DEFAULT_SETTINGS.posting, maxText: 500 },
    };
    expect(
      errors(social({ body: `<p><strong>${'a'.repeat(500)}</strong></p>` }), { settings })
    ).toEqual([]);
    expect(errors(social({ body: `<p>${'a'.repeat(501)}</p>` }), { settings })).toEqual([
      'TOO_LONG',
    ]);
  });

  it('refuses an upload that’s missing, someone else’s, unfinished or failed', () => {
    const post = social({ media: [{ id: uuid(5), alt: 'Poster' }] });
    const row = (over: object) =>
      new Map([
        [
          uuid(5),
          {
            id: uuid(5),
            postId: null,
            kind: 'IMAGE' as const,
            status: 'READY' as const,
            ...over,
          },
        ],
      ]);
    expect(errors(post)).toEqual(['MEDIA_MISSING']);
    expect(errors(post, { media: row({ postId: uuid(9) }) })).toEqual(['MEDIA_MISSING']);
    expect(errors(post, { media: row({ status: 'PROCESSING' }) })).toEqual(['MEDIA_BUSY']);
    expect(errors(post, { media: row({ status: 'FAILED' }) })).toEqual(['MEDIA_FAILED']);
    expect(errors(post, { media: row({ postId: uuid(1) }) })).toEqual([]);
    const noVideo = {
      ...DEFAULT_SETTINGS,
      posting: { ...DEFAULT_SETTINGS.posting, videos: false },
    };
    expect(errors(post, { media: row({ kind: 'VIDEO' }), settings: noVideo })).toEqual([
      'MEDIA_OFF',
    ]);
    expect(warnings(social({ media: [{ id: uuid(5) }] }), { media: row({}) })).toContain('NO_ALT');
  });

  it('checks polls, buttons, links and names that could pass for us', () => {
    expect(errors(social({ poll: { question: '', options: [{ text: 'A' }] } }))).toEqual([
      'POLL_QUESTION',
      'POLL_OPTIONS',
    ]);
    expect(
      errors(social({ poll: { question: 'Q?', options: [{ text: 'Yes' }, { text: 'yes' }] } }))
    ).toEqual(['POLL_REPEATED']);
    expect(errors(social({ button: { text: '', url: 'javascript:alert(1)' } }))).toEqual([
      'BUTTON_TEXT',
      'BAD_LINK',
    ]);
    expect(errors(social({ video: 'https://example.com/video' }))).toEqual(['BAD_VIDEO']);
    expect(errors(social({ publisher: { name: 'Hire Adda HR', kind: 'PERSON' } }))).toEqual([
      'PUBLISHER_NAME',
    ]);
    expect(warnings(social({ link: { url: 'https://bit.ly/x' } }))).toContain('CHECK_LINK');
    expect(warnings(social({ body: '<p>Casino staff needed</p>' }))).toContain('BLOCKED_WORDS');
  });

  it('refuses what Settings has switched off, unless a live post already has it', () => {
    const off = {
      ...DEFAULT_SETTINGS,
      posting: {
        ...DEFAULT_SETTINGS.posting,
        polls: false,
        videoLinks: false,
        linkPreviews: false,
        buttons: false,
        backgrounds: false,
        photos: false,
        maxText: 500,
        maxMedia: 1,
      },
    };
    const media = new Map(
      [5, 6, 7].map((n) => [
        uuid(n),
        { id: uuid(n), postId: null, kind: 'IMAGE' as const, status: 'READY' as const },
      ])
    );
    const parts: Array<[code: string, over: object]> = [
      ['BACKGROUND_OFF', { background: 'brand' }],
      ['POLL_OFF', { poll: { question: 'Q?', options: [{ text: 'A' }, { text: 'B' }] } }],
      ['VIDEO_OFF', { video: 'https://youtu.be/dQw4w9WgXcQ' }],
      ['LINK_OFF', { link: { url: 'https://abc.in' } }],
      ['BUTTON_OFF', { button: { text: 'Join', url: 'https://abc.in' } }],
      ['TOO_LONG', { body: `<p>${'a'.repeat(600)}</p>` }],
    ];
    for (const [code, over] of parts) {
      const post = social(over);
      expect(errors(post, { settings: off })).toEqual([code]);
      expect(errors(post, { settings: off, had: social() })).toEqual([code]);
      expect(errors(post, { settings: off, had: post })).toEqual([]);
    }
    // Photos it has can stay, but no more can be added
    const photos = (...ids: number[]) =>
      social({ media: ids.map((n) => ({ id: uuid(n), alt: 'Poster' })) });
    const had = photos(5, 6);
    expect(errors(had, { settings: off, media, had })).toEqual([]);
    expect(errors(photos(5, 7), { settings: off, media, had })).toEqual(['MEDIA_OFF']);
    expect(errors(photos(5, 6, 7), { settings: off, media, had })).toEqual([
      'TOO_MANY_MEDIA',
      'MEDIA_OFF',
    ]);
    // It can't get longer either
    const longer = social({ body: `<p>${'a'.repeat(601)}</p>` });
    expect(errors(longer, { settings: off, had: social(parts[5][1]) })).toEqual(['TOO_LONG']);
  });

  it('shows a coloured background only on a short post that is text alone', () => {
    expect(showsBackground(social({ background: 'brand', body: '<p>Hiring!</p>' }))).toBe(true);
    expect(
      showsBackground(social({ background: 'brand', body: `<p>${'a'.repeat(161)}</p>` }))
    ).toBe(false);
    expect(showsBackground(social({ background: 'brand', media: [{ id: uuid(5) }] }))).toBe(false);
  });
});

describe('contact details', () => {
  it('need confirming first, typed in the text or not', () => {
    expect(errors(requirement({ contactConsent: false }))).toEqual(['CONSENT']);
    expect(errors(social({ body: '<p>Call 98765 43210</p>' }))).toEqual(['CONSENT']);
    expect(errors(social({ button: { text: 'Chat', url: 'https://wa.me/919876543210' } }))).toEqual(
      ['CONSENT']
    );
    const off = {
      ...DEFAULT_SETTINGS,
      safety: { ...DEFAULT_SETTINGS.safety, contactConsent: false },
    };
    expect(errors(requirement({ contactConsent: false }), { settings: off })).toEqual([]);
  });

  it('must be complete, and not on the “don’t post again” list', () => {
    expect(
      errors(requirement({ contacts: [{ name: 'Ravi', phone: '12345', email: 'ravi@' }] }))
    ).toEqual(['BAD_PHONE', 'BAD_EMAIL']);
    expect(errors(requirement({ contacts: [{ name: 'Ravi' }] }))).toEqual(['CONTACT_EMPTY']);
    expect(errors(requirement({ contacts: [{ phone: '1800 123 4567' }] }))).toEqual([]);
    expect(errors(requirement(), { blocked: ['ends 3210'] })).toEqual(['BLOCKED_CONTACT']);
  });

  it('are compared by the number or email itself, however they’re given', () => {
    for (const raw of [
      '98765 43210',
      'tel:+919876543210',
      'https://www.wa.me/+919876543210',
      'https://wa.me/c/919876543210',
      'https://api.whatsapp.com/send?text=Hi&phone=%2B91%2098765%2043210&x=1234567890123',
      'https://signal.me/#p/+919876543210',
    ]) {
      expect(contactValue(raw)).toEqual({ kind: 'PHONE', value: '+919876543210' });
    }
    expect(contactValue('mailto:HR@abc.com')).toEqual({ kind: 'EMAIL', value: 'hr@abc.com' });
    // A short code's digits aren't a number
    expect(contactValue('https://wa.me/message/AB1234567C')).toBeNull();
    expect(contactValue('wa.link/a9876543210')).toBeNull();
  });

  it('typed in a post are offered, in full', () => {
    const body =
      '<p>Mail hr [at] abc [dot] com, call ९८७६५ ४३२१० or chat https://wa.me/919876500000</p>';
    expect(contactsToOffer(social({ body }))).toEqual([
      { field: 'email', value: 'hr@abc.com' },
      { field: 'phone', value: '+919876543210' },
      { field: 'whatsapp', value: '+919876500000' },
    ]);
  });

  it('need all ten digits of an Indian number, however it’s typed', () => {
    for (const phone of ['+91 98765 4321', '+91 91987 65432 10', '98765 4321']) {
      expect(errors(requirement({ contacts: [{ phone }] }))).toEqual(['BAD_PHONE']);
      expect(errors(requirement({ contacts: [{ whatsapp: phone }] }))).toEqual(['BAD_WHATSAPP']);
    }
    for (const phone of [
      '+91 98765 43210',
      '98765-43210',
      '098765 43210',
      '(0731) 234 5678',
      '+971 50 123 4567',
    ]) {
      expect(errors(requirement({ contacts: [{ phone }] }))).toEqual([]);
    }
  });
});

describe('requirements', () => {
  it('need a company, a role, a place and a way to apply', () => {
    expect(errors(requirement())).toEqual([]);
    expect(errors(requirement({}, { companyName: '' }))).toEqual(['COMPANY']);
    expect(errors(requirement({}, { companyName: '', companyHidden: true }))).toEqual([]);
    expect(errors(requirement({}, { roles: [] }))).toEqual(['ROLES']);
    expect(errors(requirement({}, { roles: [role({ title: '', places: [] })] }))).toEqual([
      'ROLE_TITLE',
      'ROLE_PLACE',
    ]);
    expect(errors(requirement({}, { roles: [role({ places: [], workMode: 'REMOTE' })] }))).toEqual(
      []
    );
    expect(errors(requirement({ contacts: [] }))).toEqual(['NO_WAY_TO_APPLY']);
  });

  it.each([
    ['an apply link', { applyUrl: 'https://careers.abc.in' }],
    ['a walk-in venue', { walkIn: { on: true, from: '2026-12-05', venue: 'Sector 62, Noida' } }],
  ])('can be applied to with only %s', (_what, part) => {
    expect(errors(requirement({ contacts: [], contactConsent: false }, part))).toEqual([]);
  });

  it('warn when a hidden company is still named, and point to where', () => {
    const named = (over: object, part: object = {}) =>
      checkContent(
        requirement(over, { companyName: 'ABC Foods Pvt. Ltd.', companyHidden: true, ...part }),
        context()
      )
        .warnings.filter((w) => w.code === 'COMPANY_NAMED')
        .map((w) => w.field);
    const places: Array<[field: string, over: object, part?: object]> = [
      ['headline', { headline: 'Jobs at ABC  Foods' }],
      ['body', { body: '<p>Join <strong>abc</strong> foods today</p>' }],
      ['body', { body: '<p>New #ABCFoodsJobs</p>' }],
      ['hashtags.0', { hashtags: ['ABCFoods'] }],
      [
        'requirement.walkIn.venue',
        {},
        { walkIn: { on: true, from: '2026-12-05', venue: 'ABC Foods Private Limited, Noida' } },
      ],
      ['requirement.applyUrl', {}, { applyUrl: 'https://careers.abcfoods.in/apply' }],
      [
        'requirement.roles.0.responsibilities',
        {},
        { roles: [role({ responsibilities: '<p>Sell ABC Foods snacks</p>' })] },
      ],
    ];
    for (const [field, over, part] of places) expect(named(over, part)).toEqual([field]);

    // Hidden with it, shown only after the tap, only for staff, or another word
    expect(named({}, { about: 'ABC Foods makes snacks', website: 'https://abcfoods.in' })).toEqual(
      []
    );
    expect(named({ body: '<p>Mail hr@abcfoods.in</p>' })).toEqual([]);
    expect(named({ notes: 'ABC Foods asked us to hide it' })).toEqual([]);
    expect(named({ body: '<p>Join our workforce</p>' }, { companyName: 'Force Limited' })).toEqual(
      []
    );
    expect(warnings(requirement({ headline: 'Jobs at ABC Foods' }))).not.toContain('COMPANY_NAMED');
  });

  it('points to the exact field', () => {
    const { errors: found } = checkContent(
      requirement({}, { roles: [role(), role({ title: '' })] }),
      context()
    );
    expect(found).toEqual([
      expect.objectContaining({ code: 'ROLE_TITLE', field: 'requirement.roles.1.title' }),
    ]);
  });

  it('refuses dates that have passed and ranges the wrong way round', () => {
    expect(errors(requirement({ endsOn: '2026-11-29' }))).toEqual(['ENDED']);
    expect(errors(requirement({ endsOn: '2026-11-30' }))).toEqual([]);
    expect(errors(requirement({}, { applyBy: '2026-11-01' }))).toEqual(['APPLY_BY']);
    expect(
      errors(requirement({}, { walkIn: { on: true, from: '2026-11-20', venue: 'Noida' } }))
    ).toEqual(['WALKIN_PAST']);
    expect(
      errors(
        requirement(
          {},
          {
            roles: [
              role({ payMin: 5, payMax: 2, experienceMin: 9, experienceMax: 1, payPeriod: null }),
            ],
          }
        )
      )
    ).toEqual(['PAY_ORDER', 'PAY_PERIOD', 'EXPERIENCE_ORDER']);
  });

  it('reminds staff about age and gender, without stopping the post', () => {
    expect(warnings(requirement({}, { roles: [role({ gender: 'FEMALE' })] }))).toContain(
      'AGE_OR_GENDER'
    );
  });
});

describe('posts that ask for money, ID or bank details (D9)', () => {
  const overridable = (content: CommunityContent) =>
    checkContent(content, context())
      .errors.filter((e) => e.overridable)
      .map((e) => e.code);

  it('can’t be published, wherever the words are', () => {
    const fee = 'Candidates must pay a registration fee of Rs 500 to apply';
    expect(overridable(social({ body: `<p>${fee}</p>` }))).toEqual(['ASKS_FOR_MONEY']);
    expect(
      overridable(requirement({}, { roles: [role({ requirements: `<p>${fee}</p>` })] }))
    ).toEqual(['ASKS_FOR_MONEY']);
    expect(
      overridable(social({ poll: { question: fee, options: [{ text: 'A' }, { text: 'B' }] } }))
    ).toEqual(['ASKS_FOR_MONEY']);
  });

  it('are found in every text people can read, and staff are taken to it', () => {
    const fee = 'Pay registration fee Rs 500';
    const identity = 'Send Aadhaar to apply';
    const places: Array<[field: string, make: (text: string) => CommunityContent]> = [
      ['headline', (text) => social({ headline: text })],
      ['place', (text) => social({ place: text })],
      ['labels.0', (text) => social({ labels: [text] })],
      ['publisher.line', (text) => social({ publisher: { name: 'Ravi', line: text } })],
      ['link.site', (text) => social({ link: { url: 'https://abc.in', site: text } })],
      [
        'poll.options.1.text',
        (text) => social({ poll: { question: 'Q?', options: [{ text: 'A' }, { text }] } }),
      ],
      [
        'contacts.0.bestTime',
        (text) => requirement({ contacts: [{ phone: '98765 43210', bestTime: text }] }),
      ],
      ['requirement.agencyName', (text) => requirement({}, { agencyName: text })],
      ['requirement.reference', (text) => requirement({}, { reference: text })],
      [
        'requirement.walkIn.venue',
        (text) => requirement({}, { walkIn: { on: true, from: '2026-12-05', venue: text } }),
      ],
      [
        'requirement.roles.2.title',
        (text) =>
          requirement({}, { roles: [role(), role({ title: 'Driver' }), role({ title: text })] }),
      ],
      [
        'requirement.roles.0.places.0',
        (text) => requirement({}, { roles: [role({ places: [text] })] }),
      ],
      [
        'requirement.roles.0.skills.0',
        (text) => requirement({}, { roles: [role({ skills: [text] })] }),
      ],
      [
        'requirement.roles.0.certificates.0',
        (text) => requirement({}, { roles: [role({ certificates: [text] })] }),
      ],
    ];
    for (const [field, make] of places) {
      for (const [code, text] of [
        ['ASKS_FOR_MONEY', fee],
        ['ASKS_FOR_ID', identity],
      ]) {
        const found = checkContent(make(text), context()).errors.filter((e) => e.overridable);
        expect(found).toEqual([expect.objectContaining({ code, field })]);
      }
    }
    // A file without a title shows its own name
    const media = new Map([
      [
        uuid(6),
        {
          id: uuid(6),
          postId: null,
          kind: 'FILE' as const,
          status: 'READY' as const,
          fileName: 'Pay registration fee Rs 500.pdf',
        },
      ],
    ]);
    expect(checkContent(social({ files: [{ id: uuid(6) }] }), context({ media })).errors).toEqual([
      expect.objectContaining({ code: 'ASKS_FOR_MONEY', field: 'files.0' }),
    ]);
  });

  it('are each their own problem, so a reason for one isn’t for another', () => {
    const one = 'Candidates must pay a registration fee of Rs 500.';
    const other = 'Candidates must pay a registration fee of Rs 5,000.';
    const [issue, ...more] = checkContent(
      social({ body: `<p>${one} Then come to our office.</p><p>${other}</p>` }),
      context()
    ).errors;
    expect(more).toEqual([]);
    expect(issue).toMatchObject({ code: 'ASKS_FOR_MONEY', field: 'body', about: [one, other] });
  });

  it('never stop ordinary posts', () => {
    const ordinary = [
      requirement(
        {
          headline: 'Fee Collection Executive',
          labels: ['No registration fee', 'Freshers'],
          hashtags: ['FreeInterview'],
          contacts: [{ name: 'Ravi Kumar', phone: '98765 43210', bestTime: '10 AM to 6 PM' }],
        },
        {
          industry: 'Banking and finance',
          reference: 'PAN-INDIA-204',
          interviewRounds: '2 rounds, then submit your documents',
          walkIn: {
            on: true,
            from: '2026-12-05',
            venue: 'Processing Centre, Sector 62, Noida',
            documents: 'Resume\nAadhaar card\nPAN card\nBank passbook copy',
          },
          roles: [
            role({
              title: 'Fee Collection Executive',
              skills: ['Loan processing fees', 'KYC', 'Aadhaar verification'],
              responsibilities:
                '<ul><li>Collect training fees from students</li><li>Verify customers’ Aadhaar before loan approval</li></ul>',
              requirements: '<p>Share your resume to apply. No security deposit.</p>',
              joining: 'Within 15 days',
            }),
          ],
        }
      ),
      social({
        body: '<p>We never ask for money. Please send your resume, then bring your PAN card on the day.</p>',
      }),
    ];
    for (const post of ordinary) expect(overridable(post)).toEqual([]);
    // Turned off, a walk-in isn't shown
    expect(
      overridable(requirement({}, { walkIn: { on: false, documents: 'Registration fee Rs 500' } }))
    ).toEqual([]);
  });

  it('can’t be published in fancy letters either', () => {
    const fee = `${fancy('Candidates must pay')} ₹${fancy('500 registration fee')}`;
    expect(overridable(social({ body: `<p>${fee}</p>` }))).toEqual(['ASKS_FOR_MONEY']);
    expect(overridable(social({ body: '<p>ᴘᴀʏ ₹500 ʀᴇɢɪsᴛʀᴀᴛɪᴏɴ ғᴇᴇ ᴛᴏ ᴀᴘᴘʟʏ</p>' }))).toEqual([
      'ASKS_FOR_MONEY',
    ]);
  });

  it('can warn people about fees', () => {
    expect(
      overridable(social({ body: '<p>We never charge any fee. Never pay money to get a job.</p>' }))
    ).toEqual([]);
  });
});

describe('where a post can go (PLAN.md 7.3)', () => {
  const STATUSES: CommunityPostStatus[] = [
    'DRAFT',
    'SCHEDULED',
    'PUBLISHED',
    'ARCHIVED',
    'TRASHED',
  ];
  const ALLOWED: Record<PostMove, CommunityPostStatus[]> = {
    publish: ['DRAFT', 'SCHEDULED'],
    schedule: ['DRAFT'],
    reschedule: ['SCHEDULED'],
    unschedule: ['SCHEDULED'],
    archive: ['DRAFT', 'SCHEDULED', 'PUBLISHED'],
    unarchive: ['ARCHIVED'],
    trash: ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'],
    restore: ['TRASHED'],
    delete: ['TRASHED'],
    close: ['PUBLISHED', 'ARCHIVED'],
    reopen: ['PUBLISHED', 'ARCHIVED'],
    pin: ['PUBLISHED'],
    unpin: ['PUBLISHED'],
    moveToTop: ['PUBLISHED'],
    edit: ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'],
    copy: ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'],
  };
  const all = (Object.keys(ALLOWED) as PostMove[]).flatMap((move) =>
    STATUSES.map((status) => [move, status, ALLOWED[move].includes(status)] as const)
  );

  it.each(all)('%s a post that is %s: %s', (move, status, allowed) => {
    expect(canMove(move, status)).toBe(allowed);
    if (allowed) expect(() => assertMove(move, status)).not.toThrow();
    else expect(() => assertMove(move, status)).toThrow(/can’t/);
  });

  it('says when a post is already published, so a double click isn’t an error', () => {
    expect(() => assertMove('publish', 'PUBLISHED')).toThrow(
      expect.objectContaining({ code: 'ALREADY_PUBLISHED', statusCode: 409 })
    );
  });
});
