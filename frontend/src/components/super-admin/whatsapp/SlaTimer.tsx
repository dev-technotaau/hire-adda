'use client';

import { useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Timer } from 'lucide-react';
import {
  formatSlaSpan,
  getSlaNow,
  isFirstReplyWait,
  slaSecondsLeft,
  slaTargetMinutes,
  slaTone,
  subscribeSlaNow,
} from '@/lib/wa-sla';
import { cn } from '@/lib/utils';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaConversation } from '@/types/whatsapp';
import Tooltip from '@/components/ui/Tooltip';

const TONE = {
  ok: 'text-[var(--text-muted)]',
  soon: 'text-amber-600',
  over: 'text-red-600',
} as const;

/** The reply targets, read once a minute (one request for every timer on the page) */
export function useSlaClock() {
  return useQuery({
    queryKey: ['wa-sla-clock'],
    queryFn: async () => (await svc.getSlaClock()).data ?? null,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
}

/**
 * A waiting chat's reply timer: how long is left before the reply target runs
 * out, or how far past it the chat is, ticking on its own. Nothing when nobody
 * is waiting or no target is set. `long`: the line shown above the message box,
 * rather than the inbox row's few words.
 */
export default function SlaTimer({ conv, long = false }: { conv: WaConversation; long?: boolean }) {
  const { data: clock, dataUpdatedAt } = useSlaClock();
  const now = useSyncExternalStore(subscribeSlaNow, getSlaNow, () => 0);
  if (!conv.awaitingReplySince) return null;
  // Until the targets are known, the server's own warnings say it
  if (!clock || !now) {
    if (long) return null;
    if (conv.slaBreachedAt) {
      return (
        <Tooltip content="Reply overdue" inline className="shrink-0">
          <span className="font-medium text-red-600">Overdue</span>
        </Tooltip>
      );
    }
    if (conv.slaWarnedAt) {
      return (
        <Tooltip content="Reply due soon" inline className="shrink-0">
          <span className="font-medium text-amber-600">Due soon</span>
        </Tooltip>
      );
    }
    return null;
  }
  const clockAt = Date.parse(clock.at);
  // The server's time now: the browser's clock may be off
  const serverNow = now + (clockAt - dataUpdatedAt);
  const target = slaTargetMinutes(conv, clock);
  const left = slaSecondsLeft(conv, clock, serverNow, clockAt);
  if (left === null || !target) return null;
  const tone = conv.slaBreachedAt ? 'over' : slaTone(left, target, clock.warnPercent);
  const paused = clock.businessHoursOnly && !clock.openNow;
  const span = formatSlaSpan(left);
  const kind = isFirstReplyWait(conv) ? 'first' : 'next';
  const about = `${target}-minute ${kind} reply target${paused ? ', paused outside business hours' : ''}`;
  if (!long) {
    return (
      <Tooltip content={about} inline className="shrink-0">
        <span className={cn('font-medium', TONE[tone])}>
          {tone === 'over' ? (left < 0 ? `Overdue ${span}` : 'Overdue') : `Reply in ${span}`}
        </span>
      </Tooltip>
    );
  }
  return (
    <p className={cn('mb-1.5 flex flex-wrap items-center gap-1.5 text-xs', TONE[tone])}>
      <Timer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="font-medium">
        {tone === 'over' ? `Reply overdue${left < 0 ? ` by ${span}` : ''}` : `Reply within ${span}`}
      </span>
      <span className="text-[var(--text-muted)]">({about})</span>
    </p>
  );
}
