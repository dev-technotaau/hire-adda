'use client';

import { RefreshCw, WifiOff } from 'lucide-react';
import LostRobotScene from '@/components/mascot/LostRobotScene';
import Tooltip from '@/components/ui/Tooltip';

export default function OfflinePage() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg)] px-4">
      <div className="text-center">
        {/* In the page itself, not fetched later (LostRobot): there is no connection.
            Browsers keep this page for months (public/sw.js), so it has no winter. */}
        <div className="mx-auto h-52 w-80 max-w-full sm:h-60 sm:w-96">
          <LostRobotScene everyday />
        </div>
        <h1 className="mt-4 flex items-center justify-center gap-2.5 text-2xl font-bold text-[var(--text)]">
          <WifiOff className="h-6 w-6 text-[var(--text-muted)]" aria-hidden="true" />
          You&apos;re Offline
        </h1>
        <p className="mt-2 text-[var(--text-secondary)]">
          Please check your internet connection and try again.
        </p>
        <Tooltip content="Refresh the page and check your connection" className="mx-auto w-fit">
          <button
            onClick={() => window.location.reload()}
            className="bg-primary mt-6 inline-flex items-center gap-2 rounded-lg px-6 py-2.5 text-sm font-medium text-white transition-colors hover:opacity-90"
          >
            <RefreshCw className="h-4 w-4" />
            Retry
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
