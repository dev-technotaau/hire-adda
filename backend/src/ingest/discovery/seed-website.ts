import { getDomain } from 'tldts';

/**
 * A discovery seed's website as stored: a full URL (https:// added when it
 * has no scheme) and its registrable domain, which keeps seeds unique.
 * Shared by the console's "Add employers to fingerprint" and the census import.
 */
export function normaliseSeedWebsite(raw: string | null | undefined): {
  website: string | null;
  domain: string | null;
} {
  if (!raw) return { website: null, domain: null };
  const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(url);
    return { website: parsed.toString(), domain: getDomain(parsed.hostname) };
  } catch {
    return { website: null, domain: null };
  }
}
