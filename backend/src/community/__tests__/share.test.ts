/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A post away from the feed (PLAN.md 5.11, 6.2): the text to paste into
 * WhatsApp, and what its pictures show. Neither ever has a contact detail.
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
jest.mock('../../services/storage.service', () => ({ getFileUrl: (key: string) => key }));
jest.mock('../../services/cache-tags', () => ({ COMMUNITY_SETTINGS_TAG: 'community-settings' }));
jest.mock('../../services/moderation.service', () => ({
  moderationService: { screenContent: () => ({ flaggedTerms: [] }) },
}));
jest.mock('../../utils/shared-browser', () => ({ withTab: jest.fn() }));

import type { CommunityContent } from '../content';
import { publicPost } from '../public-view';
import { DEFAULT_SETTINGS } from '../settings';
import { designOf, storedImages } from '../share-images';
import { walkInText, whatsappText } from '../share-text';
import { maskContent } from '../texts';
import { requirement, role, social, uuid } from './fixtures';

const now = new Date('2026-12-01T10:00:00+05:30');
const URL = 'https://hireadda.in/community/sales-abc123';

/** A post as it's shared: its contact details are always hidden, whatever Settings says */
const shared = (content: CommunityContent) =>
  publicPost(
    maskContent(content),
    {
      id: uuid(1),
      number: 1042,
      slug: 'sales-abc123',
      publishedAt: now,
      feedAt: now,
      repostedAt: null,
      editedAt: null,
      endsAt: null,
      closedAt: null,
      pinnedAt: null,
    },
    {
      settings: {
        ...DEFAULT_SETTINGS,
        safety: { ...DEFAULT_SETTINGS.safety, oneTapContact: false },
      },
      media: new Map(),
      endedPolls: new Set(),
      now,
    }
  );

describe('the text to paste', () => {
  it('has the facts on their own lines, then the link', () => {
    const lines = whatsappText(
      shared(
        requirement(
          { hashtags: ['NoidaJobs'] },
          {
            walkIn: {
              on: true,
              from: '2026-12-05',
              to: '2026-12-06',
              timeFrom: '10:00',
              timeTo: '16:30',
              venue: 'Noida',
            },
          }
        )
      ),
      URL
    ).split('\n');
    expect(lines[0]).toMatch(/^\*.*Sales Executive.*\*$/);
    expect(lines).toContain('🏢 ABC Foods');
    expect(lines).toContain('📍 Noida');
    expect(lines).toContain('👥 5 openings');
    expect(lines).toContain('📅 Walk-in: Sat, 5 Dec to Sun, 6 Dec, 10 AM to 4:30 PM');
    expect(lines).toContain(URL);
    expect(lines[lines.length - 1]).toBe('#NoidaJobs');
  });

  it('never has a number, email or chat link, and says where they are', () => {
    const post = shared(
      requirement({
        headline: 'Sales jobs, call 98765 43210 now',
        contacts: [{ name: 'Ravi', phone: '98765 43210', email: 'hr@example.com' }],
      })
    );
    const text = whatsappText(post, URL);
    expect(text).not.toMatch(/98765|hr@example|Ravi/);
    expect(text).toContain('(in the post)');
    expect(text).toContain('Details and contact (no sign-up needed):');
    const design = JSON.stringify(designOf(post));
    expect(design).not.toMatch(/98765|hr@example|contact hidden/);
  });

  it('has no formatting that would break its bold headline', () => {
    const post = shared(requirement({ headline: '*Urgent* _sales_ ~job~' }));
    expect(whatsappText(post, URL).split('\n')[0]).toBe('*Urgent sales job*');
  });

  it('names several roles, and how many more there are', () => {
    const roles = Array.from({ length: 12 }, (_, i) => role({ title: `Role ${i + 1}` }));
    const text = whatsappText(shared(requirement({}, { roles })), URL);
    expect(text).toContain('▪️ Role 1 (5 openings, Noida)');
    expect(text).toContain('▪️ and 2 more');
    expect(text).not.toContain('Role 11');
  });

  it('reads walk-in days and times however many there are', () => {
    const at = (over: object) =>
      walkInText({ from: null, to: null, timeFrom: '', timeTo: '', ...over } as any);
    expect(at({ from: '2026-12-05' })).toBe('Sat, 5 Dec');
    expect(at({ from: '2026-12-05', to: '2026-12-05', timeFrom: '10:00' })).toBe(
      'Sat, 5 Dec, from 10 AM'
    );
    expect(at({ to: '2026-12-05' })).toBe('until Sat, 5 Dec');
    expect(at({ from: '2026-12-05', timeTo: '13:05' })).toBe('Sat, 5 Dec, until 1:05 PM');
    expect(at({})).toBe('');
  });
});

describe('the pictures', () => {
  it('show a requirement’s facts, and its company once', () => {
    const design = designOf(shared(requirement()));
    expect(design).toMatchObject({ kind: 'details', number: 1042, background: null });
    expect(design.facts.map((fact) => fact.icon)).toEqual([
      'pay',
      'experience',
      'place',
      'openings',
    ]);
    const twice = `${design.title} ${design.company}`.match(/ABC Foods/g) ?? [];
    expect(twice).toHaveLength(1);
  });

  it('show a social post’s words when it has no photo', () => {
    expect(designOf(shared(social({ headline: 'Walk-in tips' })))).toMatchObject({
      kind: 'words',
      title: 'Walk-in tips',
      photo: null,
    });
  });

  it('are only used once both have been made', () => {
    expect(storedImages({ wide: 'a', square: 'b', hash: 'c' })).not.toBeNull();
    for (const half of [null, {}, { wide: 'a', hash: 'c' }, 'a']) {
      expect(storedImages(half as any)).toBeNull();
    }
  });
});
