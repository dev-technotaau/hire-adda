'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye, FileText, Loader2, Sparkles, WandSparkles } from 'lucide-react';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { resumeInsightsService } from '@/services/resume-insights.service';
import type { CandidateResumeFile, ResumeEventRow } from '@/types/resume-insights';
import type { ApiError } from '@/types/api';
import Tooltip from '@/components/ui/Tooltip';

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

const fmtSize = (bytes: number | null) =>
  bytes === null
    ? null
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const typeLabel = (mime: string) =>
  mime === 'application/pdf'
    ? 'PDF'
    : mime.includes('wordprocessingml')
      ? 'Word (.docx)'
      : mime === 'application/msword'
        ? 'Word (.doc)'
        : 'File';

const ACTION: Record<ResumeEventRow['action'], string> = {
  PREVIEW: 'Previewed a template',
  GENERATE: 'Generated a resume',
  USE_GENERATED: 'Made the generated resume their profile resume',
};

/**
 * A candidate's resumes on their console page (9 Nov 2026): the profile
 * resume, others they keep, and the one made with the resume builder, each
 * opened in the browser (a Word file shown as a PDF) or downloaded, through
 * the server and logged in the audit trail. Under them, what the candidate
 * did with the resume builder and the parser.
 *
 * Needs `users.candidates.profile.resume` (super admins always have it).
 */
export default function CandidateResumesCard({ userId }: { userId: string }) {
  const { can } = usePermissions();
  const allowed = can(PERM.USERS_CANDIDATES_RESUME);
  const [busy, setBusy] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['admin', 'candidate-resumes', userId],
    queryFn: () => resumeInsightsService.candidateResumes(userId),
    enabled: allowed && !!userId,
    staleTime: 30_000,
  });

  if (!allowed) return null;

  const open = (file: CandidateResumeFile, how: 'view' | 'download') => {
    const key = `${file.id}:${how}`;
    setBusy(key);
    resumeInsightsService
      .openCandidateResume(userId, file, how)
      .catch((err) => {
        const e = err as Partial<ApiError> | undefined;
        showToast.error(
          // On the profile, but its file is gone from storage (replaced before 19 Nov 2026)
          e?.code === 'RESUME_FILE_MISSING'
            ? (e.message ?? 'This resume file is no longer in storage.')
            : e?.statusCode === 404
              ? 'That resume is no longer on the profile.'
              : e?.statusCode === 403
                ? 'You don’t have permission to open resumes.'
                : 'The resume couldn’t be opened. Please try again.',
        );
      })
      .finally(() => setBusy((b) => (b === key ? null : b)));
  };

  const activity = data?.activity;

  return (
    <Card>
      <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
        <FileText className="h-5 w-5" />
        Resumes
      </h3>

      {isLoading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading resumes…
        </div>
      ) : isError || !data ? (
        <p className="text-sm text-[var(--error)]">The resumes couldn’t be loaded.</p>
      ) : (
        <div className="space-y-4">
          {data.files.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">No resume on this profile yet.</p>
          ) : (
            <ul className="space-y-2">
              {data.files.map((f) => (
                <li
                  key={f.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] p-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {f.generated ? (
                      <WandSparkles className="text-primary h-7 w-7 flex-none" aria-hidden="true" />
                    ) : (
                      <FileText className="text-primary h-7 w-7 flex-none" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <Tooltip content={f.name}>
                        <p className="truncate font-medium text-[var(--text)]">{f.name}</p>
                      </Tooltip>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
                        {f.isProfileResume && (
                          <Badge variant="success" size="sm">
                            Profile resume
                          </Badge>
                        )}
                        {f.generated && (
                          <Badge variant="info" size="sm">
                            Made on Hire Adda{f.template ? ` · ${f.template}` : ''}
                          </Badge>
                        )}
                        {f.kind === 'additional' && (
                          <Badge variant="neutral" size="sm">
                            Also kept on the profile
                          </Badge>
                        )}
                        <span>{typeLabel(f.mimeType)}</span>
                        {fmtSize(f.size) && <span>· {fmtSize(f.size)}</span>}
                        {fmtDate(f.addedAt) && <span>· {fmtDate(f.addedAt)}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {f.viewable && (
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={<Eye className="h-4 w-4" />}
                        isLoading={busy === `${f.id}:view`}
                        onClick={() => open(f, 'view')}
                        tooltip={
                          f.mimeType === 'application/pdf'
                            ? 'Open in a new tab'
                            : 'Open as a PDF in a new tab'
                        }
                      >
                        View
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Download className="h-4 w-4" />}
                      isLoading={busy === `${f.id}:download`}
                      onClick={() => open(f, 'download')}
                      tooltip="Download the file as it is"
                    >
                      Download
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {activity && (activity.recent.length > 0 || activity.parses.length > 0) && (
            <div className="rounded-lg bg-[var(--bg-secondary)] p-3 text-sm">
              <p className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                <Sparkles className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                Resume tools
              </p>
              <p className="mt-1 text-[var(--text-secondary)]">
                {activity.generated} resume{activity.generated === 1 ? '' : 's'} generated
                {activity.templatesUsed.length
                  ? ` (${activity.templatesUsed.join(', ')})`
                  : ''} · {activity.previews} template preview{activity.previews === 1 ? '' : 's'} ·{' '}
                {activity.usedAsProfileResume} made profile resume
                {activity.blocked ? ` · ${activity.blocked} refused` : ''} ·{' '}
                {activity.parses.length} recent AI parse{activity.parses.length === 1 ? '' : 's'}
              </p>
              <ul className="mt-2 space-y-1 text-xs text-[var(--text-muted)]">
                {activity.recent.slice(0, 6).map((e) => (
                  <li key={e.id}>
                    {fmtDate(e.at)} · {ACTION[e.action]}
                    {e.templateId ? ` (${e.template})` : ''}
                    {e.outcome !== 'SUCCEEDED'
                      ? ` · ${e.outcome === 'BLOCKED' ? 'refused' : 'failed'}${e.errorCode ? `: ${e.errorCode}` : ''}`
                      : ''}
                  </li>
                ))}
                {activity.parses.slice(0, 3).map((p) => (
                  <li key={p.id}>
                    {fmtDate(p.at)} · AI resume parse ·{' '}
                    {p.status === 'SUCCEEDED'
                      ? `succeeded${p.confidence !== null ? `, ${Math.round(p.confidence * 100)}% confidence` : ''}`
                      : p.status === 'FAILED'
                        ? 'failed'
                        : p.status === 'STUCK'
                          ? 'never finished'
                          : 'running'}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
