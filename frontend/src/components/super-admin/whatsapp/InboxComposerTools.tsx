'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  MessageSquareText,
  LayoutList,
  X,
  Trash2,
  Plus,
  CircleHelp,
  List,
  Lightbulb,
  FolderOpen,
} from 'lucide-react';
import DialogShell from '@/components/ui/DialogShell';
import Input from '@/components/ui/Input';
import FormattedTextarea from '@/components/super-admin/whatsapp/FormattedTextarea';
import { cn } from '@/lib/utils';
import { resolveContactTokens, type TokenContact } from '@/lib/wa-contact-tokens';
import { contentOrText, isRichReply, replyContentSummary } from '@/lib/wa-reply-content';
import { SavedReplySendDialog } from '@/components/super-admin/whatsapp/SlashReplyPicker';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { confirmDialog } from '@/components/ui/dialog-service';
import { useClickOutside } from '@/hooks/use-click-outside';
import AssistPopover from '@/components/super-admin/whatsapp/AssistPopover';
import MediaLibraryPopover from '@/components/super-admin/whatsapp/MediaLibraryPopover';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaCannedReply, WaInteractiveInput, WaStoredInteractive } from '@/types/whatsapp';
import InteractiveEditor, {
  interactiveFromDraft,
  newInteractiveDraft,
  type InteractiveDraft,
} from '@/components/super-admin/whatsapp/InteractiveEditor';

function CannedPopover({
  containerRef,
  conversationId,
  contextWamid,
  onClose,
  onInsert,
  onSent,
  contact,
}: {
  /** Trigger + popover wrapper; anything outside it dismisses the popover. */
  containerRef: RefObject<HTMLDivElement | null>;
  conversationId: string;
  contextWamid?: string;
  onClose: () => void;
  onInsert: (t: string) => void;
  /** A reply that is more than text was sent as it is */
  onSent: () => void;
  /**
   * The open thread's contact, so a saved reply's `{{name}}` is expanded at
   * insert time — while the operator can still see and edit the result.
   */
  contact?: TokenContact | null;
}) {
  const qc = useQueryClient();
  // Through the conversation: whoever reads the inbox can use the team's replies
  const { data } = useQuery({
    queryKey: ['wa-canned', 'conversation'],
    queryFn: () => svc.listConversationSavedReplies(conversationId),
  });
  const allReplies = data?.data ?? [];
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [shortcut, setShortcut] = useState('');
  /**
   * Filter box.
   *
   * The list was rendered whole into a 240px scroll box, so a team with thirty
   * saved replies — which is the point of saving them — had to scroll and read
   * to find one. Matched against the body, the title and the "/" shortcut: an
   * agent remembers the phrase far more reliably than the label someone else
   * gave it.
   */
  const [q, setQ] = useState('');
  /** Highlighted row for ↑/↓ + Enter. -1 = nothing highlighted. */
  const [cursor, setCursor] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  /** A reply that is more than text, waiting to be looked at and sent */
  const [sending, setSending] = useState<WaCannedReply | null>(null);

  const needle = q.trim().toLowerCase().replace(/^\//, '');
  const replies = needle
    ? allReplies.filter(
        (r) =>
          r.title.toLowerCase().includes(needle) ||
          r.text.toLowerCase().includes(needle) ||
          (r.shortcut ?? '').includes(needle),
      )
    : allReplies;

  const createMut = useMutation({
    mutationFn: () =>
      svc.createCannedReply({
        title: title.trim(),
        text: text.trim(),
        shortcut: shortcut.trim().toLowerCase() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['wa-canned'] });
      setAdding(false);
      setTitle('');
      setText('');
      setShortcut('');
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to save')),
  });
  const delMut = useMutation({
    mutationFn: (id: string) => svc.deleteCannedReply(id),
    onSuccess: () => {
      showToast.success('Saved reply deleted');
      qc.invalidateQueries({ queryKey: ['wa-canned'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to delete')),
  });

  // True while this popover's own confirm dialog is on screen. That dialog is
  // portalled to the app root, so the click (or Escape) that answers it reads as
  // "outside" here — without the suspension, answering the question would dismiss
  // the popover out from under the delete it just authorised.
  const [confirming, setConfirming] = useState(false);
  const suspended = confirming || !!sending;

  const handleDelete = async (reply: WaCannedReply) => {
    setConfirming(true);
    const ok = await confirmDialog({
      title: 'Delete saved reply',
      message: `Delete the "${reply.title}" saved reply? It is removed for everyone on the team.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    setConfirming(false);
    if (ok) delMut.mutate(reply.id);
  };

  /** Text goes into the message box to edit; anything more is looked at and sent as it is. */
  const pick = (reply: WaCannedReply) => {
    if (isRichReply(reply.content)) {
      setSending(reply);
      return;
    }
    onInsert(resolveContactTokens(reply.text, contact ?? null));
    onClose();
  };

  useClickOutside(containerRef, onClose, !suspended);

  // Escape closes the popover. It has to be a document listener because focus is
  // normally still in the composer textarea while the popover is open, so the key
  // event never reaches this subtree.
  //
  // ↑/↓/Enter are handled here for the same reason: focus is in the filter box
  // or still in the composer, and the popover has no focusable list to receive
  // them. Without it the only way to pick a reply was the mouse.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyRef.current = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Inside the "New saved reply" sub-form, Escape backs out of the
        // sub-form rather than the whole popover — otherwise a stray key press
        // silently discards a half-typed reply.
        if (adding) setAdding(false);
        else onClose();
        return;
      }
      // The sub-form owns the keyboard while it is open: ↑/↓ move the caret in
      // the body field and Enter inserts a newline.
      if (adding || replies.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCursor((c) => (c + 1) % replies.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCursor((c) => (c - 1 + replies.length) % replies.length);
      } else if (e.key === 'Enter') {
        const reply = replies[cursor];
        if (!reply) return;
        e.preventDefault();
        // Enter would otherwise SEND the composer's draft — the popover is open
        // over a form whose Enter is bound to submit.
        e.stopPropagation();
        pick(reply);
      }
    };
  });
  useEffect(() => {
    if (suspended) return;
    function onKeyDown(e: KeyboardEvent) {
      keyRef.current(e);
    }
    // Capture phase, so Enter is claimed before the composer form's own keydown
    // turns it into a send.
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [suspended]);

  // Focus the filter the moment the popover opens — the whole point of a
  // keyboard path is not having to reach for the mouse first.
  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  return (
    <div className="absolute bottom-14 left-3 z-20 w-80 max-w-[calc(100%-1.5rem)] rounded-lg border border-[var(--border)] bg-white shadow-lg">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2">
        <span className="text-xs font-semibold text-[var(--text)]">Saved replies</span>
        <span className="ml-auto pr-2 text-[10px] text-[var(--text-muted)]">
          Tip: type / in the message box
        </span>
        <button type="button" onClick={onClose} aria-label="Close saved replies">
          <X className="h-4 w-4" />
        </button>
      </div>
      {allReplies.length > 3 && (
        <div className="border-b border-[var(--border)] px-2 py-1.5">
          <input
            ref={searchRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              // Typing re-filters, so the old index points at a different reply
              // — or at nothing. Reset rather than leave Enter aimed at whatever
              // happens to sit there now.
              setCursor(0);
            }}
            placeholder="Search replies or /shortcut…"
            aria-label="Search saved replies"
            className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--primary)]"
          />
        </div>
      )}
      <div className="max-h-60 overflow-y-auto">
        {allReplies.length === 0 && (
          <p className="px-3 py-3 text-xs text-[var(--text-muted)]">No saved replies yet.</p>
        )}
        {allReplies.length > 0 && replies.length === 0 && (
          <p className="px-3 py-3 text-xs text-[var(--text-muted)]">
            Nothing matches “{q.trim()}”.
          </p>
        )}
        {replies.map((r, i) => (
          <div
            key={r.id}
            className={cn(
              'flex items-start gap-2 px-3 py-2 hover:bg-[var(--bg-secondary)]',
              i === cursor && 'bg-[var(--bg-secondary)]',
            )}
          >
            <button
              type="button"
              onClick={() => pick(r)}
              onMouseEnter={() => setCursor(i)}
              className="min-w-0 flex-1 text-left"
            >
              <p className="flex items-center gap-1.5 truncate text-xs font-medium text-[var(--text)]">
                {r.shortcut && (
                  <span className="font-mono text-[11px] font-normal text-emerald-700">
                    /{r.shortcut}
                  </span>
                )}
                <span className="truncate">{r.title}</span>
                {isRichReply(r.content) && (
                  <LayoutList
                    className="h-3 w-3 shrink-0 text-[var(--text-muted)]"
                    aria-label="Sent as it is"
                  />
                )}
              </p>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {replyContentSummary(contentOrText(r.content, r.text))}
              </p>
            </button>
            <button
              type="button"
              onClick={() => void handleDelete(r)}
              aria-label={`Delete ${r.title}`}
              className="text-[var(--text-muted)] hover:text-[var(--error)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      {adding ? (
        <div className="space-y-2 border-t border-[var(--border)] p-3">
          <div className="grid grid-cols-[1fr_7rem] gap-2">
            <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <Input
              label="Shortcut"
              value={shortcut}
              onChange={(e) =>
                setShortcut(
                  e.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9_-]/g, '')
                    .slice(0, 32),
                )
              }
              placeholder="thanks"
            />
          </div>
          {/* The saved text is sent verbatim, so it has the formatting bar every
              other send field has. Photos, buttons and the rest are added under
              Settings → Inbox & audiences → Saved replies. */}
          <FormattedTextarea
            label="Text"
            value={text}
            onChange={setText}
            rows={3}
            maxLength={4096}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createMut.mutate()}
              isLoading={createMut.isPending}
              disabled={!title.trim() || !text.trim()}
            >
              Save
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="flex w-full items-center gap-1.5 border-t border-[var(--border)] px-3 py-2 text-xs font-medium text-[var(--primary)] hover:bg-[var(--bg-secondary)]"
        >
          <Plus className="h-3.5 w-3.5" /> New saved reply
        </button>
      )}
      {sending && (
        <SavedReplySendDialog
          reply={sending}
          conversationId={conversationId}
          contextWamid={contextWamid}
          onClose={() => setSending(null)}
          onSent={() => {
            onSent();
            onClose();
          }}
        />
      )}
    </div>
  );
}

/**
 * The FAQs, by hand: send the FAQ menu (the customer taps a topic and gets its
 * answer), or one answer straight away. A text answer can be put in the message
 * box instead, to edit first.
 */
function FaqPopover({
  containerRef,
  conversationId,
  contextWamid,
  onClose,
  onInsert,
  onSent,
  contact,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  conversationId: string;
  contextWamid?: string;
  onClose: () => void;
  onInsert: (t: string) => void;
  onSent: () => void;
  contact?: TokenContact | null;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ['wa-faqs', 'conversation'],
    queryFn: () => svc.listConversationFaqs(conversationId),
  });
  const faqs = data?.data ?? [];
  useClickOutside(containerRef, onClose, true);

  const menuMut = useMutation({
    mutationFn: () => svc.sendFaqMenu(conversationId, contextWamid),
    onSuccess: () => {
      showToast.success('FAQ menu sent');
      onSent();
      onClose();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The FAQ menu could not be sent')),
  });
  const answerMut = useMutation({
    mutationFn: (faqId: string) => svc.sendFaqAnswer(conversationId, faqId, contextWamid),
    onSuccess: () => {
      showToast.success('Answer sent');
      onSent();
      onClose();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The answer could not be sent')),
  });

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return (
    <div className="absolute bottom-14 left-3 z-20 w-80 max-w-[calc(100%-1.5rem)] rounded-lg border border-[var(--border)] bg-white shadow-lg">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2">
        <span className="text-xs font-semibold text-[var(--text)]">FAQs</span>
        <button type="button" onClick={onClose} aria-label="Close FAQs">
          <X className="h-4 w-4" />
        </button>
      </div>
      <button
        type="button"
        onClick={() => menuMut.mutate()}
        disabled={faqs.length === 0 || menuMut.isPending}
        className="flex w-full items-center gap-2 border-b border-[var(--border)] px-3 py-2 text-left text-xs font-medium text-[var(--primary)] hover:bg-[var(--bg-secondary)] disabled:opacity-50"
      >
        <List className="h-3.5 w-3.5" aria-hidden="true" />
        Send the FAQ menu ({faqs.length} {faqs.length === 1 ? 'topic' : 'topics'})
      </button>
      <div className="max-h-60 overflow-y-auto">
        {isLoading && <p className="px-3 py-3 text-xs text-[var(--text-muted)]">Loading…</p>}
        {!isLoading && faqs.length === 0 && (
          <p className="px-3 py-3 text-xs text-[var(--text-muted)]">
            No active FAQs. Add them under Settings → Bots &amp; menus → FAQ menu.
          </p>
        )}
        {faqs.map((faq) => {
          const content = contentOrText(faq.answerContent, faq.answer);
          return (
            <div key={faq.id} className="px-3 py-2 hover:bg-[var(--bg-secondary)]">
              <p className="truncate text-xs font-medium text-[var(--text)]">{faq.question}</p>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {replyContentSummary(content)}
              </p>
              <div className="mt-1 flex gap-3">
                <button
                  type="button"
                  onClick={() => answerMut.mutate(faq.id)}
                  disabled={answerMut.isPending}
                  className="text-[11px] font-medium text-[var(--primary)] hover:underline disabled:opacity-50"
                >
                  Send answer
                </button>
                {!isRichReply(faq.answerContent) && (
                  <button
                    type="button"
                    onClick={() => {
                      onInsert(resolveContactTokens(faq.answer, contact ?? null));
                      onClose();
                    }}
                    className="text-[11px] font-medium text-[var(--text-secondary)] hover:underline"
                  >
                    Put in the message box
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function InteractiveModal({
  conversationId,
  contextWamid,
  onClose,
  onSent,
}: {
  conversationId: string;
  /** WAMID this prompt quotes, when the reply banner was up. */
  contextWamid?: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const [draft, setDraft] = useState<InteractiveDraft>(() => newInteractiveDraft());

  const mutation = useMutation({
    mutationFn: (value: WaStoredInteractive) =>
      svc.sendInteractive(conversationId, { ...(value as WaInteractiveInput), contextWamid }),
    onSuccess: () => {
      showToast.success('Interactive message sent');
      onSent();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to send')),
  });

  const submit = () => {
    const built = interactiveFromDraft(draft);
    if (built.error !== undefined) {
      showToast.error(built.error);
      return;
    }
    mutation.mutate(built.value);
  };

  return (
    <DialogShell onClose={onClose} label="Interactive message">
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-[var(--text)]">Interactive message</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1 hover:bg-[var(--bg-secondary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {/* The shared builder: a header or a card's photo can be uploaded here,
            straight to Meta for this chat */}
        <InteractiveEditor value={draft} onChange={setDraft} mediaTarget={{ conversationId }} />
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} isLoading={mutation.isPending}>
            Send
          </Button>
        </div>
      </div>
    </DialogShell>
  );
}

/** Composer toolbar: saved replies, FAQs and the interactive-message builder. */
export default function InboxComposerTools({
  conversationId,
  contextWamid,
  contact,
  onInsert,
  onSent,
  draft,
  onReplaceDraft,
}: {
  conversationId: string;
  /** The open thread's contact, for saved-reply token expansion. */
  contact?: TokenContact | null;
  /** WAMID the open reply banner points at, forwarded to the sends here. */
  contextWamid?: string;
  onInsert: (text: string) => void;
  onSent: () => void;
  /** The message being written, for the Assist panel's "translate my reply" */
  draft?: string;
  onReplaceDraft?: (text: string) => void;
}) {
  const [assistOpen, setAssistOpen] = useState(false);
  const assistRef = useRef<HTMLDivElement>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const libraryRef = useRef<HTMLDivElement>(null);
  const [cannedOpen, setCannedOpen] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);
  const [interactiveOpen, setInteractiveOpen] = useState(false);
  // Wraps the trigger as well as the popover, so re-clicking the trigger to close
  // does not read as an outside click (which would close and immediately reopen).
  const cannedRef = useRef<HTMLDivElement>(null);
  const faqRef = useRef<HTMLDivElement>(null);

  return (
    <>
      <div ref={cannedRef} className="flex items-end">
        <Tooltip content="Saved replies (or type /)">
          <button
            type="button"
            onClick={() => setCannedOpen((v) => !v)}
            aria-label="Saved replies"
            aria-expanded={cannedOpen}
            className="flex h-10 items-center rounded-lg px-2 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
          >
            <MessageSquareText className="h-5 w-5" />
          </button>
        </Tooltip>
        {cannedOpen && (
          <CannedPopover
            containerRef={cannedRef}
            conversationId={conversationId}
            contextWamid={contextWamid}
            contact={contact}
            onClose={() => setCannedOpen(false)}
            onInsert={(t) => {
              onInsert(t);
              setCannedOpen(false);
            }}
            onSent={onSent}
          />
        )}
      </div>
      <div ref={faqRef} className="flex items-end">
        <Tooltip content="FAQs: send the menu or an answer">
          <button
            type="button"
            onClick={() => setFaqOpen((v) => !v)}
            aria-label="FAQs"
            aria-expanded={faqOpen}
            className="flex h-10 items-center rounded-lg px-2 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
          >
            <CircleHelp className="h-5 w-5" />
          </button>
        </Tooltip>
        {faqOpen && (
          <FaqPopover
            containerRef={faqRef}
            conversationId={conversationId}
            contextWamid={contextWamid}
            contact={contact}
            onClose={() => setFaqOpen(false)}
            onInsert={(t) => {
              onInsert(t);
              setFaqOpen(false);
            }}
            onSent={onSent}
          />
        )}
      </div>
      <div ref={libraryRef} className="flex items-end">
        <Tooltip content="Media library: files saved to send again and again">
          <button
            type="button"
            onClick={() => setLibraryOpen((v) => !v)}
            aria-label="Media library"
            aria-expanded={libraryOpen}
            className="flex h-10 items-center rounded-lg px-2 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
          >
            <FolderOpen className="h-5 w-5" />
          </button>
        </Tooltip>
        {libraryOpen && (
          <MediaLibraryPopover
            containerRef={libraryRef}
            conversationId={conversationId}
            onClose={() => setLibraryOpen(false)}
            onSent={onSent}
          />
        )}
      </div>
      <div ref={assistRef} className="flex items-end">
        <Tooltip content="Assist: suggested replies, summary, translation">
          <button
            type="button"
            onClick={() => setAssistOpen((v) => !v)}
            aria-label="Assist"
            aria-expanded={assistOpen}
            className="flex h-10 items-center rounded-lg px-2 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
          >
            <Lightbulb className="h-5 w-5" />
          </button>
        </Tooltip>
        {assistOpen && (
          <AssistPopover
            containerRef={assistRef}
            conversationId={conversationId}
            draft={draft}
            onClose={() => setAssistOpen(false)}
            onInsert={onInsert}
            onReplaceDraft={onReplaceDraft}
          />
        )}
      </div>
      <Tooltip content="Interactive message (buttons / list / flow)">
        <button
          type="button"
          onClick={() => setInteractiveOpen(true)}
          aria-label="Interactive message (buttons / list / flow)"
          className="flex h-10 items-center rounded-lg px-2 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
        >
          <LayoutList className="h-5 w-5" />
        </button>
      </Tooltip>

      {interactiveOpen && (
        <InteractiveModal
          conversationId={conversationId}
          contextWamid={contextWamid}
          onClose={() => setInteractiveOpen(false)}
          onSent={() => {
            onSent();
            setInteractiveOpen(false);
          }}
        />
      )}
    </>
  );
}
