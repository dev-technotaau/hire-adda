import net from 'net';
import { z } from 'zod';
import { WaConversationStatus, WaTemplateCategory, WaOptInStatus, Role } from '@prisma/client';
import {
  WA_PROFILE_VERTICALS,
  WA_COMMAND_MAX,
  WA_COMMAND_NAME_MAX,
  WA_COMMAND_DESCRIPTION_MAX,
  WA_ICE_BREAKER_MAX,
  WA_ICE_BREAKER_TEXT_MAX,
} from '../services/whatsapp-channel.service';
import { templateComponentsSchema, refineParameterFormat } from './whatsapp-template-components';
import { FLOW_DATA_SOURCE_KEYS } from '../services/whatsapp-flow-sources/types';
import { CAPI_EVENTS } from '../services/whatsapp-capi.service';
import {
  MM_CREATIVE_FEATURES,
  MM_PRODUCT_POLICIES,
  MM_REACH_INTERVALS,
  MM_TTL_MAX_SECONDS,
  MM_TTL_MIN_SECONDS,
  MAX_PRICE_COUNTRY_OVERRIDES_MAX,
} from '../services/whatsapp-marketing-messages.service';
import { QR_PREFILLED_MAX } from '../services/whatsapp-qr-codes.service';
import {
  WA_BOT_TRIGGER_TYPES,
  BOT_MENU_MAX_OPTIONS,
  BOT_LIST_LABEL_MAX,
  BOT_LIST_DESCRIPTION_MAX,
  BOT_LIST_BUTTON_MAX,
} from '../services/whatsapp-botflow.service';
import { WELCOME_ICE_BREAKERS_MAX } from '../services/whatsapp-welcome-sequences.service';
import {
  TEMPLATE_GROUP_DESCRIPTION_MAX,
  TEMPLATE_GROUP_NAME_MAX,
} from '../services/whatsapp-template-groups.service';

export const waSendMessageSchema = z.object({
  body: z.object({
    text: z.string().min(1).max(4096),
    // The WAMID this message quotes. validate.ts REASSIGNS req.body to the parsed
    // result, so zod's default strip silently deleted this — the reply-to feature
    // was wired end to end in the UI and died at the wire, quoting nothing.
    contextWamid: z.string().max(200).optional(),
  }),
});

export const waAssignSchema = z.object({
  body: z.object({
    assignedTo: z.string().uuid().nullable().optional(),
  }),
});

export const waStatusSchema = z.object({
  body: z.object({
    status: z.nativeEnum(WaConversationStatus),
  }),
});

export const waCreateTemplateSchema = z.object({
  body: z
    .object({
      name: z
        .string()
        .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers and underscores only')
        .max(512),
      language: z.string().min(2).max(10),
      category: z.nativeEnum(WaTemplateCategory),

      // Structurally validated rather than waved through as `any`. Every
      // structural mistake used to cost a Graph round trip and come back as a
      // prose string that mapped to no field in the wizard — while the template
      // NAME was claimed at Meta forever the moment a submission was accepted.
      components: templateComponentsSchema,

      variableSample: z.any().optional(),

      // Meta requires `parameter_format: 'NAMED'` for a template whose body uses
      // {{word}} placeholders. Without it a hand-typed {{customer_name}} was
      // submitted as a positional template and rejected.
      parameterFormat: z.enum(['POSITIONAL', 'NAMED']).optional(),

      // Meta's delivery deadline for the message (seconds), bounded per category
      // below. An OTP queued behind a rate limit used to be delivered after the
      // code had already expired.
      messageSendTtlSeconds: z.number().int().min(30).max(MM_TTL_MAX_SECONDS).optional(),

      // Marketing templates: Meta's automatic creative improvements, each opted
      // in or out (Meta's default for a template is all of them on)
      creativeFeatures: z
        .partialRecord(z.enum(MM_CREATIVE_FEATURES), z.enum(['OPT_IN', 'OPT_OUT']))
        .optional(),
    })
    .superRefine(refineParameterFormat)
    .superRefine(refineTemplateTtl),
});

/**
 * Meta's delivery-deadline range per category, in seconds: authentication 30 s
 * to 15 min, utility 30 s to 12 h, marketing 12 h to 30 days (marketing honours
 * it only when sent through the Marketing Messages API).
 */
export const TEMPLATE_TTL_BOUNDS: Record<string, [number, number]> = {
  AUTHENTICATION: [30, 900],
  UTILITY: [30, 43_200],
  MARKETING: [MM_TTL_MIN_SECONDS, MM_TTL_MAX_SECONDS],
};

function refineTemplateTtl(
  b: { category?: string; messageSendTtlSeconds?: number },
  ctx: z.RefinementCtx
): void {
  if (b.messageSendTtlSeconds === undefined || !b.category) return;
  const bounds = TEMPLATE_TTL_BOUNDS[String(b.category).toUpperCase()];
  if (!bounds) return;
  const [min, max] = bounds;
  if (b.messageSendTtlSeconds < min || b.messageSendTtlSeconds > max) {
    ctx.addIssue({
      code: 'custom',
      path: ['messageSendTtlSeconds'],
      message: `A ${String(b.category).toLowerCase()} template's delivery deadline must be between ${min} and ${max} seconds`,
    });
  }
}

/**
 * Save a template WITHOUT submitting it to Meta (status LOCAL).
 *
 * Deliberately relaxed: a draft is by definition half-finished, so the
 * components are stored as-is and only checked when the operator submits. The
 * previous behaviour was that closing the builder threw the whole thing away —
 * including an uploaded header sample, which had to be re-uploaded from scratch.
 */
export const waDraftTemplateSchema = z.object({
  body: z.object({
    name: z
      .string()
      .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers and underscores only')
      .max(512),
    language: z.string().min(2).max(10),
    category: z.nativeEnum(WaTemplateCategory),
    components: z.array(z.any()).default([]),
    variableSample: z.any().optional(),
    parameterFormat: z.enum(['POSITIONAL', 'NAMED']).optional(),
    messageSendTtlSeconds: z.number().int().min(30).max(MM_TTL_MAX_SECONDS).optional(),
  }),
});

/**
 * Create a template from Meta's pre-approved LIBRARY catalogue.
 *
 * No components at all: the library entry supplies them, which is exactly why
 * such a template is approved instantly. Only the button inputs (a URL, a phone
 * number) are ours to fill in.
 */
export const waLibraryTemplateSchema = z.object({
  body: z.object({
    name: z
      .string()
      .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers and underscores only')
      .max(512),
    language: z.string().min(2).max(10),
    category: z.nativeEnum(WaTemplateCategory),
    libraryTemplateName: z.string().min(1).max(512),
    /**
     * Meta's `library_template_button_inputs`, forwarded verbatim.
     *
     * Only the discriminating `type` is required: the payload shape differs per
     * button kind (a URL button nests base_url + url_suffix_example, a phone
     * button carries a bare string), and Meta is the authority on it. Modelling
     * it more tightly here would reject inputs Meta accepts.
     */
    buttonInputs: z
      .array(z.looseObject({ type: z.string().min(1) }))
      .max(10)
      .optional(),
  }),
});

/**
 * Per-card send values for a CAROUSEL template, in card order.
 *
 * A carousel's media, text and button values belong to the CARDS, and each card
 * numbers its own body variables from {{1}} — so this cannot be flattened into
 * the bubble's parameter list. Ten is Meta's card limit; `bodyParams` is capped
 * at the same 10 the bubble allows, because Meta counts card variables per card.
 */
const templateCarouselCards = z
  .array(
    z.object({
      /** A media id already staged at Meta (preferred — see headerImageId). */
      headerMediaId: z.string().max(200).optional(),
      headerMediaUrl: z.string().url().optional(),
      /** Only needed when the caller has no stored components to read it from. */
      headerMediaType: z.enum(['image', 'video']).optional(),
      bodyParams: z.array(z.string().max(1024)).max(10).optional(),
      buttonUrlParam: z.string().max(2000).optional(),
      /** One value per dynamic URL button on THIS card — Meta allows two. */
      buttonUrlParams: z.array(z.string().max(2000)).max(2).optional(),
      /** A product card's catalogue item (its retailer id / SKU) */
      productRetailerId: z.string().max(200).optional(),
    })
  )
  .max(10)
  .optional();

/**
 * The product list a multi-product (MPM) template is sent with.
 *
 * Chosen per send, never at authoring time — an MPM template is approved with an
 * empty button and Meta reads the products off the send payload — so without
 * this the message renders a product list with nothing in it. Meta's ceilings:
 * up to 10 sections, 30 products across all of them, 24-character titles.
 */
const templateProductSections = z
  .array(
    z.object({
      title: z.string().min(1).max(24),
      productRetailerIds: z.array(z.string().min(1).max(200)).min(1).max(30),
    })
  )
  .max(10)
  .refine((sections) => sections.reduce((n, s) => n + s.productRetailerIds.length, 0) <= 30, {
    message: 'A multi-product message carries at most 30 products across all sections',
  })
  .optional();

/**
 * A LOCATION header's pin, supplied per send.
 *
 * Shared by the inbox send body and the campaign's campaign-wide `templateParams`:
 * the campaign path had no field for it at all, so a LOCATION-header template
 * could be selected, validated, launched — and then refused by Meta with
 * (#131008) for every recipient in the audience.
 */
const headerLocationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  name: z.string().max(200).optional(),
  address: z.string().max(400).optional(),
});

/**
 * Tap target: the whole message opens this page under this title (templates
 * with a link button and an image, text or no header). Inbox send and campaign.
 */
const tapTargetSchema = z
  .object({
    url: z
      .string()
      .trim()
      .max(2000)
      .url('Enter a full address starting with https://')
      .refine((u) => /^https?:\/\//i.test(u), 'Enter a full address starting with https://'),
    title: z.string().trim().min(1, 'Give the link a title').max(60),
  })
  .optional();

const templateSendBody = {
  templateId: z.string().uuid(),
  bodyParams: z.array(z.string()).optional(),
  bodyNamedParams: z.array(z.object({ name: z.string(), text: z.string() })).optional(),
  headerText: z.string().optional(),
  headerImageId: z.string().optional(),
  headerMediaUrl: z.string().url().optional(),
  headerMediaType: z.enum(['image', 'video', 'document']).optional(),
  // DOCUMENT header only: the name the attachment shows on the handset. Without
  // it the customer receives an invoice or a brochure named after the media id
  // or the URL's last path segment, while the identical file sent as an ordinary
  // document message in the same thread arrives correctly named.
  headerMediaFilename: z.string().max(240).optional(),
  buttonUrlParam: z.string().optional(),
  // Meta allows TWO URL buttons and either may carry a {{n}} suffix. One scalar
  // could only ever fill the first, so a two-dynamic-URL template — imported
  // APPROVED from Business Manager — was refused with (#131008) on every send.
  buttonUrlParams: z.array(z.string().max(2000)).max(2).optional(),
  // These three were declared on the builder but no schema could carry them, so
  // coupon, limited-time-offer and location templates were authorable, approvable
  // and unsendable.
  otpCode: z.string().max(64).optional(),
  couponCode: z.string().max(64).optional(),
  ltoExpirationMs: z.number().int().positive().optional(),
  tapTarget: tapTargetSchema,
  headerLocation: headerLocationSchema.optional(),
  // FLOW button. Both are optional to Meta — it defaults a token — but a default
  // token cannot be decoded, so the send path mints one when the caller does not.
  flowToken: z.string().max(256).optional(),
  flowActionData: z.record(z.string(), z.any()).optional(),
  // Catalogue templates pick their products at SEND time. The thumbnail is
  // optional (Meta falls back to the catalog's first item); an MPM's sections and
  // a single-product template's SKU are not, and nothing could carry either.
  catalogThumbnailProductId: z.string().max(200).optional(),
  productSections: templateProductSections,
  productRetailerId: z.string().max(200).optional(),
  // Carousel cards. Nothing could carry them, so a carousel template was
  // authorable (the wizard has a card editor now), approvable and unsendable —
  // Meta refuses the whole message with #131008 for the missing card parameters.
  carouselCards: templateCarouselCards,
};

export const waSendTemplateSchema = z.object({
  body: z.object(templateSendBody),
});

/**
 * Forward messages into other conversations.
 *
 * Both arrays are capped: the endpoint performs `messages × targets` real sends,
 * each of which may re-upload a file, so an uncapped request is a way to hold a
 * request open for minutes and hand Meta a burst it will rate-limit.
 */
export const waForwardMessageSchema = z.object({
  body: z.object({
    messageIds: z.array(z.string().uuid()).min(1).max(10),
    toConversationIds: z.array(z.string().uuid()).min(1).max(10),
  }),
});

export const waStartConversationSchema = z.object({
  body: z.object({
    phone: z.string().min(8).max(20),
    /**
     * Which connected number to start FROM. Omitted, the default is used.
     *
     * Declared here or zod strips it — the object is strip-by-default, so the
     * choice would be dropped before the controller ever saw it.
     */
    channelId: z.string().uuid().optional(),
    ...templateSendBody,
  }),
});

/**
 * Free-form personalisation fields on a contact (`{{attr.city}}` in a campaign
 * mapping). Bounded on key length, value length AND key count: this is a JSON
 * column read on every send, so an unbounded blob here is paid for once per
 * message rather than once per import.
 */
const waContactAttributes = z
  .record(z.string().min(1).max(60), z.string().max(500))
  .refine((r) => Object.keys(r).length <= 30, {
    message: 'At most 30 attributes per contact',
  })
  .optional();

/**
 * A SPARSE attribute patch — a key present with `null` deletes it.
 *
 * Deliberately not `waContactAttributes` above, which is a whole-map replace.
 * Replacing would erase the `ctwa*` keys the inbound worker writes, which the
 * editor never shows and the operator therefore cannot know to preserve: the
 * click-to-WhatsApp attribution on a contact would vanish the first time
 * anybody corrected their city.
 *
 * The key guard is the `{{attr.<key>}}` grammar the campaign mapper parses: a
 * key containing `}` or `|` can be stored but never addressed from a template,
 * which is a dead attribute that looks like a working one.
 */
const waContactAttributePatch = z
  .record(
    z
      .string()
      .min(1)
      .max(60)
      .regex(/^[^{}|]+$/, 'An attribute key cannot contain { } or |'),
    z.string().max(500).nullable()
  )
  .refine((r) => Object.keys(r).length <= 30, {
    message: 'At most 30 attributes per patch',
  })
  .optional();

export const waUpdateContactSchema = z.object({
  body: z.object({
    name: z.string().max(120).nullable().optional(),
    tags: z.array(z.string().max(40)).max(50).optional(),
    isBlocked: z.boolean().optional(),
    optInStatus: z.nativeEnum(WaOptInStatus).optional(),
    attributes: waContactAttributePatch,
  }),
});

/**
 * Fold one contact into another. `:id` is the SURVIVOR; `mergeId` is the row
 * that becomes a tombstone.
 *
 * The merge repoints conversations, messages, recipients, clicks, conversions
 * and consent events, and it tightens consent — so it is not something a stray
 * body can be talked into: both ids have to be real uuids.
 */
export const waMergeContactSchema = z.object({
  body: z.object({
    mergeId: z.string().uuid(),
  }),
});

export const waImportContactsSchema = z.object({
  body: z.object({
    optIn: z.boolean().optional(),
    /** Replace existing tags rather than merging into them (default: merge). */
    replaceTags: z.boolean().optional(),
    contacts: z
      .array(
        z.object({
          phone: z.string().min(8).max(20),
          name: z.string().max(120).optional(),
          tags: z.array(z.string().max(40)).optional(),
          // Every column of the file that is not phone/name/tags, so a list
          // carrying city / order number / plan tier can be personalised on.
          // Bounded on all three axes because this lands in a JSON column that
          // is read on every campaign send.
          attributes: waContactAttributes,
        })
      )
      .min(1)
      .max(5000),
  }),
});

/** A send from the composer that may quote a message (the reply banner). */
export const waReplyQuoteSchema = z.object({
  body: z.object({ contextWamid: z.string().max(256).optional() }),
});

/** "/thanks": lowercase letters, digits, - and _, as the composer matches them. */
const WA_SHORTCUT = /^[a-z0-9_-]{1,32}$/;

export const waCannedReplySchema = z.object({
  body: z
    .object({
      title: z.string().min(1).max(80),
      // The plain text; the server derives it from `content` when one is sent
      text: z.string().max(4096).optional(),
      content: z
        .lazy(() => waReplyContentSchema)
        .nullable()
        .optional(),
      shortcut: z
        .string()
        .trim()
        .toLowerCase()
        .regex(WA_SHORTCUT, 'A shortcut is up to 32 lowercase letters, digits, - or _')
        .nullable()
        .optional(),
    })
    .refine((b) => !!(b.content || b.text?.trim()), { message: 'Write the reply' }),
});

/**
 * One of our uploads, as a stored reply names it (whatsapp-reply-content
 * AUTO_MEDIA_PREFIX): sent by uploading it to Meta at send time.
 */
export const waStoredFileRefSchema = z.object({
  key: z
    .string()
    .regex(/^whatsapp-auto-media\/[0-9a-f-]{36}(\.[A-Za-z0-9]{1,11})?$/, 'Not one of our uploads'),
  mime: z.string().min(1).max(200),
  filename: z.string().min(1).max(240),
  size: z.number().int().min(0),
});

/**
 * An interactive message: what the send route takes, or (`stored`) what an
 * automatic reply keeps, whose media header and cards may be our own files.
 */
function interactiveBodySchema(stored: boolean) {
  const file = stored ? waStoredFileRefSchema.optional() : z.undefined();
  return z.object({
    kind: z.enum([
      'button',
      'list',
      'cta_url',
      'flow',
      'product',
      'product_list',
      // Meta's two collection prompts, neither of which existed. Without the
      // first, asking a customer where they are means typing 'please share your
      // location' and hoping; without the second, an Indian delivery address is
      // free text an agent re-keys by hand.
      'location_request_message',
      'address_message',
      // Swipeable cards: photos/videos with buttons, or catalogue products; and
      // the whole catalogue behind one button
      'carousel',
      'product_carousel',
      'catalog_message',
    ]),
    bodyText: z.string().min(1).max(1024),
    /** Media carousel cards (Meta: 2 to 10, the same buttons on every card) */
    cards: z
      .array(
        z.object({
          header: z
            .object({
              type: z.enum(['image', 'video']),
              link: z.string().url().max(2000).optional(),
              id: z.string().max(200).optional(),
              file,
            })
            .refine((h) => !!(h.link || h.id || h.file), {
              message: 'Each card needs a photo or video',
            }),
          body: z.string().max(160, 'A card caption is at most 160 characters').optional(),
          buttons: z
            .array(z.object({ id: z.string().min(1).max(256), title: z.string().min(1).max(20) }))
            .max(2)
            .optional(),
          cta: z
            .object({ text: z.string().min(1).max(20), url: z.string().url().max(2000) })
            .optional(),
        })
      )
      .min(2, 'A carousel has at least 2 cards')
      .max(10, 'A carousel has at most 10 cards')
      .optional(),
    /** Product carousel: 2 to 10 products from the number's catalogue */
    carouselProductIds: z
      .array(z.string().min(1).max(200))
      .min(2, 'A product carousel shows at least 2 products')
      .max(10, 'A product carousel shows at most 10 products')
      .optional(),
    /** Catalog message: the product whose image fronts the catalogue */
    thumbnailRetailerId: z.string().max(200).optional(),
    /**
     * Header above the prompt — text, or an image / video / document.
     *
     * Every interactive message went out as a bare paragraph: there was no way
     * to put even a title above a set of buttons, let alone the product photo or
     * the PDF the question is about. Meta's own 60-character ceiling applies to
     * the text form; a media header carries either a public `link` or the `id` of
     * something already uploaded.
     */
    header: z
      .object({
        type: z.enum(['text', 'image', 'video', 'document']),
        text: z.string().min(1).max(60).optional(),
        link: z.string().url().max(2000).optional(),
        id: z.string().max(200).optional(),
        filename: z.string().max(240).optional(),
        file,
      })
      .refine((h) => (h.type === 'text' ? !!h.text : !!(h.link || h.id || h.file)), {
        message: 'A text header needs `text`; an image/video/document header needs `link` or `id`.',
      })
      .optional(),
    /** ISO country for an address_message. Meta supports IN and SG only. */
    addressCountry: z.enum(['IN', 'SG']).optional(),
    flowId: z.string().max(256).optional(),
    flowCta: z.string().max(64).optional(),
    flowToken: z.string().max(256).optional(),
    buttons: z
      .array(z.object({ id: z.string().max(256), title: z.string().min(1).max(20) }))
      .max(3)
      .optional(),
    listButton: z.string().max(20).optional(),
    // Meta's list ceilings, unenforced until now: a list carries at most 10
    // sections AND at most 10 rows across the WHOLE message, not 10 per section.
    // Ten sections of ten rows passed validation here and was then refused by
    // the Graph API with an opaque 400, which the agent saw as a FAILED message
    // with no explanation — the exact failure these per-field limits exist to
    // turn into a clear one. A section title is Meta-mandatory as soon as there
    // is more than one section.
    sections: z
      .array(
        z.object({
          title: z.string().max(24).optional(),
          rows: z
            .array(
              z.object({
                id: z.string().max(200),
                title: z.string().min(1).max(24),
                description: z.string().max(72).optional(),
              })
            )
            .min(1)
            .max(10),
        })
      )
      .max(10)
      .refine((secs) => secs.reduce((n, sec) => n + sec.rows.length, 0) <= 10, {
        message: 'A list carries at most 10 rows in total across all of its sections',
      })
      .refine((secs) => secs.length < 2 || secs.every((sec) => !!sec.title?.trim()), {
        message: 'Every section needs a title when a list has more than one section',
      })
      .optional(),
    ctaText: z.string().max(20).optional(),
    ctaUrl: z.string().url().optional(),
    // These three were absent, and validate.ts REASSIGNS req.body to the parsed
    // result — so zod stripped them before the service ever saw them. The send
    // path has always supported all three: without flowAction a data-exchange
    // (endpoint-backed) Flow could not be sent at all, and without flowScreen a
    // navigate Flow always opened on its default screen.
    flowAction: z.enum(['navigate', 'data_exchange']).optional(),
    flowScreen: z.string().max(200).optional(),
    flowActionPayload: z.record(z.string(), z.any()).optional(),
    // Commerce. Meta's own ceilings: a multi-product message carries at most 30
    // items across at most 10 sections, and the send is rejected outright past
    // either — so they are refused here with a message naming the limit.
    catalogId: z.string().max(64).optional(),
    productRetailerId: z.string().max(200).optional(),
    productSections: z
      .array(
        z.object({
          title: z.string().max(24).optional(),
          productRetailerIds: z.array(z.string().max(200)).min(1).max(30),
        })
      )
      .max(10)
      // Meta's 30-item ceiling is on the WHOLE message, not per section: ten
      // sections of thirty passed validation and were then refused by the Graph
      // API with an opaque 400 after the operator had already sent, which is the
      // exact failure these per-field limits exist to turn into a clear message.
      .refine((s) => s.reduce((n, sec) => n + sec.productRetailerIds.length, 0) <= 30, {
        message: 'A multi-product message carries at most 30 products in total',
      })
      .optional(),
    headerText: z.string().max(60).optional(),
    footerText: z.string().max(60).optional(),
    // The WAMID this prompt quotes. Declared here or the validator strips it:
    // zod objects are strip-by-default, so the reply banner's context would be
    // dropped before the controller ever saw it.
    contextWamid: z.string().max(256).optional(),
  });
}

export const waInteractiveSchema = z.object({ body: interactiveBodySchema(false) });

/** An interactive message an automatic reply keeps (no quote, no per-send token). */
export const waStoredInteractiveSchema = interactiveBodySchema(true).omit({
  contextWamid: true,
  flowToken: true,
});

/** One contact card, Meta's shape (formatted name required, the rest as Meta takes it). */
const waContactCardSchema = z.looseObject({
  name: z.looseObject({ formatted_name: z.string().trim().min(1).max(200) }),
  phones: z
    .array(z.looseObject({ phone: z.string().trim().min(1).max(40) }))
    .max(20)
    .optional(),
  emails: z
    .array(z.looseObject({ email: z.string().trim().min(1).max(200) }))
    .max(20)
    .optional(),
  urls: z
    .array(z.looseObject({ url: z.string().trim().min(1).max(2000) }))
    .max(20)
    .optional(),
});

/**
 * Any WhatsApp message an automatic reply can be (whatsapp-reply-content): text,
 * a file with its caption, an interactive message (buttons, a list, a link
 * button, a WhatsApp Flow, a location request, products, a carousel), a
 * location, contact cards or a template. Meta's own limits: 4096 characters of
 * text, 1024 of caption, no caption on audio or a sticker.
 */
export const waReplyContentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().trim().min(1).max(4096) }),
  z
    .object({
      type: z.literal('media'),
      kind: z.enum(['image', 'video', 'audio', 'document', 'sticker']),
      file: waStoredFileRefSchema.optional(),
      link: z.string().url().max(2000).optional(),
      caption: z.string().max(1024).optional(),
      filename: z.string().max(240).optional(),
    })
    .refine((m) => !!(m.file || m.link), { message: 'Attach a file, or give its https link' })
    .refine((m) => !m.caption?.trim() || (m.kind !== 'audio' && m.kind !== 'sticker'), {
      message: 'WhatsApp shows no caption on audio or a sticker',
    }),
  z.object({ type: z.literal('interactive'), interactive: waStoredInteractiveSchema }),
  z.object({
    type: z.literal('location'),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    name: z.string().max(1000).optional(),
    address: z.string().max(1000).optional(),
  }),
  z.object({
    type: z.literal('contacts'),
    contacts: z.array(waContactCardSchema).min(1).max(20),
  }),
  z.object({
    type: z.literal('template'),
    templateId: z.string().uuid(),
    variables: z.array(z.string().max(1024)).max(60).optional(),
  }),
]);

/** A choice step's menu header: a title, or (buttons only) an image, video or document. */
const waMenuHeaderSchema = z
  .object({
    type: z.enum(['text', 'image', 'video', 'document']),
    text: z.string().max(60).optional(),
    link: z.string().url().max(2000).optional(),
    file: waStoredFileRefSchema.optional(),
    filename: z.string().max(240).optional(),
  })
  .refine((h) => (h.type === 'text' ? !!h.text?.trim() : !!(h.link || h.file)), {
    message: 'A text header needs its text; a media header needs a file or a link',
  });

/** Meta's customer-facing profile for a connected number. */
export const waBusinessProfileSchema = z.object({
  body: z.object({
    // Meta's own field limits, enforced here so the operator gets a field-level
    // message instead of an opaque Graph 400 after the fact.
    about: z.string().max(139).optional(),
    address: z.string().max(256).optional(),
    description: z.string().max(512).optional(),
    email: z.string().email().max(128).optional(),
    websites: z.array(z.string().url().max(256)).max(2).optional(),
    vertical: z.enum(WA_PROFILE_VERTICALS).optional(),
    profilePictureHandle: z.string().max(2000).optional(),
  }),
});

/**
 * The six-digit two-step verification PIN, for registering a number or rotating
 * its PIN. Never stored — it goes straight to Meta.
 */
export const waPhoneRegisterSchema = z.object({
  body: z.object({
    pin: z.string().regex(/^\d{6}$/, 'The two-step PIN is exactly six digits'),
  }),
});

/**
 * The number's own WhatsApp username. Meta has the final word on what it
 * accepts; this only refuses what can never be a username (spaces, an empty
 * string, a leading @ is tolerated and dropped).
 */
export const waBusinessUsernameSchema = z.object({
  body: z.object({
    username: z
      .string()
      .trim()
      .transform((v) => v.replace(/^@/, ''))
      .pipe(
        z
          .string()
          .min(1, 'Enter a username')
          .max(64, 'That is too long for a username')
          .regex(/^[^\s@]+$/, 'A username has no spaces')
      ),
    /** Move a username held by another number in this business onto this one */
    transfer: z.boolean().optional(),
  }),
});

/** Cart / catalog visibility for a number, plus the catalog it is bound to. */
export const waCommerceSettingsSchema = z.object({
  body: z.object({
    isCartEnabled: z.boolean().optional(),
    isCatalogVisible: z.boolean().optional(),
    catalogId: z.string().max(64).nullable().optional(),
  }),
});

/**
 * Meta's native conversational components: the welcome-message webhook, the ice
 * breakers shown on an empty thread, and the composer's command list.
 *
 * Meta's own caps are enforced here (they come from the channel service so the
 * two cannot drift) — a fifth ice breaker or an over-long command name is a
 * flat Graph 400 with no indication of which field was wrong.
 */
export const waConversationalAutomationSchema = z.object({
  body: z.object({
    enableWelcomeMessage: z.boolean().optional(),
    prompts: z
      .array(z.string().min(1).max(WA_ICE_BREAKER_TEXT_MAX))
      .max(WA_ICE_BREAKER_MAX)
      .optional(),
    commands: z
      .array(
        z.object({
          // Meta shows this after a slash, so it has to be a single token —
          // a name with a space in it is accepted here and then unusable.
          name: z
            .string()
            .min(1)
            .max(WA_COMMAND_NAME_MAX)
            .regex(/^[^\s]+$/, 'A command name cannot contain spaces'),
          description: z.string().min(1).max(WA_COMMAND_DESCRIPTION_MAX),
        })
      )
      .max(WA_COMMAND_MAX)
      .optional(),
  }),
});

/**
 * One slot of a template's {{n}} mapping: a literal, or a token
 * (`{{name}}`, `{{phone}}`, `{{attr.city}}`) optionally carrying a fallback
 * after a pipe — `{{name|there}}`.
 *
 * `.min(1)` is the point. The wizard submits one entry per placeholder and used
 * to send '' for any row the operator left blank; Meta rejects a template
 * parameter that is the empty string and fails the ENTIRE message, so one
 * forgotten row hard-failed the whole audience and "Retry failed" re-failed it
 * identically.
 */
const variableMappingEntry = z
  .string()
  .min(1, 'Every template variable needs a value — a blank one fails the whole send')
  .max(1024);

const sequenceStep = z.object({
  stepOrder: z.number().int(),
  templateId: z.string().uuid(),
  delayHours: z.number().int().min(0),
  // `clicked` / `no_click`: one of the campaign's tracked links, so far
  condition: z.enum(['any', 'no_reply', 'replied', 'clicked', 'no_click']).optional(),
  variableMapping: z.array(variableMappingEntry).optional(),
});

/**
 * Hard ceiling on a pasted/uploaded phone audience.
 *
 * The list travels inside the JSON body, so it is bounded twice: by the 2 MB
 * parser `/campaigns` is mounted on (app.ts) and by this. It exists to give a
 * clear, quotable number instead of the bare 413 an over-large paste used to
 * produce — which the UI surfaced as "Failed to create campaign" and which named
 * nothing an operator could act on. `resolveUploadedContacts` upserts this list
 * one row at a time on the launch path, so the cap is also what keeps a launch
 * from turning into an unbounded write loop.
 */
export const WA_UPLOAD_PHONE_MAX = 20_000;

/**
 * Byte budget for a PERSONALISED uploaded audience (`recipients`).
 *
 * The row cap above does not bound that shape. A bare phone entry is ~16 bytes,
 * so 20,000 of them are ~310 KB and fit anywhere; the same 20,000 rows carrying a
 * name and two columns are ~2 MB, and the in-spec maximum — 20,000 rows × 30
 * columns × 400 chars — is ~270 MB. So the row cap alone let a perfectly
 * in-spec personalised list sail past the request parser and come back as the
 * bare 413 the raised `/campaigns` body limit (app.ts) exists to remove, which
 * the wizard could only render as "Failed to create campaign".
 *
 * Sized to hold the whole 20,000 rows with a name and a handful of columns each,
 * and deliberately BELOW that parser limit, so an over-budget list is answered
 * by the message below rather than by the parser saying nothing.
 */
export const WA_UPLOAD_PAYLOAD_MAX_BYTES = 6 * 1024 * 1024;

/**
 * Every operator a segment rule may use. Which ones are legal depends on the
 * field (see `segmentContactWhere`, which compiles them); listing them here is
 * what stops a typo becoming a silently ignored condition on a live audience.
 *
 *  tags        any | all | none
 *  optInStatus equals | not          optInSource  equals | contains
 *  last*At     within | notWithin | exists | notExists   (value = days)
 *  attr.<key>  equals | contains | exists | notExists
 *  campaign    received | notReceived | replied | notReplied | clicked | notClicked
 */
const audienceRuleOperator = z.enum([
  'any',
  'all',
  'none',
  'equals',
  'not',
  'contains',
  'within',
  'notWithin',
  'exists',
  'notExists',
  'received',
  'notReceived',
  'replied',
  'notReplied',
  'clicked',
  'notClicked',
]);

const audienceRule = z.object({
  // `attr.<key>` for an imported column; otherwise a contact field name or the
  // literal 'campaign' for an engagement rule.
  field: z.string().min(1).max(80),
  operator: audienceRuleOperator,
  value: z
    .union([z.string().max(400), z.number(), z.array(z.string().min(1).max(60)).max(50)])
    .optional(),
});

/**
 * The audience predicate a saved segment stores and a campaign resolves.
 *
 * The two legacy keys (`tags`, `optInStatus`) plus `attributes` are kept exactly
 * as they were — every segment and campaign written before the rule grammar
 * existed still carries them — and `rules`/`op` add everything they could not
 * express: tag AND/NOT, opt-in source, recency windows, and campaign engagement.
 */
const segmentFilterFields = {
  tags: z.array(z.string().min(1).max(60)).max(50).optional(),
  optInStatus: z.enum(['OPTED_IN', 'OPTED_OUT', 'UNKNOWN']).optional(),
  // Hire Adda: on/off-platform, and the linked platform account's role (a role
  // implies on-platform). Declared here because z.object STRIPS unknown keys:
  // without them a saved segment would silently lose these filters and its
  // campaigns would widen to every contact.
  onPlatform: z.boolean().optional(),
  role: z.nativeEnum(Role).optional(),
  attributes: z.record(z.string().min(1).max(60), z.string().max(400)).optional(),
  op: z.enum(['and', 'or']).optional(),
  rules: z.array(audienceRule).max(25).optional(),
};

export const waSegmentFilterSchema = z.object(segmentFilterFields);

/**
 * A campaign's audienceFilter: the segment grammar, plus the uploaded phone list.
 *
 * This was `z.any()`, so nothing bounded the list at all — a 200,000-entry paste
 * validated cleanly and then hit the launch path, which upserts a contact per
 * number in a serial loop.
 */
const uploadAudienceLimitMessage = `An uploaded audience is limited to ${WA_UPLOAD_PHONE_MAX.toLocaleString('en-IN')} phone numbers — split a larger list across campaigns, or import the numbers as contacts and target them with a segment.`;
const uploadPayloadLimitMessage = `The personalisation columns on this list come to more than ${Math.round(WA_UPLOAD_PAYLOAD_MAX_BYTES / (1024 * 1024))} MB — send fewer columns per row, or split the list across campaigns.`;

const campaignAudienceFilter = z.object({
  ...segmentFilterFields,
  phones: z
    .array(z.string().min(8).max(20))
    .max(WA_UPLOAD_PHONE_MAX, uploadAudienceLimitMessage)
    .optional(),
  /**
   * The same uploaded audience, with the columns that came with it.
   *
   * `phones` could only ever carry numbers, so a one-off blast to a supplied
   * list could not be personalised at ALL — an order id or an appointment slot
   * had nowhere to live, and `{{attr.order_id}}` in the mapping went to Meta as
   * a literal. `vars` is merged over the contact's own attributes for the length
   * of the send, so the existing token grammar resolves it unchanged.
   *
   * `phones` is kept alongside rather than replaced: every campaign created
   * before this existed still carries it.
   */
  recipients: z
    .array(
      z.object({
        phone: z.string().min(8).max(20),
        name: z.string().max(120).optional(),
        // Bounded like the import's attribute bag, for the same reason: this is
        // stored as JSON on the campaign and read on every send.
        vars: z
          .record(z.string().min(1).max(60), z.string().max(400))
          .refine((v) => Object.keys(v).length <= 30, {
            message: 'At most 30 personalisation columns per recipient',
          })
          .optional(),
      })
    )
    .max(WA_UPLOAD_PHONE_MAX, uploadAudienceLimitMessage)
    // Bounded by bytes as well as by rows — see WA_UPLOAD_PAYLOAD_MAX_BYTES.
    // Measured on the parsed array rather than on Content-Length, which covers
    // the rest of the body too and is absent on a chunked request.
    .refine(
      (rows) => Buffer.byteLength(JSON.stringify(rows), 'utf8') <= WA_UPLOAD_PAYLOAD_MAX_BYTES,
      { message: uploadPayloadLimitMessage }
    )
    .optional(),
});

/** A/B-test campaign variant: a labelled template with an optional weight. */
const campaignVariant = z.object({
  label: z.string().min(1).max(80),
  templateId: z.string().uuid(),
  weight: z.number().int().min(1).max(100).optional(),
  variableMapping: z.array(variableMappingEntry).optional(),
});

export const waCreateCampaignSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(120),
    description: z.string().max(500).optional(),
    templateId: z.string().uuid(),
    audienceType: z.enum(['segment', 'upload', 'manual']),

    audienceFilter: campaignAudienceFilter.optional(),
    variableMapping: z.array(variableMappingEntry).optional(),
    // Campaign-level template send parameters. Validated here so an API caller
    // cannot store a shape the worker will not understand.
    templateParams: z
      .object({
        headerText: z.string().max(900).optional(),
        // A media header is satisfied by EITHER an uploaded Meta media id or a
        // public URL, exactly like the inbox send path. The id is what the
        // campaign form's Upload mode produces; it is scoped to the channel's
        // phone number and Meta drops it after ~30 days, which is why a URL
        // remains the better choice for a campaign scheduled far ahead.
        headerMediaId: z.string().max(200).optional(),
        headerMediaUrl: z.string().url().optional(),
        headerMediaType: z.enum(['image', 'video', 'document']).optional(),
        // DOCUMENT header only: the filename the attachment shows on the handset.
        headerMediaFilename: z.string().max(240).optional(),
        // The LOCATION header's pin, campaign-wide like the media above. Nothing
        // could carry it, so a LOCATION template launched clean and Meta then
        // refused the entire audience with #131008 for the missing header.
        headerLocation: headerLocationSchema.optional(),
        buttonUrlParam: z.string().max(2000).optional(),
        // A second dynamic URL button. Meta allows two, and a template carrying
        // two was launchable with one value filled in — then refused for the
        // whole audience with #131008 for the button nothing addressed.
        buttonUrlParams: z.array(z.string().max(2000)).max(2).optional(),
        // The two marketing extras. `templateSendBody` (the inbox path) has
        // carried them for a while; a campaign could not, so a COPY_CODE or
        // LIMITED_TIME_OFFER template was authorable, approvable and
        // broadcast-unsendable — Meta rejects every recipient with #131008.
        couponCode: z.string().max(64).optional(),
        ltoExpirationMs: z.number().int().positive().optional(),
        tapTarget: tapTargetSchema,
        // Catalogue products, campaign-wide like the header media: one thumbnail,
        // one product list, one SKU for the whole audience.
        catalogThumbnailProductId: z.string().max(200).optional(),
        productSections: templateProductSections,
        productRetailerId: z.string().max(200).optional(),
        // One card set for the whole audience: a carousel's media and card text
        // are campaign-wide, exactly like the header media above. Per-recipient
        // personalisation stays on the body mapping.
        carouselCards: templateCarouselCards,
      })
      .optional(),
    scheduledAt: z.string().datetime().optional(),
    // Hold sends outside the configured business hours instead of firing them.
    // `scheduledAt` is one absolute instant, so without this a campaign armed
    // for 10:00 local reaches an international list in the middle of the night.
    respectBusinessHours: z.boolean().optional(),
    // A plain broadcast: a held-back control group (percent), each person at their best hour
    holdoutPercent: z.number().int().min(0).max(50).nullable().optional(),
    sendTimeOptimization: z.boolean().optional(),
    batchSize: z.number().int().min(1).max(1000).optional(),
    throttlePerSec: z.number().int().min(1).max(80).optional(),
    type: z.enum(['BROADCAST', 'SEQUENCE']).optional(),
    steps: z.array(sequenceStep).optional(),
    isAbTest: z.boolean().optional(),
    variants: z.array(campaignVariant).optional(),
    // A/B TEST PHASE: send to this % of the audience, decide on this rate, then
    // release the rest to the winner. 100 would leave no remainder to send, so
    // the cap is 99.
    abTestSamplePct: z.number().int().min(1).max(99).nullable().optional(),
    abTestMetric: z.enum(['delivered', 'read', 'replied']).nullable().optional(),
    recurrenceDays: z.number().int().min(1).max(365).nullable().optional(),
    // When set, the campaign's audience is sourced from a saved segment's filter.
    segmentId: z.string().uuid().optional(),
  }),
});

/**
 * Size + cost an audience BEFORE any campaign exists.
 *
 * The same audience fields `waCreateCampaignSchema` takes, minus everything that
 * describes the send itself — the answer depends only on who is being targeted
 * and which template's category prices it.
 */
export const waPreviewAudienceSchema = z.object({
  body: z.object({
    templateId: z.string().uuid(),
    audienceType: z.enum(['segment', 'upload', 'manual']),
    audienceFilter: campaignAudienceFilter.optional(),
    segmentId: z.string().uuid().optional(),
    variableMapping: z.array(variableMappingEntry).optional(),
  }),
});

/** Edit a DRAFT/SCHEDULED campaign (all fields optional; scheduledAt=reschedule). */
export const waUpdateCampaignSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(120).optional(),
    description: z.string().max(500).nullable().optional(),
    templateId: z.string().uuid().optional(),
    audienceType: z.enum(['segment', 'upload', 'manual']).optional(),
    audienceFilter: campaignAudienceFilter.optional(),
    variableMapping: z.array(variableMappingEntry).optional(),
    // Campaign-level template send parameters. Validated here so an API caller
    // cannot store a shape the worker will not understand.
    templateParams: z
      .object({
        headerText: z.string().max(900).optional(),
        // A media header is satisfied by EITHER an uploaded Meta media id or a
        // public URL, exactly like the inbox send path. The id is what the
        // campaign form's Upload mode produces; it is scoped to the channel's
        // phone number and Meta drops it after ~30 days, which is why a URL
        // remains the better choice for a campaign scheduled far ahead.
        headerMediaId: z.string().max(200).optional(),
        headerMediaUrl: z.string().url().optional(),
        headerMediaType: z.enum(['image', 'video', 'document']).optional(),
        headerMediaFilename: z.string().max(240).optional(),
        headerLocation: headerLocationSchema.optional(),
        buttonUrlParam: z.string().max(2000).optional(),
        buttonUrlParams: z.array(z.string().max(2000)).max(2).optional(),
        couponCode: z.string().max(64).optional(),
        ltoExpirationMs: z.number().int().positive().optional(),
        tapTarget: tapTargetSchema,
        catalogThumbnailProductId: z.string().max(200).optional(),
        productSections: templateProductSections,
        productRetailerId: z.string().max(200).optional(),
        carouselCards: templateCarouselCards,
      })
      .optional(),
    scheduledAt: z.string().datetime().nullable().optional(),
    respectBusinessHours: z.boolean().optional(),
    holdoutPercent: z.number().int().min(0).max(50).nullable().optional(),
    sendTimeOptimization: z.boolean().optional(),
    batchSize: z.number().int().min(1).max(1000).optional(),
    throttlePerSec: z.number().int().min(1).max(80).optional(),
    recurrenceDays: z.number().int().min(1).max(365).nullable().optional(),
    segmentId: z.string().uuid().optional(),
    abTestSamplePct: z.number().int().min(1).max(99).nullable().optional(),
    abTestMetric: z.enum(['delivered', 'read', 'replied']).nullable().optional(),
  }),
});

/**
 * Send one rendered template message to a reviewer's phone (test-send).
 *
 * `variantId` picks which A/B template to preview — the base template is the one
 * thing an A/B campaign never sends. `contactId` personalises against a real
 * contact; without it the test number's own contact row is used, falling back to
 * a labelled sample.
 */
export const waTestSendSchema = z.object({
  body: z.object({
    phone: z.string().min(8).max(20),
    variantId: z.string().uuid().optional(),
    contactId: z.string().uuid().optional(),
  }),
});

/** Declare the winning A/B variant (omit variantId to take the measured leader). */
export const waAbWinnerSchema = z.object({
  body: z.object({
    variantId: z.string().uuid().optional(),
    metric: z.enum(['delivered', 'read', 'replied']).optional(),
  }),
});

/** Save a campaign as a reusable blueprint. */
export const waSaveAsTemplateSchema = z.object({
  body: z.object({ name: z.string().min(1).max(120).optional() }),
});

/** Create a new campaign from a saved blueprint. */
export const waUseTemplateSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(120).optional(),
    scheduledAt: z.string().datetime().optional(),
  }),
});

/** Set/replace the A/B-test variants on a campaign. */
export const waCampaignVariantsSchema = z.object({
  body: z.object({
    variants: z.array(campaignVariant).min(1),
  }),
});

/**
 * Create a tracked short link (campaign click-through).
 *
 * The scheme is pinned here, not only in the browser: `z.string().url()` happily
 * parses `javascript:` and `data:`, and the stored target is later rendered as an
 * operator-clickable anchor in the campaign console and echoed into a Location
 * header. The only scheme check lived in CampaignLinksSection, so a direct API
 * call (or an imported campaign definition) could persist a `javascript:` target
 * that an operator would then click inside their own authenticated session.
 */
/** Where a tracked link goes: an http(s) address. */
const linkTargetUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((u) => {
    try {
      return /^https?:$/.test(new URL(u).protocol);
    } catch {
      return false;
    }
  }, 'Target URL must start with http:// or https://');

/** A tracked link made on a campaign's page (it reports under that campaign). */
export const waShortLinkSchema = z.object({
  body: z.object({
    targetUrl: linkTargetUrl,
    name: z.string().trim().max(120).nullable().optional(),
  }),
});

/** A tracked link made on the links page or from a message editor. */
export const waLinkCreateSchema = z.object({
  body: z.object({
    targetUrl: linkTargetUrl,
    name: z.string().trim().max(120).nullable().optional(),
    campaignId: z.string().uuid().nullable().optional(),
  }),
});

/**
 * Change a link: where it goes (messages already sent keep the same short
 * address), its label, its campaign, whether it is switched on.
 */
export const waLinkUpdateSchema = z.object({
  body: z
    .object({
      targetUrl: linkTargetUrl.optional(),
      name: z.string().trim().max(120).nullable().optional(),
      campaignId: z.string().uuid().nullable().optional(),
      disabled: z.boolean().optional(),
    })
    .refine((b) => Object.keys(b).length > 0, { message: 'Nothing to change' }),
});

/** An address a conversion key may be used from: exact, or an IPv4 range ("203.0.113.0/24"). */
const allowedIp = z
  .string()
  .trim()
  .max(64)
  .refine((v) => {
    const [addr, bits, extra] = v.split('/');
    if (extra !== undefined) return false;
    if (bits === undefined) return net.isIP(addr) !== 0;
    return net.isIPv4(addr) && /^\d{1,2}$/.test(bits) && Number(bits) <= 32;
  }, 'An address (203.0.113.7) or an IPv4 range (203.0.113.0/24)');

/** A key a website or CRM reports conversions with. */
export const waConversionKeySchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(80),
    allowedIps: z.array(allowedIp).max(50).optional(),
    scopes: z
      .array(z.enum(['conversions', 'send']))
      .min(1)
      .max(2)
      .optional(),
    sendPerMinute: z.number().int().min(1).max(600).nullable().optional(),
  }),
});

export const waConversionKeyUpdateSchema = z.object({
  body: z
    .object({
      name: z.string().trim().min(1).max(80).optional(),
      allowedIps: z.array(allowedIp).max(50).optional(),
      scopes: z
        .array(z.enum(['conversions', 'send']))
        .min(1)
        .max(2)
        .optional(),
      sendPerMinute: z.number().int().min(1).max(600).nullable().optional(),
    })
    .refine((b) => Object.keys(b).length > 0, { message: 'Nothing to change' }),
});

/** A message sent through the send API. */
export const waApiSendSchema = z.object({
  body: z
    .object({
      to: z.string().trim().min(8).max(20),
      text: z.string().max(4096).optional(),
      template: z
        .object({
          name: z.string().trim().min(1).max(512),
          language: z.string().trim().max(15).optional(),
          variables: z
            .array(z.union([z.string(), z.number()]).transform(String))
            .max(60)
            .optional(),
          namedVariables: z.record(z.string().max(60), z.string().max(1024)).optional(),
          headerText: z.string().max(60).optional(),
          headerMediaUrl: z.string().url().max(2048).optional(),
          headerMediaType: z.enum(['image', 'video', 'document']).optional(),
          headerMediaFilename: z.string().max(240).optional(),
          buttonUrlParams: z.array(z.string().max(2000)).max(2).optional(),
          couponCode: z.string().max(15).optional(),
          otpCode: z.string().max(15).optional(),
        })
        .strict()
        .optional(),
      idempotencyKey: z.string().trim().min(1).max(100).optional(),
    })
    .strict()
    .refine((b) => !!b.text?.trim() || !!b.template, { message: 'Send text or a template' }),
});

/** A file the browser staged in R2 for a scheduled template (see POST /uploads/sign). */
const scheduledStagedFile = z.object({
  r2Key: z.string().min(1).max(200),
  mime: z.string().max(150).optional(),
  filename: z.string().max(255).optional(),
});

/**
 * Everything a scheduled TEMPLATE carries beyond its body values — the same
 * fields an immediate send takes (`templateSendBody`), with two differences:
 *
 *  - no Meta media ids (`headerImageId`, a card's `headerMediaId`): those expire
 *    after 30 days, so a header or card FILE comes as a multipart part
 *    (`headerFile`, `cardFile<n>`) or a staged key (`headerFile`, a card's
 *    `file`), is held in our storage, and is uploaded to Meta at send time;
 *  - no one-time code or flow token: an authentication template is refused for
 *    send-later, and a flow token is minted at the moment of sending.
 */
const scheduledTemplateParamsSchema = z.object({
  bodyNamedParams: z.array(z.object({ name: z.string(), text: z.string() })).optional(),
  headerText: z.string().max(1024).optional(),
  headerMediaUrl: z.string().url().optional(),
  headerMediaType: z.enum(['image', 'video', 'document']).optional(),
  headerMediaFilename: z.string().max(240).optional(),
  headerFile: scheduledStagedFile.optional(),
  headerLocation: headerLocationSchema.optional(),
  buttonUrlParam: z.string().max(2000).optional(),
  buttonUrlParams: z.array(z.string().max(2000)).max(2).optional(),
  couponCode: z.string().max(64).optional(),
  ltoExpirationMs: z.number().int().positive().optional(),
  tapTarget: tapTargetSchema,
  flowActionData: z.record(z.string(), z.any()).optional(),
  catalogThumbnailProductId: z.string().max(200).optional(),
  productSections: templateProductSections,
  productRetailerId: z.string().max(200).optional(),
  carouselCards: z
    .array(
      z.object({
        headerMediaUrl: z.string().url().optional(),
        headerMediaType: z.enum(['image', 'video']).optional(),
        file: scheduledStagedFile.optional(),
        bodyParams: z.array(z.string().max(1024)).max(10).optional(),
        buttonUrlParam: z.string().max(2000).optional(),
        buttonUrlParams: z.array(z.string().max(2000)).max(2).optional(),
        productRetailerId: z.string().max(200).optional(),
      })
    )
    .max(10)
    .optional(),
});

/**
 * Schedule a send-later message (text, template or media) on a conversation.
 *
 * A file arrives as multipart (or with an `r2Key` naming a staged upload), so
 * every field here is a string: `sendAt` is the only one the JSON form and the
 * form-data form spell identically, and coercion is what lets one schema
 * validate both transports.
 */
export const waScheduledMessageSchema = z.object({
  body: z.object({
    kind: z.enum(['text', 'template', 'media']),
    text: z.string().min(1).max(4096).optional(),
    templateId: z.string().uuid().optional(),
    // multipart sends this as a JSON string; JSON clients send a real array.
    bodyParams: z
      .union([z.array(z.string()), z.string()])
      .optional()
      .transform((v) => {
        if (typeof v !== 'string') return v;
        try {
          const parsed: unknown = JSON.parse(v);
          return Array.isArray(parsed) ? parsed.map((p) => String(p)) : undefined;
        } catch {
          return undefined;
        }
      }),
    /** Key of a file the browser already PUT to R2 (see POST /uploads/sign). */
    r2Key: z.string().max(200).optional(),
    mime: z.string().max(150).optional(),
    filename: z.string().max(255).optional(),
    caption: z.string().max(1024).optional(),
    // A template's other values. Multipart (a header or card file came with it)
    // carries it as JSON text, so a string is parsed before it is checked.
    templateParams: z.preprocess((v) => {
      if (typeof v !== 'string') return v;
      try {
        return JSON.parse(v) as unknown;
      } catch {
        return v;
      }
    }, scheduledTemplateParamsSchema.optional()),
    sendAt: z.string().datetime(),
  }),
});

/** React to a message with an emoji. */
export const waReactionSchema = z.object({
  body: z.object({
    wamid: z.string().min(1),
    emoji: z.string().min(1),
  }),
});

/** Archive / unarchive a conversation. */
export const waArchiveSchema = z.object({
  body: z.object({
    archived: z.boolean().optional(),
  }),
});

// Bulk selection: EITHER an explicit id list OR allMatching (acts on every row
// matching the accompanying filters — "select all N matching").
const bulkSelection = {
  ids: z.array(z.string().uuid()).max(20000).optional(),
  allMatching: z.boolean().optional(),
};

/** Bulk action over many conversations. */
export const waBulkConversationsSchema = z.object({
  body: z.object({
    action: z.enum([
      'archive',
      'unarchive',
      'resolve',
      'open',
      'pending',
      'markRead',
      'snooze',
      'unsnooze',
      'assign',
      'addLabel',
      // The inverse `addLabel` never had — a mis-applied bulk label could only
      // be undone one thread at a time.
      'removeLabel',
    ]),
    ...bulkSelection,
    // These have to mirror the inbox list's filters exactly. A filter the list
    // narrows by but this object drops is silently WIDENED here: "select all 12
    // matching" then acts on every conversation in the module, including ones on
    // another connected number or under another label.
    filters: z
      .object({
        channelId: z.string().uuid().optional(),
        status: z.nativeEnum(WaConversationStatus).optional(),
        assignedTo: z.string().uuid().optional(),
        q: z.string().optional(),
        labels: z.array(z.string().max(40)).max(20).optional(),
        unreadOnly: z.boolean().optional(),
        onPlatform: z.boolean().optional(),
        searchMessages: z.boolean().optional(),
        includeArchived: z.boolean().optional(),
        includeSnoozed: z.boolean().optional(),
        archivedOnly: z.boolean().optional(),
        snoozedOnly: z.boolean().optional(),
        // Parity with the list, for the reason the comment above this object
        // gives: a filter the list narrows by and this object drops is silently
        // WIDENED, so "select all 12 matching" acts on far more than twelve.
        awaitingOnly: z.boolean().optional(),
        followUpOnly: z.boolean().optional(),
        sla: z.enum(['due_soon', 'overdue']).optional(),
        sentiment: z.enum(['negative', 'neutral', 'positive']).optional(),
        intent: z
          .string()
          .regex(/^[a-z][a-z0-9_]{0,39}$/)
          .optional(),
        from: z.string().optional(),
        to: z.string().optional(),
      })
      .optional(),
    assignedTo: z.string().uuid().nullable().optional(),
    snoozedUntil: z.string().datetime().nullable().optional(),
    label: z.string().max(40).optional(),
  }),
});

/** Bulk action over many contacts. */
export const waBulkContactsSchema = z.object({
  body: z.object({
    action: z.enum([
      'tag',
      'untag',
      'optIn',
      'optOut',
      'block',
      'unblock',
      'addSuppression',
      // The inverse of the line above — a bulk suppression could only be undone
      // one contact at a time.
      'removeSuppression',
      'erase',
    ]),
    ...bulkSelection,
    filters: z
      .object({
        optInStatus: z.nativeEnum(WaOptInStatus).optional(),
        tag: z.string().optional(),
        // Multi-tag (OR) selection, matching what a saved segment stores and what
        // the campaign audience resolver does with it. `tag` stays for the single
        // -tag callers.
        tags: z.array(z.string().max(40)).max(50).optional(),
        // A saved segment applied on the contacts page. Accepted here so "select
        // all N matching" acts on exactly the rows the page counted — the list
        // resolves the segment with the launch predicate, and a bulk action that
        // ignored it would opt out (or erase) a wider set than was on screen.
        segmentId: z.string().uuid().optional(),
        blocked: z.boolean().optional(),
        onPlatform: z.boolean().optional(),
        role: z.nativeEnum(Role).optional(),
        // On / off the do-not-contact list, so "select all N matching" over a
        // suppression-filtered page acts on exactly those rows.
        suppressed: z.boolean().optional(),
        q: z.string().optional(),
      })
      .optional(),
    tag: z.string().max(40).optional(),
  }),
});

export const waSettingsSchema = z.object({
  body: z.object({
    // Structured, not z.any().
    //
    // The timezone was free text with no validation, and an invalid IANA name makes
    // Intl silently fall back to SERVER local time — so business hours, away
    // messages and every time-bucketed analytic quietly ran in the wrong timezone
    // with nothing to indicate it.
    businessHours: z
      .object({
        tz: z
          .string()
          .refine(
            (t) => {
              try {
                new Intl.DateTimeFormat(undefined, { timeZone: t });
                return true;
              } catch {
                return false;
              }
            },
            { message: 'Not a valid IANA timezone name (e.g. Asia/Kolkata)' }
          )
          .optional(),
        // Present-but-empty is meaningful: `days: []` says "closed all week, send
        // the away message to everything", which is NOT the same as omitting the
        // key (not configured => always open). Both the engine and the editor
        // depend on that distinction, so there is deliberately no `.min(1)` here.
        //
        // Several windows may share a `day` — a split shift (09:00-13:00 and
        // 14:00-18:00 with a lunch closure) is two rows for the same weekday.
        days: z
          .array(
            z.object({
              day: z.number().int().min(0).max(6),
              open: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM'),
              close: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM'),
            })
          )
          .max(70)
          .optional(),
        // Calendar-date overrides — public holidays, one-off shutdowns, half
        // days. Checked before the weekly grid. `repeatsAnnually` matches on
        // MM-DD so a fixed-date holiday is entered once, not every year.
        exceptions: z
          .array(
            z.object({
              date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
              closed: z.boolean().optional(),
              open: z
                .string()
                .regex(/^\d{2}:\d{2}$/, 'Use HH:MM')
                .optional(),
              close: z
                .string()
                .regex(/^\d{2}:\d{2}$/, 'Use HH:MM')
                .optional(),
              repeatsAnnually: z.boolean().optional(),
              label: z.string().max(80).optional(),
            })
          )
          .max(200)
          .optional(),
      })
      .nullable()
      .optional(),
    awayMessage: z.string().nullable().optional(),
    welcomeMessage: z.string().nullable().optional(),
    // The whole message when it is more than text (a photo, buttons, a list...);
    // the text column above then holds its plain-text form
    awayContent: z
      .lazy(() => waReplyContentSchema)
      .nullable()
      .optional(),
    welcomeContent: z
      .lazy(() => waReplyContentSchema)
      .nullable()
      .optional(),
    autoReplyEnabled: z.boolean().optional(),
    awayMode: z.boolean().optional(),
    // Minutes, floored at 1: the away claim is also what stops an inbound burst
    // from producing a burst of identical away replies, so a zero interval is
    // not a setting anyone can usefully ask for. A day is the ceiling — beyond
    // that "debounced" and "sent once ever" stop being distinguishable.
    awayDebounceMinutes: z.number().int().min(1).max(1440).optional(),
    marketingCapPer24h: z.number().int().optional(),
    retentionDays: z.number().int().nullable().optional(),
    optOutKeywords: z.array(z.string()).optional(),
    optInKeywords: z.array(z.string()).optional(),
    optOutConfirmationMessage: z.string().max(1024).nullable().optional(),
    // The whole confirmation when it is more than text: any message but a
    // template, which may not follow a STOP
    optOutConfirmationContent: z
      .lazy(() => waReplyContentSchema)
      .refine((c) => c.type !== 'template', {
        message: 'An opt-out cannot be confirmed with a template; use any other kind of message',
      })
      .nullable()
      .optional(),
    faqMenuEnabled: z.boolean().optional(),
    faqTriggerKeywords: z.array(z.string()).optional(),
    faqFallbackMessage: z.string().max(1024).nullable().optional(),
    faqFallbackContent: z
      .lazy(() => waReplyContentSchema)
      .nullable()
      .optional(),
    // Routing and SLAs (whatsapp-routing.service)
    autoAssignEnabled: z.boolean().optional(),
    autoAssignTrigger: z.enum(['new_chat', 'needs_human']).optional(),
    autoAssignOnlineOnly: z.boolean().optional(),
    slaFirstResponseMinutes: z.number().int().min(1).max(10080).nullable().optional(),
    slaNextResponseMinutes: z.number().int().min(1).max(10080).nullable().optional(),
    slaWarnPercent: z.number().int().min(10).max(95).optional(),
    slaBusinessHoursOnly: z.boolean().optional(),
    slaReassignOnBreach: z.boolean().optional(),
    csatAlertMax: z.number().int().min(1).max(5).nullable().optional(),
    scoreWindowDays: z.number().int().min(1).max(3650).nullable().optional(),
    assistFaqAnswer: z.boolean().optional(),
    assistFaqMinConfidence: z.number().int().min(40).max(95).optional(),
    assistAutoTag: z.boolean().optional(),
    assistHandoffNote: z.boolean().optional(),
    assistHandoff: z.enum(['off', 'asked', 'unanswered']).optional(),
    assistHandoffReply: z.string().trim().max(1024).nullable().optional(),
    campaignApprovalAbove: z.number().int().min(1).max(10_000_000).nullable().optional(),
    fallbackEmailEnabled: z.boolean().optional(),
    assistIntents: z
      .array(
        z.object({
          key: z
            .string()
            .trim()
            .regex(/^[a-z][a-z0-9_]{0,39}$/, 'Lower-case letters, digits and _'),
          label: z.string().trim().max(60).optional(),
          keywords: z.array(z.string().trim().min(1).max(60)).max(100),
        })
      )
      .max(40)
      .nullable()
      .optional(),
  }),
});

/**
 * The five matchers the engine actually implements (whatsapp-autoreply.service
 * `keywordMatches`). `substring` and `regex` were implemented and documented on
 * the model but missing from this enum, so the only way to get a rule using them
 * was to write the row by hand — and the engine now refuses any value outside
 * this list rather than silently treating it as `contains`.
 */
export const WA_MATCH_TYPES = ['exact', 'contains', 'starts', 'substring', 'regex'] as const;

export const waKeywordRuleSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(120),
    match: z.string().min(1).max(200),
    matchType: z.enum(WA_MATCH_TYPES).optional(),
    replyText: z.string().nullable().optional(),
    // Any WhatsApp message as the reply (a photo, buttons, a list, a location...)
    replyContent: z
      .lazy(() => waReplyContentSchema)
      .nullable()
      .optional(),
    replyTemplateId: z.string().uuid().nullable().optional(),
    replyVariables: z.array(z.string()).optional().nullable(),
    // 'handoff' routes the thread to a human instead of answering it. A rule
    // could previously only say something, so "talk to a human" replied with a
    // canned sentence and escalated to nobody.
    action: z.enum(['reply', 'handoff']).optional(),
    handoffAssignee: z.string().max(120).nullable().optional(),
    handoffLabel: z.string().max(40).nullable().optional(),
    handoffStatus: z.enum(['OPEN', 'PENDING']).nullable().optional(),
    isActive: z.boolean().optional(),
    priority: z.number().int().optional(),
  }),
});

/**
 * Patch an existing rule. Every field optional — the manager's enable/disable
 * toggle sends `isActive` alone. The PATCH route carried no schema at all, so an
 * unvalidated body went straight into Prisma.
 */
export const waKeywordRuleUpdateSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(120).optional(),
    match: z.string().min(1).max(200).optional(),
    matchType: z.enum(WA_MATCH_TYPES).optional(),
    replyText: z.string().nullable().optional(),
    replyContent: z
      .lazy(() => waReplyContentSchema)
      .nullable()
      .optional(),
    replyTemplateId: z.string().uuid().nullable().optional(),
    replyVariables: z.array(z.string()).optional().nullable(),
    action: z.enum(['reply', 'handoff']).optional(),
    handoffAssignee: z.string().max(120).nullable().optional(),
    handoffLabel: z.string().max(40).nullable().optional(),
    handoffStatus: z.enum(['OPEN', 'PENDING']).nullable().optional(),
    isActive: z.boolean().optional(),
    priority: z.number().int().optional(),
  }),
});

export const waNoteSchema = z.object({
  body: z.object({
    body: z.string().min(1).max(4096),
  }),
});

/** Same shape as create — an edit replaces the note body outright. */
export const waNoteUpdateSchema = waNoteSchema;

/**
 * FAQ menu rows. All five FAQ routes used to carry no schema at all.
 *
 * `question` is capped at 24 because that is WhatsApp's hard limit on an
 * interactive-list row title: anything longer is chopped in the menu the
 * customer actually sees, and the cap only existed as a `maxLength` on one text
 * input, so an API caller or an import could write a question that rendered
 * truncated. `answer` is capped at Meta's 4096-char text-body limit: a longer
 * answer is rejected at send time, which means the customer taps the FAQ row and
 * receives nothing at all.
 */
export const waFaqSchema = z.object({
  body: z
    .object({
      question: z.string().min(1).max(24),
      // The plain text; derived from `answerContent` when one is sent
      answer: z.string().max(4096).optional(),
      answerContent: z
        .lazy(() => waReplyContentSchema)
        .nullable()
        .optional(),
      order: z.number().int().min(0).max(10000).optional(),
      isActive: z.boolean().optional(),
    })
    .refine((b) => !!(b.answerContent || b.answer?.trim()), { message: 'Write the answer' }),
});

/** Patch an existing FAQ — the manager's active toggle sends `isActive` alone. */
export const waFaqUpdateSchema = z.object({
  body: z.object({
    question: z.string().min(1).max(24).optional(),
    answer: z.string().min(1).max(4096).optional(),
    answerContent: z
      .lazy(() => waReplyContentSchema)
      .nullable()
      .optional(),
    order: z.number().int().min(0).max(10000).optional(),
    isActive: z.boolean().optional(),
  }),
});

export const waFaqReorderSchema = z.object({
  body: z.object({
    ids: z.array(z.string().uuid()).max(200),
  }),
});

export const waLabelsSchema = z.object({
  body: z.object({
    labels: z.array(z.string().max(40)).max(20),
  }),
});

export const waSnoozeSchema = z.object({
  body: z.object({
    snoozedUntil: z.string().datetime().nullable().optional(),
  }),
});

/** Start a bot flow on a conversation by hand. */
export const waStartBotFlowSchema = z.object({
  body: z.object({
    flowId: z.string().min(1).max(64),
  }),
});

export const waBotPauseSchema = z.object({
  body: z.object({
    botPausedUntil: z.string().datetime().nullable().optional(),
  }),
});

export const waSequenceStepsSchema = z.object({
  body: z.object({
    steps: z.array(sequenceStep),
  }),
});

/** Add a phone to the campaign suppression (do-not-contact) list. */
export const waSuppressionSchema = z.object({
  body: z.object({
    // A number, or `bsuid:<Meta user ID>` for a customer whose number Meta
    // withholds (a WhatsApp username)
    phone: z.union([
      z.string().min(8).max(20),
      z.string().regex(/^bsuid:[A-Za-z0-9._-]{3,64}$/, 'Not a WhatsApp user ID'),
    ]),
    reason: z.string().max(500).optional(),
  }),
});

/**
 * Bulk do-not-contact upload. Capped at the same 5000 rows as the contact
 * import — both are "an operator pasted a file into the browser", and the same
 * request budget applies.
 */
export const waSuppressionImportSchema = z.object({
  body: z.object({
    phones: z.array(z.string().min(8).max(20)).min(1).max(5000),
    reason: z.string().max(500).optional(),
  }),
});

/** Create a saved audience segment (named, reusable audience filter). */
export const waSegmentSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(120),
    description: z.string().max(500).optional(),
    // The audience grammar — validated here rather than stored free-form, so a
    // mistyped operator is refused instead of quietly widening a saved audience.
    filter: waSegmentFilterSchema,
  }),
});

/**
 * PATCH body for a saved segment. Separate from the create schema because every
 * field is optional here — and because the update route had NO validation at all,
 * so `req.body` went straight into a Prisma update and any column on WaSegment
 * (id, createdAt, createdBy) was writable by the caller.
 */
export const waUpdateSegmentSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(120).optional(),
    description: z.string().max(500).nullable().optional(),
    filter: waSegmentFilterSchema.optional(),
  }),
});

/** Record a conversion attributed to a campaign / contact. */
export const waConversionSchema = z.object({
  body: z.object({
    campaignId: z.string().uuid().optional(),
    contactId: z.string().uuid().optional(),
    // `.min(0)`: a negative conversion is not a refund, it is a typo. Unbounded,
    // a stray minus sign silently subtracted from campaign revenue.
    valuePaise: z.number().int().min(0).max(1_000_000_000_00).optional(),
    note: z.string().max(1000).optional(),
    occurredAt: z.string().datetime().optional(),
    // What Meta's Conversions API is told this was (the configured default when omitted)
    eventName: z.enum(CAPI_EVENTS).optional(),
  }),
});

/**
 * Server-to-server conversion postback (POST /whatsapp/ingest/conversions).
 *
 * Identifies the contact by phone (what a website or CRM actually has) rather
 * than by our internal id, and REQUIRES an `externalId` so a retried postback is
 * deduplicated instead of double-counted.
 */
export const waConversionIngestSchema = z.object({
  body: z.object({
    externalId: z.string().min(1).max(200),
    phone: z.string().min(8).max(20).optional(),
    contactId: z.string().uuid().optional(),
    campaignId: z.string().uuid().optional(),
    valuePaise: z.number().int().min(0).max(1_000_000_000_00).optional(),
    note: z.string().max(1000).optional(),
    occurredAt: z.string().datetime().optional(),
    eventName: z.enum(CAPI_EVENTS).optional(),
  }),
});

/* ── Conversational bot flows ─────────────────────────────────────────────── */

/** Step kinds the flow engine implements (mirrors WA_BOT_STEP_KINDS). */
const WA_BOT_STEP_KIND_ENUM = [
  'message',
  'ask',
  'choice',
  'set_attribute',
  'send_template',
  'handoff',
  'end',
  // Ask for the customer's location (one tap) and wait for it
  'ask_location',
  // Send a WhatsApp Flow (a form) and wait for it to be submitted
  'ask_flow',
  // Go one way or another on answers, contact fields, tags, score, business hours
  'condition',
  // Pause, then carry on
  'wait',
  // Call an outside API and keep parts of its answer
  'api_call',
  // Add or remove a conversation label / a contact tag
  'label',
  'tag',
  // Carry on in another flow
  'go_to_flow',
] as const;

const botBranchRule = z.object({
  subject: z.string().trim().min(1).max(80),
  operator: z.enum([
    'equals',
    'not',
    'contains',
    'gt',
    'gte',
    'lt',
    'lte',
    'exists',
    'notExists',
    'has',
    'notHas',
    'in',
    'isTrue',
    'isFalse',
  ]),
  value: z.string().max(500).optional(),
});
const botBranch = z.object({
  label: z.string().trim().max(60).optional(),
  op: z.enum(['and', 'or']).optional(),
  rules: z.array(botBranchRule).min(1).max(10),
  next: z.string().trim().min(1).max(60),
});
const botApiConfig = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  url: z.string().trim().min(1).max(2048),
  headers: z
    .array(z.object({ name: z.string().trim().min(1).max(100), value: z.string().max(2000) }))
    .max(10)
    .optional(),
  body: z.string().max(10000).optional(),
  map: z
    .array(
      z.object({ path: z.string().trim().min(1).max(200), slot: z.string().trim().min(1).max(60) })
    )
    .max(20)
    .optional(),
  timeoutMs: z.number().int().min(1000).max(30000).optional(),
});

export const waBotFlowSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(120),
    description: z.string().max(500).nullable().optional(),
    isActive: z.boolean().optional(),
    triggerType: z.enum(WA_BOT_TRIGGER_TYPES).optional(),
    triggerKeywords: z.array(z.string().min(1).max(200)).max(50).optional(),
    triggerMatchType: z.enum(WA_MATCH_TYPES).optional(),
    entryStepKey: z.string().max(60).nullable().optional(),
    // A minute is the floor and a week the ceiling: a session that can never
    // expire is a customer whose next message, weeks later, is read as the
    // answer to a question they have forgotten being asked.
    timeoutMinutes: z.number().int().min(1).max(10080).optional(),
    escapeKeywords: z.array(z.string().min(1).max(60)).max(20).optional(),
    // Typed mid-flow to go back to the main menu (menuStepKey, else the start)
    menuKeywords: z.array(z.string().min(1).max(60)).max(20).optional(),
    menuStepKey: z.string().max(60).nullable().optional(),
    cancelMessage: z.string().max(1024).nullable().optional(),
    // The whole cancel message when it is more than text
    cancelContent: z
      .lazy(() => waReplyContentSchema)
      .nullable()
      .optional(),
  }),
});

export const waBotFlowUpdateSchema = z.object({
  body: waBotFlowSchema.shape.body.partial(),
});

export const waBotStepSchema = z.object({
  body: z.object({
    /** Referenced by nextStepKey, choices[].next and every live session. */
    key: z
      .string()
      .min(1)
      .max(60)
      .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphens or underscores'),
    kind: z.enum(WA_BOT_STEP_KIND_ENUM).optional(),
    prompt: z.string().max(1024).nullable().optional(),
    saveAs: z
      .string()
      .max(60)
      .regex(/^[A-Za-z0-9_.-]*$/, 'Use letters, numbers, dots, hyphens or underscores')
      .nullable()
      .optional(),
    validation: z.enum(['text', 'number', 'email', 'phone']).optional(),
    // Up to 3 options go out as reply buttons (20 characters each), 4 to 10 as
    // a list (24, with a description); the service checks which limit applies.
    choices: z
      .array(
        z.object({
          label: z.string().min(1).max(BOT_LIST_LABEL_MAX),
          value: z.string().max(120).optional(),
          next: z.string().max(60).optional(),
          description: z.string().max(BOT_LIST_DESCRIPTION_MAX).optional(),
        })
      )
      .max(BOT_MENU_MAX_OPTIONS)
      .nullable()
      .optional(),
    listButtonText: z.string().max(BOT_LIST_BUTTON_MAX).nullable().optional(),
    retryMessage: z.string().max(1024).nullable().optional(),
    // The whole "answer not accepted" message when it is more than text
    retryContent: z
      .lazy(() => waReplyContentSchema)
      .nullable()
      .optional(),
    value: z.string().max(1024).nullable().optional(),
    // message / handoff / end: the message as any WhatsApp message; ask_flow:
    // the WhatsApp Flow sent (an interactive flow message)
    content: z
      .lazy(() => waReplyContentSchema)
      .nullable()
      .optional(),
    // choice: a header above the menu and small print under it
    menuHeader: waMenuHeaderSchema.nullable().optional(),
    menuFooter: z.string().max(60).nullable().optional(),
    templateId: z.string().uuid().nullable().optional(),
    templateVariables: z.array(z.string()).nullable().optional(),
    handoffAssignee: z.string().max(120).nullable().optional(),
    handoffLabel: z.string().max(40).nullable().optional(),
    handoffStatus: z.enum(['OPEN', 'PENDING']).nullable().optional(),
    nextStepKey: z.string().max(60).nullable().optional(),
    order: z.number().int().min(0).max(999).optional(),
    branches: z.array(botBranch).max(10).nullable().optional(),
    apiConfig: botApiConfig.nullable().optional(),
    failStepKey: z.string().max(60).nullable().optional(),
    waitMinutes: z.number().int().min(1).max(43200).nullable().optional(),
    targetFlowId: z.string().max(64).nullable().optional(),
    action: z.enum(['add', 'remove']).nullable().optional(),
  }),
});

/** Publish a bot flow's draft, with a note */
export const waBotFlowPublishSchema = z.object({
  body: z.object({ note: z.string().trim().max(200).nullable().optional() }),
});

/** One turn of a bot flow test */
export const waBotFlowSimulateSchema = z.object({
  body: z.object({
    source: z.enum(['draft', 'live']).optional(),
    state: z
      .object({
        stepKey: z.string().max(60).nullable(),
        slots: z.record(z.string(), z.string().max(2000)),
        retries: z.number().int().min(0).max(10),
      })
      .nullable()
      .optional(),
    input: z
      .object({
        text: z.string().max(4096).optional(),
        option: z.number().int().min(0).max(20).optional(),
        location: z
          .object({
            latitude: z.number(),
            longitude: z.number(),
            name: z.string().max(200).optional(),
            address: z.string().max(500).optional(),
          })
          .optional(),
        form: z.record(z.string(), z.string().max(2000)).optional(),
      })
      .optional(),
    contactId: z.string().max(64).optional(),
    apiOutcome: z.enum(['ok', 'fail']).optional(),
  }),
});

export const waBotStepUpdateSchema = z.object({
  body: waBotStepSchema.shape.body.partial(),
});

// The outbound webhook schemas the WhatsApp Cloud Module had here (its event
// list, URL guard, create and update) aren't used: WhatsApp → Webhooks runs on
// Hire Adda's webhooks v2 (schemas/webhook.schema.ts, services/webhooks/
// url-safety.ts, and the catalogue's WhatsApp group in services/webhooks/catalog.ts).

/** Edit an existing template. Name and language are immutable at Meta. */
export const waEditTemplateSchema = z.object({
  body: z
    .object({
      category: z.enum(['MARKETING', 'UTILITY', 'AUTHENTICATION']).optional(),
      // Same structural rules as the create path: an edit is re-reviewed by Meta
      // from scratch, so a malformed edit costs the same round trip and, unlike a
      // create, also takes an already-APPROVED template out of service.
      components: templateComponentsSchema,
      variableSample: z.any().optional(),
      parameterFormat: z.enum(['POSITIONAL', 'NAMED']).optional(),
      messageSendTtlSeconds: z.number().int().min(30).max(MM_TTL_MAX_SECONDS).optional(),
    })
    .superRefine(refineParameterFormat)
    .superRefine(refineTemplateTtl),
});

/** Create a Flow on Meta (starts as DRAFT). */
/** Meta's Flow categories. */
const WA_FLOW_CATEGORY_ENUM = [
  'SIGN_UP',
  'SIGN_IN',
  'APPOINTMENT_BOOKING',
  'LEAD_GENERATION',
  'CONTACT_US',
  'CUSTOMER_SUPPORT',
  'SURVEY',
  'OTHER',
] as const;

export const waFlowCreateSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(200),
    categories: z.array(z.enum(WA_FLOW_CATEGORY_ENUM)).min(1),
    endpointUri: z.string().url().optional(),
  }),
});

/**
 * Create one of the ready-made (dynamic) forms. `source` is a key of
 * whatsapp-flow-sources FLOW_DATA_SOURCE_KEYS; the name defaults to the form's own.
 */
export const waFlowFromSourceSchema = z.object({
  body: z.object({
    source: z.enum(FLOW_DATA_SOURCE_KEYS),
    name: z.string().trim().max(200).optional(),
  }),
});

/** Replace a Flow’s JSON definition. */
export const waFlowJsonSchema = z.object({
  body: z.object({ flowJson: z.any() }),
});

/** A Flow's name, categories or data endpoint (Meta calls only an https address). */
export const waFlowUpdateSchema = z.object({
  body: z
    .object({
      name: z.string().trim().min(1).max(200).optional(),
      categories: z.array(z.enum(WA_FLOW_CATEGORY_ENUM)).min(1).optional(),
      endpointUri: z
        .string()
        .trim()
        .url()
        .regex(/^https:\/\//i, 'Meta calls only an https:// address')
        .optional(),
    })
    .refine(
      (b) => b.name !== undefined || b.categories !== undefined || b.endpointUri !== undefined,
      'Nothing to change'
    ),
});

/** Duplicate a Flow as a new draft under this name. */
export const waFlowCloneSchema = z.object({
  body: z.object({ name: z.string().trim().min(1).max(200) }),
});

/**
 * Connect another WhatsApp business number.
 *
 * The token is optional: leaving it out means this number sends with
 * META_WHATSAPP_TOKEN, which is what a second number on the SAME WABA needs.
 * A number on another WABA needs its own.
 */
export const waChannelCreateSchema = z.object({
  body: z.object({
    phoneNumberId: z.string().min(5).max(64).regex(/^\d+$/, 'Meta phone number IDs are numeric'),
    wabaId: z.string().min(5).max(64).optional(),
    displayPhone: z.string().max(24).optional(),
    displayName: z.string().max(120).optional(),
    accessToken: z.string().min(20).max(2000).optional(),
    isDefault: z.boolean().optional(),
  }),
});

/** Edit a channel, or rotate its token (null clears it back to the env token). */
export const waChannelUpdateSchema = z.object({
  body: z.object({
    wabaId: z.string().min(5).max(64).optional(),
    displayPhone: z.string().max(24).optional(),
    displayName: z.string().max(120).nullable().optional(),
    accessToken: z.string().min(20).max(2000).nullable().optional(),
    isActive: z.boolean().optional(),
  }),
});

/* ── Platform features: identity, links, ads, groups, marketing, keys ─────── */

/** Request a new display name for a number (Meta reviews it). */
export const waDisplayNameSchema = z.object({
  body: z.object({
    displayName: z.string().trim().min(3, 'A display name needs at least 3 characters').max(512),
  }),
});

const httpsUrl = z
  .string()
  .trim()
  .url('Enter a full address starting with https://')
  .max(2000)
  .refine((u) => /^https?:\/\//i.test(u), 'Enter a full address starting with https://');

/** Request an Official Business Account (blue tick) for a number. */
export const waObaRequestSchema = z.object({
  body: z.object({
    businessWebsiteUrl: httpsUrl,
    primaryCountryOfOperation: z.string().trim().min(2).max(80),
    primaryLanguage: z.string().trim().min(2).max(80),
    parentBusinessOrBrand: z.string().trim().max(200).optional(),
    // Press coverage and the like that show the business is notable
    supportingLinks: z.array(httpsUrl).min(1, 'Add at least one link').max(5),
    additionalSupportingInformation: z.string().trim().max(2000).optional(),
  }),
});

/** A QR code / short chat link's prefilled message. */
export const waQrCodeSchema = z.object({
  body: z.object({
    prefilledMessage: z
      .string()
      .trim()
      .min(1, 'Enter the message to prefill')
      .max(QR_PREFILLED_MAX, `Meta allows up to ${QR_PREFILLED_MAX} characters`),
  }),
});

export const waQrImageQuerySchema = z.object({
  query: z.object({
    // Only wa.me links are drawn (checked again where the image is made)
    link: z
      .string()
      .max(1000)
      .regex(/^https:\/\/wa\.me\//, 'Only wa.me links can be drawn'),
    format: z.enum(['png', 'svg']).optional(),
    size: z.coerce.number().int().min(128).max(2048).optional(),
    download: z.enum(['1', 'true']).optional(),
    channelId: z.string().uuid().optional(),
  }),
});

/** A click-to-WhatsApp ad's welcome message sequence. */
export const waWelcomeSequenceSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Name the sequence').max(256),
    text: z.string().trim().min(1, 'Write the welcome message').max(1024),
    autofillMessage: z.string().trim().max(500).nullable().optional(),
    iceBreakers: z
      .array(z.string().trim().min(1).max(80))
      .max(WELCOME_ICE_BREAKERS_MAX, `Up to ${WELCOME_ICE_BREAKERS_MAX} suggested questions`)
      .optional(),
  }),
});

/** Create a template group. */
export const waTemplateGroupCreateSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Name the group').max(TEMPLATE_GROUP_NAME_MAX),
    description: z.string().trim().max(TEMPLATE_GROUP_DESCRIPTION_MAX).nullable().optional(),
    templateIds: z.array(z.string().uuid()).min(1, 'Choose at least one template').max(500),
  }),
});

/** Rename a group, or add and remove templates. */
export const waTemplateGroupUpdateSchema = z.object({
  body: z
    .object({
      name: z.string().trim().min(1).max(TEMPLATE_GROUP_NAME_MAX).optional(),
      description: z.string().trim().max(TEMPLATE_GROUP_DESCRIPTION_MAX).nullable().optional(),
      addTemplateIds: z.array(z.string().uuid()).max(500).optional(),
      removeTemplateIds: z.array(z.string().uuid()).max(500).optional(),
    })
    .refine(
      (b) =>
        b.name !== undefined ||
        b.description !== undefined ||
        !!b.addTemplateIds?.length ||
        !!b.removeTemplateIds?.length,
      'Nothing to change'
    ),
});

export const waTemplateGroupAnalyticsQuerySchema = z.object({
  query: z.object({
    // Comma-separated Meta group ids (up to 10)
    groupIds: z
      .string()
      .min(1)
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
      .pipe(z.array(z.string().regex(/^\d+$/, 'Group ids are numeric')).min(1).max(10)),
    days: z.coerce.number().int().min(1).max(90).optional(),
  }),
});

/** Each creative optimisation, opted in or out; features left out are unchanged */
const creativeFeaturesSchema = z.partialRecord(
  z.enum(MM_CREATIVE_FEATURES),
  z.enum(['OPT_IN', 'OPT_OUT'])
);

/** Our routing choices for marketing sends. */
export const waMarketingRoutingSchema = z.object({
  body: z
    .object({
      routeMarketing: z.boolean().optional(),
      productPolicy: z.enum(MM_PRODUCT_POLICIES).optional(),
      activitySharing: z.boolean().nullable().optional(),
    })
    .refine((b) => Object.keys(b).length > 0, 'Nothing to change'),
});

/** Block or allow marketing templates on the ordinary endpoint. */
export const waMarketingCloudApiSchema = z.object({
  body: z.object({ disabled: z.boolean() }),
});

/** The account-wide creative optimisation choices. */
export const waCreativeFeaturesSchema = z.object({
  body: z.object({ creativeFeatures: creativeFeaturesSchema }),
});

/** A marketing template's creative choices, maximum price and delivery lifetime. */
export const waTemplateOptimizationSchema = z.object({
  body: z
    .object({
      creativeFeatures: creativeFeaturesSchema.optional(),
      maxPrice: z
        .object({
          // Per 1,000 deliveries, in the account currency's smallest unit (paise)
          bidAmountMinor: z.number().int().min(1).max(1_000_000_000),
          countryMultipliers: z
            .record(
              z.string().regex(/^[A-Z]{2}$/, 'Use two-letter country codes (IN, AE)'),
              z.number().gt(0, 'A multiplier must be above 0').max(10, 'At most 10')
            )
            .refine(
              (m) => Object.keys(m).length <= MAX_PRICE_COUNTRY_OVERRIDES_MAX,
              `Up to ${MAX_PRICE_COUNTRY_OVERRIDES_MAX} countries`
            )
            .optional(),
        })
        .nullable()
        .optional(),
      ttlSeconds: z
        .number()
        .int()
        .min(MM_TTL_MIN_SECONDS, 'At least 12 hours for a marketing template')
        .max(MM_TTL_MAX_SECONDS, 'At most 30 days')
        .optional(),
    })
    .refine((b) => Object.keys(b).length > 0, 'Nothing to change'),
});

/** Send the max-price agreement to the person who will sign it. */
export const waMaxPriceAgreementSchema = z.object({
  body: z.object({
    signerName: z.string().trim().min(2).max(200),
    signerEmail: z.string().trim().email('Enter a valid email address').max(320),
  }),
});

export const waReachEstimateQuerySchema = z.object({
  query: z.object({
    countries: z
      .string()
      .min(2)
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      )
      .pipe(
        z
          .array(z.string().regex(/^[A-Z]{2}$/))
          .min(1)
          .max(50)
      ),
    interval: z.enum(MM_REACH_INTERVALS).optional(),
    channelId: z.string().uuid().optional(),
  }),
});

/** Conversions API settings. */
export const waCapiSettingsSchema = z.object({
  body: z
    .object({
      enabled: z.boolean().optional(),
      pageId: z
        .string()
        .trim()
        .regex(/^\d{5,30}$/, 'A Facebook Page id is numeric')
        .nullable()
        .optional(),
      defaultEvent: z.enum(CAPI_EVENTS).optional(),
      currency: z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/, 'Use a three-letter currency code (INR)')
        .optional(),
    })
    .refine((b) => Object.keys(b).length > 0, 'Nothing to change'),
});

/* ── Agents, routing and SLAs (whatsapp-routing.service) ── */

const agentStatus = z.enum(['ONLINE', 'AWAY', 'OFFLINE']);
const languageCodes = z.array(z.string().trim().min(2).max(8)).max(20);
const labelNames = z.array(z.string().trim().min(1).max(60)).max(50);

/** An agent saying whether they take chats now. */
export const waAgentStatusSchema = z.object({
  body: z.object({ status: agentStatus }),
});

/** A manager changing an agent. */
export const waAgentUpdateSchema = z.object({
  body: z
    .object({
      status: agentStatus.optional(),
      maxOpenChats: z.number().int().min(0).max(500).optional(),
      languages: languageCodes.optional(),
      skills: labelNames.optional(),
      isManager: z.boolean().optional(),
      isActive: z.boolean().optional(),
    })
    .refine((b) => Object.keys(b).length > 0, { message: 'Nothing to change' }),
});

const ruleBody = z.object({
  name: z.string().trim().min(1).max(80),
  priority: z.number().int().min(-1000).max(1000).optional(),
  isActive: z.boolean().optional(),
  matchLabels: labelNames.optional(),
  matchLanguages: languageCodes.optional(),
  matchChannelIds: z.array(z.string().min(1).max(64)).max(20).optional(),
  strategy: z.enum(['round_robin', 'least_busy']).optional(),
  agentIds: z.array(z.string().min(1).max(64)).max(200).optional(),
});

/** A routing rule: which chats, and which agents share them. */
export const waAssignmentRuleSchema = z.object({ body: ruleBody });

export const waAssignmentRuleUpdateSchema = z.object({
  body: ruleBody.partial().refine((b) => Object.keys(b).length > 0, {
    message: 'Nothing to change',
  }),
});

/* ── Contact fields and lead scoring ── */

const fieldType = z.enum(['TEXT', 'NUMBER', 'DATE', 'BOOLEAN', 'SELECT', 'EMAIL', 'URL', 'PHONE']);
const fieldBody = z.object({
  label: z.string().trim().min(1).max(80),
  type: fieldType,
  options: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  position: z.number().int().min(0).max(1000).optional(),
});

/** A contact field: its key is made from the label when not given, and never changes. */
export const waContactFieldSchema = z.object({
  body: fieldBody.extend({
    key: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{0,39}$/, 'Lower-case letters, digits and _, starting with a letter')
      .optional(),
  }),
});

export const waContactFieldUpdateSchema = z.object({
  body: fieldBody.partial().refine((b) => Object.keys(b).length > 0, {
    message: 'Nothing to change',
  }),
});

const scoreEvent = z.enum([
  'message_received',
  'order_placed',
  'campaign_replied',
  'link_clicked',
  'flow_submitted',
  'tag_added',
  'field_changed',
  'lifecycle_changed',
  'conversion',
  'rated',
  'opted_out',
]);
const scoreMatch = z
  .object({
    text: z.string().trim().max(200).optional(),
    linkId: z.string().max(64).optional(),
    flowId: z.string().max(64).optional(),
    campaignId: z.string().max(64).optional(),
    tag: z.string().trim().max(100).optional(),
    key: z.string().trim().max(60).optional(),
    value: z.string().trim().max(200).optional(),
    stage: z.string().trim().max(60).optional(),
    maxScore: z.number().int().min(1).max(5).optional(),
    minScore: z.number().int().min(1).max(5).optional(),
  })
  .nullable();
const scoreRuleBody = z.object({
  name: z.string().trim().min(1).max(120),
  event: scoreEvent,
  match: scoreMatch.optional(),
  points: z
    .number()
    .int()
    .min(-1000)
    .max(1000)
    .refine((n) => n !== 0, 'Points cannot be 0'),
  limit: z.enum(['each', 'once', 'daily']).optional(),
  isActive: z.boolean().optional(),
  position: z.number().int().min(0).max(1000).optional(),
});

/** A lead-scoring rule: when an event happens (and matches), add or take points. */
export const waScoreRuleSchema = z.object({ body: scoreRuleBody });

export const waScoreRuleUpdateSchema = z.object({
  body: scoreRuleBody.partial().refine((b) => Object.keys(b).length > 0, {
    message: 'Nothing to change',
  }),
});

/** Points added or taken by hand, with a reason. */
export const waScoreAdjustSchema = z.object({
  body: z.object({
    points: z
      .number()
      .int()
      .min(-100000)
      .max(100000)
      .refine((n) => n !== 0, 'Points cannot be 0'),
    reason: z.string().trim().max(200).optional(),
  }),
});

/* ── Automations ── */

const automationAction = z
  .object({
    type: z.enum([
      'send_message',
      'add_tag',
      'remove_tag',
      'set_field',
      'set_stage',
      'add_score',
      'add_label',
      'assign',
      'start_bot',
      'enroll_sequence',
      'notify',
      'webhook',
      'resolve',
      'wait',
    ]),
    content: z.unknown().optional(),
    tag: z.string().trim().max(100).optional(),
    key: z.string().trim().max(60).optional(),
    value: z.string().max(1000).optional(),
    stage: z.string().trim().max(60).optional(),
    points: z.number().int().min(-100000).max(100000).optional(),
    label: z.string().trim().max(60).optional(),
    to: z.string().trim().max(120).optional(),
    flowId: z.string().max(64).optional(),
    campaignId: z.string().max(64).optional(),
    notify: z.string().trim().max(120).optional(),
    message: z.string().max(1000).optional(),
    url: z.string().trim().max(2048).optional(),
    minutes: z.number().int().min(1).max(129600).optional(),
  })
  .strict();

const automationBody = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
  trigger: z.string().trim().min(1).max(40),
  triggerConfig: z.record(z.string(), z.unknown()).nullable().optional(),
  conditions: z
    .object({
      op: z.enum(['and', 'or']).optional(),
      rules: z
        .array(
          z.object({
            field: z.string().max(80),
            operator: z.string().max(40),
            value: z.unknown().optional(),
          })
        )
        .max(20)
        .optional(),
    })
    .nullable()
    .optional(),
  actions: z.array(automationAction).min(1).max(20),
  oncePerContact: z.boolean().optional(),
  cooldownMinutes: z.number().int().min(1).max(525600).nullable().optional(),
});

/** An automation: a trigger, conditions, and the steps it runs. */
export const waAutomationSchema = z.object({ body: automationBody });

export const waAutomationUpdateSchema = z.object({
  body: automationBody.partial().refine((b) => Object.keys(b).length > 0, {
    message: 'Nothing to change',
  }),
});

// ── Groups (Meta's Groups API) ──

/** A new group: its name, description and how people get in */
export const waGroupCreateSchema = z.object({
  body: z
    .object({
      channelId: z.string().trim().min(1).max(64).nullable().optional(),
      subject: z.string().trim().min(1).max(128),
      description: z.string().trim().max(2048).nullable().optional(),
      joinApprovalMode: z.enum(['auto_approve', 'approval_required']).optional(),
    })
    .strict(),
});

export const waGroupUpdateSchema = z.object({
  body: z
    .object({
      subject: z.string().trim().min(1).max(128).optional(),
      description: z.string().trim().max(2048).nullable().optional(),
    })
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Nothing to change' }),
});

export const waGroupSyncSchema = z.object({
  body: z
    .object({ channelId: z.string().trim().min(1).max(64).nullable().optional() })
    .strict()
    .optional(),
});

/** People to take out: phone numbers or BSUIDs, 8 at most */
export const waGroupRemoveSchema = z.object({
  body: z
    .object({ participants: z.array(z.string().trim().min(1).max(64)).min(1).max(8) })
    .strict(),
});

export const waGroupJoinAnswerSchema = z.object({
  body: z
    .object({
      ids: z.array(z.string().trim().min(1).max(128)).min(1).max(100),
      approve: z.boolean(),
    })
    .strict(),
});

/** Text, or a file already uploaded to Meta under the group's number, with a caption */
export const waGroupSendSchema = z.object({
  body: z
    .object({
      text: z.string().max(4096).nullable().optional(),
      media: z
        .object({
          id: z.string().trim().min(1).max(128),
          mime: z.string().trim().max(120).nullable().optional(),
          filename: z.string().trim().max(240).nullable().optional(),
        })
        .strict()
        .nullable()
        .optional(),
    })
    .strict()
    .refine((b) => !!b.text?.trim() || !!b.media, { message: 'Write a message or attach a file' }),
});

export const waGroupPinSchema = z.object({
  body: z
    .object({ pin: z.boolean(), days: z.number().int().min(1).max(30).nullable().optional() })
    .strict(),
});

/** Send a contact the invite link in their own chat ({link} marks where it goes) */
export const waGroupShareSchema = z.object({
  body: z
    .object({
      contactId: z.string().trim().min(1).max(64),
      text: z.string().max(1000).nullable().optional(),
    })
    .strict(),
});

// ── Media library ──

const libraryFile = z
  .object({
    key: z.string().trim().min(1).max(300),
    mime: z.string().trim().min(1).max(120),
    filename: z.string().trim().min(1).max(240),
    size: z.number().int().min(0),
  })
  .strict();

/** A file saved to the library, after its upload (POST /media-library/media) */
export const waLibraryItemSchema = z.object({
  body: z
    .object({
      title: z.string().trim().min(1).max(120),
      kind: z.enum(['image', 'video', 'audio', 'document', 'sticker']),
      file: libraryFile,
      caption: z.string().max(1024).nullable().optional(),
      tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    })
    .strict(),
});

export const waLibraryItemUpdateSchema = z.object({
  body: z
    .object({
      title: z.string().trim().min(1).max(120).optional(),
      caption: z.string().max(1024).nullable().optional(),
      tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    })
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Nothing to change' }),
});

export const waLibrarySendSchema = z.object({
  body: z
    .object({ caption: z.string().max(1024).nullable().optional() })
    .strict()
    .optional(),
});

// ── Campaign approval ──

export const waApprovalRequestSchema = z.object({
  body: z
    .object({ note: z.string().max(500).nullable().optional() })
    .strict()
    .optional(),
});

export const waApprovalDecideSchema = z.object({
  body: z
    .object({ approve: z.boolean(), note: z.string().max(500).nullable().optional() })
    .strict(),
});
