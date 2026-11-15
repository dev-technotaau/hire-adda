import { API } from '@/constants/api';
import type {
  WaReplyContent,
  WaReplyMediaKind,
  WaStoredFile,
  WaStoredInteractive,
} from '@/types/whatsapp';

/**
 * Rich automatic replies on the frontend: what kinds of message a reply can be,
 * its plain-text form, the checks run before it is saved, and where its files
 * are previewed. The backend's utils/wa-reply-content has the same rules.
 */

export type ReplyType = WaReplyContent['type'];

/** The kinds of message a reply can be, as the editor offers them. */
export const REPLY_TYPES: Array<{ type: ReplyType; label: string; hint: string }> = [
  { type: 'text', label: 'Text', hint: 'A message with WhatsApp formatting' },
  {
    type: 'media',
    label: 'Photo, video or file',
    hint: 'An image, video, audio, voice note, document or sticker, with a caption',
  },
  {
    type: 'interactive',
    label: 'Buttons and menus',
    hint: 'Reply buttons, a list, a link button, a form, a location request, products',
  },
  { type: 'location', label: 'Location', hint: 'A pin on the map' },
  { type: 'contacts', label: 'Contact card', hint: 'One or more contact cards' },
  { type: 'template', label: 'Template', hint: 'An approved template' },
];

export const MEDIA_KIND_LABEL: Record<WaReplyMediaKind, string> = {
  image: 'Photo',
  video: 'Video',
  audio: 'Audio',
  document: 'Document',
  sticker: 'Sticker',
};

/** WhatsApp's own limits on a file of each kind, in bytes (Meta's media guide). */
export const MEDIA_KIND_LIMIT: Record<WaReplyMediaKind, number> = {
  image: 5 * 1024 * 1024,
  video: 16 * 1024 * 1024,
  audio: 16 * 1024 * 1024,
  document: 100 * 1024 * 1024,
  sticker: 500 * 1024,
};

/** What a kind's file picker accepts. */
export const MEDIA_KIND_ACCEPT: Record<WaReplyMediaKind, string> = {
  image: 'image/jpeg,image/png',
  video: 'video/mp4,video/3gpp',
  audio: 'audio/aac,audio/amr,audio/mpeg,audio/mp4,audio/ogg',
  document: '*/*',
  sticker: 'image/webp',
};

const AUTO_MEDIA_PREFIX = 'whatsapp-auto-media/';

/** The address an automatic reply's file is previewed from (through the BFF proxy). */
export function autoMediaSrc(file: WaStoredFile): string {
  const id = file.key.startsWith(AUTO_MEDIA_PREFIX)
    ? file.key.slice(AUTO_MEDIA_PREFIX.length)
    : file.key;
  return `/api/proxy${API.SUPER_ADMIN.WA_AUTO_MEDIA(id)}`;
}

/** The plain-text form of a reply (its text, caption or body, else what it is). */
export function replyContentText(content: WaReplyContent): string {
  switch (content.type) {
    case 'text':
      return content.text;
    case 'media':
      return (
        content.caption?.trim() ||
        (content.kind === 'document' ? content.filename || content.file?.filename : '') ||
        MEDIA_KIND_LABEL[content.kind]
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

/** A reply as its stored content, or its text when it has none. */
export function contentOrText(
  content: WaReplyContent | null | undefined,
  text: string | null | undefined,
): WaReplyContent {
  return content ?? { type: 'text', text: text ?? '' };
}

/** A reply that is more than text (sent as it is, not dropped into the message box). */
export function isRichReply(content: WaReplyContent | null | undefined): boolean {
  return !!content && content.type !== 'text';
}

/** A short line naming what a reply is, for lists ("Photo · Welcome to the shop"). */
export function replyContentSummary(content: WaReplyContent): string {
  switch (content.type) {
    case 'text':
      return content.text;
    case 'media':
      return content.caption?.trim()
        ? `${MEDIA_KIND_LABEL[content.kind]} · ${content.caption.trim()}`
        : MEDIA_KIND_LABEL[content.kind];
    case 'interactive':
      return `${interactiveKindLabel(content.interactive.kind)} · ${content.interactive.bodyText}`;
    case 'location':
      return `Location · ${content.name || content.address || `${content.latitude}, ${content.longitude}`}`;
    case 'contacts':
      return replyContentText(content);
    case 'template':
      return 'Template';
    default:
      return '';
  }
}

export function interactiveKindLabel(kind: WaStoredInteractive['kind']): string {
  return (
    {
      button: 'Reply buttons',
      list: 'List',
      cta_url: 'Link button',
      flow: 'Form',
      product: 'Product',
      product_list: 'Products',
      location_request_message: 'Location request',
      address_message: 'Address request',
      carousel: 'Carousel',
      product_carousel: 'Product carousel',
      catalog_message: 'Catalog',
    } as const
  )[kind];
}

const HTTPS = /^https:\/\/\S+$/i;

/**
 * What stops a reply from being saved, in a sentence, or null. The server
 * checks the same and more; this is what the editor can say before it asks.
 */
export function replyContentProblem(content: WaReplyContent): string | null {
  switch (content.type) {
    case 'text':
      if (!content.text.trim()) return 'Write the message';
      if (content.text.length > 4096) return 'A message is 4,096 characters at most';
      return null;
    case 'media':
      if (!content.file && !content.link?.trim()) return 'Attach a file, or give its https link';
      if (content.link && !content.file && !HTTPS.test(content.link.trim())) {
        return 'The link must start with https://';
      }
      if ((content.caption ?? '').length > 1024) return 'A caption is 1,024 characters at most';
      return null;
    case 'interactive':
      if (!content.interactive.bodyText.trim()) return 'Write the message above the buttons';
      return null;
    case 'location':
      if (!Number.isFinite(content.latitude) || Math.abs(content.latitude) > 90) {
        return 'Enter a latitude between -90 and 90';
      }
      if (!Number.isFinite(content.longitude) || Math.abs(content.longitude) > 180) {
        return 'Enter a longitude between -180 and 180';
      }
      return null;
    case 'contacts':
      if (content.contacts.length === 0) return 'Add a contact card';
      return null;
    case 'template':
      if (!content.templateId) return 'Choose a template';
      return null;
    default:
      return null;
  }
}

/* ── What an editor holds for a reply ── */

/** A reply being edited: the reply (null while it is incomplete) and what is missing. */
export interface ReplyDraft {
  content: WaReplyContent | null;
  error: string | null;
}

/** A stored reply, opened in its editor: its content, or its text; nothing stored is empty. */
export function replyDraft(
  content: WaReplyContent | null | undefined,
  text: string | null | undefined,
): ReplyDraft {
  return { content: content ?? (text ? { type: 'text', text } : null), error: null };
}

/** The reply to save: null for empty text ("none"), the reply otherwise. */
export function replyOut(d: ReplyDraft): WaReplyContent | null {
  if (!d.content) return null;
  if (d.content.type === 'text' && !d.content.text.trim()) return null;
  return d.content;
}

/**
 * What stops the draft from being saved. `optional`: empty text is allowed (it
 * means "none", as for the welcome and away messages); an incomplete photo or
 * button message never is, or the half-built message would be lost.
 */
export function replyDraftError(d: ReplyDraft, optional = false): string | null {
  if (optional && (!d.content || d.content.type === 'text') && !d.error) return null;
  if (optional && d.content?.type === 'text' && !d.content.text.trim()) return null;
  return d.error;
}

/** Whether a reply is the one stored (its content, or its text alone). */
export function sameReply(
  out: WaReplyContent | null,
  content: WaReplyContent | null | undefined,
  text: string | null | undefined,
): boolean {
  const stored: WaReplyContent | null =
    content ?? (text?.trim() ? { type: 'text', text: text.trim() } : null);
  const norm = (c: WaReplyContent | null) =>
    c?.type === 'text' ? JSON.stringify({ type: 'text', text: c.text.trim() }) : JSON.stringify(c);
  return norm(out) === norm(stored);
}
