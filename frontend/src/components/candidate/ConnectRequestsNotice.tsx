'use client';

/**
 * On the candidate's dashboard: employers waiting for an answer to their
 * request to connect with the anonymous profile (STAGE-FEATURES EP4). Reads
 * the sidebar's counter (one request, already made); hides itself at zero.
 */

import Link from 'next/link';
import { ChevronRight, Handshake } from 'lucide-react';
import { useNavCounters } from '@/hooks/use-nav-counters';
import { ROUTES } from '@/constants/routes';

export default function ConnectRequestsNotice() {
  const { data } = useNavCounters();
  const pending = data?.counts.connectRequestsPending ?? 0;
  if (pending <= 0) return null;
  return (
    <Link
      href={ROUTES.CANDIDATE.CONNECT_REQUESTS}
      className="group flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 transition-colors hover:bg-amber-100"
    >
      <div className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-white text-amber-700 ring-1 ring-amber-200">
        <Handshake className="h-5 w-5" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-[var(--text)]">
          {pending === 1 ? 'An employer wants' : `${pending} employers want`} to connect
        </p>
        <p className="text-sm text-[var(--text-secondary)]">
          They found your anonymous profile. Accept to let them see who you are, or decline.
        </p>
      </div>
      <ChevronRight
        className="h-5 w-5 shrink-0 text-amber-700 transition-transform group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  );
}
