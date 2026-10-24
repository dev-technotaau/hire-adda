'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Pause, Play, Plus, Save, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { promptDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { LegalBasis, PublishMode, SourceCategory } from '@/types/external-jobs';
import {
  ErrorBox,
  Field,
  Loading,
  Notice,
  Section,
  StatusBadge,
  T,
  XJ,
  XjPage,
  fmtAgo,
  fmtDateTime,
  fmtNum,
  inputCls,
  textareaCls,
  useAct,
  useCan,
} from '@/components/super-admin/external-jobs/ui';
import {
  FieldPolicyEditor,
  PolicyEditor,
} from '@/components/super-admin/external-jobs/PolicyEditor';
import {
  CATEGORY_LABEL,
  LEGAL_BASIS_LABEL,
  MEDIUM_LABEL,
  PUBLISH_MODE_HINT,
  PUBLISH_MODE_LABEL,
  optionsOf,
} from '@/components/super-admin/external-jobs/labels';

const R = ROUTES.SUPER_ADMIN;

export default function RouteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const {
    data: route,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: [XJ, 'route', id],
    queryFn: () => xjService.route(id),
  });
  const { act, busy } = useAct();
  const { can } = useCan();
  const canEdit = can(PERM.EXTERNAL_JOBS_ROUTES_EDIT);

  const [form, setForm] = useState({
    name: '',
    description: '',
    legalBasis: 'PUBLISHER_AGREEMENT' as LegalBasis,
    category: '' as SourceCategory | '',
    publishMode: 'REVIEW_FIRST' as PublishMode,
    sortOrder: 0,
  });
  // The loaded (or saved) route comes back as a new object: start the form from it.
  const [base, setBase] = useState<typeof route>(undefined);
  if (route && base !== route) {
    setBase(route);
    setForm({
      name: route.name,
      description: route.description ?? '',
      legalBasis: route.legalBasis,
      category: route.category ?? '',
      publishMode: route.publishMode,
      sortOrder: route.sortOrder,
    });
  }

  if (isLoading)
    return (
      <XjPage title="Route" permission={PERM.EXTERNAL_JOBS_ROUTES_VIEW}>
        <Loading />
      </XjPage>
    );
  if (error || !route) {
    return (
      <XjPage
        title="Route"
        permission={PERM.EXTERNAL_JOBS_ROUTES_VIEW}
        back={{ href: R.XJ_ROUTES, label: 'Routes' }}
      >
        <ErrorBox error={error ?? new Error('Route not found')} onRetry={() => refetch()} />
      </XjPage>
    );
  }

  const dirty =
    form.name !== route.name ||
    form.description !== (route.description ?? '') ||
    form.legalBasis !== route.legalBasis ||
    form.category !== (route.category ?? '') ||
    form.publishMode !== route.publishMode ||
    form.sortOrder !== route.sortOrder;

  async function togglePause(paused: boolean) {
    let reason: string | undefined;
    if (paused) {
      const r = await promptDialog({
        title: `Pause ${route!.key}`,
        message:
          'Every source, board and operation under this route stops at the next dispatch. Live jobs stay until their staleness fuse soft-hides them.',
        label: 'Reason',
        confirmLabel: 'Pause route',
      });
      if (r === null) return;
      reason = r || undefined;
    }
    await act('pause', () => xjService.pauseRoute(id, paused, reason), {
      success: paused ? 'Route paused' : 'Route resumed',
    });
  }

  async function remove() {
    const done = await act('delete', () => xjService.deleteRoute(id), {
      confirm: {
        title: `Remove ${route!.key}`,
        message:
          'A route with no sources is deleted; one whose removed sources keep their history is archived (paused) instead.',
        confirmLabel: 'Remove route',
        variant: 'danger',
      },
      success: 'Route removed',
    });
    if (done) router.push(R.XJ_ROUTES);
  }

  return (
    <XjPage
      title={
        <span className="flex flex-wrap items-center gap-3">
          {route.key} — {route.name} <StatusBadge value={route.status} />
        </span>
      }
      description={
        route.pauseReason ? `Paused ${fmtAgo(route.pausedAt)}: ${route.pauseReason}` : undefined
      }
      permission={PERM.EXTERNAL_JOBS_ROUTES_VIEW}
      back={{ href: R.XJ_ROUTES, label: 'Routes' }}
      actions={
        <>
          {can(PERM.EXTERNAL_JOBS_ROUTES_PAUSE) &&
            (route.status === 'ACTIVE' ? (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Pause className="h-4 w-4" />}
                isLoading={busy === 'pause'}
                onClick={() => togglePause(true)}
              >
                Pause route
              </Button>
            ) : (
              <Button
                size="sm"
                leftIcon={<Play className="h-4 w-4" />}
                isLoading={busy === 'pause'}
                onClick={() => togglePause(false)}
              >
                Resume route
              </Button>
            ))}
          {can(PERM.EXTERNAL_JOBS_ROUTES_DELETE) && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Trash2 className="h-4 w-4" />}
              isLoading={busy === 'delete'}
              disabled={route.sources.some((s) => s.status !== 'REMOVED')}
              tooltip={
                route.sources.some((s) => s.status !== 'REMOVED')
                  ? 'Remove or move its sources first'
                  : undefined
              }
              onClick={remove}
            >
              Remove
            </Button>
          )}
        </>
      }
    >
      <Section title="Route">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Field label="Name">
            <input
              className={inputCls}
              disabled={!canEdit}
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </Field>
          <Field label="Legal basis">
            <Select
              disabled={!canEdit}
              value={form.legalBasis}
              onChange={(v) => setForm((f) => ({ ...f, legalBasis: v as LegalBasis }))}
              options={optionsOf(LEGAL_BASIS_LABEL)}
            />
          </Field>
          <Field label="Publish mode" hint={PUBLISH_MODE_HINT[form.publishMode]}>
            <Select
              disabled={!canEdit}
              value={form.publishMode}
              onChange={(v) => setForm((f) => ({ ...f, publishMode: v as PublishMode }))}
              options={optionsOf(PUBLISH_MODE_LABEL)}
            />
          </Field>
          <Field label="Category">
            <Select
              disabled={!canEdit}
              value={form.category}
              onChange={(v) => setForm((f) => ({ ...f, category: v as SourceCategory | '' }))}
              options={[{ value: '', label: 'None' }, ...optionsOf(CATEGORY_LABEL)]}
            />
          </Field>
          <Field label="Sort order">
            <input
              type="number"
              min={0}
              max={1000}
              className={inputCls}
              disabled={!canEdit}
              value={form.sortOrder}
              onChange={(e) => setForm((f) => ({ ...f, sortOrder: Number(e.target.value) || 0 }))}
            />
          </Field>
          <Field label="Updated">
            <p className="py-2 text-sm text-[var(--text-secondary)]">
              {fmtDateTime(route.updatedAt)}
            </p>
          </Field>
          <Field label="Description" className="md:col-span-2 lg:col-span-3">
            <textarea
              rows={3}
              className={textareaCls}
              disabled={!canEdit}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </Field>
        </div>
        {canEdit && (
          <div className="mt-4 flex justify-end">
            <Button
              size="sm"
              leftIcon={<Save className="h-4 w-4" />}
              disabled={!dirty || form.name.trim().length < 2}
              isLoading={busy === 'save'}
              onClick={() =>
                act(
                  'save',
                  () =>
                    xjService.updateRoute(id, {
                      name: form.name.trim(),
                      description: form.description.trim(),
                      legalBasis: form.legalBasis,
                      category: form.category || null,
                      publishMode: form.publishMode,
                      sortOrder: form.sortOrder,
                    }),
                  { success: 'Route saved' },
                )
              }
            >
              Save
            </Button>
          </div>
        )}
      </Section>

      <Section
        title="Sources"
        actions={
          can(PERM.EXTERNAL_JOBS_SOURCES_CREATE) ? (
            <Link href={`${R.XJ_SOURCE_NEW}?routeId=${route.id}`}>
              <Button size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                Add source
              </Button>
            </Link>
          ) : null
        }
        bodyClassName="p-0"
      >
        <div className="overflow-x-auto">
          <table className={T.table}>
            <thead className={T.head}>
              <tr>
                <th className={T.th}>Source</th>
                <th className={T.th}>Medium</th>
                <th className={T.th}>Status</th>
                <th className={T.th}>Publish mode</th>
                <th className={T.th}>Live</th>
                <th className={T.th}>Last success</th>
              </tr>
            </thead>
            <tbody>
              {route.sources.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--text-muted)]">
                    No sources under this route yet.
                  </td>
                </tr>
              )}
              {route.sources.map((s) => (
                <tr key={s.id} className={T.row}>
                  <td className={T.td}>
                    <Link href={R.XJ_SOURCE(s.id)} className={T.link}>
                      {s.displayName}
                    </Link>
                    <div className="font-mono text-xs text-[var(--text-muted)]">{s.key}</div>
                  </td>
                  <td className={T.td}>{MEDIUM_LABEL[s.medium]}</td>
                  <td className={T.td}>
                    <StatusBadge value={s.status} />
                  </td>
                  <td className={T.td}>
                    {s.publishMode
                      ? PUBLISH_MODE_LABEL[s.publishMode]
                      : `Route (${PUBLISH_MODE_LABEL[route.publishMode]})`}
                  </td>
                  <td className={T.td}>{fmtNum(s.activeJobCount)}</td>
                  <td className={T.td}>{fmtAgo(s.lastSuccessAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        title="Defaults for its sources"
        description="Every source under this route starts from these. A source can tighten them, and its licence caps what it may do."
      >
        {canEdit ? null : (
          <Notice tone="info">You can view these defaults but not change them.</Notice>
        )}
        <div className={canEdit ? '' : 'mt-3'}>
          <PolicyEditor
            value={route.defaults}
            scopeLabel="route"
            disabled={!canEdit}
            saving={busy === 'defaults'}
            onSave={(defaults) =>
              act('defaults', () => xjService.updateRoute(id, { defaults }), {
                success:
                  'Defaults saved; the sources under this route were brought within their caps',
              })
            }
          />
        </div>
      </Section>

      <Section
        title="Field publish policy"
        description="What goes into the public job by default for this route's sources: the full description or a snippet with the link, and which fields show."
      >
        <FieldPolicyEditor
          value={route.fieldPolicy?.fields}
          disabled={!canEdit}
          saving={busy === 'fields'}
          onSave={(fields) =>
            act('fields', () => xjService.setRouteFieldPolicy(id, fields), {
              success: 'Field policy saved',
            })
          }
        />
      </Section>
    </XjPage>
  );
}
