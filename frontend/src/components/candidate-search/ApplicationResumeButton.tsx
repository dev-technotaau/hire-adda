'use client';

import { useState } from 'react';
import Link from 'next/link';
import { FileText, Lock } from 'lucide-react';
import Button from '@/components/ui/Button';
import { ROUTES } from '@/constants/routes';
import { openCandidateResume, RESUME_FOOTER_NOTE } from '@/lib/open-candidate-resume';
import type { JobApplication } from '@/types/job';

/**
 * Employers: the resume that came with an application (22 Dec 2026). The one
 * the candidate sent, as it was that day, even if they changed theirs since.
 * An application without one (the company added the candidate itself, or they
 * applied before they had a resume) opens the one on their profile, and says
 * so. Nothing shows when there's neither.
 *
 * While their contact is locked the resume is too: the button then leads to
 * the application, where they can be unlocked.
 */
export default function ApplicationResumeButton({
  application,
  unlocked = false,
  className,
}: {
  application: Pick<JobApplication, 'id' | 'resumeSnapshot' | 'candidate'>;
  /** Unlocked on this page a moment ago, before the application was read again */
  unlocked?: boolean;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const { candidate } = application;
  const sent = Boolean(application.resumeSnapshot);
  if (!candidate || (!sent && !candidate.resume)) return null;

  if (candidate.contactUnlocked === false && !unlocked) {
    return (
      <Link href={ROUTES.EMPLOYER.APPLICATION_DETAIL(application.id)} className={className}>
        <Button
          variant="outline"
          size="sm"
          tooltip="Their resume is locked with their contact details. Unlock them (1 CV unlock) to open it."
          leftIcon={<Lock className="h-3.5 w-3.5" aria-hidden />}
        >
          Resume
        </Button>
      </Link>
    );
  }

  return (
    <Button
      variant="outline"
      size="sm"
      className={className}
      isLoading={busy}
      disabled={busy}
      tooltip={
        sent
          ? `The resume they sent with this application. ${RESUME_FOOTER_NOTE}`
          : `No resume came with this application. This opens the newest one they sent your company, or the one on their profile. ${RESUME_FOOTER_NOTE}`
      }
      leftIcon={<FileText className="h-3.5 w-3.5" aria-hidden />}
      onClick={() => {
        setBusy(true);
        void openCandidateResume(candidate.userId, { applicationId: application.id }).finally(() =>
          setBusy(false),
        );
      }}
    >
      Resume
    </Button>
  );
}
