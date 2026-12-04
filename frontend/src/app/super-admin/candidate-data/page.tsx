'use client';

/**
 * The candidate data desk (9 Nov 2026).
 *
 * Find Hire Adda's candidates (name, skills, places, experience, notice,
 * education, activity...), tick some or take everyone who matches, choose the
 * details, and take them offline: Excel, CSV, JSON, PDF or a bundle of CVs.
 * Ticked candidates can also go straight onto an Assisted Hiring shortlist.
 *
 * Permissions (Candidate data): `view` the search, `private` contact details,
 * salary and personal details, `export` data files, `cvs` CV bundles. The
 * built-in role is Candidate Data Specialist. The backend is
 * backend/src/candidate-data; every search and export is in the audit log.
 */

import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { DatabaseZap, Headphones, Loader2, ShieldCheck, X } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Button from '@/components/ui/Button';
import Filters from '@/components/super-admin/candidate-data/Filters';
import Results from '@/components/super-admin/candidate-data/Results';
import ExportPanel from '@/components/super-admin/candidate-data/ExportPanel';
import AssistedHiringModal from '@/components/super-admin/candidate-data/AssistedHiringModal';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { candidateDataService } from '@/services/candidate-data.service';
import type { CandidateFilters, CandidateSort, DeskRow } from '@/types/candidate-data';

const NAMES_SHOWN = 12;

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function CandidateDataPage() {
  const { can } = usePermissions();
  const [filters, setFilters] = useState<CandidateFilters>({});
  const [sort, setSort] = useState<CandidateSort>('recent');
  const [pageSize, setPageSize] = useState(25);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<Map<string, DeskRow>>(() => new Map());
  const [assistedOpen, setAssistedOpen] = useState(false);
  const applied = useDebounced(filters, 400);

  // A page number belongs to one search: new filters, order or page size
  // start again at page 1 (worked out here, so no request goes out for the
  // old page number with the new filters)
  const searchId = JSON.stringify([applied, sort, pageSize]);
  const [paging, setPaging] = useState({ searchId, page: 1 });
  const page = paging.searchId === searchId ? paging.page : 1;
  const setPage = (next: number) => setPaging({ searchId, page: next });

  const options = useQuery({
    queryKey: ['candidate-data', 'options'],
    queryFn: () => candidateDataService.options(),
    staleTime: 10 * 60_000,
  });

  const search = useQuery({
    queryKey: ['candidate-data', 'search', applied, sort, page, pageSize],
    queryFn: () => candidateDataService.search(applied, sort, page, pageSize),
    enabled: options.isSuccess,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const selectedRows = useMemo(() => [...selected.values()], [selected]);
  const selectedIds = useMemo(() => [...selected.keys()], [selected]);

  const toggle = (row: DeskRow, on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (on) next.set(row.userId, row);
      else next.delete(row.userId);
      return next;
    });

  const togglePage = (rows: DeskRow[], on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      for (const r of rows) {
        if (on) next.set(r.userId, r);
        else next.delete(r.userId);
      }
      return next;
    });

  const canAssisted = can(PERM.ASSISTED_HIRING_VIEW) && can(PERM.ASSISTED_HIRING_PROFILES_ADD);
  // The filters typed are still waiting to be applied
  const settling = filters !== applied;

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.CANDIDATE_DATA_VIEW}
    >
      <div className="space-y-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <DatabaseZap className="h-6 w-6 text-[var(--primary)]" aria-hidden="true" />
            Candidate data
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
            Find Hire Adda’s candidates, choose who and which details, and take them offline as
            Excel, CSV, JSON, PDF or a bundle of CVs, or add them to an Assisted Hiring shortlist.
            Searches and exports are recorded in the audit log.
          </p>
        </div>

        {options.isLoading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white py-16 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin" /> Loading…
          </div>
        ) : options.isError || !options.data ? (
          <div className="text-error rounded-xl border border-[var(--border)] bg-white p-6 text-sm">
            The candidate data desk couldn’t be loaded. Refresh the page to try again.
          </div>
        ) : (
          <>
            <Filters
              options={options.data}
              value={filters}
              onChange={setFilters}
              sort={sort}
              onSort={setSort}
              open={filtersOpen}
              onToggle={() => setFiltersOpen((o) => !o)}
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                {search.data ? (
                  <>
                    <strong className="text-[var(--text)]">
                      {search.data.total.toLocaleString('en-IN')}
                    </strong>
                    candidate{search.data.total === 1 ? '' : 's'} match
                  </>
                ) : (
                  'Counting…'
                )}
                {(search.isFetching || settling) && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="Updating" />
                )}
              </p>
              {!options.data.can.private && (
                <p className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Contact details, salary and personal details are hidden (they need the “Private
                  details” permission).
                </p>
              )}
            </div>

            {selected.size > 0 && (
              <div className="sticky top-2 z-10 space-y-2 rounded-xl border border-blue-200 bg-blue-50 p-3 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-[var(--text)]">
                    {selected.size.toLocaleString('en-IN')} ticked
                    <span className="font-normal text-[var(--text-muted)]">
                      {' '}
                      (kept while you search: find more by name and tick them too)
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {canAssisted && (
                      <Button
                        size="sm"
                        onClick={() => setAssistedOpen(true)}
                        leftIcon={<Headphones className="h-4 w-4" />}
                      >
                        Add to Assisted Hiring
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelected(new Map())}
                      leftIcon={<X className="h-4 w-4" />}
                    >
                      Clear
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedRows.slice(0, NAMES_SHOWN).map((r) => (
                    <span
                      key={r.userId}
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-xs text-[var(--text)] shadow-sm"
                    >
                      {r.name ?? 'No name'}
                      <button
                        type="button"
                        onClick={() => toggle(r, false)}
                        className="tap-area text-[var(--text-muted)] hover:text-[var(--text)]"
                        aria-label={`Untick ${r.name ?? 'candidate'}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  {selected.size > NAMES_SHOWN && (
                    <span className="px-1 py-0.5 text-xs text-[var(--text-muted)]">
                      +{(selected.size - NAMES_SHOWN).toLocaleString('en-IN')} more
                    </span>
                  )}
                </div>
              </div>
            )}

            <Results
              data={search.data}
              loading={search.isLoading}
              failed={search.isError}
              selected={selected}
              onToggle={toggle}
              onTogglePage={togglePage}
              canOpen={can(PERM.USERS_CANDIDATES_VIEW)}
              page={page}
              pageSize={pageSize}
              onPage={setPage}
              onPageSize={setPageSize}
            />

            <ExportPanel
              options={options.data}
              filters={applied}
              sort={sort}
              total={search.data?.total}
              selectedIds={selectedIds}
            />

            {canAssisted && (
              <AssistedHiringModal
                isOpen={assistedOpen}
                onClose={() => setAssistedOpen(false)}
                candidates={selectedRows}
                onAdded={(ids) =>
                  setSelected((prev) => {
                    const next = new Map(prev);
                    for (const id of ids) next.delete(id);
                    return next;
                  })
                }
              />
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
