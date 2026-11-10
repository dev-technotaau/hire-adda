'use client';

/**
 * The agent's reply box.
 *
 *  · The subject follows the conversation: it starts as "Re: <the latest
 *    subject in the thread>" and keeps up as new messages arrive (an
 *    emailed reply, the agent's own last reply), until the agent types
 *    their own; "Follow the conversation" puts it back.
 *  · After sending, the editor, subject, files and draft all reset.
 *  · Canned replies: the picker, a "/shortcut" typed at the start of a
 *    line, or a suggestion from the side panel; their placeholders come
 *    filled in for this ticket, and their actions (status, priority,
 *    tags) apply when the reply is sent.
 *  · Files and screenshots (upload, drop, paste), internal notes, "then
 *    set status", Ctrl/Cmd+Enter to send, and a draft kept in this
 *    browser per ticket.
 */

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import type { Editor } from '@tiptap/react';
import { useMutation } from '@tanstack/react-query';
import { BookOpen, Lock, RefreshCw, Send, X, Zap } from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Select from '@/components/ui/Select';
import RichTextEditor from '@/components/ui/RichTextEditor';
import { showToast } from '@/components/ui/Toast';
import SupportAttachmentInput, {
  SIGNED_IN_ATTACHMENT_LIMITS,
} from '@/components/support/SupportAttachmentInput';
import { ticketService } from '@/services/ticket.service';
import { isRichTextEmpty } from '@/lib/rich-text';
import { cn } from '@/lib/utils';
import { TICKET_STATUS_LABELS } from '@/types/ticket';
import type { PendingAttachment, ReplyAssist, SupportTicket, TicketStatus } from '@/types/ticket';
import type { ApiError } from '@/types/api';

type Macro = ReplyAssist['macros'][number];

/** What the page can do to the composer (insert a suggestion at the cursor). */
export interface ReplyComposerHandle {
  insert: (html: string, macroId?: string) => void;
}

const stripRe = (s: string) => s.replace(/^\s*((re|fwd?|aw)\s*:\s*)+/i, '').trim();

/** "Re: <the latest subject in the conversation>" */
export function conversationSubject(ticket: SupportTicket): string {
  const msgs = (ticket.messages ?? []).filter(
    (m) => !m.isInternal && m.senderType !== 'SYSTEM' && m.subject?.trim(),
  );
  const latest = msgs[msgs.length - 1]?.subject;
  return `Re: ${stripRe(latest || ticket.subject) || ticket.subject}`;
}

const STATUS_AFTER = [
  { value: '', label: 'Then: waiting on requester' },
  { value: 'IN_PROGRESS', label: `Then: ${TICKET_STATUS_LABELS.IN_PROGRESS}` },
  { value: 'RESOLVED', label: `Then: ${TICKET_STATUS_LABELS.RESOLVED}` },
  { value: 'CLOSED', label: `Then: ${TICKET_STATUS_LABELS.CLOSED}` },
];

function draftKey(ticketId: string) {
  return `ha_ticket_draft:${ticketId}`;
}

export default function ReplyComposer({
  ticket,
  macros,
  canNotes,
  canSetStatus,
  onSent,
  ref,
}: {
  ticket: SupportTicket;
  macros: Macro[];
  canNotes: boolean;
  canSetStatus: boolean;
  onSent: () => void;
  ref?: Ref<ReplyComposerHandle>;
}) {
  const closed = ticket.status === 'CLOSED';
  const derivedSubject = useMemo(() => conversationSubject(ticket), [ticket]);
  const [subject, setSubject] = useState(derivedSubject);
  const [subjectTouched, setSubjectTouched] = useState(false);
  const [body, setBody] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [files, setFiles] = useState<PendingAttachment[]>([]);
  const [statusAfter, setStatusAfter] = useState('');
  const [macro, setMacro] = useState<Macro | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [slash, setSlash] = useState<string | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const restored = useRef(false);

  // The subject keeps up with the thread until the agent writes their own
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!subjectTouched) setSubject(derivedSubject);
  }, [derivedSubject, subjectTouched]);

  // Restore a draft left in this browser
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    try {
      const raw = localStorage.getItem(draftKey(ticket.id));
      if (!raw) return;
      const draft = JSON.parse(raw) as { body?: string; subject?: string; isInternal?: boolean };
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (draft.body && !isRichTextEmpty(draft.body)) setBody(draft.body);
      if (draft.isInternal && canNotes) setIsInternal(true);
      if (draft.subject && draft.subject !== derivedSubject) {
        setSubject(draft.subject);
        setSubjectTouched(true);
      }
    } catch {
      /* storage unavailable */
    }
  }, [ticket.id, canNotes, derivedSubject]);

  // Keep the draft as the agent types
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        if (isRichTextEmpty(body)) localStorage.removeItem(draftKey(ticket.id));
        else
          localStorage.setItem(
            draftKey(ticket.id),
            JSON.stringify({ body, subject: subjectTouched ? subject : undefined, isInternal }),
          );
      } catch {
        /* storage unavailable */
      }
    }, 500);
    return () => clearTimeout(t);
  }, [body, subject, subjectTouched, isInternal, ticket.id]);

  const insertHtml = useCallback(
    (html: string, macroId?: string) => {
      const editor = editorRef.current;
      if (editor && !editor.isDestroyed) {
        editor.chain().focus().insertContent(html).run();
      } else {
        setBody((b) => (isRichTextEmpty(b) ? html : `${b}${html}`));
      }
      if (macroId) {
        const m = macros.find((x) => x.id === macroId) ?? null;
        setMacro(m);
        if (m?.setStatus && canSetStatus)
          setStatusAfter(m.setStatus === 'AWAITING_REPLY' ? '' : m.setStatus);
      }
    },
    [macros, canSetStatus],
  );

  // Inserts asked for by the suggestions panel
  useImperativeHandle(ref, () => ({ insert: insertHtml }), [insertHtml]);

  // "/shortcut" at the start of a line opens the matching canned replies
  const onEditorReady = useCallback((editor: Editor | null) => {
    editorRef.current = editor;
    if (!editor) return;
    const check = () => {
      const { $from } = editor.state.selection;
      const text = $from.parent.textContent.slice(0, $from.parentOffset);
      const m = text.match(/^\/([a-z0-9-]*)$/i);
      setSlash(m ? m[1].toLowerCase() : null);
    };
    editor.on('update', check);
    editor.on('selectionUpdate', check);
  }, []);

  const slashMatches = useMemo(
    () =>
      slash === null
        ? []
        : macros
            .filter((m) => m.shortcut && m.shortcut.startsWith(slash))
            .concat(
              slash
                ? macros.filter(
                    (m) => !m.shortcut?.startsWith(slash) && m.title.toLowerCase().includes(slash),
                  )
                : [],
            )
            .slice(0, 6),
    [slash, macros],
  );

  const applySlash = (m: Macro) => {
    const editor = editorRef.current;
    if (!editor) return;
    const { $from } = editor.state.selection;
    editor
      .chain()
      .focus()
      .deleteRange({ from: $from.start(), to: $from.pos })
      .insertContent(m.html)
      .run();
    setSlash(null);
    setMacro(m);
    if (m.setStatus && canSetStatus)
      setStatusAfter(m.setStatus === 'AWAITING_REPLY' ? '' : m.setStatus);
  };

  const pickerList = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return macros.filter(
      (m) => !q || m.title.toLowerCase().includes(q) || (m.shortcut ?? '').includes(q),
    );
  }, [macros, pickerQuery]);

  const reset = () => {
    setBody('');
    setFiles([]);
    setIsInternal(false);
    setStatusAfter('');
    setMacro(null);
    setSubjectTouched(false);
    setSlash(null);
    // Remount too, so nothing typed can linger in the editor
    setEditorKey((k) => k + 1);
    try {
      localStorage.removeItem(draftKey(ticket.id));
    } catch {
      /* storage unavailable */
    }
  };

  const send = useMutation({
    mutationFn: () =>
      ticketService.addMessage(
        ticket.id,
        body,
        isInternal,
        isInternal ? undefined : subject.trim() || undefined,
        {
          attachments: files,
          macroId: macro?.id,
          statusAfter: canSetStatus && statusAfter ? (statusAfter as TicketStatus) : undefined,
        },
      ),
    onSuccess: () => {
      showToast.success(isInternal ? 'Internal note added' : 'Reply sent');
      reset();
      onSent();
    },
    onError: (err) =>
      showToast.error((err as unknown as ApiError)?.message || 'Failed to send message'),
  });

  const empty = isRichTextEmpty(body) && files.length === 0;
  const submit = () => {
    if (empty || send.isPending || closed) return;
    send.mutate();
  };

  return (
    <div
      ref={rootRef}
      // relative: on a phone the canned-reply list spans the composer
      className="relative space-y-3"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          submit();
        }
        if (e.key === 'Escape' && slash !== null) setSlash(null);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-[var(--text)]">
          {isInternal ? 'Add Internal Note' : 'Send Reply'}
        </h3>
        <div className="flex flex-wrap items-center gap-3">
          {/* Below sm the list is placed against the whole composer (the
              button can wrap to the left edge, and a list hung from its
              right edge then opened off the screen) */}
          <div className="relative max-sm:static">
            <Button
              type="button"
              size="sm"
              variant="outline"
              leftIcon={<BookOpen className="h-4 w-4" />}
              onClick={() => setPickerOpen(!pickerOpen)}
              disabled={closed}
            >
              Canned replies
            </Button>
            {pickerOpen && (
              <div className="absolute right-0 z-20 mt-1 w-80 rounded-lg border border-[var(--border)] bg-white p-2 shadow-lg max-sm:left-0 max-sm:w-auto">
                <input
                  autoFocus
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Search canned replies…"
                  className="focus:border-primary mb-2 w-full rounded-md border border-[var(--border)] px-2 py-1.5 text-sm outline-none"
                />
                <ul data-lenis-prevent className="max-h-72 overflow-y-auto">
                  {pickerList.length === 0 && (
                    <li className="px-2 py-3 text-center text-xs text-[var(--text-muted)]">
                      No canned replies match.
                    </li>
                  )}
                  {pickerList.map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => {
                          insertHtml(m.html, m.id);
                          setPickerOpen(false);
                          setPickerQuery('');
                        }}
                        className="w-full rounded-md px-2 py-1.5 text-left hover:bg-[var(--bg-secondary)]"
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-[var(--text)]">
                            {m.title}
                          </span>
                          {m.shortcut && (
                            <span className="font-mono text-[11px] text-[var(--text-muted)]">
                              /{m.shortcut}
                            </span>
                          )}
                        </span>
                        {(m.setStatus || m.addTags.length > 0) && (
                          <span className="block text-[11px] text-[var(--text-muted)]">
                            {m.setStatus
                              ? `Sets ${TICKET_STATUS_LABELS[m.setStatus].toLowerCase()}`
                              : ''}
                            {m.setStatus && m.addTags.length ? ' · ' : ''}
                            {m.addTags.length ? `#${m.addTags.join(' #')}` : ''}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {canNotes && (
            <Checkbox
              label="Internal Note"
              description="Not visible to the user"
              checked={isInternal}
              onChange={(e) => setIsInternal(e.target.checked)}
            />
          )}
        </div>
      </div>

      {isInternal && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-stone-900">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          This note will only be visible to admin staff.
        </div>
      )}

      {!isInternal && (
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label className="block text-sm font-medium text-[var(--text)]">Subject</label>
            {subjectTouched ? (
              <button
                type="button"
                onClick={() => {
                  setSubjectTouched(false);
                  setSubject(derivedSubject);
                }}
                className="text-primary inline-flex items-center gap-1 text-xs hover:underline"
              >
                <RefreshCw className="h-3 w-3" /> Follow the conversation
              </button>
            ) : (
              <span className="text-[11px] text-[var(--text-muted)]">Follows the conversation</span>
            )}
          </div>
          <input
            type="text"
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setSubjectTouched(true);
            }}
            maxLength={200}
            placeholder="Email subject line"
            disabled={closed}
            className="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm text-[var(--text)] transition-colors duration-200 placeholder:text-[var(--text-muted)] focus:ring-2 focus:outline-none"
          />
        </div>
      )}

      {macro && (
        <div className="bg-primary-light/40 flex items-center justify-between gap-2 rounded-md px-3 py-1.5 text-xs">
          <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <Zap className="text-primary h-3.5 w-3.5" />
            From canned reply <strong className="text-[var(--text)]">{macro.title}</strong>
            {macro.setPriority ? ` · sets ${macro.setPriority.toLowerCase()} priority` : ''}
            {macro.addTags.length ? ` · adds #${macro.addTags.join(' #')}` : ''}
          </span>
          <button
            type="button"
            onClick={() => setMacro(null)}
            aria-label="Don't apply this canned reply's actions"
            className="text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="relative">
        <RichTextEditor
          key={editorKey}
          value={body}
          onChange={setBody}
          onEditorReady={onEditorReady}
          disabled={closed}
          placeholder={
            closed
              ? 'This ticket is closed. Reopen it to reply.'
              : isInternal
                ? 'Write an internal note...'
                : 'Type your reply… (type / for canned replies)'
          }
        />
        {slash !== null && slashMatches.length > 0 && (
          <ul className="absolute bottom-full left-3 z-20 mb-1 w-72 max-w-[calc(100%-1.5rem)] rounded-lg border border-[var(--border)] bg-white p-1 shadow-lg">
            {slashMatches.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applySlash(m);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-[var(--bg-secondary)]"
                >
                  <span className="truncate">{m.title}</span>
                  {m.shortcut && (
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      /{m.shortcut}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!closed && (
        <SupportAttachmentInput
          value={files}
          onChange={setFiles}
          limits={SIGNED_IN_ATTACHMENT_LIMITS}
          pasteTargetRef={rootRef}
          disabled={send.isPending}
          compact
          label=""
        />
      )}

      <div
        className={cn(
          'flex flex-wrap items-center gap-2',
          canSetStatus && !isInternal ? 'justify-between' : 'justify-end',
        )}
      >
        {canSetStatus && !isInternal && (
          <div className="w-60 max-w-full">
            <Select
              options={STATUS_AFTER}
              value={statusAfter}
              onChange={setStatusAfter}
              size="sm"
              clearable={false}
            />
          </div>
        )}
        <div className="flex items-center gap-3">
          <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
            Ctrl + Enter to send
          </span>
          <Button
            tooltip={isInternal ? 'Add internal note' : 'Send reply to user'}
            onClick={submit}
            isLoading={send.isPending}
            disabled={empty || closed}
          >
            <Send className="mr-2 h-4 w-4" />
            {isInternal ? 'Add Note' : 'Send Reply'}
          </Button>
        </div>
      </div>
    </div>
  );
}
