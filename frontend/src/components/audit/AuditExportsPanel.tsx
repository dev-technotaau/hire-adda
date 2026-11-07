'use client';

import { useQuery } from '@tanstack/react-query';
import { Download, FileDown } from 'lucide-react';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/utils';
import { auditService } from '@/services/audit.service';
import type { AuditExport } from '@/types/audit';

const STATUS: Record<
  AuditExport['status'],
  { label: string; variant: 'success' | 'info' | 'warning' | 'error' | 'neutral' }
> = {
  QUEUED: { label: 'Waiting', variant: 'info' },
  RUNNING: { label: 'Being written', variant: 'info' },
  READY: { label: 'Ready', variant: 'success' },
  FAILED: { label: 'Failed', variant: 'error' },
  EXPIRED: { label: 'Expired', variant: 'neutral' },
};

/** The exports asked for: progress, download, and each file's SHA-256 for an auditor to check. */
export default function AuditExportsPanel() {
  const { data = [], isLoading } = useQuery({
    queryKey: ['admin', 'audit', 'exports'],
    queryFn: () => auditService.exports(),
    // While one is being written, follow it
    refetchInterval: (q) =>
      (q.state.data as AuditExport[] | undefined)?.some(
        (e) => e.status === 'QUEUED' || e.status === 'RUNNING',
      )
        ? 5_000
        : false,
  });

  const download = async (id: string) => {
    try {
      await auditService.downloadExport(id);
    } catch {
      showToast.error('The export could not be downloaded.');
    }
  };

  return (
    <Card padding="sm">
      <div className="flex items-center gap-2 px-3 pt-3">
        <FileDown className="h-4 w-4 text-[var(--text-muted)]" />
        <p className="text-sm font-medium text-[var(--text)]">Exports</p>
        <span className="text-xs text-[var(--text-muted)]">
          Up to 2,000 entries download at once; more are written in the background. Files are kept 7
          days. Asking for one and downloading it are both audited.
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-[var(--text-secondary)]">
            <tr>
              <th className="px-3 py-2">Asked for</th>
              <th className="px-3 py-2">Format</th>
              <th className="px-3 py-2 text-right">Entries</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">SHA-256</th>
              <th className="px-3 py-2">Until</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {isLoading && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-[var(--text-muted)]">
                  Loading…
                </td>
              </tr>
            )}
            {data.map((e) => (
              <tr key={e.id}>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  {formatDate(e.createdAt, 'MMM dd, yyyy HH:mm')}
                </td>
                <td className="px-3 py-1.5 uppercase">{e.format}</td>
                <td className="px-3 py-1.5 text-right">
                  {e.rowCount?.toLocaleString('en-IN') ?? '-'}
                </td>
                <td className="px-3 py-1.5">
                  <Tooltip content={e.error ?? STATUS[e.status].label}>
                    <Badge variant={STATUS[e.status].variant} size="sm">
                      {STATUS[e.status].label}
                    </Badge>
                  </Tooltip>
                </td>
                <td className="px-3 py-1.5 font-mono text-xs">
                  {e.sha256 ? (
                    <Tooltip content={e.sha256}>
                      <span>{e.sha256.slice(0, 16)}…</span>
                    </Tooltip>
                  ) : (
                    '-'
                  )}
                </td>
                <td className="px-3 py-1.5 text-xs whitespace-nowrap">
                  {e.expiresAt ? formatDate(e.expiresAt, 'MMM dd, yyyy') : '-'}
                </td>
                <td className="px-3 py-1.5 text-right">
                  {e.status === 'READY' && (
                    <Button size="sm" variant="outline" onClick={() => download(e.id)}>
                      <Download className="h-3.5 w-3.5" /> Download
                    </Button>
                  )}
                </td>
              </tr>
            ))}
            {!isLoading && data.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-[var(--text-muted)]">
                  No exports yet: use Export on the Entries tab.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
