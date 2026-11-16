'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaAgentStatus } from '@/types/whatsapp';
import Tooltip from '@/components/ui/Tooltip';

const DOT: Record<WaAgentStatus, string> = {
  ONLINE: 'bg-emerald-500',
  AWAY: 'bg-amber-500',
  OFFLINE: 'bg-gray-400',
};

const OPTIONS = [
  { value: 'ONLINE', label: 'Online' },
  { value: 'AWAY', label: 'Away' },
  { value: 'OFFLINE', label: 'Offline' },
];

/**
 * Whether I take new chats: routing gives chats to agents who are online.
 * Closing every inbox tab sets me offline after a minute; nothing sets me
 * online but me.
 */
export default function MyStatusSwitch({
  selfKey,
  className,
}: {
  /** What a conversation's assignee holds for me */
  selfKey: string | undefined;
  className?: string;
}) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['wa-routing-agents'],
    queryFn: () => svc.listRoutingAgents(),
    refetchInterval: 60_000,
    enabled: !!selfKey,
  });
  const me = data?.data?.find((a) => a.key === selfKey);
  const set = useMutation({
    mutationFn: (status: WaAgentStatus) => svc.setMyAgentStatus(status),
    onSuccess: (res) => {
      showToast.success(
        res.data.status === 'ONLINE'
          ? 'You are online: new chats can come to you'
          : res.data.status === 'AWAY'
            ? 'You are away: no new chats come to you'
            : 'You are offline',
      );
      qc.invalidateQueries({ queryKey: ['wa-routing-agents'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Your status could not be changed')),
  });
  if (!selfKey || !me) return null;
  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      {/* Mine alone: the header's Away switch is the business-wide away reply */}
      <Tooltip content="Whether automatic assignment gives new chats to you" inline>
        <span className="text-xs text-[var(--text-muted)]">My status</span>
      </Tooltip>
      <span className={cn('h-2 w-2 shrink-0 rounded-full', DOT[me.status])} aria-hidden="true" />
      <div className="w-28">
        <Select
          size="sm"
          options={OPTIONS}
          value={me.status}
          onChange={(v) => set.mutate(v as WaAgentStatus)}
          clearable={false}
          disabled={set.isPending}
        />
      </div>
    </div>
  );
}
