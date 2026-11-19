/**
 * Company landing pages' addresses, and the names they stand for (19 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A company landing page (by industry, by place, an industry or a curated
 * company page in a place) lists the companies whose industry or place is a
 * name as companies give it: "Oil & Energy", "Bhubaneswar, Odisha". An address
 * can't carry "&", "/" or ",", and a page used to read the name back from its
 * address by turning dashes into spaces ("oil-energy" as "Oil Energy"). The
 * industry filter matches a name exactly, so such a page showed no company and
 * said noindex, and the sitemap left out every name that didn't read back
 * exactly: 77 pages then, and one that worked (/companies/in/bhubaneswar-odisha).
 *
 * Now one rule makes every name's address (nameToAddress), for the sitemap and
 * the pages alike, and a page looks up the name its address stands for in the
 * backend's own lists. A name that reads back from its address as it is
 * ("Software Development", "Pune District") keeps its address, its heading and
 * its filter as they always were; a lookup that fails leaves a page as it was.
 */
import { unstable_rethrow } from 'next/navigation';
import { displayName, placeName } from '@/lib/job-slug-resolver';
import { serverRenderHeaders } from '@/lib/server-api';

/**
 * A name's address word: lower-cased, accents dropped, "&" as "and", and any
 * other run of punctuation or spaces a dash. A name of plain words keeps the
 * address it always had ("Software Development" is software-development);
 * "Oil & Energy" is oil-and-energy. Null for a name with nothing to address it
 * by: no letter or digit of its own ("&" alone isn't "and").
 */
export function nameToAddress(name: string): string | null {
  // Accents dropped: "é" is "e" plus a mark once decomposed
  const plain = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (!/[a-z0-9]/.test(plain)) return null;
  const address = plain
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return address || null;
}

/** Whether a name reads back from its address as it is ("pune-district" is "Pune District"). */
function readsBack(address: string, name: string): boolean {
  return displayName(address).toLowerCase() === name.trim().toLowerCase();
}

/** An industry or a place as its page shows it, and the filter value that finds its companies. */
export interface LandingName {
  label: string;
  filter: string;
}

const apiBase = () =>
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

/** Read a list, or none: a page whose lookup fails stays as it was. */
async function readList<T>(
  path: string,
  init: RequestInit,
  pick: (data: unknown) => T[],
): Promise<T[]> {
  try {
    const res = await fetch(`${apiBase()}${path}`, init);
    if (!res.ok) return [];
    return pick((await res.json())?.data);
  } catch (err) {
    unstable_rethrow(err);
    return [];
  }
}

interface IndustryOption {
  /** As companies give it, the most used spelling (what the filter asks for) */
  value: string;
  /** As pages show it */
  label: string;
}

/** The industries companies give: the companies directory's Industry filter list. */
function companyIndustries(): Promise<IndustryOption[]> {
  return readList('/public/companies/industries', { next: { revalidate: 600 } }, (data) => {
    const items = (data as { items?: unknown } | null)?.items;
    return Array.isArray(items)
      ? items.filter(
          (o): o is IndustryOption => typeof o?.value === 'string' && typeof o?.label === 'string',
        )
      : [];
  });
}

/**
 * Every place the company landing pages count companies in: each as companies
 * give it, and the districts and states those are in. The sitemap reads the
 * same list (the same request, so one cached copy).
 */
function companyPlaces(): Promise<Array<{ name: string; count: number }>> {
  return readList(
    '/public/sitemap/company-landings',
    { headers: serverRenderHeaders(), next: { revalidate: 600 } },
    (data) => {
      const d = data as { cities?: unknown; regions?: unknown } | null;
      return [d?.cities, d?.regions]
        .flatMap((list) => (Array.isArray(list) ? list : []))
        .filter(
          (p): p is { name: string; count: number } =>
            typeof p?.name === 'string' && typeof p?.count === 'number',
        );
    },
  );
}

/**
 * The industry an address stands for. Names that can't read back from it
 * ("Oil & Energy" at oil-and-energy) are shown and asked for as companies give
 * them, every one with that address at once: "E-Learning" and "E Learning" are
 * one page. An address a name reads back from keeps today's heading.
 */
export async function industryForAddress(address: string): Promise<LandingName> {
  const today = { label: displayName(address), filter: displayName(address) };
  const named = (await companyIndustries()).filter(
    (o) => nameToAddress(o.value) === address || nameToAddress(o.label) === address,
  );
  const unreadable = named.filter(
    (o) => !readsBack(address, o.value) && !readsBack(address, o.label),
  );
  if (unreadable.length === 0) return today;
  const alsoToday = unreadable.length < named.length;
  return {
    label: alsoToday ? today.label : unreadable[0].label,
    // Several names are any of them ('|' joins picks: lib/filter-picks on the backend)
    filter: [...(alsoToday ? [today.filter] : []), ...unreadable.map((o) => o.value)].join('|'),
  };
}

/**
 * The place an address stands for. A place a name reads back from keeps
 * today's heading and filter; one only a spelling with punctuation has
 * ("Bhubaneswar, Odisha") is shown and asked for as companies give it, the
 * spelling most companies give when there are several.
 */
export async function placeForAddress(address: string): Promise<LandingName> {
  const today = { label: placeName(address), filter: placeName(address) };
  const named = (await companyPlaces()).filter((p) => nameToAddress(p.name) === address);
  if (named.length === 0 || named.some((p) => readsBack(address, p.name))) return today;
  const most = named.reduce((a, b) => (b.count > a.count ? b : a));
  return { label: most.name, filter: most.name };
}
