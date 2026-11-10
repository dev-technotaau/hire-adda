'use client';

import { useQuery } from '@tanstack/react-query';
import { Check, Crown, Info } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import ResumeSheet from '@/components/candidate/ResumeSheet';
import { candidateService, type ResumeTemplate } from '@/services/candidate.service';

interface Props {
  template: ResumeTemplate;
  /** The template is the one chosen now */
  selected: boolean;
  /** Premium templates are locked for this candidate */
  locked: boolean;
  onClose: () => void;
  onUse: () => void;
  onUnlock: () => void;
}

/**
 * A template shown whole with a made-up candidate (Aarav Mehta), never the
 * candidate's own data: the design, before they choose. Free and premium
 * templates alike; a premium one offers the upgrade instead of "Use".
 */
export default function ResumeTemplatePreviewModal({
  template,
  selected,
  locked,
  onClose,
  onUse,
  onUnlock,
}: Props) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['candidate', 'resume-template-preview', template.id],
    queryFn: () => candidateService.getResumeTemplatePreview(template.id),
    staleTime: 10 * 60 * 1000,
  });
  const html = data?.data?.html;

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
            Sample data. Your resume is made from your own profile.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            {locked ? (
              <Button onClick={onUnlock} leftIcon={<Crown className="h-4 w-4" />}>
                Unlock with Premium
              </Button>
            ) : selected ? (
              <Button disabled leftIcon={<Check className="h-4 w-4" />}>
                Selected
              </Button>
            ) : (
              <Button onClick={onUse} leftIcon={<Check className="h-4 w-4" />}>
                Use this template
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
        <div className="max-h-[68dvh] overflow-y-auto rounded-lg bg-[var(--bg-secondary)] p-3 sm:p-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-24">
              <Spinner size="lg" />
            </div>
          ) : isError || !html ? (
            <p className="py-16 text-center text-sm text-[var(--text-muted)]">
              The preview couldn’t be loaded. Please try again.
            </p>
          ) : (
            <div className="mx-auto max-w-[794px] shadow-md">
              <ResumeSheet
                html={html}
                title={`${template.name} resume template preview`}
                mode="full"
              />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
