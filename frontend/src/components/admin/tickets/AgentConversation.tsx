'use client';

/**
 * A ticket's conversation for staff: the requester on the left, the team
 * on the right, internal notes in amber, automatic replies and emailed
 * replies marked, attachments under each message.
 */

import { Bot, Lock, Mail, Phone } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import MessageBody from '@/components/support/MessageBody';
import TicketAttachmentList from '@/components/support/TicketAttachmentList';
import { cn, formatDate, formatRelativeDate } from '@/lib/utils';
import type { TicketMessage } from '@/types/ticket';
import Tooltip from '@/components/ui/Tooltip';

export default function AgentConversation({
  messages,
  loadAttachment,
}: {
  messages: TicketMessage[];
  loadAttachment: (attachmentId: string, thumb: boolean) => Promise<Blob>;
}) {
  if (messages.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-[var(--text-muted)]">
        No messages yet. Send the first reply below.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {messages.map((msg) => {
        if (msg.senderType === 'SYSTEM') {
          return (
            <div key={msg.id} className="flex justify-center py-1">
              <Tooltip
                content={formatDate(msg.createdAt, 'MMM dd, yyyy HH:mm')}
                className="max-w-[90%]"
              >
                <div
                  className={cn(
                    'rounded-full px-4 py-1.5 text-center text-xs',
                    msg.isInternal
                      ? 'bg-amber-50 text-amber-800'
                      : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]',
                  )}
                >
                  <MessageBody html={msg.body} className="[&_p]:my-0" />
                </div>
              </Tooltip>
            </div>
          );
        }

        if (msg.isInternal) {
          return (
            <div key={msg.id} className="flex justify-end py-1">
              <div className="max-w-[80%] space-y-1">
                <div className="flex items-center justify-end gap-2">
                  <Badge variant="warning" size="sm">
                    Internal
                  </Badge>
                  <span className="text-xs text-[var(--text-muted)]">{msg.senderName}</span>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-[var(--text)]">
                  <div className="flex items-start gap-2">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <div className="min-w-0 flex-1">
                      <MessageBody html={msg.body} />
                      <TicketAttachmentList attachments={msg.attachments} load={loadAttachment} />
                    </div>
                  </div>
                </div>
                <p className="text-right text-xs text-[var(--text-muted)]">
                  {formatRelativeDate(msg.createdAt)}
                </p>
              </div>
            </div>
          );
        }

        const isStaff = msg.senderType === 'ADMIN';
        return (
          <div key={msg.id} className={cn('flex py-1', isStaff ? 'justify-end' : 'justify-start')}>
            <div className="max-w-[80%] space-y-1">
              <div
                className={cn(
                  'flex flex-wrap items-center gap-2',
                  isStaff ? 'justify-end' : 'justify-start',
                )}
              >
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {msg.senderName}
                </span>
                {msg.senderType === 'GUEST' && (
                  <Badge variant="neutral" size="sm">
                    Guest
                  </Badge>
                )}
                {msg.isAutoReply && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-secondary)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                    <Bot className="h-3 w-3" /> Auto-reply
                  </span>
                )}
                {msg.channel === 'EMAIL' && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                    <Mail className="h-3 w-3" /> by email
                  </span>
                )}
                {msg.channel === 'STAFF' && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                    <Phone className="h-3 w-3" /> logged by an agent
                  </span>
                )}
              </div>
              <div
                className={cn(
                  'rounded-lg px-4 py-3 text-sm',
                  isStaff
                    ? msg.isAutoReply
                      ? 'border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--text)]'
                      : 'bg-primary text-white'
                    : 'border border-[var(--border)] bg-white text-[var(--text)]',
                )}
              >
                {msg.subject && (
                  <p className="mb-2 text-xs font-semibold opacity-80">{msg.subject}</p>
                )}
                <MessageBody html={msg.body} invert={isStaff && !msg.isAutoReply} />
                <TicketAttachmentList
                  attachments={msg.attachments}
                  load={loadAttachment}
                  tone={isStaff && !msg.isAutoReply ? 'dark' : 'light'}
                />
              </div>
              <Tooltip content={formatDate(msg.createdAt, 'MMM dd, yyyy HH:mm')}>
                <p
                  className={cn(
                    'text-xs text-[var(--text-muted)]',
                    isStaff ? 'text-right' : 'text-left',
                  )}
                >
                  {formatRelativeDate(msg.createdAt)}
                </p>
              </Tooltip>
            </div>
          </div>
        );
      })}
    </div>
  );
}
