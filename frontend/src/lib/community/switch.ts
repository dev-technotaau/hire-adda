import { serverRenderHeaders } from '@/lib/server-api';

/**
 * Whether the community feed is on, for the menu and footer of every page
 * (docs/community-feed/PLAN.md D17). Only for server code.
 *
 * The root layout asks for each page it makes, so pages don't wait for the
 * answer: they use what this server last knew, and it checks again in the
 * background every 15 seconds at most. Only the first page waits, for no
 * more than a second. If it can't be read, nothing changes. If it never
 * could be, the feed isn't linked.
 */

const API =
  process.env.BACKEND_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

const CHECK_EVERY_MS = 15_000;
const LONGEST_MS = 1_000;

let known: boolean | undefined;
let checkedAt = 0;
let checking: Promise<void> | undefined;

async function check(): Promise<void> {
  try {
    const res = await fetch(`${API}/public/community/settings`, {
      headers: serverRenderHeaders(),
      cache: 'no-store',
      signal: AbortSignal.timeout(LONGEST_MS),
    });
    if (res.ok) known = ((await res.json()) as { data?: { on?: boolean } }).data?.on === true;
  } catch {
    // What was known still stands
  } finally {
    checkedAt = Date.now();
    checking = undefined;
  }
}

export async function communityOn(): Promise<boolean> {
  if (Date.now() - checkedAt >= CHECK_EVERY_MS) checking ??= check();
  if (known === undefined) await checking;
  return known ?? false;
}
