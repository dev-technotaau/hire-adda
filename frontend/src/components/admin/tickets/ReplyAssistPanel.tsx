'use client';

/**
 * Reply suggestions beside the composer, worked out without sending the
 * customer's words anywhere: canned replies ranked for this ticket, the
 * reply that resolved similar tickets, and matching help-centre answers.
 * "Insert" puts the text at the cursor; nothing is sent until the agent
 * sends it.
 */

import { useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  History,
  Lightbulb,
  MessageSquareText,
  type LucideIcon,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Spinner from '@/components/ui/Spinner';
import { searchFaqs } from '@/lib/faq-search';
import { richTextToPlain } from '@/lib/rich-text';
import { cn } from '@/lib/utils';
import type { FaqAudience } from '@/data/faqs';
import type { ReplyAssist, SupportTicket } from '@/types/ticket';

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );

const textToHtml = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

function Section({
  icon: Icon,
  title,
  children,
  defaultOpen = true,
}: {
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-t border-[var(--border)] pt-3 first:border-t-0 first:pt-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between text-left text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase"
      >
        <span className="flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5" />
          {title}
        </span>
        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="mt-2 space-y-2">{children}</div>}
    </div>
  );
}

export default function ReplyAssistPanel({
  ticket,
  assist,
  loading,
  onInsert,
}: {
  ticket: SupportTicket;
  assist: ReplyAssist | undefined;
  loading: boolean;
  onInsert: (html: string, macroId?: string) => void;
}) {
  const audience: FaqAudience | 'any' =
    ticket.audience === 'EMPLOYER'
      ? 'employer'
      : ticket.audience === 'CANDIDATE'
        ? 'candidate'
        : 'any';
  const lastRequester = [...(ticket.messages ?? [])]
    .reverse()
    .find((m) => (m.senderType === 'USER' || m.senderType === 'GUEST') && !m.isInternal);
  const faqs = useMemo(
    () =>
      searchFaqs(
        `${ticket.subject} ${ticket.description} ${richTextToPlain(lastRequester?.body)}`,
        {
          audience,
          limit: 3,
        },
      ),
    [ticket.subject, ticket.description, lastRequester?.body, audience],
  );

  const suggested = (assist?.suggestions ?? [])
    .map((s) => ({ s, m: assist?.macros.find((x) => x.id === s.id) }))
    .filter((x): x is { s: (typeof x)['s']; m: NonNullable<(typeof x)['m']> } => !!x.m);

  return (
    <Card>
      <div className="mb-3 flex items-center gap-2">
        <MessageSquareText className="text-primary h-4 w-4" />
        <h3 className="text-sm font-medium text-[var(--text)]">Reply suggestions</h3>
      </div>
      {loading ? (
        <div className="flex justify-center py-6">
          <Spinner size="sm" />
        </div>
      ) : (
        <div className="space-y-3">
          <Section icon={BookOpen} title="Canned replies for this ticket">
            {suggested.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Nothing stands out. Use the canned reply picker in the reply box.
              </p>
            ) : (
              suggested.map(({ s, m }) => (
                <div key={s.id} className="rounded-md border border-[var(--border)] p-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[var(--text)]">{m.title}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {s.reasons.join(' · ') || 'Good match'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInsert(m.html, m.id)}
                      className="text-primary shrink-0 text-xs font-medium hover:underline"
                    >
                      Insert
                    </button>
                  </div>
                </div>
              ))
            )}
          </Section>

          <Section
            icon={History}
            title="What resolved similar tickets"
            defaultOpen={(assist?.similar.length ?? 0) > 0}
          >
            {(assist?.similar ?? []).length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No close match among resolved tickets yet.
              </p>
            ) : (
              assist!.similar.map((x) => (
                <div key={x.ticketId} className="rounded-md border border-[var(--border)] p-2">
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate text-xs text-[var(--text-muted)]">
                      <span className="font-mono">{x.ticketNumber}</span> · {x.similarity}% similar
                      {x.satisfaction === 'SATISFIED' ? ' · rated satisfied' : ''}
                    </p>
                    <button
                      type="button"
                      onClick={() => onInsert(x.replyHtml)}
                      className="text-primary shrink-0 text-xs font-medium hover:underline"
                    >
                      Insert
                    </button>
                  </div>
                  <p className="mt-1 line-clamp-1 text-xs font-medium text-[var(--text)]">
                    {x.subject}
                  </p>
                  <p className="mt-1 line-clamp-3 text-xs text-[var(--text-secondary)]">
                    {x.replyExcerpt}
                  </p>
                </div>
              ))
            )}
          </Section>

          <Section icon={Lightbulb} title="Help centre answers" defaultOpen={faqs.length > 0}>
            {faqs.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No matching FAQ.</p>
            ) : (
              faqs.map((f) => (
                <div key={f.id} className="rounded-md border border-[var(--border)] p-2">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-medium text-[var(--text)]">{f.question}</p>
                    <button
                      type="button"
                      onClick={() => onInsert(textToHtml(f.answer))}
                      className="text-primary shrink-0 text-xs font-medium hover:underline"
                    >
                      Insert
                    </button>
                  </div>
                  <p className="mt-1 line-clamp-3 text-xs text-[var(--text-secondary)]">
                    {f.answer}
                  </p>
                </div>
              ))
            )}
          </Section>
        </div>
      )}
    </Card>
  );
}
