import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { readContent } from './content';
import {
  allOf,
  conditionsOf,
  EXPERIENCE_YEARS,
  experienceFits,
  FILTER_KEYS,
  isUnfiltered,
  nameOf,
  ORDER,
  payFits,
  PAY_STEPS,
  postedSince,
  sortFor,
  walkInFits,
  type FeedQuery,
  type FilterKey,
} from './feed-filters';
import { listedBySearch, newestPosts } from './fresh';
import { addDays, indiaDay, startOfIndiaDay } from './india-time';
import { videoLink } from './links';
import { remember } from './memo';
import { isState } from './places';
import { publicPost, publicPosts, VIEW_COLUMNS, viewContext, type PublicPost } from './public-view';
import { getSettings, type CommunitySettings } from './settings';
import { shareImageUrls } from './share-images';
import { shareWords } from './share-text';
import { maskContent } from './texts';
import { noSuchPost, openAt, VISIBLE, visibleWhere } from './visible';
import { vimeoThumbnail } from '../utils/vimeo-thumbnail';

/**
 * What the public feed reads (docs/community-feed/PLAN.md 5.3, 5.8 to 5.11).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A list first finds its posts' ids, then loads those posts. Only the ids
 * are kept for a while (memo.ts): every post is read again and checked, so
 * one that has just been archived or hidden can't be in an answer, whatever
 * was kept.
 *
 * Counts, reactions and votes aren't in here: they're loaded apart
 * (live.ts), so one person's never reach someone else's page.
 */

const LIST_SECONDS = 60;
const FACET_SECONDS = 60;
/** The feed's numbers and the Popular now card */
const SUMMARY_SECONDS = 300;

const FROM = Prisma.sql`FROM "CommunityPost" p
  LEFT JOIN "CommunityRequirement" q ON q."postId" = p."id"`;

/** Posts visitors can see now, in this order. One that has just gone is left out. */
async function loadPosts(ids: string[], settings: CommunitySettings): Promise<PublicPost[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.communityPost.findMany({
    where: { id: { in: ids }, ...visibleWhere },
    select: VIEW_COLUMNS,
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return publicPosts(
    ids.flatMap((id) => byId.get(id) ?? []),
    settings
  );
}

// ── The feed ──────────────────────────────────────────────────────────

export interface FeedPage {
  /** At the top of the first page, when nothing is searched for or filtered */
  pinned: PublicPost[];
  posts: PublicPost[];
  total: number;
  page: number;
  pages: number;
  size: number;
  /** When the pages were counted from: the next ones ask for the same */
  asOf: string;
}

interface Ids {
  pinned: string[];
  posts: string[];
  total: number;
  page: number;
  pages: number;
  asOf: string;
}

async function findIds(
  f: FeedQuery,
  opts: { sort: keyof typeof ORDER; size: number; asOf: Date; now: Date }
): Promise<Ids> {
  const { sort, size, asOf, now } = opts;
  const plain = isUnfiltered(f);
  const pinned = plain
    ? await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT p."id" ${FROM}
        WHERE ${VISIBLE} AND p."pinnedAt" IS NOT NULL AND ${openAt(now)}
        ORDER BY p."pinnedAt" DESC
        LIMIT 3`
    : [];
  const parts = [conditionsOf(f, now).posts()];
  // Newer posts would move the ones someone is paging through
  if (sort === 'newest') parts.push(Prisma.sql`p."feedAt" <= ${asOf}`);
  // Pinned posts are at the top instead of in their place
  if (pinned.length > 0) {
    parts.push(Prisma.sql`p."id" <> ALL(${pinned.map((p) => p.id)}::text[])`);
  }
  const where = allOf(parts);

  const [{ count }] = await prisma.$queryRaw<Array<{ count: number }>>`
    SELECT COUNT(*)::int AS "count" ${FROM} WHERE ${where}`;
  const pages = Math.max(1, Math.ceil(count / size));
  const page = Math.min(f.page, pages);
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT p."id" ${FROM} WHERE ${where}
    ORDER BY ${ORDER[sort]}
    LIMIT ${size} OFFSET ${(page - 1) * size}`;
  return {
    pinned: page === 1 ? pinned.map((p) => p.id) : [],
    posts: rows.map((r) => r.id),
    total: count + pinned.length,
    page,
    pages,
    asOf: asOf.toISOString(),
  };
}

/** What decides which posts match */
const MATCH_KEYS = ['q', ...FILTER_KEYS] as const;

/** One page of the feed. Past the last page, the last one. */
export async function feedPage(f: FeedQuery, now: Date = new Date()): Promise<FeedPage> {
  const settings = await getSettings();
  const sort = sortFor(f, settings);
  const size = f.size ?? settings.feed.pageSize;
  // A time that hasn't come yet (a wrong clock) is now
  const asOf = sort === 'newest' && f.asOf && f.asOf < now ? f.asOf : null;
  const name = `list|${sort}|${size}|${f.page}|${asOf?.getTime() ?? ''}|${nameOf(f, MATCH_KEYS)}`;
  const found = await remember(name, LIST_SECONDS, () =>
    findIds(f, { sort, size, asOf: asOf ?? now, now })
  );
  const [pinned, posts] = await Promise.all([
    loadPosts(found.pinned, settings),
    loadPosts(found.posts, settings),
  ]);
  return {
    pinned,
    posts,
    total: found.total,
    page: found.page,
    pages: found.pages,
    size,
    asOf: found.asOf,
  };
}

/** How many posts have come since the newest one a page has, and the newest now */
export async function newSince(since: number): Promise<{ count: number; newest: number }> {
  const newest = await newestPosts();
  return {
    count: newest.filter((p) => p.at > since).length,
    newest: newest[0]?.at ?? 0,
  };
}

// ── Filters ───────────────────────────────────────────────────────────

export interface FacetValue {
  value: string;
  label: string;
  count: number;
}

export type FeedFacets = Record<FilterKey, FacetValue[]>;

interface FacetRow {
  facet: FilterKey;
  value: string;
  label: string | null;
  count: number;
}

const POSTED: Array<[value: 'today' | '3' | '7' | '30', label: string]> = [
  ['today', 'Today'],
  ['3', 'Last 3 days'],
  ['7', 'Last 7 days'],
  ['30', 'Last 30 days'],
];
const WALK_IN: Array<[value: 'any' | 'week' | 'today', label: string]> = [
  ['today', 'Today'],
  ['week', 'In the next 7 days'],
  ['any', 'Any walk-in'],
];
const CONTACT: Array<[value: string, label: string]> = [
  ['call', 'Call'],
  ['whatsapp', 'WhatsApp'],
  ['email', 'Email'],
  ['apply', 'Apply link'],
];

/** "₹15,000+ a month", "₹5 LPA+" */
const payLabel = (year: number): string =>
  year < 500_000 ? `₹${(year / 12).toLocaleString('en-IN')}+ a month` : `₹${year / 100_000} LPA+`;

/** The filters with their own order, and what each choice is called */
const FIXED: Partial<Record<FilterKey, Array<[value: string, label: string]>>> = {
  type: [
    ['REQUIREMENT', 'Requirements'],
    ['SOCIAL', 'Other posts'],
  ],
  experience: [
    ['FRESHER', 'Freshers'],
    ...EXPERIENCE_YEARS.map((n): [string, string] => [
      String(n),
      `${n} ${n === 1 ? 'year' : 'years'}`,
    ]),
  ],
  pay: PAY_STEPS.map((n): [string, string] => [String(n), payLabel(n)]),
  walkIn: WALK_IN,
  contact: CONTACT,
  posted: POSTED,
  media: [['1', 'With photos or videos']],
  closed: [['1', 'Closed posts too']],
};

/**
 * Every filter's choices, with how many posts each would show: the ones that
 * match everything else that's chosen. So a filter's own choices don't
 * change each other's counts, and none of them leads to an empty page.
 */
async function countFacets(f: FeedQuery, now: Date): Promise<FacetRow[]> {
  const c = conditionsOf(f, now);
  // Only what's counted: not each post's text
  const columns = Prisma.sql`p."id", p."type", p."places", p."labels", p."hashtags",
    p."publisherName", p."hasMedia", p."hasCall", p."hasWhatsapp", p."hasEmail",
    p."hasApplyLink", p."feedAt", p."closedAt", p."endsAt",
    q."industry", q."walkIn", q."walkInFrom", q."walkInTo"`;
  /** The posts a filter's choices are counted in, as `p` */
  const posts = (key: FilterKey) =>
    c.has(key)
      ? Prisma.sql`(SELECT ${columns} ${FROM} WHERE ${c.posts(key)}) AS p`
      : Prisma.sql`matched AS p`;
  /** The same, with each of their roles that fits too, as `r` */
  const roles = (key: FilterKey) =>
    Prisma.sql`${posts(key)} JOIN "CommunityRequirementRole" r
      ON ${allOf([Prisma.sql`r."postId" = p."id"`, ...c.roles(key)])}`;
  // `walkInFits` reads the requirement as `q`: here it's part of the post
  const withQ = (key: FilterKey) =>
    Prisma.sql`${posts(key)} CROSS JOIN LATERAL
      (SELECT p."walkIn", p."walkInFrom", p."walkInTo") AS q`;

  const start = (key: FilterKey) => Prisma.sql`SELECT ${key}::text AS "facet"`;
  const counted = Prisma.sql`COUNT(DISTINCT p."id")::int AS "count"`;
  const most = (n: number) => Prisma.sql`ORDER BY "count" DESC, 2 LIMIT ${n}::int`;

  /** A column of the post itself */
  const ofPost = (key: FilterKey, value: Prisma.Sql) => Prisma.sql`
    (${start(key)}, ${value}::text AS "value", NULL::text AS "label", ${counted}
     FROM ${posts(key)} WHERE ${value} IS NOT NULL GROUP BY 2 ${most(60)})`;
  /** A column of its roles */
  const ofRole = (key: FilterKey, value: Prisma.Sql) => Prisma.sql`
    (${start(key)}, ${value}::text AS "value", NULL::text AS "label", ${counted}
     FROM ${roles(key)} WHERE ${value} IS NOT NULL GROUP BY 2 ${most(30)})`;
  /** Words in a list, any spelling of one counted together, under the usual one */
  const ofList = (key: FilterKey, from: Prisma.Sql, column: Prisma.Sql, n: number) => Prisma.sql`
    (${start(key)}, MODE() WITHIN GROUP (ORDER BY v) AS "value", NULL::text AS "label", ${counted}
     FROM ${from} CROSS JOIN LATERAL unnest(${column}) AS v
     GROUP BY lower(v) ${most(n)})`;
  /** Choices that can overlap, each with its own condition */
  const ofChoices = (
    key: FilterKey,
    from: Prisma.Sql,
    choices: Array<[value: string, fits: Prisma.Sql]>
  ) => Prisma.sql`
    (${start(key)}, v."value", NULL::text AS "label", ${counted}
     FROM ${from} CROSS JOIN LATERAL (VALUES ${Prisma.join(
       choices.map(([value, fits]) => Prisma.sql`(${value}::text, (${fits})::boolean)`)
     )}) AS v("value", "fits")
     WHERE v."fits" GROUP BY v."value")`;

  // The place is a role's own when anything else about the role is asked for
  const placeOfRole = c.roles('place').length > 0;

  const queries: Prisma.Sql[] = [
    ofPost('type', Prisma.sql`p."type"`),
    placeOfRole
      ? ofList('place', roles('place'), Prisma.sql`r."places"`, 150)
      : ofList('place', posts('place'), Prisma.sql`p."places"`, 150),
    Prisma.sql`
      (${start('role')}, r."titleKey" AS "value",
       MODE() WITHIN GROUP (ORDER BY r."title") AS "label", ${counted}
       FROM ${roles('role')} WHERE r."titleKey" <> '' GROUP BY 2 ${most(150)})`,
    Prisma.sql`
      (${start('industry')}, MODE() WITHIN GROUP (ORDER BY p."industry") AS "value",
       NULL::text AS "label", ${counted}
       FROM ${posts('industry')} WHERE p."industry" IS NOT NULL
       GROUP BY lower(p."industry") ${most(80)})`,
    ofChoices('experience', roles('experience'), [
      ['FRESHER', experienceFits('FRESHER')],
      ...EXPERIENCE_YEARS.map((n): [string, Prisma.Sql] => [String(n), experienceFits(String(n))]),
    ]),
    ofChoices(
      'pay',
      roles('pay'),
      PAY_STEPS.map((n): [string, Prisma.Sql] => [String(n), payFits(n)])
    ),
    ofRole('jobType', Prisma.sql`r."jobType"`),
    ofRole('workMode', Prisma.sql`r."workMode"`),
    ofRole('shift', Prisma.sql`r."shift"`),
    ofRole('education', Prisma.sql`r."education"`),
    ofChoices(
      'walkIn',
      withQ('walkIn'),
      WALK_IN.map(([value]): [string, Prisma.Sql] => [value, walkInFits(value, now)])
    ),
    ofList('label', posts('label'), Prisma.sql`p."labels"`, 40),
    ofList('tag', posts('tag'), Prisma.sql`p."hashtags"`, 60),
    ofPost('publisher', Prisma.sql`COALESCE(p."publisherName", 'default')`),
    ofChoices('contact', posts('contact'), [
      ['call', Prisma.sql`p."hasCall" AND ${openAt(now)}`],
      ['whatsapp', Prisma.sql`p."hasWhatsapp" AND ${openAt(now)}`],
      ['email', Prisma.sql`p."hasEmail" AND ${openAt(now)}`],
      ['apply', Prisma.sql`p."hasApplyLink" AND ${openAt(now)}`],
    ]),
    ofChoices('media', posts('media'), [['1', Prisma.sql`p."hasMedia"`]]),
    ofChoices(
      'posted',
      posts('posted'),
      POSTED.map(([value]): [string, Prisma.Sql] => [
        value,
        Prisma.sql`p."feedAt" >= ${postedSince(value, now)}`,
      ])
    ),
  ];
  // Closed posts are left out unless they're asked for, so they're counted apart
  queries.push(Prisma.sql`
    (${start('closed')}, '1'::text AS "value", NULL::text AS "label", ${counted}
     FROM (SELECT ${columns} ${FROM} WHERE ${c.posts('closed')}) AS p
     WHERE NOT ${openAt(now)})`);

  return prisma.$queryRaw<FacetRow[]>`
    WITH matched AS MATERIALIZED (SELECT ${columns} ${FROM} WHERE ${c.posts()})
    ${Prisma.join(queries, ' UNION ALL ')}`;
}

export async function feedFacets(f: FeedQuery, now: Date = new Date()): Promise<FeedFacets> {
  const settings = await getSettings();
  return remember(`facets|${nameOf(f, MATCH_KEYS)}`, FACET_SECONDS, async () => {
    const rows = await countFacets(f, now);
    const of = (key: FilterKey): FacetValue[] => {
      const found = rows.filter((r) => r.facet === key && r.count > 0);
      const fixed = FIXED[key];
      if (fixed) {
        return fixed.flatMap(([value, label]) => {
          const row = found.find((r) => r.value === value);
          return row ? [{ value, label, count: row.count }] : [];
        });
      }
      return found
        .map((r) => ({
          value: r.value,
          label:
            key === 'publisher' && r.value === 'default'
              ? settings.publisher.name
              : (r.label ?? r.value),
          count: r.count,
        }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    };
    return Object.fromEntries(FILTER_KEYS.map((key) => [key, of(key)])) as FeedFacets;
  });
}

// ── The numbers and the cards ──────────────────────────────────────────

export interface FeedSummary {
  /** Posts in the last 7 days, and the roles and cities in open ones */
  postsThisWeek: number;
  openRoles: number;
  cities: number;
  /** Open posts with a walk-in in the next 7 days */
  walkIns: number;
  /** Open posts that say "Urgent" */
  urgent: number;
  popular: { places: FacetValue[]; roles: FacetValue[]; tags: FacetValue[] };
  /** Premium features the cards may mention: switched on, and ready to use (PLAN.md 5.10) */
  offers: CardOffers;
}

export interface CardOffers {
  interviewQuestions: boolean;
  anonymousProfile: boolean;
}

/** If they can't be read, their cards stay hidden. The page works without them. */
export async function cardOffers(): Promise<CardOffers> {
  try {
    const [{ interviewQuestionsReady }, { stageFeatureOn }] = await Promise.all([
      import('../services/career-content.service'),
      import('../services/stage-settings.service'),
    ]);
    const [interviewQuestions, anonymousProfile] = await Promise.all([
      interviewQuestionsReady(),
      stageFeatureOn('anonymousProfile'),
    ]);
    return { interviewQuestions, anonymousProfile };
  } catch {
    return { interviewQuestions: false, anonymousProfile: false };
  }
}

export async function feedSummary(now: Date = new Date()): Promise<FeedSummary> {
  return remember('summary', SUMMARY_SECONDS, async () => {
    const day = indiaDay(now);
    const week = startOfIndiaDay(addDays(day, -6));
    const open = Prisma.sql`${VISIBLE} AND ${openAt(now)}`;
    const [[counts], places, roles, tags, offers] = await Promise.all([
      prisma.$queryRaw<
        Array<{ postsThisWeek: number; openRoles: number; walkIns: number; urgent: number }>
      >`
        SELECT
          COUNT(*) FILTER (WHERE p."feedAt" >= ${week})::int AS "postsThisWeek",
          COALESCE(SUM((SELECT COUNT(*) FROM "CommunityRequirementRole" r
            WHERE r."postId" = p."id")), 0)::int AS "openRoles",
          COUNT(*) FILTER (WHERE ${walkInFits('week', now)})::int AS "walkIns",
          COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM unnest(p."labels") AS l
            WHERE lower(l) = 'urgent'))::int AS "urgent"
        ${FROM} WHERE ${open}`,
      prisma.$queryRaw<Array<{ value: string; label: string; count: number }>>`
        SELECT v AS "value", v AS "label", COUNT(*)::int AS "count"
        FROM "CommunityPost" p CROSS JOIN LATERAL unnest(p."places") AS v
        WHERE ${open} GROUP BY v ORDER BY "count" DESC, v LIMIT 2000`,
      prisma.$queryRaw<Array<{ value: string; label: string; count: number }>>`
        SELECT r."titleKey" AS "value", MODE() WITHIN GROUP (ORDER BY r."title") AS "label",
               COUNT(DISTINCT p."id")::int AS "count"
        FROM "CommunityPost" p JOIN "CommunityRequirementRole" r ON r."postId" = p."id"
        WHERE ${open} AND r."titleKey" <> ''
        GROUP BY 1 ORDER BY "count" DESC, 1 LIMIT 8`,
      prisma.$queryRaw<Array<{ value: string; label: string; count: number }>>`
        SELECT v AS "value", v AS "label", COUNT(*)::int AS "count"
        FROM "CommunityPost" p CROSS JOIN LATERAL unnest(p."hashtags") AS v
        WHERE ${open} GROUP BY v ORDER BY "count" DESC, v LIMIT 8`,
      cardOffers(),
    ]);
    const cities = places.filter((p) => p.value !== 'Remote' && !isState(p.value));
    return {
      ...counts,
      cities: cities.length,
      popular: { places: cities.slice(0, 8), roles, tags },
      offers,
    };
  });
}

// ── One post ──────────────────────────────────────────────────────────

export interface PostPage {
  post: PublicPost;
  /** For link previews and search engines: never a contact detail, whatever Settings says */
  about: { title: string; text: string };
  /** Search engines may list its page (D8) */
  listed: boolean;
  /** The picture link previews show, when the post has no photo of its own */
  picture: string | null;
  /**
   * Its Vimeo link's picture, which search engines need to list the video
   * (4 Dec 2026; utils/vimeo-thumbnail.ts). Null without one, and until Vimeo
   * has been asked: a visitor never waits for it.
   */
  videoPicture: string | null;
}

/** The addresses posts have (store.ts makes them); anything else isn't looked up */
export const SLUG = /^[\p{L}\p{M}\p{N}-]{1,200}$/u;

export async function postPage(slug: string, now: Date = new Date()): Promise<PostPage> {
  if (!SLUG.test(slug)) throw noSuchPost();
  const row = await prisma.communityPost.findUnique({
    where: { slug },
    select: {
      ...VIEW_COLUMNS,
      type: true,
      status: true,
      wordCount: true,
      hiddenByReportsAt: true,
      shareImages: true,
    },
  });
  if (!row || row.status !== 'PUBLISHED' || row.hiddenByReportsAt) throw noSuchPost();
  const settings = await getSettings();
  const ctx = await viewContext([row], settings, now);
  const content = readContent(row.content);
  const safe = publicPost(maskContent(content), row, ctx);
  const link = content.video ? videoLink(content.video) : null;
  return {
    post: publicPost(content, row, ctx),
    about: { title: shareWords(safe.title), text: shareWords(safe.excerpt) },
    listed: settings.page.on && listedBySearch(row, settings, now),
    picture: shareImageUrls(row.shareImages)?.wide ?? null,
    videoPicture:
      link?.kind === 'vimeo' ? await vimeoThumbnail(link.id, link.hash, { wait: false }) : null,
  };
}

const SIMILAR = 4;

/**
 * Open posts like one: the same roles, places, industry or hashtags. They
 * also show on the page of a post that's gone, so this works for a post in
 * any list, and says nothing about it. With none like it, the newest.
 */
export async function similarPosts(slug: string, now: Date = new Date()): Promise<PublicPost[]> {
  const settings = await getSettings();
  const known = SLUG.test(slug);
  const ids = await remember(`similar|${known ? slug : ''}`, LIST_SECONDS, async () => {
    const open = Prisma.sql`${VISIBLE} AND ${openAt(now)}`;
    const found = known
      ? await prisma.$queryRaw<Array<{ id: string }>>`
          WITH base AS (
            SELECT b."id", b."type", b."places", b."hashtags", bq."industry",
                   ARRAY(SELECT br."titleKey" FROM "CommunityRequirementRole" br
                         WHERE br."postId" = b."id") AS "titles"
            FROM "CommunityPost" b
            LEFT JOIN "CommunityRequirement" bq ON bq."postId" = b."id"
            WHERE b."slug" = ${slug}
          ), scored AS (
            SELECT p."id", p."feedAt",
              6 * COALESCE((SELECT MAX(similarity(r."titleKey", t))
                            FROM "CommunityRequirementRole" r, unnest(base."titles") AS t
                            WHERE r."postId" = p."id"), 0)
              + CASE WHEN p."places" && base."places" THEN 2 ELSE 0 END
              + CASE WHEN p."hashtags" && base."hashtags" THEN 1 ELSE 0 END
              + CASE WHEN q."industry" IS NOT NULL
                      AND lower(q."industry") = lower(base."industry") THEN 1 ELSE 0 END
                AS "score"
            FROM "CommunityPost" p
            LEFT JOIN "CommunityRequirement" q ON q."postId" = p."id"
            CROSS JOIN base
            WHERE ${open} AND p."id" <> base."id" AND p."type" = base."type"
          )
          SELECT "id" FROM scored WHERE "score" >= 2
          ORDER BY "score" DESC, "feedAt" DESC
          LIMIT ${SIMILAR}::int`
      : [];
    const some = found.map((r) => r.id);
    if (some.length < SIMILAR) {
      const more = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT p."id" FROM "CommunityPost" p
        WHERE ${open} AND p."slug" <> ${known ? slug : ''}
          AND p."id" <> ALL(${some}::text[])
        ORDER BY p."feedAt" DESC
        LIMIT ${SIMILAR - some.length}::int`;
      some.push(...more.map((r) => r.id));
    }
    return some;
  });
  return loadPosts(ids, settings);
}

// ── The page's settings ───────────────────────────────────────────────

export interface PageSettings {
  on: boolean;
  offMessage: string;
  /** Null while it's off, except for staff who may see it early */
  page: {
    heading: string;
    intro: string;
    seoTitle: string;
    seoDescription: string;
    publisher: string;
    pageSize: number;
    sort: CommunitySettings['feed']['sort'];
    view: CommunitySettings['feed']['view'];
    cards: boolean;
    cardEvery: number;
    reactions: Pick<CommunitySettings['reactions'], 'useful' | 'notUseful' | 'share' | 'polls'>;
    oneTapContact: boolean;
    safetyMessage: string;
    openDays: number;
    /** Whether closed posts move to Archive by themselves (Never: they stay) */
    autoArchive: boolean;
    archiveDays: number;
  } | null;
  preview: boolean;
}

/** What visitors' pages need to know, and nothing else (D17). */
export function pageSettings(settings: CommunitySettings, preview: boolean): PageSettings {
  const { page, feed, reactions, safety, endDates } = settings;
  const { useful, notUseful, share, polls } = reactions;
  const early = preview && !page.on;
  return {
    on: page.on,
    offMessage: page.offMessage,
    page:
      page.on || early
        ? {
            heading: page.heading,
            intro: page.intro,
            seoTitle: page.seoTitle,
            seoDescription: page.seoDescription,
            publisher: settings.publisher.name,
            pageSize: feed.pageSize,
            sort: feed.sort,
            view: feed.view,
            cards: feed.cards,
            cardEvery: feed.cardEvery,
            reactions: { useful, notUseful, share, polls },
            oneTapContact: safety.oneTapContact,
            safetyMessage: safety.message,
            openDays: endDates.openDays,
            autoArchive: endDates.autoArchive,
            archiveDays: endDates.archiveDays,
          }
        : null,
    preview: early,
  };
}
