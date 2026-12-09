/**
 * How Hire Adda is hosted, and what it does to use less energy (9 Dec 2026):
 * the facts behind the /sustainability page and /carbon.txt, kept in one
 * place so the two say the same.
 *
 * /carbon.txt was a hand-kept file that wasn't in the carbon.txt format
 * (carbontxt.org, TOML), so no tool could read it, and it was wrong: it put
 * our servers on Hetzner in Finland and Germany (they're a Hostinger VPS),
 * claimed a dark mode (the site has one light theme) and two figures nobody
 * had measured, and gave a personal email address. Every practice below is
 * one the code does (where, in each one's comment); nothing here is a
 * figure we haven't measured. Change this when the hosting changes.
 */

export const SUSTAINABILITY_PATH = '/sustainability';
/** When these facts were last checked against the code and the servers */
export const SUSTAINABILITY_REVIEWED = '2026-12-09';
export const SUSTAINABILITY_REVIEWED_LABEL = 'December 2026';
export const SUSTAINABILITY_CONTACT = 'support@hireadda.in';

export interface Provider {
  name: string;
  /** The provider's domain, as carbon.txt names an upstream service */
  domain: string;
  /** carbon.txt's service_type: short slugs (the format sets no list) */
  services: string[];
  /** What we use it for */
  what: string;
}

/** Who runs what the site is served from */
export const PROVIDERS: Provider[] = [
  {
    name: 'Hostinger',
    domain: 'hostinger.com',
    services: ['virtual-private-servers'],
    what: 'Our server, one VPS: the website, the API, the databases, search and our mail server all run on it.',
  },
  {
    name: 'Cloudflare',
    domain: 'cloudflare.com',
    services: ['cdn', 'dns', 'object-storage'],
    what: 'Between visitors and our server: it caches and compresses what we send, answers our DNS, filters attacks, and stores files and backups (R2).',
  },
  {
    name: 'Cloudinary',
    domain: 'cloudinary.com',
    services: ['image-hosting'],
    what: 'Company logos and photos, resized for each screen.',
  },
  {
    name: 'Google Cloud',
    domain: 'cloud.google.com',
    services: ['ai', 'data-warehouse', 'push-notifications'],
    what: 'Reading the resumes people upload (Document AI and Gemini), the jobs we send to Cloud Talent Solution, billing and audit records (BigQuery), and push notifications (Firebase).',
  },
];

/** What the site does to send less and work less, each one in the code */
export const PRACTICES: string[] = [
  // lib/page-cache
  'The pages people open most are kept ready-made for a short while, so most visits to them need no new work from the server.',
  // next.config.ts images
  'Images are resized for each screen and sent as AVIF or WebP, and the resized copies are kept for 30 days.',
  // Next's build files; next.config.ts STATIC_ASSET_CACHE
  'The site’s code files never change once built, so browsers and Cloudflare keep them; icons and images are kept for a day.',
  // Cloudflare
  'Cloudflare compresses what we send (Brotli) and speaks HTTP/3, so pages arrive in fewer bytes and round trips.',
  // lib/public-counts.ts
  'Figures that are the same for everyone, such as how many jobs there are, are worked out once and kept for a few minutes.',
  // cd.yml indexnow-ping, sitemaps' lastmod
  'Search engines are told which pages changed (sitemaps with dates, and IndexNow), so they needn’t fetch the rest again.',
  // lib/agent
  'AI agents can search the site, or read any page as Markdown, instead of crawling page after page.',
  // app/robots.txt
  'Crawlers we don’t know are asked to wait 2 seconds between pages, and commercial scrapers are kept out.',
];

/** What we don't know yet: said plainly, as the page and carbon.txt say it */
export const NOT_YET: string[] = [
  'We haven’t measured the site’s energy use or emissions, and we hold no green certification.',
  'We don’t yet know the energy mix behind our server’s data centre.',
];

/** Cloudflare's own renewable-energy and emissions reports */
export const CLOUDFLARE_IMPACT_URL = 'https://www.cloudflare.com/impact/';

const toml = (value: string) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * /carbon.txt in the carbon.txt format, syntax 0.6 (TOML): our disclosure
 * (the /sustainability page) and the providers we use upstream.
 */
export function carbonTxt(origin: string): string {
  const host = new URL(origin).hostname;
  const services = PROVIDERS.map((p) => {
    const type =
      p.services.length === 1 ? toml(p.services[0]) : `[${p.services.map(toml).join(', ')}]`;
    return `  { domain = ${toml(p.domain)}, service_type = ${type} },`;
  });
  return [
    `# carbon.txt for ${host} (https://carbontxt.org/, syntax 0.6).`,
    '# Made by code (frontend lib/sustainability.ts) from the same facts as',
    `# ${origin}${SUSTAINABILITY_PATH}. Questions: ${SUSTAINABILITY_CONTACT}`,
    '',
    'version = "0.6"',
    `last_updated = ${SUSTAINABILITY_REVIEWED}`,
    '',
    '[org]',
    'disclosures = [',
    `  { doc_type = "sustainability-page", url = ${toml(`${origin}${SUSTAINABILITY_PATH}`)}, domain = ${toml(host)}, title = "How Hire Adda is hosted, and what it does to use less energy" },`,
    ']',
    '',
    '[upstream]',
    'services = [',
    ...services,
    ']',
    '',
  ].join('\n');
}
