'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Search,
  Send,
  Loader2,
  CheckCheck,
  Check,
  AlertCircle,
  Paperclip,
  MessageCircle,
  BadgeCheck,
  Ban,
  Plus,
  Smile,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  PanelRight,
  RotateCw,
  Tag as TagIcon,
  Clock,
  Reply,
  X,
  CalendarClock,
  Download,
  Archive,
  ArchiveRestore,
  Star,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import { useSocket } from '@/hooks/use-socket';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type {
  WaConversation,
  WaConversationStatus,
  WaMessage,
  WaMessageStatus,
} from '@/types/whatsapp';
import type { ApiError } from '@/types/api';
import TemplateComposeModal from '@/components/super-admin/whatsapp/TemplateComposeModal';
import InboxComposerTools from '@/components/super-admin/whatsapp/InboxComposerTools';
import ThreadDetailsPanel from '@/components/super-admin/whatsapp/ThreadDetailsPanel';
import ScheduleMessageModal from '@/components/super-admin/whatsapp/ScheduleMessageModal';
import MediaGalleryModal from '@/components/super-admin/whatsapp/MediaGalleryModal';
import ReactionPicker from '@/components/super-admin/whatsapp/ReactionPicker';
import BulkActionBar from '@/components/super-admin/whatsapp/BulkActionBar';
import {
  ensureNotificationPermission,
  notifyInbound,
} from '@/components/super-admin/whatsapp/wa-notify';
import { useAuthStore } from '@/store/auth.store';

type StatusFilter = 'all' | WaConversationStatus;
type AssigneeFilter = 'all' | 'me' | 'unassigned';
type PlatformFilter = 'all' | 'on' | 'off';

const EMOJIS = [
  '😀',
  '😂',
  '😊',
  '😍',
  '👍',
  '🙏',
  '🎉',
  '🔥',
  '❤️',
  '😎',
  '🤝',
  '👋',
  '✅',
  '💯',
  '🚀',
  '😢',
];

/** Group messages by calendar day for thread day-separators. */
function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(iso) === dayKey(today.toISOString())) return 'Today';
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return 'Yesterday';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

function windowOpen(expiry: string | null): boolean {
  return !!expiry && new Date(expiry).getTime() > Date.now();
}
function fmtTime(s: string | null): string {
  return s ? new Date(s).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}
function displayName(c: { name: string | null; phone: string }): string {
  return c.name?.trim() || c.phone;
}

/** Prefix marking client-side optimistic (not-yet-acked) outbound messages. */
const OPTIMISTIC_PREFIX = 'optimistic-';
function isOptimisticId(id: string): boolean {
  return id.startsWith(OPTIMISTIC_PREFIX);
}

/** Parse a message's `reactions` (typed `unknown`) into a render-safe list. */
function parseReactions(reactions: unknown): Array<{ from?: string; emoji: string }> {
  if (!Array.isArray(reactions)) return [];
  const out: Array<{ from?: string; emoji: string }> = [];
  for (const r of reactions) {
    if (r && typeof r === 'object' && 'emoji' in r) {
      const emoji = (r as { emoji?: unknown }).emoji;
      if (typeof emoji === 'string' && emoji.trim()) {
        const from = (r as { from?: unknown }).from;
        out.push({ emoji, from: typeof from === 'string' ? from : undefined });
      }
    }
  }
  return out;
}

/** Build a temporary optimistic outbound message for instant render. */
function makeOptimisticMessage(conversationId: string, contactId: string, text: string): WaMessage {
  const now = new Date().toISOString();
  return {
    id: `${OPTIMISTIC_PREFIX}${now}-${Math.random().toString(36).slice(2)}`,
    wamid: null,
    conversationId,
    contactId,
    direction: 'OUTBOUND',
    type: 'TEXT',
    status: 'QUEUED',
    text,
    mediaId: null,
    mediaUrl: null,
    mediaMime: null,
    templateName: null,
    contextWamid: null,
    errorCode: null,
    errorTitle: null,
    sentByUserId: null,
    campaignId: null,
    sentAt: null,
    deliveredAt: null,
    readAt: null,
    costPaise: null,
    billable: null,
    templateLanguage: null,
    createdAt: now,
  };
}

const STATUS_LABEL: Record<WaMessageStatus, string> = {
  QUEUED: 'Queued',
  SENT: 'Sent',
  DELIVERED: 'Delivered',
  READ: 'Read',
  FAILED: 'Failed to send',
};

// Status ticks carry an aria-label + title (WCAG 1.4.1 — not color-only).
function StatusTick({ status }: { status: WaMessageStatus }) {
  const label = STATUS_LABEL[status];
  if (status === 'FAILED')
    return (
      <AlertCircle className="h-3.5 w-3.5 text-[var(--error)]" aria-label={label} role="img" />
    );
  if (status === 'READ')
    return <CheckCheck className="h-3.5 w-3.5 text-sky-400" aria-label={label} role="img" />;
  if (status === 'DELIVERED')
    return (
      <CheckCheck className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-label={label} role="img" />
    );
  if (status === 'SENT')
    return <Check className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-label={label} role="img" />;
  return (
    <Loader2
      className="h-3 w-3 animate-spin text-[var(--text-muted)]"
      aria-label={label}
      role="img"
    />
  );
}

function MediaChip({ message }: { message: WaMessage }) {
  const [loading, setLoading] = useState(false);
  const open = async () => {
    if (!message.mediaId) return;
    setLoading(true);
    try {
      const url = await svc.fetchMediaObjectUrl(message.mediaId);
      window.open(url, '_blank', 'noopener');
    } catch {
      showToast.error('Could not load media');
    } finally {
      setLoading(false);
    }
  };
  return (
    <button
      type="button"
      onClick={open}
      className="mb-1 inline-flex items-center gap-1.5 rounded-md bg-black/5 px-2 py-1 text-xs font-medium hover:bg-black/10"
    >
      {loading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Paperclip className="h-3.5 w-3.5" />
      )}
      {message.type.toLowerCase()}
    </button>
  );
}

function DaySeparator({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center py-1">
      <span className="rounded-full bg-[var(--bg)] px-3 py-1 text-[11px] font-medium text-[var(--text-muted)] shadow-sm ring-1 ring-[var(--border)]">
        {label}
      </span>
    </div>
  );
}

function MessageBubble({
  message,
  conversationId,
  onRetry,
  retrying,
  onReply,
  quotedText,
}: {
  message: WaMessage;
  conversationId: string;
  onRetry?: (text: string) => void;
  retrying?: boolean;
  onReply?: (message: WaMessage) => void;
  /** Resolved text/label of the message this one replies to (contextWamid). */
  quotedText?: string;
}) {
  const outbound = message.direction === 'OUTBOUND';
  const inbound = message.direction === 'INBOUND';
  const reactions = parseReactions(message.reactions);
  const canRetry = outbound && message.status === 'FAILED' && !!message.text && !!onRetry;
  // Reply is offered on any real (acked) message that has a wamid to quote.
  const canReply = !!onReply && !!message.wamid;
  return (
    <div className={cn('group flex', outbound ? 'justify-end' : 'justify-start')}>
      <div className="flex max-w-[75%] flex-col items-end">
        <div className="flex items-end gap-1">
          {/* Reply affordance on the left of outbound bubbles */}
          {outbound && canReply && (
            <button
              type="button"
              onClick={() => onReply?.(message)}
              aria-label="Reply to message"
              title="Reply"
              className="mb-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
            >
              <Reply className="h-3.5 w-3.5" />
            </button>
          )}
          <div
            className={cn(
              'rounded-2xl px-3 py-2 text-sm shadow-sm',
              outbound
                ? 'rounded-br-sm bg-emerald-600 text-white'
                : 'self-start rounded-bl-sm bg-white text-[var(--text)] ring-1 ring-[var(--border)]',
            )}
          >
            {quotedText && (
              <div
                className={cn(
                  'mb-1 rounded border-l-2 px-2 py-1 text-[11px]',
                  outbound
                    ? 'border-white/60 bg-white/15 text-white/90'
                    : 'border-[var(--primary)] bg-[var(--bg-secondary)] text-[var(--text-muted)]',
                )}
              >
                <span className="line-clamp-2 break-words">{quotedText}</span>
              </div>
            )}
            {message.mediaId && <MediaChip message={message} />}
            {message.text && <p className="break-words whitespace-pre-wrap">{message.text}</p>}
            {message.errorTitle && (
              <p
                className={cn(
                  'mt-1 text-[11px]',
                  outbound ? 'text-red-100' : 'text-[var(--error)]',
                )}
              >
                {message.errorTitle}
              </p>
            )}
            <div
              className={cn(
                'mt-0.5 flex items-center justify-end gap-1 text-[10px]',
                outbound ? 'text-white/70' : 'text-[var(--text-muted)]',
              )}
            >
              {fmtTime(message.createdAt)}
              {outbound && <StatusTick status={message.status} />}
            </div>
          </div>
          {/* Reply + react affordances on the right of inbound bubbles */}
          {inbound && (
            <div className="mb-1 flex shrink-0 items-center gap-0.5">
              {canReply && (
                <button
                  type="button"
                  onClick={() => onReply?.(message)}
                  aria-label="Reply to message"
                  title="Reply"
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
                >
                  <Reply className="h-3.5 w-3.5" />
                </button>
              )}
              {message.wamid && (
                <div className="opacity-0 transition-opacity group-hover:opacity-100">
                  <ReactionPicker conversationId={conversationId} wamid={message.wamid} />
                </div>
              )}
            </div>
          )}
        </div>
        {reactions.length > 0 && (
          <div
            className={cn(
              '-mt-1 inline-flex items-center gap-0.5 rounded-full bg-white px-1.5 py-0.5 text-xs shadow-sm ring-1 ring-[var(--border)]',
              outbound ? 'self-end' : 'self-start',
            )}
          >
            {reactions.map((r, i) => (
              <span key={`${r.emoji}-${i}`}>{r.emoji}</span>
            ))}
          </div>
        )}
        {canRetry && (
          <button
            type="button"
            onClick={() => onRetry?.(message.text as string)}
            disabled={retrying}
            className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--error)] hover:underline disabled:opacity-60"
          >
            {retrying ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RotateCw className="h-3 w-3" />
            )}
            Tap to retry
          </button>
        )}
      </div>
    </div>
  );
}

function ConversationRow({
  conv,
  active,
  onClick,
  selected,
  onToggleSelect,
}: {
  conv: WaConversation;
  active: boolean;
  onClick: () => void;
  selected: boolean;
  onToggleSelect: (checked: boolean) => void;
}) {
  const archived = !!conv.archivedAt;
  return (
    <div
      className={cn(
        'flex w-full items-center gap-2 border-b border-[var(--border)] pr-3 transition-colors',
        active
          ? 'bg-primary-light'
          : selected
            ? 'bg-[var(--primary-light)]/50'
            : 'hover:bg-[var(--bg-secondary)]',
      )}
    >
      <label className="flex h-full cursor-pointer items-center self-stretch py-3 pl-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={(e) => onToggleSelect(e.target.checked)}
          aria-label={`Select conversation with ${displayName(conv.contact)}`}
          className="h-4 w-4 rounded border-[var(--border)] accent-emerald-600"
        />
      </label>
      <button
        type="button"
        onClick={onClick}
        className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left"
      >
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
          <MessageCircle className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <span className="truncate text-sm font-semibold text-[var(--text)]">
              {displayName(conv.contact)}
            </span>
            {conv.contact.userId && (
              <BadgeCheck
                className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]"
                aria-label="On-platform user"
                role="img"
              />
            )}
            {conv.contact.isBlocked && (
              <Ban
                className="h-3.5 w-3.5 shrink-0 text-[var(--error)]"
                aria-label="Blocked contact"
                role="img"
              />
            )}
            {archived && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--text-muted)]">
                <Archive className="h-2.5 w-2.5" aria-hidden="true" /> Archived
              </span>
            )}
          </div>
          <p className="truncate text-xs text-[var(--text-muted)]">
            {conv.lastMessagePreview || conv.contact.phone}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="text-[10px] text-[var(--text-muted)]">
            {fmtTime(conv.lastMessageAt)}
          </span>
          {conv.unreadCount > 0 && (
            <span
              className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-[10px] font-bold text-white"
              aria-label={`${conv.unreadCount} unread`}
            >
              {conv.unreadCount}
            </span>
          )}
        </div>
      </button>
    </div>
  );
}

export default function SuperAdminWhatsappInboxPage() {
  const qc = useQueryClient();
  const { socket, emit } = useSocket();
  const user = useAuthStore((s) => s.user);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  // Debounced search value: the input stays bound to `search` (immediate) while
  // the React Query key/queryFn use `debouncedSearch` so we don't fire a DB
  // query per keystroke. setState happens inside the timeout callback (not
  // synchronously in the effect body), so this respects the react-compiler rules.
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(id);
  }, [search]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<AssigneeFilter>('all');
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all');
  const [searchMessages, setSearchMessages] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [draft, setDraft] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  // Message the composer text-send will quote (contextWamid).
  const [replyTo, setReplyTo] = useState<WaMessage | null>(null);
  // Selected conversation ids for bulk actions.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [mediaGalleryOpen, setMediaGalleryOpen] = useState(false);
  // Mobile single-pane navigation: which pane is visible below `lg`.
  const [mobilePane, setMobilePane] = useState<'list' | 'thread' | 'details'>('list');
  const [olderMessages, setOlderMessages] = useState<WaMessage[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);
  // Optimistic (not-yet-acked) outbound bubbles for the open conversation.
  const [pendingMessages, setPendingMessages] = useState<WaMessage[]>([]);
  // Extra conversation-list pages appended below the first page.
  const [extraConvPages, setExtraConvPages] = useState<WaConversation[]>([]);
  const [convPage, setConvPage] = useState(1);
  const [convHasMore, setConvHasMore] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [compose, setCompose] = useState<null | { mode: 'new' | 'reply'; conversationId?: string }>(
    null,
  );
  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Request browser-notification permission once on mount (best effort).
  useEffect(() => {
    ensureNotificationPermission();
  }, []);

  // "Assigned to me" maps to the current user's id; All / Unassigned send no param.
  const assignedToParam = assigneeFilter === 'me' ? (user?.id ?? undefined) : undefined;
  const onPlatformParam =
    platformFilter === 'on' ? true : platformFilter === 'off' ? false : undefined;
  const statusParam = statusFilter === 'all' ? undefined : statusFilter;

  const convQuery = useQuery({
    queryKey: [
      'wa-conversations',
      {
        q: debouncedSearch,
        unreadOnly,
        status: statusParam,
        assignedTo: assignedToParam,
        onPlatform: onPlatformParam,
        searchMessages,
        includeArchived,
      },
    ],
    queryFn: () =>
      svc.listConversations({
        q: debouncedSearch,
        unread: unreadOnly,
        status: statusParam,
        assignedTo: assignedToParam,
        onPlatform: onPlatformParam,
        searchMessages,
        includeArchived,
        page: 1,
        limit: 50,
      }),
    refetchInterval: 60_000,
  });
  const firstPage = convQuery.data?.data;
  // Reset the appended-pages buffer whenever the first page (i.e. the active
  // filter/search) changes. Render-time adjustment to avoid an effect cascade.
  const [convPageKey, setConvPageKey] = useState<string | undefined>(undefined);
  const firstPageKey = convQuery.dataUpdatedAt
    ? `${debouncedSearch}|${unreadOnly}|${statusParam}|${assignedToParam}|${onPlatformParam}|${searchMessages}|${includeArchived}`
    : undefined;
  if (firstPageKey !== convPageKey) {
    setConvPageKey(firstPageKey);
    setExtraConvPages([]);
    setConvPage(1);
    setConvHasMore(!!firstPage?.hasMore);
  }
  // Merge first page + appended pages; dedupe by id (a refetch of page 1 can
  // overlap rows that also live in a loaded later page).
  const allConversations = useMemo(() => {
    const seen = new Set<string>();
    const merged: WaConversation[] = [];
    for (const c of [...(firstPage?.items ?? []), ...extraConvPages]) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      merged.push(c);
    }
    return merged;
  }, [firstPage, extraConvPages]);
  // "Unassigned" has no backend param — filter client-side.
  const conversations =
    assigneeFilter === 'unassigned'
      ? allConversations.filter((c) => !c.assignedTo)
      : allConversations;

  // Load the next conversation-list page and append it.
  const loadMoreConvMut = useMutation({
    mutationFn: () => {
      const next = convPage + 1;
      return svc.listConversations({
        q: debouncedSearch,
        unread: unreadOnly,
        status: statusParam,
        assignedTo: assignedToParam,
        onPlatform: onPlatformParam,
        searchMessages,
        includeArchived,
        page: next,
        limit: 50,
      });
    },
    onSuccess: (res) => {
      const page = res.data;
      setExtraConvPages((prev) => [...prev, ...(page?.items ?? [])]);
      setConvPage((p) => p + 1);
      setConvHasMore(!!page?.hasMore);
    },
    onError: (e) =>
      showToast.error((e as unknown as ApiError).message || 'Failed to load more conversations'),
  });

  const detailQuery = useQuery({
    queryKey: ['wa-conversation', selectedId],
    queryFn: () => svc.getConversation(selectedId as string),
    enabled: !!selectedId,
  });
  const selected: WaConversation | null =
    detailQuery.data?.data ?? conversations.find((c) => c.id === selectedId) ?? null;

  const msgQuery = useQuery({
    queryKey: ['wa-messages', selectedId],
    queryFn: () => svc.getMessages(selectedId as string),
    enabled: !!selectedId,
  });
  // Merge older (prepended) + current page + optimistic pending bubbles;
  // dedupe by id; keep newest-at-bottom order. Pending bubbles whose text now
  // appears in a real server outbound message are dropped (reconciliation).
  const messages = useMemo(() => {
    const current = msgQuery.data?.data?.items ?? [];
    const seen = new Set<string>();
    const merged: WaMessage[] = [];
    for (const m of [...olderMessages, ...current]) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      merged.push(m);
    }
    // Drop optimistic bubbles already reflected by a real outbound server
    // message (same text), keeping the rest pinned to the bottom.
    const realOutboundTexts = new Set(
      merged.filter((m) => m.direction === 'OUTBOUND' && m.text).map((m) => m.text),
    );
    for (const p of pendingMessages) {
      if (p.status !== 'FAILED' && p.text && realOutboundTexts.has(p.text)) continue;
      merged.push(p);
    }
    return merged.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }, [msgQuery.data, olderMessages, pendingMessages]);

  // Lookup from a message's wamid → its preview text, for resolving quoted
  // (contextWamid) replies into a small inline preview.
  const wamidToText = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of messages) {
      if (m.wamid) map.set(m.wamid, m.text?.trim() || m.type.toLowerCase());
    }
    return map;
  }, [messages]);

  // Short preview text for the message currently being replied to.
  const replyPreview = replyTo ? replyTo.text?.trim() || replyTo.type.toLowerCase() : '';

  // Reset the "load older" buffer when switching conversations. React's
  // recommended render-time state adjustment (not an effect) to avoid the
  // cascading-render lint and an extra paint.
  const [prevSelectedId, setPrevSelectedId] = useState(selectedId);
  if (selectedId !== prevSelectedId) {
    setPrevSelectedId(selectedId);
    setOlderMessages([]);
    setHasMoreOlder(true);
    setEmojiOpen(false);
    setPendingMessages([]);
    setDetailsOpen(false);
    setReplyTo(null);
    setMediaGalleryOpen(false);
    // On mobile, selecting a conversation moves into the thread pane.
    setMobilePane(selectedId ? 'thread' : 'list');
  }

  // Real-time: refresh on inbound/outbound messages + status changes + conversation updates.
  useEffect(() => {
    if (!socket) return;
    const onMessage = (data: { conversationId: string; message?: WaMessage }) => {
      qc.invalidateQueries({ queryKey: ['wa-conversations'] });
      if (data.conversationId === selectedId) {
        qc.invalidateQueries({ queryKey: ['wa-messages', selectedId] });
      } else if (data.message?.direction === 'INBOUND') {
        // New inbound message in a conversation that isn't open → notify
        // (short beep + best-effort browser Notification).
        const body =
          data.message.text?.trim() ||
          (data.message.type ? `New ${data.message.type.toLowerCase()} message` : 'New message');
        notifyInbound('New WhatsApp message', body);
      }
    };
    const onStatus = (data: { conversationId: string }) => {
      if (data.conversationId === selectedId) {
        qc.invalidateQueries({ queryKey: ['wa-messages', selectedId] });
      }
    };
    // Conversation-level updates: unread counts, assignment, status changes.
    const onConversation = (data: { conversationId: string }) => {
      qc.invalidateQueries({ queryKey: ['wa-conversations'] });
      if (data.conversationId === selectedId) {
        qc.invalidateQueries({ queryKey: ['wa-conversation', selectedId] });
      }
    };
    socket.on('wa:message', onMessage);
    socket.on('wa:status', onStatus);
    socket.on('wa:conversation', onConversation);
    return () => {
      socket.off('wa:message', onMessage);
      socket.off('wa:status', onStatus);
      socket.off('wa:conversation', onConversation);
    };
  }, [socket, selectedId, qc]);

  // On select: join the thread room + mark read.
  useEffect(() => {
    if (!selectedId) return;
    emit('wa:open', selectedId);
    svc
      .markRead(selectedId)
      .then(() => qc.invalidateQueries({ queryKey: ['wa-conversations'] }))
      .catch(() => {});
    return () => emit('wa:close', selectedId);
  }, [selectedId, emit, qc]);

  // Auto-scroll to the newest message on conversation change or new bottom message.
  // Keyed off the last message id (not length) so prepending older messages
  // does not yank the viewport back to the bottom.
  const lastMessageId = messages[messages.length - 1]?.id;
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lastMessageId, selectedId]);

  // Optimistic text send: insert a temporary QUEUED bubble immediately, then
  // reconcile (drop it; the real server message arrives via refetch) on
  // success, or flip it to FAILED on error so it can be retried in-place.
  const sendMut = useMutation({
    mutationFn: (vars: { text: string; optimisticId: string; contextWamid?: string }) =>
      svc.sendMessage(selectedId as string, vars.text, vars.contextWamid),
    onMutate: (vars) => {
      if (!selected) return;
      const optimistic = makeOptimisticMessage(selected.id, selected.contactId, vars.text);
      optimistic.id = vars.optimisticId;
      optimistic.contextWamid = vars.contextWamid ?? null;
      setPendingMessages((prev) => [...prev, optimistic]);
    },
    onSuccess: (_res, vars) => {
      setDraft('');
      setReplyTo(null);
      // Reconcile: drop the optimistic bubble; the canonical server message
      // comes in via the messages refetch below.
      setPendingMessages((prev) => prev.filter((m) => m.id !== vars.optimisticId));
      qc.invalidateQueries({ queryKey: ['wa-messages', selectedId] });
      qc.invalidateQueries({ queryKey: ['wa-conversations'] });
    },
    onError: (e, vars) => {
      // Rollback to a FAILED bubble (keeps the text for one-tap retry).
      setPendingMessages((prev) =>
        prev.map((m) =>
          m.id === vars.optimisticId
            ? { ...m, status: 'FAILED', errorTitle: (e as unknown as ApiError).message || null }
            : m,
        ),
      );
      showToast.error((e as unknown as ApiError).message || 'Failed to send message');
    },
  });

  // Submit the composer draft as an optimistic send (quoting replyTo if set).
  const submitDraft = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    sendMut.mutate({
      text: trimmed,
      optimisticId: makeOptimisticMessage('', '', trimmed).id,
      contextWamid: replyTo?.wamid ?? undefined,
    });
  };

  // Re-send a FAILED message: remove the failed bubble, fire a fresh send.
  const retrySend = (text: string, failedId?: string) => {
    if (failedId) setPendingMessages((prev) => prev.filter((m) => m.id !== failedId));
    sendMut.mutate({ text, optimisticId: makeOptimisticMessage('', '', text).id });
  };

  const workflowMut = useMutation({
    mutationFn: (vars: { type: 'assign' } | { type: 'status'; status: 'OPEN' | 'RESOLVED' }) => {
      if (vars.type === 'assign') return svc.assign(selectedId as string, user?.id ?? null);
      return svc.setStatus(selectedId as string, vars.status);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['wa-conversation', selectedId] });
      qc.invalidateQueries({ queryKey: ['wa-conversations'] });
    },
    onError: (e) => showToast.error((e as unknown as ApiError).message || 'Action failed'),
  });

  // Load older messages: fetch before the oldest currently-loaded createdAt, prepend + dedupe.
  const loadOlderMut = useMutation({
    mutationFn: () => {
      const oldest = messages[0]?.createdAt;
      return svc.getMessages(selectedId as string, oldest);
    },
    onSuccess: (res) => {
      const older = res.data?.items ?? [];
      if (older.length === 0) {
        setHasMoreOlder(false);
        return;
      }
      setOlderMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const next = [...prev];
        for (const m of older) {
          if (!seen.has(m.id)) {
            seen.add(m.id);
            next.push(m);
          }
        }
        return next;
      });
    },
    onError: (e) =>
      showToast.error((e as unknown as ApiError).message || 'Failed to load older messages'),
  });

  const sendMediaMut = useMutation({
    mutationFn: (file: File) => svc.sendMedia(selectedId as string, file),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['wa-messages', selectedId] });
      qc.invalidateQueries({ queryKey: ['wa-conversations'] });
    },
    onError: (e) => showToast.error((e as unknown as ApiError).message || 'Failed to send media'),
  });

  // Archive / unarchive the open conversation.
  const archiveMut = useMutation({
    mutationFn: (archived: boolean) => svc.archiveConversation(selectedId as string, archived),
    onSuccess: (_res, archived) => {
      showToast.success(archived ? 'Conversation archived' : 'Conversation restored');
      qc.invalidateQueries({ queryKey: ['wa-conversation', selectedId] });
      qc.invalidateQueries({ queryKey: ['wa-conversations'] });
    },
    onError: (e) => showToast.error((e as unknown as ApiError).message || 'Failed to archive'),
  });

  // Request a CSAT rating from the contact (only while the 24h window is open).
  const csatMut = useMutation({
    mutationFn: () => svc.requestCsat(selectedId as string),
    onSuccess: () => {
      showToast.success('Rating request sent');
      qc.invalidateQueries({ queryKey: ['wa-conversation', selectedId] });
    },
    onError: (e) =>
      showToast.error((e as unknown as ApiError).message || 'Failed to request rating'),
  });

  // Export the current conversation transcript as CSV.
  const transcriptMut = useMutation({
    mutationFn: () => svc.exportTranscript(selectedId as string),
    onError: (e) => showToast.error((e as unknown as ApiError).message || 'Failed to export'),
  });

  // Bulk archive / resolve selected conversations (loop the per-conv mutations).
  const bulkMut = useMutation({
    mutationFn: async (action: 'archive' | 'resolve') => {
      const ids = [...selectedIds];
      for (const id of ids) {
        if (action === 'archive') await svc.archiveConversation(id, true);
        else await svc.setStatus(id, 'RESOLVED');
      }
    },
    onSuccess: (_res, action) => {
      showToast.success(action === 'archive' ? 'Conversations archived' : 'Conversations resolved');
      setSelectedIds(new Set());
      qc.invalidateQueries({ queryKey: ['wa-conversations'] });
    },
    onError: (e) => showToast.error((e as unknown as ApiError).message || 'Bulk action failed'),
  });

  const toggleSelect = (id: string, checked: boolean) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  const canReply = selected
    ? windowOpen(selected.windowExpiresAt) && !selected.contact.isBlocked
    : false;
  const [nowTs, setNowTs] = useState(0);
  useEffect(() => {
    const tick = () => setNowTs(Date.now());
    const id = window.setTimeout(tick, 0);
    const iv = window.setInterval(tick, 60_000);
    return () => {
      window.clearTimeout(id);
      window.clearInterval(iv);
    };
  }, []);
  const selectedSnoozed =
    !!selected?.snoozedUntil && new Date(selected.snoozedUntil).getTime() > nowTs;

  return (
    <DashboardLayout requiredRole={['SUPER_ADMIN']}>
      <div className="flex h-[calc(100vh-9rem)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
        {/* Conversation list — full width on mobile; hidden once a pane other
            than "list" is active below lg. */}
        <aside
          className={cn(
            'flex w-full shrink-0 flex-col border-r border-[var(--border)] lg:max-w-xs',
            mobilePane === 'list' ? 'flex' : 'hidden lg:flex',
          )}
        >
          <div className="border-b border-[var(--border)] p-3">
            <div className="mb-2 flex items-center justify-between">
              <h1 className="flex items-center gap-2 text-sm font-bold text-[var(--text)]">
                <MessageCircle className="h-4 w-4 text-emerald-600" /> WhatsApp Inbox
              </h1>
              <button
                type="button"
                onClick={() => setCompose({ mode: 'new' })}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-700"
              >
                <Plus className="h-3.5 w-3.5" /> New
              </button>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  searchMessages ? 'Search messages, names, numbers…' : 'Search name or number…'
                }
                className="pl-9"
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setUnreadOnly((v) => !v)}
                aria-pressed={unreadOnly}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  unreadOnly
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]',
                )}
              >
                Unread only
              </button>
              <button
                type="button"
                onClick={() => setSearchMessages((v) => !v)}
                aria-pressed={searchMessages}
                title="Also match message text when searching"
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  searchMessages
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]',
                )}
              >
                Search messages
              </button>
              <button
                type="button"
                onClick={() => setIncludeArchived((v) => !v)}
                aria-pressed={includeArchived}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  includeArchived
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]',
                )}
              >
                Include archived
              </button>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              <Select
                size="sm"
                clearable={false}
                value={statusFilter}
                onChange={(v) => setStatusFilter(v as StatusFilter)}
                options={[
                  { value: 'all', label: 'All status' },
                  { value: 'OPEN', label: 'Open' },
                  { value: 'PENDING', label: 'Pending' },
                  { value: 'RESOLVED', label: 'Resolved' },
                ]}
              />
              <Select
                size="sm"
                clearable={false}
                value={assigneeFilter}
                onChange={(v) => setAssigneeFilter(v as AssigneeFilter)}
                options={[
                  { value: 'all', label: 'Anyone' },
                  { value: 'me', label: 'Assigned to me' },
                  { value: 'unassigned', label: 'Unassigned' },
                ]}
              />
              <Select
                size="sm"
                clearable={false}
                value={platformFilter}
                onChange={(v) => setPlatformFilter(v as PlatformFilter)}
                options={[
                  { value: 'all', label: 'All users' },
                  { value: 'on', label: 'On-platform' },
                  { value: 'off', label: 'Off-platform' },
                ]}
              />
            </div>
          </div>
          <BulkActionBar
            count={selectedIds.size}
            busy={bulkMut.isPending}
            onArchive={() => bulkMut.mutate('archive')}
            onResolve={() => bulkMut.mutate('resolve')}
            onClear={() => setSelectedIds(new Set())}
          />
          <div className="flex-1 overflow-y-auto">
            {convQuery.isLoading && (
              <p className="p-4 text-center text-sm text-[var(--text-muted)]">Loading…</p>
            )}
            {convQuery.isError && (
              <div className="p-4 text-center">
                <p className="text-sm text-[var(--error)]">Could not load conversations.</p>
                <button
                  type="button"
                  onClick={() => convQuery.refetch()}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                >
                  <RotateCw className="h-3.5 w-3.5" /> Retry
                </button>
              </div>
            )}
            {!convQuery.isLoading && !convQuery.isError && conversations.length === 0 && (
              <p className="p-6 text-center text-sm text-[var(--text-muted)]">
                No conversations yet. They appear here when someone messages your WhatsApp number.
              </p>
            )}
            {conversations.map((c) => (
              <ConversationRow
                key={c.id}
                conv={c}
                active={c.id === selectedId}
                onClick={() => setSelectedId(c.id)}
                selected={selectedIds.has(c.id)}
                onToggleSelect={(checked) => toggleSelect(c.id, checked)}
              />
            ))}
            {convHasMore && assigneeFilter !== 'unassigned' && (
              <div className="p-3">
                <button
                  type="button"
                  onClick={() => loadMoreConvMut.mutate()}
                  disabled={loadMoreConvMut.isPending}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] disabled:opacity-60"
                >
                  {loadMoreConvMut.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                  Load more
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Thread — full width on mobile; hidden when not the active pane below lg. */}
        <section
          className={cn(
            'min-w-0 flex-1 flex-col bg-[var(--bg-secondary)]/40',
            mobilePane === 'thread' ? 'flex' : 'hidden lg:flex',
          )}
        >
          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center text-[var(--text-muted)]">
              <MessageCircle className="mb-3 h-12 w-12 opacity-30" />
              <p className="text-sm">Select a conversation to start chatting.</p>
            </div>
          ) : (
            <>
              {/* Header */}
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg)] px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  {/* Mobile back-to-list */}
                  <button
                    type="button"
                    onClick={() => setMobilePane('list')}
                    aria-label="Back to conversations"
                    className="shrink-0 rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] lg:hidden"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-semibold text-[var(--text)]">
                        {displayName(selected.contact)}
                      </span>
                      {selected.contact.userId && (
                        <BadgeCheck
                          className="h-4 w-4 text-[var(--primary)]"
                          aria-label="On-platform user"
                          role="img"
                        />
                      )}
                      {selectedSnoozed && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
                          title={`Snoozed until ${fmtTime(selected.snoozedUntil)}`}
                        >
                          <Clock className="h-3 w-3" /> Snoozed
                        </span>
                      )}
                      {typeof selected.csatScore === 'number' && (
                        <span
                          className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                          aria-label={`Customer rating ${selected.csatScore} out of 5`}
                          title={`Customer satisfaction: ${selected.csatScore}/5`}
                        >
                          <Star
                            className="h-3 w-3 fill-amber-500 text-amber-500"
                            aria-hidden="true"
                          />
                          {selected.csatScore}/5
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      {selected.contact.phone}
                      {selected.contact.userId ? ' · on-platform' : ' · off-platform'}
                      {selected.contact.optInStatus === 'OPTED_OUT' && ' · opted out'}
                    </p>
                    {selected.labels?.length > 0 && (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <TagIcon className="h-3 w-3 text-[var(--text-muted)]" />
                        {selected.labels.map((label) => (
                          <span
                            key={label}
                            className="text-primary inline-flex items-center rounded-full bg-[var(--primary-light)] px-2 py-0.5 text-[10px] font-medium"
                          >
                            {label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {/* Request rating — only meaningful while the 24h window is open */}
                  {canReply && typeof selected.csatScore !== 'number' && (
                    <button
                      type="button"
                      onClick={() => csatMut.mutate()}
                      disabled={csatMut.isPending}
                      title="Ask the customer to rate this conversation"
                      className="hidden items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] disabled:opacity-60 sm:inline-flex"
                    >
                      <Star className="h-3.5 w-3.5" /> Request rating
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => transcriptMut.mutate()}
                    disabled={transcriptMut.isPending}
                    title="Export transcript (CSV)"
                    aria-label="Export transcript"
                    className="rounded-md border border-[var(--border)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] disabled:opacity-60"
                  >
                    {transcriptMut.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => archiveMut.mutate(!selected.archivedAt)}
                    disabled={archiveMut.isPending}
                    title={selected.archivedAt ? 'Unarchive' : 'Archive'}
                    aria-label={
                      selected.archivedAt ? 'Unarchive conversation' : 'Archive conversation'
                    }
                    className="rounded-md border border-[var(--border)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] disabled:opacity-60"
                  >
                    {selected.archivedAt ? (
                      <ArchiveRestore className="h-4 w-4" />
                    ) : (
                      <Archive className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => workflowMut.mutate({ type: 'assign' })}
                    className="hidden rounded-md border border-[var(--border)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] sm:block"
                  >
                    Assign to me
                  </button>
                  {selected.status === 'RESOLVED' ? (
                    <button
                      type="button"
                      onClick={() => workflowMut.mutate({ type: 'status', status: 'OPEN' })}
                      className="rounded-md border border-[var(--border)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                    >
                      Reopen
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => workflowMut.mutate({ type: 'status', status: 'RESOLVED' })}
                      className="rounded-md bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                    >
                      Resolve
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setDetailsOpen((v) => !v);
                      setMobilePane((p) => (p === 'details' ? 'thread' : 'details'));
                    }}
                    title="Conversation details"
                    aria-pressed={detailsOpen}
                    className={cn(
                      'rounded-md border px-2 py-1 text-xs',
                      detailsOpen
                        ? 'text-primary border-[var(--primary)] bg-[var(--primary-light)]'
                        : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                    )}
                  >
                    <PanelRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Messages */}
              <div className="flex-1 space-y-2 overflow-y-auto p-4">
                {msgQuery.isLoading && !msgQuery.isError && (
                  <p className="text-center text-sm text-[var(--text-muted)]">Loading messages…</p>
                )}
                {msgQuery.isError && (
                  <div className="flex flex-col items-center gap-2 py-6 text-center">
                    <AlertCircle className="h-6 w-6 text-[var(--error)]" />
                    <p className="text-sm text-[var(--error)]">Couldn’t load this conversation.</p>
                    <button
                      type="button"
                      onClick={() => msgQuery.refetch()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                    >
                      <RotateCw className="h-3.5 w-3.5" /> Retry
                    </button>
                  </div>
                )}
                {!msgQuery.isLoading &&
                  !msgQuery.isError &&
                  messages.length > 0 &&
                  hasMoreOlder && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => loadOlderMut.mutate()}
                        disabled={loadOlderMut.isPending}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)] shadow-sm ring-1 ring-[var(--border)] hover:bg-[var(--bg-secondary)] disabled:opacity-60"
                      >
                        {loadOlderMut.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ChevronUp className="h-3.5 w-3.5" />
                        )}
                        Load older messages
                      </button>
                    </div>
                  )}
                {messages.map((m, i) => {
                  const showDay =
                    i === 0 || dayKey(messages[i - 1].createdAt) !== dayKey(m.createdAt);
                  return (
                    <div key={m.id} className="space-y-2">
                      {showDay && <DaySeparator label={dayLabel(m.createdAt)} />}
                      <MessageBubble
                        message={m}
                        conversationId={selected.id}
                        retrying={sendMut.isPending}
                        onRetry={(text) => retrySend(text, isOptimisticId(m.id) ? m.id : undefined)}
                        onReply={(msg) => setReplyTo(msg)}
                        quotedText={m.contextWamid ? wamidToText.get(m.contextWamid) : undefined}
                      />
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>

              {/* Composer */}
              <div className="relative border-t border-[var(--border)] bg-[var(--bg)] p-3">
                {/* Quoted-reply preview */}
                {replyTo && canReply && (
                  <div className="mb-2 flex items-start gap-2 rounded-lg border-l-2 border-[var(--primary)] bg-[var(--bg-secondary)] px-3 py-1.5">
                    <Reply className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    <div className="min-w-0 flex-1">
                      <p className="text-primary text-[10px] font-semibold">
                        Replying to{' '}
                        {replyTo.direction === 'OUTBOUND'
                          ? 'your message'
                          : displayName(selected.contact)}
                      </p>
                      <p className="truncate text-[11px] text-[var(--text-muted)]">
                        {replyPreview}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      aria-label="Cancel reply"
                      className="shrink-0 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                {canReply ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitDraft(draft);
                    }}
                    className="flex items-end gap-2"
                  >
                    <InboxComposerTools
                      conversationId={selected.id}
                      onInsert={(t) => setDraft((d) => (d ? `${d}\n${t}` : t))}
                      onSent={() => {
                        qc.invalidateQueries({ queryKey: ['wa-messages', selected.id] });
                        qc.invalidateQueries({ queryKey: ['wa-conversations'] });
                      }}
                    />
                    {/* Emoji picker */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setEmojiOpen((v) => !v)}
                        title="Emoji"
                        className="flex h-10 items-center rounded-lg px-2 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
                      >
                        <Smile className="h-5 w-5" />
                      </button>
                      {emojiOpen && (
                        <div className="absolute bottom-12 left-0 z-20 grid w-44 grid-cols-8 gap-1 rounded-lg border border-[var(--border)] bg-white p-2 shadow-lg">
                          {EMOJIS.map((e) => (
                            <button
                              key={e}
                              type="button"
                              onClick={() => {
                                setDraft((d) => d + e);
                                setEmojiOpen(false);
                              }}
                              className="rounded text-lg hover:bg-[var(--bg-secondary)]"
                            >
                              {e}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {/* Media attach */}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={sendMediaMut.isPending}
                      title="Attach media"
                      className="flex h-10 items-center rounded-lg px-2 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] disabled:opacity-60"
                    >
                      {sendMediaMut.isPending ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        <Paperclip className="h-5 w-5" />
                      )}
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) sendMediaMut.mutate(file);
                        e.target.value = '';
                      }}
                    />
                    {/* Schedule (send later) */}
                    <button
                      type="button"
                      onClick={() => setScheduleOpen(true)}
                      title="Schedule message"
                      aria-label="Schedule message"
                      className="flex h-10 items-center rounded-lg px-2 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
                    >
                      <CalendarClock className="h-5 w-5" />
                    </button>
                    <textarea
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          submitDraft(draft);
                        }
                      }}
                      rows={1}
                      placeholder="Type a message…"
                      className="max-h-32 min-h-[40px] flex-1 resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]"
                    />
                    <Button
                      type="submit"
                      isLoading={sendMut.isPending}
                      leftIcon={<Send className="h-4 w-4" />}
                    >
                      Send
                    </Button>
                  </form>
                ) : selected.contact.isBlocked ? (
                  <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                    This contact is blocked — you cannot message them.
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
                    <span>
                      The 24-hour reply window is closed. Send an approved template to re-engage.
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setScheduleOpen(true)}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-400 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
                      >
                        <CalendarClock className="h-3.5 w-3.5" /> Schedule
                      </button>
                      <button
                        type="button"
                        onClick={() => setCompose({ mode: 'reply', conversationId: selected.id })}
                        className="rounded-md bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-700"
                      >
                        Send template
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        {/* Conversation details (assign / labels / snooze / scheduled / media /
            platform 360 / notes). Full width on mobile (details pane). */}
        {selected && (
          <ThreadDetailsPanel
            conversation={selected}
            open={detailsOpen}
            onClose={() => {
              setDetailsOpen(false);
              setMobilePane('thread');
            }}
            onOpenMedia={() => setMediaGalleryOpen(true)}
            className={cn('w-full lg:w-72', mobilePane === 'details' ? 'flex' : 'hidden lg:flex')}
          />
        )}
      </div>

      {compose && (
        <TemplateComposeModal
          mode={compose.mode}
          conversationId={compose.conversationId}
          onClose={() => setCompose(null)}
          onSent={(id) => {
            if (id) setSelectedId(id);
          }}
        />
      )}

      {scheduleOpen && selected && (
        <ScheduleMessageModal
          conversationId={selected.id}
          initialText={draft.trim() || undefined}
          onClose={() => setScheduleOpen(false)}
        />
      )}

      {mediaGalleryOpen && selected && (
        <MediaGalleryModal messages={messages} onClose={() => setMediaGalleryOpen(false)} />
      )}
    </DashboardLayout>
  );
}
