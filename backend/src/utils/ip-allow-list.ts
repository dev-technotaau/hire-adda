import net from 'net';

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
}

/**
 * An address in one spelling, to compare by: IPv4 as written; IPv6 written out
 * in full and in lower case ("2001:db8::1" and "2001:0DB8:0:0:0:0:0:1" are the
 * same address); an IPv4 address in its IPv6 form (::ffff:203.0.113.7), as
 * proxies hand it over, as the IPv4 address it is.
 */
function canonical(ip: string): string {
  const s = ip
    .trim()
    .toLowerCase()
    .replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');
  if (!net.isIPv6(s)) return s;
  let groups = s;
  // An IPv4 tail (64:ff9b::203.0.113.7) as the two groups it stands for
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(groups);
  if (v4 && net.isIPv4(v4[1])) {
    const n = ipv4ToInt(v4[1]);
    groups = `${groups.slice(0, -v4[1].length)}${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = groups.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const fill = tail === undefined ? [] : Array<string>(8 - left.length - right.length).fill('0');
  return [...left, ...fill, ...right].map((g) => g.padStart(4, '0')).join(':');
}

/**
 * Whether `ip` may call: an empty list allows any address; otherwise an exact
 * match (IPv4 or IPv6, however it is written), or an IPv4 range
 * ("203.0.113.0/24").
 */
export function ipAllowed(ip: string | null | undefined, allowList: string[]): boolean {
  if (allowList.length === 0) return true;
  if (!ip) return false;
  const addr = canonical(ip);
  for (const entry of allowList) {
    const [range, bits] = entry.trim().split('/');
    if (bits === undefined) {
      if (canonical(range) === addr) return true;
      continue;
    }
    if (!net.isIPv4(range) || !net.isIPv4(addr)) continue;
    const n = Number(bits);
    if (!Number.isInteger(n) || n < 0 || n > 32) continue;
    const mask = n === 0 ? 0 : (~0 << (32 - n)) >>> 0;
    if ((ipv4ToInt(range) & mask) === (ipv4ToInt(addr) & mask)) return true;
  }
  return false;
}
