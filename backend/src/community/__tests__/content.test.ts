/**
 * What a post holds, its settings, and what's worked out from it (PLAN.md
 * 6.2, 6.3, 6.9, 7.2).
 */
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));
jest.mock('../../config/redis', () => ({ __esModule: true, redis: { status: 'end' } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({
  env: {
    NODE_ENV: 'test',
    JWT_SECRET: 'a-test-secret-that-is-long-enough-to-use',
    NEXT_PUBLIC_APP_URL: 'https://hireadda.in',
  },
}));

import { contactHash, contactValuesOf } from '../blocked';
import { CONTENT_LIMITS, contentSchema, mediaIdsOf, readContent } from '../content';
import { derive, experienceText, headlineOf, payText } from '../derive';
import { addDays, endOfIndiaDay, indiaDay, startOfIndiaDay } from '../india-time';
import { DEFAULT_SETTINGS, parseSettings, settingsSchema } from '../settings';
import { changedParts, visiblyChanged, withoutContacts } from '../versions';
import { char, fancy } from './fancy';
import { requirement, role, social, uuid } from './fixtures';

describe('a post’s content', () => {
  it('saves a half-written draft, using a default for anything it can’t read', () => {
    const content = contentSchema.parse({
      type: 'REQUIREMENT',
      headline: 42,
      endsOn: 'soon',
      background: 'invisible',
      labels: 'Urgent',
      requirement: {
        roles: [
          { title: 'Cook', jobType: 'NONSENSE', openings: -4, payMin: 'lots', batches: ['x'] },
        ],
        walkIn: { on: 'yes', from: '2026-02-31', timeFrom: '25:00' },
      },
    });
    expect(content.headline).toBe('');
    expect(content.endsOn).toBeNull();
    expect(content.labels).toEqual([]);
    const [cook] = content.requirement?.roles ?? [];
    expect(cook).toMatchObject({ title: 'Cook', jobType: null, openings: null, payMin: null });
    expect(content.requirement?.walkIn).toMatchObject({ on: false, from: null, timeFrom: '' });
  });

  it('reads back what was saved without changing it', () => {
    const saved = requirement({ labels: ['Urgent'], endsOn: '2026-12-31' });
    expect(readContent(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    expect(changedParts(saved, readContent(saved))).toEqual([]);
  });

  it('keeps typed characters that the site’s cleaning writes as HTML', () => {
    const content = social({ headline: 'Pay &lt; 30k &amp; a cab' });
    expect(content.headline).toBe('Pay < 30k & a cab');
  });

  it('keeps its plain fields in plain letters, and numbers that can be called', () => {
    const content = social({
      headline: `${fancy('Sales')} jobs`,
      labels: [fancy('Urgent'), 'urgent'],
      contacts: [
        {
          name: fancy('Ravi'),
          // Copied from a phone's contacts, with marks that can't be seen
          phone: `${char(0x202a)}+971 50 123 4567${char(0x202c)}`,
          whatsapp: fancy('98765 43210'),
          email: `hr${char(0x200b)}@abc.in`,
        },
      ],
    });
    expect(content.headline).toBe('Sales jobs');
    expect(content.labels).toEqual(['Urgent']);
    expect(content.contacts[0]).toMatchObject({
      name: 'Ravi',
      phone: '+971 50 123 4567',
      whatsapp: '98765 43210',
      email: 'hr@abc.in',
    });
  });

  it('gives a requirement its own part, and a social post none', () => {
    expect(contentSchema.parse({ type: 'REQUIREMENT' }).requirement?.roles).toEqual([]);
    expect(social({ requirement: { companyName: 'ABC' } }).requirement).toBeNull();
    expect(requirement({ background: 'brand' }).background).toBeNull();
  });

  it('limits lists and sizes', () => {
    const labels = Array.from({ length: 9 }, (_, i) => `Label ${i}`);
    expect(social({ labels: [...labels, 'label 0'] }).labels).toHaveLength(CONTENT_LIMITS.labels);
    expect(() =>
      contentSchema.parse({ type: 'SOCIAL', media: Array(21).fill({ id: uuid(1) }) })
    ).toThrow();
    expect(() =>
      contentSchema.parse({ type: 'SOCIAL', body: 'x'.repeat(CONTENT_LIMITS.bodyHtml + 1) })
    ).toThrow();
  });

  it('keeps each poll option’s key, and never repeats one', () => {
    const { poll } = social({
      poll: {
        question: 'Which shift?',
        options: [{ key: 'day1', text: 'Day' }, { key: 'day1', text: 'Night' }, { text: 'Any' }],
      },
    });
    const keys = poll?.options.map((o) => o.key) ?? [];
    expect(keys[0]).toBe('day1');
    expect(new Set(keys).size).toBe(3);
  });

  it('names every upload it uses, once each', () => {
    const post = social({
      media: [{ id: uuid(1), coverId: uuid(2) }, { id: uuid(1) }, { id: uuid(3) }],
      files: [{ id: uuid(4) }],
      link: { url: 'https://abc.in', pictureId: uuid(5) },
    });
    expect(mediaIdsOf(post).sort()).toEqual([1, 2, 3, 4, 5].map(uuid));
    expect(mediaIdsOf(null)).toEqual([]);
  });
});

describe('headlines, pay and experience', () => {
  const one = (over = {}) => requirement({}, { roles: [role(over)] }).requirement!.roles[0];

  it('writes a headline from the roles when there isn’t one', () => {
    expect(headlineOf(requirement())).toBe('Sales Executive in Noida at ABC Foods');
    expect(headlineOf(requirement({}, { companyHidden: true }))).toBe('Sales Executive in Noida');
    const three = { roles: ['Cook', 'Waiter', 'Manager'].map((title) => role({ title })) };
    expect(headlineOf(requirement({}, three))).toBe('Cook, Waiter and 1 more role at ABC Foods');
    expect(headlineOf(requirement({ headline: 'We’re hiring' }))).toBe('We’re hiring');
    expect(headlineOf(social({ body: '<p>First line</p><p>Second</p>' }))).toBe('First line');
    expect(headlineOf(social({ body: '', poll: { question: 'Which shift?' } }))).toBe(
      'Which shift?'
    );
  });

  it('names every place of a role, not just its first (4 Dec 2026)', () => {
    const at = (places: string[], over = {}) =>
      headlineOf(requirement({}, { roles: [role({ places, ...over })] }));
    // One reads as typed
    expect(at(['Indore, Madhya Pradesh'])).toBe(
      'Sales Executive in Indore, Madhya Pradesh at ABC Foods'
    );
    expect(at(['Bangalore', 'Pune'])).toBe('Sales Executive in Bangalore and Pune at ABC Foods');
    // Several by their first parts, so a state doesn't read as another place
    expect(at(['Indore, Madhya Pradesh', 'Bhopal, Madhya Pradesh', 'Pune'])).toBe(
      'Sales Executive in Indore, Bhopal and Pune at ABC Foods'
    );
    expect(at(['Bangalore', 'Pune', 'Chennai', 'Hyderabad', 'Mumbai'])).toBe(
      'Sales Executive in Bangalore, Pune and 3 more places at ABC Foods'
    );
    expect(at(['Pune', 'pune, Maharashtra'])).toBe('Sales Executive in Pune at ABC Foods');
    // Remote is no place
    expect(at(['Remote', 'Bangalore'])).toBe('Sales Executive in Bangalore at ABC Foods');
    expect(at(['Work from home'])).toBe('Sales Executive (remote) at ABC Foods');
    expect(at([], { workMode: 'REMOTE' })).toBe('Sales Executive (remote) at ABC Foods');
    expect(at([])).toBe('Sales Executive at ABC Foods');
  });

  it.each([
    [{}, '₹3 to 5 LPA'],
    [{ payMax: null }, '₹3+ LPA'],
    [{ payMin: null }, 'Up to ₹5 LPA'],
    [{ payMin: 18000, payMax: 25000, payPeriod: 'MONTH' }, '₹18,000 to 25,000 a month'],
    [{ payMin: 600, payMax: 600, payPeriod: 'DAY' }, '₹600 a day'],
    [
      { payMin: 2000, payMax: 3000, payPeriod: 'MONTH', currency: 'USD' },
      'USD 2,000 to 3,000 a month',
    ],
    [{ payNegotiable: true }, '₹3 to 5 LPA, negotiable'],
    [{ payHidden: true }, 'Pay not shared'],
    [{ payMin: null, payMax: null }, ''],
  ])('pay %j reads “%s”', (over, text) => {
    expect(payText(one(over))).toBe(text);
  });

  it.each([
    [{}, '1 to 3 years'],
    [{ experienceMax: null }, '1+ years'],
    [{ experienceMin: 2, experienceMax: 2 }, '2 years'],
    [{ experienceMin: null, experienceMax: 1, freshers: true }, '0 to 1 year'],
    [{ experienceMin: null, experienceMax: null, freshers: true }, 'Freshers can apply'],
    [{ experienceMin: null, experienceMax: null }, ''],
  ])('experience %j reads “%s”', (over, text) => {
    expect(experienceText(one(over))).toBe(text);
  });
});

describe('what lists and search read', () => {
  it('never puts a contact detail, a hidden company, the source or notes in visitors’ search', () => {
    const { columns } = derive(
      requirement(
        {
          body: '<p>Call 98111 22333 or jobs@abc.in</p>',
          source: 'Noida Jobs group',
          notes: 'Spoke to Meena',
          contacts: [{ name: 'Ravi Kumar', phone: '98765 43210', email: 'ravi@abc.in' }],
        },
        // Until 1 Dec 2026, searching for it found the post, which says who's hiring
        { companyHidden: true, about: 'ABC Foods makes snacks' }
      )
    );
    expect(columns.searchText).not.toMatch(/98765|98111|22333|ravi|abc|meena|noida jobs/);
    expect(columns.excerpt).not.toMatch(/98111|jobs@abc/);
    expect(columns.searchText).toContain('sales executive');
    expect(columns.staffSearchText).toContain('9876543210');
    expect(columns.staffSearchText).toContain('9811122333');
    expect(columns.staffSearchText).toContain('ravi@abc.in');
    expect(columns.staffSearchText).toContain('abc foods');
    expect(columns.staffSearchText).toContain('makes snacks');
    expect(columns.staffSearchText).toContain('meena');
  });

  it('lets staff find a typed number or email, however it was written', () => {
    const { columns } = derive(
      social({ body: '<p>Mail hr [at] abc [dot] in or call ९८७६५ ४३२१०</p>' })
    );
    expect(columns.staffSearchText).toContain('hr@abc.in');
    expect(columns.staffSearchText).toContain('9876543210');
    expect(columns.searchText).not.toMatch(/hr|abc|\d/);
    expect(columns).toMatchObject({ hasCall: true, hasEmail: true });
  });

  it('knows how people can make contact, typed or in the contact fields', () => {
    expect(derive(requirement()).columns).toMatchObject({ hasCall: true, hasWhatsapp: false });
    expect(
      derive(social({ button: { text: 'Chat', url: 'https://wa.me/919876543210' } })).columns
    ).toMatchObject({ hasCall: false, hasWhatsapp: true, hasApplyLink: true });
    expect(derive(social({ body: '<p>Email hr@abc.in</p>' })).columns.hasEmail).toBe(true);
  });

  it('never puts a contact detail in the public filters: their choices are on the page', () => {
    const {
      columns,
      requirement: part,
      roles,
    } = derive(
      requirement(
        {
          labels: ['Urgent', 'Call 98765 43210', '98765 43210'],
          place: 'Noida (98765 43210)',
          publisher: { name: 'Ravi Kumar, 98765 43210', kind: 'PERSON' },
        },
        {
          industry: 'Food - hr@abc.in',
          agencyName: 'XYZ Staffing 98765 43210',
          roles: [role({ title: 'Telecaller [98765 43210]', places: ['Indore / 98765 43210'] })],
        }
      )
    );
    expect(columns).toMatchObject({
      labels: ['Urgent', 'Call'],
      publisherName: 'Ravi Kumar',
      places: ['Noida', 'Indore', 'Uttar Pradesh', 'Madhya Pradesh'],
    });
    expect(part).toMatchObject({ industry: 'Food', agencyName: 'XYZ Staffing' });
    expect(roles[0]).toMatchObject({
      title: 'Telecaller',
      titleKey: 'telecaller',
      places: ['Indore', 'Madhya Pradesh'],
    });
    const { searchText: _s, staffSearchText: _all, headline: _h, ...filters } = columns;
    expect(JSON.stringify([filters, part, roles])).not.toMatch(/98765|43210|abc\.in/);
    // Null is the default publisher, so a name that's only a number isn't that
    const numbered = social({ publisher: { name: '98765 43210', kind: 'PERSON' } });
    expect(derive(numbered).columns.publisherName).toBe('[contact hidden]');
    // Without one, they're exactly as typed
    const plain = derive(requirement({ labels: ['Sales & Marketing (B2B)'] }));
    expect(plain.columns.labels).toEqual(['Sales & Marketing (B2B)']);
  });

  it('lists cities by their usual names, then their states', () => {
    const { columns, roles } = derive(
      requirement({}, { roles: [role({ places: ['Bangalore', 'Noida'] })] })
    );
    expect(columns.places).toEqual(['Bengaluru', 'Noida', 'Karnataka', 'Uttar Pradesh']);
    expect(roles[0].places).toEqual(['Bengaluru', 'Karnataka', 'Noida', 'Uttar Pradesh']);
    expect(roles[0].titleKey).toBe('sales executive');
  });

  it('compares pay of any period as rupees a year', () => {
    const yearly = (over: object) => derive(requirement({}, { roles: [role(over)] })).roles[0];
    expect(yearly({ payMin: 20000, payMax: null, payPeriod: 'MONTH' })).toMatchObject({
      payYearMin: 240000,
      payYearMax: 240000,
    });
    expect(yearly({ payHidden: true })).toMatchObject({ payYearMin: null, payMin: null });
    expect(yearly({ currency: 'USD' }).payYearMax).toBeNull();
  });
});

describe('a post’s history', () => {
  it('names what changed, and whether visitors can see it', () => {
    const before = requirement();
    expect(changedParts(before, requirement({ notes: 'Called them' }))).toEqual(['notes']);
    expect(visiblyChanged(['notes', 'source', 'pin'])).toBe(false);
    expect(visiblyChanged(['notes', 'roles'])).toBe(true);
    expect(changedParts(before, requirement({ labels: ['Urgent'] }))).toEqual(['labels']);
  });

  it('removes contact details from every part of a post', () => {
    const post = requirement(
      {
        body: '<p>Call <strong>98765 43210</strong> or write to hr@<strong>abc</strong>foods.in</p>',
        notes: 'Ravi: 98765 43210',
        button: { text: 'Chat', url: 'https://wa.me/919876543210' },
      },
      { walkIn: { on: true, venue: 'Sector 62, ask for 98765 43210' } }
    );
    const cleaned = withoutContacts(post, null);
    expect(JSON.stringify(cleaned)).not.toMatch(/98765|43210|hr@|foods\.in/);
    expect(cleaned.contacts).toEqual([]);
    expect(cleaned.body).toContain('(removed)');
    expect(cleaned.body).not.toContain('data-contact-hidden');
    expect(cleaned.button?.text).toBe('Chat');
  });

  it('removes one typed in a contact’s name, job title or best time too', () => {
    const post = requirement({
      contacts: [
        {
          name: 'Ravi (98111 22333)',
          title: 'HR, hr@abc.in',
          email: 'ravi@abc.in',
          bestTime: 'After 6 PM on 98111 22333',
        },
      ],
    });
    const typed = { kind: 'PHONE' as const, value: '+919811122333' };
    expect(contactValuesOf(post)).toContainEqual(typed);
    expect(derive(post).columns.staffSearchText).toContain('9811122333');
    // Only that number was asked about, so the contact's own email stays
    const cleaned = withoutContacts(post, new Set([contactHash(typed)]));
    expect(cleaned.contacts).toEqual([
      expect.objectContaining({
        name: 'Ravi ((removed))',
        email: 'ravi@abc.in',
        bestTime: 'After 6 PM on (removed)',
      }),
    ]);
    expect(JSON.stringify(cleaned)).not.toMatch(/98111|22333/);
  });
});

describe('settings', () => {
  it('starts with the locked decisions, and the page off', () => {
    expect(settingsSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.page.on).toBe(false);
    expect(DEFAULT_SETTINGS.endDates).toEqual({ openDays: 30, autoArchive: true, archiveDays: 15 });
    expect(DEFAULT_SETTINGS.reactions).toMatchObject({
      showUseful: true,
      showNotUseful: false,
      showShares: true,
    });
    expect(DEFAULT_SETTINGS.trash.days).toBe(30);
    expect(DEFAULT_SETTINGS.seo).toEqual({ list: 'REQUIREMENTS_AND_LONG', minWords: 50 });
    expect(DEFAULT_SETTINGS.safety).toMatchObject({
      oneTapContact: true,
      contactConsent: true,
      hideAfterReports: 0,
    });
    expect(DEFAULT_SETTINGS.storage.deleteUnused).toBe(false);
  });

  it('uses the default for one that’s missing or wrong, and keeps the rest', () => {
    const settings = parseSettings({
      page: { on: true, heading: '', seoTitle: 'Our feed' },
      feed: { pageSize: 37, cardEvery: 8 },
      trash: 'soon',
      unknown: { x: 1 },
    });
    expect(settings.page.on).toBe(true);
    expect(settings.page.heading).toBe(DEFAULT_SETTINGS.page.heading);
    expect(settings.page.seoTitle).toBe('Our feed');
    expect(settings.feed).toMatchObject({ pageSize: 20, cardEvery: 8 });
    expect(settings.trash).toEqual(DEFAULT_SETTINGS.trash);
    expect(settings).not.toHaveProperty('unknown');
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('takes posting hours that only work together', () => {
    const late = parseSettings({ scheduling: { from: '21:00', to: '23:00' } });
    expect(late.scheduling).toMatchObject({ from: '21:00', to: '23:00' });
    const backwards = parseSettings({ scheduling: { from: '22:00', to: '08:00' } });
    expect(backwards.scheduling.from < backwards.scheduling.to).toBe(true);
  });
});

describe('days in India', () => {
  it('start and end at midnight in India, whatever the server’s time zone', () => {
    expect(startOfIndiaDay('2026-12-01').toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(endOfIndiaDay('2026-12-01').toISOString()).toBe('2026-12-01T18:29:59.999Z');
    expect(indiaDay(new Date('2026-11-30T18:29:59Z'))).toBe('2026-11-30');
    expect(indiaDay(new Date('2026-11-30T18:30:00Z'))).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});
