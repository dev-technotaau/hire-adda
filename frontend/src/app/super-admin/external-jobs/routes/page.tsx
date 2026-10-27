'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Pause, Play, Plus } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { LegalBasis, PublishMode, RouteInput, SourceCategory } from '@/types/external-jobs';
import {
  Field,
  StatusBadge,
  T,
  T_DATA_TABLE,
  TableState,
  XJ,
  XjPage,
  fmtNum,
  inputCls,
  textareaCls,
  useAct,
  useCan,
} from '@/components/super-admin/external-jobs/ui';
import {
  CATEGORY_LABEL,
  LEGAL_BASIS_LABEL,
  PUBLISH_MODE_HINT,
  PUBLISH_MODE_LABEL,
  SOURCE_STATUS_LABEL,
  optionsOf,
} from '@/components/super-admin/external-jobs/labels';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';

const R = ROUTES.SUPER_ADMIN;

/** Routes R1–R6 and any route a super-admin adds (free-routes §3.13). */
export default function RoutesPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: [XJ, 'routes'],
    queryFn: () => xjService.routes(),
  });
  const { act, busy } = useAct();
  const { can } = useCan();
  const [creating, setCreating] = useState(false);

  async function togglePause(id: string, paused: boolean, label: string) {
    let reason: string | undefined;
    if (paused) {
      const r = await promptDialog({
        title: `Pause ${label}`,
        message:
          'Every source, board and operation under this route stops at the next dispatch. Live jobs stay until their staleness fuse soft-hides them.',
        label: 'Reason',
        confirmLabel: 'Pause route',
      });
      if (r === null) return;
      reason = r || undefined;
    }
    await act(`pause-${id}`, () => xjService.pauseRoute(id, paused, reason), {
      success: paused ? 'Route paused' : 'Route resumed',
    });
  }

  const rows = data ?? [];
  const columns: DataTableColumn<(typeof rows)[number]>[] = [
    {
      id: 'route',
      header: 'Route',
      value: (r) => `${r.key} — ${r.name}`,
      searchText: (r) => r.description,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <Link href={R.XJ_ROUTE(r.id)} className={T.link}>
            {r.key} — {r.name}
          </Link>
          {r.description && (
            <p className="mt-0.5 line-clamp-2 max-w-md text-xs text-[var(--text-secondary)]">
              {r.description}
            </p>
          )}
          {r.seeded && <span className="text-xs text-[var(--text-muted)]">Seeded</span>}
        </>
      ),
    },
    {
      id: 'legalBasis',
      header: 'Legal basis',
      type: 'enum',
      filter: true,
      value: (r) => LEGAL_BASIS_LABEL[r.legalBasis],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => LEGAL_BASIS_LABEL[r.legalBasis],
    },
    {
      id: 'publishMode',
      header: 'Publish mode',
      type: 'enum',
      filter: true,
      value: (r) => PUBLISH_MODE_LABEL[r.publishMode],
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => PUBLISH_MODE_LABEL[r.publishMode],
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      filter: true,
      value: (r) => r.status,
      exportValue: (r) => (r.pauseReason ? `${r.status} (${r.pauseReason})` : r.status),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          <StatusBadge value={r.status} />
          {r.pauseReason && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">{r.pauseReason}</p>
          )}
        </>
      ),
    },
    {
      id: 'sources',
      header: 'Sources',
      type: 'number',
      value: (r) => r.sources,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (
        <>
          {fmtNum(r.sources)}
          <div className="text-xs text-[var(--text-muted)]">
            {Object.entries(r.sourcesByStatus)
              .map(
                ([s, n]) =>
                  `${SOURCE_STATUS_LABEL[s as keyof typeof SOURCE_STATUS_LABEL] ?? s} ${n}`,
              )
              .join(' · ')}
          </div>
        </>
      ),
    },
    {
      id: 'live',
      header: 'Live jobs',
      type: 'number',
      value: (r) => r.live,
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => fmtNum(r.live),
    },
    {
      id: 'actions',
      header: '',
      label: 'Pause or resume',
      pin: 'end',
      headerClassName: T.th,
      cellClassName: `${T.td} text-right`,
      cell: (r) =>
        can(PERM.EXTERNAL_JOBS_ROUTES_PAUSE) &&
        (r.status === 'ACTIVE' ? (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Pause className="h-3.5 w-3.5" />}
            isLoading={busy === `pause-${r.id}`}
            onClick={() => togglePause(r.id, true, r.key)}
          >
            Pause
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Play className="h-3.5 w-3.5" />}
            isLoading={busy === `pause-${r.id}`}
            onClick={() => togglePause(r.id, false, r.key)}
          >
            Resume
          </Button>
        )),
    },
  ];
  return (
    <XjPage
      title="Routes"
      description="A route is a legal and commercial way in: its legal basis, publish mode and the defaults every source under it starts from."
      permission={PERM.EXTERNAL_JOBS_ROUTES_VIEW}
      actions={
        can(PERM.EXTERNAL_JOBS_ROUTES_CREATE) ? (
          <Button
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setCreating(true)}
          >
            Add route
          </Button>
        ) : null
      }
    >
      <DataTable
        id="xj-routes"
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        exportCsv="ingest-routes"
        searchPlaceholder="Search routes…"
        {...T_DATA_TABLE}
        renderBodyState={(colSpan) =>
          (isLoading || error || rows.length === 0) && (
            <TableState
              colSpan={colSpan}
              loading={isLoading}
              error={error}
              empty={!rows.length}
              emptyText="No routes yet."
            />
          )
        }
      />
      {creating && <RouteCreateModal onClose={() => setCreating(false)} />}
    </XjPage>
  );
}

function RouteCreateModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { act, busy } = useAct();
  const [form, setForm] = useState<RouteInput>({
    key: '',
    name: '',
    description: '',
    legalBasis: 'PUBLISHER_AGREEMENT',
    publishMode: 'REVIEW_FIRST',
  });
  const set = <K extends keyof RouteInput>(k: K, v: RouteInput[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    const created = await act(
      'create',
      () =>
        xjService.createRoute({
          ...form,
          key: form.key.trim().toLowerCase(),
          description: form.description?.trim() || undefined,
        }),
      { success: 'Route added' },
    );
    if (created) router.push(R.XJ_ROUTE(created.id));
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Add a route"
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy === 'create'}
            disabled={form.key.trim().length < 2 || form.name.trim().length < 2}
            onClick={submit}
          >
            Add route
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Key" hint="Lower-case letters, digits and hyphens, e.g. r7-partner-feeds.">
          <input
            className={inputCls}
            value={form.key}
            onChange={(e) => set('key', e.target.value)}
          />
        </Field>
        <Field label="Name">
          <input
            className={inputCls}
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
          />
        </Field>
        <Field label="Description" className="sm:col-span-2">
          <textarea
            rows={3}
            className={textareaCls}
            value={form.description ?? ''}
            onChange={(e) => set('description', e.target.value)}
          />
        </Field>
        <Field label="Legal basis">
          <Select
            value={form.legalBasis}
            onChange={(v) => set('legalBasis', v as LegalBasis)}
            options={optionsOf(LEGAL_BASIS_LABEL)}
          />
        </Field>
        <Field label="Category (optional)" hint="Sources may set their own.">
          <Select
            value={form.category ?? ''}
            onChange={(v) => set('category', (v || undefined) as SourceCategory | undefined)}
            options={[{ value: '', label: 'None' }, ...optionsOf(CATEGORY_LABEL)]}
          />
        </Field>
        <Field
          label="Publish mode"
          hint={form.publishMode ? PUBLISH_MODE_HINT[form.publishMode] : undefined}
        >
          <Select
            value={form.publishMode ?? 'REVIEW_FIRST'}
            onChange={(v) => set('publishMode', v as PublishMode)}
            options={optionsOf(PUBLISH_MODE_LABEL)}
          />
        </Field>
        <Field label="Sort order">
          <input
            type="number"
            min={0}
            max={1000}
            className={inputCls}
            value={form.sortOrder ?? ''}
            placeholder="100"
            onChange={(e) =>
              set('sortOrder', e.target.value === '' ? undefined : Number(e.target.value))
            }
          />
        </Field>
      </div>
      <p className="mt-4 text-xs text-[var(--text-muted)]">
        Set the defaults its sources start from (caps, surfaces, SEO, expiry…) on the route&apos;s
        page once it exists.
      </p>
    </Modal>
  );
}
