'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  Copy,
  FileText,
  Link2,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  UserMinus,
  UsersRound,
  X,
} from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { API } from '@/constants/api';
import { usePermissions } from '@/hooks/use-permissions';
import { useSocket } from '@/hooks/use-socket';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type {
  WaGroup,
  WaGroupJoinMode,
  WaGroupMessage,
  WaGroupParticipant,
  WaGroupsList,
} from '@/types/whatsapp';

/* ── The open group lives in the address (?g=), so an alert can link to it ── */

const GROUP_PARAM = 'g';
const groupListeners = new Set<() => void>();
const notifyGroup = () => groupListeners.forEach((cb) => cb());
function subscribeGroup(cb: () => void) {
  groupListeners.add(cb);
  if (groupListeners.size === 1) window.addEventListener('popstate', notifyGroup);
  return () => {
    groupListeners.delete(cb);
    if (!groupListeners.size) window.removeEventListener('popstate', notifyGroup);
  };
}
const readGroup = () => new URLSearchParams(window.location.search).get(GROUP_PARAM) || null;
function openGroup(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set(GROUP_PARAM, id);
  else url.searchParams.delete(GROUP_PARAM);
  const next = `${url.pathname}${url.search}${url.hash}`;
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.pushState(null, '', next);
  }
  notifyGroup();
}

const JOIN_MODES: Array<{ value: WaGroupJoinMode; label: string }> = [
  { value: 'auto_approve', label: 'Anyone with the link joins' },
  { value: 'approval_required', label: 'I approve each person first' },
];

const SEND_STATUS: Record<string, string> = {
  queued: 'Sending…',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Not sent',
};

const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

const mediaUrl = (mediaId: string) => `/api/proxy${API.SUPER_ADMIN.WA_MEDIA(mediaId)}`;

/** How a member reads: our contact's name, their WhatsApp username, their number */
function personLabel(p: WaGroupParticipant): string {
  return (
    p.name ||
    (p.username ? `@${p.username}` : null) ||
    (p.waId ? `+${p.waId}` : null) ||
    p.userId ||
    'Someone'
  );
}

function statusBadge(group: WaGroup) {
  if (group.status === 'creating') return <Badge variant="warning">Waiting for WhatsApp</Badge>;
  if (group.status === 'failed') return <Badge variant="error">Not created</Badge>;
  if (group.suspended) return <Badge variant="error">Suspended</Badge>;
  return null;
}

/**
 * WhatsApp groups (Meta's Groups API): make groups on the business number,
 * share their invite links, let people in, and talk to the group from here.
 * Only a number with the blue tick (an Official Business Account) may have
 * groups, and a group holds up to 8 people besides the business.
 */
export default function GroupsManager() {
  const qc = useQueryClient();
  const { socket } = useSocket();
  const { can } = usePermissions();
  const canManage = can(PERM.WA_GROUPS_MANAGE);
  const canMessage = can(PERM.WA_GROUPS_MESSAGE);
  const canShare = can(PERM.WA_INBOX_REPLY);
  const selectedId = useSyncExternalStore(subscribeGroup, readGroup, () => null);
  const [creating, setCreating] = useState(false);

  const listQ = useQuery({
    queryKey: ['wa-groups'],
    queryFn: async () => (await svc.listGroups()).data as WaGroupsList,
    refetchInterval: 60_000,
  });

  // Live: groups confirmed, people joining, messages and receipts
  useEffect(() => {
    if (!socket) return;
    const onGroup = (p: { groupId?: string | null }) => {
      void qc.invalidateQueries({ queryKey: ['wa-groups'] });
      if (p?.groupId) void qc.invalidateQueries({ queryKey: ['wa-group', p.groupId] });
    };
    const onMessage = (p: { groupId?: string }) => {
      void qc.invalidateQueries({ queryKey: ['wa-groups'] });
      if (p?.groupId) void qc.invalidateQueries({ queryKey: ['wa-group-messages', p.groupId] });
    };
    socket.on('wa:group', onGroup);
    socket.on('wa:group-message', onMessage);
    return () => {
      socket.off('wa:group', onGroup);
      socket.off('wa:group-message', onMessage);
    };
  }, [socket, qc]);

  const syncM = useMutation({
    mutationFn: () => svc.syncGroups(),
    onSuccess: (res) => {
      const r = res.data;
      const found = r ? r.added + r.confirmed + r.revived : 0;
      showToast.success(
        r
          ? `WhatsApp lists ${r.listed} group${r.listed === 1 ? '' : 's'}` +
              (found ? `; ${found} brought in or confirmed` : '') +
              (r.gone ? `; ${r.gone} no longer there` : '')
          : 'Checked with WhatsApp',
      );
      void qc.invalidateQueries({ queryKey: ['wa-groups'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not check with WhatsApp')),
  });

  const list = listQ.data;
  const groups = list?.groups ?? [];
  const selected = groups.find((g) => g.id === selectedId) ?? null;
  const maxPeople = list?.limits.participants ?? 8;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-[var(--text)]">Groups</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Groups on your WhatsApp number: people join by invite link, and the team talks to the
            group from here. Up to {maxPeople} people besides the business.
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              isLoading={syncM.isPending}
              onClick={() => syncM.mutate()}
              tooltip="Bring in groups made elsewhere, confirm new ones, and drop ones WhatsApp no longer lists"
            >
              Check with WhatsApp
            </Button>
            <Button
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setCreating(true)}
            >
              New group
            </Button>
          </div>
        )}
      </div>

      {list && list.obaStatus !== 'APPROVED' && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          WhatsApp lets only numbers with the blue tick (an Official Business Account) have groups.
          This number&apos;s request:{' '}
          <strong>
            {list.obaStatus ? list.obaStatus.toLowerCase().replace(/_/g, ' ') : 'not made'}
          </strong>
          . Until it is approved, WhatsApp will turn new groups down.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <GroupList
          groups={groups}
          loading={listQ.isLoading}
          selectedId={selected?.id ?? null}
          maxPeople={maxPeople}
          className={selected ? 'hidden lg:block' : undefined}
        />
        {selected ? (
          <GroupDetail
            key={selected.id}
            group={selected}
            maxPeople={maxPeople}
            canManage={canManage}
            canMessage={canMessage}
            canShare={canShare}
          />
        ) : (
          <div className="hidden min-h-[320px] items-center justify-center rounded-xl border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--text-secondary)] lg:flex">
            {groups.length ? 'Choose a group to see its messages and people.' : 'No groups yet.'}
          </div>
        )}
      </div>

      {creating && <GroupFormModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function GroupList({
  groups,
  loading,
  selectedId,
  maxPeople,
  className,
}: {
  groups: WaGroup[];
  loading: boolean;
  selectedId: string | null;
  maxPeople: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]',
        className,
      )}
    >
      {loading ? (
        <p className="p-4 text-sm text-[var(--text-secondary)]">Loading…</p>
      ) : !groups.length ? (
        <div className="flex flex-col items-center gap-2 p-6 text-center text-sm text-[var(--text-secondary)]">
          <UsersRound className="h-8 w-8" aria-hidden />
          No groups yet.
        </div>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {groups.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => openGroup(g.id)}
                className={cn(
                  'flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-[var(--bg-secondary)]',
                  g.id === selectedId && 'bg-[var(--bg-secondary)]',
                )}
              >
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium text-[var(--text)]">
                    {g.subject}
                  </span>
                  {g.unreadCount > 0 && (
                    <span className="bg-primary rounded-full px-2 text-xs font-semibold text-white">
                      {g.unreadCount}
                    </span>
                  )}
                </span>
                <span className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span>
                    {g.participantCount} of {maxPeople} people
                  </span>
                  {g.pendingJoinRequests > 0 && (
                    <Badge variant="info" size="sm">
                      {g.pendingJoinRequests} waiting to join
                    </Badge>
                  )}
                  {statusBadge(g)}
                  {g.lastMessageAt && <span className="ml-auto">{fmt(g.lastMessageAt)}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GroupDetail({
  group,
  maxPeople,
  canManage,
  canMessage,
  canShare,
}: {
  group: WaGroup;
  maxPeople: number;
  canManage: boolean;
  canMessage: boolean;
  canShare: boolean;
}) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const live = group.status === 'active';

  const detailQ = useQuery({
    queryKey: ['wa-group', group.id],
    queryFn: async () => (await svc.getGroup(group.id)).data as WaGroup,
  });
  const detail = detailQ.data ?? group;

  // Seen: clear the unread count
  const unread = group.unreadCount;
  useEffect(() => {
    if (!unread) return;
    void svc.markGroupRead(group.id).then(() => qc.invalidateQueries({ queryKey: ['wa-groups'] }));
  }, [group.id, unread, qc]);

  const refreshM = useMutation({
    mutationFn: () => svc.refreshGroup(group.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['wa-groups'] });
      void qc.invalidateQueries({ queryKey: ['wa-group', group.id] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not read the group from WhatsApp')),
  });
  const deleteM = useMutation({
    mutationFn: () => svc.deleteGroup(group.id),
    onSuccess: () => {
      showToast.success('Group deleted');
      openGroup(null);
      void qc.invalidateQueries({ queryKey: ['wa-groups'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not delete the group')),
  });

  const remove = async () => {
    const ok = await confirmDialog({
      title: 'Delete this group?',
      message: group.metaGroupId
        ? `“${group.subject}” is deleted at WhatsApp and everyone in it is removed. This cannot be undone.`
        : `WhatsApp never made “${group.subject}”; it is only taken off this list.`,
      confirmLabel: 'Delete group',
      variant: 'danger',
    });
    if (ok) deleteM.mutate();
  };

  return (
    <section className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)]">
      <header className="flex flex-wrap items-start gap-3 border-b border-[var(--border)] p-4">
        <Button
          variant="ghost"
          size="sm"
          className="lg:hidden"
          leftIcon={<ArrowLeft className="h-4 w-4" />}
          onClick={() => openGroup(null)}
        >
          Groups
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-lg font-semibold text-[var(--text)]">{detail.subject}</h2>
            {statusBadge(detail)}
          </div>
          {detail.description && (
            <p className="mt-1 text-sm whitespace-pre-line text-[var(--text-secondary)]">
              {detail.description}
            </p>
          )}
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {JOIN_MODES.find((m) => m.value === detail.joinApprovalMode)?.label}
            {detail.refreshedAt ? ` · read from WhatsApp ${fmt(detail.refreshedAt)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {live && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              isLoading={refreshM.isPending}
              onClick={() => refreshM.mutate()}
              tooltip="Read the name, people and invite link from WhatsApp again"
            >
              Refresh
            </Button>
          )}
          {canManage && live && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Pencil className="h-4 w-4" />}
              onClick={() => setEditing(true)}
            >
              Edit
            </Button>
          )}
          {canManage && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Trash2 className="h-4 w-4" />}
              isLoading={deleteM.isPending}
              onClick={() => void remove()}
            >
              Delete
            </Button>
          )}
        </div>
      </header>

      {detail.error && (
        <p className="border-b border-[var(--border)] bg-red-50 px-4 py-2 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">
          {detail.error}
        </p>
      )}
      {detail.status === 'creating' && (
        <p className="border-b border-[var(--border)] px-4 py-2 text-sm text-[var(--text-secondary)]">
          WhatsApp is making the group; its invite link arrives when it is ready. If nothing happens
          within a few minutes, use “Check with WhatsApp”.
        </p>
      )}

      <div className="grid gap-0 xl:grid-cols-[minmax(0,1fr)_300px]">
        <GroupThread group={detail} canMessage={canMessage && live && !detail.suspended} />
        <aside className="space-y-4 border-t border-[var(--border)] p-4 xl:border-t-0 xl:border-l">
          <PeoplePanel group={detail} maxPeople={maxPeople} canManage={canManage && live} />
          {live &&
            (detail.joinApprovalMode === 'approval_required' || detail.pendingJoinRequests > 0) && (
              <JoinRequestsPanel group={detail} canManage={canManage} />
            )}
          {live && canMessage && (
            <InvitePanel group={detail} canManage={canManage} canShare={canShare} />
          )}
        </aside>
      </div>

      {editing && <GroupFormModal group={detail} onClose={() => setEditing(false)} />}
    </section>
  );
}

function GroupThread({ group, canMessage }: { group: WaGroup; canMessage: boolean }) {
  const qc = useQueryClient();
  const [older, setOlder] = useState<WaGroupMessage[]>([]);
  const [noMore, setNoMore] = useState(false);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const messagesQ = useQuery({
    queryKey: ['wa-group-messages', group.id],
    queryFn: async () => (await svc.listGroupMessages(group.id, { limit: 50 })).data ?? [],
  });
  const recent = messagesQ.data ?? [];
  const recentIds = new Set(recent.map((m) => m.id));
  const messages = [...older.filter((m) => !recentIds.has(m.id)), ...recent];
  const newest = recent[recent.length - 1]?.id;

  // Keep the newest message in view as messages arrive
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [newest]);

  const olderM = useMutation({
    mutationFn: () =>
      svc.listGroupMessages(group.id, { before: messages[0]?.createdAt, limit: 50 }),
    onSuccess: (res) => {
      const page = res.data ?? [];
      if (page.length < 50) setNoMore(true);
      setOlder((cur) => [...page, ...cur]);
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not load earlier messages')),
  });

  const sendM = useMutation({
    mutationFn: async () => {
      let media: { id: string; mime: string; filename: string } | null = null;
      if (file) {
        const id = await svc.uploadMedia(file, { channelId: group.channelId });
        if (!id) throw new Error('The file could not be uploaded to WhatsApp');
        media = { id, mime: file.type || 'application/octet-stream', filename: file.name };
      }
      return svc.sendGroupMessage(group.id, { text: text.trim() || null, media });
    },
    onSuccess: () => {
      setText('');
      setFile(null);
      void qc.invalidateQueries({ queryKey: ['wa-group-messages', group.id] });
    },
    onError: (e) => {
      showToast.error(errorMessage(e, 'Could not send to the group'));
      void qc.invalidateQueries({ queryKey: ['wa-group-messages', group.id] });
    },
  });

  const pinM = useMutation({
    mutationFn: (m: WaGroupMessage) =>
      svc.pinGroupMessage(group.id, m.id, { pin: !m.pinnedUntil, days: 7 }),
    onSuccess: (_res, m) => {
      showToast.success(m.pinnedUntil ? 'Unpinned' : 'Pinned for everyone for 7 days');
      void qc.invalidateQueries({ queryKey: ['wa-group-messages', group.id] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not change the pin')),
  });

  const canSend = !!text.trim() || !!file;

  return (
    <div className="flex min-h-[420px] min-w-0 flex-col">
      <div className="max-h-[60dvh] min-h-[320px] flex-1 space-y-3 overflow-y-auto p-4">
        {!noMore && messages.length >= 50 && (
          <div className="text-center">
            <Button
              variant="ghost"
              size="sm"
              isLoading={olderM.isPending}
              onClick={() => olderM.mutate()}
            >
              Earlier messages
            </Button>
          </div>
        )}
        {messagesQ.isLoading ? (
          <p className="text-sm text-[var(--text-secondary)]">Loading…</p>
        ) : !messages.length ? (
          <p className="text-center text-sm text-[var(--text-secondary)]">
            No messages yet. What people write in the group shows here.
          </p>
        ) : (
          messages.map((m) => (
            <MessageBubble
              key={m.id}
              message={m}
              canPin={canMessage}
              pinning={pinM.isPending && pinM.variables?.id === m.id}
              onPin={() => pinM.mutate(m)}
            />
          ))
        )}
        <div ref={endRef} />
      </div>

      {canMessage ? (
        <div className="border-t border-[var(--border)] p-3">
          {file && (
            <div className="mb-2 flex items-center gap-2 rounded-lg bg-[var(--bg-secondary)] px-3 py-2 text-sm">
              <FileText className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <button
                type="button"
                aria-label="Remove the file"
                onClick={() => setFile(null)}
                className="text-[var(--text-secondary)] hover:text-[var(--text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                e.target.value = '';
              }}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Attach a file"
              tooltip="Attach a photo, video, audio or document"
              onClick={() => fileRef.current?.click()}
            >
              <Paperclip className="h-5 w-5" />
            </Button>
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={file ? 'Add a caption (optional)' : 'Write to the group'}
              rows={2}
              maxLength={file ? 1024 : 4096}
              className="min-w-0 flex-1"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && canSend && !sendM.isPending) {
                  e.preventDefault();
                  sendM.mutate();
                }
              }}
            />
            <Button
              size="icon"
              aria-label="Send"
              disabled={!canSend}
              isLoading={sendM.isPending}
              onClick={() => sendM.mutate()}
            >
              <Send className="h-5 w-5" />
            </Button>
          </div>
        </div>
      ) : (
        group.suspended && (
          <p className="border-t border-[var(--border)] p-3 text-sm text-[var(--text-secondary)]">
            WhatsApp has suspended this group, so nothing can be sent to it.
          </p>
        )
      )}
    </div>
  );
}

function MessageBubble({
  message: m,
  canPin,
  pinning,
  onPin,
}: {
  message: WaGroupMessage;
  canPin: boolean;
  pinning: boolean;
  onPin: () => void;
}) {
  const out = m.direction === 'out';
  const who = out
    ? 'You'
    : m.fromName ||
      (m.fromUsername ? `@${m.fromUsername}` : null) ||
      (m.fromPhone ? `+${m.fromPhone}` : 'A member');
  const isImage = m.type === 'image' || m.type === 'sticker';
  return (
    <div className={cn('flex', out ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] rounded-2xl px-3 py-2 text-sm sm:max-w-[70%]',
          out
            ? 'bg-emerald-50 text-[var(--text)] dark:bg-emerald-950/50'
            : 'bg-[var(--bg-secondary)] text-[var(--text)]',
        )}
      >
        <p className="mb-0.5 text-xs font-semibold text-[var(--text-secondary)]">{who}</p>
        {m.type === 'reaction' ? (
          <p>Reacted {m.text || '(removed a reaction)'}</p>
        ) : (
          <>
            {m.mediaId && isImage && (
              <a href={mediaUrl(m.mediaId)} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={mediaUrl(m.mediaId)}
                  alt={m.text || 'Photo'}
                  className="mb-1 max-h-64 rounded-lg object-contain"
                />
              </a>
            )}
            {m.mediaId && !isImage && (
              <a
                href={mediaUrl(m.mediaId)}
                target="_blank"
                rel="noreferrer"
                className="text-primary mb-1 flex items-center gap-2 underline"
              >
                <FileText className="h-4 w-4 shrink-0" aria-hidden />
                {m.fileName || `${m.type} file`}
              </a>
            )}
            {m.text && <p className="break-words whitespace-pre-wrap">{m.text}</p>}
            {!m.text && !m.mediaId && (
              <p className="text-[var(--text-secondary)] italic">
                {m.type === 'unsupported'
                  ? 'A message WhatsApp cannot show here'
                  : `A ${m.type} message`}
              </p>
            )}
          </>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-secondary)]">
          <span>{fmt(m.createdAt)}</span>
          {out && <span>{SEND_STATUS[m.status] ?? m.status}</span>}
          {m.pinnedUntil && (
            <span className="inline-flex items-center gap-0.5">
              <Pin className="h-3 w-3" aria-hidden /> until {fmt(m.pinnedUntil)}
            </span>
          )}
          {canPin && m.status !== 'failed' && m.status !== 'queued' && m.type !== 'reaction' && (
            <button
              type="button"
              disabled={pinning}
              onClick={onPin}
              className="inline-flex items-center gap-0.5 hover:text-[var(--text)]"
            >
              {m.pinnedUntil ? (
                <>
                  <PinOff className="h-3 w-3" aria-hidden /> Unpin
                </>
              ) : (
                <>
                  <Pin className="h-3 w-3" aria-hidden /> Pin
                </>
              )}
            </button>
          )}
        </p>
        {m.error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{m.error}</p>}
      </div>
    </div>
  );
}

function PeoplePanel({
  group,
  maxPeople,
  canManage,
}: {
  group: WaGroup;
  maxPeople: number;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const removeM = useMutation({
    mutationFn: (p: WaGroupParticipant) =>
      svc.removeGroupParticipants(group.id, [p.waId ? `+${p.waId}` : (p.userId as string)]),
    onSuccess: () => {
      showToast.success('Removed from the group');
      void qc.invalidateQueries({ queryKey: ['wa-groups'] });
      void qc.invalidateQueries({ queryKey: ['wa-group', group.id] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not remove them')),
  });

  const remove = async (p: WaGroupParticipant) => {
    const ok = await confirmDialog({
      title: 'Remove from the group?',
      message: `${personLabel(p)} is taken out of “${group.subject}” and cannot rejoin with the invite link.`,
      confirmLabel: 'Remove',
      variant: 'danger',
    });
    if (ok) removeM.mutate(p);
  };

  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-[var(--text)]">
        People ({group.participantCount} of {maxPeople})
      </h3>
      {!group.participants.length ? (
        <p className="text-sm text-[var(--text-secondary)]">
          {group.participantCount
            ? 'Use Refresh to read who is in it from WhatsApp.'
            : 'Nobody has joined yet. Share the invite link.'}
        </p>
      ) : (
        <ul className="space-y-1">
          {group.participants.map((p) => (
            <li
              key={p.userId ?? p.waId ?? personLabel(p)}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-[var(--bg-secondary)]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[var(--text)]">{personLabel(p)}</span>
                {(p.name || p.username) && p.waId && (
                  <span className="block truncate text-xs text-[var(--text-secondary)]">
                    +{p.waId}
                  </span>
                )}
              </span>
              {canManage && (p.waId || p.userId) && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${personLabel(p)}`}
                  tooltip="Remove from the group"
                  isLoading={removeM.isPending && removeM.variables === p}
                  onClick={() => void remove(p)}
                >
                  <UserMinus className="h-4 w-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function JoinRequestsPanel({ group, canManage }: { group: WaGroup; canManage: boolean }) {
  const qc = useQueryClient();
  const requestsQ = useQuery({
    queryKey: ['wa-group-join-requests', group.id, group.pendingJoinRequests],
    queryFn: async () => (await svc.listGroupJoinRequests(group.id)).data ?? [],
  });
  const answerM = useMutation({
    mutationFn: (v: { ids: string[]; approve: boolean }) =>
      svc.answerGroupJoinRequests(group.id, v.ids, v.approve),
    onSuccess: (res, v) => {
      const r = res.data;
      if (r?.failed.length) {
        showToast.warning(`${r.failed.length} not answered: ${r.failed[0].error}`);
      } else {
        showToast.success(v.approve ? 'Let in' : 'Turned away');
      }
      void qc.invalidateQueries({ queryKey: ['wa-groups'] });
      void qc.invalidateQueries({ queryKey: ['wa-group', group.id] });
      void qc.invalidateQueries({ queryKey: ['wa-group-join-requests', group.id] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not answer')),
  });
  const requests = requestsQ.data ?? [];

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--text)]">Waiting to join</h3>
        {canManage && requests.length > 1 && (
          <Button
            variant="ghost"
            size="sm"
            isLoading={answerM.isPending}
            onClick={() => answerM.mutate({ ids: requests.map((r) => r.id), approve: true })}
          >
            Let all in
          </Button>
        )}
      </div>
      {requestsQ.isLoading ? (
        <p className="text-sm text-[var(--text-secondary)]">Loading…</p>
      ) : requestsQ.isError ? (
        <p className="text-sm text-[var(--text-secondary)]">
          {errorMessage(requestsQ.error, 'Could not read the requests from WhatsApp')}
        </p>
      ) : !requests.length ? (
        <p className="text-sm text-[var(--text-secondary)]">Nobody is waiting.</p>
      ) : (
        <ul className="space-y-2">
          {requests.map((r) => (
            <li key={r.id} className="rounded-lg border border-[var(--border)] p-2 text-sm">
              <p className="truncate text-[var(--text)]">{personLabel(r)}</p>
              <p className="text-xs text-[var(--text-secondary)]">
                {r.name && r.waId ? `+${r.waId} · ` : ''}
                asked {fmt(r.requestedAt)}
              </p>
              {canManage && (
                <div className="mt-2 flex gap-2">
                  <Button
                    size="sm"
                    leftIcon={<Check className="h-4 w-4" />}
                    disabled={answerM.isPending}
                    onClick={() => answerM.mutate({ ids: [r.id], approve: true })}
                  >
                    Let in
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={answerM.isPending}
                    onClick={() => answerM.mutate({ ids: [r.id], approve: false })}
                  >
                    Turn away
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function InvitePanel({
  group,
  canManage,
  canShare,
}: {
  group: WaGroup;
  canManage: boolean;
  canShare: boolean;
}) {
  const qc = useQueryClient();
  const [shown, setShown] = useState(false);
  const [sharing, setSharing] = useState(false);
  const linkQ = useQuery({
    queryKey: ['wa-group-invite', group.id],
    queryFn: async () => (await svc.getGroupInviteLink(group.id)).data?.inviteLink ?? '',
    enabled: shown,
  });
  const resetM = useMutation({
    mutationFn: () => svc.resetGroupInviteLink(group.id),
    onSuccess: (res) => {
      qc.setQueryData(['wa-group-invite', group.id], res.data?.inviteLink ?? '');
      setShown(true);
      showToast.success('New invite link made; the old one no longer works');
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not reset the link')),
  });

  const copy = async () => {
    if (!linkQ.data) return;
    try {
      await navigator.clipboard.writeText(linkQ.data);
      showToast.success('Invite link copied');
    } catch {
      showToast.error('Could not copy; select the link and copy it');
    }
  };
  const reset = async () => {
    const ok = await confirmDialog({
      title: 'Make a new invite link?',
      message: 'Every link shared so far stops working. People already in the group stay.',
      confirmLabel: 'New link',
      variant: 'warning',
    });
    if (ok) resetM.mutate();
  };

  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-[var(--text)]">Invite link</h3>
      {!shown ? (
        <Button
          variant="outline"
          size="sm"
          leftIcon={<Link2 className="h-4 w-4" />}
          onClick={() => setShown(true)}
        >
          Show the link
        </Button>
      ) : linkQ.isLoading ? (
        <p className="text-sm text-[var(--text-secondary)]">Loading…</p>
      ) : linkQ.isError ? (
        <p className="text-sm text-[var(--text-secondary)]">
          {errorMessage(linkQ.error, 'Could not read the link from WhatsApp')}
        </p>
      ) : (
        <div className="flex items-center gap-2 rounded-lg bg-[var(--bg-secondary)] p-2">
          <span className="min-w-0 flex-1 truncate text-sm text-[var(--text)]">{linkQ.data}</span>
          <Button variant="ghost" size="sm" aria-label="Copy the link" onClick={() => void copy()}>
            <Copy className="h-4 w-4" />
          </Button>
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {canShare && (
          <Button variant="outline" size="sm" onClick={() => setSharing(true)}>
            Send to a contact
          </Button>
        )}
        {canManage && (
          <Button
            variant="ghost"
            size="sm"
            isLoading={resetM.isPending}
            onClick={() => void reset()}
          >
            New link
          </Button>
        )}
      </div>
      {sharing && <ShareInviteModal group={group} onClose={() => setSharing(false)} />}
    </div>
  );
}

function ShareInviteModal({ group, onClose }: { group: WaGroup; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [contactId, setContactId] = useState<string | null>(null);
  const [text, setText] = useState(`Join our WhatsApp group “${group.subject}”: {link}`);
  const term = q.trim();
  const contactsQ = useQuery({
    queryKey: ['wa-group-share-contacts', term],
    queryFn: async () => (await svc.listContacts({ q: term, limit: 8 })).data?.items ?? [],
    enabled: term.length >= 2,
  });
  const shareM = useMutation({
    mutationFn: () =>
      svc.shareGroupInviteLink(group.id, {
        contactId: contactId as string,
        text: text.trim() || null,
      }),
    onSuccess: () => {
      showToast.success('Invite link sent in their chat');
      onClose();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not send the link')),
  });
  const contacts = contactsQ.data ?? [];

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Send the invite link"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!contactId}
            isLoading={shareM.isPending}
            onClick={() => shareM.mutate()}
          >
            Send
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-[var(--text-secondary)]">
          It goes as an ordinary message in their chat, so they must have written to you in the last
          24 hours. Outside that window, send an approved template with the link instead.
        </p>
        <Input
          label="Contact"
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setContactId(null);
          }}
          placeholder="Search by name or number"
        />
        {term.length >= 2 && (
          <ul className="max-h-48 overflow-y-auto rounded-lg border border-[var(--border)]">
            {contactsQ.isLoading ? (
              <li className="p-2 text-sm text-[var(--text-secondary)]">Searching…</li>
            ) : !contacts.length ? (
              <li className="p-2 text-sm text-[var(--text-secondary)]">No contact matches.</li>
            ) : (
              contacts.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setContactId(c.id)}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[var(--bg-secondary)]',
                      contactId === c.id && 'bg-[var(--bg-secondary)] font-medium',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {c.name || c.phone || c.waUsername}
                    </span>
                    {c.name && c.phone && (
                      <span className="text-xs text-[var(--text-secondary)]">{c.phone}</span>
                    )}
                    {contactId === c.id && <Check className="text-primary h-4 w-4" aria-hidden />}
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
        <Textarea
          label="Message"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          maxLength={1000}
          helperText="{link} is where the invite link goes; without it, the link goes at the end."
        />
      </div>
    </Modal>
  );
}

function GroupFormModal({ group, onClose }: { group?: WaGroup; onClose: () => void }) {
  const qc = useQueryClient();
  const [subject, setSubject] = useState(group?.subject ?? '');
  const [description, setDescription] = useState(group?.description ?? '');
  const [joinMode, setJoinMode] = useState<WaGroupJoinMode>(
    group?.joinApprovalMode ?? 'auto_approve',
  );
  const saveM = useMutation({
    mutationFn: () =>
      group
        ? svc.updateGroup(group.id, {
            ...(subject.trim() !== group.subject ? { subject: subject.trim() } : {}),
            ...(description.trim() !== (group.description ?? '')
              ? { description: description.trim() || null }
              : {}),
          })
        : svc.createGroup({
            subject: subject.trim(),
            description: description.trim() || null,
            joinApprovalMode: joinMode,
          }),
    onSuccess: (res) => {
      showToast.success(
        group ? 'Saved; WhatsApp confirms the change shortly' : 'WhatsApp is making the group',
      );
      void qc.invalidateQueries({ queryKey: ['wa-groups'] });
      if (group) void qc.invalidateQueries({ queryKey: ['wa-group', group.id] });
      else if (res.data?.id) openGroup(res.data.id);
      onClose();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not save the group')),
  });
  const unchanged =
    !!group && subject.trim() === group.subject && description.trim() === (group.description ?? '');

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={group ? 'Edit the group' : 'New group'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!subject.trim() || unchanged}
            isLoading={saveM.isPending}
            onClick={() => saveM.mutate()}
          >
            {group ? 'Save' : 'Create group'}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Input
          label="Name"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          maxLength={128}
          placeholder="e.g. Pune delivery partners"
        />
        <Textarea
          label="Description (optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          maxLength={2048}
        />
        {!group && (
          <Select
            label="Who gets in"
            options={JOIN_MODES}
            value={joinMode}
            onChange={(v) => setJoinMode(v as WaGroupJoinMode)}
          />
        )}
        {!group && (
          <p className="text-xs text-[var(--text-secondary)]">
            The business is the group&apos;s admin. People join with the invite link (up to 8
            besides the business); WhatsApp does not let a business add people itself.
          </p>
        )}
      </div>
    </Modal>
  );
}
