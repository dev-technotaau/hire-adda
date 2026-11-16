'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lightbulb, Plus, Save, Tags, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { INTENT_LABELS } from '@/lib/wa-assist';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaAssistIntent, WaSettings } from '@/types/whatsapp';
import Tooltip from '@/components/ui/Tooltip';

const CONFIDENCE = [
  { value: '60', label: 'Fairly sure (answers more, sometimes off)' },
  { value: '70', label: 'Sure (recommended)' },
  { value: '80', label: 'Very sure' },
  { value: '90', label: 'Almost certain (answers least)' },
];

const HANDOFF = [
  { value: 'off', label: 'Never (keyword rules and bots decide)' },
  { value: 'asked', label: 'When the customer asks for a person' },
  { value: 'unanswered', label: 'When they ask for a person, or ask something no FAQ answers' },
];

/** One row of the operator's own topics: a built-in one with extra words, or a new one */
interface TopicRow {
  /** A built-in key, or '' for a new topic named by its label */
  key: string;
  label: string;
  words: string;
}

const NEW_TOPIC = '__new__';

function keyFromLabel(label: string, taken: Set<string>): string {
  let base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  if (!/^[a-z]/.test(base)) base = `topic_${base}`.replace(/_+$/, '');
  let key = base || 'topic';
  for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`;
  return key;
}

/**
 * Settings → Assistant: the free assistant. Everything it reads (FAQ matches,
 * what a chat is about, the customer's mood, the summary) comes from word lists
 * on our own server; translation and written summaries run in Chrome on the
 * agent's computer. No outside service and nothing to pay for.
 */
export default function AssistSection() {
  const { can } = usePermissions();
  const canEdit = can(PERM.WA_SETTINGS_EDIT);
  const { data } = useQuery({ queryKey: ['wa-settings'], queryFn: () => svc.getSettings() });
  const settings = data?.data;
  return (
    <section className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <Lightbulb className="h-4 w-4 text-amber-500" aria-hidden="true" /> Assistant
        </h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Free and private. Suggested replies, what a chat is about, the customer&apos;s mood and
          the summary come from word lists on your own server; nothing is sent anywhere. Agents
          using desktop Chrome 138 or later can also translate messages both ways and get a written
          summary, made by Chrome on their own computer. Open it with the light bulb beside the
          message box.
        </p>
      </div>
      {!settings ? (
        <div className="h-40 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
      ) : (
        <>
          <AssistSettingsForm
            key={JSON.stringify([
              settings.assistFaqAnswer,
              settings.assistFaqMinConfidence,
              settings.assistAutoTag,
              settings.assistHandoffNote,
              settings.assistHandoff,
              settings.assistHandoffReply,
            ])}
            settings={settings}
            canEdit={canEdit}
          />
          <TopicsCard
            key={JSON.stringify(settings.assistIntents ?? null)}
            settings={settings}
            canEdit={canEdit}
          />
        </>
      )}
    </section>
  );
}

function AssistSettingsForm({ settings, canEdit }: { settings: WaSettings; canEdit: boolean }) {
  const qc = useQueryClient();
  const [faq, setFaq] = useState(!!settings.assistFaqAnswer);
  const [confidence, setConfidence] = useState(String(settings.assistFaqMinConfidence ?? 70));
  const [autoTag, setAutoTag] = useState(!!settings.assistAutoTag);
  const [handoffNote, setHandoffNote] = useState(settings.assistHandoffNote ?? true);
  const [handoff, setHandoff] = useState<string>(settings.assistHandoff ?? 'off');
  const [handoffReply, setHandoffReply] = useState(settings.assistHandoffReply ?? '');
  const save = useMutation({
    mutationFn: () =>
      svc.updateSettings({
        assistFaqAnswer: faq,
        assistFaqMinConfidence: Number(confidence) || 70,
        assistAutoTag: autoTag,
        assistHandoffNote: handoffNote,
        assistHandoff: handoff as WaSettings['assistHandoff'],
        assistHandoffReply: handoffReply.trim() || null,
      }),
    onSuccess: () => {
      showToast.success('Assistant settings saved');
      void qc.invalidateQueries({ queryKey: ['wa-settings'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The settings could not be saved')),
  });

  return (
    <div className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
      <fieldset disabled={!canEdit} className="space-y-3">
        <Checkbox
          id="wa-assist-faq"
          label="Answer questions with the FAQ that clearly covers them"
          description="When a customer asks in their own words and one active FAQ clearly fits, the bot sends its answer. Keyword rules still come first, and nothing is sent while an agent is in the chat."
          checked={faq}
          onChange={(e) => setFaq(e.target.checked)}
        />
        <div className="max-w-md">
          <Select
            label="How sure it must be"
            options={CONFIDENCE}
            value={confidence}
            onChange={setConfidence}
            clearable={false}
            disabled={!faq || !canEdit}
          />
        </div>
        <div className="max-w-md space-y-2">
          <Select
            label="Hand the chat to a person"
            options={HANDOFF}
            value={handoff}
            onChange={setHandoff}
            clearable={false}
            disabled={!canEdit}
          />
          <p className="text-xs text-[var(--text-muted)]">
            {handoff === 'unanswered' && !faq
              ? 'Questions no FAQ answers are handed over only while FAQ answers are on; until then, only requests for a person are.'
              : 'The chat goes to routing like any handoff: the bot stops answering it for an hour and the summary note is left. “A person” is understood in English, Hindi and Hinglish (“agent”, “customer care”, “kisi se baat karni hai”).'}
          </p>
          <Textarea
            label="What to tell them (optional)"
            rows={2}
            maxLength={1024}
            value={handoffReply}
            disabled={handoff === 'off' || !canEdit}
            onChange={(e) => setHandoffReply(e.target.value)}
            placeholder="Sure, someone from our team will reply here shortly."
            helperText="Not sent when the away or the welcome message is about to answer."
          />
        </div>
        <Checkbox
          id="wa-assist-tag"
          label="Tag contacts with what they ask about"
          description="Adds a tag such as intent:refund or intent:pricing to the contact. Automations can start on these tags, and segments can use them."
          checked={autoTag}
          onChange={(e) => setAutoTag(e.target.checked)}
        />
        <Checkbox
          id="wa-assist-handoff"
          label="When the bot hands a chat to a person, add a summary note"
          description="What the customer wants, their mood and the messages that say the most, as a note on the chat."
          checked={handoffNote}
          onChange={(e) => setHandoffNote(e.target.checked)}
        />
      </fieldset>
      {canEdit && (
        <div className="flex justify-end">
          <Button
            size="sm"
            leftIcon={<Save className="h-4 w-4" />}
            isLoading={save.isPending}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </div>
      )}
    </div>
  );
}

function TopicsCard({ settings, canEdit }: { settings: WaSettings; canEdit: boolean }) {
  const qc = useQueryClient();
  const intentsQ = useQuery({
    queryKey: ['wa-assist-intents'],
    queryFn: async () => (await svc.listAssistIntents()).data ?? [],
  });
  const [rows, setRows] = useState<TopicRow[]>(() =>
    (settings.assistIntents ?? []).map((i) => ({
      key: i.key,
      label: i.label ?? '',
      words: i.keywords.join(', '),
    })),
  );
  const builtIns = Object.keys(INTENT_LABELS);
  const topicOptions = [
    ...builtIns.map((k) => ({ value: k, label: `Add words to “${INTENT_LABELS[k]}”` })),
    { value: NEW_TOPIC, label: 'A new topic' },
  ];

  const save = useMutation({
    mutationFn: () => {
      const taken = new Set<string>(builtIns);
      const out: Array<{ key: string; label?: string; keywords: string[] }> = [];
      for (const r of rows) {
        const keywords = r.words
          .split(',')
          .map((w) => w.trim().toLowerCase())
          .filter(Boolean)
          .slice(0, 100);
        const label = r.label.trim();
        if (r.key && builtIns.includes(r.key)) {
          if (keywords.length || label)
            out.push({ key: r.key, ...(label ? { label } : {}), keywords });
          continue;
        }
        if (!label || !keywords.length) continue;
        const key = r.key && !builtIns.includes(r.key) ? r.key : keyFromLabel(label, taken);
        taken.add(key);
        out.push({ key, label, keywords });
      }
      return svc.updateSettings({ assistIntents: out.length ? out : null });
    },
    onSuccess: () => {
      showToast.success('Topics saved');
      void qc.invalidateQueries({ queryKey: ['wa-settings'] });
      void qc.invalidateQueries({ queryKey: ['wa-assist-intents'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The topics could not be saved')),
  });

  const update = (i: number, patch: Partial<TopicRow>) =>
    setRows((cur) => cur.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const intents: WaAssistIntent[] = intentsQ.data ?? [];

  return (
    <div className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-4">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
        <Tags className="h-4 w-4" aria-hidden="true" /> What chats are about
      </h3>
      <p className="text-xs text-[var(--text-muted)]">
        A chat is marked with the topic whose words its customer uses most (English, Hindi and
        Hinglish words are built in). Add your own words to a topic, or your own topics. Your topics
        win a tie with the built-in ones.
      </p>
      {intents.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {intents.map((i) => (
            <Tooltip key={i.key} content={i.keywords.slice(0, 30).join(', ')} inline>
              <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs text-sky-800">
                {i.label}
              </span>
            </Tooltip>
          ))}
        </div>
      )}
      <fieldset disabled={!canEdit} className="space-y-2">
        {rows.map((r, i) => {
          const isBuiltIn = !!r.key && builtIns.includes(r.key);
          return (
            <div
              key={i}
              className="grid gap-2 rounded-lg border border-[var(--border)] p-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,10rem)_minmax(0,1fr)_auto] sm:items-end"
            >
              <Select
                label="Topic"
                options={topicOptions}
                value={isBuiltIn ? r.key : NEW_TOPIC}
                onChange={(v) => update(i, { key: v === NEW_TOPIC ? '' : v })}
                clearable={false}
              />
              <Input
                label={isBuiltIn ? 'Rename (optional)' : 'Name'}
                value={r.label}
                maxLength={60}
                onChange={(e) => update(i, { label: e.target.value })}
                placeholder={isBuiltIn ? INTENT_LABELS[r.key] : 'e.g. Franchise'}
              />
              <Input
                label="Words, separated by commas"
                value={r.words}
                onChange={(e) => update(i, { words: e.target.value })}
                placeholder="e.g. dealership, franchise, distributor"
              />
              <Button
                variant="ghost"
                size="sm"
                aria-label="Remove this topic"
                onClick={() => setRows((cur) => cur.filter((_, n) => n !== i))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          );
        })}
      </fieldset>
      {canEdit && (
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            disabled={rows.length >= 40}
            onClick={() => setRows((cur) => [...cur, { key: '', label: '', words: '' }])}
          >
            Add a topic or words
          </Button>
          <Button
            size="sm"
            leftIcon={<Save className="h-4 w-4" />}
            isLoading={save.isPending}
            onClick={() => save.mutate()}
          >
            Save topics
          </Button>
        </div>
      )}
    </div>
  );
}
