'use client';

import { Fragment, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronUp,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  Power,
  Trash2,
  X,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { confirmDialog } from '@/components/ui/dialog-service';
import ReplyContentEditor from '@/components/super-admin/whatsapp/ReplyContentEditor';
import { cn } from '@/lib/utils';
import {
  contentOrText,
  replyContentSummary,
  replyDraft,
  replyOut,
  type ReplyDraft,
} from '@/lib/wa-reply-content';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaFaq, WaReplyContent } from '@/types/whatsapp';
import type { ApiError } from '@/types/api';

const QUESTION_MAX = 24;
/**
 * Meta's hard limit on a text message body. An answer over this is rejected at
 * send time, and the auto-reply dies into a server-side warn — the customer taps
 * the FAQ row and receives nothing, with nothing on this screen to explain it.
 * The backend enforces the same number.
 */
const ANSWER_MAX = 4096;
/**
 * Rows a WhatsApp interactive list can hold. `listActiveFaqsForMenu` takes the
 * first this many active FAQs in display order and the rest never leave the
 * server, so this number decides what a customer can actually tap.
 */
const MENU_LIMIT = 10;

/**
 * FAQ menu manager — the tappable list customers see on first contact and when
 * they hit a trigger keyword. Supports create / inline-edit / reorder / active
 * toggle / delete. Backed by listFaqs / createFaq / updateFaq / reorderFaqs /
 * deleteFaq; every mutation invalidates `wa-faqs`.
 */
export default function FaqManager() {
  const qc = useQueryClient();

  // Create form
  const [question, setQuestion] = useState('');
  // The answer: any WhatsApp message (text, a photo, a document, buttons...)
  const [answer, setAnswer] = useState<ReplyDraft>({ content: null, error: null });
  // Bumped after an FAQ is added, to give the next one an empty editor
  const [createKey, setCreateKey] = useState(0);

  // Inline edit
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQuestion, setEditQuestion] = useState('');
  const [editAnswer, setEditAnswer] = useState<ReplyDraft>({ content: null, error: null });

  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-faqs'],
    queryFn: () => svc.listFaqs(),
  });
  const items = data?.data ?? [];

  // Which active FAQs actually reach a customer. The backend orders the menu the
  // same way this list is ordered (order asc, then createdAt), so the first
  // MENU_LIMIT active rows here ARE the menu — everything active below that line
  // is dead weight the operator had no way to see.
  const activeIds = items.filter((f) => f.isActive).map((f) => f.id);
  const shownIds = new Set(activeIds.slice(0, MENU_LIMIT));
  const hiddenCount = Math.max(0, activeIds.length - MENU_LIMIT);
  const firstHiddenId = activeIds[MENU_LIMIT] ?? null;

  const invalidate = () => qc.invalidateQueries({ queryKey: ['wa-faqs'] });

  const createMut = useMutation({
    // The server keeps the text of the answer beside it, for lists and search
    mutationFn: (content: WaReplyContent) =>
      svc.createFaq({ question: question.trim(), answerContent: content }),
    onSuccess: () => {
      showToast.success('FAQ added');
      setQuestion('');
      setAnswer({ content: null, error: null });
      setCreateKey((k) => k + 1);
      invalidate();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to add FAQ')),
  });

  const updateMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Parameters<typeof svc.updateFaq>[1] }) =>
      svc.updateFaq(id, body),
    onSuccess: () => {
      showToast.success('FAQ updated');
      setEditingId(null);
      invalidate();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to update FAQ')),
  });

  const reorderMut = useMutation({
    mutationFn: (ids: string[]) => svc.reorderFaqs(ids),
    onSuccess: () => {
      showToast.success('FAQ order updated');
      invalidate();
    },
    onError: (e) => {
      showToast.error(errorMessage(e, 'Failed to reorder FAQs'));
      // The server refuses a reorder whose id set no longer matches the stored
      // one (a FAQ added or deleted in another tab). Refetch so the next attempt
      // is made against the real list rather than repeating the same stale one.
      if ((e as unknown as ApiError).code === 'WA_FAQ_REORDER_STALE') invalidate();
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => svc.deleteFaq(id),
    onSuccess: () => {
      showToast.success('FAQ deleted');
      invalidate();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to delete FAQ')),
  });

  const submitCreate = () => {
    if (!question.trim()) return showToast.error('Enter a question');
    if (answer.error) return showToast.error(answer.error);
    const content = replyOut(answer);
    if (!content) return showToast.error('Enter an answer');
    createMut.mutate(content);
  };

  const startEdit = (faq: WaFaq) => {
    setEditingId(faq.id);
    setEditQuestion(faq.question);
    setEditAnswer(replyDraft(faq.answerContent, faq.answer));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditQuestion('');
    setEditAnswer({ content: null, error: null });
  };

  const saveEdit = (faq: WaFaq) => {
    if (!editQuestion.trim()) return showToast.error('Enter a question');
    if (editAnswer.error) return showToast.error(editAnswer.error);
    const content = replyOut(editAnswer);
    if (!content) return showToast.error('Enter an answer');
    updateMut.mutate({
      id: faq.id,
      body: { question: editQuestion.trim(), answerContent: content },
    });
  };

  const toggleActive = async (faq: WaFaq) => {
    // Enabling an 11th active FAQ looked exactly like every other toggle and then
    // did nothing at all: the row is dropped before the menu is sent, so the
    // operator ends up believing an answer is reachable that no customer can tap.
    if (!faq.isActive && activeIds.length >= MENU_LIMIT) {
      const ok = await confirmDialog({
        title: 'Over the WhatsApp list limit',
        message: `${activeIds.length} FAQs are already active and WhatsApp shows only ${MENU_LIMIT}. This one will stay out of the customer menu until you disable another or move it into the top ${MENU_LIMIT}.`,
        confirmLabel: 'Enable anyway',
      });
      if (!ok) return;
    }
    updateMut.mutate({ id: faq.id, body: { isActive: !faq.isActive } });
  };

  // Move the FAQ at `index` by `delta` (-1 up / +1 down) and persist new order.
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const ids = items.map((f) => f.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    reorderMut.mutate(ids);
  };

  const handleDelete = async (faq: WaFaq) => {
    const ok = await confirmDialog({
      title: 'Delete FAQ',
      message: `Delete the FAQ "${faq.question}"?`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (ok) deleteMut.mutate(faq.id);
  };

  return (
    <section className="space-y-3">
      <div>
        <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <ListChecks className="h-4 w-4 text-[var(--primary)]" /> FAQ menu
          {activeIds.length > 0 && (
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[11px] font-medium',
                hiddenCount > 0
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
              )}
            >
              {activeIds.length} active · {Math.min(activeIds.length, MENU_LIMIT)} shown
            </span>
          )}
        </h2>
        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
          Shown to customers as a tappable list on first contact and when they message one of the
          trigger keywords. Tapping an FAQ auto-sends its answer: text, a photo, a document,
          buttons, a list, a location or a template. Up to {MENU_LIMIT} are shown; keep questions
          short (WhatsApp caps the list label at 24 characters). An agent can also send the menu, or
          one answer, from a chat.
        </p>
        {hiddenCount > 0 && (
          <p className="mt-1 text-xs font-medium text-amber-700">
            {hiddenCount} active FAQ{hiddenCount === 1 ? '' : 's'} below the line{' '}
            {hiddenCount === 1 ? 'is' : 'are'} never sent to customers — move{' '}
            {hiddenCount === 1 ? 'it' : 'them'} up or disable others to make room.
          </p>
        )}
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-white">
        {/* Create form */}
        <div className="space-y-3 border-b border-[var(--border)] p-4">
          <Input
            label="Question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={QUESTION_MAX}
            placeholder="e.g. How do I apply?"
            helperText={`${question.length}/${QUESTION_MAX}`}
          />
          <ReplyContentEditor
            key={`faq-new-${createKey}`}
            label="Answer"
            area="faqs"
            value={null}
            onChange={setAnswer}
            maxLength={ANSWER_MAX}
            placeholder="The reply sent when a customer taps this FAQ…"
            hint="{{name}} is the customer's name, {{phone}} their number."
          />
          <div className="flex justify-end">
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              isLoading={createMut.isPending}
              onClick={submitCreate}
            >
              Add FAQ
            </Button>
          </div>
        </div>

        {/* List */}
        {isLoading && (
          <p className="flex items-center justify-center gap-2 p-8 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading FAQs…
          </p>
        )}
        {isError && <p className="p-4 text-center text-sm text-red-600">Failed to load FAQs.</p>}
        {!isLoading && !isError && items.length === 0 && (
          <p className="p-8 text-center text-sm text-[var(--text-muted)]">No FAQs yet.</p>
        )}

        {!isLoading && !isError && items.length > 0 && (
          <ul className="divide-y divide-[var(--border)]">
            {items.map((faq, index) => {
              const isEditing = editingId === faq.id;
              // Active, but past the tenth active row — enabled in the console and
              // invisible in WhatsApp.
              const isBelowCut = faq.isActive && !shownIds.has(faq.id);
              return (
                <Fragment key={faq.id}>
                  {faq.id === firstHiddenId && (
                    <li className="bg-amber-50 px-4 py-2 text-xs font-medium text-amber-800">
                      Not shown — over the {MENU_LIMIT}-row WhatsApp limit
                    </li>
                  )}
                  <li
                    className={cn(
                      'p-4',
                      !faq.isActive && !isEditing && 'opacity-50',
                      isBelowCut && !isEditing && 'bg-amber-50/40',
                    )}
                  >
                    {isEditing ? (
                      <div className="space-y-3">
                        <Input
                          label="Question"
                          value={editQuestion}
                          onChange={(e) => setEditQuestion(e.target.value)}
                          maxLength={QUESTION_MAX}
                          placeholder="e.g. How do I apply?"
                          helperText={`${editQuestion.length}/${QUESTION_MAX}`}
                        />
                        <ReplyContentEditor
                          key={`faq-${faq.id}`}
                          label="Answer"
                          area="faqs"
                          value={contentOrText(faq.answerContent, faq.answer)}
                          onChange={setEditAnswer}
                          maxLength={ANSWER_MAX}
                          placeholder="The reply sent when a customer taps this FAQ…"
                          hint="{{name}} is the customer's name, {{phone}} their number."
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="secondary"
                            leftIcon={<X className="h-4 w-4" />}
                            onClick={cancelEdit}
                          >
                            Cancel
                          </Button>
                          <Button
                            isLoading={updateMut.isPending && updateMut.variables?.id === faq.id}
                            onClick={() => saveEdit(faq)}
                          >
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-3">
                        {/* Reorder controls */}
                        <div className="flex flex-col">
                          <Button
                            variant="ghost"
                            size="icon"
                            tooltip="Move up"
                            disabled={index === 0 || reorderMut.isPending}
                            onClick={() => move(index, -1)}
                          >
                            <ChevronUp className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            tooltip="Move down"
                            disabled={index === items.length - 1 || reorderMut.isPending}
                            onClick={() => move(index, 1)}
                          >
                            <ChevronDown className="h-4 w-4" />
                          </Button>
                        </div>

                        {/* Question + answer preview */}
                        <div className="min-w-0 flex-1 pt-1">
                          <p className="font-semibold text-[var(--text)]">
                            {faq.question}
                            {isBelowCut && (
                              <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                                Not shown
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-sm text-[var(--text-muted)]">
                            {replyContentSummary(contentOrText(faq.answerContent, faq.answer)) ||
                              '—'}
                          </p>
                        </div>

                        {/* Controls */}
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            tooltip={faq.isActive ? 'Disable' : 'Enable'}
                            isLoading={updateMut.isPending && updateMut.variables?.id === faq.id}
                            onClick={() => toggleActive(faq)}
                          >
                            <Power
                              className={cn('h-4 w-4', faq.isActive ? 'text-green-600' : undefined)}
                            />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            tooltip="Edit"
                            onClick={() => startEdit(faq)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            tooltip="Delete"
                            isLoading={deleteMut.isPending && deleteMut.variables === faq.id}
                            onClick={() => handleDelete(faq)}
                          >
                            <Trash2 className="h-4 w-4 text-red-600" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                </Fragment>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
