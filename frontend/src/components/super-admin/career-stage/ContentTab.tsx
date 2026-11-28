'use client';

/**
 * Career content on the super admin's Career stage page (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md FP2, FP4, §9.2): the project
 * briefs or the interview questions, as drafts to review, edit and approve.
 * Only approved content reaches candidates. "Load Hire Adda's drafts" adds
 * the drafted ones (skipping any already here); every change is audited.
 */

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, CheckCircle2, Download, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import {
  careerStageAdmin,
  type CareerContent,
  type CareerContentKind,
  type CareerContentStatus,
} from '@/services/career-stage-admin.service';
import ContentEditModal from './ContentEditModal';

const STATUS_BADGE: Record<CareerContentStatus, 'warning' | 'success' | 'neutral'> = {
  DRAFT: 'warning',
  APPROVED: 'success',
  ARCHIVED: 'neutral',
};
const STATUS_LABEL: Record<CareerContentStatus, string> = {
  DRAFT: 'Draft',
  APPROVED: 'Approved',
  ARCHIVED: 'Archived',
};

export const CAREER_CONTENT_KEY = ['super-admin', 'career-stage', 'content'];

export default function ContentTab({ kind }: { kind: CareerContentKind }) {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can(PERM.CAREER_CONTENT_EDIT);
  const canApprove = can(PERM.CAREER_CONTENT_APPROVE);
  const [status, setStatus] = useState<CareerContentStatus | ''>('');
  const [q, setQ] = useState('');
  const [topic, setTopic] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<CareerContent | 'new' | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: [...CAREER_CONTENT_KEY, kind],
    queryFn: () => careerStageAdmin.content({ kind }),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: CAREER_CONTENT_KEY });

  const rows = useMemo(() => {
    const words = q.trim().toLowerCase();
    return (data?.rows ?? []).filter(
      (r) =>
        (!status || r.status === status) &&
        (!topic || r.topic === topic) &&
        (!words ||
          `${r.topic} ${r.title} ${r.body} ${r.extra ?? ''}`.toLowerCase().includes(words)),
    );
  }, [data, status, topic, q]);
  const topics = useMemo(
    () => [...new Set((data?.rows ?? []).map((r) => r.topic))].sort((a, b) => a.localeCompare(b)),
    [data],
  );
  const counts = data?.counts[kind];
  const topicLabel = (t: string) => (kind === 'INTERVIEW_QUESTION' ? (data?.families[t] ?? t) : t);

  const setRowsStatus = useMutation({
    mutationFn: ({ ids, to }: { ids: string[]; to: CareerContentStatus }) =>
      careerStageAdmin.setStatus(ids, to),
    onSuccess: (r, v) => {
      showToast.success(
        `${r.changed} ${v.to === 'APPROVED' ? 'approved' : v.to === 'ARCHIVED' ? 'archived' : 'back to drafts'}`,
      );
      setSelected(new Set());
      void refresh();
    },
    onError: () => showToast.error('Could not change them. Try again.'),
  });
  const load = useMutation({
    mutationFn: () => careerStageAdmin.loadDrafts(),
    onSuccess: (r) => {
      showToast.success(r.added ? `${r.added} drafts added` : 'Every draft is already here');
      void refresh();
    },
    onError: () => showToast.error('Could not load the drafts. Try again.'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => careerStageAdmin.remove(id),
    onSuccess: () => {
      showToast.success('Deleted');
      void refresh();
    },
    onError: () => showToast.error('Could not delete it.'),
  });

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const what = kind === 'PROJECT_BRIEF' ? 'project briefs' : 'interview questions';

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[var(--text-secondary)]">
            {counts
              ? `${counts.APPROVED} approved · ${counts.DRAFT} drafts · ${counts.ARCHIVED} archived. Candidates see approved ${what} only.`
              : 'Loading…'}
          </p>
          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Download className="h-4 w-4" />}
                isLoading={load.isPending}
                onClick={async () => {
                  if (
                    await confirmDialog({
                      title: 'Load Hire Adda’s drafts',
                      message: `Adds the drafted ${what} as drafts, skipping any already here. Nothing reaches candidates until you approve it.`,
                      confirmLabel: 'Load drafts',
                    })
                  ) {
                    load.mutate();
                  }
                }}
              >
                Load Hire Adda’s drafts
              </Button>
            )}
            {canEdit && (
              <Button
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setEditing('new')}
              >
                {kind === 'PROJECT_BRIEF' ? 'New brief' : 'New question'}
              </Button>
            )}
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <Input
            placeholder="Search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            inputSize="sm"
          />
          <Select
            size="sm"
            value={status}
            onChange={(v) => setStatus(v as CareerContentStatus | '')}
            options={[
              { value: '', label: 'Every status' },
              { value: 'DRAFT', label: 'Drafts' },
              { value: 'APPROVED', label: 'Approved' },
              { value: 'ARCHIVED', label: 'Archived' },
            ]}
          />
          <Select
            size="sm"
            value={topic}
            onChange={setTopic}
            options={[
              { value: '', label: kind === 'PROJECT_BRIEF' ? 'Every skill' : 'Every role family' },
              ...topics.map((t) => ({ value: t, label: topicLabel(t) })),
            ]}
          />
        </div>
        {selected.size > 0 && canApprove && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--bg-secondary)] p-2">
            <span className="text-sm text-[var(--text)]">{selected.size} selected</span>
            <Button
              size="sm"
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
              isLoading={setRowsStatus.isPending}
              onClick={() => setRowsStatus.mutate({ ids: [...selected], to: 'APPROVED' })}
            >
              Approve
            </Button>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => setRowsStatus.mutate({ ids: [...selected], to: 'DRAFT' })}
            >
              Back to drafts
            </Button>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Archive className="h-4 w-4" />}
              onClick={() => setRowsStatus.mutate({ ids: [...selected], to: 'ARCHIVED' })}
            >
              Archive
            </Button>
          </div>
        )}
      </Card>

      {isLoading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading…</p>
      ) : rows.length === 0 ? (
        <Card>
          <p className="text-sm text-[var(--text-muted)]">
            {data?.rows.length
              ? 'Nothing matches these filters.'
              : `No ${what} yet. Load Hire Adda’s drafts to start reviewing them.`}
          </p>
        </Card>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id}>
              <Card padding="sm">
                <div className="flex items-start gap-3">
                  {canApprove && (
                    <input
                      type="checkbox"
                      className="text-primary mt-1 h-4 w-4 shrink-0 rounded border-[var(--border)]"
                      checked={selected.has(r.id)}
                      onChange={() => toggle(r.id)}
                      aria-label={`Select ${r.title}`}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={STATUS_BADGE[r.status]} size="sm">
                        {STATUS_LABEL[r.status]}
                      </Badge>
                      <span className="text-xs font-medium text-[var(--text-muted)]">
                        {topicLabel(r.topic)}
                      </span>
                      {r.note && (
                        <span className="text-xs text-[var(--text-muted)]">· {r.note}</span>
                      )}
                    </div>
                    <p className="mt-1 font-medium text-[var(--text)]">{r.title}</p>
                    <p className="mt-1 text-sm whitespace-pre-line text-[var(--text-secondary)]">
                      {r.body}
                    </p>
                    {r.extra && (
                      <p className="mt-2 rounded-md bg-[var(--bg-secondary)] p-2 text-xs text-[var(--text-secondary)]">
                        <span className="font-semibold">
                          {kind === 'PROJECT_BRIEF' ? 'Resume line: ' : 'Why it’s asked: '}
                        </span>
                        {r.extra}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1">
                    {canApprove && r.status !== 'APPROVED' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setRowsStatus.mutate({ ids: [r.id], to: 'APPROVED' })}
                      >
                        Approve
                      </Button>
                    )}
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<Pencil className="h-3.5 w-3.5" />}
                        onClick={() => setEditing(r)}
                      >
                        Edit
                      </Button>
                    )}
                    {canEdit && r.status !== 'APPROVED' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={async () => {
                          if (
                            await confirmDialog({
                              title: 'Delete it',
                              message: 'It’s removed for good. Archive it instead to keep it.',
                              confirmLabel: 'Delete',
                              variant: 'danger',
                            })
                          ) {
                            remove.mutate(r.id);
                          }
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <ContentEditModal
          kind={kind}
          row={editing === 'new' ? null : editing}
          families={data?.families ?? {}}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void refresh();
          }}
        />
      )}
    </div>
  );
}
