'use client';

/**
 * Suggestion lists (11 Nov 2026): every list behind a typed field (skills,
 * places, job titles, schools, companies…), whoever brought each entry in
 * (the starter lists, admins, people's profiles and jobs, job feeds), with
 * who uses it and whether it's offered to everyone. Review what people
 * added, approve, reject, merge spellings, rename, pin, add and delete, and
 * edit the contextual lists the forms show first.
 *
 * Permission `suggestions.view` (and review, edit, delete, records, rebuild
 * for the actions). Backend: backend/src/services/suggestions.
 */

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ListChecks, Loader2, Plus, RefreshCw } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Tabs from '@/components/ui/Tabs';
import { showToast } from '@/components/ui/Toast';
import EntriesPanel from '@/components/super-admin/suggestions/EntriesPanel';
import GroupsPanel from '@/components/super-admin/suggestions/GroupsPanel';
import { AddEntriesDialog } from '@/components/super-admin/suggestions/Dialogs';
import {
  ListsPanel,
  OverviewCards,
  PlaceSearchNote,
  RebuildNote,
} from '@/components/super-admin/suggestions/Overview';
import { errorOf } from '@/components/super-admin/suggestions/labels';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { useRememberAddress, useUrlParam } from '@/hooks/use-url-state';
import { suggestionsAdminService as svc } from '@/services/suggestions-admin.service';

const TABS = [
  { key: 'review', label: 'Review' },
  { key: 'entries', label: 'All entries' },
  { key: 'lists', label: 'Lists' },
  { key: 'contextual', label: 'Contextual lists' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

export default function SuggestionListsPage() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  // An entry's "Back" link returns to the list as it was left
  useRememberAddress();
  const [tab, setTab] = useUrlParam<TabKey>(
    'tab',
    'review',
    TABS.map((t) => t.key),
  );
  const [, setReviewList] = useUrlParam('review.list', '');
  const [, setEntriesList] = useUrlParam('entries.list', '');
  const [adding, setAdding] = useState(false);
  const [confirmRebuild, setConfirmRebuild] = useState(false);

  const overview = useQuery({
    queryKey: ['suggestions-admin', 'overview'],
    queryFn: () => svc.overview(),
    staleTime: 15_000,
    // While a rebuild runs, watch it
    refetchInterval: (q) => {
      const state = q.state.data?.rebuild.current?.state;
      return state === 'queued' || state === 'running' ? 10_000 : false;
    },
  });
  const lists = overview.data?.lists ?? [];
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['suggestions-admin', 'overview'] });
    qc.invalidateQueries({ queryKey: ['nav-counters'] });
  };

  async function rebuild() {
    try {
      const r = await svc.rebuild();
      showToast.success(
        r.queued
          ? 'Rebuild started: every profile, company and open job is read again'
          : 'A rebuild is already running',
      );
      refresh();
    } catch (err) {
      showToast.error(errorOf(err).message);
    } finally {
      setConfirmRebuild(false);
    }
  }

  const openList = (list: string, view: 'review' | 'entries') => {
    if (view === 'review') setReviewList(list);
    else setEntriesList(list);
    setTab(view);
  };

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.SUGGESTIONS_VIEW}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
              <ListChecks className="h-6 w-6 text-[var(--primary)]" aria-hidden />
              Suggestion lists
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
              The values every typed field suggests: skills, places, job titles, schools, companies
              and the rest. A value someone types that no list has is saved on their record and
              offered to others once {overview.data?.liveRule.people ?? 2} people or an open job use
              it, or once you approve it.
            </p>
            {overview.data && (
              <div className="mt-1">
                <RebuildNote status={overview.data.rebuild} />
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {can(PERM.SUGGESTIONS_REBUILD) && (
              <Button
                variant="outline"
                leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={() => setConfirmRebuild(true)}
              >
                Rebuild now
              </Button>
            )}
            {can(PERM.SUGGESTIONS_EDIT) && (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
                Add entries
              </Button>
            )}
          </div>
        </div>

        {overview.isLoading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white py-10 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Counting…
          </div>
        ) : overview.data ? (
          <>
            <OverviewCards data={overview.data} onReview={() => setTab('review')} />
            {/* The place search's own numbers: its places aren't in these lists */}
            {overview.data.placeSearch && <PlaceSearchNote counts={overview.data.placeSearch} />}
          </>
        ) : (
          <div className="text-error rounded-xl border border-[var(--border)] bg-white p-6 text-sm">
            The lists couldn’t be loaded. Refresh the page to try again.
          </div>
        )}

        <Tabs tabs={[...TABS]} activeTab={tab} onChange={(k) => setTab(k as TabKey)} />

        {tab === 'review' && (
          <div className="space-y-3">
            <p className="text-sm text-[var(--text-secondary)]">
              Values people typed that no list had. Approve one to offer it to everyone, reject it
              to offer it to no one (it stays on the records that hold it), or merge it into the
              entry it’s another spelling of.
            </p>
            <EntriesPanel
              mode="review"
              lists={lists}
              livePeople={overview.data?.liveRule.people ?? 2}
              onChanged={refresh}
            />
          </div>
        )}
        {tab === 'entries' && (
          <EntriesPanel
            mode="all"
            lists={lists}
            livePeople={overview.data?.liveRule.people ?? 2}
            onChanged={refresh}
          />
        )}
        {tab === 'lists' && <ListsPanel lists={lists} onOpen={openList} />}
        {tab === 'contextual' && <GroupsPanel onChanged={refresh} />}
      </div>

      <AddEntriesDialog
        isOpen={adding}
        onClose={() => setAdding(false)}
        lists={lists.map((l) => ({ list: l.list, label: l.label }))}
        onDone={() => {
          qc.invalidateQueries({ queryKey: ['suggestions-admin'] });
          refresh();
        }}
      />
      <ConfirmDialog
        isOpen={confirmRebuild}
        onClose={() => setConfirmRebuild(false)}
        onConfirm={rebuild}
        title="Rebuild the lists now"
        message="Every candidate profile, company and open job is read again, every entry recounted, and the suggestions search rebuilt with no downtime. It also runs every night at 3:00 IST. It can take a few minutes."
        confirmLabel="Rebuild"
        variant="warning"
      />
    </DashboardLayout>
  );
}
