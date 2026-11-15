'use client';

import { useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, X } from 'lucide-react';
import Link from 'next/link';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { superAdminWhatsappService } from '@/services/super-admin-whatsapp.service';
import type { WaAccountAlert } from '@/types/whatsapp';

const DISMISS_KEY = 'wa-dismissed-account-alerts';

/** Hire Adda's audit trail, showing just these notices. */
const TRAIL_HREF = `${ROUTES.ADMIN.AUDIT_LOGS}?action=WA_ACCOUNT_ALERT&action=WA_TEMPLATE_RECATEGORIZED&action=WA_DISPLAY_NAME_REJECTED`;

// ── Dismissed-alert store ───────────────────────────────────────────────────
//
// A tiny external store rather than useState + useEffect: localStorage is not
// readable during SSR, and seeding state from an effect both trips the
// set-state-in-effect rule and renders the banner once before hiding it again.
// Mirrors the pattern in wa-notify.ts.

const EMPTY: string[] = [];
let dismissedCache: string[] | null = null;
const listeners = new Set<() => void>();

function readDismissed(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** Must return a STABLE reference or useSyncExternalStore re-renders forever. */
function getDismissed(): string[] {
  if (dismissedCache === null) dismissedCache = readDismissed();
  return dismissedCache;
}

function subscribeDismissed(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

function dismissAlert(id: string): void {
  // Bounded so a long-lived browser cannot grow the key without limit.
  const next = [...getDismissed(), id].slice(-50);
  dismissedCache = next;
  try {
    window.localStorage.setItem(DISMISS_KEY, JSON.stringify(next));
  } catch {
    /* private mode / quota — the banner simply reappears on reload */
  }
  for (const l of listeners) l();
}

/** One-line summary of what Meta actually said, from the audit row's details. */
function describe(entry: WaAccountAlert): string {
  const details = entry.details ?? {};
  if (entry.action === 'WA_TEMPLATE_RECATEGORIZED') {
    const affected = Array.isArray(details.affectedCampaigns) ? details.affectedCampaigns : [];
    const names = affected
      .map((c) => (c as { name?: string }).name)
      .filter((n): n is string => !!n);
    return (
      `Meta re-classified template ${String(details.template ?? '')} from ` +
      `${String(details.from ?? '?')} to ${String(details.to ?? '?')}. ` +
      (names.length
        ? `Re-check these unsent campaigns: ${names.join(', ')}.`
        : 'Pricing and the consent rule for it have changed.')
    );
  }
  // Meta refused a requested display name (phone_number_name_update)
  if (entry.action === 'WA_DISPLAY_NAME_REJECTED') {
    return (
      `Meta rejected the display name "${String(details.requestedName ?? '')}" for ` +
      `${String(details.number ?? 'a number')} (${String(details.rejectionReason ?? 'no reason given')}). ` +
      'Customers still see the old name; request another in WhatsApp settings.'
    );
  }
  // Written by the campaign sender when Meta refuses the whole account
  if (details.reason === 'account_blocked') {
    return (
      `Meta refused to send for this account (error ${String(details.errorCode ?? '?')}), ` +
      'so a campaign was paused with its remaining recipients still pending.'
    );
  }
  const field = String(details.field ?? 'account_update');
  const event = details.event ? String(details.event) : null;
  const payload = typeof details.payload === 'string' ? details.payload : '';
  return `Meta sent a ${field}${event ? ` (${event})` : ''} notice: ${payload.slice(0, 240)}`;
}

/**
 * Policy warnings and restriction notices from Meta, on every dashboard page
 * of anyone who works the WhatsApp inbox (DashboardLayout mounts it).
 *
 * `account_alerts` / `account_update` / `security` carry the messages that
 * decide whether the number keeps working, and they used to produce one server
 * log line and nothing else — so a restriction notice was only ever found by
 * someone reading logs, and the raw event is pruned after 14 days. Rendered
 * in the shell rather than on one page because there is no page an operator
 * is guaranteed to open. Renders nothing for everyone else.
 */
export default function AccountAlertBanner() {
  const { can } = usePermissions();
  const enabled = can(PERM.WA_INBOX_VIEW);
  const canOpenTrail = can(PERM.PLATFORM_AUDIT_LOGS_VIEW);
  const dismissed = useSyncExternalStore(subscribeDismissed, getDismissed, () => EMPTY);

  const { data } = useQuery({
    queryKey: ['wa-account-alerts'],
    queryFn: () => superAdminWhatsappService.getAccountAlerts(),
    enabled,
    refetchInterval: 5 * 60_000,
    staleTime: 60_000,
  });

  if (!enabled) return null;
  const alerts = (data?.data?.items ?? [])
    .filter((e) => !dismissed.includes(e.id))
    // Three is enough to convey "something is wrong"; the rest are in the trail.
    .slice(0, 3);

  if (alerts.length === 0) return null;

  return (
    <div className="mb-4 space-y-2">
      {alerts.map((a) => (
        <div
          key={a.id}
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1 text-xs text-amber-900">
            <p className="font-semibold">WhatsApp account notice</p>
            <p className="mt-0.5 break-words">{describe(a)}</p>
            <p className="mt-1 text-[11px] text-amber-800">
              {new Date(a.createdAt).toLocaleString()}
              {canOpenTrail && (
                <>
                  {' · '}
                  <Link href={TRAIL_HREF} className="underline">
                    View in audit trail
                  </Link>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dismissAlert(a.id)}
            aria-label="Dismiss notice"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-amber-700 hover:bg-amber-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
