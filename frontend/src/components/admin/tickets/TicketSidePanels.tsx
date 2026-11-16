'use client';

/**
 * Side panels on the agent's ticket page: where it was sent from, triage
 * (priority, category, tags, subject), service levels, the survey and
 * review, and the less common actions (merge, spam, hiring enquiry).
 */

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import {
  Ban,
  Briefcase,
  ExternalLink,
  GitMerge,
  Globe,
  Laptop,
  MapPinned,
  MessageSquareQuote,
  ThumbsDown,
  ThumbsUp,
  Minus,
  Undo2,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { ticketService } from '@/services/ticket.service';
import { ROUTES } from '@/constants/routes';
import { SUPPORT_CATEGORIES, surfaceLabel } from '@/constants/support-categories';
import { cn, formatDate } from '@/lib/utils';
import { TICKET_PRIORITY_LABELS } from '@/types/ticket';
import type { SupportTicket, TicketCategory, TicketPriority } from '@/types/ticket';
import type { ApiError } from '@/types/api';
import { slaInfo, SLA_TONE_CLASS } from './sla';
import Tooltip from '@/components/ui/Tooltip';

const err = (fallback: string) => (e: unknown) =>
  showToast.error((e as unknown as ApiError)?.message || fallback);

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 text-xs">
      <span className="shrink-0 text-[var(--text-muted)]">{label}</span>
      <span className="min-w-0 text-right break-words text-[var(--text)]">{children}</span>
    </div>
  );
}

function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

/** Where the person was, and on what, when they wrote in. */
export function SourcePanel({ ticket }: { ticket: SupportTicket }) {
  const meta = ticket.clientMeta ?? {};
  const hasAny =
    ticket.sourceSurface || ticket.sourceUrl || meta.browser || ticket.source !== 'WEB';
  if (!hasAny) return null;
  return (
    <Card>
      <div className="mb-3 flex items-center gap-2">
        <MapPinned className="h-4 w-4 text-[var(--text-muted)]" />
        <h3 className="text-sm font-medium text-[var(--text-secondary)]">Where it came from</h3>
      </div>
      <div className="space-y-2">
        <Row label="Sent from">
          {ticket.source === 'EMAIL'
            ? 'Email'
            : ticket.source === 'STAFF'
              ? 'Opened by an agent'
              : surfaceLabel(ticket.sourceSurface, ticket.sourceContext)}
        </Row>
        {ticket.sourceForm && <Row label="Form">{ticket.sourceForm.replace(/-/g, ' ')}</Row>}
        {ticket.sourceUrl && (
          <Row label="Page">
            <Tooltip content={ticket.sourcePageTitle || ticket.sourceUrl} inline>
              <a
                href={ticket.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary inline-flex items-center gap-1 hover:underline"
              >
                {pathOf(ticket.sourceUrl)} <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            </Tooltip>
          </Row>
        )}
        {ticket.previousUrl && (
          <Row label="Came from">
            <a
              href={ticket.previousUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary inline-flex items-center gap-1 hover:underline"
            >
              {pathOf(ticket.previousUrl)} <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          </Row>
        )}
        {/* An outside address: shown as text, never as a link */}
        {ticket.referrer && (
          <Row label="Referrer">
            {pathOf(ticket.referrer).length > 60
              ? ticket.referrer.slice(0, 60) + '…'
              : ticket.referrer}
          </Row>
        )}
        {meta.browser && (
          <Row label="Browser">
            <span className="inline-flex items-center gap-1">
              <Laptop className="h-3 w-3 text-[var(--text-muted)]" />
              {meta.browser}
              {meta.device ? ` · ${meta.device}` : ''}
            </span>
          </Row>
        )}
        {(meta.viewport || meta.screen) && (
          <Row label="Window / screen">
            {meta.viewport ?? '—'} / {meta.screen ?? '—'}
          </Row>
        )}
        {(meta.timezone || meta.locale) && (
          <Row label="Locale">
            <span className="inline-flex items-center gap-1">
              <Globe className="h-3 w-3 text-[var(--text-muted)]" />
              {[meta.locale, meta.timezone].filter(Boolean).join(' · ')}
            </span>
          </Row>
        )}
        {meta.ip && <Row label="IP">{meta.ip}</Row>}
      </div>
    </Card>
  );
}

const PRIORITY_OPTIONS = Object.entries(TICKET_PRIORITY_LABELS).map(([value, label]) => ({
  value,
  label,
}));
const CATEGORY_OPTIONS = SUPPORT_CATEGORIES.map((c) => ({ value: c.value, label: c.label }));

/** Priority, category, tags and subject (support.tickets.triage). */
export function TriagePanel({
  ticket,
  canTriage,
  onChanged,
}: {
  ticket: SupportTicket;
  canTriage: boolean;
  onChanged: () => void;
}) {
  const [tagInput, setTagInput] = useState('');
  const [editingSubject, setEditingSubject] = useState(false);
  const [subject, setSubject] = useState(ticket.subject);
  const triage = useMutation({
    mutationFn: (patch: {
      priority?: TicketPriority;
      category?: TicketCategory;
      tags?: string[];
      subject?: string;
    }) => ticketService.triageTicket(ticket.id, patch),
    onSuccess: () => {
      showToast.success('Ticket updated');
      onChanged();
    },
    onError: err("The ticket couldn't be updated"),
  });
  const tags = ticket.tags ?? [];
  const addTags = () => {
    const extra = tagInput
      .split(',')
      .map((t) => t.trim().toLowerCase().replace(/\s+/g, '-'))
      .filter(Boolean);
    if (!extra.length) return;
    triage.mutate({ tags: Array.from(new Set([...tags, ...extra])) });
    setTagInput('');
  };

  return (
    <Card>
      <h3 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">Triage</h3>
      <div className="space-y-3">
        <Select
          label="Priority"
          options={PRIORITY_OPTIONS}
          value={ticket.priority}
          onChange={(v) =>
            v && v !== ticket.priority && triage.mutate({ priority: v as TicketPriority })
          }
          disabled={!canTriage || triage.isPending}
          clearable={false}
        />
        <Select
          label="Category"
          options={CATEGORY_OPTIONS}
          value={ticket.category}
          onChange={(v) =>
            v && v !== ticket.category && triage.mutate({ category: v as TicketCategory })
          }
          disabled={!canTriage || triage.isPending}
          searchable
          clearable={false}
        />
        <div>
          <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">Tags</span>
          <div className="flex flex-wrap gap-1.5">
            {tags.length === 0 && <span className="text-xs text-[var(--text-muted)]">No tags</span>}
            {tags.map((t) => (
              <span
                key={t}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-secondary)] px-2 py-0.5 text-xs text-[var(--text-secondary)]"
              >
                #{t}
                {canTriage && (
                  <button
                    type="button"
                    aria-label={`Remove tag ${t}`}
                    onClick={() => triage.mutate({ tags: tags.filter((x) => x !== t) })}
                    className="hover:text-[var(--error)]"
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
          {canTriage && (
            <div className="mt-2 flex gap-2">
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTags();
                  }
                }}
                placeholder="Add tags, comma separated"
                inputSize="sm"
              />
              <Button size="sm" variant="outline" onClick={addTags} disabled={!tagInput.trim()}>
                Add
              </Button>
            </div>
          )}
        </div>
        {canTriage && (
          <div>
            {editingSubject ? (
              <div className="space-y-2">
                <Input
                  label="Subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={200}
                  inputSize="sm"
                />
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSubject(ticket.subject);
                      setEditingSubject(false);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={subject.trim().length < 3}
                    onClick={() => {
                      triage.mutate({ subject: subject.trim() });
                      setEditingSubject(false);
                    }}
                  >
                    Save
                  </Button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSubject(ticket.subject);
                  setEditingSubject(true);
                }}
                className="text-primary text-xs hover:underline"
              >
                Rename the ticket
              </button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

/** First reply and resolution targets. */
export function SlaPanel({ ticket }: { ticket: SupportTicket }) {
  const info = slaInfo(ticket);
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-medium text-[var(--text-secondary)]">Service level</h3>
        {info.label !== '—' && (
          <Tooltip content={info.detail} inline>
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-xs font-medium',
                SLA_TONE_CLASS[info.tone],
              )}
            >
              {info.label}
            </span>
          </Tooltip>
        )}
      </div>
      <div className="space-y-2">
        <Row label="First reply due">
          {ticket.firstResponseDueAt ? formatDate(ticket.firstResponseDueAt, 'MMM dd, HH:mm') : '—'}
        </Row>
        <Row label="First reply sent">
          {ticket.firstResponseAt ? formatDate(ticket.firstResponseAt, 'MMM dd, HH:mm') : 'Not yet'}
          {ticket.firstResponseBreachedAt && (
            <span className="ml-1 text-[var(--error)]">(late)</span>
          )}
        </Row>
        <Row label="Resolution due">
          {ticket.resolutionDueAt ? formatDate(ticket.resolutionDueAt, 'MMM dd, HH:mm') : '—'}
          {ticket.resolutionBreachedAt && (
            <span className="ml-1 text-[var(--error)]">(missed)</span>
          )}
        </Row>
        {!!ticket.reopenCount && <Row label="Reopened">{ticket.reopenCount}×</Row>}
        {!!ticket.autoReplyCount && <Row label="Auto-replies">{ticket.autoReplyCount}</Row>}
      </div>
    </Card>
  );
}

const RATING = {
  SATISFIED: { label: 'Satisfied', icon: ThumbsUp, tone: 'text-[var(--success)]' },
  NEUTRAL: { label: 'Neutral', icon: Minus, tone: 'text-[var(--warning)]' },
  NOT_SATISFIED: { label: 'Not satisfied', icon: ThumbsDown, tone: 'text-[var(--error)]' },
} as const;

/** The review and where the survey stands. */
export function SatisfactionPanel({ ticket }: { ticket: SupportTicket }) {
  const r = ticket.satisfaction ? RATING[ticket.satisfaction] : null;
  return (
    <Card>
      <div className="mb-3 flex items-center gap-2">
        <MessageSquareQuote className="h-4 w-4 text-[var(--text-muted)]" />
        <h3 className="text-sm font-medium text-[var(--text-secondary)]">Satisfaction</h3>
      </div>
      {r ? (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <r.icon className={cn('h-4 w-4', r.tone)} />
            <span className="text-sm text-[var(--text)]">{r.label}</span>
          </div>
          {ticket.satisfactionComment && (
            <p className="text-xs text-[var(--text-muted)] italic">
              &quot;{ticket.satisfactionComment}&quot;
            </p>
          )}
          <p className="text-[11px] text-[var(--text-muted)]">
            {ticket.satisfactionAt ? formatDate(ticket.satisfactionAt, 'MMM dd, HH:mm') : ''}
            {ticket.satisfactionSource
              ? ` · ${ticket.satisfactionSource === 'EMAIL_SURVEY' ? 'from the survey email' : ticket.satisfactionSource === 'PORTAL' ? 'from the ticket link' : 'from their help centre'}`
              : ''}
          </p>
        </div>
      ) : (
        <p className="text-sm text-[var(--text-muted)]">Not rated yet</p>
      )}
      <div className="mt-2 space-y-1">
        {/* A pending survey first: after a reopen, a new resolution gets its own */}
        {ticket.surveyDueAt && (
          <Row label="Survey goes out">{formatDate(ticket.surveyDueAt, 'MMM dd, HH:mm')}</Row>
        )}
        {ticket.surveySentAt && (
          <Row label={ticket.surveyDueAt ? 'Last survey sent' : 'Survey sent'}>
            {formatDate(ticket.surveySentAt, 'MMM dd, HH:mm')}
          </Row>
        )}
        {ticket.reopenCount ? (
          <Row label="Reopened">
            {ticket.reopenCount === 1 ? 'once' : `${ticket.reopenCount} times`}
            {ticket.reopenedAt ? `, last ${formatDate(ticket.reopenedAt, 'MMM dd, HH:mm')}` : ''}
          </Row>
        ) : null}
      </div>
    </Card>
  );
}

/** Merge, spam and hiring enquiry. */
export function MoreActionsPanel({
  ticket,
  canMerge,
  canSpam,
  canConvert,
  onChanged,
}: {
  ticket: SupportTicket;
  canMerge: boolean;
  canSpam: boolean;
  canConvert: boolean;
  onChanged: () => void;
}) {
  const router = useRouter();
  const [target, setTarget] = useState('');
  const merge = useMutation({
    mutationFn: () => ticketService.mergeTicket(ticket.id, target.trim()),
    onSuccess: (res) => {
      showToast.success(`Merged into ${res.data.ticketNumber}`);
      router.push(ROUTES.ADMIN.TICKET_DETAIL(res.data.id));
    },
    onError: err("The tickets couldn't be merged"),
  });
  const spam = useMutation({
    mutationFn: (on: boolean) => ticketService.setSpam(ticket.id, on),
    onSuccess: (_r, on) => {
      showToast.success(on ? 'Marked as spam' : 'Restored');
      onChanged();
    },
    onError: err("The ticket couldn't be updated"),
  });
  const convert = useMutation({
    mutationFn: () => ticketService.convertToEnquiry(ticket.id),
    onSuccess: (res) => {
      showToast.success(`Hiring enquiry ${res.data.enquiry.enquiryNumber} created`);
      router.push(ROUTES.SUPER_ADMIN.HIRING_ENQUIRY_DETAIL(res.data.enquiry.id));
    },
    onError: err("The ticket couldn't be converted"),
  });

  if (!canMerge && !canSpam && !canConvert) return null;
  const merged = !!ticket.mergedIntoId;

  return (
    <Card>
      <h3 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">More actions</h3>
      <div className="space-y-4">
        {ticket.mergedInto && (
          <p className="text-xs text-[var(--text-secondary)]">
            Merged into{' '}
            <Link
              href={ROUTES.ADMIN.TICKET_DETAIL(ticket.mergedInto.id)}
              className="text-primary hover:underline"
            >
              {ticket.mergedInto.ticketNumber}
            </Link>
            .
          </p>
        )}
        {!!ticket.mergedFrom?.length && (
          <div className="text-xs text-[var(--text-secondary)]">
            Merged in:{' '}
            {ticket.mergedFrom.map((m, i) => (
              <span key={m.id}>
                {i > 0 && ', '}
                <Link
                  href={ROUTES.ADMIN.TICKET_DETAIL(m.id)}
                  className="text-primary hover:underline"
                >
                  {m.ticketNumber}
                </Link>
              </span>
            ))}
          </div>
        )}
        {canMerge && !merged && !ticket.isSpam && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <Input
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="TKT-000123"
                inputSize="sm"
              />
              <Button
                size="sm"
                variant="outline"
                leftIcon={<GitMerge className="h-4 w-4" />}
                disabled={!target.trim() || merge.isPending}
                onClick={async () => {
                  const ok = await confirmDialog({
                    title: `Merge ${ticket.ticketNumber} into ${target.trim().toUpperCase()}?`,
                    message:
                      'This ticket closes and points to the other one, where the conversation continues. The requester is told by email.',
                    confirmLabel: 'Merge',
                    variant: 'warning',
                  });
                  if (ok) merge.mutate();
                }}
              >
                Merge
              </Button>
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Fold a duplicate into another ticket.
            </p>
          </div>
        )}
        {canConvert && !ticket.convertedEnquiryId && !ticket.isSpam && !merged && (
          <Button
            size="sm"
            variant="outline"
            className="w-full justify-center"
            leftIcon={<Briefcase className="h-4 w-4" />}
            isLoading={convert.isPending}
            onClick={async () => {
              const ok = await confirmDialog({
                title: 'Turn this into a hiring enquiry?',
                message:
                  "The hiring team takes it from here as a lead, and this ticket closes. The requester gets the hiring team's confirmation email.",
                confirmLabel: 'Turn into enquiry',
                variant: 'warning',
              });
              if (ok) convert.mutate();
            }}
          >
            Turn into hiring enquiry
          </Button>
        )}
        {ticket.convertedEnquiryId && (
          <Link
            href={ROUTES.SUPER_ADMIN.HIRING_ENQUIRY_DETAIL(ticket.convertedEnquiryId)}
            className="text-primary inline-flex items-center gap-1 text-xs hover:underline"
          >
            <Briefcase className="h-3.5 w-3.5" /> Open the hiring enquiry
          </Link>
        )}
        {canSpam &&
          (ticket.isSpam ? (
            <Button
              size="sm"
              variant="outline"
              className="w-full justify-center"
              leftIcon={<Undo2 className="h-4 w-4" />}
              isLoading={spam.isPending}
              onClick={() => spam.mutate(false)}
            >
              Not spam: restore
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="w-full justify-center text-[var(--error)]"
              leftIcon={<Ban className="h-4 w-4" />}
              isLoading={spam.isPending}
              onClick={async () => {
                const ok = await confirmDialog({
                  title: 'Mark as spam?',
                  message:
                    'The ticket closes without emailing the sender and leaves the queue and the numbers. You can restore it from the Spam view.',
                  confirmLabel: 'Mark as spam',
                  variant: 'danger',
                });
                if (ok) spam.mutate(true);
              }}
            >
              Mark as spam
            </Button>
          ))}
      </div>
    </Card>
  );
}
