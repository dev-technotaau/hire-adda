import { promises as dns } from 'dns';

/**
 * Does a company's domain exist and take email? (company integrity)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A real business's website resolves and its domain usually receives mail
 * (MX records). A domain that resolves to nothing at all, given as the
 * company's own, is worth a reviewer's second look. DNS only — nothing is
 * fetched from the site — each lookup capped at 3 seconds and remembered for
 * an hour in this process. Never throws.
 */

export interface DomainHealth {
  domain: string;
  /** null: the lookup failed or timed out (unknown) */
  resolves: boolean | null;
  hasMail: boolean | null;
}

const TTL_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; value: DomainHealth }>();

async function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** "No such name" is an answer; anything else (timeout, server failure) is unknown. */
async function answers(lookup: () => Promise<unknown[]>): Promise<boolean | null> {
  try {
    const rows = await within(lookup(), 3000);
    return rows.length > 0;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'ENOTFOUND' || code === 'ENODATA' ? false : null;
  }
}

export async function domainHealth(
  domain: string | null | undefined
): Promise<DomainHealth | null> {
  const d = domain?.trim().toLowerCase();
  if (!d || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return null;
  const hit = cache.get(d);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const [a, aaaa, mx] = await Promise.all([
    answers(() => dns.resolve4(d)),
    answers(() => dns.resolve6(d)),
    answers(() => dns.resolveMx(d)),
  ]);
  const resolves =
    a === true || aaaa === true ? true : a === false && aaaa === false ? false : null;
  const value: DomainHealth = { domain: d, resolves, hasMail: mx };
  if (cache.size > 2000) cache.clear();
  cache.set(d, { at: Date.now(), value });
  return value;
}
