import { createHash } from 'crypto';
import type { Prisma } from '@prisma/client';
import sharp from 'sharp';
import { prisma } from '../config/prisma';
import { bumpTags, communityPostTag } from '../services/cache-tags';
import { AppError } from '../middleware/error';
import {
  downloadFileFromR2,
  getFileUrl,
  getObjectStream,
  putBufferToR2,
  type R2ObjectStream,
} from '../services/storage.service';
import { withTab } from '../utils/shared-browser';
import { readContent } from './content';
import { PAY_NOT_SHARED } from './derive';
import { isClosed } from './fresh';
import { dropFiles, filesOf, keepFiles, newKey, noteFiles } from './media';
import { POST_BACKGROUNDS, type PostBackground } from './palette';
import { publicPost, viewContext, VIEW_COLUMNS, type PublicPost } from './public-view';
import { getSettings } from './settings';
import { LOGO, LOGO_SIZE } from './share-logo';
import { shareWords, walkInText } from './share-text';
import { maskContent } from './texts';

/**
 * A post's share pictures (docs/community-feed/PLAN.md 5.11, 6.2): a wide
 * one for link previews, and a square one for WhatsApp Status and Instagram.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Both are drawn in a tab of the shared Chromium, which has fonts for every
 * Indian script and emoji, and loads nothing from the network. They never
 * have contact details, whatever Settings says: the post they're made from
 * has all of them hidden.
 *
 * They're remade only when what they show has changed. A post with a photo
 * uses it for link previews, so its pictures are made only when staff open
 * its share kit.
 */

/** Goes up when the design changes, so the pictures are made again */
const DESIGN = 1;
const CACHE = 'public, max-age=86400';
const DRAW_MS = 20_000;

export const SHARE_SHAPES = {
  wide: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
} as const;
export type ShareShape = keyof typeof SHARE_SHAPES;

/** What's kept on the post: the two files, and what they were drawn from */
interface Stored {
  wide: string;
  square: string;
  hash: string;
}

export interface ShareImages {
  wide: string;
  square: string;
}

export function storedImages(value: Prisma.JsonValue): Stored | null {
  const v = value as Partial<Stored> | null;
  return v && typeof v === 'object' && v.wide && v.square && v.hash ? (v as Stored) : null;
}

/** The pictures' addresses, if they've been made. */
export function shareImageUrls(value: Prisma.JsonValue): ShareImages | null {
  const stored = storedImages(value);
  return stored && { wide: getFileUrl(stored.wide), square: getFileUrl(stored.square) };
}

type Icon = 'pay' | 'experience' | 'place' | 'openings' | 'walkIn';

/** Everything a picture shows */
export interface ShareDesign {
  kind: 'details' | 'words' | 'photo';
  title: string;
  company: string;
  /** The start of a post without facts */
  text: string;
  labels: string[];
  facts: Array<{ icon: Icon; text: string }>;
  background: PostBackground | null;
  number: number;
  /** The photo's id, when it's the picture */
  photo: string | null;
}

/** One of a post's pictures in storage, to download. */
export async function shareImageFile(
  postId: string,
  shape: ShareShape
): Promise<{ file: R2ObjectStream; name: string }> {
  const post = await prisma.communityPost.findUnique({
    where: { id: postId },
    select: { number: true, shareImages: true },
  });
  const stored = post && storedImages(post.shareImages);
  if (!stored) {
    throw new AppError(
      'This picture isn’t there any more. Open the share kit again.',
      404,
      'COMMUNITY_MEDIA_GONE'
    );
  }
  return { file: await getObjectStream(stored[shape]), name: `cf-${post.number}-${shape}.jpg` };
}

/** What a post's pictures show. `post` must have its contact details hidden. */
export function designOf(post: PublicPost): ShareDesign {
  const r = post.requirement;
  const photo = post.media.find((m) => m.kind === 'IMAGE' || m.kind === 'GIF') ?? null;
  const base = {
    title: shareWords(post.title),
    company: '',
    text: '',
    labels: post.labels.slice(0, 3),
    facts: [],
    background: post.background,
    number: post.number ?? 0,
    photo: null,
  };
  if (!r) {
    return photo
      ? { ...base, kind: 'photo', photo: photo.id }
      : { ...base, kind: 'words', text: post.showTitle ? shareWords(post.excerpt) : '' };
  }

  const facts: ShareDesign['facts'] = [];
  const add = (icon: Icon, text: string) => text && facts.push({ icon, text });
  const { roles, walkIn } = r;
  const [first] = roles;
  const places = [...new Set(roles.flatMap((role) => role.places))];
  const openings = roles.reduce((sum, role) => sum + (role.openings ?? 0), 0);
  if (roles.length === 1) {
    add('pay', first.pay === PAY_NOT_SHARED ? '' : first.pay);
    add('experience', first.experience);
  }
  add(
    'place',
    places.length > 3
      ? `${places.slice(0, 3).join(', ')} +${places.length - 3} more`
      : places.join(', ')
  );
  add(
    'openings',
    openings > 0
      ? `${openings.toLocaleString('en-IN')} ${openings === 1 ? 'opening' : 'openings'}`
      : ''
  );
  if (walkIn && !walkIn.over) add('walkIn', `Walk-in: ${walkInText(walkIn)}`);
  // A headline written from the fields already ends with the company
  const named = r.company && base.title.toLowerCase().includes(r.company.toLowerCase());
  return {
    ...base,
    kind: 'details',
    company: r.company && !named ? r.company : '',
    // Several roles are named in the title, but not all of them may fit
    text:
      roles.length > 2
        ? roles
            .map((role) => role.title)
            .filter(Boolean)
            .join(' · ')
        : '',
    facts: facts.slice(0, 5),
    background: null,
  };
}

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ICONS: Record<Icon, string> = {
  pay: '<path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3c6.667 0 6.667-10 0-10"/>',
  experience:
    '<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
  place:
    '<path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  openings:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  walkIn: '<path d="M8 2v4M16 2v4M3 10h18"/><rect width="18" height="18" x="3" y="4" rx="2"/>',
};

const icon = (name: Icon): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

/** Shorter titles are drawn bigger */
function titleSize(title: string, shape: ShareShape, plain: boolean): number {
  const length = [...title].length;
  const sizes = shape === 'wide' ? [64, 54, 46] : [82, 68, 58];
  const size = length <= 40 ? sizes[0] : length <= 80 ? sizes[1] : sizes[2];
  return plain ? size + 6 : size;
}

/** Everything gets smaller together until it all fits, so nothing is cut off */
const FIT = `(function () {
  var main = document.querySelector('.main');
  for (var k = 100; main && k > 50 && main.scrollHeight > main.clientHeight + 1; k -= 4) {
    document.body.style.setProperty('--k', String(k / 100));
  }
})();`;

/** One picture, as a page that needs nothing else. */
export function shareHtml(
  design: ShareDesign,
  shape: ShareShape,
  photo: string | null = null
): string {
  const { width, height } = SHARE_SHAPES[shape];
  const wide = shape === 'wide';
  const logoHeight = wide ? 62 : 84;
  const logo = `<img class="logo" src="${LOGO}" width="${Math.round(
    (logoHeight * LOGO_SIZE.width) / LOGO_SIZE.height
  )}" height="${logoHeight}" alt="">`;
  const number = `<span class="number">CF-${design.number}</span>`;
  const gap = wide ? 40 : 56;
  const styles = `
* { box-sizing: border-box; margin: 0; }
body { --k: 1; width: ${width}px; height: ${height}px; overflow: hidden; color: #111827;
  font-family: 'Liberation Sans', 'Noto Sans', sans-serif; font-size: ${wide ? 30 : 38}px; line-height: 1.3; }
.page { width: 100%; height: 100%; padding: ${gap}px; display: flex;
  background: radial-gradient(circle at 92% 6%, rgba(245, 136, 10, .85), rgba(245, 136, 10, 0) 38%),
    linear-gradient(135deg, #0f2f63 0%, #1e5caf 58%, #2f8fd6 100%); }
.card { flex: 1; min-width: 0; display: flex; flex-direction: column; background: #fff;
  border-radius: 32px; padding: ${wide ? '34px 44px 30px' : '52px 56px 46px'}; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 24px; }
.logo { display: block; }
.number { font-size: ${wide ? 24 : 30}px; font-weight: 700; color: #1e3a8a; background: #e0ecfb;
  border-radius: 999px; padding: 6px 20px; white-space: nowrap; }
.main { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: safe center;
  gap: calc(${wide ? 14 : 30}px * var(--k)); overflow: hidden; margin: ${wide ? 12 : 26}px 0;
  font-size: calc(${wide ? 30 : 38}px * var(--k)); }
.main > * { flex: none; }
.labels { display: flex; flex-wrap: wrap; gap: 12px; }
.label { font-size: calc(${wide ? 22 : 30}px * var(--k)); font-weight: 700; color: #7c2d12;
  background: #ffedd5; border-radius: 999px; padding: 4px 18px; }
/* The padding leaves room for the marks above and below Indian scripts' letters */
.title { font-size: calc(var(--title) * var(--k)); font-weight: 700; line-height: 1.22;
  padding: .12em 0; margin: -.12em 0; overflow: hidden; overflow-wrap: anywhere;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: ${wide ? 3 : 5}; }
.company { font-weight: 700; color: #1e5caf; white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis; padding: .1em 0; margin: -.1em 0; }
.text { color: #374151; overflow: hidden; overflow-wrap: anywhere; display: -webkit-box;
  -webkit-box-orient: vertical; -webkit-line-clamp: ${wide ? 2 : 4}; }
.facts { display: grid; grid-template-columns: ${wide ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)'};
  gap: calc(${wide ? 12 : 22}px * var(--k)) 32px; }
.fact { display: flex; align-items: flex-start; gap: 14px; min-width: 0; font-weight: 600; }
.fact.long { grid-column: 1 / -1; }
.fact svg { flex: none; width: 1.15em; height: 1.15em; color: #1e5caf; margin-top: .08em; }
.fact span { min-width: 0; overflow: hidden; overflow-wrap: anywhere; display: -webkit-box;
  -webkit-box-orient: vertical; -webkit-line-clamp: ${wide ? 1 : 2}; }
.foot { display: flex; align-items: center; justify-content: space-between; gap: 24px;
  border-top: 2px solid #e5e7eb; padding-top: ${wide ? 18 : 30}px; font-size: ${wide ? 25 : 32}px; }
.foot span { color: #374151; }
.foot b { color: #1e5caf; white-space: nowrap; }
.colour { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center;
  text-align: center; color: #fff; border-radius: 24px; padding: 28px 48px; overflow: hidden;
  margin: ${wide ? 18 : 30}px 0; }
.photo { position: relative; flex: 1; min-width: 0; background: #0f172a; overflow: hidden; }
.photo .behind { position: absolute; inset: -60px; background-size: cover; background-position: center;
  filter: blur(34px) brightness(.72); }
.photo img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.strip { display: flex; align-items: center; justify-content: space-between; gap: 24px;
  background: #fff; padding: ${wide ? '16px 36px' : '24px 44px'}; font-size: ${wide ? 26 : 34}px; }
.strip b { color: #1e5caf; white-space: nowrap; }`;

  const size = titleSize(design.title, shape, design.kind === 'words');
  const title = `<p class="title" dir="auto" style="--title:${size}px">${escapeHtml(design.title)}</p>`;
  const foot = `<div class="foot"><span>${
    wide ? 'See the details. No sign-up needed.' : 'No sign-up needed'
  }</span><b>hireadda.in/community</b></div>`;
  let inside: string;
  if (design.kind === 'photo' && photo) {
    inside = `<div style="display:flex;flex-direction:column;width:100%;height:100%">
<div class="photo"><div class="behind" style="background-image:url('${photo}')"></div><img src="${photo}" alt=""></div>
<div class="strip">${logo}<span style="display:flex;align-items:center;gap:20px">${
      wide ? '<b>hireadda.in/community</b>' : ''
    }${number}</span></div></div>`;
  } else {
    const labels = design.labels.length
      ? `<div class="labels">${design.labels
          .map((l) => `<span class="label" dir="auto">${escapeHtml(l)}</span>`)
          .join('')}</div>`
      : '';
    const facts = design.facts.length
      ? `<div class="facts">${design.facts
          .map(
            (f) =>
              `<div class="fact${f.icon === 'walkIn' ? ' long' : ''}">${icon(f.icon)}<span dir="auto">${escapeHtml(f.text)}</span></div>`
          )
          .join('')}</div>`
      : '';
    const colours = design.background ? POST_BACKGROUNDS[design.background] : null;
    const main = colours
      ? `<div class="colour" style="background:linear-gradient(135deg,${colours[0]},${colours[1]})">${title}</div>`
      : `<div class="main">${labels}${title}${
          design.company ? `<p class="company" dir="auto">${escapeHtml(design.company)}</p>` : ''
        }${design.text ? `<p class="text" dir="auto">${escapeHtml(design.text)}</p>` : ''}${facts}</div>`;
    inside = `<div class="page"><div class="card"><div class="top">${logo}${number}</div>${main}${foot}</div></div>`;
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${styles}</style></head><body>${inside}<script>${FIT}</script></body></html>`;
}

/** The post's photo, small enough to draw, as a data: address. */
async function photoData(mediaId: string): Promise<string | null> {
  const media = await prisma.communityMedia.findUnique({ where: { id: mediaId } });
  if (!media || media.deleteAfter) return null;
  const files = filesOf(media);
  const key = files.still ?? files.w1600 ?? files.main;
  if (!key) return null;
  const jpeg = await sharp(await downloadFileFromR2(key), { limitInputPixels: 80_000_000 })
    .rotate()
    .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 88 })
    .toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
}

async function draw(design: ShareDesign): Promise<Record<ShareShape, Buffer>> {
  const photo = design.photo ? await photoData(design.photo) : null;
  return withTab({ kind: 'share_picture' }, async (tab) => {
    tab.setDefaultTimeout(DRAW_MS);
    const shoot = async (shape: ShareShape): Promise<Buffer> => {
      await tab.setViewport({ ...SHARE_SHAPES[shape], deviceScaleFactor: 1 });
      await tab.setContent(shareHtml(design, shape, photo), {
        waitUntil: 'load',
        timeout: DRAW_MS,
      });
      return Buffer.from(await tab.screenshot({ type: 'jpeg', quality: 86 }));
    };
    const wide = await shoot('wide');
    return { wide, square: await shoot('square') };
  });
}

/**
 * Make a post's pictures, unless they already show it as it is. Without
 * `always`, a post whose link preview is its own photo is left until staff
 * open its share kit. It's safe to run twice, or twice at once.
 */
export async function makeShareImages(
  postId: string,
  opts: { always?: boolean } = {}
): Promise<ShareImages | null> {
  const row = await prisma.communityPost.findUnique({
    where: { id: postId },
    select: { ...VIEW_COLUMNS, status: true, shareImages: true },
  });
  if (!row?.slug) return null;
  const before = storedImages(row.shareImages);
  // A closed post isn't shared any more, so it keeps the ones it has
  if (row.status !== 'PUBLISHED' || (isClosed(row) && before)) {
    return shareImageUrls(row.shareImages);
  }

  const ctx = await viewContext([row], await getSettings());
  const post = publicPost(maskContent(readContent(row.content)), row, ctx);
  const design = designOf(post);
  const hash = createHash('sha256')
    .update(JSON.stringify([DESIGN, design]))
    .digest('hex')
    .slice(0, 24);
  if (before?.hash === hash) return shareImageUrls(row.shareImages);
  const hasPhoto = post.media.some((m) => m.kind === 'IMAGE' || m.kind === 'GIF');
  if (hasPhoto && !before && !opts.always) return null;

  const pictures = await draw(design);
  const made: Stored = { wide: newKey('.jpg'), square: newKey('.jpg'), hash };
  const note = await noteFiles([made.wide, made.square]);
  for (const shape of ['wide', 'square'] as const) {
    await putBufferToR2(pictures[shape], made[shape], 'image/jpeg', { cacheControl: CACHE });
  }
  // If another run got there first, its pictures stay, and these are cleaned up
  const saved = await prisma.$executeRaw`
    UPDATE "CommunityPost"
    SET "shareImages" = ${JSON.stringify(made)}::jsonb
    WHERE "id" = ${postId}
      AND "shareImages"->>'hash' IS NOT DISTINCT FROM ${before?.hash ?? null}::text`;
  if (saved === 0) {
    const now = await prisma.communityPost.findUnique({
      where: { id: postId },
      select: { shareImages: true },
    });
    return now ? shareImageUrls(now.shareImages) : null;
  }
  await keepFiles(note);
  if (before) await dropFiles([before.wide, before.square]);
  // Its page names the picture for link previews
  await bumpTags([communityPostTag(row.slug)]);
  return { wide: getFileUrl(made.wide), square: getFileUrl(made.square) };
}
