'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, FlaskConical, History, RotateCcw, Send, Upload } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaBotFlow, WaBotSimMessage, WaBotSimState } from '@/types/whatsapp';

const fmt = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

/**
 * A flow's tools: try it without sending anything, publish the draft (and roll
 * back), and see where customers leave it.
 */
export default function BotFlowTools({
  flow,
  onChanged,
}: {
  flow: WaBotFlow;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<'test' | 'versions' | 'report' | null>(null);
  const published = !!flow.liveVersionId;
  const unpublished =
    published &&
    !!flow.draftUpdatedAt &&
    !!flow.publishedAt &&
    flow.draftUpdatedAt > flow.publishedAt;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="outline"
        leftIcon={<FlaskConical className="h-4 w-4" />}
        onClick={() => setOpen('test')}
      >
        Test
      </Button>
      <Button
        size="sm"
        variant="outline"
        leftIcon={<History className="h-4 w-4" />}
        onClick={() => setOpen('versions')}
      >
        Versions
      </Button>
      <Button
        size="sm"
        variant="outline"
        leftIcon={<BarChart3 className="h-4 w-4" />}
        onClick={() => setOpen('report')}
      >
        Drop-off
      </Button>
      {!published ? (
        <span className="text-xs text-[var(--text-muted)]">
          Never published: customers get it as you edit it.
        </span>
      ) : unpublished ? (
        <Badge variant="warning" size="sm">
          Changes not live yet
        </Badge>
      ) : (
        <Badge variant="success" size="sm">
          Live version up to date
        </Badge>
      )}
      {open === 'test' && <TestModal flow={flow} onClose={() => setOpen(null)} />}
      {open === 'versions' && (
        <VersionsModal flow={flow} onClose={() => setOpen(null)} onChanged={onChanged} />
      )}
      {open === 'report' && <ReportModal flow={flow} onClose={() => setOpen(null)} />}
    </div>
  );
}

/* ── The test ── */

type Line = WaBotSimMessage | { from: 'me'; text: string };

function TestModal({ flow, onClose }: { flow: WaBotFlow; onClose: () => void }) {
  const [source, setSource] = useState<'draft' | 'live'>('draft');
  const [apiOutcome, setApiOutcome] = useState<'ok' | 'fail'>('ok');
  const [lines, setLines] = useState<Line[]>([]);
  const [state, setState] = useState<WaBotSimState | null>(null);
  const [text, setText] = useState('');
  const [phone, setPhone] = useState('');
  const [contact, setContact] = useState<{ id: string; name: string } | null>(null);

  const turn = useMutation({
    mutationFn: (input?: { text?: string; option?: number }) =>
      svc.simulateBotFlow(flow.id, {
        source,
        state,
        ...(input ? { input } : {}),
        ...(contact ? { contactId: contact.id } : {}),
        apiOutcome,
      }),
    onSuccess: (res) => {
      setLines((l) => [...l, ...res.data.messages]);
      setState(res.data.state);
    },
    onError: (e) => showToast.error(errorMessage(e, 'The test could not run')),
  });

  const start = () => {
    setLines([]);
    setState(null);
    turn.mutate(undefined);
  };
  const send = (input: { text?: string; option?: number }, shown: string) => {
    setLines((l) => [...l, { from: 'me', text: shown }]);
    setText('');
    turn.mutate(input);
  };
  const lookUp = async () => {
    if (!phone.trim()) {
      setContact(null);
      return;
    }
    try {
      const res = await svc.listContacts({ q: phone.trim(), limit: 1 });
      const c = res.data.items[0];
      setContact(c ? { id: c.id, name: c.name || c.phone || 'Contact' } : null);
      if (!c) showToast.info('No contact matches that');
    } catch (e) {
      showToast.error(errorMessage(e, 'Could not look the contact up'));
    }
  };
  const ended = !!lines.length && state && !state.stepKey;
  const lastOptions = [...lines].reverse().find((l) => l.from === 'bot') as
    | WaBotSimMessage
    | undefined;

  return (
    <Modal isOpen onClose={onClose} title={`Test: ${flow.name}`} size="lg">
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-3">
          <Select
            label="Try"
            options={[
              { value: 'draft', label: 'The draft' },
              { value: 'live', label: 'The live version' },
            ]}
            value={source}
            onChange={(v) => setSource(v === 'live' ? 'live' : 'draft')}
            clearable={false}
          />
          <Select
            label="API steps"
            options={[
              { value: 'ok', label: 'Succeed' },
              { value: 'fail', label: 'Fail' },
            ]}
            value={apiOutcome}
            onChange={(v) => setApiOutcome(v === 'fail' ? 'fail' : 'ok')}
            clearable={false}
          />
          <Input
            label="As a contact (optional)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            onBlur={() => void lookUp()}
            placeholder="Phone or name"
            helperText={
              contact ? `Conditions read ${contact.name}` : 'For conditions on fields, tags, score'
            }
          />
        </div>
        <div className="h-80 space-y-2 overflow-y-auto rounded-lg border border-[var(--border)] bg-[#efeae2] p-3">
          {lines.length === 0 && (
            <p className="pt-24 text-center text-sm text-[var(--text-muted)]">
              Nothing is sent or saved. Start, then answer as a customer would.
            </p>
          )}
          {lines.map((l, i) =>
            l.from === 'note' ? (
              <p key={i} className="text-center text-[11px] text-[var(--text-muted)] italic">
                {l.text}
              </p>
            ) : (
              <div
                key={i}
                className={cn('flex', l.from === 'me' ? 'justify-end' : 'justify-start')}
              >
                <div
                  className={cn(
                    'max-w-[80%] rounded-lg px-3 py-1.5 text-sm whitespace-pre-wrap shadow-sm',
                    l.from === 'me' ? 'bg-[#d9fdd3]' : 'bg-white',
                  )}
                >
                  {l.text}
                </div>
              </div>
            ),
          )}
          {!ended && lastOptions?.options?.length ? (
            <div className="flex flex-wrap gap-1.5">
              {lastOptions.options.map((o, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={turn.isPending}
                  onClick={() => send({ option: i }, o)}
                  className="rounded-full border border-emerald-600 bg-white px-3 py-1 text-xs text-emerald-700 hover:bg-emerald-50"
                >
                  {o}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex gap-2">
          <div className="flex-1">
            <Input
              value={text}
              disabled={!state?.stepKey || turn.isPending}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && text.trim()) send({ text: text.trim() }, text.trim());
              }}
              placeholder={state?.stepKey ? 'Answer as the customer…' : 'Start the test first'}
            />
          </div>
          <Button
            leftIcon={<Send className="h-4 w-4" />}
            disabled={!state?.stepKey || !text.trim()}
            isLoading={turn.isPending && !!text}
            onClick={() => send({ text: text.trim() }, text.trim())}
          >
            Send
          </Button>
          <Button variant="secondary" leftIcon={<RotateCcw className="h-4 w-4" />} onClick={start}>
            {lines.length ? 'Restart' : 'Start'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ── Versions ── */

function VersionsModal({
  flow,
  onClose,
  onChanged,
}: {
  flow: WaBotFlow;
  onClose: () => void;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['wa-bot-flow-versions', flow.id],
    queryFn: () => svc.listBotFlowVersions(flow.id),
  });
  const v = data?.data;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['wa-bot-flow-versions', flow.id] });
    onChanged();
  };
  const publish = useMutation({
    mutationFn: () => svc.publishBotFlow(flow.id, note.trim() || undefined),
    onSuccess: () => {
      showToast.success('Published: customers now get this version');
      setNote('');
      refresh();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not publish')),
  });
  const live = useMutation({
    mutationFn: (versionId: string) => svc.makeBotFlowVersionLive(flow.id, versionId),
    onSuccess: () => {
      showToast.success('That version is live now');
      refresh();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not make it live')),
  });
  const restore = useMutation({
    mutationFn: (versionId: string) => svc.restoreBotFlowVersion(flow.id, versionId),
    onSuccess: () => {
      showToast.success('Copied into the draft');
      refresh();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not copy it')),
  });

  return (
    <Modal isOpen onClose={onClose} title={`Versions: ${flow.name}`} size="lg">
      <div className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          Edit freely: customers keep getting the live version until you publish. Publishing freezes
          the steps as they are now; an older version can be made live again (a rollback) or copied
          back into the draft.
        </p>
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-[var(--border)] p-3">
          <div className="min-w-[12rem] flex-1">
            <Input
              label="Note (optional)"
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Added the refund branch"
            />
          </div>
          <Button
            leftIcon={<Upload className="h-4 w-4" />}
            isLoading={publish.isPending}
            onClick={() => publish.mutate()}
          >
            Publish the draft
          </Button>
          {v?.unpublished && v.liveVersionId && (
            <Badge variant="warning" size="sm">
              The draft has changes not live yet
            </Badge>
          )}
        </div>
        {isLoading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading…</p>
        ) : !v || v.versions.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            Never published: customers get the flow as it is edited.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {v.versions.map((ver) => (
              <li key={ver.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="text-sm font-semibold text-[var(--text)]">v{ver.number}</span>
                {ver.live && (
                  <Badge variant="success" size="sm">
                    live
                  </Badge>
                )}
                <span className="min-w-0 flex-1 truncate text-xs text-[var(--text-muted)]">
                  {fmt(ver.createdAt)}
                  {ver.createdBy ? ` · ${ver.createdBy}` : ''} · {ver.steps} steps
                  {ver.note ? ` · ${ver.note}` : ''}
                </span>
                {!ver.live && (
                  <Button
                    size="sm"
                    variant="ghost"
                    isLoading={live.isPending && live.variables === ver.id}
                    onClick={() => live.mutate(ver.id)}
                  >
                    Make live
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  isLoading={restore.isPending && restore.variables === ver.id}
                  onClick={async () => {
                    const ok = await confirmDialog({
                      title: `Copy v${ver.number} into the draft?`,
                      message:
                        'The draft’s steps and settings are replaced by this version’s. What is live does not change until you publish.',
                      confirmLabel: 'Copy into the draft',
                    });
                    if (ok) restore.mutate(ver.id);
                  }}
                >
                  Copy into draft
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

/* ── Drop-off ── */

function ReportModal({ flow, onClose }: { flow: WaBotFlow; onClose: () => void }) {
  const [days, setDays] = useState('30');
  const { data, isLoading } = useQuery({
    queryKey: ['wa-bot-flow-report', flow.id, days],
    queryFn: () => svc.botFlowReport(flow.id, Number(days)),
  });
  const rows = data?.data ?? [];
  const byKey = new Map(rows.map((r) => [r.stepKey, r]));
  // The flow's own order, then steps that are gone (still counted)
  const ordered = [
    ...flow.steps.map((s) => ({ key: s.key, kind: s.kind, row: byKey.get(s.key) })),
    ...rows
      .filter((r) => !flow.steps.some((s) => s.key === r.stepKey))
      .map((r) => ({ key: r.stepKey, kind: 'removed', row: r })),
  ];
  const max = Math.max(1, ...rows.map((r) => r.reached));

  return (
    <Modal isOpen onClose={onClose} title={`Drop-off: ${flow.name}`} size="lg">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[var(--text-muted)]">
            Reached: sessions that got to the step. Left: sessions that ended there without
            finishing (wrong answers, an exit word, silence past the timeout, a human taking over).
          </p>
          <div className="w-32">
            <Select
              size="sm"
              options={[
                { value: '7', label: 'Last 7 days' },
                { value: '30', label: 'Last 30 days' },
                { value: '90', label: 'Last 90 days' },
              ]}
              value={days}
              onChange={setDays}
              clearable={false}
            />
          </div>
        </div>
        {isLoading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            Nobody has gone through it in this time.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-[var(--text-muted)]">
                <th className="py-1 font-medium">Step</th>
                <th className="py-1 font-medium">Reached</th>
                <th className="py-1 text-right font-medium">Left here</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {ordered.map(({ key, kind, row }) => (
                <tr key={key}>
                  <td className="py-1.5 pr-2">
                    <code className="text-xs text-[var(--text)]">{key}</code>
                    <span className="ml-1 text-[11px] text-[var(--text-muted)]">{kind}</span>
                  </td>
                  <td className="w-1/2 py-1.5 pr-2">
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 rounded-full bg-[var(--bg-secondary)]">
                        <div
                          className="h-2 rounded-full bg-emerald-600"
                          style={{ width: `${((row?.reached ?? 0) / max) * 100}%` }}
                        />
                      </div>
                      <span className="w-12 text-right text-xs text-[var(--text)] tabular-nums">
                        {(row?.reached ?? 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </td>
                  <td className="py-1.5 text-right text-xs text-[var(--text)] tabular-nums">
                    {(row?.dropped ?? 0).toLocaleString('en-IN')}
                    {row && row.reached > 0 && (
                      <span
                        className={cn(
                          'ml-1',
                          row.dropRate >= 0.3
                            ? 'font-semibold text-red-700'
                            : 'text-[var(--text-muted)]',
                        )}
                      >
                        ({Math.round(row.dropRate * 100)}%)
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Modal>
  );
}
