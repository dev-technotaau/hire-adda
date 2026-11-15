'use client';

import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Paperclip, Trash2, X } from 'lucide-react';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import FormattedTextarea from '@/components/super-admin/whatsapp/FormattedTextarea';
import TrackedLinkPicker from '@/components/super-admin/whatsapp/TrackedLinkPicker';
import { errorMessage } from '@/lib/api';
import { autoMediaSrc } from '@/lib/wa-reply-content';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaAutoMediaArea, WaStoredFile, WaStoredInteractive } from '@/types/whatsapp';

/**
 * The interactive message builder: reply buttons, a list, a link button, a
 * WhatsApp Flow, products, a carousel, the whole catalog, a location request
 * or an address request, with a header and small print where Meta allows them.
 *
 * Controlled (`value` / `onChange`), so the composer's "Interactive message"
 * sends what it builds and every automatic reply (welcome, away, FAQ answers,
 * saved replies, keyword rules, bot steps) keeps it. With `mediaArea` a media
 * header or a card's photo can be uploaded as well as linked.
 */

export type InteractiveKind = WaStoredInteractive['kind'];

/** One carousel card as the editor holds it. */
export interface CarouselCardDraft {
  mediaType: 'image' | 'video';
  link: string;
  /** Uploaded for an automatic reply: one of our files */
  file?: WaStoredFile;
  /** Uploaded in a chat: Meta's media id, and the file's name */
  mediaId?: string;
  mediaName?: string;
  body: string;
  ctaText: string;
  ctaUrl: string;
  replies: [string, string];
}

/** Everything the editor holds, for every kind (only the chosen kind's fields are sent). */
export interface InteractiveDraft {
  kind: InteractiveKind;
  bodyText: string;
  cards: CarouselCardDraft[];
  cardButtonMode: 'link' | 'reply';
  cardReplyCount: 1 | 2;
  catalogThumb: string;
  headerType: 'none' | 'text' | 'image' | 'video' | 'document';
  headerText: string;
  headerLink: string;
  headerFile?: WaStoredFile;
  /** A header uploaded in a chat: Meta's media id, and the file's name */
  headerMediaId?: string;
  headerMediaName?: string;
  headerFilename: string;
  footerText: string;
  addressCountry: 'IN' | 'SG';
  buttons: string[];
  listButton: string;
  sections: Array<{ title: string; rows: Array<{ title: string; description: string }> }>;
  ctaText: string;
  ctaUrl: string;
  flowMetaId: string;
  flowCta: string;
  flowAction: 'navigate' | 'data_exchange';
  flowScreen: string;
  /** The picked flow is a ready-made form: the server sets its action and screen */
  flowReadyMade: boolean;
  productIds: string[];
  productHeader: string;
}

export const INTERACTIVE_KIND_OPTIONS: Array<{ value: InteractiveKind; label: string }> = [
  { value: 'button', label: 'Reply buttons (max 3)' },
  { value: 'list', label: 'List menu' },
  { value: 'cta_url', label: 'Call-to-action (URL button)' },
  { value: 'flow', label: 'Flow (native form)' },
  { value: 'product', label: 'Single product (from catalog)' },
  { value: 'product_list', label: 'Multiple products (from catalog)' },
  { value: 'carousel', label: 'Carousel (2–10 photo or video cards)' },
  { value: 'product_carousel', label: 'Product carousel (2–10 products)' },
  { value: 'catalog_message', label: 'Whole catalog (View catalog button)' },
  { value: 'location_request_message', label: 'Ask for location (one tap)' },
  { value: 'address_message', label: 'Collect delivery address (IN / SG)' },
];

export function newCardDraft(): CarouselCardDraft {
  return { mediaType: 'image', link: '', body: '', ctaText: '', ctaUrl: '', replies: ['', ''] };
}

export function newInteractiveDraft(kind: InteractiveKind = 'button'): InteractiveDraft {
  return {
    kind,
    bodyText: '',
    cards: [newCardDraft(), newCardDraft()],
    cardButtonMode: 'link',
    cardReplyCount: 1,
    catalogThumb: '',
    headerType: 'none',
    headerText: '',
    headerLink: '',
    headerFilename: '',
    footerText: '',
    addressCountry: 'IN',
    buttons: [''],
    listButton: 'Menu',
    sections: [{ title: '', rows: [{ title: '', description: '' }] }],
    ctaText: '',
    ctaUrl: '',
    flowMetaId: '',
    flowCta: 'Open form',
    flowAction: 'navigate',
    flowScreen: '',
    flowReadyMade: false,
    productIds: [''],
    productHeader: '',
  };
}

/** A stored interactive message, back in the editor. */
export function draftFromInteractive(i: WaStoredInteractive): InteractiveDraft {
  const d = newInteractiveDraft(i.kind);
  d.bodyText = i.bodyText ?? '';
  if (i.header) {
    d.headerType = i.header.type;
    d.headerText = i.header.text ?? '';
    d.headerLink = i.header.link ?? '';
    d.headerFile = i.header.file;
    d.headerMediaId = i.header.id;
    d.headerMediaName = i.header.id ? i.header.filename || 'Uploaded file' : undefined;
    d.headerFilename = i.header.filename ?? '';
  }
  d.footerText = i.footerText ?? '';
  if (i.addressCountry) d.addressCountry = i.addressCountry;
  if (i.buttons?.length) d.buttons = i.buttons.map((b) => b.title);
  if (i.listButton) d.listButton = i.listButton;
  if (i.sections?.length) {
    d.sections = i.sections.map((s) => ({
      title: s.title ?? '',
      rows: s.rows.map((r) => ({ title: r.title, description: r.description ?? '' })),
    }));
  }
  d.ctaText = i.ctaText ?? '';
  d.ctaUrl = i.ctaUrl ?? '';
  d.flowMetaId = i.flowId ?? '';
  d.flowCta = i.flowCta ?? 'Open form';
  d.flowAction = i.flowAction ?? 'navigate';
  d.flowScreen = i.flowScreen ?? '';
  if (i.kind === 'product' && i.productRetailerId) d.productIds = [i.productRetailerId];
  if (i.kind === 'product_list' && i.productSections?.length) {
    d.productIds = i.productSections.flatMap((s) => s.productRetailerIds);
  }
  if (i.kind === 'product_carousel' && i.carouselProductIds?.length) {
    d.productIds = [...i.carouselProductIds];
  }
  d.productHeader = i.headerText ?? '';
  d.catalogThumb = i.thumbnailRetailerId ?? '';
  if (i.cards?.length) {
    d.cards = i.cards.map((c) => ({
      mediaType: c.header.type,
      link: c.header.link ?? '',
      file: c.header.file,
      mediaId: c.header.id,
      mediaName: c.header.id ? 'Uploaded file' : undefined,
      body: c.body ?? '',
      ctaText: c.cta?.text ?? '',
      ctaUrl: c.cta?.url ?? '',
      replies: [c.buttons?.[0]?.title ?? '', c.buttons?.[1]?.title ?? ''],
    }));
    const withReplies = i.cards[0]?.buttons?.length ?? 0;
    d.cardButtonMode = withReplies > 0 ? 'reply' : 'link';
    d.cardReplyCount = withReplies > 1 ? 2 : 1;
  }
  return d;
}

const HTTP = /^https?:\/\//i;

/**
 * The message the draft describes, or what is missing from it. The same checks
 * the composer ran before a send (Meta's own rules), so a reply saved here is
 * not refused when it goes out.
 */
export function interactiveFromDraft(
  d: InteractiveDraft,
): { value: WaStoredInteractive; error?: never } | { value?: never; error: string } {
  const fail = (error: string) => ({ error });
  const kind = d.kind;
  const bodyText = d.bodyText.trim();
  if (!bodyText) return fail('Write the message text');
  const headerAllowed =
    kind === 'button' || kind === 'cta_url' || kind === 'flow' || kind === 'list';
  const footerAllowed =
    kind !== 'location_request_message' &&
    kind !== 'address_message' &&
    kind !== 'carousel' &&
    kind !== 'product_carousel';

  let header: WaStoredInteractive['header'];
  if (headerAllowed && d.headerType !== 'none') {
    if (d.headerType === 'text') {
      if (d.headerText.trim()) header = { type: 'text', text: d.headerText.trim() };
    } else if (kind !== 'list') {
      if (d.headerFile || d.headerMediaId) {
        header = {
          type: d.headerType,
          ...(d.headerFile ? { file: d.headerFile } : { id: d.headerMediaId }),
          ...(d.headerType === 'document' && d.headerFilename.trim()
            ? { filename: d.headerFilename.trim() }
            : {}),
        };
      } else if (d.headerLink.trim()) {
        if (!HTTP.test(d.headerLink.trim())) {
          return fail('Enter a valid header media URL starting with https://');
        }
        header = {
          type: d.headerType,
          link: d.headerLink.trim(),
          ...(d.headerType === 'document' && d.headerFilename.trim()
            ? { filename: d.headerFilename.trim() }
            : {}),
        };
      } else {
        return fail('Upload the header file, or give its address');
      }
    }
  }
  const footer = footerAllowed && d.footerText.trim() ? d.footerText.trim() : undefined;
  const extras = { ...(header ? { header } : {}), ...(footer ? { footerText: footer } : {}) };

  switch (kind) {
    case 'location_request_message':
      return { value: { kind, bodyText } };
    case 'address_message':
      return { value: { kind, bodyText, addressCountry: d.addressCountry } };
    case 'button': {
      const buttons = d.buttons
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 3)
        .map((title, i) => ({ id: `btn_${i + 1}`, title }));
      if (buttons.length === 0) return fail('Add at least one button');
      return { value: { kind, bodyText, buttons, ...extras } };
    }
    case 'cta_url':
      if (!d.ctaText.trim()) return fail('Button label is required');
      if (!HTTP.test(d.ctaUrl.trim())) return fail('Enter a valid URL starting with https://');
      return {
        value: { kind, bodyText, ctaText: d.ctaText.trim(), ctaUrl: d.ctaUrl.trim(), ...extras },
      };
    case 'carousel': {
      if (d.cards.length < 2 || d.cards.length > 10) return fail('A carousel has 2 to 10 cards');
      const cards: NonNullable<WaStoredInteractive['cards']> = [];
      for (let i = 0; i < d.cards.length; i += 1) {
        const c = d.cards[i];
        const n = i + 1;
        if (!c.file && !c.mediaId && !/^https:\/\//i.test(c.link.trim())) {
          return fail(`Card ${n}: upload the photo or video, or give its address (https://…)`);
        }
        if (c.body.length > 160) return fail(`Card ${n}: the caption is over 160 characters`);
        if (d.cardButtonMode === 'link') {
          if (!c.ctaText.trim()) return fail(`Card ${n}: the button needs a label`);
          if (!HTTP.test(c.ctaUrl.trim())) {
            return fail(`Card ${n}: the button needs a link starting with https://`);
          }
        } else if (c.replies.slice(0, d.cardReplyCount).some((t) => !t.trim())) {
          return fail(
            `Card ${n}: fill in ${d.cardReplyCount === 1 ? 'its button' : 'both buttons'} — every card needs the same number`,
          );
        }
        cards.push({
          header: c.file
            ? { type: c.mediaType, file: c.file }
            : c.mediaId
              ? { type: c.mediaType, id: c.mediaId }
              : { type: c.mediaType, link: c.link.trim() },
          ...(c.body.trim() ? { body: c.body.trim() } : {}),
          ...(d.cardButtonMode === 'link'
            ? { cta: { text: c.ctaText.trim(), url: c.ctaUrl.trim() } }
            : {
                buttons: c.replies.slice(0, d.cardReplyCount).map((title, j) => ({
                  id: `card_${i + 1}_btn_${j + 1}`,
                  title: title.trim(),
                })),
              }),
        });
      }
      return { value: { kind, bodyText, cards } };
    }
    case 'product_carousel': {
      const ids = d.productIds.map((p) => p.trim()).filter(Boolean);
      if (ids.length < 2 || ids.length > 10) {
        return fail('A product carousel shows 2 to 10 products');
      }
      return { value: { kind, bodyText, carouselProductIds: ids } };
    }
    case 'catalog_message':
      return {
        value: {
          kind,
          bodyText,
          ...(d.catalogThumb.trim() ? { thumbnailRetailerId: d.catalogThumb.trim() } : {}),
          ...extras,
        },
      };
    case 'product':
    case 'product_list': {
      const ids = d.productIds.map((p) => p.trim()).filter(Boolean);
      if (ids.length === 0) return fail('Add at least one product id from your catalog');
      return {
        value: {
          kind,
          bodyText,
          ...(kind === 'product'
            ? { productRetailerId: ids[0] }
            : {
                productSections: [{ productRetailerIds: ids }],
                ...(d.productHeader.trim() ? { headerText: d.productHeader.trim() } : {}),
              }),
          ...(footer ? { footerText: footer } : {}),
        },
      };
    }
    case 'flow':
      if (!d.flowMetaId) return fail('Pick a flow');
      if (!d.flowCta.trim()) return fail('Button label is required');
      return {
        value: {
          kind,
          bodyText,
          flowId: d.flowMetaId,
          flowCta: d.flowCta.trim() || 'Open',
          // No token: the server mints one per send that names the flow
          ...(d.flowReadyMade ? {} : { flowAction: d.flowAction }),
          ...(!d.flowReadyMade && d.flowAction === 'navigate' && d.flowScreen.trim()
            ? { flowScreen: d.flowScreen.trim() }
            : {}),
          ...extras,
        },
      };
    case 'list': {
      // Row ids are numbered across the WHOLE list: Meta requires them unique
      // per message, and per-section numbering would repeat `row_1`
      let rowId = 0;
      const sections = d.sections
        .map((sec) => ({ title: sec.title.trim(), rows: sec.rows.filter((r) => r.title.trim()) }))
        .filter((sec) => sec.rows.length > 0)
        .map((sec) => ({
          ...(sec.title ? { title: sec.title } : {}),
          rows: sec.rows.map((row) => ({
            id: `row_${++rowId}`,
            title: row.title.trim(),
            ...(row.description.trim() ? { description: row.description.trim() } : {}),
          })),
        }));
      if (sections.length === 0) return fail('Add at least one list item');
      // Meta refuses an untitled section once a list has more than one
      if (sections.length > 1 && sections.some((s) => !s.title)) {
        return fail('Name every section — a list with more than one needs titles');
      }
      return {
        value: { kind, bodyText, listButton: d.listButton.trim() || 'Menu', sections, ...extras },
      };
    }
    default:
      return fail('Choose what kind of message this is');
  }
}

/** One uploaded file: its name, a thumbnail when it is one of our photos, and a remove button. */
export function UploadedFile({
  file,
  name,
  onRemove,
}: {
  file?: WaStoredFile;
  name?: string;
  onRemove: () => void;
}) {
  const label = file?.filename ?? name ?? 'Uploaded file';
  return (
    <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] p-1.5">
      {file?.mime.startsWith('image/') ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={autoMediaSrc(file)} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
      ) : (
        <Paperclip className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1 truncate text-xs text-[var(--text)]">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${label}`}
        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--error)]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/** Where an upload goes: our store for an automatic reply, or Meta for a chat. */
export type MediaTarget = { area: WaAutoMediaArea } | { conversationId: string };

/** What an upload became: one of our files, or a Meta media id. */
export type UploadedMedia =
  | { file: WaStoredFile; mediaId?: never; name: string }
  | { file?: never; mediaId: string; name: string };

/** "Upload a file" for a header or a card. */
export function UploadButton({
  target,
  accept,
  label,
  onUploaded,
}: {
  target: MediaTarget;
  accept: string;
  label: string;
  onUploaded: (upload: UploadedMedia) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [pct, setPct] = useState<number | null>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={accept}
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setPct(0);
          try {
            if ('area' in target) {
              const stored = await svc.uploadAutoMedia(target.area, file, setPct);
              onUploaded({
                file: {
                  key: stored.key,
                  mime: stored.mime,
                  filename: stored.filename,
                  size: stored.size,
                },
                name: stored.filename,
              });
            } else {
              const mediaId = await svc.uploadMedia(file, target.conversationId);
              if (!mediaId) throw new Error('The file could not be uploaded');
              onUploaded({ mediaId, name: file.name });
            }
          } catch (err) {
            showToast.error(errorMessage(err, 'The file could not be uploaded'));
          } finally {
            setPct(null);
          }
        }}
      />
      <button
        type="button"
        onClick={() => ref.current?.click()}
        disabled={pct !== null}
        className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)] disabled:opacity-60"
      >
        <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
        {pct !== null ? `${pct}%` : label}
      </button>
    </>
  );
}

const HEADER_ACCEPT = {
  image: 'image/jpeg,image/png',
  video: 'video/mp4,video/3gpp',
  document: '*/*',
} as const;

export default function InteractiveEditor({
  value: d,
  onChange,
  mediaTarget,
  kinds,
}: {
  value: InteractiveDraft;
  onChange: (draft: InteractiveDraft) => void;
  /**
   * Where an uploaded header or card goes: our store for an automatic reply
   * (`{ area }`), or Meta for a chat (`{ conversationId }`). Without it, media
   * is linked by its address only.
   */
  mediaTarget?: MediaTarget;
  /** The kinds offered (all by default) */
  kinds?: InteractiveKind[];
}) {
  const set = (patch: Partial<InteractiveDraft>) => onChange({ ...d, ...patch });
  const patchCard = (i: number, patch: Partial<CarouselCardDraft>) =>
    set({ cards: d.cards.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const kind = d.kind;
  // In a chat, the tracked links are read with the inbox
  const inChat = !!mediaTarget && 'conversationId' in mediaTarget;

  // Published flows, plus drafts for trying a form on your own phone first
  const { data: flowsData } = useQuery({
    queryKey: ['wa-flows'],
    queryFn: () => svc.listFlows(),
    enabled: kind === 'flow',
  });
  const sendableFlows = (flowsData?.data ?? []).filter(
    (f) => f.status === 'PUBLISHED' || f.status === 'DRAFT',
  );
  const pickedFlow = sendableFlows.find((f) => f.metaId === d.flowMetaId);

  const headerAllowed =
    kind === 'button' || kind === 'cta_url' || kind === 'flow' || kind === 'list';
  const headerTextOnly = kind === 'list';
  const footerAllowed =
    kind !== 'location_request_message' &&
    kind !== 'address_message' &&
    kind !== 'carousel' &&
    kind !== 'product_carousel';
  const isProductKind =
    kind === 'product' || kind === 'product_list' || kind === 'product_carousel';
  const maxProducts = kind === 'product' ? 1 : kind === 'product_carousel' ? 10 : 30;
  const totalRows = d.sections.reduce((n, s) => n + s.rows.length, 0);
  const kindOptions = kinds
    ? INTERACTIVE_KIND_OPTIONS.filter((o) => kinds.includes(o.value))
    : INTERACTIVE_KIND_OPTIONS;

  return (
    <div className="space-y-4">
      {kindOptions.length > 1 && (
        <Select
          label="Type"
          options={kindOptions}
          value={kind}
          onChange={(v) => set({ kind: v as InteractiveKind })}
          clearable={false}
        />
      )}
      <FormattedTextarea
        label="Body text"
        inChat={inChat}
        value={d.bodyText}
        onChange={(bodyText) => set({ bodyText })}
        rows={3}
        maxLength={1024}
      />

      {headerAllowed && (
        <div className="space-y-2">
          <Select
            label="Header (optional)"
            options={[
              { value: 'none', label: 'No header' },
              { value: 'text', label: 'Text' },
              ...(headerTextOnly
                ? []
                : [
                    { value: 'image', label: 'Image' },
                    { value: 'video', label: 'Video' },
                    { value: 'document', label: 'Document' },
                  ]),
            ]}
            value={d.headerType}
            onChange={(v) =>
              set({
                headerType: v as InteractiveDraft['headerType'],
                headerFile: undefined,
                headerMediaId: undefined,
                headerMediaName: undefined,
              })
            }
            clearable={false}
          />
          {d.headerType === 'text' && (
            <Input
              value={d.headerText}
              onChange={(e) => set({ headerText: e.target.value })}
              maxLength={60}
              placeholder="Title (≤60 chars, no formatting: WhatsApp shows a header plain)"
              aria-label="Header text"
            />
          )}
          {d.headerType !== 'none' && d.headerType !== 'text' && (
            <>
              {d.headerFile || d.headerMediaId ? (
                <UploadedFile
                  file={d.headerFile}
                  name={d.headerMediaName}
                  onRemove={() =>
                    set({
                      headerFile: undefined,
                      headerMediaId: undefined,
                      headerMediaName: undefined,
                    })
                  }
                />
              ) : (
                <div className="flex gap-2">
                  <Input
                    type="url"
                    value={d.headerLink}
                    onChange={(e) => set({ headerLink: e.target.value })}
                    placeholder="https://example.com/file"
                    aria-label="Header file address"
                  />
                  {mediaTarget && (
                    <UploadButton
                      target={mediaTarget}
                      accept={HEADER_ACCEPT[d.headerType]}
                      label="Upload"
                      onUploaded={(up) =>
                        set({
                          headerFile: up.file,
                          headerMediaId: up.mediaId,
                          headerMediaName: up.name,
                          headerLink: '',
                          headerFilename: d.headerFilename || up.name,
                        })
                      }
                    />
                  )}
                </div>
              )}
              {d.headerType === 'document' && (
                <Input
                  value={d.headerFilename}
                  onChange={(e) => set({ headerFilename: e.target.value })}
                  placeholder="File name the customer sees (optional)"
                  aria-label="Document file name"
                />
              )}
            </>
          )}
        </div>
      )}

      {footerAllowed && (
        <FormattedTextarea
          label="Footer (optional)"
          inChat={inChat}
          value={d.footerText}
          onChange={(footerText) => set({ footerText })}
          singleLine
          maxLength={60}
          placeholder="Small print under the message"
        />
      )}

      {kind === 'location_request_message' ? (
        <p className="text-[11px] text-[var(--text-muted)]">
          WhatsApp shows a Send location button. The customer&apos;s pin comes back as a normal
          location message in this thread.
        </p>
      ) : kind === 'address_message' ? (
        <div className="space-y-2">
          <Select
            label="Country"
            options={[
              { value: 'IN', label: 'India' },
              { value: 'SG', label: 'Singapore' },
            ]}
            value={d.addressCountry}
            onChange={(v) => set({ addressCountry: v as 'IN' | 'SG' })}
            clearable={false}
          />
          <p className="text-[11px] text-[var(--text-muted)]">
            WhatsApp shows its own address form. Meta supports this in India and Singapore only; the
            submitted address arrives as a form response on this thread.
          </p>
        </div>
      ) : kind === 'carousel' ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Select
              label="Buttons on each card"
              options={[
                { value: 'link', label: 'One link button' },
                { value: 'reply', label: 'Quick replies' },
              ]}
              value={d.cardButtonMode}
              onChange={(v) => set({ cardButtonMode: v as 'link' | 'reply' })}
              clearable={false}
            />
            {d.cardButtonMode === 'reply' && (
              <Select
                label="Replies per card"
                options={[
                  { value: '1', label: '1' },
                  { value: '2', label: '2' },
                ]}
                value={String(d.cardReplyCount)}
                onChange={(v) => set({ cardReplyCount: v === '2' ? 2 : 1 })}
                clearable={false}
              />
            )}
          </div>
          {d.cards.map((card, i) => (
            <div key={i} className="space-y-2 rounded-lg border border-[var(--border)] p-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[var(--text-muted)]">Card {i + 1}</p>
                {d.cards.length > 2 && (
                  <button
                    type="button"
                    onClick={() => set({ cards: d.cards.filter((_, j) => j !== i) })}
                    aria-label={`Remove card ${i + 1}`}
                    className="text-[var(--text-muted)] hover:text-[var(--error)]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-[7rem_1fr] gap-2">
                <Select
                  options={[
                    { value: 'image', label: 'Photo' },
                    { value: 'video', label: 'Video' },
                  ]}
                  value={card.mediaType}
                  onChange={(v) =>
                    patchCard(i, {
                      mediaType: v as 'image' | 'video',
                      file: undefined,
                      mediaId: undefined,
                      mediaName: undefined,
                    })
                  }
                  clearable={false}
                  aria-label={`Card ${i + 1} media type`}
                />
                {card.file || card.mediaId ? (
                  <UploadedFile
                    file={card.file}
                    name={card.mediaName}
                    onRemove={() =>
                      patchCard(i, { file: undefined, mediaId: undefined, mediaName: undefined })
                    }
                  />
                ) : (
                  <div className="flex min-w-0 gap-2">
                    <Input
                      type="url"
                      value={card.link}
                      onChange={(e) => patchCard(i, { link: e.target.value })}
                      placeholder="https://example.com/photo.jpg"
                      aria-label={`Card ${i + 1} ${card.mediaType === 'image' ? 'photo' : 'video'} address`}
                    />
                    {mediaTarget && (
                      <UploadButton
                        target={mediaTarget}
                        accept={HEADER_ACCEPT[card.mediaType]}
                        label="Upload"
                        onUploaded={(up) =>
                          patchCard(i, {
                            file: up.file,
                            mediaId: up.mediaId,
                            mediaName: up.name,
                            link: '',
                          })
                        }
                      />
                    )}
                  </div>
                )}
              </div>
              <FormattedTextarea
                inChat={inChat}
                value={card.body}
                onChange={(body) => patchCard(i, { body })}
                maxLength={160}
                rows={2}
                placeholder="Caption (optional, up to 160 characters)"
              />
              {d.cardButtonMode === 'link' ? (
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    value={card.ctaText}
                    onChange={(e) => patchCard(i, { ctaText: e.target.value })}
                    maxLength={20}
                    placeholder="Button label"
                    aria-label={`Card ${i + 1} button label`}
                  />
                  <Input
                    type="url"
                    value={card.ctaUrl}
                    onChange={(e) => patchCard(i, { ctaUrl: e.target.value })}
                    placeholder="https://…"
                    aria-label={`Card ${i + 1} button link`}
                    rightIcon={
                      <TrackedLinkPicker
                        inChat={inChat}
                        onInsert={(url) => patchCard(i, { ctaUrl: url })}
                      />
                    }
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {card.replies.slice(0, d.cardReplyCount).map((t, j) => (
                    <Input
                      key={j}
                      value={t}
                      onChange={(e) => {
                        const replies: [string, string] = [...card.replies];
                        replies[j] = e.target.value;
                        patchCard(i, { replies });
                      }}
                      maxLength={20}
                      placeholder={`Reply ${j + 1}`}
                      aria-label={`Card ${i + 1} reply ${j + 1}`}
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
          {d.cards.length < 10 && (
            <button
              type="button"
              onClick={() => set({ cards: [...d.cards, newCardDraft()] })}
              className="text-xs font-medium text-[var(--primary)]"
            >
              + Add card
            </button>
          )}
          <p className="text-[11px] text-[var(--text-muted)]">
            The customer swipes through the cards, each with the same buttons.
            {mediaTarget
              ? ' Upload each photo or video, or give its public https address.'
              : ' WhatsApp needs a public https address for each photo or video.'}
          </p>
        </div>
      ) : kind === 'catalog_message' ? (
        <div className="space-y-2">
          <Input
            label="Cover product (optional)"
            value={d.catalogThumb}
            onChange={(e) => set({ catalogThumb: e.target.value })}
            placeholder="Retailer ID, e.g. SKU-1234"
          />
          <p className="text-[11px] text-[var(--text-muted)]">
            Opens the whole catalog behind a View catalog button. Without a cover product, WhatsApp
            shows the first product&apos;s photo.
          </p>
        </div>
      ) : isProductKind ? (
        <div className="space-y-2">
          {kind === 'product_list' && (
            <Input
              label="Header"
              value={d.productHeader}
              onChange={(e) => set({ productHeader: e.target.value })}
              placeholder="Our products"
            />
          )}
          <p className="text-xs font-semibold text-[var(--text-muted)]">
            {kind === 'product'
              ? 'Product'
              : kind === 'product_carousel'
                ? 'Products (2 to 10, one card each)'
                : 'Products'}
          </p>
          {(kind === 'product' ? d.productIds.slice(0, 1) : d.productIds).map((id, i) => (
            <div key={i} className="flex gap-2">
              <Input
                value={id}
                onChange={(e) =>
                  set({ productIds: d.productIds.map((p, j) => (j === i ? e.target.value : p)) })
                }
                placeholder="Retailer ID, e.g. SKU-1234"
                aria-label={`Product ${i + 1}`}
              />
              {kind !== 'product' && d.productIds.length > 1 && (
                <button
                  type="button"
                  onClick={() => set({ productIds: d.productIds.filter((_, j) => j !== i) })}
                  aria-label={`Remove product ${i + 1}`}
                  className="text-[var(--text-muted)] hover:text-[var(--error)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          {kind !== 'product' && d.productIds.length < maxProducts && (
            <button
              type="button"
              onClick={() => set({ productIds: [...d.productIds, ''] })}
              className="text-xs font-medium text-[var(--primary)]"
            >
              + Add product
            </button>
          )}
          <p className="text-[11px] text-[var(--text-muted)]">
            Sent from the catalog bound to the number under Settings → Catalog and cart.
          </p>
        </div>
      ) : kind === 'flow' ? (
        <div className="space-y-2">
          <Select
            label="Flow"
            options={sendableFlows.map((f) => ({
              value: f.metaId,
              label: f.status === 'DRAFT' ? `${f.name} (draft, for testing)` : f.name,
            }))}
            value={d.flowMetaId}
            onChange={(v) => {
              const flow = sendableFlows.find((f) => f.metaId === v);
              set({ flowMetaId: v, flowReadyMade: !!flow?.dataSource });
            }}
            placeholder={sendableFlows.length ? 'Select a flow' : 'No flows yet'}
            disabled={sendableFlows.length === 0}
          />
          <Input
            label="Button label"
            value={d.flowCta}
            onChange={(e) => set({ flowCta: e.target.value })}
            maxLength={30}
            placeholder="e.g. Book a slot"
          />
          {/* Read from the picked flow too: a saved reply opened again starts
              without the flag (the server sends a ready-made form right anyway) */}
          {d.flowReadyMade || pickedFlow?.dataSource ? (
            <p className="text-[11px] text-[var(--text-muted)]">
              A ready-made form: it opens on the screen Hire Adda prepares for this customer.
            </p>
          ) : (
            <>
              <Select
                label="Action"
                options={[
                  { value: 'navigate', label: 'Navigate (static flow)' },
                  { value: 'data_exchange', label: 'Data exchange (endpoint-backed)' },
                ]}
                value={d.flowAction}
                onChange={(v) => set({ flowAction: v as 'navigate' | 'data_exchange' })}
                clearable={false}
              />
              {d.flowAction === 'navigate' && (
                <Input
                  label="First screen (optional)"
                  value={d.flowScreen}
                  onChange={(e) => set({ flowScreen: e.target.value })}
                  placeholder="Screen id from the flow JSON, e.g. WELCOME"
                />
              )}
            </>
          )}
          <p className="text-[11px] text-[var(--text-muted)]">
            {pickedFlow?.status === 'DRAFT'
              ? 'A draft is for testing: send it to your own number, then publish it under Flows.'
              : 'Manage flows under Flows.'}
          </p>
        </div>
      ) : kind === 'cta_url' ? (
        <div className="space-y-2">
          <Input
            label="Button label"
            value={d.ctaText}
            onChange={(e) => set({ ctaText: e.target.value })}
            maxLength={20}
            placeholder="e.g. Visit website"
          />
          <Input
            label="URL"
            type="url"
            value={d.ctaUrl}
            onChange={(e) => set({ ctaUrl: e.target.value })}
            placeholder="https://example.com"
            // A tracked link counts the button's clicks, each credited to its clicker
            rightIcon={
              <TrackedLinkPicker inChat={inChat} onInsert={(url) => set({ ctaUrl: url })} />
            }
          />
        </div>
      ) : kind === 'button' ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--text-muted)]">Buttons</p>
          {d.buttons.map((b, i) => (
            <div key={i} className="flex gap-2">
              <Input
                value={b}
                onChange={(e) =>
                  set({ buttons: d.buttons.map((x, j) => (j === i ? e.target.value : x)) })
                }
                maxLength={20}
                placeholder={`Button ${i + 1} (≤20 chars)`}
                aria-label={`Button ${i + 1}`}
              />
              {d.buttons.length > 1 && (
                <button
                  type="button"
                  onClick={() => set({ buttons: d.buttons.filter((_, j) => j !== i) })}
                  aria-label={`Remove button ${i + 1}`}
                  className="text-[var(--text-muted)] hover:text-[var(--error)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          {d.buttons.length < 3 && (
            <button
              type="button"
              onClick={() => set({ buttons: [...d.buttons, ''] })}
              className="text-xs font-medium text-[var(--primary)]"
            >
              + Add button
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <Input
            label="Menu button label"
            value={d.listButton}
            onChange={(e) => set({ listButton: e.target.value })}
            maxLength={20}
          />
          <p className="text-xs font-semibold text-[var(--text-muted)]">
            Sections <span className="font-normal">({totalRows}/10 items)</span>
          </p>
          {d.sections.map((section, si) => (
            <div key={si} className="space-y-2 rounded-lg border border-[var(--border)] p-2">
              <div className="flex gap-2">
                <Input
                  value={section.title}
                  onChange={(e) =>
                    set({
                      sections: d.sections.map((s, j) =>
                        j === si ? { ...s, title: e.target.value } : s,
                      ),
                    })
                  }
                  maxLength={24}
                  placeholder={
                    d.sections.length > 1
                      ? `Section ${si + 1} title (required)`
                      : 'Section title (optional)'
                  }
                  aria-label={`Section ${si + 1} title`}
                />
                {d.sections.length > 1 && (
                  <button
                    type="button"
                    onClick={() => set({ sections: d.sections.filter((_, j) => j !== si) })}
                    aria-label={`Remove section ${si + 1}`}
                    className="text-[var(--text-muted)] hover:text-[var(--error)]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              {section.rows.map((row, i) => (
                <div key={i} className="flex gap-2 pl-3">
                  <div className="grid min-w-0 flex-1 gap-1.5 sm:grid-cols-2">
                    <Input
                      value={row.title}
                      onChange={(e) =>
                        set({
                          sections: d.sections.map((s, j) =>
                            j === si
                              ? {
                                  ...s,
                                  rows: s.rows.map((r, k) =>
                                    k === i ? { ...r, title: e.target.value } : r,
                                  ),
                                }
                              : s,
                          ),
                        })
                      }
                      maxLength={24}
                      placeholder={`Item ${i + 1} title`}
                      aria-label={`Section ${si + 1} item ${i + 1} title`}
                    />
                    <Input
                      value={row.description}
                      onChange={(e) =>
                        set({
                          sections: d.sections.map((s, j) =>
                            j === si
                              ? {
                                  ...s,
                                  rows: s.rows.map((r, k) =>
                                    k === i ? { ...r, description: e.target.value } : r,
                                  ),
                                }
                              : s,
                          ),
                        })
                      }
                      maxLength={72}
                      placeholder="Description (optional)"
                      aria-label={`Section ${si + 1} item ${i + 1} description`}
                    />
                  </div>
                  {totalRows > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const rows = section.rows.filter((_, k) => k !== i);
                        // Meta refuses a section with no rows: the last row takes its section
                        set({
                          sections:
                            rows.length === 0
                              ? d.sections.filter((_, j) => j !== si)
                              : d.sections.map((s, j) => (j === si ? { ...s, rows } : s)),
                        });
                      }}
                      aria-label={`Remove item ${i + 1}`}
                      className="text-[var(--text-muted)] hover:text-[var(--error)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
              {/* Meta's cap of 10 rows is on the whole list, not per section. */}
              {totalRows < 10 && (
                <button
                  type="button"
                  onClick={() =>
                    set({
                      sections: d.sections.map((s, j) =>
                        j === si ? { ...s, rows: [...s.rows, { title: '', description: '' }] } : s,
                      ),
                    })
                  }
                  className="pl-3 text-xs font-medium text-[var(--primary)]"
                >
                  + Add item
                </button>
              )}
            </div>
          ))}
          {d.sections.length < 10 && totalRows < 10 && (
            <button
              type="button"
              onClick={() =>
                set({
                  sections: [...d.sections, { title: '', rows: [{ title: '', description: '' }] }],
                })
              }
              className="text-xs font-medium text-[var(--primary)]"
            >
              + Add section
            </button>
          )}
        </div>
      )}
    </div>
  );
}
