'use client';

import ContactFieldTokens from './ContactFieldTokens';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bot, ChevronDown, ChevronRight, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import FormattedTextarea from '@/components/super-admin/whatsapp/FormattedTextarea';
import ReplyContentEditor from '@/components/super-admin/whatsapp/ReplyContentEditor';
import TemplatePicker from '@/components/super-admin/whatsapp/TemplatePicker';
import FormattedInput from '@/components/super-admin/whatsapp/FormattedInput';
import TemplatePreviewBubble from '@/components/super-admin/whatsapp/TemplatePreviewBubble';
import { UploadButton, UploadedFile } from '@/components/super-admin/whatsapp/InteractiveEditor';
import { agentOptions, useWaAgents } from '@/components/super-admin/whatsapp/wa-agents';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  replyContentText,
  replyDraft,
  replyDraftError,
  replyOut,
  type ReplyDraft,
} from '@/lib/wa-reply-content';
import { analyzeTemplate, templateParamsBeyondBody } from '@/lib/whatsapp-template-vars';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import BotFlowTools from '@/components/super-admin/whatsapp/BotFlowTools';
import BotStepExtras, {
  extrasFrom,
  extrasPayload,
  extrasProblem,
  type BotStepExtrasValue,
} from '@/components/super-admin/whatsapp/BotStepExtras';
import type {
  WaBotFlow,
  WaBotStep,
  WaBotStepKind,
  WaBotChoice,
  WaStoredFile,
  WaTemplate,
} from '@/types/whatsapp';

/**
 * Conversational bot flows.
 *
 * Keyword rules answer one message with one canned line and forget it happened.
 * A flow remembers: it can ask for a name, then an email, offer a menu and
 * branch on the pick, go back to the main menu, and hand the thread to a human
 * with everything it captured. That whole tier of automation did not exist —
 * the console could only offer a flat FAQ list and a keyword table — so
 * anything past a single exchange had to be done by hand.
 *
 * The editor is deliberately a list of steps rather than a canvas: a step's
 * `key` is what every next step, option and live session references, so the
 * text a flow is authored in IS the flow. Next steps are picked from the flow's
 * own steps rather than typed: a typed key that matched nothing used to save
 * without a word and end the flow at that point for every customer.
 */

const STEP_KINDS: Array<{ value: WaBotStepKind; label: string; hint: string }> = [
  {
    value: 'message',
    label: 'Say something',
    hint: 'Sends a message (text, a photo, a file, buttons, a link, a location...) and moves straight on.',
  },
  { value: 'ask', label: 'Ask a question', hint: 'Waits for a typed answer and saves it.' },
  {
    value: 'choice',
    label: 'Offer a menu',
    hint: 'Up to 3 options as buttons, or a list of up to 10, with a header and small print. Each option can branch.',
  },
  {
    value: 'ask_location',
    label: 'Ask for a location',
    hint: 'Sends a Send location button and waits for the pin.',
  },
  {
    value: 'ask_flow',
    label: 'Send a form',
    hint: 'Sends a WhatsApp Flow (a form) and waits until it is submitted.',
  },
  {
    value: 'set_attribute',
    label: 'Save to the contact',
    hint: 'Writes a value onto the contact record. Sends nothing.',
  },
  {
    value: 'send_template',
    label: 'Send a template',
    hint: 'An approved template — the only thing deliverable outside the 24h window.',
  },
  {
    value: 'handoff',
    label: 'Hand to a human',
    hint: 'Assigns, labels, sets the status and pauses the bot, with an optional message.',
  },
  { value: 'end', label: 'End the flow', hint: 'An optional closing message, then finish.' },
  {
    value: 'condition',
    label: 'Go one way or another',
    hint: 'Branches on an answer, a contact field, a tag, a label, the lead score, the stage or business hours.',
  },
  {
    value: 'wait',
    label: 'Wait',
    hint: 'Pauses, then carries on: a reminder later, a follow-up tomorrow.',
  },
  {
    value: 'api_call',
    label: 'Call an API',
    hint: 'Asks your system (HTTPS) and keeps parts of the answer as answers: an order status, a slot.',
  },
  {
    value: 'label',
    label: 'Label the conversation',
    hint: 'Adds or removes a label. Sends nothing.',
  },
  { value: 'tag', label: 'Tag the contact', hint: 'Adds or removes a contact tag. Sends nothing.' },
  {
    value: 'go_to_flow',
    label: 'Go to another flow',
    hint: 'Carries on in another flow, with the answers so far.',
  },
];

/** The kinds whose settings BotStepExtras edits */
const EXTRA_KINDS: string[] = ['condition', 'wait', 'api_call', 'label', 'tag', 'go_to_flow'];

const VALIDATIONS = [
  { value: 'text', label: 'Any text' },
  { value: 'number', label: 'A number' },
  { value: 'email', label: 'An email address' },
  { value: 'phone', label: 'A phone number' },
];

/** How a flow starts. */
const TRIGGER_TYPES = [
  { value: 'keyword', label: 'When a customer sends one of its trigger words' },
  { value: 'any', label: 'On any message a customer sends' },
  { value: 'manual', label: 'Only when an admin starts it from a conversation' },
];

const TRIGGER_HINTS: Record<string, string> = {
  any: 'Text, photos, voice notes: whatever no keyword rule answers, in place of the welcome and away messages while it is live. Not a rating, a form or an order. One flow at a time can start this way.',
  manual:
    'From the conversation details panel ("Bot flow"), while the 24-hour window is open. A flow with trigger words can be started there too.',
};

const MATCH_TYPES = [
  { value: 'contains', label: 'Contains the word' },
  { value: 'exact', label: 'Exactly matches' },
  { value: 'starts', label: 'Starts with' },
  { value: 'substring', label: 'Contains anywhere (loose)' },
  { value: 'regex', label: 'Regular expression' },
];

/** WhatsApp's limits on a menu; the server holds a step to them too. */
const MENU_MAX_BUTTONS = 3;
const MENU_MAX_OPTIONS = 10;
const BUTTON_LABEL_MAX = 20;
const LIST_LABEL_MAX = 24;
const LIST_DESCRIPTION_MAX = 72;
const LIST_BUTTON_MAX = 20;

/** Comma-separated words as typed, empty entries dropped. */
function splitWords(text: string): string[] {
  return text
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean);
}

/**
 * The flow's steps, to pick one from. A key the flow no longer has (saved
 * before steps were checked) is listed as missing, so the field shows it.
 */
function stepOptions(steps: WaBotStep[], current?: string | null) {
  const options = steps.map((s) => ({
    value: s.key,
    label: `${s.key} · ${STEP_KINDS.find((k) => k.value === s.kind)?.label ?? s.kind}`,
  }));
  if (current && !steps.some((s) => s.key === current)) {
    options.push({ value: current, label: `${current} (missing: pick another)` });
  }
  return options;
}

/** One menu option as it is being edited. */
interface OptionDraft {
  id: string;
  label: string;
  value: string;
  description: string;
  next: string;
}

let optionRowSeq = 0;
/** A key for a row added in the editor: React needs one that survives removals. */
function newOptionRowId(): string {
  optionRowSeq += 1;
  return `new-${optionRowSeq}`;
}

function toDrafts(choices: WaBotChoice[] | null): OptionDraft[] {
  return (choices ?? []).map((c, i) => ({
    id: `saved-${i}`,
    label: c.label,
    value: c.value ?? '',
    description: c.description ?? '',
    next: c.next ?? '',
  }));
}

/** The options to save: blank rows dropped. A description is kept when a list becomes buttons. */
function fromDrafts(drafts: OptionDraft[]): WaBotChoice[] {
  return drafts
    .filter((d) => d.label.trim())
    .map((d) => ({
      label: d.label.trim(),
      ...(d.value.trim() ? { value: d.value.trim() } : {}),
      ...(d.description.trim() ? { description: d.description.trim() } : {}),
      ...(d.next ? { next: d.next } : {}),
    }));
}

export default function BotFlowsManager() {
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');

  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-bot-flows'],
    queryFn: () => svc.listBotFlows(),
  });
  const flows: WaBotFlow[] = data?.data ?? [];

  const refresh = () => void qc.invalidateQueries({ queryKey: ['wa-bot-flows'] });
  const fail = (e: unknown) => showToast.error(errorMessage(e, 'Failed'));

  const createMut = useMutation({
    mutationFn: (name: string) => svc.createBotFlow({ name }),
    onSuccess: (res) => {
      setNewName('');
      setOpenId(res.data?.id ?? null);
      showToast.success('Flow created — add its first step');
      refresh();
    },
    onError: fail,
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => svc.deleteBotFlow(id),
    onSuccess: () => {
      showToast.success('Flow deleted');
      refresh();
    },
    onError: fail,
  });

  return (
    <section className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-4">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <Bot className="h-4 w-4 text-emerald-600" /> Bot flows
        </h2>
        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
          Multi-step conversations and menus: ask a question, remember the answer, offer a menu
          (buttons, or a list of up to 10) and branch on the pick, go back to the main menu, hand
          over to a human. A flow&apos;s trigger words are checked <strong>before</strong> the
          keyword rules below, a flow that starts on any message answers whatever the rules
          don&apos;t, and a running flow answers the customer&apos;s next message before anything
          else.
        </p>
      </div>

      <div className="flex items-end gap-2">
        <div className="max-w-xs flex-1">
          <Input
            label="New flow"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Lead qualification"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newName.trim()) createMut.mutate(newName.trim());
            }}
          />
        </div>
        <Button
          variant="outline"
          leftIcon={<Plus className="h-4 w-4" />}
          isLoading={createMut.isPending}
          disabled={!newName.trim() || createMut.isPending}
          onClick={() => createMut.mutate(newName.trim())}
        >
          Add flow
        </Button>
      </div>

      {isLoading && (
        <p className="flex items-center justify-center gap-2 py-6 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading flows…
        </p>
      )}
      {isError && <p className="py-4 text-center text-sm text-red-600">Failed to load flows.</p>}
      {!isLoading && !isError && flows.length === 0 && (
        <p className="py-4 text-center text-sm text-[var(--text-muted)]">
          No bot flows yet. Everything automated is one keyword in, one canned reply out until you
          add one.
        </p>
      )}

      <div className="space-y-2">
        {flows.map((flow) => (
          <div key={flow.id} className="rounded-lg border border-[var(--border)]">
            <div className="flex items-center gap-2 px-3 py-2">
              <button
                type="button"
                onClick={() => setOpenId(openId === flow.id ? null : flow.id)}
                className="flex flex-1 flex-wrap items-center gap-2 text-left"
                aria-expanded={openId === flow.id}
              >
                {openId === flow.id ? (
                  <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                )}
                <span className="text-sm font-medium text-[var(--text)]">{flow.name}</span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                    flow.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-600',
                  )}
                >
                  {flow.isActive ? 'Live' : 'Off'}
                </span>
                {flow.triggerType === 'manual' && (
                  <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                    Started by hand
                  </span>
                )}
                {flow.triggerType === 'any' && (
                  <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                    Any message
                  </span>
                )}
                <span className="text-[11px] text-[var(--text-muted)]">
                  {flow.steps.length} step{flow.steps.length === 1 ? '' : 's'} · started{' '}
                  {flow.hitCount}× · completed {flow.completedCount}×
                </span>
              </button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete ${flow.name}`}
                leftIcon={<Trash2 className="h-4 w-4 text-red-600" />}
                onClick={async () => {
                  const ok = await confirmDialog({
                    title: `Delete "${flow.name}"?`,
                    message:
                      'Any customer part-way through this flow is released back to the normal auto-replies.',
                    confirmLabel: 'Delete',
                    variant: 'danger',
                  });
                  if (ok) deleteMut.mutate(flow.id);
                }}
              />
            </div>
            {openId === flow.id && <FlowEditor flow={flow} onChanged={refresh} />}
          </div>
        ))}
      </div>
    </section>
  );
}

/* ── One flow: its trigger settings and its steps ── */
function FlowEditor({ flow, onChanged }: { flow: WaBotFlow; onChanged: () => void }) {
  const [name, setName] = useState(flow.name);
  const [isActive, setIsActive] = useState(flow.isActive);
  const [triggerType, setTriggerType] = useState<string>(
    flow.triggerType === 'manual' || flow.triggerType === 'any' ? flow.triggerType : 'keyword',
  );
  const byKeyword = triggerType === 'keyword';
  const [triggers, setTriggers] = useState(flow.triggerKeywords.join(', '));
  const [matchType, setMatchType] = useState<string>(flow.triggerMatchType);
  const [timeout, setTimeoutMinutes] = useState(String(flow.timeoutMinutes));
  const [escapes, setEscapes] = useState(flow.escapeKeywords.join(', '));
  const [menuWords, setMenuWords] = useState((flow.menuKeywords ?? []).join(', '));
  // Sent when the flow is cancelled or gives up: any WhatsApp message, or text
  const [cancel, setCancel] = useState<ReplyDraft>(() =>
    replyDraft(flow.cancelContent, flow.cancelMessage),
  );
  const cancelOut = replyOut(cancel);
  const cancelError = replyDraftError(cancel, true);
  const [entryStepKey, setEntryStepKey] = useState(flow.entryStepKey ?? '');
  const [menuStepKey, setMenuStepKey] = useState(flow.menuStepKey ?? '');
  const [newStepKey, setNewStepKey] = useState('');

  const fail = (e: unknown) => showToast.error(errorMessage(e, 'Failed'));

  const saveMut = useMutation({
    mutationFn: () =>
      svc.updateBotFlow(flow.id, {
        name: name.trim(),
        isActive,
        triggerType,
        triggerKeywords: splitWords(triggers),
        triggerMatchType: matchType as WaBotFlow['triggerMatchType'],
        timeoutMinutes: Math.min(10080, Math.max(1, parseInt(timeout, 10) || 60)),
        escapeKeywords: splitWords(escapes),
        menuKeywords: splitWords(menuWords),
        cancelMessage: cancelOut ? replyContentText(cancelOut).trim() || null : null,
        cancelContent: cancelOut && cancelOut.type !== 'text' ? cancelOut : null,
        entryStepKey: entryStepKey || null,
        menuStepKey: menuStepKey || null,
      }),
    onSuccess: () => {
      showToast.success('Flow saved');
      onChanged();
    },
    onError: fail,
  });

  const addStepMut = useMutation({
    mutationFn: (key: string) =>
      svc.createBotStep(flow.id, { key, kind: 'message', order: flow.steps.length }),
    onSuccess: () => {
      setNewStepKey('');
      onChanged();
    },
    onError: fail,
  });

  return (
    <div className="space-y-4 border-t border-[var(--border)] p-3">
      {/* Try it, publish it, see where customers leave it */}
      <BotFlowTools flow={flow} onChanged={onChanged} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <div>
          <Select
            label="Starts"
            options={TRIGGER_TYPES}
            value={triggerType}
            onChange={setTriggerType}
            clearable={false}
          />
          {TRIGGER_HINTS[triggerType] && (
            <p className="mt-1 text-xs text-[var(--text-muted)]">{TRIGGER_HINTS[triggerType]}</p>
          )}
        </div>
        {byKeyword && (
          <Input
            label="Trigger keywords"
            value={triggers}
            onChange={(e) => setTriggers(e.target.value)}
            placeholder="book, appointment"
            helperText="Comma-separated. An inbound message matching any of these starts the flow."
          />
        )}
        {byKeyword && (
          <Select
            label="Match trigger keywords by"
            options={MATCH_TYPES}
            value={matchType}
            onChange={setMatchType}
            clearable={false}
          />
        )}
        <Select
          label="First step"
          options={stepOptions(flow.steps, entryStepKey)}
          value={entryStepKey}
          onChange={setEntryStepKey}
          placeholder="The first step in the list"
          searchable
        />
        <div>
          <Select
            label="Main menu"
            options={stepOptions(flow.steps, menuStepKey)}
            value={menuStepKey}
            onChange={setMenuStepKey}
            placeholder="Where the flow starts"
            searchable
          />
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Where the back-to-menu words take the customer.
          </p>
        </div>
        <Input
          label="Back-to-menu words"
          value={menuWords}
          onChange={(e) => setMenuWords(e.target.value)}
          placeholder="menu, main menu"
          helperText="Typed mid-flow, these go back to the main menu instead of leaving."
        />
        <Input
          label="Exit words"
          value={escapes}
          onChange={(e) => setEscapes(e.target.value)}
          placeholder="cancel, stop, exit"
          helperText="Anything the customer can type to leave. A flow with no exit traps them in it."
        />
        <Input
          label="Abandon after (minutes)"
          type="number"
          min={1}
          max={10080}
          value={timeout}
          onChange={(e) => setTimeoutMinutes(e.target.value)}
          helperText="Silence for this long ends the session, so a message days later is not read as an answer."
        />
      </div>

      <div>
        <ReplyContentEditor
          key={`flow-${flow.id}-cancel`}
          label="Message when the flow is cancelled"
          area="bot-flows"
          value={cancel.content}
          onChange={setCancel}
          maxLength={1024}
          placeholder="No problem — type menu any time to see the options again."
          hint="Also sent when a customer gives 3 answers in a row the flow can't use, which ends it. Any kind of message; the flow's {{slots}} are filled in."
        />
      </div>

      <Checkbox
        id={`wa-botflow-live-${flow.id}`}
        label={
          triggerType === 'manual'
            ? 'Live — can be started from a conversation'
            : triggerType === 'any'
              ? 'Live — start this flow on any message'
              : 'Live — start this flow on its trigger words'
        }
        checked={isActive}
        onChange={(e) => setIsActive(e.target.checked)}
        labelClassName="flex w-full items-center rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2.5"
      />

      <div className="flex justify-end">
        <Button
          leftIcon={<Save className="h-4 w-4" />}
          isLoading={saveMut.isPending}
          disabled={!!cancelError}
          tooltip={cancelError ?? undefined}
          onClick={() => saveMut.mutate()}
        >
          Save flow
        </Button>
      </div>

      <div className="space-y-2 border-t border-[var(--border)] pt-3">
        <h3 className="text-xs font-semibold text-[var(--text)]">Steps</h3>
        {flow.steps.length === 0 && (
          <p className="text-xs text-[var(--text-muted)]">
            No steps yet — a flow with no steps never starts.
          </p>
        )}
        {flow.steps.map((step) => (
          <StepEditor key={step.id} flow={flow} step={step} onChanged={onChanged} />
        ))}
        <div className="flex items-end gap-2">
          <div className="max-w-xs flex-1">
            <Input
              label="New step key"
              value={newStepKey}
              onChange={(e) => setNewStepKey(e.target.value)}
              placeholder="ask_name"
              helperText="Letters, numbers, - and _. The other steps pick it by this name."
            />
          </div>
          <Button
            variant="outline"
            leftIcon={<Plus className="h-4 w-4" />}
            isLoading={addStepMut.isPending}
            disabled={!newStepKey.trim()}
            onClick={() => addStepMut.mutate(newStepKey.trim())}
          >
            Add step
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ── One step ── */

/** Step kinds whose message is any WhatsApp message (a photo, buttons, a location...). */
const MESSAGE_KINDS: string[] = ['message', 'handoff', 'end'];
/** Step kinds that wait for the customer: an answer to check and a line to ask again. */
const ANSWER_KINDS: string[] = ['ask', 'choice', 'ask_location', 'ask_flow'];

const HANDOFF_STATUS_OPTIONS = [
  { value: '', label: 'Leave unchanged' },
  { value: 'OPEN', label: 'Open' },
  { value: 'PENDING', label: 'Pending' },
];

const MENU_HEADER_OPTIONS = [
  { value: 'none', label: 'No header' },
  { value: 'text', label: 'Text' },
  { value: 'image', label: 'Image (buttons only)' },
  { value: 'video', label: 'Video (buttons only)' },
  { value: 'document', label: 'Document (buttons only)' },
];

const MENU_HEADER_ACCEPT = {
  image: 'image/jpeg,image/png',
  video: 'video/mp4,video/3gpp',
  document: '*/*',
} as const;

const MENU_HEADER_TEXT_MAX = 60;
const MENU_FOOTER_MAX = 60;

/** A menu's header as it is being edited. */
interface MenuHeaderDraft {
  type: 'none' | 'text' | 'image' | 'video' | 'document';
  text: string;
  link: string;
  file?: WaStoredFile;
  filename: string;
}

function menuHeaderDraft(h: WaBotStep['menuHeader']): MenuHeaderDraft {
  return {
    type: h?.type ?? 'none',
    text: h?.text ?? '',
    link: h?.link ?? '',
    file: h?.file,
    filename: h?.filename ?? '',
  };
}

/**
 * The header to save (null for none), or what is wrong with it. WhatsApp shows
 * a list's header as text only, and refuses a photo above 4 to 10 options.
 */
function menuHeaderOut(
  d: MenuHeaderDraft,
  asList: boolean,
): { value: NonNullable<WaBotStep['menuHeader']> | null; error: string | null } {
  if (d.type === 'none') return { value: null, error: null };
  if (d.type === 'text') {
    return { value: d.text.trim() ? { type: 'text', text: d.text.trim() } : null, error: null };
  }
  if (asList) {
    return {
      value: null,
      error: 'A list shows a text header only: pick Text, or keep the menu to 3 options',
    };
  }
  const filename =
    d.type === 'document' && d.filename.trim() ? { filename: d.filename.trim() } : {};
  if (d.file) return { value: { type: d.type, file: d.file, ...filename }, error: null };
  const link = d.link.trim();
  if (!link) return { value: null, error: 'Upload the header file, or give its https link' };
  if (!/^https?:\/\/\S+$/i.test(link)) {
    return { value: null, error: 'The header link must start with https://' };
  }
  return { value: { type: d.type, link, ...filename }, error: null };
}

const EMPTY_REPLY: ReplyDraft = { content: null, error: null };
const SLOT_HINT = '{{slot}} puts in an answer this flow saved, such as {{name}}.';

function StepEditor({
  flow,
  step,
  onChanged,
}: {
  flow: WaBotFlow;
  step: WaBotStep;
  onChanged: () => void;
}) {
  const [kind, setKind] = useState<string>(step.kind);
  const [prompt, setPrompt] = useState(step.prompt ?? '');
  // Say something / hand to a human / end: any WhatsApp message (its words
  // follow when the step was a question)
  const [message, setMessage] = useState<ReplyDraft>(() =>
    step.kind === 'ask_flow' ? EMPTY_REPLY : replyDraft(step.content, step.prompt),
  );
  // Send a form: the WhatsApp Flow it sends
  const [form, setForm] = useState<ReplyDraft>(() =>
    step.kind === 'ask_flow' ? replyDraft(step.content, null) : EMPTY_REPLY,
  );
  const [menuHeader, setMenuHeader] = useState<MenuHeaderDraft>(() =>
    menuHeaderDraft(step.menuHeader),
  );
  const [menuFooter, setMenuFooter] = useState(step.menuFooter ?? '');
  const [saveAs, setSaveAs] = useState(step.saveAs ?? '');
  // Contact fields a set step can write (the value then takes the field's type)
  const { data: contactFieldsData } = useQuery({
    queryKey: ['wa-contact-fields'],
    queryFn: () => svc.listContactFields(),
  });
  const contactFields = contactFieldsData?.data ?? [];
  const [validation, setValidation] = useState<string>(step.validation);
  const [options, setOptions] = useState<OptionDraft[]>(() => toDrafts(step.choices));
  const [listButtonText, setListButtonText] = useState(step.listButtonText ?? '');
  // Sent when an answer is not accepted: any WhatsApp message, or text
  const [retry, setRetry] = useState<ReplyDraft>(() =>
    replyDraft(step.retryContent, step.retryMessage),
  );
  const [value, setValue] = useState(step.value ?? '');
  const [templateId, setTemplateId] = useState(step.templateId ?? '');
  // The template behind `templateId`, once the picker has resolved it
  const [template, setTemplate] = useState<WaTemplate | null>(null);
  const [templateVariables, setTemplateVariables] = useState<string[]>(
    step.templateVariables ?? [],
  );
  const [nextStepKey, setNextStepKey] = useState(step.nextStepKey ?? '');
  // The newer kinds' settings: branches, a wait, an API call, a label or tag, a flow
  const [extras, setExtras] = useState<BotStepExtrasValue>(() => extrasFrom(step));
  const [handoffAssignee, setHandoffAssignee] = useState(step.handoffAssignee ?? '');
  const [handoffLabel, setHandoffLabel] = useState(step.handoffLabel ?? '');
  const [handoffStatus, setHandoffStatus] = useState<string>(step.handoffStatus ?? '');
  const { agents } = useWaAgents();

  const fail = (e: unknown) => showToast.error(errorMessage(e, 'Failed'));

  // The menu goes out as buttons up to 3 options and as a list from 4
  const filled = options.filter((o) => o.label.trim());
  const asList = filled.length > MENU_MAX_BUTTONS;
  const labelMax = asList ? LIST_LABEL_MAX : BUTTON_LABEL_MAX;
  const labelError = (o: OptionDraft): string | undefined => {
    const label = o.label.trim();
    if (label.length > labelMax) {
      return asList
        ? `A list shows ${LIST_LABEL_MAX} characters`
        : `A button shows ${BUTTON_LABEL_MAX} characters (${LIST_LABEL_MAX} in a list of 4 or more)`;
    }
    const same = filled.filter((x) => x.label.trim().toLowerCase() === label.toLowerCase());
    if (label && same.length > 1) return 'Another option has this label';
    return undefined;
  };
  const menuInvalid =
    kind === 'choice' &&
    (filled.length === 0 ||
      filled.length > MENU_MAX_OPTIONS ||
      filled.some((o) => labelError(o) || o.description.trim().length > LIST_DESCRIPTION_MAX));

  const isMessageKind = MESSAGE_KINDS.includes(kind);
  const header = menuHeaderOut(menuHeader, asList);

  // A template step stores a template id and its {{n}} values alone, so a
  // template that needs more (a header file, a link value, carousel cards)
  // would be refused by Meta mid-conversation. The server refuses it too.
  const templateSpec = template && template.id === templateId ? analyzeTemplate(template) : null;
  const templateBeyond = templateSpec ? templateParamsBeyondBody(templateSpec) : [];
  const templateProblem = !templateSpec
    ? null
    : templateSpec.carouselCards.length > 0
      ? 'A carousel template needs media for each card, which a flow cannot supply. Pick a template without cards.'
      : templateBeyond.length > 0
        ? `This template needs ${templateBeyond.join(', ')}, which a flow cannot supply. Pick a template that needs body values alone.`
        : null;

  // What stops the step from being saved, in a sentence
  const retryOut = replyOut(retry);
  const retryProblem = ANSWER_KINDS.includes(kind) ? replyDraftError(retry, true) : null;
  const problem =
    kind === 'choice'
      ? header.error
      : isMessageKind
        ? replyDraftError(message, true)
        : kind === 'ask_flow'
          ? (form.error ?? (replyOut(form) ? null : 'Choose the form to send'))
          : kind === 'send_template'
            ? templateId
              ? templateProblem
              : 'Pick the template to send'
            : EXTRA_KINDS.includes(kind)
              ? extrasProblem(kind, extras, value)
              : retryProblem;

  const updateOption = (id: string, patch: Partial<OptionDraft>) =>
    setOptions((all) => all.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  const removeOption = (id: string) => setOptions((all) => all.filter((o) => o.id !== id));
  const addOption = () =>
    setOptions((all) => [
      ...all,
      { id: newOptionRowId(), label: '', value: '', description: '', next: '' },
    ]);

  const saveMut = useMutation({
    mutationFn: () => {
      const stepKind = kind as WaBotStepKind;
      const sendsMessage = MESSAGE_KINDS.includes(stepKind);
      const asks = stepKind === 'ask' || stepKind === 'choice' || stepKind === 'ask_location';
      return svc.updateBotStep(flow.id, step.id, {
        kind: stepKind,
        // A whole message keeps its words in `prompt`: the server derives them
        prompt: asks ? prompt.trim() || null : null,
        content: sendsMessage ? replyOut(message) : stepKind === 'ask_flow' ? replyOut(form) : null,
        menuHeader: stepKind === 'choice' ? header.value : null,
        menuFooter: stepKind === 'choice' ? menuFooter.trim() || null : null,
        saveAs: saveAs.trim() || null,
        validation: validation as WaBotStep['validation'],
        choices: stepKind === 'choice' ? fromDrafts(options) : null,
        listButtonText: stepKind === 'choice' ? listButtonText.trim() || null : null,
        retryMessage: retryOut ? replyContentText(retryOut).trim() || null : null,
        retryContent: retryOut && retryOut.type !== 'text' ? retryOut : null,
        value: value.trim() || null,
        templateId: stepKind === 'send_template' ? templateId || null : null,
        templateVariables:
          stepKind === 'send_template' && templateVariables.some((v) => v.trim())
            ? templateVariables
            : null,
        nextStepKey: nextStepKey || null,
        handoffAssignee: handoffAssignee.trim() || null,
        handoffLabel: handoffLabel.trim() || null,
        handoffStatus:
          stepKind === 'handoff' ? ((handoffStatus || null) as 'OPEN' | 'PENDING' | null) : null,
        ...extrasPayload(stepKind, extras),
      });
    },
    onSuccess: () => {
      showToast.success('Step saved');
      onChanged();
    },
    onError: fail,
  });

  const deleteMut = useMutation({
    mutationFn: () => svc.deleteBotStep(flow.id, step.id),
    onSuccess: () => {
      showToast.success('Step deleted');
      onChanged();
    },
    onError: fail,
  });

  const hint = STEP_KINDS.find((k) => k.value === kind)?.hint ?? '';
  const slotKey = saveAs.trim() || (kind === 'ask_location' ? 'location' : 'form');
  const templateValueCount = templateSpec && !templateProblem ? templateSpec.bodyPositional : 0;

  return (
    <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <code className="rounded bg-white px-1.5 py-0.5 text-xs font-semibold text-[var(--text)]">
          {step.key}
        </code>
        <div className="w-56 max-w-full">
          <Select
            options={STEP_KINDS.map((k) => ({ value: k.value, label: k.label }))}
            value={kind}
            onChange={setKind}
            size="sm"
            clearable={false}
          />
        </div>
        <span className="min-w-0 flex-1 text-[11px] text-[var(--text-muted)]">{hint}</span>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Delete step ${step.key}`}
          leftIcon={<Trash2 className="h-4 w-4 text-red-600" />}
          onClick={async () => {
            const ok = await confirmDialog({
              title: `Delete step "${step.key}"?`,
              message:
                'Anyone waiting on this step is released from the flow. A step another step or option still goes to cannot be deleted until that points elsewhere.',
              confirmLabel: 'Delete',
              variant: 'danger',
            });
            if (ok) deleteMut.mutate();
          }}
        />
      </div>

      {isMessageKind && (
        <div className="rounded-lg border border-[var(--border)] bg-white p-2.5">
          <ReplyContentEditor
            key={`step-${step.id}-message`}
            label={
              kind === 'message'
                ? 'Message'
                : kind === 'handoff'
                  ? 'Message before the handoff (optional)'
                  : 'Closing message (optional)'
            }
            area="bot-flows"
            types={['text', 'media', 'interactive', 'location', 'contacts']}
            value={message.content}
            onChange={setMessage}
            placeholder={
              kind === 'handoff'
                ? "Thanks — I'm passing you to a colleague now."
                : kind === 'end'
                  ? 'Thanks, that is everything we need!'
                  : 'Thanks, {{name}}!'
            }
            hint={
              kind === 'message'
                ? `${SLOT_HINT} Buttons and lists sent here do not wait for a tap: use Offer a menu for that.`
                : `${SLOT_HINT} Leave the text empty to send nothing.`
            }
          />
        </div>
      )}

      {(kind === 'ask' || kind === 'choice' || kind === 'ask_location') && (
        <FormattedTextarea
          label={kind === 'ask_location' ? 'Message above the Send location button' : 'Question'}
          value={prompt}
          onChange={setPrompt}
          rows={2}
          maxLength={1024}
          placeholder={
            kind === 'choice'
              ? 'How can we help?'
              : kind === 'ask_location'
                ? 'Where should we come? Tap below to share your location.'
                : "What's your name?"
          }
          helperText={SLOT_HINT}
        />
      )}

      {kind === 'ask_flow' && (
        <div className="rounded-lg border border-[var(--border)] bg-white p-2.5">
          <ReplyContentEditor
            key={`step-${step.id}-form`}
            label="The form"
            area="bot-flows"
            types={['interactive']}
            interactiveKinds={['flow']}
            value={form.content}
            onChange={setForm}
            hint={`Sent with a button that opens the form; the flow waits until the customer submits it. ${SLOT_HINT}`}
          />
        </div>
      )}

      {kind === 'choice' && (
        <div className="grid gap-3 rounded-lg border border-[var(--border)] bg-white p-2.5 sm:grid-cols-2">
          <div className="space-y-2">
            <Select
              label="Header (optional)"
              options={MENU_HEADER_OPTIONS}
              value={menuHeader.type}
              onChange={(v) =>
                setMenuHeader((h) => ({
                  ...h,
                  type: v as MenuHeaderDraft['type'],
                  file: undefined,
                }))
              }
              size="sm"
              clearable={false}
            />
            {menuHeader.type === 'text' && (
              <Input
                value={menuHeader.text}
                onChange={(e) => setMenuHeader((h) => ({ ...h, text: e.target.value }))}
                maxLength={MENU_HEADER_TEXT_MAX}
                placeholder="Title (no formatting: WhatsApp shows a header plain)"
                aria-label="Header text"
                inputSize="sm"
              />
            )}
            {menuHeader.type !== 'none' && menuHeader.type !== 'text' && (
              <>
                {menuHeader.file ? (
                  <UploadedFile
                    file={menuHeader.file}
                    onRemove={() => setMenuHeader((h) => ({ ...h, file: undefined }))}
                  />
                ) : (
                  <div className="flex gap-2">
                    <Input
                      type="url"
                      value={menuHeader.link}
                      onChange={(e) => setMenuHeader((h) => ({ ...h, link: e.target.value }))}
                      placeholder="https://example.com/file"
                      aria-label="Header file address"
                      inputSize="sm"
                    />
                    <UploadButton
                      target={{ area: 'bot-flows' }}
                      accept={MENU_HEADER_ACCEPT[menuHeader.type]}
                      label="Upload"
                      onUploaded={(up) =>
                        setMenuHeader((h) => ({
                          ...h,
                          file: up.file,
                          link: '',
                          filename: h.filename || up.name,
                        }))
                      }
                    />
                  </div>
                )}
                {menuHeader.type === 'document' && (
                  <Input
                    value={menuHeader.filename}
                    onChange={(e) => setMenuHeader((h) => ({ ...h, filename: e.target.value }))}
                    placeholder="File name the customer sees (optional)"
                    aria-label="Document file name"
                    inputSize="sm"
                  />
                )}
              </>
            )}
          </div>
          <FormattedTextarea
            label="Footer (optional)"
            value={menuFooter}
            onChange={setMenuFooter}
            singleLine
            maxLength={MENU_FOOTER_MAX}
            placeholder="Small print under the menu"
          />
        </div>
      )}

      {kind === 'choice' && (
        <div className="space-y-2 rounded-lg border border-[var(--border)] bg-white p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[var(--text)]">Menu options</p>
            <p className="text-[11px] text-[var(--text-muted)]">
              {filled.length === 0
                ? 'Add at least one option'
                : asList
                  ? `${filled.length} of ${MENU_MAX_OPTIONS}, sent as a list`
                  : `${filled.length} of ${MENU_MAX_BUTTONS}, sent as buttons (a 4th makes it a list)`}
            </p>
          </div>
          {options.map((o, i) => (
            <div
              key={o.id}
              className="grid gap-2 rounded-md border border-[var(--border)] p-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto] sm:items-start"
            >
              <Input
                label={`Option ${i + 1}`}
                value={o.label}
                onChange={(e) => updateOption(o.id, { label: e.target.value })}
                placeholder="Track my order"
                error={labelError(o)}
                inputSize="sm"
              />
              <Input
                label="Saved as (optional)"
                value={o.value}
                onChange={(e) => updateOption(o.id, { value: e.target.value })}
                placeholder="(the label)"
                inputSize="sm"
              />
              <Select
                label="Then go to"
                options={stepOptions(flow.steps, o.next)}
                value={o.next}
                onChange={(v) => updateOption(o.id, { next: v })}
                placeholder="The step's own next step"
                size="sm"
                searchable
              />
              <div className="flex justify-end sm:pt-5">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove option ${i + 1}`}
                  leftIcon={<Trash2 className="h-4 w-4 text-red-600" />}
                  onClick={() => removeOption(o.id)}
                />
              </div>
              {asList && (
                <div className="sm:col-span-4">
                  <Input
                    label="Description (optional, shown under it in the list)"
                    value={o.description}
                    onChange={(e) => updateOption(o.id, { description: e.target.value })}
                    maxLength={LIST_DESCRIPTION_MAX}
                    placeholder="See where your parcel is"
                    inputSize="sm"
                  />
                </div>
              )}
            </div>
          ))}
          <div className="flex flex-wrap items-end justify-between gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={addOption}
              disabled={options.length >= MENU_MAX_OPTIONS}
            >
              Add option
            </Button>
            {asList && (
              <div className="w-full sm:w-56">
                <Input
                  label="List button"
                  value={listButtonText}
                  onChange={(e) => setListButtonText(e.target.value)}
                  maxLength={LIST_BUTTON_MAX}
                  placeholder="Choose"
                  inputSize="sm"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {kind === 'send_template' && (
        <div className="space-y-2 rounded-lg border border-[var(--border)] bg-white p-2.5">
          <TemplatePicker
            label="Template"
            value={templateId}
            onChange={(t) => {
              setTemplateId(t?.id ?? '');
              setTemplate(t);
              // A different template has different placeholders: old values
              // would land in the wrong slots
              setTemplateVariables([]);
            }}
            onResolve={setTemplate}
          />
          {templateValueCount > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              <p className="text-xs font-semibold text-[var(--text-muted)] sm:col-span-2">
                Template values: text, {'{{slot}}'} for an answer this flow saved, or the
                contact&apos;s {'{{name}}'}, {'{{phone}}'} or a field below
              </p>
              {Array.from({ length: templateValueCount }, (_, vi) => (
                <FormattedInput
                  key={vi}
                  label={`{{${vi + 1}}}`}
                  value={templateVariables[vi] ?? ''}
                  placeholder="{{name}}"
                  inputSize="sm"
                  onChange={(value) => {
                    const next = [...templateVariables];
                    next[vi] = value;
                    setTemplateVariables(next);
                  }}
                />
              ))}
              <div className="sm:col-span-2">
                <ContactFieldTokens />
              </div>
            </div>
          )}
          {/* The template as it will land; the flow fills in its {{slots}} */}
          {template && templateSpec && !templateProblem && (
            <TemplatePreviewBubble
              template={template}
              values={{
                bodyParams: Array.from(
                  { length: templateValueCount },
                  (_, vi) => templateVariables[vi] ?? '',
                ),
              }}
              note={
                templateVariables.some((v) => v.includes('{{'))
                  ? "{{slot}} values are shown as typed: each customer's own answers go in."
                  : undefined
              }
            />
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {(kind === 'ask' ||
          kind === 'choice' ||
          kind === 'set_attribute' ||
          kind === 'ask_location' ||
          kind === 'ask_flow') && (
          <Input
            label={
              kind === 'set_attribute'
                ? 'Contact field'
                : kind === 'ask_flow'
                  ? 'Save the answers as'
                  : 'Save the answer as'
            }
            value={saveAs}
            onChange={(e) => setSaveAs(e.target.value)}
            placeholder={
              kind === 'ask_location' ? 'location' : kind === 'ask_flow' ? 'form' : 'name'
            }
            helperText={
              kind === 'ask_location'
                ? `Reuse it as {{${slotKey}}} (latitude,longitude), or {{${slotKey}.latitude}}, {{${slotKey}.longitude}}, {{${slotKey}.name}} and {{${slotKey}.address}}.`
                : kind === 'ask_flow'
                  ? `Each answer as {{${slotKey}.<field name>}}; {{${slotKey}}} reads "submitted".`
                  : kind === 'set_attribute'
                    ? `The contact attribute it sets; templates read it as {{attr.${saveAs.trim() || 'key'}}}. A contact field's type applies to the value.`
                    : 'Reuse it later as {{name}} in any message, template parameter or value.'
            }
          />
        )}
        {/* A contact field in one tap, for the set step */}
        {kind === 'set_attribute' && contactFields.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 text-xs sm:col-span-2">
            <span className="text-[var(--text-muted)]">Contact fields:</span>
            {contactFields.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setSaveAs(f.key)}
                className={cn(
                  'rounded-full border px-2 py-0.5',
                  saveAs.trim() === f.key
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                    : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
        {kind === 'ask' && (
          <Select
            label="Accept"
            options={VALIDATIONS}
            value={validation}
            onChange={setValidation}
            clearable={false}
          />
        )}
        {kind === 'set_attribute' && (
          <Input
            label="Value"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="{{name}}"
          />
        )}
        {kind === 'handoff' && (
          <>
            <Select
              label="Assign to"
              options={agentOptions(agents, handoffAssignee)}
              value={handoffAssignee}
              onChange={setHandoffAssignee}
              placeholder="Nobody"
              searchable
            />
            <Input
              label="Add label"
              value={handoffLabel}
              onChange={(e) => setHandoffLabel(e.target.value)}
              placeholder="needs-human"
            />
            <Select
              label="Set status to"
              options={HANDOFF_STATUS_OPTIONS}
              value={handoffStatus}
              onChange={setHandoffStatus}
              clearable={false}
            />
          </>
        )}
        {EXTRA_KINDS.includes(kind) && (
          <div className="sm:col-span-2">
            <BotStepExtras
              kind={kind}
              flowId={flow.id}
              value={extras}
              onChange={setExtras}
              tagOrLabel={value}
              onTagOrLabel={setValue}
              stepOptions={stepOptions(flow.steps)}
            />
          </div>
        )}
        {kind !== 'handoff' && kind !== 'end' && kind !== 'go_to_flow' && (
          <div>
            <Select
              label={kind === 'condition' ? 'When no branch holds, go to' : 'Then go to'}
              options={stepOptions(flow.steps, nextStepKey)}
              value={nextStepKey}
              onChange={setNextStepKey}
              placeholder="End the flow"
              searchable
            />
            {kind === 'choice' && (
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                For the options that don&apos;t name their own next step.
              </p>
            )}
          </div>
        )}
      </div>

      {ANSWER_KINDS.includes(kind) && (
        <ReplyContentEditor
          key={`step-${step.id}-retry`}
          label="If the answer is not accepted"
          area="bot-flows"
          value={retry.content}
          onChange={setRetry}
          maxLength={1024}
          placeholder={
            kind === 'ask_location'
              ? 'Please tap Send location so we know where you are.'
              : kind === 'ask_flow'
                ? 'Please fill in the form above to carry on.'
                : "Sorry, that doesn't look right — could you try again?"
          }
          hint={
            kind === 'ask'
              ? "Sent when an answer fails its check; any kind of message. After 3 answers in a row it can't use, the flow ends with its cancel message."
              : "Text alone takes the question's place when it is asked again; anything more (a photo, buttons...) is sent on its own, then the question as first asked. After 3 answers in a row it can't use, the flow ends with its cancel message."
          }
        />
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {problem && (
          <p className="min-w-0 flex-1 text-xs text-[var(--error)]" role="alert">
            {problem}
          </p>
        )}
        <Button
          size="sm"
          leftIcon={<Save className="h-4 w-4" />}
          isLoading={saveMut.isPending}
          disabled={menuInvalid || !!problem}
          onClick={() => saveMut.mutate()}
        >
          Save step
        </Button>
      </div>
    </div>
  );
}
