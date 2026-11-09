'use client';

import { useState, type MouseEvent } from 'react';
import { Download, Eye, Loader2 } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { resumeInsightsService } from '@/services/resume-insights.service';
import type { ApiError } from '@/types/api';

const iconButton =
  'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[var(--border)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-50';

/**
 * View and Download for the resume sent with an application (9 Nov 2026):
 * the file as it was when they applied, which can differ from the
 * candidate's profile resume today. Read through the server and logged in
 * the audit trail, like the profile's resume files.
 *
 * Shown to staff with `users.candidates.profile.resume` (super admins always
 * have it); nothing for anyone else.
 */
export default function ApplicationResumeButtons({
  applicationId,
  hasResume,
  fileName,
}: {
  applicationId: string;
  /** False when the application came without a resume */
  hasResume: boolean | undefined;
  /** The download's name, without its extension ("Aarav Mehta - Data Analyst") */
  fileName: string;
}) {
  const { can } = usePermissions();
  const [busy, setBusy] = useState<'view' | 'download' | null>(null);
  if (!can(PERM.USERS_CANDIDATES_RESUME)) return null;
  if (hasResume === false) {
    return <span className="text-xs text-[var(--text-muted)]">None sent</span>;
  }

  const open = async (event: MouseEvent, how: 'view' | 'download') => {
    // Rows can be links: the button only opens the resume
    event.stopPropagation();
    setBusy(how);
    try {
      const result = await resumeInsightsService.openApplicationResume(
        applicationId,
        fileName,
        how,
      );
      if (how === 'view' && result === 'downloaded') {
        showToast.info(
          'This resume is an older Word file (.doc) that browsers can’t show, so it was downloaded.',
        );
      }
    } catch (err) {
      showToast.error((err as ApiError).message || 'Could not open the resume');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <Tooltip content="View the resume sent with this application">
        <button
          type="button"
          className={iconButton}
          onClick={(e) => open(e, 'view')}
          disabled={busy !== null}
          aria-label="View the resume sent with this application"
        >
          {busy === 'view' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Eye className="h-4 w-4" />
          )}
        </button>
      </Tooltip>
      <Tooltip content="Download the resume sent with this application">
        <button
          type="button"
          className={iconButton}
          onClick={(e) => open(e, 'download')}
          disabled={busy !== null}
          aria-label="Download the resume sent with this application"
        >
          {busy === 'download' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
        </button>
      </Tooltip>
    </div>
  );
}
