/**
 * The tags ad platforms and social sites add to a link's address (gclid,
 * fbclid…): the site each one names, and whether it proves an ad.
 *
 * Facebook, Instagram and Pinterest tag every link people click there (a post,
 * a message, a profile), so their tag alone is no ad: until 23 Dec 2026 a visit
 * from an ordinary Facebook link was listed under "Ad clicks". Theirs is an ad
 * only when the link's own utm_medium says it was paid for.
 *
 * Kept in one place because the rules are needed twice: for a visit as it
 * arrives, and in SQL over the visits kept.
 */
import { Prisma } from '@prisma/client';

interface ClickId {
  /** What the reports call the visit's source when its link has no utm_source */
  source: string;
  /** The same for its medium */
  medium: 'cpc' | 'paid_social' | 'referral';
  /** The platform adds it only to its ads' links */
  ad: boolean;
}

const CLICK_IDS = {
  gclid: { source: 'google', medium: 'cpc', ad: true },
  gbraid: { source: 'google', medium: 'cpc', ad: true },
  wbraid: { source: 'google', medium: 'cpc', ad: true },
  // Facebook and Instagram add the same tag: which of the two isn't said
  fbclid: { source: 'facebook or instagram', medium: 'referral', ad: false },
  msclkid: { source: 'bing', medium: 'cpc', ad: true },
  ttclid: { source: 'tiktok', medium: 'paid_social', ad: true },
  li_fat_id: { source: 'linkedin', medium: 'paid_social', ad: true },
  twclid: { source: 'x', medium: 'paid_social', ad: true },
  rdt_cid: { source: 'reddit', medium: 'paid_social', ad: true },
  ScCid: { source: 'snapchat', medium: 'paid_social', ad: true },
  epik: { source: 'pinterest', medium: 'referral', ad: false },
  qclid: { source: 'quora', medium: 'paid_social', ad: true },
} satisfies Record<string, ClickId>;

/** The tags recognised on landing (their kind is kept, never the id itself) */
export const CLICK_ID_TYPES = Object.keys(CLICK_IDS) as (keyof typeof CLICK_IDS)[];

export function clickIdOf(type: string | null | undefined): ClickId | null {
  return type && Object.hasOwn(CLICK_IDS, type) ? CLICK_IDS[type as keyof typeof CLICK_IDS] : null;
}

/** The utm_medium values that say a link was paid for, as a pattern both JavaScript and Postgres read */
const PAID_MEDIUM =
  '^(cpc|ppc|cpm|cpv|ads?|sem|paid|paid[-_]?(search|social|media)|(search|social)[-_]?(ads?|paid)|sponsored|display|banner|programmatic|native|retargeting|remarketing)$';
const PAID_MEDIUM_RE = new RegExp(PAID_MEDIUM, 'i');

/** The visit came from an ad, by its click tag: the tag proves it, or the link says it was paid for */
export function isAdClick(type: string | null | undefined, utmMedium?: string | null): boolean {
  const tag = clickIdOf(type);
  return Boolean(tag && (tag.ad || PAID_MEDIUM_RE.test(utmMedium ?? '')));
}

/**
 * The visit's source as every report groups it: the link's utm_source, else the
 * ad platform its click tag names, else the referring site, else the site that
 * tagged the link (in-app browsers often hide the referring site), else direct.
 */
export function sourceOf(v: {
  utmSource?: string | null;
  referrer?: string | null;
  clickIdType?: string | null;
}): string {
  const tag = clickIdOf(v.clickIdType);
  return v.utmSource || (tag?.ad && tag.source) || v.referrer || tag?.source || '(direct)';
}

// ── The same, as SQL (constants of this file only: nothing from a request) ──

/** The table's alias in the query; none when it has no other table */
type Alias = 'v' | 'e';
const column = (name: string, alias?: Alias) => `${alias ? `${alias}.` : ''}"${name}"`;
const entries = (ad: boolean) => Object.entries(CLICK_IDS).filter(([, tag]) => tag.ad === ad);
const caseOf = (ad: boolean, pick: 'source' | 'medium', alias?: Alias) =>
  `CASE ${column('clickIdType', alias)} ${entries(ad)
    .map(([type, tag]) => `WHEN '${type}' THEN '${tag[pick]}'`)
    .join(' ')} END`;
const LINK_TAGS = entries(false)
  .map(([type]) => `'${type}'`)
  .join(', ');

/** `sourceOf` over TrackingEvent or PageView */
export function sourceSql(alias?: Alias): Prisma.Sql {
  return Prisma.raw(
    `COALESCE(NULLIF(${column('utmSource', alias)}, ''), ${caseOf(true, 'source', alias)}, ${column('referrer', alias)}, ${caseOf(false, 'source', alias)}, '(direct)')`
  );
}

/**
 * The medium beside that source: the link's utm_medium, else the ad's, else
 * referral wherever a source is known (ChatGPT's links name only their source:
 * they were a row of their own beside its other visits), else none.
 */
export function mediumSql(alias?: Alias): Prisma.Sql {
  return Prisma.raw(
    `COALESCE(NULLIF(${column('utmMedium', alias)}, ''), ${caseOf(true, 'medium', alias)}, CASE WHEN ${column('referrer', alias)} IS NOT NULL OR NULLIF(${column('utmSource', alias)}, '') IS NOT NULL OR ${column('clickIdType', alias)} IN (${LINK_TAGS}) THEN 'referral' ELSE '(none)' END)`
  );
}

/** `isAdClick` over a row that has a click tag */
export function adClickSql(alias?: Alias): Prisma.Sql {
  return Prisma.raw(
    `(${column('clickIdType', alias)} NOT IN (${LINK_TAGS}) OR COALESCE(${column('utmMedium', alias)}, '') ~* '${PAID_MEDIUM}')`
  );
}
