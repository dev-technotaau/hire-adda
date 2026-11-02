import * as cheerio from 'cheerio';
import { getDomainWithoutSuffix } from 'tldts';
import { extractJsonLdNodes, type Json } from '../extract/jobposting-jsonld';

/**
 * Reading a logo off an employer's own website (owner decision, 1 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Used when the employer's careers stack publishes no logo. Only the home
 * page's image references are read, as discovery's fingerprinting reads its
 * links: its text is never kept, and no job data comes from it (D25). In the
 * order a logo is most likely to be the real one:
 *
 *   1. what the site declares as its logo for search engines (schema.org),
 *   2. the logo in the page's header (an image, or an SVG written into the page),
 *   3. the icons it publishes for phones and browsers, the big ones first,
 *   4. any other image that calls itself the company's logo,
 *   5. the smaller icons, and the usual icon addresses.
 *
 * Nothing here fetches anything: branding.ts does, through the engine's client
 * (robots, the safe-host rule, pacing), and checks that what it gets is usable.
 */

export type WebsiteLogoHow =
  | 'structured-data'
  | 'page-logo'
  /** Calls itself the company's logo, but away from the header: can be a sub-brand */
  | 'other-logo'
  | 'touch-icon'
  | 'site-icon'
  | 'default-icon';

export interface WebsiteLogoCandidate {
  how: WebsiteLogoHow;
  /** The image's address, or the page's when the image is written into the page */
  url: string;
  /** The image itself, when it is written into the page (an inline SVG or a data: URL) */
  bytes?: Buffer;
}

/** Logos in the page's markup looked at, best first */
const MAX_PAGE_LOGOS = 3;
const MAX_INLINE_BYTES = 256 * 1024;
/** An icon this big is a fine logo: it goes before an image that's unsure of itself */
const BIG_ICON_PX = 120;

/** The first image URL in a schema.org `logo`/`image` value (a URL or an ImageObject). */
export function imageUrlOf(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() || null;
  if (Array.isArray(value)) {
    for (const v of value) {
      const url = imageUrlOf(v);
      if (url) return url;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return imageUrlOf(o.url ?? o.contentUrl);
  }
  return null;
}

// ── Whose site is this? ─────────────────────────────────────────────────

/** Words in a company's name that say nothing about which company it is. */
const NAME_NOISE = new Set(
  'the and of for inc incorporated llc llp ltd limited pvt private plc corp corporation co company companies gmbh ag sa se nv bv group holding holdings india'.split(
    ' '
  )
);

function words(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** The words of a company's name that identify it (all of them when none stand out). */
function nameWords(companyName: string): string[] {
  const all = words(companyName);
  const distinctive = all.filter((w) => !NAME_NOISE.has(w));
  return distinctive.length > 0 ? distinctive : all;
}

function mentions(text: string, companyName: string): boolean {
  const name = nameWords(companyName);
  if (name.length === 0) return false;
  const seen = words(text);
  const compact = seen.join('');
  const first = name[0];
  return (
    (first.length >= 3 ? compact.includes(first) : seen.includes(first)) ||
    compact.includes(name.join(''))
  );
}

/**
 * Whether this looks like the company's own site: its domain or the name the
 * page gives itself says so. A wrong logo on a public profile is worse than
 * none, and a board's recorded domain can be wrong (the census named Cisco's
 * board "Splunk"). `pageNames` are the page's title and site name, if read.
 */
export function siteBelongsTo(
  companyName: string,
  siteUrl: string,
  pageNames: string[] = []
): boolean {
  let host: string;
  try {
    host = new URL(siteUrl).hostname.toLowerCase();
  } catch {
    return false;
  }
  const name = nameWords(companyName);
  if (name.length === 0) return false;
  const first = name[0];
  const label = (getDomainWithoutSuffix(host) ?? host).replace(/[^a-z0-9]/g, '');
  const hostText = host.replace(/^www\./, '').replace(/[^a-z0-9]/g, '');
  if (first.length >= 3 ? hostText.includes(first) : label.startsWith(first)) return true;
  // arcticwolf.com for Arctic Wolf Networks; roche.com for Hoffmann-La Roche.
  if (label.length >= 3 && name.join('').includes(label)) return true;
  // commbank.com.au for Commonwealth Bank.
  const last = name[name.length - 1];
  if (name.length > 1 && label.startsWith(first.slice(0, 3)) && label.endsWith(last)) return true;
  // lseg.com for London Stock Exchange Group; bny.com for The Bank of New York Mellon.
  const initials = words(companyName)
    .filter((w) => !['the', 'of', 'and', 'for'].includes(w))
    .map((w) => w[0])
    .join('');
  if (label.length >= 2 && initials.startsWith(label)) return true;
  return pageNames.some((text) => mentions(text, companyName));
}

/** The names a page gives itself: its title and site name. */
export function pageNamesOf(html: string): string[] {
  const $ = cheerio.load(html);
  const names = [
    $('title').first().text(),
    $('meta[property="og:site_name"]').attr('content') ?? '',
    $('meta[name="application-name"]').attr('content') ?? '',
  ];
  for (const node of extractJsonLdNodes(html)) {
    if (isOrganisation(node) && typeof node.name === 'string') names.push(node.name);
  }
  return names.map((n) => n.trim()).filter(Boolean);
}

// ── Reading the page ────────────────────────────────────────────────────

function isOrganisation(node: Json): boolean {
  const type = node['@type'];
  const types = Array.isArray(type) ? type : [type];
  return types.some(
    (t) =>
      typeof t === 'string' &&
      /(organi[sz]ation|corporation|business|company|ngo|bank|airline|store)$/i.test(t)
  );
}

/** A schema.org logo: a URL, an ImageObject, or a reference to one elsewhere on the page. */
function declaredLogo(value: unknown, byId: Map<string, Json>): string | null {
  const ref = value && typeof value === 'object' ? (value as Json)['@id'] : undefined;
  const direct = imageUrlOf(value);
  if (direct) return direct;
  const target = typeof ref === 'string' ? byId.get(ref) : undefined;
  return target ? imageUrlOf(target) : null;
}

/** Someone else's mark, or not a mark: never the employer's logo, "logo" in the name or not. */
const SOMEONE_ELSES =
  /(customer|client|partner|award|badge|sponsor|trustpilot|trustarc|certif|flag|payment|facebook|twitter|linkedin|instagram|youtube|tiktok|whatsapp|pinterest|app-?store|play-?store|google-?play|product|sprite|loader|spinner|placeholder|avatar|banner|hero|cookie|onetrust|gdpr|qr-?code|powered-?by)/i;
/** The controls a page header is full of, unless they say they are the logo. */
const INTERFACE_PICTURE =
  /(search|magnif|globe|world|language|locale|country|region|cart|basket|user|account|login|sign-?in|menu|close|toggle|hamburger|chevron|arrow|caret|dropdown|share|video|play|icon|external)/i;
const LOGO_WORD = /(logo|wordmark|brandmark)/i;
const PLACEHOLDER = /(1x1|blank|spacer|transparent|pixel)\.(gif|png|svg)|^data:image\/gif/i;

const HEADER_SELECTOR =
  'header, nav, [role="banner"], [class*="header" i], [id*="header" i], [class*="navbar" i], [class*="masthead" i], [id*="masthead" i]';
/** "Header" in a class that isn't the page's header: a card's heading, or `<body class="has-header">` */
const NOT_PAGE_HEADER =
  /(card|section|modal|accordion|table|tab|panel|list|hero|block|article|post|widget|sub|dialog|drawer|column|content|has|with|no)[-_ ]*header/i;
const FOOTER_SELECTOR = 'footer, [class*="footer" i], [id*="footer" i]';
/** A site's home page: its root, or a language's: /, /en, /us/en/, /en-us/index.html */
const LOCALE_ROOT = /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?(?:\/|$)){0,2}(?:index\.html?)?$/i;

function absolute(raw: string | undefined, base: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim(), base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * The part of an image's address that says what it is: the end of its path. The
 * host and the folders above it say nothing, since a company's every image sits
 * under its own name (Siemens Healthineers' product pictures passed for its logo).
 */
function addressHint(src: string, base: string): string {
  try {
    return decodeURIComponent(new URL(src, base).pathname).split('/').slice(-2).join(' ');
  } catch {
    return '';
  }
}

/** Drawn at the size of a page control: its width and height, or an SVG's usual small grid. */
function isIconSized($el: ReturnType<cheerio.CheerioAPI>): boolean {
  const width = $el.attr('width') ?? '';
  const height = $el.attr('height') ?? '';
  // width="1rem": the size of the text around it.
  if (/^[\d.]+r?em$/i.test(width) || /^[\d.]+r?em$/i.test(height)) return true;
  if (Number(width) > 0 && Number(height) > 0 && Math.max(Number(width), Number(height)) <= 32) {
    return true;
  }
  const box = /^\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*$/.exec($el.attr('viewBox') ?? '');
  return Boolean(box && Math.max(Number(box[1]), Number(box[2])) <= 32);
}

/** The address in a `srcset`: its largest image. */
function largestOfSrcset(srcset: string | undefined): string | undefined {
  if (!srcset) return undefined;
  let best: { url: string; size: number } | undefined;
  for (const part of srcset.split(/,\s+/)) {
    const [url, descriptor] = part.trim().split(/\s+/);
    if (!url) continue;
    const size = Number.parseFloat(descriptor ?? '1') || 1;
    if (!best || size > best.size) best = { url, size };
  }
  return best?.url;
}

/** What a `data:` image holds, for a logo written into the page. */
function bytesOfDataUrl(value: string): Buffer | null {
  const m = /^data:image\/[a-z0-9.+-]+(;(?!base64)[a-z0-9=-]+)*(;base64)?,(.*)$/is.exec(
    value.trim()
  );
  if (!m) return null;
  try {
    const bytes = m[2]
      ? Buffer.from(m[3], 'base64')
      : Buffer.from(decodeURIComponent(m[3]), 'utf8');
    return bytes.length > 0 && bytes.length <= MAX_INLINE_BYTES ? bytes : null;
  } catch {
    return null;
  }
}

/** The biggest size an icon's `sizes` attribute declares (an SVG draws at any size). */
function iconSize(sizes: string | undefined, url: string, type: string | undefined): number {
  if (type?.includes('svg') || /\.svg(\?|$)/i.test(url)) return 512;
  let best = 0;
  for (const m of (sizes ?? '').matchAll(/(\d+)x(\d+)/gi)) best = Math.max(best, Number(m[1]));
  if (best > 0) return best;
  // Many name the size in the address only: favicon-96x96.png
  const named = /(\d{2,4})x\d{2,4}/.exec(url);
  return named ? Number(named[1]) : 0;
}

/**
 * Every place a page says its logo is, best first, and the usual icon addresses.
 * Inline SVGs and `data:` images come with their bytes; `companyName` tells the
 * employer's mark from the customers' logos a home page shows off.
 */
export function logoCandidatesFrom(
  html: string,
  pageUrl: string,
  companyName: string
): WebsiteLogoCandidate[] {
  const $ = cheerio.load(html);
  const base = absolute($('base[href]').attr('href'), pageUrl) ?? pageUrl;
  const out: WebsiteLogoCandidate[] = [];
  const seen = new Set<string>();
  const add = (how: WebsiteLogoHow, raw: string | undefined) => {
    const url = absolute(raw, base);
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push({ how, url });
  };

  // 1. What the site declares for search engines.
  const nodes = extractJsonLdNodes(html);
  const byId = new Map<string, Json>();
  for (const node of nodes) {
    if (typeof node['@id'] === 'string') byId.set(node['@id'], node);
  }
  for (const node of nodes) {
    const publisher = node.publisher as Json | undefined;
    const org = isOrganisation(node) ? node : undefined;
    const logo = org?.logo ?? (publisher && typeof publisher === 'object' ? publisher.logo : null);
    add('structured-data', declaredLogo(logo, byId) ?? undefined);
  }
  $('[itemprop="logo"]').each((_, el) => {
    const $el = $(el);
    add('structured-data', $el.attr('src') ?? $el.attr('href') ?? $el.attr('content'));
  });

  // 2. The logo in the page's header.
  const pageAddress = new URL(pageUrl);
  const bareHost = (host: string) => host.replace(/^www\./i, '').toLowerCase();
  /** A link to this site's home page: not to docs.unity.com, not "#", not /esop. */
  const linksHome = (href: string | undefined): boolean => {
    if (!href || href.startsWith('#')) return false;
    const url = absolute(href, base);
    if (!url) return false;
    const target = new URL(url);
    if (bareHost(target.hostname) !== bareHost(pageAddress.hostname)) return false;
    return LOCALE_ROOT.test(target.pathname) || target.pathname === pageAddress.pathname;
  };
  const describe = ($node: ReturnType<typeof $>) =>
    ['class', 'id', 'alt', 'title', 'aria-label', 'data-testid']
      .map((a) => $node.attr(a) ?? '')
      .join(' ');
  // The company's own words can't count against it: Hero MotoCorp's logo is no "hero" image.
  const ownWords = nameWords(companyName);
  const withoutName = (text: string) =>
    ownWords.length > 0 ? text.replace(new RegExp(ownWords.join('|'), 'gi'), ' ') : text;

  interface Mark {
    candidate: WebsiteLogoCandidate;
    inline: boolean;
    home: boolean;
    logoWord: boolean;
    namesCompany: boolean;
    inHeader: boolean;
    inFooter: boolean;
  }
  /** What this picture's markup says it is; null when it can't be the employer's logo. */
  const read = (
    $el: ReturnType<typeof $>,
    hint: string,
    candidate: WebsiteLogoCandidate
  ): Mark | null => {
    const link = $el.closest('a');
    const own = `${describe($el)} ${hint}`;
    const around = `${describe($el.parent())} ${describe(link)}`;
    const logoWord = LOGO_WORD.test(`${own} ${around}`);
    if (SOMEONE_ELSES.test(withoutName(`${own} ${describe(link)}`))) return null;
    if (
      !logoWord &&
      (INTERFACE_PICTURE.test(withoutName(`${own} ${around}`)) || isIconSized($el))
    ) {
      return null;
    }
    const heading = $el.closest(HEADER_SELECTOR);
    return {
      candidate,
      inline: Boolean(candidate.bytes),
      home: linksHome(link.attr('href')),
      logoWord,
      namesCompany: mentions(`${own} ${around}`, companyName),
      inHeader:
        heading.length > 0 &&
        !heading.is('html, body, main') &&
        !NOT_PAGE_HEADER.test(`${heading.attr('class') ?? ''} ${heading.attr('id') ?? ''}`),
      inFooter: $el.closest(FOOTER_SELECTOR).length > 0,
    };
  };

  const marks: Mark[] = [];
  $('img, svg').each((_, el) => {
    const $el = $(el);
    let mark: Mark | null = null;
    if ($el.is('svg')) {
      const bytes = inlineSvgBytes($, $el);
      if (bytes) mark = read($el, '', { how: 'page-logo', url: pageUrl, bytes });
    } else {
      const src = [
        $el.attr('data-src'),
        $el.attr('data-lazy-src'),
        $el.attr('data-original'),
        largestOfSrcset($el.attr('data-srcset')),
        $el.attr('src'),
        largestOfSrcset($el.attr('srcset')),
      ].find((value) => value && !PLACEHOLDER.test(value));
      if (src?.startsWith('data:')) {
        const bytes = bytesOfDataUrl(src);
        if (bytes) mark = read($el, '', { how: 'page-logo', url: pageUrl, bytes });
      } else if (src) {
        const url = absolute(src, base);
        if (url) mark = read($el, addressHint(src, base), { how: 'page-logo', url });
      }
    }
    if (mark) marks.push(mark);
  });
  const addMark = ({ candidate }: Mark) => {
    if (candidate.bytes) out.push(candidate);
    else add('page-logo', candidate.url);
  };
  // The site's logo is what links home from its header, best-named first. Failing that, the
  // first picture in the header that calls itself a logo; later ones are other things: a
  // sister foundation's, a product's, the white copy for the sticky header.
  const homeLogos = marks.filter((m) => m.inHeader && !m.inFooter && m.home);
  const sure =
    homeLogos.length > 0
      ? [...homeLogos].sort(
          (a, b) => Number(b.logoWord || b.namesCompany) - Number(a.logoWord || a.namesCompany)
        )
      : marks.filter((m) => m.inHeader && !m.inFooter && m.logoWord).slice(0, 1);
  sure.slice(0, MAX_PAGE_LOGOS).forEach(addMark);
  // A share image is usually a banner, unless its address says it's the logo.
  for (const name of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) {
    const value = $(name).attr('content');
    if (value && LOGO_WORD.test(value)) add('page-logo', value);
  }

  // 3. The icons it publishes for phones and browsers: biggest first.
  const icons: Array<{ how: WebsiteLogoHow; url: string; size: number }> = [];
  $('link[rel][href]').each((_, el) => {
    const $el = $(el);
    const rel = ($el.attr('rel') ?? '').toLowerCase();
    const url = absolute($el.attr('href'), base);
    if (!url) return;
    const touch = rel.includes('apple-touch-icon');
    if (!touch && !/(^|\s)icon(\s|$)/.test(rel)) return;
    icons.push({
      how: touch ? 'touch-icon' : 'site-icon',
      url,
      // An apple-touch-icon without sizes is 180 px by convention.
      size: iconSize($el.attr('sizes'), url, $el.attr('type')) || (touch ? 180 : 0),
    });
  });
  const tile = absolute($('meta[name="msapplication-TileImage"]').attr('content'), base);
  if (tile) {
    icons.push({ how: 'touch-icon', url: tile, size: iconSize(undefined, tile, undefined) });
  }
  icons.sort((a, b) => b.size - a.size);
  for (const icon of icons) if (icon.size >= BIG_ICON_PX) add(icon.how, icon.url);

  // 4. Any other image that says "logo" and the company's name. It can be a sub-brand
  // (Expedia Cruises for Expedia Group), but beats a favicon blown up to a logo's size.
  marks
    .filter(
      (m) =>
        !sure.includes(m) &&
        !m.inline &&
        ((m.logoWord && m.namesCompany) ||
          (m.home && !m.inFooter && (m.logoWord || m.namesCompany)))
    )
    .slice(0, MAX_PAGE_LOGOS)
    .forEach((m) => add('other-logo', m.candidate.url));

  // 5. The rest.
  for (const icon of icons) if (icon.size < BIG_ICON_PX) add(icon.how, icon.url);
  for (const icon of defaultIconCandidates(pageUrl)) add(icon.how, icon.url);

  return out;
}

/**
 * An SVG written into the page, ready to stand alone. Null when it draws
 * nothing by itself (it only points at a symbol elsewhere on the page).
 */
function inlineSvgBytes(
  $: cheerio.CheerioAPI,
  $svg: ReturnType<cheerio.CheerioAPI>
): Buffer | null {
  if ($svg.find('path, polygon, rect, circle, ellipse, text').length === 0) return null;
  let local = true;
  $svg.find('use').each((_, use) => {
    const ref = $(use).attr('href') ?? $(use).attr('xlink:href') ?? '';
    if (!ref.startsWith('#') || $svg.find(`[id="${ref.slice(1)}"]`).length === 0) local = false;
  });
  if (!local) return null;
  const copy = $svg.clone();
  if (!copy.attr('xmlns')) copy.attr('xmlns', 'http://www.w3.org/2000/svg');
  const markup = $.html(copy);
  if (/\bxlink:/i.test(markup) && !copy.attr('xmlns:xlink')) {
    copy.attr('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  }
  const bytes = Buffer.from($.html(copy), 'utf8');
  return bytes.length <= MAX_INLINE_BYTES ? bytes : null;
}

// ── Will it show? ───────────────────────────────────────────────────────

export type LogoLook = 'ok' | 'blank' | 'light';

/** Near enough to white to vanish on it */
const NEAR_WHITE = 235;
/** Below this share of the picture, nothing to speak of is drawn */
const TRACE = 0.002;
/** A logo with more of its outline white than this was drawn for a dark background */
const WHITE_OUTLINE = 0.25;

/**
 * How a logo reads on a white page, from its RGBA pixels. Sites often publish
 * a white logo on a transparent background for a dark header, which on our white
 * cards is an empty square or a stray fragment (General Mills' heart without its
 * name).
 *
 *   - `blank`: nothing is drawn, or the picture is one flat colour.
 *   - `light`: much of its outline is white against nothing, so it needs a dark tile.
 *     White inside a coloured shape doesn't count: only the edge against transparency.
 *   - `ok`: anything else, including any picture with a solid background.
 */
export function lookOnWhite(data: Uint8Array, width: number, height: number): LogoLook {
  const clear = (x: number, y: number) => data[(y * width + x) * 4 + 3] < 128;
  const total = width * height;
  let transparent = 0;
  let ink = 0;
  let outline = 0;
  let whiteOutline = 0;
  let unlikeFirst = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (clear(x, y)) {
        transparent++;
        continue;
      }
      const i = (y * width + x) * 4;
      const white = data[i] >= NEAR_WHITE && data[i + 1] >= NEAR_WHITE && data[i + 2] >= NEAR_WHITE;
      if (!white) ink++;
      if (
        Math.abs(data[i] - data[0]) > 16 ||
        Math.abs(data[i + 1] - data[1]) > 16 ||
        Math.abs(data[i + 2] - data[2]) > 16
      ) {
        unlikeFirst++;
      }
      const onEdge =
        (x > 0 && clear(x - 1, y)) ||
        (x < width - 1 && clear(x + 1, y)) ||
        (y > 0 && clear(x, y - 1)) ||
        (y < height - 1 && clear(x, y + 1));
      if (onEdge) {
        outline++;
        if (white) whiteOutline++;
      }
    }
  }
  // A solid picture: it only fails by being one flat colour.
  if (transparent / total < 0.02) return unlikeFirst / total < TRACE ? 'blank' : 'ok';
  // Nothing drawn at all.
  if (outline === 0 || (total - transparent) / total < TRACE) return 'blank';
  if (whiteOutline / outline > WHITE_OUTLINE) return 'light';
  return ink / total < TRACE ? 'blank' : 'ok';
}

/** A file named after the ATS itself: the platform's logo, not the employer's. */
const ATS_OWN_IMAGE =
  /(greenhouse|workable|lever|ashby|smartrecruiters|breezy|bamboo|teamtailor|recruitee|jazzhr|personio|icims|taleo|workday|oracle|successfactors|jobvite)/i;

/** Less sure of being the logo than what the employer's careers site names. */
export function afterCareersLogo(candidate: WebsiteLogoCandidate): boolean {
  return !['structured-data', 'page-logo'].includes(candidate.how);
}

/** An icon, which at a small size is only a last resort. */
export function isWebsiteIcon(candidate: { how: string }): boolean {
  return ['touch-icon', 'site-icon', 'default-icon'].includes(candidate.how);
}

/**
 * The biggest picture in a `.ico` file, standing alone: as a PNG when it holds one, or
 * as a one-picture `.ico`, so that Cloudinary can't pick its 16 px version. Null when
 * these bytes are not an icon file, or the directory doesn't add up.
 */
export function largestIconFrame(
  buf: Buffer
): { bytes: Buffer; kind: 'png' | 'ico'; width: number } | null {
  if (buf.length < 22 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;
  const count = buf.readUInt16LE(4);
  let best: { entry: number; offset: number; size: number; width: number } | null = null;
  for (let i = 0; i < count; i++) {
    const entry = 6 + i * 16;
    if (entry + 16 > buf.length) return null;
    const width = buf[entry] || 256;
    const size = buf.readUInt32LE(entry + 8);
    const offset = buf.readUInt32LE(entry + 12);
    if (size === 0 || offset + size > buf.length) continue;
    if (!best || width > best.width) best = { entry, offset, size, width };
  }
  if (!best) return null;
  const frame = buf.subarray(best.offset, best.offset + best.size);
  if (frame.toString('latin1', 1, 4) === 'PNG') {
    return { bytes: Buffer.from(frame), kind: 'png', width: best.width };
  }
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  buf.copy(header, 6, best.entry, best.entry + 12);
  header.writeUInt32LE(22, 18);
  return { bytes: Buffer.concat([header, frame]), kind: 'ico', width: best.width };
}

/**
 * The logo a careers site names for sharing a job page. A share image is usually a
 * banner (Workable's is a "We're hiring" card for every employer), so it counts only
 * when its address says it's the logo: Workday's `{site}/assets/logo` is. Some Workday
 * sites write the site's name where the host belongs (`https://hitachi/assets/logo`).
 */
export function careersLogoOf(html: string, pageUrl: string): string | null {
  const $ = cheerio.load(html);
  const url = absolute($('meta[property="og:image"]').attr('content'), pageUrl);
  if (!url) return null;
  const { hostname, pathname, search } = new URL(url);
  if (!LOGO_WORD.test(`${pathname}${search}`)) return null;
  if (ATS_OWN_IMAGE.test(pathname.split('/').pop() ?? '')) return null;
  if (hostname.includes('.')) return url;
  return `${new URL(pageUrl).origin}/${hostname}${pathname}`;
}

/** The usual icon addresses, when the page names none or couldn't be read. */
export function defaultIconCandidates(siteUrl: string): WebsiteLogoCandidate[] {
  const { origin } = new URL(siteUrl);
  return [
    { how: 'default-icon', url: `${origin}/apple-touch-icon.png` },
    { how: 'default-icon', url: `${origin}/favicon.ico` },
  ];
}
