/**
 * Board-name guesses from a company name ("company-name variants against
 * each API", free-routes §4.7): boards are usually the brand in lower case,
 * joined or hyphenated. "Razorpay Software Private Limited" → `razorpay`,
 * `razorpay-software`; "Tata Consultancy Services" →
 * `tataconsultancyservices`, `tata-consultancy-services`, `tataconsultancy`.
 * Shared by the census and discovery (task 1.8).
 */

const LEGAL = new Set([
  'limited',
  'ltd',
  'pvt',
  'private',
  'inc',
  'incorporated',
  'llp',
  'llc',
  'plc',
  'corp',
  'corporation',
  'co',
  'company',
  'gmbh',
  'ag',
  'sa',
  'se',
  'nv',
  'bv',
  'the',
]);

const GENERIC = new Set([
  'india',
  'indian',
  'technologies',
  'technology',
  'tech',
  'solutions',
  'services',
  'service',
  'software',
  'systems',
  'labs',
  'lab',
  'global',
  'international',
  'group',
  'holdings',
  'holding',
  'industries',
  'industry',
  'enterprises',
  'enterprise',
  'infotech',
  'infosystems',
  'consulting',
  'consultancy',
  'consultants',
  'digital',
  'ventures',
  'networks',
  'analytics',
  'and',
  'of',
]);

/** Up to four plausible board names, most likely first. */
export function slugVariants(name: string): string[] {
  const words = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w && !LEGAL.has(w));
  const core = words.filter((w) => !GENERIC.has(w));
  const out: string[] = [];
  const push = (v: string) => {
    if (v.length >= 3 && v.length <= 60 && !out.includes(v)) out.push(v);
  };
  if (core.length > 0) push(core.join(''));
  if (words.length > 0) push(words.join(''));
  if (words.length > 1) push(words.join('-'));
  if (core.length > 1) push(core.join('-'));
  return out.slice(0, 4);
}
