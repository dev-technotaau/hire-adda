'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Crown,
  KeyRound,
  Pencil,
  Plus,
  Send,
  ToggleLeft,
  ToggleRight,
  Trash2,
  UserCheck,
  Webhook,
} from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { formatRelativeDate } from '@/lib/utils';
import { apiFieldErrors } from '@/lib/form-errors';
import {
  webhookService,
  whatsappWebhookService,
  type WebhookService,
} from '@/services/webhook.service';
import type {
  RotateWindow,
  WebhookCatalog,
  WebhookCatalogEvent,
  WebhookEndpoint,
} from '@/types/webhook';
import DeliveriesPanel from './DeliveriesPanel';
import {
  JsonBlock,
  STATE_LABEL,
  SecretRevealModal,
  errorText,
  scheduleText,
  stateOf,
} from './shared';

/**
 * Settings → Webhooks & API, the webhooks half (11 Nov 2026; backend
 * services/webhooks): the company's URLs, how each is doing, its deliveries,
 * and adding, editing, testing, rotating the secret, switching on and off,
 * and deleting. For the owner and members with the Integrations permission
 * (the tab is shown to them only). A plan that includes Webhooks & API (the
 * paid job posting and CV database plans) to add, test or resend.
 *
 * Nobody gets more through a URL than their dashboard shows them: events
 * whose details the person's role doesn't show are greyed out, a URL sends
 * as whoever last set its address or events (it holds back what they can't
 * see, or everything once they leave), and someone who can see all its
 * events can take it over (backend services/webhooks/access.ts).
 *
 * The same panel is WhatsApp → Webhooks (`mode="whatsapp"`, 13 Nov 2026):
 * Hire Adda's own URLs for the WhatsApp events (customers' numbers and
 * messages), shared by the admins who manage WhatsApp webhooks, on the
 * WhatsApp console's routes. Only those events are offered; no plan applies.
 */

/** Whose URLs: a company's (Settings → Webhooks & API) or Hire Adda's WhatsApp ones. */
export type WebhooksPanelMode = 'company' | 'whatsapp';

const SERVICES: Record<WebhooksPanelMode, WebhookService> = {
  company: webhookService,
  whatsapp: whatsappWebhookService,
};

/** Query keys, apart per mode so the two never share a cache entry */
const KEYS: Record<
  WebhooksPanelMode,
  { list: readonly string[]; catalog: readonly string[]; deliveries: (id: string) => string[] }
> = {
  company: {
    list: ['webhooks', 'list'],
    catalog: ['webhooks', 'catalog'],
    deliveries: (id) => ['webhooks', id],
  },
  whatsapp: {
    list: ['wa-webhooks', 'list'],
    catalog: ['wa-webhooks', 'catalog'],
    deliveries: (id) => ['wa-webhooks', id],
  },
};

export function useWebhookCatalog(mode: WebhooksPanelMode = 'company') {
  return useQuery({
    queryKey: KEYS[mode].catalog,
    queryFn: () => SERVICES[mode].catalog(),
    staleTime: 10 * 60_000,
    select: (r) => r.data,
  });
}

/** Whether the person may choose an event (their role shows what it carries); yes until the catalogue loads. */
function eventAllowed(catalog: WebhookCatalog | undefined, key: string): boolean {
  return catalog?.events.find((e) => e.key === key)?.allowed ?? true;
}

function eventLabel(catalog: WebhookCatalog | undefined, key: string): string {
  return catalog?.events.find((e) => e.key === key)?.label ?? key;
}

export default function WebhooksPanel({ mode = 'company' }: { mode?: WebhooksPanelMode }) {
  const qc = useQueryClient();
  const svc = SERVICES[mode];
  const keys = KEYS[mode];
  const wa = mode === 'whatsapp';
  const list = useQuery({ queryKey: keys.list, queryFn: () => svc.list() });
  const catalog = useWebhookCatalog(mode);
  const data = list.data?.data;
  const endpoints: WebhookEndpoint[] = data?.items ?? [];
  const included = data?.plan?.included ?? true;
  const limits = data?.limits;
  const atLimit = Boolean(limits?.maxEndpoints && limits.used >= limits.maxEndpoints);

  const [editing, setEditing] = useState<WebhookEndpoint | 'new' | null>(null);
  const [secret, setSecret] = useState<{ value: string; title: string } | null>(null);
  const [testing, setTesting] = useState<WebhookEndpoint | null>(null);
  const [rotating, setRotating] = useState<WebhookEndpoint | null>(null);
  const [deleting, setDeleting] = useState<WebhookEndpoint | null>(null);
  const [takingOver, setTakingOver] = useState<WebhookEndpoint | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: keys.list });

  const toggle = async (e: WebhookEndpoint) => {
    setBusy(`toggle:${e.id}`);
    try {
      await svc.update(e.id, { isActive: !e.isActive });
      showToast.success(e.isActive ? 'Switched off' : 'Switched on');
      refresh();
    } catch (err) {
      showToast.error(errorText(err, 'Couldn’t change it'));
    } finally {
      setBusy(null);
    }
  };

  const takeOver = async () => {
    if (!takingOver) return;
    setBusy(`takeover:${takingOver.id}`);
    try {
      await svc.update(takingOver.id, { takeOver: true });
      showToast.success('It sends as you now');
      refresh();
    } catch (err) {
      showToast.error(errorText(err, 'Couldn’t take it over'));
    } finally {
      setBusy(null);
      setTakingOver(null);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(`delete:${deleting.id}`);
    try {
      await svc.delete(deleting.id);
      showToast.success('Webhook deleted');
      refresh();
    } catch (err) {
      showToast.error(errorText(err, 'Couldn’t delete it'));
    } finally {
      setBusy(null);
      setDeleting(null);
    }
  };

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-light,#eef2ff)]">
            <Webhook className="text-primary h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-[var(--text)]">Webhooks</h3>
            <p className="text-sm text-[var(--text-muted)]">
              {wa
                ? 'Hire Adda sends a signed HTTPS message to your system the moment something happens on WhatsApp: a customer writes in, a message is delivered or read, a contact opts in or out, a campaign starts or ends… For a CRM, Zapier or Make. These events are Hire Adda’s own: no company can receive them.'
                : 'Hire Adda sends a signed HTTPS message to your URL the moment something happens: an application arrives or moves to another stage, a job goes live or closes… For your applicant tracking system, HR software, Slack, Zapier or Make.'}
            </p>
            <Link
              href="/developers/webhooks"
              className="text-primary mt-1 inline-flex items-center gap-1 text-sm font-medium hover:underline"
            >
              <BookOpen className="h-4 w-4" />{' '}
              {wa
                ? 'Developer docs: messages and signatures'
                : 'Developer docs: events, messages, signatures'}
            </Link>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={!included || atLimit}
            onClick={() => setEditing('new')}
            tooltip={
              !included
                ? 'Webhooks come with the job posting and CV database plans'
                : atLimit
                  ? `Up to ${limits?.maxEndpoints} URLs: delete one first`
                  : 'Add a webhook URL'
            }
          >
            <Plus className="mr-1 h-4 w-4" />
            Add webhook
          </Button>
          {limits?.maxEndpoints ? (
            <span className="text-xs text-[var(--text-muted)]">
              {limits.used} of {limits.maxEndpoints} URLs
            </span>
          ) : null}
        </div>
      </div>

      {!included && (
        <div className="mb-4 flex flex-wrap items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--warning-light)] p-3">
          <Crown className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning-dark)]" />
          <div className="min-w-0 flex-1 text-sm text-[var(--text)]">
            Webhooks and API keys come with the paid job posting and CV database plans (Standard,
            Premium, CV Lite, CV Pro and CV Enterprise); your plan doesn’t include them.
            {endpoints.length > 0 && ' Your URLs are kept, but nothing is sent until you have one.'}
          </div>
          <Link href="/pricing/employer?from=webhooks">
            <Button size="sm">See plans</Button>
          </Link>
        </div>
      )}

      {list.isLoading ? (
        <p className="py-4 text-center text-sm text-[var(--text-muted)]">Loading webhooks…</p>
      ) : endpoints.length === 0 ? (
        <p className="py-4 text-center text-sm text-[var(--text-muted)]">
          {wa
            ? 'No webhooks yet. Add a URL to send WhatsApp events to your own systems as they happen.'
            : 'No webhooks yet. Add a URL to get your company’s events as they happen.'}
        </p>
      ) : (
        <ul className="space-y-3">
          {endpoints.map((e) => {
            const state = STATE_LABEL[stateOf(e)];
            const open = expanded === e.id;
            const setUpBy = e.access?.sendsAs.name ?? e.createdBy?.name;
            const held = e.access && !e.access.ok ? e.access : null;
            return (
              <li key={e.id} className="rounded-lg border border-[var(--border)]">
                <div className="flex flex-wrap items-start justify-between gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="max-w-full truncate font-mono text-sm text-[var(--text)]">
                        {e.url}
                      </p>
                      <Badge variant={state.tone} size="sm">
                        {state.label}
                      </Badge>
                    </div>
                    {e.description && (
                      <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{e.description}</p>
                    )}
                    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--text-muted)]">
                      <Tooltip content={e.events.join(', ')}>
                        <span>
                          {e.events.length} event{e.events.length === 1 ? '' : 's'}
                        </span>
                      </Tooltip>
                      {e.secretHint && (
                        <span className="inline-flex items-center gap-1">
                          <KeyRound className="h-3 w-3" /> secret …{e.secretHint}
                        </span>
                      )}
                      {e.lastSuccessAt && (
                        <span>Delivered {formatRelativeDate(e.lastSuccessAt)}</span>
                      )}
                      {e.lastFailureAt && (
                        <span className="text-[var(--error)]">
                          Failed {formatRelativeDate(e.lastFailureAt)}
                        </span>
                      )}
                      {setUpBy && <span>Set up by {setUpBy}</span>}
                    </p>
                    {e.previousSecretExpiresAt && (
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        The old secret still signs too until{' '}
                        {new Date(e.previousSecretExpiresAt).toLocaleString('en-IN')}.
                      </p>
                    )}
                    {stateOf(e) === 'STAFF_DISABLED' && (
                      <p className="mt-2 flex items-start gap-1.5 text-xs text-[var(--error)]">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {wa
                          ? 'This URL was switched off in Webhooks & API'
                          : 'Hire Adda switched this URL off'}
                        {e.staffDisabledReason ? `: ${e.staffDisabledReason}` : ''}.{' '}
                        {wa
                          ? 'It is switched back on there.'
                          : 'Contact support to have it switched back on.'}
                      </p>
                    )}
                    {stateOf(e) === 'AUTO_DISABLED' && (
                      <p className="mt-2 flex items-start gap-1.5 text-xs text-[var(--error)]">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        Switched off after failing {e.failureCount} times in a row
                        {e.lastError ? ` (last: ${e.lastError})` : ''}. Fix your server, send a
                        test, then switch it back on.
                      </p>
                    )}
                    {stateOf(e) === 'FAILING' && e.lastError && (
                      <p className="mt-2 text-xs text-[var(--warning-dark)]">
                        {e.failureCount} failed attempt{e.failureCount === 1 ? '' : 's'} in a row ·
                        last error: {e.lastError}
                      </p>
                    )}
                    {held && (
                      <div className="mt-2 flex flex-wrap items-start gap-2 rounded-md bg-[var(--warning-light)] p-2 text-xs text-[var(--text)]">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--warning-dark)]" />
                        <span className="min-w-0 flex-1">
                          {held.problem}, so{' '}
                          {held.heldBack.length >= e.events.length
                            ? 'nothing is sent to this URL'
                            : `it isn’t sent: ${held.heldBack
                                .map((k) => eventLabel(catalog.data, k))
                                .join(', ')}`}
                          .{' '}
                          {held.canTakeOver
                            ? 'You can take it over: it then sends as you.'
                            : wa
                              ? 'Anyone else who manages WhatsApp webhooks can take it over.'
                              : 'Someone who can see all its events can take it over.'}
                        </span>
                        {held.canTakeOver && (
                          <Button
                            size="sm"
                            variant="outline"
                            leftIcon={<UserCheck className="h-3.5 w-3.5" />}
                            isLoading={busy === `takeover:${e.id}`}
                            onClick={() => setTakingOver(e)}
                          >
                            Take over
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => toggle(e)}
                      isLoading={busy === `toggle:${e.id}`}
                      disabled={stateOf(e) === 'STAFF_DISABLED' || (!e.isActive && !included)}
                      tooltip={e.isActive ? 'Switch off' : 'Switch on'}
                    >
                      {e.isActive ? (
                        <ToggleRight className="h-4 w-4 text-[var(--success)]" />
                      ) : (
                        <ToggleLeft className="h-4 w-4 text-[var(--text-muted)]" />
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setTesting(e)}
                      disabled={!included || stateOf(e) === 'STAFF_DISABLED'}
                      tooltip="Send a test message"
                    >
                      <Send className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditing(e)}
                      tooltip="Edit the URL or its events"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRotating(e)}
                      tooltip="Rotate the signing secret"
                    >
                      <KeyRound className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setExpanded(open ? null : e.id)}
                      tooltip={open ? 'Hide deliveries' : 'Deliveries'}
                    >
                      {open ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleting(e)}
                      isLoading={busy === `delete:${e.id}`}
                      tooltip="Delete this webhook"
                    >
                      <Trash2 className="h-4 w-4 text-[var(--error)]" />
                    </Button>
                  </div>
                </div>
                {open && (
                  <div className="border-t border-[var(--border)] p-3">
                    <DeliveriesPanel
                      tableId={wa ? 'wa-webhook-deliveries' : 'employer-webhook-deliveries'}
                      events={e.events}
                      source={{
                        queryKey: keys.deliveries(e.id),
                        list: async (page, params) =>
                          (await svc.getDeliveries(e.id, page, params)).data,
                        detail: async (deliveryId) =>
                          (await svc.getDelivery(e.id, deliveryId)).data,
                        resend: included ? (deliveryId) => svc.resend(e.id, deliveryId) : undefined,
                        resendable: (event) => eventAllowed(catalog.data, event),
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {limits && (
        <p className="mt-4 text-xs text-[var(--text-muted)]">
          Your server must answer with a 2xx status within {limits.timeoutSeconds} seconds. A
          message that fails is tried {limits.maxAttempts} times in all (after{' '}
          {scheduleText(limits.retryScheduleMinutes)}); a URL that fails{' '}
          {limits.autoDisableAfterFailures} times in a row is switched off and you are told.
          Deliveries are kept {limits.retentionDays} days.{' '}
          {wa
            ? 'A URL sends as the admin who last set its address or events, while they manage WhatsApp webhooks; anyone else who does can take it over.'
            : 'A URL sends only what the person who set it up can see in their dashboard, while they are on the team.'}
        </p>
      )}

      <EndpointFormModal
        key={editing === 'new' ? 'new' : (editing?.id ?? 'none')}
        mode={mode}
        svc={svc}
        endpoint={editing}
        catalog={catalog.data}
        onClose={() => setEditing(null)}
        onSaved={(saved) => {
          setEditing(null);
          refresh();
          if (saved.secret) {
            setSecret({ value: saved.secret, title: 'Your webhook signing secret' });
          }
        }}
      />
      <SecretRevealModal
        value={secret?.value ?? null}
        title={secret?.title ?? ''}
        description="Use it to check that messages come from Hire Adda: every message carries an X-HireAdda-Signature header made with it (see the developer docs)."
        onClose={() => setSecret(null)}
      />
      <TestEventModal
        mode={mode}
        svc={svc}
        deliveriesKey={keys.deliveries}
        endpoint={testing}
        catalog={catalog.data}
        onClose={() => setTesting(null)}
      />
      <RotateSecretModal
        svc={svc}
        endpoint={rotating}
        onClose={() => setRotating(null)}
        onRotated={(value) => {
          setRotating(null);
          refresh();
          setSecret({ value, title: 'Your new signing secret' });
        }}
      />
      <ConfirmDialog
        isOpen={!!takingOver}
        onClose={() => setTakingOver(null)}
        onConfirm={takeOver}
        title="Take over this webhook"
        message={
          wa
            ? `From now on ${takingOver?.url ?? 'this URL'} sends as you. If you stop managing WhatsApp webhooks, it holds everything back until someone else takes it over.`
            : `From now on ${takingOver?.url ?? 'this URL'} sends as you: everything it is subscribed to, as your dashboard shows it. If you leave the team or lose access to some of it, it holds that back until someone else takes it over.`
        }
        confirmLabel="Take over"
        variant="warning"
      />
      <ConfirmDialog
        isOpen={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        title="Delete webhook"
        message={`Delete ${deleting?.url ?? 'this webhook'}? Nothing more is sent to it, and its delivery history goes too.`}
        confirmLabel="Delete"
        variant="danger"
      />
    </Card>
  );
}

// ── Adding and editing ─────────────────────────────────────────────────

/** The events a mode offers, by group: a company's, or only the WhatsApp ones. */
function offeredEvents(events: WebhookCatalogEvent[], mode: WebhooksPanelMode) {
  return events.filter((e) => (mode === 'whatsapp' ? e.group === 'WhatsApp' : !e.staffOnly));
}

function groupEvents(
  events: WebhookCatalogEvent[],
  mode: WebhooksPanelMode,
): Array<[string, WebhookCatalogEvent[]]> {
  const groups = new Map<string, WebhookCatalogEvent[]>();
  for (const e of offeredEvents(events, mode)) {
    groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
  }
  return [...groups.entries()];
}

function EndpointFormModal({
  mode,
  svc,
  endpoint,
  catalog,
  onClose,
  onSaved,
}: {
  mode: WebhooksPanelMode;
  svc: WebhookService;
  endpoint: WebhookEndpoint | 'new' | null;
  catalog: WebhookCatalog | undefined;
  onClose: () => void;
  onSaved: (saved: WebhookEndpoint) => void;
}) {
  const wa = mode === 'whatsapp';
  const editing = endpoint && endpoint !== 'new' ? endpoint : null;
  const [url, setUrl] = useState(editing?.url ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  // A new WhatsApp URL starts with every WhatsApp event chosen (as the module's
  // page did): the usual case is a CRM that wants all of them
  const [events, setEvents] = useState<string[]>(
    () =>
      editing?.events ??
      (wa && endpoint === 'new'
        ? offeredEvents(catalog?.events ?? [], mode).map((e) => e.key)
        : []),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const groups = useMemo(() => groupEvents(catalog?.events ?? [], mode), [catalog, mode]);
  const allowed = (key: string) => eventAllowed(catalog, key);
  // Events chosen whose details this person's role doesn't show: while any
  // stay, the URL can't be pointed elsewhere or given more events (that
  // would send them as this person); they can only be taken off
  const beyondRole = events.filter((k) => !allowed(k));
  const canAdd = beyondRole.length === 0;

  const toggleEvent = (key: string) =>
    setEvents((prev) => (prev.includes(key) ? prev.filter((e) => e !== key) : [...prev, key]));
  const toggleGroup = (keys: string[], allOn: boolean) =>
    setEvents((prev) =>
      allOn
        ? prev.filter((e) => !keys.includes(e))
        : [...new Set([...prev, ...keys.filter((k) => allowed(k))])],
    );

  const save = async () => {
    setErrors({});
    if (!url.trim()) {
      setErrors({ url: 'Enter a URL' });
      return;
    }
    if (events.length === 0) {
      setErrors({ events: 'Choose at least one event' });
      return;
    }
    setSaving(true);
    try {
      const res = editing
        ? await svc.update(editing.id, {
            url: url.trim(),
            events,
            description: description.trim() || null,
          })
        : await svc.create({
            url: url.trim(),
            events,
            description: description.trim() || undefined,
          });
      showToast.success(editing ? 'Webhook saved' : 'Webhook added');
      onSaved(res.data);
    } catch (err) {
      const fields = apiFieldErrors(err);
      if (Object.keys(fields).length) setErrors(fields);
      else showToast.error(errorText(err, 'Couldn’t save the webhook'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={endpoint !== null}
      onClose={onClose}
      title={editing ? 'Edit webhook' : 'Add webhook'}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} isLoading={saving}>
            {editing ? 'Save' : 'Add webhook'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Input
          label="Endpoint URL"
          placeholder={
            wa ? 'https://crm.example.com/hooks/whatsapp' : 'https://hooks.example.com/hireadda'
          }
          value={url}
          onChange={(ev) => setUrl(ev.target.value)}
          error={errors.url}
          disabled={Boolean(editing) && !canAdd}
          helperText={
            editing && !canAdd
              ? 'It receives events your role doesn’t show you, so only someone who can see them can change where they go.'
              : 'HTTPS on the standard port (443), on a public host. We check it before saving.'
          }
        />
        <Input
          label="Description (optional)"
          placeholder={wa ? 'e.g. CRM sync' : 'e.g. Greenhouse sync'}
          value={description}
          onChange={(ev) => setDescription(ev.target.value)}
          maxLength={255}
        />
        <div>
          <p className="mb-1 text-sm font-medium text-[var(--text)]">Events</p>
          <p className="mb-2 text-xs text-[var(--text-muted)]">
            {wa
              ? 'They carry customers’ numbers and messages. The URL sends as whoever last set its address or events, while they manage WhatsApp webhooks.'
              : 'You can choose the events whose details your role shows you in the dashboard. The URL sends as the person who last set its address or events.'}
          </p>
          {errors.events && <p className="mb-2 text-xs text-[var(--error)]">{errors.events}</p>}
          {!catalog ? (
            <p className="text-sm text-[var(--text-muted)]">Loading the events…</p>
          ) : (
            <div className="space-y-4">
              {groups.map(([group, list]) => {
                const keys = list.map((e) => e.key);
                const choosable = keys.filter((k) => allowed(k));
                const allOn =
                  choosable.length > 0
                    ? choosable.every((k) => events.includes(k))
                    : keys.some((k) => events.includes(k));
                return (
                  <fieldset key={group}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <legend className="text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                        {group}
                      </legend>
                      {(allOn || (canAdd && choosable.length > 0)) && (
                        <button
                          type="button"
                          className="text-primary text-xs hover:underline"
                          onClick={() => toggleGroup(keys, allOn)}
                        >
                          {allOn ? 'None' : 'All'}
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {list.map((e) => {
                        const checked = events.includes(e.key);
                        // Taking an event off is always fine; adding one needs the role to show it
                        const locked = !checked && (!allowed(e.key) || !canAdd);
                        return (
                          <label
                            key={e.key}
                            className={`flex items-start gap-2 rounded-md p-1 ${
                              locked
                                ? 'cursor-not-allowed opacity-60'
                                : 'cursor-pointer hover:bg-[var(--bg-secondary)]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={locked}
                              onChange={() => toggleEvent(e.key)}
                              className="mt-0.5 rounded border-[var(--border)]"
                            />
                            <span className="min-w-0">
                              <span className="text-sm text-[var(--text)]">{e.label}</span>{' '}
                              <code className="text-xs text-[var(--text-muted)]">{e.key}</code>
                              <span className="block text-xs text-[var(--text-muted)]">
                                {e.description}
                              </span>
                              {!allowed(e.key) && e.teamPermissionLabel && (
                                <span className="block text-xs text-[var(--warning-dark)]">
                                  Needs “{e.teamPermissionLabel}”, which your role doesn’t include.
                                </span>
                              )}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ── Testing ────────────────────────────────────────────────────────────

function TestEventModal({
  mode,
  svc,
  deliveriesKey,
  endpoint,
  catalog,
  onClose,
}: {
  mode: WebhooksPanelMode;
  svc: WebhookService;
  deliveriesKey: (id: string) => string[];
  endpoint: WebhookEndpoint | null;
  catalog: WebhookCatalog | undefined;
  onClose: () => void;
}) {
  const [event, setEvent] = useState('test');
  const [sending, setSending] = useState(false);
  const qc = useQueryClient();
  const options = [
    { value: 'test', label: 'A plain test message' },
    ...offeredEvents(catalog?.events ?? [], mode)
      .filter((e) => (endpoint?.events ?? []).includes(e.key))
      .map((e) => ({ value: e.key, label: `${e.label} (${e.key})` })),
  ];
  const sample =
    event === 'test'
      ? {
          event: 'test',
          test: true,
          data: { message: 'This is a test webhook delivery from Hire Adda.' },
        }
      : catalog?.events.find((e) => e.key === event)?.sample;

  const send = async () => {
    if (!endpoint) return;
    setSending(true);
    try {
      await svc.test(endpoint.id, event === 'test' ? undefined : event);
      showToast.success('Test queued: see it under Deliveries in a moment');
      qc.invalidateQueries({ queryKey: deliveriesKey(endpoint.id) });
      onClose();
    } catch (err) {
      showToast.error(errorText(err, 'Couldn’t send the test'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      isOpen={!!endpoint}
      onClose={onClose}
      title="Send a test message"
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={send} isLoading={sending} leftIcon={<Send className="h-4 w-4" />}>
            Send test
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-[var(--text-secondary)]">
          Sends a sample of the event to {endpoint?.url}, signed like a real one and marked{' '}
          <code>&quot;test&quot;: true</code>. It’s tried once.
        </p>
        <Select
          label="Event"
          options={options}
          value={event}
          onChange={setEvent}
          clearable={false}
        />
        {sample && <JsonBlock value={sample} maxHeight="max-h-80" />}
      </div>
    </Modal>
  );
}

// ── Rotating the secret ────────────────────────────────────────────────

const ROTATE_OPTIONS: Array<{ value: RotateWindow; label: string }> = [
  { value: '24h', label: 'Keep the old secret signing for 24 hours (recommended)' },
  { value: '1h', label: 'For 1 hour' },
  { value: '7d', label: 'For 7 days' },
  { value: 'now', label: 'Stop the old secret now' },
];

function RotateSecretModal({
  svc,
  endpoint,
  onClose,
  onRotated,
}: {
  svc: WebhookService;
  endpoint: WebhookEndpoint | null;
  onClose: () => void;
  onRotated: (secret: string) => void;
}) {
  const [keepOld, setKeepOld] = useState<RotateWindow>('24h');
  const [saving, setSaving] = useState(false);
  const rotate = async () => {
    if (!endpoint) return;
    setSaving(true);
    try {
      const res = await svc.rotateSecret(endpoint.id, keepOld);
      if (res.data.secret) onRotated(res.data.secret);
      else onClose();
    } catch (err) {
      showToast.error(errorText(err, 'Couldn’t rotate the secret'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      isOpen={!!endpoint}
      onClose={onClose}
      title="Rotate the signing secret"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={rotate} isLoading={saving}>
            Make a new secret
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-[var(--text-secondary)]">
          A new secret signs every message from now on. While you update your server, the old one
          can sign them too: each message then carries both signatures, and either one checks.
        </p>
        <Select
          label="The old secret"
          options={ROTATE_OPTIONS}
          value={keepOld}
          onChange={(v) => setKeepOld(v as RotateWindow)}
          clearable={false}
        />
      </div>
    </Modal>
  );
}
