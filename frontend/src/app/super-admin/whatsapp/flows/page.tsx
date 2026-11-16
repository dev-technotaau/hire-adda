'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Inbox,
  Workflow,
  RefreshCw,
  Plus,
  Eye,
  Upload,
  CheckCircle2,
  Archive,
  Trash2,
  AlertTriangle,
  ClipboardList,
  Search,
  ListChecks,
  Building2,
  PenLine,
  BarChart3,
  Settings2,
  CopyPlus,
  type LucideIcon,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { confirmDialog, promptDialog } from '@/components/ui/dialog-service';
import FlowAnswerList from '@/components/super-admin/whatsapp/FlowAnswerList';
import FlowDesignEditor from '@/components/super-admin/whatsapp/FlowDesignEditor';
import FlowAnalyticsPanel, {
  HEALTH,
  count,
} from '@/components/super-admin/whatsapp/FlowAnalyticsPanel';
import FlowSettingsDialog from '@/components/super-admin/whatsapp/FlowSettingsDialog';
import { ROUTES } from '@/constants/routes';
import FlowChoiceListsManager from '@/components/super-admin/whatsapp/FlowChoiceListsManager';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import { WA_FLOW_CATEGORIES, type WaFlow } from '@/types/whatsapp';
import { cn } from '@/lib/utils';
import Tooltip from '@/components/ui/Tooltip';

/** Each ready-made form's icon (keys of the backend's FLOW_DATA_SOURCE_KEYS). */
const SOURCE_ICON: Record<string, LucideIcon> = {
  job_finder: Search,
  application_status: ListChecks,
  hiring_enquiry: Building2,
};

/** Meta validates an upload and reports problems instead of failing it. */
function uploadedToast(flow: WaFlow | undefined, done: string) {
  const errs = flow?.validationErrors;
  if (Array.isArray(errs) && errs.length > 0) {
    showToast.warning(`${done}, but Meta reported ${errs.length} validation issue(s)`);
  } else {
    showToast.success(done);
  }
}

const STATUS_STYLE: Record<string, string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  PUBLISHED: 'bg-emerald-100 text-emerald-800',
  DEPRECATED: 'bg-amber-100 text-amber-800',
  BLOCKED: 'bg-red-100 text-red-800',
  THROTTLED: 'bg-orange-100 text-orange-800',
};

/**
 * WhatsApp Flows — native multi-screen forms.
 *
 * Sending a flow already worked; managing one did not. Without this page an
 * operator authored in Meta's Flow Builder and copied ids across by hand, with no
 * local record of which flows existed or what state they were in. Each flow is
 * designed here (the visual builder, or its JSON, checked before it goes up),
 * renamed or duplicated as a new draft, and measured: sends, completion,
 * submissions, and whether Meta lets it be sent.
 */
export default function FlowsPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [categories, setCategories] = useState<string[]>(['OTHER']);
  const [endpointUri, setEndpointUri] = useState('');
  // The flow open in each dialog
  const [designFor, setDesignFor] = useState<WaFlow | null>(null);
  const [analyticsFor, setAnalyticsFor] = useState<WaFlow | null>(null);
  const [settingsFor, setSettingsFor] = useState<WaFlow | null>(null);

  const { data, isLoading } = useQuery({ queryKey: ['wa-flows'], queryFn: () => svc.listFlows() });
  const flows = data?.data ?? [];

  // The newest few, readable; the full list is the Submissions page
  const { data: responses } = useQuery({
    queryKey: ['wa-flow-submissions', 'recent'],
    queryFn: () => svc.listFlowSubmissions({ page: 1, limit: 5 }),
  });

  const { data: sourcesData } = useQuery({
    queryKey: ['wa-flow-data-sources'],
    queryFn: () => svc.listFlowDataSources(),
  });
  const sources = sourcesData?.data?.sources ?? [];
  const sourceEndpoint = sourcesData?.data?.endpointUri ?? null;
  const sourceLabel = (key: string | null | undefined) =>
    sources.find((s) => s.key === key)?.label ?? key ?? '';

  const refresh = () => void qc.invalidateQueries({ queryKey: ['wa-flows'] });
  const fail = (e: unknown) => showToast.error(errorMessage(e, 'Something went wrong'));

  const syncMut = useMutation({
    mutationFn: () => svc.syncFlows(),
    onSuccess: (r) => {
      showToast.success(`Synced ${r.data?.synced ?? 0} flow(s) from Meta`);
      refresh();
    },
    onError: fail,
  });

  const createMut = useMutation({
    mutationFn: () =>
      svc.createFlow({
        name: name.trim(),
        categories,
        endpointUri: endpointUri.trim() || undefined,
      }),
    onSuccess: (r) => {
      setName('');
      setEndpointUri('');
      showToast.success('Flow created as a draft: design it now');
      refresh();
      // Straight into the builder: a new flow has no design yet
      if (r.data) setDesignFor(r.data);
    },
    onError: fail,
  });

  const cloneMut = useMutation({
    mutationFn: (v: { id: string; name: string }) => svc.cloneFlow(v.id, v.name),
    onSuccess: (r) => {
      showToast.success(`"${r.data?.name ?? 'Copy'}" created as a draft with the same design`);
      refresh();
    },
    onError: fail,
  });

  const duplicate = async (f: WaFlow) => {
    const chosen = await promptDialog({
      title: 'Duplicate as a new draft',
      label: 'Name of the copy',
      message:
        f.status === 'DRAFT'
          ? 'Meta copies the design into a new draft.'
          : 'Meta copies the design into a new draft: how a published flow gets its next version. Edit and publish the copy, then deprecate this one.',
      defaultValue: `${f.name} (copy)`,
      confirmLabel: 'Duplicate',
      required: true,
    });
    const copyName = chosen?.trim();
    if (copyName) cloneMut.mutate({ id: f.id, name: copyName });
  };

  const fromSourceMut = useMutation({
    mutationFn: (v: { source: string; name: string }) => svc.createFlowFromSource(v),
    onSuccess: (r) => {
      uploadedToast(
        r.data,
        `"${r.data?.name ?? 'Form'}" created as a draft. Send it to your own number to try it, then publish`,
      );
      refresh();
    },
    onError: fail,
  });

  const sourceDesignMut = useMutation({
    mutationFn: (id: string) => svc.uploadFlowSourceDesign(id),
    onSuccess: (r) => {
      uploadedToast(r.data, 'Design uploaded');
      refresh();
    },
    onError: fail,
  });

  const createFromSource = async (s: { key: string; label: string; defaultName: string }) => {
    const chosen = await promptDialog({
      title: `Create the ${s.label.toLowerCase()} form`,
      label: 'Flow name',
      message:
        'Created on Meta as a draft. Customers see the button text you send it with, not this name.',
      defaultValue: s.defaultName,
      confirmLabel: 'Create draft',
      required: true,
    });
    const name = chosen?.trim();
    if (name) fromSourceMut.mutate({ source: s.key, name });
  };

  const publishMut = useMutation({
    mutationFn: (id: string) => svc.publishFlow(id),
    onSuccess: () => {
      showToast.success('Flow published');
      refresh();
    },
    onError: fail,
  });

  const deprecateMut = useMutation({
    mutationFn: (id: string) => svc.deprecateFlow(id),
    onSuccess: () => {
      showToast.success('Flow deprecated');
      refresh();
    },
    onError: fail,
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => svc.deleteFlow(id),
    onSuccess: () => {
      showToast.success('Flow deleted');
      refresh();
    },
    onError: fail,
  });

  const previewMut = useMutation({
    mutationFn: (id: string) => svc.previewFlow(id),
    onSuccess: (r) => {
      const url = r.data?.previewUrl;
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
      else showToast.error('Meta returned no preview URL for this flow');
    },
    onError: fail,
  });

  const toggleCategory = (c: string) =>
    setCategories((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="whatsapp.automation.flows"
    >
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-[var(--text)]">
            <Workflow className="h-5 w-5" aria-hidden="true" />
            Flows
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Multi-screen forms customers fill in inside WhatsApp — bookings, sign-ups, surveys.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={ROUTES.SUPER_ADMIN.WHATSAPP_FLOW_SUBMISSIONS()}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[var(--bg-tertiary)] px-4 text-sm font-medium text-[var(--text)] transition-all duration-200 hover:bg-[var(--border)]"
          >
            <Inbox className="h-4 w-4" aria-hidden="true" />
            Submissions
          </Link>
          <Button
            variant="secondary"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => syncMut.mutate()}
            disabled={syncMut.isPending}
          >
            Sync from Meta
          </Button>
        </div>
      </div>

      <Card className="mb-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
          <ClipboardList className="h-4 w-4" aria-hidden="true" />
          Ready-made forms
        </h2>
        <p className="mt-1 mb-3 text-xs text-[var(--text-muted)]">
          Forms Hire Adda fills in live while the customer uses them: today&apos;s jobs, their own
          applications, the plans that fit. Each is created as a draft; try it on your own number,
          then publish.
        </p>
        {!sourceEndpoint && sourcesData && (
          <p className="mb-3 flex items-start gap-1.5 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Meta needs the API&apos;s public HTTPS address to call these forms. Set
            WEBHOOK_CALLBACK_URL on the backend first.
          </p>
        )}
        <ul className="divide-y divide-[var(--border)]">
          {sources.map((s) => {
            const Icon = SOURCE_ICON[s.key] ?? ClipboardList;
            const made = flows.filter((f) => f.dataSource === s.key);
            return (
              <li
                key={s.key}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-secondary)] text-[var(--text-secondary)]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--text)]">{s.label}</p>
                    <p className="text-xs text-[var(--text-muted)]">{s.description}</p>
                    {made.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        Yours: {made.map((f) => `${f.name} (${f.status.toLowerCase()})`).join(', ')}
                      </p>
                    )}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Plus className="h-4 w-4" />}
                  disabled={!sourceEndpoint || fromSourceMut.isPending}
                  onClick={() => void createFromSource(s)}
                >
                  Create
                </Button>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="mb-6">
        <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Create a flow</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Name"
            placeholder="e.g. Appointment booking"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="Data endpoint (optional)"
            placeholder="https://example.com/api/v1/webhooks/flows-data"
            value={endpointUri}
            onChange={(e) => setEndpointUri(e.target.value)}
            helperText="Only for dynamic flows that call back between screens."
          />
        </div>
        <fieldset className="mt-4">
          <legend className="text-xs font-semibold text-[var(--text-muted)]">Categories</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {WA_FLOW_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => toggleCategory(c)}
                aria-pressed={categories.includes(c)}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  categories.includes(c)
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]',
                )}
              >
                {c.replace(/_/g, ' ').toLowerCase()}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="mt-4">
          <Button
            leftIcon={<Plus className="h-4 w-4" />}
            disabled={!name.trim() || categories.length === 0 || createMut.isPending}
            onClick={() => createMut.mutate()}
          >
            Create draft
          </Button>
        </div>
      </Card>

      <Card className="mb-6">
        <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Your flows</h2>
        {isLoading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading…</p>
        ) : flows.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            No flows yet. Create one here, or press “Sync from Meta” to pull in flows you built in
            Flow Builder.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {flows.map((f) => {
              const errs = Array.isArray(f.validationErrors) ? f.validationErrors : [];
              const health = f.healthStatus?.canSend ? HEALTH[f.healthStatus.canSend] : undefined;
              const HealthIcon = health?.icon;
              const month = f.last30Days;
              return (
                <li key={f.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[var(--text)]">{f.name}</span>
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                            STATUS_STYLE[f.status] ?? 'bg-slate-100 text-slate-700',
                          )}
                        >
                          {f.status}
                        </span>
                        {f.dataSource ? (
                          <span className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                            ready-made: {sourceLabel(f.dataSource).toLowerCase()}
                          </span>
                        ) : (
                          f.endpointUri && (
                            <span className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                              dynamic
                            </span>
                          )
                        )}
                        {health && HealthIcon && (
                          // Meta's last word on sending it (asked again by Analytics)
                          <Tooltip
                            content={
                              f.healthCheckedAt
                                ? `Meta, as of ${new Date(f.healthCheckedAt).toLocaleString()}`
                                : undefined
                            }
                            inline
                          >
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                                health.tone,
                              )}
                            >
                              <HealthIcon className="h-3 w-3" aria-hidden="true" />
                              {health.label}
                            </span>
                          </Tooltip>
                        )}
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                        {f.metaId}
                      </p>
                      {(f.responseCount ?? 0) > 0 && (
                        <Link
                          href={ROUTES.SUPER_ADMIN.WHATSAPP_FLOW_SUBMISSIONS(f.id)}
                          className="text-primary mt-1 inline-flex items-center gap-1 text-xs font-medium hover:underline"
                        >
                          <Inbox className="h-3 w-3" aria-hidden="true" />
                          {f.responseCount === 1
                            ? '1 submission'
                            : `${(f.responseCount ?? 0).toLocaleString()} submissions`}
                        </Link>
                      )}
                      {month && (month.sent > 0 || month.submissions > 0) && (
                        <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                          Last 30 days: {count(month.sent)} sent, {count(month.completed)} completed
                          {month.sent > 0
                            ? ` (${Math.round((month.completed / month.sent) * 100)}%)`
                            : ''}
                          , {count(month.submissions)} submission(s)
                        </p>
                      )}
                      {errs.length > 0 && (
                        <p className="mt-1 flex items-start gap-1 text-[11px] text-amber-700">
                          <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
                          {errs.length} validation issue(s) reported by Meta: open Design to see
                          them by screen
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={<Eye className="h-4 w-4" />}
                        onClick={() => previewMut.mutate(f.id)}
                      >
                        Preview
                      </Button>
                      {/* The builder or the JSON; shown, not changed, once published
                          or for a ready-made form */}
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={<PenLine className="h-4 w-4" />}
                        onClick={() => setDesignFor(f)}
                      >
                        Design
                      </Button>
                      {f.dataSource && f.status === 'DRAFT' && (
                        // A ready-made form's design comes with the code that answers
                        // it: hand-edited JSON would stop matching that code
                        <Button
                          size="sm"
                          variant="secondary"
                          leftIcon={<Upload className="h-4 w-4" />}
                          disabled={sourceDesignMut.isPending}
                          onClick={() => sourceDesignMut.mutate(f.id)}
                        >
                          Upload design again
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={<BarChart3 className="h-4 w-4" />}
                        onClick={() => setAnalyticsFor(f)}
                      >
                        Analytics
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<Settings2 className="h-4 w-4" />}
                        tooltip="Name, categories, endpoint"
                        aria-label={`Settings for ${f.name}`}
                        onClick={() => setSettingsFor(f)}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<CopyPlus className="h-4 w-4" />}
                        tooltip="Duplicate as a new draft"
                        aria-label={`Duplicate ${f.name} as a new draft`}
                        disabled={cloneMut.isPending}
                        onClick={() => void duplicate(f)}
                      />
                      {f.status === 'DRAFT' && (
                        <Button
                          size="sm"
                          leftIcon={<CheckCircle2 className="h-4 w-4" />}
                          // Publishing is one-way: Meta gives no route back to
                          // draft, so the JSON as it stands is the version
                          // customers get for good.
                          onClick={async () => {
                            const ok = await confirmDialog({
                              title: 'Publish this Flow?',
                              message: `Publish "${f.name}"? A published Flow cannot be returned to draft — further changes need a new Flow.`,
                              confirmLabel: 'Publish',
                              variant: 'warning',
                            });
                            if (ok) publishMut.mutate(f.id);
                          }}
                        >
                          Publish
                        </Button>
                      )}
                      {f.status === 'PUBLISHED' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          leftIcon={<Archive className="h-4 w-4" />}
                          // Also one-way, and it stops the Flow being sendable
                          // — including from templates that already reference it.
                          onClick={async () => {
                            const ok = await confirmDialog({
                              title: 'Deprecate this Flow?',
                              message: `Deprecate "${f.name}"? It stops being sendable for good, including from any template that already uses it. This cannot be undone.`,
                              confirmLabel: 'Deprecate',
                              variant: 'danger',
                            });
                            if (ok) deprecateMut.mutate(f.id);
                          }}
                        >
                          Deprecate
                        </Button>
                      )}
                      {f.status === 'DRAFT' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          leftIcon={<Trash2 className="h-4 w-4" />}
                          onClick={async () => {
                            const ok = await confirmDialog({
                              title: 'Delete this Flow?',
                              message: `Delete "${f.name}"? Any template or message referencing it will stop working.`,
                              confirmLabel: 'Delete',
                              variant: 'danger',
                            });
                            if (ok) deleteMut.mutate(f.id);
                          }}
                          aria-label="Delete flow"
                        />
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[var(--text)]">Recent submissions</h2>
          {(responses?.data?.total ?? 0) > 0 && (
            <Link
              href={ROUTES.SUPER_ADMIN.WHATSAPP_FLOW_SUBMISSIONS()}
              className="text-primary text-xs font-medium hover:underline"
            >
              See all {(responses?.data?.total ?? 0).toLocaleString()}
            </Link>
          )}
        </div>
        <p className="mb-3 text-xs text-[var(--text-muted)]">
          What customers filled in, newest first, each answer under its label in the form.
        </p>
        {(responses?.data?.items ?? []).length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">No submissions yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {(responses?.data?.items ?? []).map((r) => (
              <li key={r.id} className="py-3">
                <p className="mb-1.5 text-xs text-[var(--text-muted)]">
                  {new Date(r.submittedAt).toLocaleString()} ·{' '}
                  <Link
                    href={ROUTES.SUPER_ADMIN.WHATSAPP_CONVERSATION(r.conversationId)}
                    className="text-primary hover:underline"
                  >
                    {!r.contact
                      ? 'Unknown contact'
                      : !r.contact.phone
                        ? 'Erased contact'
                        : r.contact.name || r.contact.phone}
                  </Link>
                  {' · '}
                  {r.flow?.name ?? 'Not matched to a flow'}
                </p>
                <FlowAnswerList fields={r.fields} answers={r.answers} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Choices forms read from our endpoint, kept up to date */}
      <FlowChoiceListsManager />

      {designFor && <FlowDesignEditor flow={designFor} onClose={() => setDesignFor(null)} />}
      {analyticsFor && (
        <FlowAnalyticsPanel flow={analyticsFor} onClose={() => setAnalyticsFor(null)} />
      )}
      {settingsFor && (
        <FlowSettingsDialog flow={settingsFor} onClose={() => setSettingsFor(null)} />
      )}
    </DashboardLayout>
  );
}
