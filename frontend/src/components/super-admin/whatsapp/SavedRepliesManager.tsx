'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, MessageSquareText, Pencil, Plus, Slash, Trash2, X } from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { confirmDialog } from '@/components/ui/dialog-service';
import ReplyContentEditor from '@/components/super-admin/whatsapp/ReplyContentEditor';
import {
  contentOrText,
  isRichReply,
  replyContentSummary,
  replyOut,
  type ReplyDraft,
} from '@/lib/wa-reply-content';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaCannedReply, WaReplyContent } from '@/types/whatsapp';

/** What a shortcut may hold: what the composer matches after "/". */
const SHORTCUT_MAX = 32;
const cleanShortcut = (v: string) =>
  v
    .toLowerCase()
    .replace(/^\//, '')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, SHORTCUT_MAX);

const EMPTY: ReplyDraft = { content: null, error: null };
const TOKENS_HINT = "{{name}} is the customer's name, {{phone}} their number.";

/**
 * Saved (canned) replies manager — reusable messages agents send from the inbox
 * composer. A reply is any WhatsApp message (text with formatting, a photo, a
 * document, buttons, a list, a location, a contact card or a template), with an
 * optional shortcut: typing "/" and the shortcut in the composer picks it, the
 * way the WhatsApp Business app's quick replies work. Uses the `wa-canned` query
 * key so the composer's picker stays in sync.
 */
export default function SavedRepliesManager() {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [shortcut, setShortcut] = useState('');
  const [message, setMessage] = useState<ReplyDraft>(EMPTY);
  // Bumped after a reply is added, to give the next one an empty editor
  const [createKey, setCreateKey] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editShortcut, setEditShortcut] = useState('');
  const [editMessage, setEditMessage] = useState<ReplyDraft>(EMPTY);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-canned'],
    queryFn: () => svc.listCannedReplies(),
  });
  const replies = data?.data ?? [];

  const createMut = useMutation({
    // The server keeps the reply's text beside it, for lists and search
    mutationFn: (content: WaReplyContent) =>
      svc.createCannedReply({ title: title.trim(), content, shortcut: shortcut || null }),
    onSuccess: () => {
      showToast.success('Saved reply added');
      setTitle('');
      setShortcut('');
      setMessage(EMPTY);
      setCreateKey((k) => k + 1);
      qc.invalidateQueries({ queryKey: ['wa-canned'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to add saved reply')),
  });

  const updateMut = useMutation({
    mutationFn: (vars: { id: string; title: string; content: WaReplyContent; shortcut: string }) =>
      svc.updateCannedReply(vars.id, {
        title: vars.title.trim(),
        content: vars.content,
        shortcut: vars.shortcut || null,
      }),
    onSuccess: () => {
      showToast.success('Saved reply updated');
      setEditingId(null);
      setEditTitle('');
      setEditShortcut('');
      setEditMessage(EMPTY);
      qc.invalidateQueries({ queryKey: ['wa-canned'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to update saved reply')),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => svc.deleteCannedReply(id),
    onSuccess: () => {
      showToast.success('Saved reply deleted');
      qc.invalidateQueries({ queryKey: ['wa-canned'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to delete saved reply')),
  });

  const submitCreate = () => {
    if (!title.trim()) return showToast.error('Enter a title');
    if (message.error) return showToast.error(message.error);
    const content = replyOut(message);
    if (!content) return showToast.error('Enter a message');
    createMut.mutate(content);
  };

  const startEdit = (reply: WaCannedReply) => {
    setEditingId(reply.id);
    setEditTitle(reply.title);
    setEditShortcut(reply.shortcut ?? '');
    setEditMessage({ content: contentOrText(reply.content, reply.text), error: null });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditTitle('');
    setEditShortcut('');
    setEditMessage(EMPTY);
  };

  const submitEdit = (id: string) => {
    if (!editTitle.trim()) return showToast.error('Enter a title');
    if (editMessage.error) return showToast.error(editMessage.error);
    const content = replyOut(editMessage);
    if (!content) return showToast.error('Enter a message');
    updateMut.mutate({ id, title: editTitle, content, shortcut: editShortcut });
  };

  const handleDelete = async (reply: WaCannedReply) => {
    const ok = await confirmDialog({
      title: 'Delete saved reply',
      message: `Delete the "${reply.title}" saved reply?`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (ok) deleteMut.mutate(reply.id);
  };

  return (
    <section className="space-y-3">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <MessageSquareText className="h-4 w-4 text-[var(--primary)]" /> Saved replies
        </h2>
        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
          Reusable messages your agents send from a chat: text with WhatsApp formatting, a photo, a
          document, buttons, a list, a location, a contact card or a template. Give one a shortcut
          and type / and the shortcut in the message box to pick it. A text reply goes into the
          message box to edit first; anything else is sent as it is, after a preview.
        </p>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-white p-4">
        {/* Create form */}
        <div className="space-y-3">
          <Input
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Office hours"
          />
          <Input
            label="Shortcut (optional)"
            value={shortcut}
            onChange={(e) => setShortcut(cleanShortcut(e.target.value))}
            maxLength={SHORTCUT_MAX}
            leftIcon={<Slash className="h-4 w-4" />}
            placeholder="hours"
            helperText={
              shortcut
                ? `Type /${shortcut} in a chat to pick this reply`
                : 'Letters, digits, - and _. Typed after / in a chat to pick this reply.'
            }
          />
          <ReplyContentEditor
            key={`canned-new-${createKey}`}
            label="Message"
            area="canned-replies"
            value={null}
            onChange={setMessage}
            placeholder="Type the reusable message…"
            hint={TOKENS_HINT}
          />
          <div className="flex justify-end">
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              isLoading={createMut.isPending}
              onClick={submitCreate}
            >
              Add reply
            </Button>
          </div>
        </div>

        {/* List */}
        <div className="mt-4 border-t border-[var(--border)] pt-4">
          {isLoading && (
            <p className="flex items-center justify-center gap-2 py-6 text-sm text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading saved replies…
            </p>
          )}
          {isError && (
            <p className="py-4 text-center text-sm text-red-600">Failed to load saved replies.</p>
          )}
          {!isLoading && !isError && replies.length === 0 && (
            <p className="py-6 text-center text-sm text-[var(--text-muted)]">
              No saved replies yet.
            </p>
          )}

          {!isLoading && !isError && replies.length > 0 && (
            <ul className="space-y-2">
              {replies.map((reply) => (
                <li
                  key={reply.id}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3"
                >
                  {editingId === reply.id ? (
                    <div className="space-y-3">
                      <Input
                        label="Title"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        placeholder="e.g. Office hours"
                      />
                      <Input
                        label="Shortcut (optional)"
                        value={editShortcut}
                        onChange={(e) => setEditShortcut(cleanShortcut(e.target.value))}
                        maxLength={SHORTCUT_MAX}
                        leftIcon={<Slash className="h-4 w-4" />}
                        placeholder="hours"
                        helperText={
                          editShortcut
                            ? `Type /${editShortcut} in a chat to pick this reply`
                            : 'Letters, digits, - and _. Typed after / in a chat to pick this reply.'
                        }
                      />
                      <ReplyContentEditor
                        key={`canned-${reply.id}`}
                        label="Message"
                        area="canned-replies"
                        value={contentOrText(reply.content, reply.text)}
                        onChange={setEditMessage}
                        placeholder="Type the reusable message…"
                        hint={TOKENS_HINT}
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
                          isLoading={updateMut.isPending && updateMut.variables?.id === reply.id}
                          onClick={() => submitEdit(reply.id)}
                        >
                          Save
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-semibold text-[var(--text)]">
                          {reply.title}
                          {reply.shortcut && (
                            <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text-muted)] ring-1 ring-[var(--border)]">
                              /{reply.shortcut}
                            </span>
                          )}
                          {isRichReply(reply.content) && (
                            <span className="rounded bg-[var(--primary)]/10 px-1.5 py-0.5 text-[10px] font-medium text-[var(--primary)]">
                              Sent as it is
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-sm whitespace-pre-wrap text-[var(--text-muted)]">
                          {replyContentSummary(contentOrText(reply.content, reply.text))}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          tooltip="Edit"
                          onClick={() => startEdit(reply)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          tooltip="Delete"
                          isLoading={deleteMut.isPending && deleteMut.variables === reply.id}
                          onClick={() => handleDelete(reply)}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
