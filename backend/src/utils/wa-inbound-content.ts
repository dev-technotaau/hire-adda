/**
 * What a WhatsApp message SAYS: its type, text, structured payload and media,
 * read from Meta's webhook shape.
 *
 * Shared by every path that files a message: the customer's own messages
 * (`messages`), the replies our WhatsApp Business app sends on a coexistence
 * number (`smb_message_echoes`), the chat history imported at onboarding
 * (`history`), and the new content of an edited message (`edit.message`).
 */
import type { Prisma, WaMessageType } from '@prisma/client';
import { waInboundUnsupportedTotal } from './whatsapp-metrics';

/* eslint-disable @typescript-eslint/no-explicit-any */

const TYPE_MAP: Record<string, WaMessageType> = {
  text: 'TEXT',
  image: 'IMAGE',
  video: 'VIDEO',
  audio: 'AUDIO',
  document: 'DOCUMENT',
  sticker: 'STICKER',
  location: 'LOCATION',
  contacts: 'CONTACTS',
  interactive: 'INTERACTIVE',
  button: 'BUTTON',
  reaction: 'REACTION',
  system: 'SYSTEM',
  // A cart submitted from a catalog or product message. Without this key every
  // order fell through to UNSUPPORTED and its line items were dropped into the
  // generic payload branch, so the inbox showed an empty bubble for what is
  // literally a customer trying to buy something.
  order: 'ORDER',
};

export const mapInboundType = (t: string): WaMessageType => TYPE_MAP[t] ?? 'UNSUPPORTED';

/**
 * What WhatsApp would not hand over, by Meta's own name for it.
 *
 * Meta answers a message the Cloud API cannot deliver with `type: "unsupported"`,
 * error 131051 ("Message type unknown") and `unsupported.type` naming what the
 * customer actually sent. The content itself never arrives. Every one of these
 * used to show as the same flat "Message type unknown", so the agent could not
 * tell the customer what had not come through, nor ask for it another way.
 *
 * `label` is what the customer did, said plainly (it is also the preview and the
 * searchable text); `hint` is what the agent can do about it.
 */
export const UNSUPPORTED_KINDS: Record<string, { label: string; hint: string }> = {
  poll_creation: {
    label: 'Sent a poll',
    hint: "WhatsApp doesn't share polls with businesses. Ask the customer to type the question and its options.",
  },
  poll_update: {
    label: 'Voted in a poll',
    hint: "WhatsApp doesn't share poll votes with businesses. Ask the customer which option they chose.",
  },
  edit: {
    label: 'Edited a message',
    hint: "WhatsApp didn't share the new wording. Ask the customer what they changed.",
  },
  pin: {
    label: 'Pinned a message',
    hint: 'Pinning only changes how the chat looks on the customer’s phone. Nothing to answer.',
  },
  keep_in_chat: {
    label: 'Kept a disappearing message',
    hint: 'The customer chose to keep a disappearing message on their phone. Nothing to answer.',
  },
  group_invite: {
    label: 'Sent a group invite',
    hint: "WhatsApp doesn't share group invites with businesses. Ask the customer what the group is for.",
  },
  gif: {
    label: 'Sent a GIF',
    hint: "WhatsApp didn't pass the GIF on. Ask the customer to send it as a video if it matters.",
  },
  link_preview: {
    label: 'Sent a link with a preview',
    hint: "WhatsApp didn't pass it on. Ask the customer to paste the link as plain text.",
  },
  media_placeholder: {
    label: 'Sent a photo or video WhatsApp did not pass on',
    hint: 'View-once and expired media is not shared with businesses. Ask the customer to send it again as an ordinary photo or video.',
  },
  hsm: {
    label: 'Sent a business template message',
    hint: "WhatsApp didn't pass it on. Ask the customer to describe it or send a screenshot.",
  },
  list: {
    label: 'Sent a list message',
    hint: "WhatsApp didn't pass it on. Ask the customer to type their choice.",
  },
  button: {
    label: 'Sent a button message',
    hint: "WhatsApp didn't pass it on. Ask the customer to type their choice.",
  },
  interactive: {
    label: 'Sent an interactive message',
    hint: "WhatsApp didn't pass it on. Ask the customer to type their answer.",
  },
  product: {
    label: 'Sent a product',
    hint: "WhatsApp didn't pass the product on. Ask the customer for its name or a link.",
  },
  order: {
    label: 'Sent an order',
    hint: "WhatsApp didn't pass the order on. Ask the customer to list the items.",
  },
  location: {
    label: 'Shared their live location',
    hint: "WhatsApp doesn't share live locations with businesses. Ask the customer to send a pinned location instead.",
  },
  image: {
    label: 'Sent a photo WhatsApp did not pass on',
    hint: 'View-once photos are not shared with businesses. Ask the customer to send it again as an ordinary photo.',
  },
  video: {
    label: 'Sent a video WhatsApp did not pass on',
    hint: 'View-once and round video notes are not shared with businesses. Ask the customer to send it again as an ordinary video.',
  },
  audio: {
    label: 'Sent a voice message WhatsApp did not pass on',
    hint: 'View-once voice messages are not shared with businesses. Ask the customer to send it again.',
  },
  reaction: {
    label: 'Reacted to a message',
    hint: "WhatsApp didn't say which reaction or to which message. Nothing to answer.",
  },
  errors: {
    label: 'Sent a message WhatsApp could not deliver',
    hint: 'Ask the customer to send it again, or in another form.',
  },
};

/** Meta's 131060: a first message to a number also used in the WhatsApp Business app */
const UNAVAILABLE = {
  label: 'Sent a message that is not available yet',
  hint: 'WhatsApp holds back the first message to a number shared with the WhatsApp Business app. It shows in the app; ask the customer to send it again if you need it here.',
};

/** The description of an `unsupported` webhook (and of any type this build does not model) */
export function describeUnsupported(msg: any): {
  kind: string;
  label: string;
  hint: string;
  errorCode: number | null;
} {
  const errors = Array.isArray(msg?.errors) ? msg.errors : [];
  const errorCode = typeof errors[0]?.code === 'number' ? errors[0].code : null;
  const declared =
    typeof msg?.unsupported?.type === 'string' && msg.unsupported.type
      ? String(msg.unsupported.type)
      : null;
  if (errorCode === 131060) return { kind: declared ?? 'unavailable', errorCode, ...UNAVAILABLE };
  const kind =
    declared ?? (msg?.type === 'unsupported' ? 'errors' : String(msg?.type ?? 'unknown'));
  const known = UNSUPPORTED_KINDS[kind];
  if (known) return { kind, errorCode, ...known };
  // A kind Meta added after this list was written: say what it is called, and
  // keep Meta's own title, which is the best description there is.
  const title = typeof errors[0]?.title === 'string' ? errors[0].title : null;
  return {
    kind,
    errorCode,
    label: `Sent a ${kind.replace(/_/g, ' ')} message`,
    hint: title
      ? `WhatsApp said: “${title}”. Ask the customer to send it another way.`
      : "WhatsApp didn't pass the content on. Ask the customer to send it another way.",
  };
}

/** A product's price: Meta sends price × 1000 as an integer */
function productPrice(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n / 1000 : null;
}

export interface InboundContent {
  type: WaMessageType;
  text: string | null;
  payload: any;
  mediaId: string | null;
  mediaMime: string | null;
}

export function extractInbound(msg: any): InboundContent {
  const type = mapInboundType(msg.type);
  let text: string | null = null;
  let payload: any = null;
  let mediaId: string | null = null;
  let mediaMime: string | null = null;
  switch (msg.type) {
    case 'text':
      text = msg.text?.body ?? null;
      break;
    case 'image':
    case 'video':
    case 'audio':
    case 'document':
    case 'sticker': {
      const m = msg[msg.type] ?? {};
      mediaId = m.id ?? null;
      mediaMime = m.mime_type ?? null;
      text = m.caption ?? null;
      // `m.voice` is true for WhatsApp voice notes (recorded), absent/false for
      // audio *files* — carried through so the UI can tell them apart.
      // `m.animated` is Meta's own sticker flag and was dropped here, so nothing
      // downstream could tell an animated sticker from a static one — which is
      // exactly what decides whether the bubble may use the still derivative.
      payload = {
        filename: m.filename,
        sha256: m.sha256,
        voice: m.voice,
        ...(m.animated != null ? { animated: Boolean(m.animated) } : {}),
      };
      break;
    }
    case 'location':
      payload = msg.location;
      text = msg.location?.name ?? msg.location?.address ?? null;
      break;
    case 'contacts':
      payload = msg.contacts;
      text = '[contact card]';
      break;
    case 'interactive': {
      const i = msg.interactive ?? {};
      const reply = i.button_reply ?? i.list_reply;
      text = reply?.title ?? null;
      // WhatsApp Flows: an interactive `nfm_reply` carries the user's flow
      // submission as a JSON string in `response_json`. Parse it (best-effort)
      // and stash it on the payload so it isn't silently dropped.
      const nfm = i.nfm_reply;
      if (nfm) {
        let parsed: any = nfm.response_json ?? null;
        if (typeof parsed === 'string') {
          try {
            parsed = JSON.parse(parsed);
          } catch {
            /* keep the raw string if it isn't valid JSON */
          }
        }
        payload = { ...i, nfm_reply: { ...nfm, response_json: parsed } };
        // An address_message reply comes back through the same nfm_reply channel as
        // a Flow, and its fields sit one level down under `values`. Without this the
        // conversation list previewed a delivery address as the literal string
        // 'address_message', and the search index held nothing to find it by.
        const values = parsed && typeof parsed === 'object' ? parsed.values : null;
        if (!text && nfm.name === 'address_message' && values && typeof values === 'object') {
          const parts = [values.address, values.city, values.state, values.in_pin_code]
            .map((v: unknown) => (v == null ? '' : String(v).trim()))
            .filter(Boolean);
          text = parts.length ? `[address] ${parts.join(', ')}` : '[address]';
        }
        if (!text) text = nfm.name ?? nfm.body ?? '[flow response]';
      } else if (i.type === 'product' && i.product) {
        // The customer sent one of OUR catalogue products into the chat ("is this
        // in stock?"). It used to arrive as an interactive message nothing could
        // read, so the bubble was empty and the question had no subject.
        const p = i.product;
        const price = productPrice(p.sale_price_amount ?? p.price_amount);
        payload = {
          ...i,
          product: {
            retailerId: p.retailer_id ?? null,
            title: p.title ?? null,
            description: p.description ?? null,
            currency: p.currency_code ?? null,
            price: productPrice(p.price_amount),
            salePrice: p.sale_price_amount != null ? productPrice(p.sale_price_amount) : null,
            url: p.url ?? null,
          },
        };
        text =
          `[product] ${p.title ?? p.retailer_id ?? 'product'}` +
          (price != null ? ` · ${p.currency_code ?? ''} ${price.toFixed(2)}`.trimEnd() : '');
      } else if (i.type === 'call_permission_reply' && i.call_permission_reply) {
        const r = i.call_permission_reply;
        payload = i;
        text =
          r.response === 'accept'
            ? r.is_permanent
              ? 'Allowed calls from this business'
              : 'Allowed a call from this business'
            : 'Declined calls from this business';
      } else {
        payload = i;
      }
      break;
    }
    case 'order': {
      const order = msg.order ?? {};
      const items = Array.isArray(order.product_items) ? order.product_items : [];
      // Normalised at ingest so the inbox renderer, an export and any future
      // order integration all read the same shape rather than each re-deriving
      // it from Meta's raw keys.
      const products = items.map((it: any) => ({
        productRetailerId: it?.product_retailer_id ?? null,
        quantity: Number(it?.quantity ?? 0) || 0,
        itemPrice: Number(it?.item_price ?? 0) || 0,
        currency: it?.currency ?? null,
      }));
      const totalQty = products.reduce((n: number, p: any) => n + p.quantity, 0);
      const total = products.reduce((n: number, p: any) => n + p.quantity * p.itemPrice, 0);
      const currency = products.find((p: any) => p.currency)?.currency ?? '';
      payload = {
        catalogId: order.catalog_id ?? null,
        products,
        totalQuantity: totalQty,
        totalPrice: total,
        currency,
        note: order.text ?? null,
      };
      // `text` is what the conversation list preview and the search index read,
      // so it has to say something an operator can act on. The customer's own
      // note wins when they left one.
      const summary =
        `[order] ${totalQty} item${totalQty === 1 ? '' : 's'}` +
        (total > 0 ? ` · ${currency} ${total.toFixed(2)}` : '');
      text = order.text ? `${summary} — ${order.text}` : summary;
      break;
    }
    case 'button':
      text = msg.button?.text ?? null;
      payload = msg.button;
      break;
    case 'reaction':
      // Meta signals a REMOVED reaction with `emoji: ""`, and `'' ?? null` keeps
      // the empty string — so a removal was stored as a message with a body that
      // is present and blank, which every reader downstream treats as "has text".
      text = msg.reaction?.emoji || null;
      payload = msg.reaction;
      break;
    case 'system':
      // A number-change / user-ID notice. Meta puts the human-readable line in
      // `system.body`.
      payload = msg.system;
      text = msg.system?.body ?? 'This contact changed their phone number';
      break;
    default: {
      // Anything WhatsApp would not hand over (`type: "unsupported"`, with
      // `unsupported.type` naming it), a history `media_placeholder`, or a type
      // Meta added that this build does not model. The content never arrives, so
      // the row says WHAT the customer did and what to do about it, in words —
      // never an empty bubble, never one flat "Message type unknown".
      const d = describeUnsupported(msg);
      waInboundUnsupportedTotal.inc({ type: d.kind });
      payload = {
        unsupported: { type: d.kind, label: d.label, hint: d.hint },
        errors: msg.errors ?? null,
        ...(msg[msg.type] && msg.type !== 'unsupported' ? { raw: msg[msg.type] } : {}),
      };
      text = d.label;
    }
  }
  return { type, text, payload, mediaId, mediaMime };
}

/**
 * Everything in Meta's inbound `context` except the WAMID.
 *
 * Returns undefined when there is nothing beyond the id, so a plain reply does
 * not carry an empty object on every row — `contextWamid` alone already says
 * "this is a reply".
 */
export function inboundContextData(context: any): Prisma.InputJsonValue | undefined {
  if (!context || typeof context !== 'object') return undefined;
  const rest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(context)) {
    if (k === 'id' || v == null) continue;
    rest[k] = v;
  }
  return Object.keys(rest).length > 0 ? (rest as Prisma.InputJsonValue) : undefined;
}

/**
 * The new wording an edit carries: the body of an edited text, or the caption of
 * an edited photo, video or document. Null when the edit names neither.
 */
export function editedText(edit: any): string | null {
  const m = edit?.message;
  if (!m || typeof m !== 'object') return null;
  if (m.type === 'text') return typeof m.text?.body === 'string' ? m.text.body : null;
  const media = m[m.type];
  return typeof media?.caption === 'string' ? media.caption : null;
}
