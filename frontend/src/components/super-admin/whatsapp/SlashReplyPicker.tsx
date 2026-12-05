'use client';

import { forwardRef, useImperativeHandle, useState, type KeyboardEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { LayoutList, Send } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import ReplyContentPreview from '@/components/super-admin/whatsapp/ReplyContentPreview';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { resolveContactTokens, type TokenContact } from '@/lib/wa-contact-tokens';
import { contentOrText, isRichReply, replyContentSummary } from '@/lib/wa-reply-content';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaCannedReply } from '@/types/whatsapp';

/** The saved replies a "/" query matches: shortcuts that start with it first, then titles. */
export function savedRepliesMatching(replies: WaCannedReply[], query: string): WaCannedReply[] {
  const q = query.trim().toLowerCase();
  if (!q) return replies;
  const byShortcut = replies.filter((r) => (r.shortcut ?? '').startsWith(q));
  const byTitle = replies.filter(
    (r) =>
      !byShortcut.includes(r) &&
      ((r.shortcut ?? '').includes(q) || r.title.toLowerCase().includes(q)),
  );
  return [...byShortcut, ...byTitle];
}

/**
 * Send a saved reply that is more than text (a photo, buttons, a location...)
 * after a look at it: it cannot be dropped into the message box to edit first.
 */
export function SavedReplySendDialog({
  reply,
  conversationId,
  contextWamid,
  onClose,
  onSent,
}: {
  reply: WaCannedReply;
  conversationId: string;
  contextWamid?: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const send = useMutation({
    mutationFn: () => svc.sendSavedReply(conversationId, reply.id, contextWamid),
    onSuccess: () => {
      showToast.success('Saved reply sent');
      onSent();
      onClose();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The saved reply could not be sent')),
  });
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Send "${reply.title}"?`}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            leftIcon={<Send className="h-4 w-4" />}
            isLoading={send.isPending}
            onClick={() => send.mutate()}
          >
            Send
          </Button>
        </div>
      }
    >
      <div className="space-y-2">
        <ReplyContentPreview content={contentOrText(reply.content, reply.text)} />
        <p className="text-[11px] text-[var(--text-muted)]">
          Sent as it is, with the customer&apos;s name and details filled in where it asks for them.
        </p>
      </div>
    </Modal>
  );
}

export interface SlashReplyPickerHandle {
  /** The composer's key press: true when the picker took it (the arrows, Enter, Tab, Escape) */
  handleKey: (e: KeyboardEvent<HTMLTextAreaElement>) => boolean;
}

/**
 * Quick replies the way the WhatsApp Business app has them: typing "/" in an
 * empty message box lists the saved replies, "/than" narrows them to the ones
 * whose shortcut (or title) matches, and Enter or a click picks one. A text
 * reply replaces "/than" in the box, its {{name}} filled in, to edit and send;
 * a reply that is more than text is shown and sent as it is.
 */
const SlashReplyPicker = forwardRef<
  SlashReplyPickerHandle,
  {
    conversationId: string;
    /** The composer's text: the picker is open while it is "/" and a word */
    draft: string;
    contact?: TokenContact | null;
    contextWamid?: string;
    /** Replace the composer's text (with a text reply) */
    onReplace: (text: string) => void;
    /** A reply was sent as it is */
    onSent: () => void;
  }
>(function SlashReplyPicker(
  { conversationId, draft, contact, contextWamid, onReplace, onSent },
  ref,
) {
  const match = /^\/([^\s/]*)$/.exec(draft);
  const query = match ? match[1].toLowerCase() : null;
  // Escape closes the list until the text changes
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const [cursorFor, setCursorFor] = useState<{ query: string | null; index: number }>({
    query: null,
    index: 0,
  });
  const [sending, setSending] = useState<WaCannedReply | null>(null);

  const { data } = useQuery({
    queryKey: ['wa-canned', 'conversation'],
    queryFn: () => svc.listConversationSavedReplies(conversationId),
    enabled: query !== null,
    staleTime: 60_000,
  });
  const matches = query === null ? [] : savedRepliesMatching(data?.data ?? [], query).slice(0, 8);
  const open = query !== null && dismissedFor !== draft && matches.length > 0 && !sending;
  // A new query starts at the top of its list
  const cursor = cursorFor.query === query ? Math.min(cursorFor.index, matches.length - 1) : 0;

  const pick = (reply: WaCannedReply) => {
    if (isRichReply(reply.content)) {
      setSending(reply);
      return;
    }
    onReplace(resolveContactTokens(reply.text, contact ?? null));
  };

  useImperativeHandle(
    ref,
    () => ({
      handleKey(e) {
        if (!open) return false;
        if (e.key === 'ArrowDown') {
          setCursorFor({ query, index: (cursor + 1) % matches.length });
          return true;
        }
        if (e.key === 'ArrowUp') {
          setCursorFor({ query, index: (cursor - 1 + matches.length) % matches.length });
          return true;
        }
        if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
          const reply = matches[cursor];
          if (reply) pick(reply);
          return true;
        }
        if (e.key === 'Escape') {
          setDismissedFor(draft);
          return true;
        }
        return false;
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, query, cursor, matches, draft],
  );

  return (
    <>
      {open && (
        <div
          role="listbox"
          aria-label="Saved replies"
          className="absolute bottom-full left-3 z-20 mb-1 w-80 max-w-[calc(100%-1.5rem)] overflow-hidden rounded-lg border border-[var(--border)] bg-white shadow-lg"
        >
          <p className="border-b border-[var(--border)] px-3 py-1.5 text-[10px] font-semibold tracking-wide text-[var(--text-muted)] uppercase">
            Saved replies · ↑↓ to choose, Enter to pick, Esc to close
          </p>
          <ul className="scroll-inset max-h-64 overflow-y-auto">
            {matches.map((r, i) => (
              <li key={r.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === cursor}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setCursorFor({ query, index: i })}
                  onClick={() => pick(r)}
                  className={cn(
                    'flex w-full items-start gap-2 px-3 py-2 text-left',
                    i === cursor ? 'bg-[var(--bg-secondary)]' : 'hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      {r.shortcut && (
                        <span className="font-mono text-[11px] text-emerald-700">
                          /{r.shortcut}
                        </span>
                      )}
                      <span className="truncate text-xs font-medium text-[var(--text)]">
                        {r.title}
                      </span>
                    </span>
                    <span className="block truncate text-[11px] text-[var(--text-muted)]">
                      {replyContentSummary(contentOrText(r.content, r.text))}
                    </span>
                  </span>
                  {isRichReply(r.content) && (
                    <LayoutList
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                      aria-label="Sent as it is"
                    />
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {sending && (
        <SavedReplySendDialog
          reply={sending}
          conversationId={conversationId}
          contextWamid={contextWamid}
          onClose={() => setSending(null)}
          onSent={() => {
            onReplace('');
            onSent();
          }}
        />
      )}
    </>
  );
});

export default SlashReplyPicker;
