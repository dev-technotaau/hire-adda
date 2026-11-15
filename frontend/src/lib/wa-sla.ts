// ── Reply-target timers ──────────────────────────────────────────────────────
//
// The inbox shows how long a waiting customer has before the reply target
// (Settings → Routing & SLA) runs out, and how far past it a chat is. The server
// sends the targets once (GET /routing/sla-clock); each chat's timer is worked
// out here from when its customer started waiting, the same way the server's
// minute check works it out (whatsapp-routing.service slaTargetMinutes).

import type { WaConversation, WaSlaClock } from '@/types/whatsapp';

export type SlaConversation = Pick<
  WaConversation,
  'awaitingReplySince' | 'firstResponseAt' | 'reopenedAt' | 'slaElapsedSeconds'
>;

/** Whether this wait is for a first reply (never answered, or reopened since) */
export function isFirstReplyWait(conv: SlaConversation): boolean {
  return (
    !conv.firstResponseAt ||
    (!!conv.reopenedAt && Date.parse(conv.firstResponseAt) < Date.parse(conv.reopenedAt))
  );
}

/** The target this wait is measured against (first reply or next reply), in minutes */
export function slaTargetMinutes(conv: SlaConversation, clock: WaSlaClock): number | null {
  return (isFirstReplyWait(conv) ? clock.firstMinutes : clock.nextMinutes) ?? null;
}

/**
 * Seconds left before the reply target (negative: overdue by that much), or null
 * when nobody is waiting or there is no target. `now` and `clockAt` are the
 * server's time (the caller corrects for a browser clock that is off). With
 * "business hours only", the count is the server's (slaElapsedSeconds), running
 * on from `clockAt` only while business hours are open.
 */
export function slaSecondsLeft(
  conv: SlaConversation,
  clock: WaSlaClock,
  now: number,
  clockAt: number,
): number | null {
  if (!conv.awaitingReplySince) return null;
  const target = slaTargetMinutes(conv, clock);
  if (!target) return null;
  const since = Date.parse(conv.awaitingReplySince);
  if (!Number.isFinite(since)) return null;
  const elapsed = clock.businessHoursOnly
    ? (conv.slaElapsedSeconds ?? 0) + (clock.openNow ? Math.max(0, (now - clockAt) / 1000) : 0)
    : Math.max(0, (now - since) / 1000);
  return Math.round(target * 60 - elapsed);
}

/** "45s", "12 min", "1 h 5 min", "2 d 3 h" */
export function formatSlaSpan(seconds: number): string {
  const s = Math.abs(Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}

/** How a timer reads: in time, due soon (past the warning share of the target), or overdue */
export function slaTone(
  secondsLeft: number,
  targetMinutes: number,
  warnPercent: number,
): 'ok' | 'soon' | 'over' {
  if (secondsLeft <= 0) return 'over';
  const total = targetMinutes * 60;
  const share = Math.min(Math.max(warnPercent, 1), 99) / 100;
  return secondsLeft <= total * (1 - share) ? 'soon' : 'ok';
}

// One clock for every timer on the page: a single interval, ticking every 30
// seconds while anything shows a timer, read through useSyncExternalStore (so a
// render never reads the time itself).
let nowMs = 0;
let ticker: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

export function subscribeSlaNow(cb: () => void): () => void {
  listeners.add(cb);
  if (!ticker) {
    nowMs = Date.now();
    ticker = setInterval(() => {
      nowMs = Date.now();
      listeners.forEach((l) => l());
    }, 30_000);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  };
}

/** The shared clock's time (0 on the server and before the first subscriber) */
export function getSlaNow(): number {
  if (!nowMs && typeof window !== 'undefined') nowMs = Date.now();
  return nowMs;
}
