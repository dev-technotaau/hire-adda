'use client';

import type { MouseEvent } from 'react';
import { Share2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/lib/utils';
import {
  canShareJob,
  startJobShare,
  type JobShareSurface,
  type ShareableJob,
} from '@/lib/job-share';

interface JobShareButtonProps {
  job: ShareableJob;
  /** Where the button is (the share's `surface` in the admin's job shares) */
  surface: JobShareSurface;
  /**
   * icon: a card's icon button, beside its save button; button: a labelled
   * button (job pages); text: a link-style action (a card's row of links)
   */
  variant?: 'icon' | 'button' | 'text';
  /** The icon variant's glyph size (cards use h-5 w-5, compact ones h-4 w-4) */
  iconClassName?: string;
  buttonVariant?: 'primary' | 'secondary' | 'outline' | 'ghost';
  size?: 'sm' | 'md';
  label?: string;
  className?: string;
  /**
   * A job page: share the page's own address when the job has no public
   * page (how it worked before). Cards show no button for such a job.
   */
  allowPageLink?: boolean;
}

/**
 * A job's share button (lib/job-share.ts): the share dialog, or a phone's
 * share sheet, with a link of its own that is followed from there. Shown
 * only for a job with a public page, unless `allowPageLink`.
 */
export default function JobShareButton({
  job,
  surface,
  variant = 'icon',
  iconClassName = 'h-5 w-5',
  buttonVariant = 'ghost',
  size = 'sm',
  label = 'Share',
  className,
  allowPageLink = false,
}: JobShareButtonProps) {
  if (!allowPageLink && !canShareJob(job)) return null;

  const onClick = (e: MouseEvent) => {
    // Never the card's link, or "opened this result" in search insights
    e.preventDefault();
    e.stopPropagation();
    startJobShare(job, surface, { allowPageLink });
  };

  if (variant === 'button') {
    return (
      <Button
        variant={buttonVariant}
        size={size}
        leftIcon={<Share2 className="h-3.5 w-3.5" />}
        onClick={onClick}
        className={className}
        data-result-ignore
        tooltip="Share this job"
      >
        {label}
      </Button>
    );
  }

  if (variant === 'text') {
    return (
      <button
        type="button"
        onClick={onClick}
        data-result-ignore
        className={cn(
          'text-primary inline-flex cursor-pointer items-center gap-1 text-sm hover:underline',
          className,
        )}
      >
        <Share2 className="h-3.5 w-3.5" aria-hidden />
        {label}
      </button>
    );
  }

  return (
    <Tooltip content="Share this job">
      <button
        type="button"
        onClick={onClick}
        aria-label={`Share ${job.title}`}
        data-result-ignore
        className={cn(
          'hover:text-primary cursor-pointer rounded-lg p-2 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)]',
          className,
        )}
      >
        <Share2 className={iconClassName} aria-hidden />
      </button>
    </Tooltip>
  );
}
