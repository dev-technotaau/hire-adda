'use client';

import { useState, useSyncExternalStore, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Languages, Lightbulb, ListChecks, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import { showToast } from '@/components/ui/Toast';
import { useClickOutside } from '@/hooks/use-click-outside';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { MOOD_CHIP } from '@/lib/wa-assist';
import {
  agentLanguage,
  detectLanguageOnDevice,
  languageName,
  onDeviceAi,
  prepareLanguageDetector,
  summariseOnDevice,
  translateOnDevice,
} from '@/lib/wa-on-device-ai';
import {
  getAutoTranslate,
  setAutoTranslate,
  subscribeAutoTranslate,
} from '@/lib/wa-auto-translate';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaConversationAssist } from '@/types/whatsapp';

/**
 * The composer's Assist panel: replies the team already wrote that fit what
 * the customer asked (FAQs and saved replies), what the chat is about and the
 * customer's mood, a summary, and translation both ways.
 *
 * The suggestions, intent, mood and summary lines come from the server's own
 * word lists (free, nothing sent anywhere); translation and the written summary
 * use Chrome's built-in AI on this device, where the browser has it.
 */
export default function AssistPopover({
  containerRef,
  conversationId,
  draft,
  onClose,
  onInsert,
  onReplaceDraft,
}: {
  /** Trigger + popover wrapper; anything outside it dismisses the popover. */
  containerRef: RefObject<HTMLDivElement | null>;
  conversationId: string;
  /** The message being written, for "translate my reply" */
  draft?: string;
  onClose: () => void;
  onInsert: (text: string) => void;
  onReplaceDraft?: (text: string) => void;
}) {
  useClickOutside(containerRef, onClose, true);
  const ai = onDeviceAi();
  // This browser translates customers’ messages as they come (AutoTranslation)
  const autoTranslate = useSyncExternalStore(subscribeAutoTranslate, getAutoTranslate, () => false);
  const [busy, setBusy] = useState<'theirs' | 'mine' | 'summary' | null>(null);
  const [theirsTranslated, setTheirsTranslated] = useState<string | null>(null);
  const [theirLanguage, setTheirLanguage] = useState<string | null>(null);
  const [written, setWritten] = useState<string | null>(null);

  const assistQ = useQuery({
    queryKey: ['wa-assist', conversationId],
    queryFn: async () =>
      (await svc.getConversationAssist(conversationId)).data as WaConversationAssist,
    staleTime: 10_000,
  });
  const assist = assistQ.data;
  const me = agentLanguage();

  /** Their language: Chrome's detector on their words, else the server's reading */
  const languageOfTheirs = async (): Promise<string | null> =>
    theirLanguage ??
    (await detectLanguageOnDevice(assist?.customerTurn ?? '')) ??
    assist?.language?.code ??
    null;

  const translateTheirs = async () => {
    if (!assist?.customerTurn) return;
    setBusy('theirs');
    try {
      const from = await languageOfTheirs();
      if (!from) {
        showToast.info('Could not tell which language they write in');
        return;
      }
      setTheirLanguage(from);
      if (from === me) {
        setTheirsTranslated(assist.customerTurn);
        return;
      }
      const out = await translateOnDevice(assist.customerTurn, from, me);
      if (out === null) {
        showToast.error(
          `Chrome cannot translate ${languageName(from)} to ${languageName(me)} on this device`,
        );
      } else {
        setTheirsTranslated(out);
      }
    } finally {
      setBusy(null);
    }
  };

  const translateMine = async () => {
    if (!draft?.trim() || !onReplaceDraft) return;
    setBusy('mine');
    try {
      const to = await languageOfTheirs();
      if (!to) {
        showToast.info('Could not tell which language they write in');
        return;
      }
      setTheirLanguage(to);
      if (to === me) {
        showToast.info(`They write in ${languageName(me)} too`);
        return;
      }
      const out = await translateOnDevice(draft, me, to);
      if (out === null) {
        showToast.error(
          `Chrome cannot translate ${languageName(me)} to ${languageName(to)} on this device`,
        );
      } else {
        onReplaceDraft(out);
        showToast.success(`Your reply is now in ${languageName(to)}. Read it over before sending.`);
      }
    } finally {
      setBusy(null);
    }
  };

  const writeSummary = async () => {
    if (!assist?.transcript) return;
    setBusy('summary');
    try {
      const out = await summariseOnDevice(
        assist.transcript,
        'A WhatsApp chat between a customer and a business',
      );
      if (out === null) showToast.error('Chrome could not write a summary on this device');
      else setWritten(out);
    } finally {
      setBusy(null);
    }
  };

  const mood = assist?.sentiment ? MOOD_CHIP[assist.sentiment.label] : null;

  return (
    <div className="absolute bottom-14 left-3 z-20 max-h-[70dvh] w-96 max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-lg border border-[var(--border)] bg-white shadow-lg">
      <div className="sticky top-0 flex items-center gap-2 border-b border-[var(--border)] bg-white px-3 py-2">
        <Lightbulb className="h-4 w-4 text-amber-500" aria-hidden />
        <span className="text-xs font-semibold text-[var(--text)]">Assist</span>
        <button type="button" onClick={onClose} aria-label="Close assist" className="ml-auto">
          <X className="h-4 w-4" />
        </button>
      </div>

      {assistQ.isLoading ? (
        <p className="p-3 text-sm text-[var(--text-muted)]">Reading the chat…</p>
      ) : assistQ.isError || !assist ? (
        <p className="p-3 text-sm text-red-600">
          {errorMessage(assistQ.error, 'Could not read the chat')}
        </p>
      ) : (
        <div className="space-y-3 p-3">
          {(assist.intent || mood || assist.language) && (
            <div className="flex flex-wrap gap-1.5 text-xs">
              {assist.intent && (
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800">
                  {assist.intent.label}
                </span>
              )}
              {mood && (
                <span className={cn('rounded-full px-2 py-0.5', mood.className)}>{mood.label}</span>
              )}
              {assist.language && (
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-gray-700">
                  {assist.language.name}
                </span>
              )}
            </div>
          )}

          <section>
            <h3 className="mb-1 text-xs font-semibold text-[var(--text)]">Suggested replies</h3>
            {!assist.suggestions.length ? (
              <p className="text-xs text-[var(--text-muted)]">
                No FAQ or saved reply fits what they wrote. Add one, and it is suggested next time.
              </p>
            ) : (
              <ul className="space-y-1">
                {assist.suggestions.map((s) => (
                  <li key={`${s.kind}-${s.id}`}>
                    <button
                      type="button"
                      onClick={() => {
                        onInsert(s.text);
                        onClose();
                      }}
                      className="w-full rounded-md border border-[var(--border)] px-2 py-1.5 text-left hover:bg-[var(--bg-secondary)]"
                    >
                      <span className="block text-xs font-medium text-[var(--text)]">
                        {s.kind === 'faq' ? 'FAQ' : 'Saved reply'}: {s.title}
                      </span>
                      <span className="line-clamp-2 block text-xs text-[var(--text-muted)]">
                        {s.text}
                      </span>
                      {s.rich && (
                        <span className="block text-[10px] text-amber-700">
                          Has a file or buttons: this puts in its text; send it whole from{' '}
                          {s.kind === 'faq' ? 'FAQs' : 'Saved replies'}.
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {assist.summary.length > 0 && (
            <section>
              <h3 className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--text)]">
                <ListChecks className="h-3.5 w-3.5" aria-hidden /> Summary
              </h3>
              <ul className="space-y-0.5 text-xs text-[var(--text)]">
                {assist.summary.map((line) => (
                  <li key={line}>• {line}</li>
                ))}
              </ul>
              {ai.summarize && (
                <div className="mt-2">
                  {written ? (
                    <p className="rounded-md bg-[var(--bg-secondary)] p-2 text-xs whitespace-pre-line text-[var(--text)]">
                      {written}
                    </p>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      isLoading={busy === 'summary'}
                      disabled={!!busy}
                      onClick={() => void writeSummary()}
                    >
                      Write a summary with Chrome
                    </Button>
                  )}
                </div>
              )}
            </section>
          )}

          {ai.translate ? (
            <section>
              <h3 className="mb-1 flex items-center gap-1 text-xs font-semibold text-[var(--text)]">
                <Languages className="h-3.5 w-3.5" aria-hidden /> Translate
              </h3>
              {theirsTranslated && (
                <p className="mb-2 rounded-md bg-[var(--bg-secondary)] p-2 text-xs whitespace-pre-line text-[var(--text)]">
                  {theirsTranslated}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {assist.customerTurn && !theirsTranslated && (
                  <Button
                    variant="outline"
                    size="sm"
                    isLoading={busy === 'theirs'}
                    disabled={!!busy}
                    onClick={() => void translateTheirs()}
                  >
                    Their messages in {languageName(me)}
                  </Button>
                )}
                {onReplaceDraft && (
                  <Button
                    variant="outline"
                    size="sm"
                    isLoading={busy === 'mine'}
                    disabled={!!busy || !draft?.trim()}
                    tooltip={draft?.trim() ? undefined : 'Write your reply first'}
                    onClick={() => void translateMine()}
                  >
                    My reply in{' '}
                    {theirLanguage || assist.language
                      ? languageName(theirLanguage ?? assist.language?.code ?? '')
                      : 'their language'}
                  </Button>
                )}
              </div>
              <div className="mt-2">
                <Checkbox
                  id="wa-auto-translate"
                  label="Translate customers’ messages as they come"
                  description="Each message shows in your language under it. This browser only: Chrome does it on this computer."
                  checked={autoTranslate}
                  onChange={(e) => {
                    setAutoTranslate(e.target.checked);
                    // Chrome's language detector downloads once, and only from a click
                    if (e.target.checked) void prepareLanguageDetector();
                  }}
                />
              </div>
            </section>
          ) : (
            <p className="text-[11px] text-[var(--text-muted)]">
              Translation and written summaries use Chrome&apos;s built-in AI on this computer
              (desktop Chrome 138 or later). This browser does not offer it.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
