'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Crown, LayoutTemplate } from 'lucide-react';
import { buttonVariants } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import ResumeSheet from '@/components/candidate/ResumeSheet';
import { useEntitlements } from '@/hooks/use-entitlements';
import { candidateService } from '@/services/candidate.service';
import { resumeBuilderService } from '@/services/resume-builder.service';
import { ROUTES } from '@/constants/routes';

/**
 * The candidate's resume design on the profile's Resume page (25 Nov 2026):
 * their resume as it prints in the default version, which template it is,
 * and the way into the resume builder. The profile's Generate uses this
 * design.
 */
export default function ResumeDesignCard() {
  const { hasFeature } = useEntitlements();
  const isPremium = hasFeature('feature.candidate_ai_resume_premium');
  const { data: designs, isLoading } = useQuery({
    queryKey: ['candidate', 'resume-designs'],
    queryFn: () => resumeBuilderService.listDesigns(),
    // Always as saved: the builder may have changed it since
    refetchOnMount: 'always',
  });
  const list = designs?.data ?? [];
  const design = list.find((d) => d.isDefault) ?? list[0];
  const { data: templates } = useQuery({
    queryKey: ['candidate', 'resume-templates'],
    queryFn: () => candidateService.listResumeTemplates(),
    staleTime: 60 * 60 * 1000,
  });
  const template = templates?.data?.find((t) => t.id === design?.templateId);
  const { data: preview } = useQuery({
    queryKey: ['candidate', 'resume-design-preview', design?.id, design?.updatedAt],
    queryFn: () =>
      resumeBuilderService.preview(design!.settings, { designId: design!.id, record: false }),
    enabled: Boolean(design),
    staleTime: 60_000,
  });
  const freeCount = templates?.data?.filter((t) => !t.requiresPremium).length ?? 2;
  const allCount = templates?.data?.length ?? 15;

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 sm:flex-row sm:items-center sm:p-4">
      <Link
        href={ROUTES.CANDIDATE.RESUME_BUILDER}
        className="block w-full flex-none overflow-hidden rounded-md border border-[var(--border)] bg-white shadow-sm transition hover:shadow-md sm:w-36"
        aria-label="Open your resume in the Resume Builder"
      >
        {preview?.data ? (
          <ResumeSheet
            html={preview.data.html}
            image={preview.data.image}
            title="Your resume"
            cropHeight={1123}
          />
        ) : (
          <div className="aspect-[794/1123] w-full animate-pulse bg-[var(--bg-tertiary)]" />
        )}
      </Link>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
          Your resume design
        </p>
        {isLoading ? (
          <div className="mt-1 h-5 w-40 animate-pulse rounded bg-[var(--bg-tertiary)]" />
        ) : (
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            {design?.name ?? 'My resume'}
            {template && (
              <span className="inline-flex items-center gap-1 font-normal text-[var(--text-secondary)]">
                · {template.name}
                {template.requiresPremium && (
                  <Crown
                    className="h-3 w-3 text-amber-600 dark:text-amber-400"
                    aria-label="Premium template"
                  />
                )}
              </span>
            )}
            {list.length > 1 && (
              <span className="font-normal text-[var(--text-muted)]">· {list.length} versions</span>
            )}
          </p>
        )}
        <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
          {allCount} templates, your colour and fonts, the sections and details you choose, with a
          live preview.{' '}
          {isPremium
            ? 'Every template and option is yours with Premium.'
            : `${freeCount} templates and the essentials are free; Premium adds the rest.`}
        </p>
        <Link
          href={ROUTES.CANDIDATE.RESUME_BUILDER}
          className={cn(buttonVariants({ size: 'sm' }), 'mt-3')}
        >
          <LayoutTemplate className="h-4 w-4" aria-hidden="true" /> Open Resume Builder
        </Link>
      </div>
    </div>
  );
}
