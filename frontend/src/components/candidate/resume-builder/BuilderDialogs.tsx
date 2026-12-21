'use client';

import { CircleCheckBig, Crown, Download, ExternalLink, FileText, Upload } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { resumeBuilderService } from '@/services/resume-builder.service';
import type { PremiumFeature } from '@/types/resume-builder';

/**
 * A design with Premium choices, and no Premium (25 Nov 2026): the choices
 * named, and two ways on: upgrade, or switch just those to free ones.
 */
export function PremiumNeededDialog({
  features,
  labels,
  onClose,
  onUseFree,
  onMakeDefault,
  onUpgrade,
}: {
  features: PremiumFeature[];
  labels: Record<PremiumFeature, string>;
  onClose: () => void;
  onUseFree: () => void;
  /** A version kept from Premium: making it the default makes it usable */
  onMakeDefault?: () => void;
  onUpgrade: () => void;
}) {
  const onlyVersion = features.length === 1 && features[0] === 'versions';
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="This design uses Premium options"
      size="md"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          {onMakeDefault && (
            <Button variant="outline" onClick={onMakeDefault}>
              Make it my default
            </Button>
          )}
          {!onlyVersion && (
            <Button variant="outline" onClick={onUseFree}>
              Switch to free options
            </Button>
          )}
          <Button onClick={onUpgrade} leftIcon={<Crown className="h-4 w-4" />}>
            Unlock with Premium
          </Button>
        </div>
      }
    >
      <p className="text-sm text-[var(--text-secondary)]">
        {onlyVersion
          ? 'Without Premium you keep one resume version in use: your default. Make this version your default to use it, or upgrade to use all your versions.'
          : 'You can try every option in the preview. To download this design, upgrade to Candidate Premium, or switch these to free ones and keep everything else:'}
      </p>
      <ul className="mt-3 space-y-1.5">
        {features.map((f) => (
          <li key={f} className="flex items-center gap-2 text-sm text-[var(--text)]">
            <Crown
              className="h-3.5 w-3.5 flex-none text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            {labels[f]}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/**
 * The PDF is made: download it, open it, make it the profile's resume, or take
 * the text. The PDF comes through the API by its version (it is kept private,
 * docs/r2-storage/PLAN.md): plain links, so the browser downloads or shows it
 * itself.
 */
export function GeneratedDialog({
  designId,
  fileName,
  isProfileResume,
  usingAsProfile,
  onUseAsProfile,
  onDownloadText,
  onClose,
}: {
  designId: string;
  fileName: string;
  isProfileResume: boolean;
  usingAsProfile: boolean;
  onUseAsProfile: () => void;
  onDownloadText: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Your resume is ready"
      size="md"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Keep designing
          </Button>
          <a
            href={resumeBuilderService.pdfFileUrl(designId, true)}
            download={fileName}
            className="bg-primary hover:bg-primary-hover inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium text-white shadow-sm"
          >
            <Download className="h-4 w-4" aria-hidden="true" /> Download PDF
          </a>
        </div>
      }
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15">
          <CircleCheckBig className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 text-sm text-[var(--text-secondary)]">
          <p>
            Saved as this version’s PDF. Each version keeps its own: they’re all on your profile’s
            Resume page, ready to download any time.
          </p>
          {isProfileResume ? (
            <p className="mt-2 font-medium text-emerald-700">
              It’s your profile resume: employers and new applications get this one.
            </p>
          ) : (
            <p className="mt-2">
              Make it your profile resume so employers and new applications get this version. Your
              current profile resume stays as it is until you do.
            </p>
          )}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {!isProfileResume && (
          <Button
            size="sm"
            onClick={onUseAsProfile}
            isLoading={usingAsProfile}
            leftIcon={<Upload className="h-4 w-4" />}
          >
            Use as my profile resume
          </Button>
        )}
        <a
          href={resumeBuilderService.pdfFileUrl(designId)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] px-3 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)]"
        >
          <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open
        </a>
        <Button
          size="sm"
          variant="outline"
          onClick={onDownloadText}
          leftIcon={<FileText className="h-4 w-4" />}
          tooltip="The same resume as plain text, for forms that ask you to paste it"
        >
          Plain text (.txt)
        </Button>
      </div>
    </Modal>
  );
}
