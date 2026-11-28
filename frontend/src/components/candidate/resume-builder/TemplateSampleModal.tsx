'use client';

import { useQuery } from '@tanstack/react-query';
import { Check, Crown, Info } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import ResumeSheet from '@/components/candidate/ResumeSheet';
import { candidateService } from '@/services/candidate.service';
import type { ResumeBuilderTemplate } from '@/types/resume-builder';

interface Props {
  template: ResumeBuilderTemplate;
  /** The template is the one chosen now */
  selected: boolean;
  isPremium: boolean;
  onClose: () => void;
  onUse: () => void;
}

/**
 * A template shown whole with the sample resume (the made-up candidate,
 * never anyone's own data), from the builder's gallery. Opening one is
 * counted for the resume insights page. A Premium template can still be
 * used to try it on the candidate's own resume: the preview marks it, and
 * the PDF needs Premium.
 */
export default function TemplateSampleModal({
  template,
  selected,
  isPremium,
  onClose,
  onUse,
}: Props) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['candidate', 'resume-template-preview', template.id],
    queryFn: () => candidateService.getResumeTemplatePreview(template.id),
    staleTime: 10 * 60 * 1000,
  });
  // HTML, or a picture of a Premium template for a candidate without Premium
  const html = data?.data?.html;
  const image = data?.data?.image;
  const locked = template.requiresPremium && !isPremium;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`${template.name} template`}
      size="xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <Info className="h-3.5 w-3.5 flex-none" aria-hidden="true" />
            Sample resume. Yours is made from your own profile.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            {selected ? (
              <Button disabled leftIcon={<Check className="h-4 w-4" />}>
                In use
              </Button>
            ) : (
              <Button
                onClick={onUse}
                leftIcon={locked ? <Crown className="h-4 w-4" /> : <Check className="h-4 w-4" />}
              >
                {locked ? 'Try it on my resume' : 'Use this template'}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-[var(--text-secondary)]">{template.description}</p>
          {template.requiresPremium && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
              <Crown className="h-3 w-3" aria-hidden="true" /> Premium
            </span>
          )}
        </div>
        <div className="max-h-[68dvh] overflow-y-auto overscroll-contain rounded-lg bg-[var(--bg-secondary)] p-3 sm:p-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-24">
              <Spinner size="lg" />
            </div>
          ) : isError || !(html || image) ? (
            <p className="py-16 text-center text-sm text-[var(--text-muted)]">
              The sample couldn’t be loaded. Please try again.
            </p>
          ) : (
            <div className="mx-auto max-w-[794px] shadow-md">
              <ResumeSheet
                html={html}
                image={image}
                title={`${template.name} sample resume`}
                mode="full"
              />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
