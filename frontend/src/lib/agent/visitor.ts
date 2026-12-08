/**
 * The visitor's address for the agent features (lib/agent), as the BFF reads
 * it (app/api/auth/_lib/visitor-ip.ts): the front door's X-Real-IP, else the
 * first X-Forwarded-For hop. Anything that isn't an IP address is ignored.
 * Never logged or shown: it only lets the backend and request-guard.cjs count
 * an agent's requests against the agent.
 */
const IP_ADDRESS = /^[0-9a-fA-F:.]{2,45}$/;

export function visitorOf(headers: { get(name: string): string | null }): string | null {
  const real = headers.get('x-real-ip')?.trim();
  if (real && IP_ADDRESS.test(real)) return real;
  const first = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return first && IP_ADDRESS.test(first) ? first : null;
}
