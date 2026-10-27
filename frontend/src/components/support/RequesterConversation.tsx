'use client';

/**
 * A ticket's conversation as the requester sees it: their messages on the
 * right, the team's on the left, status changes in between. Used by the
 * candidate and employer ticket pages and the guest ticket page.
 */

import { Bot, Mail } from 'lucide-react';
import { cn, formatRelativeDate } from '@/lib/utils';
import MessageBody from './MessageBody';
import TicketAttachmentList from './TicketAttachmentList';
import type { TicketMessage } from '@/types/ticket';

export default function RequesterConversation({
  messages,
  loadAttachment,
}: {
  messages: TicketMessage[];
  loadAttachment: (attachmentId: string, thumb: boolean) => Promise<Blob>;
}) {
  if (messages.length === 0) {
    return <p className="py-8 text-center text-sm text-[var(--text-muted)]">No messages yet.</p>;
  }
  return (
    <div className="space-y-3">
      {messages.map((m) => {
        if (m.senderType === 'SYSTEM') {
          return (
            <div key={m.id} className="flex justify-center">
              <div className="rounded-full bg-[var(--bg-secondary)] px-4 py-1.5 text-center text-xs text-[var(--text-muted)]">
                <MessageBody html={m.body} className="[&_p]:my-0" />
              </div>
            </div>
          );
        }
        const mine = m.senderType === 'USER' || m.senderType === 'GUEST';
        return (
          <div key={m.id} className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
            <div className="max-w-[85%] space-y-1 sm:max-w-[75%]">
              <div
                className={cn(
                  'flex items-center gap-2 text-xs',
                  mine ? 'justify-end' : 'justify-start',
                )}
              >
                <span className="font-medium text-[var(--text-secondary)]">
                  {mine ? 'You' : m.isAutoReply ? 'Hire Adda Support' : m.senderName}
                </span>
                {m.isAutoReply && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-secondary)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                    <Bot className="h-3 w-3" /> Automatic reply
                  </span>
                )}
                {m.channel === 'EMAIL' && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                    <Mail className="h-3 w-3" /> by email
                  </span>
                )}
              </div>
              <div
                className={cn(
                  'rounded-2xl px-4 py-3 text-sm',
                  mine
                    ? 'bg-primary rounded-tr-sm text-white'
                    : 'rounded-tl-sm border border-[var(--border)] bg-white text-[var(--text)]',
                )}
              >
                {m.subject && !mine && (
                  <p className="mb-1 text-xs font-semibold opacity-80">{m.subject}</p>
                )}
                <MessageBody html={m.body} invert={mine} />
                <TicketAttachmentList
                  attachments={m.attachments}
                  load={loadAttachment}
                  tone={mine ? 'dark' : 'light'}
                />
              </div>
              <p
                className={cn(
                  'text-[11px] text-[var(--text-muted)]',
                  mine ? 'text-right' : 'text-left',
                )}
              >
                {formatRelativeDate(m.createdAt)}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
