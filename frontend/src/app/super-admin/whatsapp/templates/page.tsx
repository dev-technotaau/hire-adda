'use client';

import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  RefreshCw,
  Plus,
  X,
  FileText,
  Loader2,
  Search,
  BarChart3,
  AlertTriangle,
  Pencil,
  Trash2,
  ExternalLink,
  Eye,
  Languages,
  Lock,
  Send,
  BookOpen,
  SlidersHorizontal,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import DialogShell from '@/components/ui/DialogShell';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Tabs from '@/components/ui/Tabs';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import Tooltip from '@/components/ui/Tooltip';
import { cn, formatNumber } from '@/lib/utils';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import { useUrlNumber, useUrlPageSize, useUrlParam, useUrlSearch } from '@/hooks/use-url-state';
import Pagination from '@/components/ui/Pagination';
import TemplateBuilder from '@/components/super-admin/whatsapp/TemplateBuilder';
import TemplatePreviewBubble from '@/components/super-admin/whatsapp/TemplatePreviewBubble';
import TemplateLibraryModal from '@/components/super-admin/whatsapp/TemplateLibraryModal';
import TemplateOptimizationModal from '@/components/super-admin/whatsapp/TemplateOptimizationModal';
import TemplateGroupsPanel from '@/components/super-admin/whatsapp/TemplateGroupsPanel';
import { analyzeTemplate, templateExamples } from '@/lib/whatsapp-template-vars';
import type {
  WaTemplate,
  WaTemplateAnalytics,
  WaTemplateKind,
  WaTemplateQuality,
  WaTemplateStatus,
} from '@/types/whatsapp';

/**
 * The page's two lists (?tab=). Hire Adda's own messages and the campaigns share
 * one WhatsApp account, so Meta returns their templates mixed together. The ones
 * staff work with open first; the ones Hire Adda sends itself are kept apart, to
 * look at and not to edit or delete.
 */
const TABS: Array<{ key: WaTemplateKind; label: string }> = [
  { key: 'other', label: 'Campaigns & other' },
  { key: 'platform', label: 'Platform' },
];
const TAB_KEYS = TABS.map((t) => t.key);

const CATEGORY_OPTIONS = [
  { value: 'UTILITY', label: 'Utility (transactional)' },
  { value: 'MARKETING', label: 'Marketing (promotional)' },
  { value: 'AUTHENTICATION', label: 'Authentication (OTP)' },
];
const CATEGORY_VALUES = ['', ...CATEGORY_OPTIONS.map((o) => o.value)];

/**
 * Deep link into Meta's own template manager for this WABA.
 *
 * An appeal is the one template action Meta exposes no Graph endpoint for — it
 * happens in Business Manager and nowhere else. A rejected template was still a
 * dead end here even after edit and delete landed, because the operator had no
 * idea where to go; a link that lands on the right WABA is the honest fix, and
 * pretending to implement an appeal would not be.
 */
const templateManagerUrl = (wabaId: string | null) =>
  `https://business.facebook.com/wa/manage/message-templates/${wabaId ? `?waba_id=${encodeURIComponent(wabaId)}` : ''}`;

/** Statuses Meta lets you appeal or fix from the template manager. */
const APPEALABLE: WaTemplateStatus[] = ['REJECTED', 'PAUSED', 'DISABLED'];

/** Statuses that have never reached Meta — a local draft, not a submission. */
const DRAFT_STATUSES: WaTemplateStatus[] = ['LOCAL', 'DRAFT'];

/**
 * Meta's rejection codes in plain English.
 *
 * The raw enum was printed verbatim, so the single most important sentence in
 * the whole lifecycle — why this template was refused and what to change — read
 * as `Rejected: TAG_CONTENT_MISMATCH`. The code is still shown alongside, both
 * because it is what Meta support asks for and because an unmapped code must
 * never disappear.
 */
const REJECTION_REASON_HELP: Record<string, string> = {
  INVALID_FORMAT:
    'The structure is wrong — usually a missing example for a variable, a placeholder that is not numbered 1…n, or formatting Meta does not accept. Fix the components and resubmit.',
  ABUSIVE_CONTENT:
    'Meta read the content as abusive, threatening or harassing. Rewrite the copy in neutral language before resubmitting.',
  SCAM: 'Meta read the message as a scam or phishing attempt — often a shortened link, an urgent payment demand, or a request for credentials. Remove those and resubmit.',
  TAG_CONTENT_MISMATCH:
    'The content does not match the category you submitted it under. Promotional copy has to go in MARKETING; only genuinely transactional messages qualify as UTILITY.',
  INCORRECT_CATEGORY:
    'Meta classified this template into a different category than the one submitted. Resubmit under the category Meta assigns.',
  PROMOTIONAL:
    'A UTILITY or AUTHENTICATION template cannot carry promotional content. Move the offer into a MARKETING template.',
};

/** The explanation for a rejection code, if we have one. */
const rejectionHelp = (code: string | null | undefined): string | null =>
  code ? (REJECTION_REASON_HELP[code.trim().toUpperCase()] ?? null) : null;

/** Meta's own policy page — the next step for a rejection we cannot explain. */
const TEMPLATE_POLICY_URL =
  'https://business.whatsapp.com/policy#business-messaging-policy-message-template-guidelines';

const STATUS_STYLE: Record<WaTemplateStatus, string> = {
  APPROVED: 'bg-emerald-100 text-emerald-700',
  PENDING: 'bg-amber-100 text-amber-700',
  IN_APPEAL: 'bg-amber-100 text-amber-700',
  DRAFT: 'bg-gray-100 text-gray-600',
  LOCAL: 'bg-gray-100 text-gray-600',
  REJECTED: 'bg-red-100 text-red-700',
  DISABLED: 'bg-red-100 text-red-700',
  PAUSED: 'bg-orange-100 text-orange-700',
};
/** The statuses the list can be filtered to (?status=) */
const STATUS_VALUES = ['', ...Object.keys(STATUS_STYLE)];
const QUALITY_DOT: Record<WaTemplateQuality, string> = {
  GREEN: 'bg-emerald-500',
  YELLOW: 'bg-amber-500',
  RED: 'bg-red-500',
  UNKNOWN: 'bg-gray-300',
};

function StatTile({
  label,
  value,
  accent,
}: {
  label: string;
  value: string | number;
  accent: string;
}) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 text-center">
      <p className={cn('text-2xl font-bold tabular-nums', accent)}>{value}</p>
      <p className="mt-0.5 text-[11px] font-medium text-[var(--text-muted)]">{label}</p>
    </div>
  );
}

/** Small horizontal progress bar for a 0–100 rate. */
function RateBar({ label, pct, color }: { label: string; pct: number; color: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="font-medium text-[var(--text-secondary)]">{label}</span>
        <span className="font-semibold text-[var(--text)] tabular-nums">{clamped}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-secondary)]">
        <div
          className={cn('h-full rounded-full transition-all', color)}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

function TemplateAnalyticsModal({
  template,
  onClose,
}: {
  template: WaTemplate;
  onClose: () => void;
}) {
  // Lifetime totals hid the thing an operator opens this for: a template whose
  // delivery collapsed this week still averaged fine over a year of history.
  const [days, setDays] = useState<number | undefined>(30);
  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-template-analytics', template.id, days ?? 'all'],
    queryFn: () => svc.getTemplateAnalytics(template.id, days),
    enabled: !!template.id,
  });
  const a: WaTemplateAnalytics | undefined = data?.data;
  const rejectionReason = a?.template.rejectionReason ?? template.rejectionReason;

  return (
    <DialogShell onClose={onClose} label="Template analytics">
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--text)]">
              <BarChart3 className="h-5 w-5 text-emerald-600" /> Template Analytics
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="truncate font-semibold text-[var(--text-secondary)]">
                {template.name}
              </span>
              <span className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                {template.language}
              </span>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                  STATUS_STYLE[template.status],
                )}
              >
                {template.status}
              </span>
            </div>
          </div>
          <button onClick={onClose} className="rounded p-1 hover:bg-[var(--bg-secondary)]">
            <X className="h-5 w-5" />
          </button>
        </div>

        {template.status === 'REJECTED' && rejectionReason && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div>
              <p className="text-xs font-semibold text-red-700">Rejected by Meta</p>
              {/* The explanation first, the raw code second — the code is what
                  Meta support asks for, but on its own it is not actionable. */}
              <p className="mt-0.5 text-xs text-red-600">
                {rejectionHelp(rejectionReason) ?? rejectionReason}
              </p>
              {rejectionHelp(rejectionReason) && (
                <p className="text-error mt-1 font-mono text-[10px]">{rejectionReason}</p>
              )}
              <a
                href={TEMPLATE_POLICY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-red-700 underline"
              >
                Meta template guidelines <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        )}

        {isLoading && (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading analytics…
          </div>
        )}

        {!isLoading && (isError || !a) && (
          <p className="py-10 text-center text-sm text-[var(--text-muted)]">
            No analytics available for this template yet.
          </p>
        )}

        <div className="mb-4 flex gap-1">
          {[
            { v: 7, l: '7d' },
            { v: 30, l: '30d' },
            { v: 90, l: '90d' },
            { v: undefined, l: 'All' },
          ].map((o) => (
            <button
              key={o.l}
              onClick={() => setDays(o.v)}
              className={cn(
                'rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors',
                days === o.v
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                  : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
              )}
            >
              {o.l}
            </button>
          ))}
        </div>

        {!isLoading && a && (
          <div className="space-y-4">
            <p className="text-[11px] text-[var(--text-muted)]">
              {template.language} only · {days ? `last ${days} days` : 'all time'}
            </p>
            <div className="xs:grid-cols-4 grid grid-cols-2 gap-2">
              <StatTile label="Sent" value={a.sent} accent="text-[var(--text)]" />
              <StatTile label="Delivered" value={a.delivered} accent="text-emerald-600" />
              <StatTile label="Read" value={a.read} accent="text-blue-600" />
              <StatTile label="Failed" value={a.failed} accent="text-red-600" />
            </div>
            <div className="space-y-3 rounded-lg border border-[var(--border)] p-3">
              <RateBar label="Delivery rate" pct={a.deliveryRate} color="bg-emerald-500" />
              <RateBar label="Read rate" pct={a.readRate} color="bg-blue-500" />
            </div>
          </div>
        )}

        <div className="mt-6 flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </DialogShell>
  );
}

/**
 * Read-only detail view of a template — what the recipient will actually get.
 *
 * The list row showed the BODY text and nothing else, so a media header, a
 * footer or a set of buttons were invisible from this page: telling two
 * near-identical templates apart meant reading the raw component JSON out of the
 * database. `GET /templates/:id` was implemented and had no caller here.
 *
 * The list row is used while the full record loads, so the drawer is never empty.
 */
function TemplateDetailDrawer({
  template,
  onClose,
}: {
  template: WaTemplate;
  onClose: () => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ['wa-template', template.id],
    queryFn: () => svc.getTemplate(template.id),
  });
  const detail = data?.data ?? template;
  // The samples Meta approved with the template, so the preview reads as a real
  // message instead of a row of {{1}} holes. They are samples, never a send.
  const examples = useMemo(() => templateExamples(detail), [detail]);
  const bodyParams = useMemo(() => {
    const positional = Object.keys(examples.body).filter((k) => /^\d+$/.test(k));
    if (!positional.length) return undefined;
    const highest = Math.max(...positional.map(Number));
    return Array.from({ length: highest }, (_, i) => examples.body[String(i + 1)] ?? '');
  }, [examples]);

  return (
    <DialogShell onClose={onClose} label="Template preview">
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--text)]">
              <Eye className="h-5 w-5 text-emerald-600" /> Template preview
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="truncate font-semibold text-[var(--text-secondary)]">
                {detail.name}
              </span>
              <span className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                {detail.language}
              </span>
              <span className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                {detail.category}
              </span>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                  STATUS_STYLE[detail.status],
                )}
              >
                {detail.status}
              </span>
              <span className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                <span className={cn('h-2 w-2 rounded-full', QUALITY_DOT[detail.quality])} />
                {detail.quality}
              </span>
            </div>
          </div>
          <button onClick={onClose} className="rounded p-1 hover:bg-[var(--bg-secondary)]">
            <X className="h-5 w-5" />
          </button>
        </div>

        {detail.status === 'REJECTED' && detail.rejectionReason && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div>
              <p className="text-xs font-semibold text-red-700">Rejected by Meta</p>
              <p className="mt-0.5 text-xs text-red-600">
                {rejectionHelp(detail.rejectionReason) ?? detail.rejectionReason}
              </p>
              {rejectionHelp(detail.rejectionReason) && (
                <p className="text-error mt-1 font-mono text-[10px]">{detail.rejectionReason}</p>
              )}
            </div>
          </div>
        )}

        <TemplatePreviewBubble
          template={detail}
          values={{
            bodyParams,
            bodyNamedParams: examples.body,
            headerText: examples.headerText,
            // Display-only. The bubble otherwise prompts "add a URL" for a media
            // header, which is send-time copy and reads as a fault in a
            // read-only preview — the approved sample lives at Meta as an upload
            // handle, not as a link this page could show.
            ...(analyzeTemplate(detail).headerNeedsMedia
              ? { headerMediaUrl: 'Sample media approved with this template' }
              : {}),
            // Carousel cards, filled with what Meta approved for each of them.
            // Without this the read-only preview would prompt "add an image" per
            // card and report every card variable as still empty — send-time copy
            // on a page that cannot send anything.
            carouselCards: analyzeTemplate(detail).carouselCards.map((card) =>
              card.headerFormat === 'PRODUCT'
                ? { productRetailerId: 'Product picked when sending' }
                : {
                    headerMediaUrl: 'Sample approved with this card',
                    bodyParams: card.bodyExamples,
                  },
            ),
          }}
          note={
            isLoading
              ? 'Loading the full template…'
              : 'Placeholders are filled with the sample values approved with this template.'
          }
        />

        <div className="mt-6 flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </DialogShell>
  );
}

function TemplateRow({
  t,
  onAnalytics,
  onOptimize,
  onEdit,
  onDelete,
  onPreview,
  onAddLanguage,
  onSubmitDraft,
  onRefresh,
  deleting,
  submitting,
  refreshing,
  wabaId,
}: {
  t: WaTemplate;
  onAnalytics: (t: WaTemplate) => void;
  /** Marketing templates: creative improvements, maximum price, delivery deadline */
  onOptimize: (t: WaTemplate) => void;
  onEdit: (t: WaTemplate) => void;
  onDelete: (t: WaTemplate) => void;
  onPreview: (t: WaTemplate) => void;
  onAddLanguage: (t: WaTemplate) => void;
  onSubmitDraft: (t: WaTemplate) => void;
  /** Re-read THIS row's status from Meta (the header button syncs the WABA). */
  onRefresh: (t: WaTemplate) => void;
  deleting: boolean;
  submitting: boolean;
  refreshing: boolean;
  /** WABA the appeal link points at; null until the channel list loads. */
  wabaId: string | null;
}) {
  // A row that never reached Meta is a local draft: it can be continued and
  // submitted, but it has no Meta-side history to appeal or analyse.
  const isDraft = DRAFT_STATUSES.includes(t.status) && !t.metaId;
  // Hire Adda sends this one itself, so an edit or a delete here would stop a
  // code or a notice for everyone. The server refuses both as well.
  const locked = !!t.platform && !isDraft;
  const bodyText =
    (Array.isArray(t.components)
      ? (t.components as Array<{ type?: string; text?: string }>).find(
          (c) => (c.type ?? '').toUpperCase() === 'BODY',
        )?.text
      : '') ?? '';
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-[var(--border)] px-4 py-3">
      {/* Capped rather than free-growing: on a wide screen the body text ran all
          the way to the action buttons, which reads as one unbroken line. And with
          a width to keep: where the buttons leave less, they go below it. */}
      <div className="max-w-3xl min-w-0 flex-1 basis-72">
        <div className="flex flex-wrap items-center gap-2">
          {/* Opens the preview: the row shows only the body text, so a media
              header, a footer or the buttons were invisible before sending. */}
          <Tooltip content="Preview what the recipient sees" inline>
            <button
              type="button"
              onClick={() => onPreview(t)}
              className="hover:text-primary font-semibold text-[var(--text)] hover:underline"
            >
              {t.name}
            </button>
          </Tooltip>
          <span className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
            {t.language}
          </span>
          <span className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
            {t.category}
          </span>
        </div>
        {bodyText && (
          <p className="mt-1 line-clamp-2 text-xs text-[var(--text-muted)]">{bodyText}</p>
        )}
        {/* The row shows the explanation; the tooltip keeps Meta's own code in
            reach, because that is what Meta support asks for. */}
        {t.status === 'REJECTED' && t.rejectionReason && (
          <Tooltip
            content={
              rejectionHelp(t.rejectionReason)
                ? `${t.rejectionReason} — ${rejectionHelp(t.rejectionReason)}`
                : t.rejectionReason
            }
          >
            <p className="mt-1 flex items-start gap-1 text-[11px] text-red-600">
              <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
              {/* Meta's raw enum meant nothing on its own; the code stays visible
                  next to the explanation because Meta support asks for it. */}
              <span className="line-clamp-1">
                Rejected: {rejectionHelp(t.rejectionReason) ?? t.rejectionReason}
              </span>
            </p>
          </Tooltip>
        )}
      </div>
      {/* Never wider than the row: on a phone the last buttons ran off its edge */}
      <div className="flex max-w-full shrink-0 flex-col items-start gap-2 sm:ml-auto sm:items-end">
        {/* Status and quality read as one line; they are labels, not actions. */}
        <div className="flex items-center gap-2">
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[10px] font-semibold',
              STATUS_STYLE[t.status],
            )}
          >
            {t.status}
          </span>
          <span className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
            <span className={cn('h-2 w-2 rounded-full', QUALITY_DOT[t.quality])} /> {t.quality}
          </span>
        </div>
        {/* Actions flow as a wrapping row. Stacked in a column they made every
            row as tall as the number of buttons it happened to have. */}
        <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
          <button
            onClick={() => onPreview(t)}
            className="flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)]"
          >
            <Eye className="h-3.5 w-3.5" /> Preview
          </button>
          {!locked && (
            <button
              onClick={() => onEdit(t)}
              className="flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)]"
            >
              <Pencil className="h-3.5 w-3.5" /> {isDraft ? 'Continue' : 'Edit'}
            </button>
          )}
          {/* A draft has never been submitted, so this is the call that spends the
            template name at Meta — it is deliberately its own action. */}
          {isDraft && (
            <button
              onClick={() => onSubmitDraft(t)}
              disabled={submitting}
              className="flex items-center gap-1 rounded-md border border-emerald-300 px-2 py-1 text-[11px] font-medium text-emerald-700 transition-colors hover:bg-emerald-50 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" /> Submit for review
            </button>
          )}
          {/* Rolling a template out to another language used to mean re-authoring
            it from scratch, header sample upload included. */}
          <Tooltip
            content={`Copy "${t.name}" into a new template in another language — at Meta a template is name + language, so this creates a sibling rather than changing this one`}
            inline
          >
            <button
              onClick={() => onAddLanguage(t)}
              className="flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)]"
            >
              <Languages className="h-3.5 w-3.5" /> New language
            </button>
          </Tooltip>
          {/* Per-row status re-check. Submitting a template used to mean waiting up
            to six hours for the cron, or re-pulling the entire WABA, to find out
            whether this one row had been approved. */}
          {t.metaId && (
            <Tooltip content="Re-check this template's status at Meta" inline>
              <button
                onClick={() => onRefresh(t)}
                disabled={refreshing}
                className="flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)] disabled:opacity-50"
              >
                {refreshing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}{' '}
                Refresh status
              </button>
            </Tooltip>
          )}
          {!isDraft && (
            <button
              onClick={() => onAnalytics(t)}
              className="flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)]"
            >
              <BarChart3 className="h-3.5 w-3.5" /> Analytics
            </button>
          )}
          {!isDraft && !locked && t.category === 'MARKETING' && (
            <Tooltip
              content="Creative improvements, maximum price and delivery deadline (Marketing Messages API)"
              inline
            >
              <button
                onClick={() => onOptimize(t)}
                className="flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" /> Optimise
              </button>
            </Tooltip>
          )}
          {/* Meta publishes no appeal endpoint — appeals are raised in Business
            Manager. Editing and resubmitting is usually the faster fix, but when
            the rejection is wrong an appeal is the only route, and it was
            unreachable from here. */}
          {APPEALABLE.includes(t.status) && !isDraft && (
            <Tooltip
              content="Appeals are raised in Meta’s WhatsApp Manager — Meta exposes no API for them."
              inline
            >
              <a
                href={templateManagerUrl(wabaId)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)]"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Appeal at Meta
              </a>
            </Tooltip>
          )}
          {/* A template name is claimed permanently at Meta, so without a delete a
            typo'd or obsolete template sat in every picker forever. */}
          {!locked && (
            <button
              onClick={() => onDelete(t)}
              disabled={deleting}
              className="flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SuperAdminWhatsappTemplatesPage() {
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  // Editing reuses the builder. Meta allows editing APPROVED/REJECTED/PAUSED
  // templates; without it a rejection was terminal, since the name stays reserved.
  const [editing, setEditing] = useState<WaTemplate | null>(null);
  const [analyticsFor, setAnalyticsFor] = useState<WaTemplate | null>(null);
  const [optimizeFor, setOptimizeFor] = useState<WaTemplate | null>(null);
  const [previewFor, setPreviewFor] = useState<WaTemplate | null>(null);
  // "New language": the builder opens on a NEW template seeded from this one —
  // same body, header and buttons, blank language. Not an edit of the original.
  const [cloning, setCloning] = useState<WaTemplate | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [tab, setTab] = useUrlParam<WaTemplateKind>('tab', 'other', TAB_KEYS);
  // Search, filters and page live in the address, so a reload or coming back
  // finds the list as it was left. The query runs on the settled term (a
  // request per keystroke was a `contains` scan each, landing out of order),
  // and a new term goes back to page 1.
  const [search, setSearch, debouncedSearch] = useUrlSearch('q', {
    delay: 300,
    resetKeys: ['page'],
  });
  const [categoryFilter, setCategoryFilter] = useUrlParam('category', '', CATEGORY_VALUES);
  // REJECTED and PAUSED templates are exactly what an operator opens this page to
  // find, and there was no way to filter to them: they were scattered through a
  // paginated list sorted by update time, so on a catalogue of any size the one
  // that needs attention is simply not on screen.
  const [statusFilter, setStatusFilter] = useUrlParam('status', '', STATUS_VALUES);
  const [page, setPage] = useUrlNumber('page', 1);
  const [limit, setLimit] = useUrlPageSize('size', 20);

  const {
    data,
    isLoading: firstLoad,
    isPlaceholderData,
    // With no rows to show: a refresh that fails behind them keeps them on screen
    isLoadingError: failed,
    refetch,
  } = useQuery({
    queryKey: ['wa-templates', tab, debouncedSearch, categoryFilter, statusFilter, page, limit],
    queryFn: () =>
      svc.listTemplates({
        kind: tab,
        q: debouncedSearch || undefined,
        category: categoryFilter || undefined,
        status: statusFilter || undefined,
        page,
        limit,
      }),
    // For the counts on the tabs, which stay while the next list loads. The rows
    // don't: one list's rows must never stand under the other's tab.
    placeholderData: keepPreviousData,
  });
  const isLoading = firstLoad || isPlaceholderData;
  // Memoised because the family grouping below derives from it — a fresh []
  // on every render would regroup the whole page for nothing.
  const templates = useMemo(
    () => (isPlaceholderData ? [] : (data?.data?.items ?? [])),
    [data, isPlaceholderData],
  );
  const counts = data?.data?.counts;
  // A failed load is not an empty list: the platform's own would look deleted
  const empty = !isLoading && !failed && templates.length === 0;
  const filtered = !!(debouncedSearch || categoryFilter || statusFilter);
  /** The list that isn't open: where a search may have its matches */
  const otherTab = TABS.find((t) => t.key !== tab)!;
  const elsewhere = counts?.[otherTab.key] ?? 0;
  /**
   * Rows grouped into template families (same name, different languages).
   *
   * The list rendered a flat row per (name, language), so a template approved in
   * five languages read as five unrelated templates. Grouping is per PAGE — the
   * list is paginated server-side, so a family split across a page boundary is
   * shown as two groups rather than pretending to a completeness this view does
   * not have.
   */
  const families = useMemo(() => {
    const byName = new Map<string, WaTemplate[]>();
    for (const t of templates) {
      const rows = byName.get(t.name);
      if (rows) rows.push(t);
      else byName.set(t.name, [t]);
    }
    return [...byName.entries()];
  }, [templates]);
  // The appeal link has to land on the right WhatsApp Business Account, and the
  // WABA id lives on the channel rows rather than on a template. Shares the
  // settings page's query key, so this is a cache hit in the usual case.
  const { data: channelsData } = useQuery({
    queryKey: ['wa-channels'],
    queryFn: () => svc.listChannels(),
  });
  const channels = channelsData?.data ?? [];
  const wabaId = (channels.find((c) => c.isDefault) ?? channels[0])?.wabaId || null;
  const total = data?.data?.total ?? 0;
  const totalPages = data?.data?.totalPages ?? Math.ceil(total / limit);

  const openTab = (next: WaTemplateKind) => {
    setTab(next);
    setPage(1);
  };
  /** Bring a template that was just saved on screen: open the list it is in */
  const openListOf = (tpl: WaTemplate) => {
    const list: WaTemplateKind = tpl.platform ? 'platform' : 'other';
    if (list !== tab) openTab(list);
  };

  const deleteMut = useMutation({
    mutationFn: (id: string) => svc.deleteTemplate(id),
    onSuccess: () => {
      showToast.success('Template deleted at Meta and here');
      qc.invalidateQueries({ queryKey: ['wa-templates'] });
    },
    // The 409 names the campaign / rule still holding the template, which is the
    // only actionable part of the failure.
    onError: (e) => showToast.error(errorMessage(e, 'Delete failed')),
  });

  const submitDraftMut = useMutation({
    mutationFn: (id: string) => svc.submitTemplateDraft(id),
    onSuccess: () => {
      showToast.success('Draft submitted to Meta for review');
      qc.invalidateQueries({ queryKey: ['wa-templates'] });
    },
    // The 400 names the structural problem the draft was allowed to be saved
    // with — a missing example, a gap in the placeholder numbering.
    onError: (e) => showToast.error(errorMessage(e, 'Submit failed')),
  });

  /**
   * Re-check ONE template at Meta.
   *
   * Distinct from the header's "Sync from Meta", which walks the whole WABA:
   * this asks about a single row, which is what an operator wants after
   * submitting one. The toast names the status so the answer is visible without
   * hunting for the row again.
   */
  const refreshMut = useMutation({
    mutationFn: (id: string) => svc.refreshTemplate(id),
    onSuccess: (res) => {
      const tpl = res.data;
      showToast.success(
        tpl ? `${tpl.name} (${tpl.language}) is ${tpl.status}` : 'Template refreshed',
      );
      qc.invalidateQueries({ queryKey: ['wa-templates'] });
      if (tpl) qc.invalidateQueries({ queryKey: ['wa-template', tpl.id] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Refresh failed')),
  });

  const syncMut = useMutation({
    mutationFn: () => svc.syncTemplates(),
    onSuccess: (res) => {
      const missing = res.data?.missing ?? 0;
      showToast.success(
        `Synced ${res.data?.synced ?? 0} templates from Meta` +
          (missing ? ` · ${missing} no longer at Meta were disabled` : ''),
      );
      qc.invalidateQueries({ queryKey: ['wa-templates'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Sync failed')),
  });

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="whatsapp.templates.view"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
              <FileText className="h-6 w-6 text-emerald-600" /> WhatsApp Templates
            </h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Approved templates can be sent any time; new templates go to Meta for review.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              leftIcon={
                syncMut.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )
              }
              onClick={() => syncMut.mutate()}
              disabled={syncMut.isPending}
            >
              Sync from Meta
            </Button>
            {/* Meta's library templates are approved instantly, which is the
                fastest route to a working template on a fresh WABA. */}
            <Button
              variant="secondary"
              leftIcon={<BookOpen className="h-4 w-4" />}
              onClick={() => setLibraryOpen(true)}
            >
              Start from library
            </Button>
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
              New Template
            </Button>
          </div>
        </div>

        <Tabs
          ariaLabel="Templates"
          tabs={TABS.map((t) =>
            counts ? { ...t, label: `${t.label} (${formatNumber(counts[t.key])})` } : t,
          )}
          activeTab={tab}
          onChange={(key) => openTab(key as WaTemplateKind)}
        />

        {tab === 'platform' && (
          <div className="flex items-start gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text-secondary)]">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Hire Adda sends these itself: sign-in codes, alerts and account notices. They can’t be
              edited or deleted here. To change one, edit it in{' '}
              <a
                href={templateManagerUrl(wabaId)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium underline"
              >
                WhatsApp Manager
              </a>{' '}
              and update the app to match.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-end gap-3">
          <div className="relative w-full sm:w-auto sm:max-w-sm sm:flex-1">
            <Input
              leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search templates…"
            />
          </div>
          <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
            <Select
              value={categoryFilter}
              onChange={(v) => {
                setCategoryFilter(v);
                setPage(1);
              }}
              options={[{ value: '', label: 'All categories' }, ...CATEGORY_OPTIONS]}
            />
          </div>
          <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
            <Select
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All statuses' },
                ...Object.keys(STATUS_STYLE).map((s) => ({ value: s, label: s })),
              ]}
            />
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-white">
          {isLoading && (
            <p className="p-6 text-center text-sm text-[var(--text-muted)]">Loading…</p>
          )}
          {failed && (
            <div className="flex flex-col items-center gap-3 p-8 text-center text-sm text-[var(--text-muted)]">
              <p>The templates couldn’t be loaded.</p>
              <Button size="sm" variant="outline" onClick={() => void refetch()}>
                Try again
              </Button>
            </div>
          )}
          {empty && filtered && (
            <div className="flex flex-col items-center gap-3 p-8 text-center text-sm text-[var(--text-muted)]">
              <p>No template here matches.</p>
              {elsewhere > 0 && (
                <Button size="sm" variant="outline" onClick={() => openTab(otherTab.key)}>
                  See {formatNumber(elsewhere)} in {otherTab.label}
                </Button>
              )}
            </div>
          )}
          {empty && !filtered && (
            <p className="p-8 text-center text-sm text-[var(--text-muted)]">
              No templates yet. Click <strong>Sync from Meta</strong> to pull existing ones
              {tab === 'other' && ', or create a new one'}.
            </p>
          )}
          {families.map(([name, rows]) => (
            <div key={name}>
              {/* Only a real family gets a header — a single-language template
                  would just repeat its own name. */}
              {rows.length > 1 && (
                <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--bg-secondary)] px-4 py-1.5">
                  <Languages className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">{name}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                    {rows.length} languages
                  </span>
                </div>
              )}
              {rows.map((t) => (
                <TemplateRow
                  key={t.id}
                  t={t}
                  onAnalytics={setAnalyticsFor}
                  onOptimize={setOptimizeFor}
                  onEdit={setEditing}
                  onPreview={setPreviewFor}
                  onAddLanguage={setCloning}
                  onSubmitDraft={(tpl) => submitDraftMut.mutate(tpl.id)}
                  onRefresh={(tpl) => refreshMut.mutate(tpl.id)}
                  deleting={deleteMut.isPending}
                  submitting={submitDraftMut.isPending}
                  refreshing={refreshMut.isPending && refreshMut.variables === t.id}
                  wabaId={wabaId}
                  onDelete={async (tpl) => {
                    // Hire Adda's dialog, not the browser's: the native one
                    // ignores the theme and blocks the whole tab while open
                    const ok = await confirmDialog({
                      title: tpl.metaId
                        ? `Delete "${tpl.name}" (${tpl.language})?`
                        : `Delete the draft "${tpl.name}" (${tpl.language})?`,
                      message: tpl.metaId
                        ? 'This removes it at Meta too and cannot be undone.'
                        : 'It was never submitted, so nothing changes at Meta.',
                      confirmLabel: 'Delete',
                      variant: 'danger',
                    });
                    if (ok) deleteMut.mutate(tpl.id);
                  }}
                />
              ))}
            </div>
          ))}
          {!isLoading && total > 0 && (
            <div className="border-t border-[var(--border)] px-4 py-3">
              <Pagination
                currentPage={page}
                totalPages={totalPages}
                onPageChange={setPage}
                totalItems={total}
                pageSize={limit}
                onPageSizeChange={(s) => {
                  setLimit(s);
                  setPage(1);
                }}
              />
            </div>
          )}
        </div>

        {/* Templates gathered by purpose, with Meta's figures for each group */}
        <TemplateGroupsPanel />
      </div>

      {creating && <TemplateBuilder onSaved={openListOf} onClose={() => setCreating(false)} />}
      {editing && (
        <TemplateBuilder template={editing} onSaved={openListOf} onClose={() => setEditing(null)} />
      )}
      {cloning && (
        <TemplateBuilder
          cloneFrom={cloning}
          onSaved={openListOf}
          onClose={() => setCloning(null)}
        />
      )}
      {libraryOpen && (
        <TemplateLibraryModal onSaved={openListOf} onClose={() => setLibraryOpen(false)} />
      )}
      {previewFor && (
        <TemplateDetailDrawer template={previewFor} onClose={() => setPreviewFor(null)} />
      )}
      {analyticsFor && (
        <TemplateAnalyticsModal template={analyticsFor} onClose={() => setAnalyticsFor(null)} />
      )}
      {optimizeFor && (
        <TemplateOptimizationModal template={optimizeFor} onClose={() => setOptimizeFor(null)} />
      )}
    </DashboardLayout>
  );
}
