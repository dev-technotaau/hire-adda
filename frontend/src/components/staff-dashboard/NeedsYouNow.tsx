'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import type { NavStructure } from '@/components/layout/Sidebar';
import Skeleton from '@/components/ui/Skeleton';
import { PERM } from '@/constants/permissions';
import { useNavCounters } from '@/hooks/use-nav-counters';
import { usePermissions } from '@/hooks/use-permissions';
import { superAdminEmailService } from '@/services/super-admin-email.service';
import { superAdminWhatsappService } from '@/services/super-admin-whatsapp.service';
import { waitingRows } from './attention';
import { Panel, Quiet } from './pieces';
import { count } from './words';

const SHOWN = 8;

/** Unread WhatsApp messages and emails: the menu's own questions, so the same answers */
function useUnread() {
  const { can } = usePermissions();
  const whatsapp = useQuery({
    queryKey: ['wa-inbox-unread-total'],
    queryFn: () => superAdminWhatsappService.getUnreadTotal(),
    enabled: can(PERM.WA_INBOX_VIEW),
    refetchInterval: 60_000,
  });
  const email = useQuery({
    queryKey: ['email-inbox-unread-total'],
    queryFn: () => superAdminEmailService.getUnreadCount(),
    enabled: can(PERM.EMAIL_INBOX_VIEW),
    refetchInterval: 60_000,
  });
  return {
    whatsapp: whatsapp.data?.data?.total ?? 0,
    email: email.data?.data?.count ?? 0,
  };
}

/**
 * Everything waiting for the person reading, from every console they have.
 * Each row opens the list with just that work in it.
 */
export default function NeedsYouNow({ menu }: { menu: NavStructure }) {
  const { data, isLoading, isError, refetch } = useNavCounters();
  const { whatsapp, email } = useUnread();
  const [all, setAll] = useState(false);
  const rows = useMemo(
    () => waitingRows(menu, data?.counts ?? {}, { whatsapp, email }),
    [menu, data?.counts, whatsapp, email],
  );
  const shown = all ? rows : rows.slice(0, SHOWN);

  return (
    <Panel
      title="Needs you now"
      note={
        rows.length > 0
          ? `${count(rows.length)} ${rows.length === 1 ? 'list has' : 'lists have'} work waiting`
          : undefined
      }
      className="h-full"
    >
      {isLoading ? (
        <div className="grid gap-2 md:grid-cols-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} variant="rect" height={56} />
          ))}
        </div>
      ) : isError && rows.length === 0 ? (
        <Quiet>
          Couldn’t load what’s waiting.{' '}
          <button
            type="button"
            onClick={() => void refetch()}
            className="text-primary font-medium hover:underline"
          >
            Try again
          </button>
        </Quiet>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <CheckCircle2 className="text-success h-8 w-8" aria-hidden="true" />
          <p className="text-sm font-medium text-[var(--text)]">Nothing is waiting for you</p>
          <p className="text-xs text-[var(--text-muted)]">New work shows here as it comes in.</p>
        </div>
      ) : (
        <>
          <ul className="grid gap-2 md:grid-cols-2">
            {shown.map((row) => (
              <li key={row.key} className="min-w-0">
                <Link
                  href={row.href}
                  className="flex h-full items-center gap-3 rounded-lg border border-[var(--border)] px-3 py-2.5 transition-colors hover:border-[var(--border-hover)] hover:bg-[var(--bg-secondary)]"
                >
                  <span className="text-warning flex h-9 min-w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--warning-light)] px-1.5 text-sm font-semibold tabular-nums">
                    {row.count > 999 ? '999+' : row.count}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-[var(--text)]">{row.what}</span>
                    <span className="block truncate text-xs text-[var(--text-muted)]">
                      {row.where}
                    </span>
                  </span>
                  <ChevronRight
                    className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
          {rows.length > SHOWN && (
            <button
              type="button"
              onClick={() => setAll((v) => !v)}
              className="text-primary mt-3 text-xs font-medium hover:underline"
            >
              {all ? 'Show fewer' : `Show ${rows.length - SHOWN} more`}
            </button>
          )}
        </>
      )}
    </Panel>
  );
}
