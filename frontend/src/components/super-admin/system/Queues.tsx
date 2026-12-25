'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import { Panel, Quiet } from '@/components/staff-dashboard/pieces';
import { ago, count } from '@/components/staff-dashboard/words';
import { TableFrame, td, tdNum, th, thNum } from '@/components/super-admin/visits/viz';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { systemService } from '@/services/staff-dashboard.service';
import type { QueueSnapshot } from '@/types/staff-dashboard';
import { queueLabel } from './names';

const busy = (q: QueueSnapshot) =>
  !q.reachable || q.waiting > 0 || q.active > 0 || q.delayed > 0 || q.failed > 0;

/** The background jobs: what waits, what runs, and what failed */
export default function Queues({ queues }: { queues: QueueSnapshot[] }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const sorted = [...queues].sort(
    (a, b) => b.failed - a.failed || b.waiting - a.waiting || a.name.localeCompare(b.name),
  );
  const shown = all ? sorted : sorted.filter(busy);
  const idle = queues.length - queues.filter(busy).length;

  return (
    <Panel
      title="Background jobs"
      note="Emails, messages, resume reading, scheduled work and the rest, each in its own queue"
    >
      {shown.length === 0 ? (
        <Quiet>Every queue is empty, with nothing failed.</Quiet>
      ) : (
        <TableFrame minWidth={420}>
          <thead className="bg-[var(--bg-secondary)]">
            <tr>
              <th className={th}>Queue</th>
              {/* First, so a phone shows it without a swipe */}
              <th className={thNum}>Failed</th>
              <th className={thNum}>Waiting</th>
              <th className={thNum}>Running</th>
              <th className={thNum}>For later</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((q) => (
              <tr key={q.name} className="border-t border-[var(--border)]">
                <td className={td}>{queueLabel(q.name)}</td>
                {q.reachable ? (
                  <>
                    <td className={tdNum}>
                      {q.failed > 0 ? (
                        <button
                          type="button"
                          onClick={() => setOpen(q.name)}
                          className="text-error font-medium hover:underline"
                          aria-label={`${count(q.failed)} failed in ${queueLabel(q.name)}: see why`}
                        >
                          {count(q.failed)}
                        </button>
                      ) : (
                        '0'
                      )}
                    </td>
                    <td className={tdNum}>{count(q.waiting)}</td>
                    <td className={tdNum}>{count(q.active)}</td>
                    <td className={tdNum}>{count(q.delayed)}</td>
                  </>
                ) : (
                  <td className={`${td} text-right text-[var(--text-muted)]`} colSpan={4}>
                    Couldn’t be read
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </TableFrame>
      )}
      {idle > 0 && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="text-primary mt-3 text-xs font-medium hover:underline"
        >
          {all ? 'Hide the empty ones' : `Show the ${idle} empty ones too`}
        </button>
      )}
      {open && <Failures queue={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

function Failures({ queue, onClose }: { queue: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const key = ['system', 'queue-failures', queue];
  const { data, isLoading, isError } = useQuery({
    queryKey: key,
    queryFn: () => systemService.queueFailures(queue),
  });
  const retry = useMutation({
    mutationFn: (jobId: string) => systemService.retryJob(queue, jobId),
    onSuccess: () => {
      showToast.success('Back in its queue: it runs again now');
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ['system', 'report'] });
    },
    onError: (err) => showToast.error(errorMessage(err)),
  });

  return (
    <Modal isOpen onClose={onClose} title={`${queueLabel(queue)}: what failed`} size="lg">
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} variant="rect" height={56} />
          ))}
        </div>
      ) : isError ? (
        <Quiet>Couldn’t read the failures right now.</Quiet>
      ) : !data?.length ? (
        <Quiet>Nothing is in the failed list any more.</Quiet>
      ) : (
        <>
          <p className="mb-3 text-sm text-[var(--text-secondary)]">
            The latest {data.length}. Running one again does what it was for: an email job sends its
            email.
          </p>
          <ul className="divide-y divide-[var(--border)]">
            {data.map((job) => (
              <li
                key={job.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text)]">{queueLabel(job.name)}</p>
                  <p className="text-xs [overflow-wrap:anywhere] text-[var(--text-secondary)]">
                    {job.reason}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {job.failedAt ? ago(job.failedAt) : 'Time not known'}, after {job.attempts}{' '}
                    {job.attempts === 1 ? 'try' : 'tries'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => retry.mutate(job.id)}
                  isLoading={retry.isPending && retry.variables === job.id}
                  disabled={retry.isPending}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Run again
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
