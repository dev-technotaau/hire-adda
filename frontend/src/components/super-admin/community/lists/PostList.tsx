'use client';

import { useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Download, FilePlus2, Inbox, RotateCcw, SearchX } from 'lucide-react';
import Button, { buttonVariants } from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { DataTable, STANDARD_TABLE, standardColumns } from '@/components/ui/data-table';
import EmptyState from '@/components/ui/EmptyState';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { useBulkSelect } from '@/hooks/use-bulk-select';
import { usePermissions } from '@/hooks/use-permissions';
import { errorMessage } from '@/lib/api';
import { fileDateStamp, saveFile } from '@/lib/save-file';
import { cn } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import type { PostStatus } from '@/types/community-admin';
import { BottomBarSpace } from '../BottomBar';
import { COMMUNITY_KEYS } from '../keys';
import { bulkActionsFor, type ListAction } from './actions';
import { listColumns } from './columns';
import ListControls from './ListControls';
import { ExportDialog } from './ListDialogs';
import { SelectionBar, SelectionRow } from './SelectionBar';
import StaffPostCard from './StaffPostCard';
import { usePostActions } from './use-post-actions';
import { usePostList } from './use-post-list';

/**
 * One of the panel's lists of posts (docs/community-feed/PLAN.md 6.5): Feed,
 * Scheduled, Drafts, Archive and Trash. They're the same list, with the
 * actions that fit each.
 */

/** The most posts an export or a bulk action covers (backend list.ts) */
const MAX_SELECTED = 1_000;

export interface ListPage {
  status: PostStatus;
  title: string;
  about: string;
  /** With nothing in it, and nothing narrowing it down */
  empty: { title: string; about: string };
}

export function CreatePostLink({ className }: { className?: string }) {
  const { can } = usePermissions();
  if (!can(PERM.COMMUNITY_POSTS_CREATE)) return null;
  return (
    <Link
      href={ROUTES.SUPER_ADMIN.COMMUNITY.NEW}
      className={cn(buttonVariants({ variant: 'primary' }), className)}
    >
      <FilePlus2 className="h-4 w-4" aria-hidden="true" /> Create post
    </Link>
  );
}

export function ListHeader({
  title,
  about,
  children,
}: {
  title: string;
  about: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-[var(--text)]">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">{about}</p>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export default function PostList({
  page,
  aside,
}: {
  page: ListPage;
  /** Between the header and the list: the Scheduled page's list or calendar switch */
  aside?: ReactNode;
}) {
  const { status } = page;
  const { can } = usePermissions();
  const list = usePostList(status);
  const { rows, total, view } = list;
  const selection = useBulkSelect();
  const listRef = useRef<HTMLDivElement>(null);
  const [choosing, setChoosing] = useState(false);
  const [cap, setCap] = useState<{ max: number; total: number } | null>(null);
  const [exporting, setExporting] = useState<'chosen' | 'all' | null>(null);

  const editor = useQuery({
    queryKey: COMMUNITY_KEYS.editor,
    queryFn: communityAdmin.editor,
    staleTime: 60_000,
  });

  const clearSelection = () => {
    selection.clear();
    setCap(null);
  };
  const actions = usePostActions({
    setup: editor.data?.setup ?? null,
    publishers: editor.data?.publishers ?? [],
    // Most have left this list, and the rest are done
    onChanged: (ids) => {
      selection.setPage(ids, false);
      setCap(null);
    },
  });

  const bulk = bulkActionsFor(status, can);
  const canExport = can(PERM.COMMUNITY_POSTS_EXPORT);
  const selectable = bulk.length > 0 || canExport;
  const pageIds = rows.map((row) => row.id);

  const selectAll = async () => {
    setChoosing(true);
    try {
      const found = await communityAdmin.ids(list.query);
      selection.setPage(found.ids, true);
      setCap(found.total > found.ids.length ? { max: found.max, total: found.total } : null);
    } catch (err) {
      showToast.error(errorMessage(err, 'They couldn’t be selected. Please try again.'));
    } finally {
      setChoosing(false);
    }
  };

  const startBulk = (action: ListAction) => {
    if (selection.count > MAX_SELECTED) {
      showToast.error(`Choose up to ${MAX_SELECTED.toLocaleString('en-IN')} posts at a time`);
      return;
    }
    actions.start(action, {
      status,
      ids: selection.ids,
      rows: rows.filter((row) => selection.isSelected(row.id)),
    });
  };

  const exportPosts = async (contacts: boolean) => {
    const file = await communityAdmin.exportCsv({
      filters: list.query,
      ids: exporting === 'chosen' ? selection.ids : null,
      contacts,
    });
    saveFile(file, `community-${page.title.toLowerCase()}-${fileDateStamp()}.csv`);
    showToast.success('Exported');
  };

  const body = () => {
    if (list.loading) {
      return (
        <div className="space-y-4" role="status">
          <span className="sr-only">Loading posts</span>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} variant="rect" height={220} />
          ))}
        </div>
      );
    }
    if (list.error) {
      return (
        <Card>
          <div role="alert">
            <EmptyState
              icon={RotateCcw}
              title="The posts couldn’t be loaded"
              description={errorMessage(list.error, 'Check your connection, then try again.')}
              action={
                <Button
                  leftIcon={<RotateCcw className="h-4 w-4" />}
                  onClick={() => void list.refetch()}
                >
                  Try again
                </Button>
              }
            />
          </div>
        </Card>
      );
    }
    if (rows.length === 0) {
      return (
        <Card>
          {list.narrowed ? (
            <EmptyState
              icon={SearchX}
              title="No posts match"
              description="Try other words, or take off a filter."
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    list.clear();
                    clearSelection();
                  }}
                >
                  Clear search and filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={Inbox}
              title={page.empty.title}
              description={page.empty.about}
              action={<CreatePostLink />}
            />
          )}
        </Card>
      );
    }
    return (
      <>
        {selectable && (
          <SelectionRow
            selection={selection}
            pageIds={pageIds}
            total={total}
            narrowed={list.narrowed}
            choosing={choosing}
            cap={cap}
            onSelectAll={() => void selectAll()}
          />
        )}
        <div
          // What's on screen is from before the last change: it's about to be replaced
          className={cn('transition-opacity', list.updating && 'opacity-60')}
          aria-busy={list.updating}
        >
          {view === 'table' ? (
            <Card padding="sm">
              <DataTable
                id={`community-${status.toLowerCase()}`}
                data={rows}
                columns={standardColumns(
                  listColumns({ status, selection: selectable ? selection : null, actions }),
                )}
                rowKey={(row) => row.id}
                mode="server"
                serverSort={{ value: list.sort, onChange: list.setSort }}
                exportCsv={false}
                {...STANDARD_TABLE}
              />
            </Card>
          ) : (
            <ul className="space-y-4">
              {rows.map((row) => (
                <li key={row.id}>
                  <StaffPostCard
                    row={row}
                    actions={actions}
                    selected={selection.isSelected(row.id)}
                    onSelect={selectable ? selection.toggle : undefined}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        <Pagination
          currentPage={list.page}
          totalPages={list.pages}
          totalItems={total}
          pageSize={list.pageSize}
          onPageChange={(next) => {
            list.setPage(next);
            listRef.current?.scrollIntoView({ block: 'start' });
          }}
          onPageSizeChange={list.setPageSize}
        />
      </>
    );
  };

  return (
    <div className="space-y-5">
      <ListHeader title={page.title} about={page.about}>
        {canExport && total > 0 && (
          <Button
            variant="outline"
            className="bg-white"
            leftIcon={<Download className="h-4 w-4" />}
            onClick={() => setExporting('all')}
          >
            {list.narrowed ? 'Export these' : 'Export'}
          </Button>
        )}
        <CreatePostLink />
      </ListHeader>
      {aside}
      <div ref={listRef} className="scroll-mt-24 space-y-4">
        <ListControls list={list} onChange={clearSelection} />
        <p aria-live="polite" className="text-sm text-[var(--text-secondary)]">
          {list.loading || list.error
            ? ''
            : `${total.toLocaleString('en-IN')} ${total === 1 ? 'post' : 'posts'}${
                list.narrowed ? (total === 1 ? ' matches' : ' match') : ''
              }`}
        </p>
        {body()}
        {/* Room to scroll the last post clear of the bar */}
        {selection.count > 0 && <BottomBarSpace />}
      </div>

      <SelectionBar
        listRef={listRef}
        status={status}
        count={selection.count}
        actions={bulk}
        onAction={startBulk}
        onExport={canExport ? () => setExporting('chosen') : undefined}
        onClear={clearSelection}
        disabled={actions.running}
      />
      {exporting && (
        <ExportDialog
          count={exporting === 'chosen' ? selection.count : total}
          max={MAX_SELECTED}
          onExport={exportPosts}
          onClose={() => setExporting(null)}
        />
      )}
      {actions.dialogs}
    </div>
  );
}
