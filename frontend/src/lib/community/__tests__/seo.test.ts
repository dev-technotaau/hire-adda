/**
 * What search engines and link previews read (docs/community-feed/PLAN.md
 * D8, D17, 5.11, 9): the right page for each address, nothing the page
 * doesn't show, and never a contact detail in a preview.
 */
import type { FeedPage, PostPage } from '../api';
import { communityFaqs } from '../faqs';
import { readFeed } from '../feed-state';
import {
  feedJsonLd,
  feedMetadata,
  offMetadata,
  pageLinks,
  postDescription,
  postJsonLd,
  postMetadata,
} from '../seo';
import type { CommunityPageSettings, CommunityPost } from '../types';

const settings = {
  seoTitle: 'Community Feed: new jobs',
  seoDescription: 'New hiring requirements and walk-ins.',
  openDays: 30,
  archiveDays: 15,
} as NonNullable<CommunityPageSettings['page']>;

const post = (over: object = {}): CommunityPost =>
  ({
    id: 'p1',
    slug: 'sales-executive-ab12',
    type: 'REQUIREMENT',
    title: 'Sales Executive in Noida',
    publisher: { name: 'Hire Adda', kind: 'COMPANY' },
    hashtags: ['NoidaJobs'],
    media: [],
    video: null,
    requirement: null,
    publishedAt: '2026-12-01T10:00:00.000Z',
    editedAt: null,
    ...over,
  }) as unknown as CommunityPost;

const page = (over: Partial<PostPage> = {}, postOver: object = {}): PostPage => ({
  post: post(postOver),
  about: { title: 'Sales Executive in Noida', text: 'Field sales, with a bike.' },
  listed: true,
  picture: 'https://assets.hireadda.in/community/wide.jpg',
  ...over,
});

const feed = (over: Partial<FeedPage> = {}): FeedPage => ({
  pinned: [post({ slug: 'pinned', title: 'Pinned' })],
  posts: Array.from({ length: 15 }, (_, i) => post({ slug: `post-${i}`, title: `Post ${i}` })),
  total: 148,
  page: 1,
  pages: 8,
  size: 20,
  asOf: '2026-12-01T10:00:00.000Z',
  ...over,
});

const state = (query = '') => readFeed(new URLSearchParams(query));
/* eslint-disable @typescript-eslint/no-explicit-any */
const nodes = (data: any): any[] => data['@graph'];
const types = (data: any): string[] => nodes(data).map((node) => node['@type']);
const node = (data: any, type: string): any => nodes(data).find((n) => n['@type'] === type);
/* eslint-enable @typescript-eslint/no-explicit-any */

describe('the feed page', () => {
  it('credits each page of its own list to itself, and a search, filter or order to the feed', () => {
    for (const [query, at, canonical] of [
      ['', 1, '/community'],
      ['page=2', 2, '/community?page=2'],
      ['place=Noida&q=sales', 1, '/community'],
      ['place=Noida&page=3', 3, '/community'],
      ['sort=useful&page=2', 2, '/community'],
    ] as const) {
      const meta = feedMetadata(settings, state(query), { page: at, pages: 8 });
      expect(meta.alternates?.canonical).toBe(canonical);
      expect(meta.robots ?? null).not.toMatchObject({ index: false });
    }
    expect(feedMetadata(settings, state('page=2'), { page: 2, pages: 8 }).title).toBe(
      'Community Feed: new jobs (page 2 of 8)',
    );
  });

  it('names the pages before and after it, but not for a search or filters', () => {
    expect(pageLinks(state(), { page: 1, pages: 8 })).toEqual({ next: '/community?page=2' });
    expect(pageLinks(state('page=2'), { page: 2, pages: 8 })).toEqual({
      prev: '/community',
      next: '/community?page=3',
    });
    expect(pageLinks(state('page=8'), { page: 8, pages: 8 })).toEqual({
      prev: '/community?page=7',
    });
    expect(pageLinks(state('place=Noida'), { page: 1, pages: 8 })).toEqual({});
  });

  it('isn’t listed while it’s off', () => {
    expect(offMetadata().robots).toMatchObject({ index: false });
    expect(offMetadata('/community/x').alternates?.canonical).toBe('/community/x');
  });

  it('has the posts and questions it shows, and nothing it doesn’t', () => {
    const faqs = communityFaqs(settings);
    const data = feedJsonLd(settings, feed(), faqs);
    expect(types(data)).toEqual([
      'CollectionPage',
      'WebPage',
      'BreadcrumbList',
      'ItemList',
      'FAQPage',
    ]);
    const items = node(data, 'ItemList').itemListElement;
    expect(items).toHaveLength(10);
    expect(items[0]).toMatchObject({ position: 1, name: 'Pinned' });
    expect(items[0].url).toMatch(/\/community\/pinned$/);
    expect(node(data, 'FAQPage').mainEntity.map((q: { name: string }) => q.name)).toEqual(
      faqs.map((faq) => faq.question),
    );
  });
});

describe('a post’s page', () => {
  it('is listed only when it should be (D8)', () => {
    expect(postMetadata(page()).robots ?? null).not.toMatchObject({ index: false });
    expect(postMetadata(page({ listed: false })).robots).toMatchObject({ index: false });
  });

  it('has its own address, dates and author', () => {
    const meta = postMetadata(page({}, { editedAt: '2026-12-02T09:00:00.000Z' }));
    expect(meta.alternates?.canonical).toBe('/community/sales-executive-ab12');
    expect(meta.openGraph).toMatchObject({
      type: 'article',
      publishedTime: '2026-12-01T10:00:00.000Z',
      modifiedTime: '2026-12-02T09:00:00.000Z',
    });
  });

  it('is an article by its publisher, never a job, forum or social media post', () => {
    const company = postJsonLd(page());
    expect(types(company)).toEqual(['Article', 'WebPage', 'BreadcrumbList']);
    expect(node(company, 'Article').author).toEqual({
      '@type': 'Organization',
      name: 'Hire Adda',
    });
    const person = postJsonLd(page({}, { publisher: { name: 'Priya Sharma', kind: 'PERSON' } }));
    expect(node(person, 'Article').author['@type']).toBe('Person');
    expect(JSON.stringify([company, person])).not.toMatch(
      /JobPosting|DiscussionForumPosting|SocialMediaPosting/,
    );
    // The staff's early look, at a post that isn't out yet
    expect(types(postJsonLd(page({}, { publishedAt: null })))).not.toContain('Article');
  });

  it('shows its first photo in link previews, or else a picture of its details', () => {
    const photo = {
      id: 'm1',
      kind: 'IMAGE',
      url: 'https://assets.hireadda.in/community/photo.webp',
      sizes: [
        { width: 480, url: 'https://assets.hireadda.in/community/small.webp' },
        { width: 1600, url: 'https://assets.hireadda.in/community/large.webp' },
      ],
      width: 1600,
      height: 2000,
      alt: 'A hiring poster',
    };
    const image = (given: PostPage) =>
      (postMetadata(given).openGraph as { images: Array<{ url: string }> }).images[0];
    expect(image(page({}, { media: [photo] }))).toMatchObject({
      url: 'https://assets.hireadda.in/community/large.webp',
      alt: 'A hiring poster',
    });
    expect(image(page())).toMatchObject({
      url: 'https://assets.hireadda.in/community/wide.jpg',
      width: 1200,
    });
  });

  it('describes videos that can be, with a picture', () => {
    const video = { id: 'v1', kind: 'VIDEO', url: 'https://assets.hireadda.in/v.mp4', sizes: [] };
    const cover = { url: 'https://assets.hireadda.in/cover.webp' };
    const count = (given: PostPage) =>
      types(postJsonLd(given)).filter((type) => type === 'VideoObject').length;
    expect(count(page({}, { media: [{ ...video, cover }] }))).toBe(1);
    expect(count(page({}, { media: [{ ...video, cover: null }] }))).toBe(0);
    expect(count(page({}, { video: { kind: 'youtube', id: 'dQw4w9WgXcQ' } }))).toBe(1);
    // A Vimeo link only once Vimeo has given its picture (4 Dec 2026)
    const vimeo = { video: { kind: 'vimeo', id: '76979871', hash: null, start: null } };
    expect(count(page({}, vimeo))).toBe(0);
    const withPicture = page(
      { videoPicture: 'https://i.vimeocdn.com/video/452001751-d_1280' },
      vimeo,
    );
    expect(count(withPicture)).toBe(1);
    expect(JSON.stringify(postJsonLd(withPicture))).toContain(
      '"embedUrl":"https://player.vimeo.com/video/76979871"',
    );
  });

  it('never has contact details in its preview, even when the post shows them', () => {
    // With one-tap contact off, the post has them. `about` never does
    const shown = page(
      {
        about: { title: 'Sales jobs, call [contact hidden]', text: 'Or [contact hidden]' },
      },
      {
        title: 'Sales jobs, call 98765 43210',
        excerpt: 'Or hr@abc.in',
        contacts: [{ name: 'Ravi', phone: '+919876543210', email: 'hr@abc.in' }],
      },
    );
    expect(JSON.stringify(postMetadata(shown))).not.toMatch(/98765|hr@abc/);
    expect(postDescription(shown)).not.toMatch(/98765|hr@abc/);
  });

  it('keeps its title and description short, without cutting a word', () => {
    const long = page({
      about: { title: 'Word '.repeat(60).trim(), text: 'Detail '.repeat(80).trim() },
    });
    const meta = postMetadata(long);
    expect(String(meta.title).length).toBeLessThanOrEqual(90);
    expect(String(meta.title)).toMatch(/Word…$/);
    expect(postDescription(long).length).toBeLessThanOrEqual(160);
    expect(postDescription(long)).toMatch(/Detail…$/);
  });
});
