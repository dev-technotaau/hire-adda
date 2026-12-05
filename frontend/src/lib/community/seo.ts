import type { Metadata } from 'next';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import {
  articleSchema,
  breadcrumbSchema,
  collectionPageSchema,
  faqPageSchema,
  graph,
  itemListSchema,
  videoObjectSchema,
  webPageSchema,
} from '@/lib/json-ld';
import type { FeedPage, PostPage } from './api';
import { isPlain, type FeedState } from './feed-state';
import { factsLine, postPath } from './format';
import type { CommunityPageSettings, CommunityPost, PostMedia } from './types';

/**
 * What search engines and link previews read (docs/community-feed/PLAN.md
 * 9). It only ever says what the page shows, and link previews never have
 * contact details.
 *
 * Posts are Articles. They aren't JobPosting: they're passed on from other
 * sources, and nobody has confirmed them with the employer. Nor are they
 * forum or social media posts, which Google keeps for what users write.
 */

type Page = NonNullable<CommunityPageSettings['page']>;

const NAME = 'Community Feed';
const PATH = '/community';
const SPEAKABLE = ['h1', '.hero-subtitle', '[data-speakable]'];

const cut = (text: string, most: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= most) return flat;
  const short = flat.slice(0, most - 1);
  const space = short.lastIndexOf(' ');
  return `${(space > most * 0.6 ? short.slice(0, space) : short).trimEnd()}…`;
};

// ── The feed ──────────────────────────────────────────────────────────

/** While it's off, it isn't listed (D17) */
export const offMetadata = (url = PATH): Metadata =>
  buildMetadata({
    title: NAME,
    description: 'The Community Feed isn’t open at the moment.',
    url,
    noindex: true,
  });

const pageHref = (page: number): string => (page > 1 ? `${PATH}?page=${page}` : PATH);

/** The pages before and after one, when nothing is searched for or filtered */
export function pageLinks(
  state: FeedState,
  feed: Pick<FeedPage, 'page' | 'pages'>,
): { prev?: string; next?: string } {
  if (!isPlain(state) || state.sort) return {};
  return {
    prev: feed.page > 1 ? pageHref(feed.page - 1) : undefined,
    next: feed.page < feed.pages ? pageHref(feed.page + 1) : undefined,
  };
}

/**
 * The address search engines credit for a page of the feed (5 Dec 2026, as on
 * /jobs): each page of its own list is a page of its own, with its own posts;
 * a search, a filter or another order is a view of the feed. Every page
 * credited the first until then.
 */
export function feedPageUrl(state: FeedState, feed: Pick<FeedPage, 'page'>): string {
  return isPlain(state) && !state.sort ? pageHref(feed.page) : PATH;
}

/** The feed's metadata: its own address for each page of its own list (feedPageUrl). */
export function feedMetadata(
  page: Page,
  state: FeedState,
  feed: Pick<FeedPage, 'page' | 'pages'>,
): Metadata {
  return buildMetadata({
    title: feed.page > 1 ? `${page.seoTitle} (page ${feed.page} of ${feed.pages})` : page.seoTitle,
    description: page.seoDescription,
    url: feedPageUrl(state, feed),
    keywords: [
      'hiring requirements',
      'walk-in interviews',
      'urgent hiring',
      'jobs for freshers',
      'direct recruiter contact',
      'hire adda community',
    ],
    pagination: pageLinks(state, feed),
  });
}

const postUrl = (post: CommunityPost): string => (post.slug ? postPath(post.slug) : PATH);

export function feedJsonLd(
  page: Page,
  feed: FeedPage,
  faqs: ReadonlyArray<{ question: string; answer: string }>,
  /** The page's own address (feedPageUrl): the feed's for its first page and its views */
  url: string = PATH,
) {
  const about = {
    url,
    name: page.seoTitle,
    description: page.seoDescription,
    speakableCssSelectors: SPEAKABLE,
  };
  const shown = [...feed.pinned, ...feed.posts].slice(0, 10);
  return graph(
    collectionPageSchema({ ...about, numberOfItems: feed.total }),
    webPageSchema(about),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: NAME, url: PATH },
    ]),
    itemListSchema({
      url,
      name: NAME,
      items: shown.map((post) => ({ url: postUrl(post), name: post.title })),
      numberOfItems: feed.total,
    }),
    // Its questions once, on the feed's own page, not again on each later page
    ...(url === PATH ? [faqPageSchema(faqs)] : []),
  );
}

// ── One post ──────────────────────────────────────────────────────────

/** The largest copy of a photo */
const largest = (media: PostMedia): string =>
  [...media.sizes].sort((a, b) => b.width - a.width)[0]?.url ?? media.url;

const photosOf = (post: CommunityPost): PostMedia[] => post.media.filter((m) => m.kind === 'IMAGE');

/** The main facts, then the start of the text, without contact details */
export function postDescription({ post, about }: Pick<PostPage, 'post' | 'about'>): string {
  const { requirement } = post;
  const facts = [
    requirement?.company ?? '',
    factsLine(post, 5),
    requirement?.walkIn && !requirement.walkIn.over ? 'Walk-in' : '',
  ].filter(Boolean);
  const text = [facts.join(' · '), about.text === about.title ? '' : about.text]
    .filter(Boolean)
    .join('. ');
  return cut(
    text || `${about.title}. See this post on Hire Adda’s ${NAME}, with no sign-up needed.`,
    160,
  );
}

/**
 * The picture a link preview shows: the post's first photo, or else one
 * made from its details.
 */
function previewPicture({ post, about, picture }: PostPage) {
  const [photo] = photosOf(post);
  if (photo) {
    const url = largest(photo);
    return photo.width && photo.height
      ? [{ url, width: photo.width, height: photo.height, alt: photo.alt || about.title }]
      : url;
  }
  return picture ? [{ url: picture, width: 1200, height: 630, alt: about.title }] : undefined;
}

export function postMetadata(page: PostPage): Metadata {
  const { post, about, listed } = page;
  return buildMetadata({
    title: cut(about.title, 90),
    description: postDescription(page),
    url: postUrl(post),
    image: previewPicture(page),
    type: 'article',
    author: post.publisher.name,
    section: NAME,
    tags: post.hashtags,
    datePublished: post.publishedAt ?? undefined,
    dateModified: post.editedAt ?? post.publishedAt ?? undefined,
    noindex: !listed,
  });
}

/** A video's data, when there's everything Google needs for it (a picture, above all) */
function videos({ post, about, videoPicture }: PostPage) {
  const uploadDate = post.publishedAt;
  if (!uploadDate) return [];
  const description = about.text || about.title;
  const found = post.media.flatMap((m) =>
    m.kind === 'VIDEO' && m.cover
      ? [
          videoObjectSchema({
            name: m.caption || m.alt || post.title,
            description,
            thumbnailUrl: m.cover.url,
            uploadDate,
            contentUrl: m.url,
            ...(m.durationMs
              ? { duration: `PT${Math.max(1, Math.round(m.durationMs / 1000))}S` }
              : {}),
          }),
        ]
      : [],
  );
  if (post.video?.kind === 'youtube') {
    const { id } = post.video;
    found.push(
      videoObjectSchema({
        name: post.title,
        description,
        thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        uploadDate,
        contentUrl: `https://www.youtube.com/watch?v=${id}`,
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
      }),
    );
  }
  // Vimeo's picture is asked of Vimeo (4 Dec 2026): without it, nothing to say
  if (post.video?.kind === 'vimeo' && videoPicture) {
    const { id, hash } = post.video;
    found.push(
      videoObjectSchema({
        name: post.title,
        description,
        thumbnailUrl: videoPicture,
        uploadDate,
        contentUrl: `https://vimeo.com/${id}${hash ? `/${hash}` : ''}`,
        embedUrl: `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ''}`,
      }),
    );
  }
  return found;
}

export function postJsonLd(page: PostPage) {
  const { post, about } = page;
  const url = postUrl(post);
  const published = post.publishedAt ?? undefined;
  const modified = post.editedAt ?? published;
  const description = postDescription(page);
  const photos = photosOf(post).map(largest);
  const pictures = photos.length > 0 ? photos : page.picture ? [page.picture] : undefined;
  const article = published
    ? {
        ...articleSchema({
          url,
          headline: cut(post.title, 110),
          description,
          image: pictures,
          datePublished: published,
          dateModified: modified,
          authorName: post.publisher.name,
          keywords: post.hashtags.length > 0 ? post.hashtags : undefined,
          articleSection: NAME,
        }),
        author: {
          '@type': post.publisher.kind === 'PERSON' ? 'Person' : 'Organization',
          name: post.publisher.name,
        },
      }
    : null;
  return graph(
    ...(article ? [article] : []),
    webPageSchema({
      url,
      name: about.title,
      description,
      datePublished: published,
      dateModified: modified,
      ...(pictures ? { primaryImage: pictures[0] } : {}),
      speakableCssSelectors: SPEAKABLE,
    }),
    breadcrumbSchema([
      { name: 'Home', url: '/' },
      { name: NAME, url: PATH },
      { name: post.title, url },
    ]),
    ...videos(page),
  );
}
