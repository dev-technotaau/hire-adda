/**
 * The visitor's IP, which every BFF call sends the backend as X-Real-IP (12 Nov
 * 2026). The in-cluster nginx in front of the backend rate-limits by
 * X-Real-IP. Without it, nginx fell back to the frontend pod's own address,
 * so every visitor on a pod shared one budget (30 requests a second): one
 * busy super-admin page used it up, and that pod's calls got 429s for minutes.
 *
 * The ingress sets X-Real-IP to the real client (from Cloudflare's
 * CF-Connecting-IP, trusted ranges only) and overwrites any a browser sends.
 * The first X-Forwarded-For hop is the fallback. Anything that isn't an IP
 * address is ignored.
 */
const IP_ADDRESS = /^[0-9a-fA-F:.]{2,45}$/;

export function visitorIpOf(headers: { get(name: string): string | null }): string | null {
  const real = headers.get('x-real-ip')?.trim();
  if (real && IP_ADDRESS.test(real)) return real;
  const first = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return first && IP_ADDRESS.test(first) ? first : null;
}
