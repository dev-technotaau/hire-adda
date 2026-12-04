'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { AtSign, Phone, RotateCcw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { promptDialog } from '@/components/ui/dialog-service';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/community/india-time';
import { communityAdmin } from '@/services/community-admin.service';
import type { BlockedDetail } from '@/types/community-admin';
import { COMMUNITY_KEYS } from '../keys';

const PAGE_SIZE = 10;

/**
 * Numbers and emails that can't be posted again (docs/community-feed/PLAN.md
 * 8). Only a scrambled code of each is kept, with a hint to recognise it by.
 */
export default function BlockedList() {
  const client = useQueryClient();
  const { can } = usePermissions();
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [...COMMUNITY_KEYS.blocked, page],
    queryFn: () => communityAdmin.blocked(page, PAGE_SIZE),
    placeholderData: keepPreviousData,
  });

  const unblock = async (detail: BlockedDetail) => {
    const reason = await promptDialog({
      title: `Unblock the ${detail.kind === 'PHONE' ? 'number' : 'email'} (${detail.hint})?`,
      message:
        'It can then be posted again. Your reason is kept in the audit log, so don’t write anyone’s details there.',
      label: 'Why?',
      confirmLabel: 'Unblock',
      required: true,
    });
    if (!reason) return;
    if (reason.trim().length < 3) {
      showToast.error('Say why, in a few words');
      return;
    }
    setBusy(detail.id);
    try {
      await communityAdmin.unblock(detail.id, reason.trim());
      showToast.success('It can be posted again');
    } catch (err) {
      showToast.error(errorMessage(err, 'It couldn’t be unblocked. Please try again.'));
    } finally {
      setBusy(null);
      void client.invalidateQueries({ queryKey: COMMUNITY_KEYS.blocked });
    }
  };

  const body = () => {
    if (isLoading) return <Skeleton variant="text" lines={3} />;
    if (!data) {
      return (
        <div role="alert" className="space-y-3 text-sm text-[var(--text-secondary)]">
          <p>{errorMessage(error, 'The list couldn’t be loaded.')}</p>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        </div>
      );
    }
    if (data.total === 0) {
      return <p className="text-sm text-[var(--text-secondary)]">Nothing is blocked.</p>;
    }
    return (
      <div className="space-y-4">
        <ul className="divide-y divide-[var(--border)]">
          {data.rows.map((detail) => {
            const Icon = detail.kind === 'PHONE' ? Phone : AtSign;
            return (
              <li
                key={detail.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 text-sm first:pt-0"
              >
                <Icon
                  className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1 basis-40">
                  <p className="font-medium [overflow-wrap:anywhere] text-[var(--text)]">
                    {detail.kind === 'PHONE' ? 'Number that ' : ''}
                    {detail.hint}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Blocked {shortDate(detail.createdAt)}
                    {detail.by ? ` by ${detail.by.name}` : ''}
                  </p>
                </div>
                {can(PERM.COMMUNITY_REPORTS_RESOLVE) && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="min-h-11 sm:min-h-9"
                    isLoading={busy === detail.id}
                    onClick={() => void unblock(detail)}
                  >
                    Unblock<span className="sr-only"> ({detail.hint})</span>
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        <Pagination
          currentPage={data.page}
          totalPages={Math.ceil(data.total / PAGE_SIZE)}
          onPageChange={setPage}
          totalItems={data.total}
          pageSize={PAGE_SIZE}
        />
      </div>
    );
  };

  return (
    <Card>
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[var(--text)]">Blocked numbers and emails</h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Posts with these can’t be published. Staff can block them when they remove someone’s
          details. Only a scrambled code of each is kept.
        </p>
        {body()}
      </section>
    </Card>
  );
}
