'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { showToast } from '@/components/ui/Toast';
import { useAuthStore } from '@/store/auth.store';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { ApiError } from '@/types/api';

/**
 * Quick Online/Away status toggle for the inbox. "Away" forces the away
 * auto-reply on inbound messages regardless of business hours (the agent has
 * stepped out); "Online" reverts to the automatic business-hours behavior.
 * Backed by the singleton WhatsApp settings (shares the `wa-settings` query so
 * the Settings page stays in sync). The away message must be configured + auto-
 * reply enabled in Settings for it to actually send.
 */
export default function AwayToggle() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const { data } = useQuery({
    queryKey: ['wa-settings'],
    queryFn: () => svc.getSettings(),
    enabled: isSuperAdmin,
  });
  const settings = data?.data ?? null;
  const away = settings?.awayMode ?? false;

  const mut = useMutation({
    mutationFn: (next: boolean) => svc.updateSettings({ awayMode: next }),
    onSuccess: (_r, next) => {
      qc.invalidateQueries({ queryKey: ['wa-settings'] });
      showToast.success(next ? 'Status set to Away' : 'Status set to Online');
    },
    onError: (e) =>
      showToast.error((e as unknown as ApiError).message || 'Failed to update status'),
  });

  if (!isSuperAdmin || !settings) return null;

  return (
    <button
      type="button"
      onClick={() => mut.mutate(!away)}
      disabled={mut.isPending}
      aria-label={away ? 'Status: Away — tap to go Online' : 'Status: Online — tap to go Away'}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60',
        away
          ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100'
          : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
      )}
    >
      {mut.isPending ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : (
        <span className={cn('h-2 w-2 rounded-full', away ? 'bg-amber-500' : 'bg-emerald-500')} />
      )}
      {away ? 'Away' : 'Online'}
    </button>
  );
}
