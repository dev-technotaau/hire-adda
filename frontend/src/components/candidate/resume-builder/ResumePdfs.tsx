'use client';

import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CircleAlert,
  Download,
  Eye,
  EyeOff,
  FileUser,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { candidateService } from '@/services/candidate.service';
import { resumeBuilderService } from '@/services/resume-builder.service';
import { QUERY_KEYS } from '@/constants/config';
import { API } from '@/constants/api';
import { ROUTES } from '@/constants/routes';
import { useFilePreview } from '@/hooks/use-file-preview';
import { openDocumentInNewTab } from '@/lib/open-document';
import type { ApiError } from '@/types/api';
import type { ProfileResumeSource, ResumePdfEntry, ResumePdfList } from '@/types/resume-builder';

/** The profile page's query for the PDFs (under the profile's key: a save refreshes it) */
export const RESUME_PDFS_KEY = [...QUERY_KEYS.CANDIDATES.PROFILE, 'resume-pdfs'];

const SENT = 'Applications you’ve already sent keep the resume they were sent with.';

/** "26 Nov 2026" */
export const madeOn = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'an earlier date';

/** Makes a version's PDF again: employers get the new one when it is the profile resume */
export function useUpdatePdf() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (designId: string) => resumeBuilderService.generate(designId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.PROFILE });
      void queryClient.invalidateQueries({ queryKey: ['candidate', 'resume-designs'] });
      showToast.success(
        res.data?.isProfileResume ? 'PDF updated. Employers get the new one.' : 'PDF updated.',
      );
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(
        error.code === 'PAYMENT_REQUIRED'
          ? 'This version uses Premium options. Open the Resume Builder to switch them to free ones, or upgrade.'
          : error.message || 'The PDF couldn’t be made. Please try again.',
      );
    },
  });
}

/**
 * The profile resume is a version's PDF that no longer matches the profile
 * (or the version's design): employers still get the old one. On every
 * section of the profile page, so it is seen right after a change.
 */
export function ResumePdfNotice({
  source,
  onUpdate,
  updating,
}: {
  source: Extract<ProfileResumeSource, { kind: 'generated' }>;
  onUpdate: (designId: string) => void;
  updating: boolean;
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <span className="flex min-w-0 flex-1 basis-72 items-start gap-2">
        <CircleAlert className="mt-0.5 h-4 w-4 flex-none text-amber-700" aria-hidden="true" />
        <span className="min-w-0">
          <span className="font-semibold">Your resume PDF is out of date.</span> Employers get the
          one made on {madeOn(source.at)} from “{source.name}”, without your latest changes.
        </span>
      </span>
      {source.designId ? (
        <Button
          size="sm"
          onClick={() => onUpdate(source.designId!)}
          isLoading={updating}
          leftIcon={<RefreshCw className="h-4 w-4" />}
          tooltip="Make the PDF again from your profile as it is now"
          className="flex-none"
        >
          Update PDF
        </Button>
      ) : (
        <Link
          href={ROUTES.CANDIDATE.RESUME_BUILDER}
          className="inline-flex h-8 flex-none items-center rounded-lg border border-amber-300 bg-white px-3 text-sm font-medium text-amber-900 hover:bg-amber-100"
        >
          Open the Resume Builder
        </Link>
      )}
    </div>
  );
}

/** One PDF: its version, when it was made, whether it's up to date, and what can be done */
function PdfRow({
  pdf,
  hasUploadedResume,
  previewing,
  onPreview,
}: {
  pdf: ResumePdfEntry;
  hasUploadedResume: boolean;
  previewing: boolean;
  onPreview: () => void;
}) {
  const queryClient = useQueryClient();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.PROFILE });
    void queryClient.invalidateQueries({ queryKey: ['candidate', 'resume-designs'] });
  };
  // The PDF comes through the API (it is kept private): a version's own, or
  // (no version) the latest generated one
  const preview = useFilePreview(
    previewing
      ? pdf.designId
        ? API.CANDIDATES.RESUME_DESIGN_PDF(pdf.designId)
        : `${API.CANDIDATES.MY_RESUME_FILE}?which=generated`
      : null,
    pdf.url,
  );
  const update = useUpdatePdf();
  const choose = useMutation({
    mutationFn: () => candidateService.useGeneratedResume(pdf.designId),
    onSuccess: () => {
      refresh();
      showToast.success('Employers and new applications get this PDF now.');
    },
    onError: (err) =>
      showToast.error(
        (err as unknown as ApiError).message || 'That didn’t work. Please try again.',
      ),
  });
  const remove = useMutation({
    mutationFn: async (): Promise<void> => {
      // A PDF made before versions kept theirs is "the generated resume"
      if (pdf.designId) await resumeBuilderService.removePdf(pdf.designId);
      else await candidateService.deleteResume('generated');
    },
    onSuccess: () => {
      refresh();
      showToast.success('PDF removed.');
    },
    onError: (err) =>
      showToast.error(
        (err as unknown as ApiError).message || 'The PDF couldn’t be removed. Please try again.',
      ),
  });

  const chooseIt = async () => {
    if (hasUploadedResume) {
      const ok = await confirmDialog({
        title: 'Use this PDF as your profile resume',
        message: `Your uploaded resume comes off your profile and this PDF is used instead. ${SENT}`,
        confirmLabel: 'Use this PDF',
        variant: 'warning',
      });
      if (!ok) return;
    }
    choose.mutate();
  };
  const removeIt = async () => {
    const ok = await confirmDialog({
      title: 'Remove this PDF',
      message: pdf.isProfileResume
        ? `This PDF is your profile resume: it comes off your profile too, and employers get no resume until you choose one. ${SENT}`
        : `The PDF of “${pdf.name}” will be removed. You can make it again from the Resume Builder. ${SENT}`,
      confirmLabel: 'Remove',
      variant: 'danger',
    });
    if (ok) remove.mutate();
  };

  return (
    <li className="p-3 sm:p-4">
      <div className="flex flex-wrap items-start gap-3">
        <span className="bg-primary/10 flex h-10 w-10 flex-none items-center justify-center rounded-lg">
          <FileUser className="text-primary h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 basis-48">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-sm font-semibold break-words text-[var(--text)]">{pdf.name}</p>
            {pdf.isProfileResume && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                <Check className="h-3 w-3" aria-hidden="true" /> Profile resume
              </span>
            )}
            {pdf.isDefault && (
              <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                Default version
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Made {madeOn(pdf.at)}
            {pdf.upToDate === true && <span className="text-emerald-800"> · Up to date</span>}
            {pdf.upToDate === false && (
              <span className="font-medium text-amber-800">
                {' '}
                · Out of date: your profile or this version changed since
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 max-sm:basis-full">
          {pdf.upToDate === false && pdf.designId && (
            <Button
              size="sm"
              onClick={() => update.mutate(pdf.designId!)}
              isLoading={update.isPending}
              leftIcon={<RefreshCw className="h-4 w-4" />}
              tooltip="Make this PDF again from your profile as it is now"
            >
              Update
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={onPreview}
            leftIcon={previewing ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            tooltip={previewing ? 'Hide the preview' : 'Preview this PDF'}
          >
            {previewing ? 'Hide' : 'Preview'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              openDocumentInNewTab(() => resumeBuilderService.getPdfFile(pdf.designId)).catch(
                (e: unknown) =>
                  showToast.error((e as ApiError)?.message || 'The PDF couldn’t be opened'),
              )
            }
            leftIcon={<Download className="h-4 w-4" />}
            tooltip="Open the PDF to download it"
          >
            Download
          </Button>
          {!pdf.isProfileResume && (
            <Button
              size="sm"
              variant="outline"
              onClick={chooseIt}
              isLoading={choose.isPending}
              leftIcon={<Upload className="h-4 w-4" />}
              tooltip="Employers and new applications get this PDF"
            >
              Use as profile resume
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={removeIt}
            disabled={remove.isPending}
            leftIcon={<Trash2 className="h-4 w-4" />}
            tooltip="Remove this PDF"
            className="text-red-700 hover:bg-red-50 hover:text-red-800"
          >
            Remove
          </Button>
        </div>
      </div>
      {previewing && (
        <div className="mt-3 overflow-hidden rounded-lg border border-[var(--border)]">
          {preview.url ? (
            <iframe
              src={preview.url}
              title={`PDF of ${pdf.name}`}
              className="h-[70dvh] max-h-[640px] w-full border-0"
            />
          ) : (
            <p
              role="status"
              className="flex h-[70dvh] max-h-[640px] items-center justify-center px-4 text-center text-sm text-[var(--text-muted)]"
            >
              {preview.failed
                ? 'This PDF couldn’t be shown here. Use Download instead.'
                : 'Loading the preview…'}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Each resume version's PDF (26 Nov 2026: a version keeps its own; making
 * one no longer replaces another). Which one employers get, whether each is
 * up to date, and making one the profile resume, updating or removing it.
 */
export function ResumePdfsCard({
  list,
  hasUploadedResume,
  previewing,
  onPreview,
}: {
  list: ResumePdfList;
  /** The profile resume is an upload: choosing a PDF replaces it (asked first) */
  hasUploadedResume: boolean;
  /** The PDF shown opened (the page opens one it just made) */
  previewing: string | null;
  onPreview: (url: string | null) => void;
}) {
  if (!list.pdfs.length) return null;
  return (
    <Card header={<h2 className="text-lg font-semibold text-[var(--text)]">Your resume PDFs</h2>}>
      <p className="text-sm text-[var(--text-secondary)]">
        Each resume version keeps its own PDF. The profile resume is the one employers and new
        applications get.
      </p>
      <ul className="mt-4 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
        {list.pdfs.map((pdf) => (
          <PdfRow
            key={pdf.url}
            pdf={pdf}
            hasUploadedResume={hasUploadedResume}
            previewing={previewing === pdf.url}
            onPreview={() => onPreview(previewing === pdf.url ? null : pdf.url)}
          />
        ))}
      </ul>
    </Card>
  );
}
