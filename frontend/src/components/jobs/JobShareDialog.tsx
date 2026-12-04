'use client';

import { useCallback, useEffect, useState } from 'react';
import ShareDialog from '@/components/share/ShareDialog';
import {
  canUseShareSheet,
  registerJobShareDialog,
  shareJobVia,
  type JobShareChannel,
  type JobShareRequest,
} from '@/lib/job-share';

/**
 * The job share dialog (lib/job-share.ts): one for the whole app, mounted in
 * the root layout and opened by every share button. A phone with a share
 * sheet goes straight to the sheet instead. Its layout is shared with the
 * community feed's (components/share/ShareDialog).
 */
export default function JobShareDialog() {
  const [request, setRequest] = useState<JobShareRequest | null>(null);
  const [sheet, setSheet] = useState(false);

  useEffect(() => {
    registerJobShareDialog((next) => {
      setSheet(canUseShareSheet());
      setRequest(next);
    });
    return () => registerJobShareDialog(null);
  }, []);

  const close = useCallback(() => setRequest(null), []);

  const job = request?.job;
  const company = job && !job.isConfidential ? job.company?.companyName || job.companyName : null;
  const pick = (channel: JobShareChannel) => {
    if (!request) return;
    close();
    // In this click: the share sheet and the clipboard need it
    void shareJobVia(channel, request.job, request.surface, request.options);
  };

  return (
    <ShareDialog
      open={Boolean(job)}
      title="Share this job"
      about={
        job && (
          <>
            <p className="truncate text-sm font-medium text-[var(--text)]">{job.title}</p>
            {(company || job.location) && (
              <p className="truncate text-xs text-[var(--text-muted)]">
                {[company, job.location].filter(Boolean).join(' · ')}
              </p>
            )}
          </>
        )
      }
      sheet={sheet}
      note="Each link carries its own share code, so we can see how often it’s opened."
      onPick={pick}
      onClose={close}
    />
  );
}
