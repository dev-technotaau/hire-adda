/**
 * Any WhatsApp message, as an automatic reply holds it: the types and the pure
 * helpers (no database, no Graph), shared by the services that save replies and
 * the one that sends them (whatsapp-reply-content.service).
 *
 * The welcome and away messages, FAQ answers, saved replies, keyword rule
 * replies and bot steps were text only, while WhatsApp lets a reply be a photo,
 * a video, a voice note, a document or a sticker with its caption, buttons or a
 * list, a link button, a WhatsApp Flow, a location request, a location, contact
 * cards or a template. Each of those now stores one of these in a JSON column
 * beside its old text column, which keeps the plain-text form.
 */

/** One of our files an automatic reply sends (a WaAutoMedia row). */
export interface StoredFileRef {
  key: string;
  mime: string;
  filename: string;
  size: number;
}

export type ReplyMediaKind = 'image' | 'video' | 'audio' | 'document' | 'sticker';

/** A header above an interactive prompt, as stored: may be one of our files. */
export interface StoredInteractiveHeader {
  type: 'text' | 'image' | 'video' | 'document';
  text?: string;
  link?: string;
  id?: string;
  filename?: string;
  file?: StoredFileRef;
}

/** One carousel card, as stored. */
export interface StoredCarouselCard {
  header: { type: 'image' | 'video'; link?: string; id?: string; file?: StoredFileRef };
  body?: string;
  buttons?: Array<{ id: string; title: string }>;
  cta?: { text: string; url: string };
}

/**
 * An interactive message as stored: the send route's input (whatsapp-send
 * InteractiveInput) without a quote or a per-send token, whose media header and
 * cards may be our own files.
 */
export interface StoredInteractive {
  kind:
    | 'button'
    | 'list'
    | 'cta_url'
    | 'flow'
    | 'product'
    | 'product_list'
    | 'location_request_message'
    | 'address_message'
    | 'carousel'
    | 'product_carousel'
    | 'catalog_message';
  bodyText: string;
  header?: StoredInteractiveHeader;
  footerText?: string;
  cards?: StoredCarouselCard[];
  carouselProductIds?: string[];
  thumbnailRetailerId?: string;
  addressCountry?: 'IN' | 'SG';
  buttons?: Array<{ id: string; title: string }>;
  listButton?: string;
  sections?: Array<{
    title?: string;
    rows: Array<{ id: string; title: string; description?: string }>;
  }>;
  ctaText?: string;
  ctaUrl?: string;
  flowId?: string;
  flowCta?: string;
  flowAction?: string;
  flowScreen?: string;
  flowActionPayload?: Record<string, unknown>;
  catalogId?: string;
  productRetailerId?: string;
  productSections?: Array<{ title?: string; productRetailerIds: string[] }>;
  headerText?: string;
}

export type WaReplyContent =
  | { type: 'text'; text: string }
  | {
      type: 'media';
      kind: ReplyMediaKind;
      file?: StoredFileRef;
      link?: string;
      caption?: string;
      /** A document's name as the customer sees it */
      filename?: string;
    }
  | { type: 'interactive'; interactive: StoredInteractive }
  | { type: 'location'; latitude: number; longitude: number; name?: string; address?: string }
  | { type: 'contacts'; contacts: Array<Record<string, unknown>> }
  | {
      type: 'template';
      templateId: string;
      /** Each body variable: a contact field (`name`, `phone`, an attribute) or literal text */
      variables?: string[];
    };

const REPLY_TYPES = ['text', 'media', 'interactive', 'location', 'contacts', 'template'];

const MEDIA_LABEL: Record<ReplyMediaKind, string> = {
  image: 'Photo',
  video: 'Video',
  audio: 'Audio',
  document: 'Document',
  sticker: 'Sticker',
};

/** Read a stored column back as reply content, or null for anything else. */
export function readReplyContent(raw: unknown): WaReplyContent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const type = (raw as { type?: unknown }).type;
  return typeof type === 'string' && REPLY_TYPES.includes(type) ? (raw as WaReplyContent) : null;
}

/**
 * The plain-text form of a reply: its text, caption or body, else what it is
 * ("Photo", "Location"). Stored in the text column beside the content, so lists,
 * previews and anything reading the text alone still have something to show.
 */
export function replyContentText(content: WaReplyContent): string {
  switch (content.type) {
    case 'text':
      return content.text;
    case 'media':
      return (
        content.caption?.trim() ||
        (content.kind === 'document' ? content.filename || content.file?.filename : '') ||
        MEDIA_LABEL[content.kind]
      );
    case 'interactive':
      return content.interactive.bodyText;
    case 'location':
      return content.name || content.address || 'Location';
    case 'contacts': {
      const first = content.contacts[0] as { name?: { formatted_name?: string } } | undefined;
      return first?.name?.formatted_name ? `Contact: ${first.name.formatted_name}` : 'Contact card';
    }
    case 'template':
      return 'Template';
    default:
      return '';
  }
}

/**
 * What a reply's text column and content column hold: text alone keeps the
 * content column empty (the old path), anything else keeps both.
 */
export function splitReplyContent(content: WaReplyContent | null | undefined): {
  text: string | null;
  content: WaReplyContent | null;
} {
  if (!content) return { text: null, content: null };
  if (content.type === 'text') return { text: content.text, content: null };
  return { text: replyContentText(content).slice(0, 4096), content };
}

/** Every file of ours a reply sends. */
export function replyContentFiles(content: WaReplyContent | null | undefined): StoredFileRef[] {
  if (!content) return [];
  if (content.type === 'media') return content.file ? [content.file] : [];
  if (content.type !== 'interactive') return [];
  const files: StoredFileRef[] = [];
  if (content.interactive.header?.file) files.push(content.interactive.header.file);
  for (const card of content.interactive.cards ?? []) {
    if (card.header.file) files.push(card.header.file);
  }
  return files;
}

/** One reply, or several parts of one owner (a bot step's message and its menu header). */
export type ContentList =
  | WaReplyContent
  | null
  | undefined
  | Array<WaReplyContent | null | undefined>;

/** The files of everything in a content list. */
export function contentListFiles(contents: ContentList): StoredFileRef[] {
  return (Array.isArray(contents) ? contents : [contents]).flatMap((c) => replyContentFiles(c));
}

/** A lone file (a menu header's), as reply content, so its ownership is tracked the same way. */
export function fileAsContent(file: StoredFileRef | null | undefined): WaReplyContent | null {
  return file ? { type: 'media', kind: 'document', file } : null;
}
