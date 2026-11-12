import { z } from 'zod';
import { TicketCategory, TicketPriority, TicketStatus, TicketSatisfaction } from '@prisma/client';

/**
 * Help desk request bodies. Ticket and reply forms are multipart (files ride
 * along), so every field can arrive as a string: JSON values (`context`,
 * `attachmentKinds`, `tags`) are parsed, booleans accept "true"/"false".
 * A JSON body still works for older clients. The services clean the text
 * itself (utils/rich-text): multipart bodies skip the global sanitiser.
 */

const json = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => {
    if (typeof value !== 'string') return value;
    if (!value.trim()) return undefined;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }, schema);

const bool = z.preprocess(
  (v) => (v === 'true' || v === '1' ? true : v === 'false' || v === '0' || v === '' ? false : v),
  z.boolean()
);

const slug = z
  .string()
  .max(60)
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Invalid value');

/** Where the form sat (helpdesk plan D3). Unknown keys are dropped. */
export const submissionContextSchema = z
  .object({
    surface: slug.optional(),
    context: slug.optional(),
    form: slug.optional(),
    pageUrl: z.string().max(4000).optional(),
    pageTitle: z.string().max(300).optional(),
    previousUrl: z.string().max(4000).optional(),
    referrer: z.string().max(4000).optional(),
    client: z
      .object({
        locale: z.string().max(40).optional(),
        timezone: z.string().max(64).optional(),
        viewport: z.string().max(20).optional(),
        screen: z.string().max(20).optional(),
        platform: z.string().max(60).optional(),
        colorScheme: z.string().max(10).optional(),
      })
      .optional(),
  })
  .optional();

const attachmentKinds = json(
  z
    .array(z.enum(['SCREENSHOT', 'FILE']))
    .max(10)
    .optional()
);

const phone = z
  .string()
  .trim()
  .max(32)
  .optional()
  .or(z.literal('').transform(() => undefined));

const newTicketFields = {
  subject: z.string().trim().min(3, 'Add a subject of at least 3 characters').max(200),
  description: z
    .string()
    .trim()
    .min(10, 'Describe the problem in at least 10 characters')
    .max(5000),
  category: z
    .nativeEnum(TicketCategory, { error: 'Invalid ticket category' })
    .optional()
    .default('GENERAL'),
  priority: z.nativeEnum(TicketPriority, { error: 'Invalid ticket priority' }).optional(),
  phone,
  preferredContact: z.enum(['EMAIL', 'PHONE', 'WHATSAPP']).optional(),
  callbackWindow: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'ANYTIME']).optional(),
  context: json(submissionContextSchema),
  attachmentKinds,
  /** Honeypot: people never see or fill it */
  website: z.string().max(200).optional(),
};

export const createTicketSchema = z.object({
  body: z.object(newTicketFields),
});

export const createGuestTicketSchema = z.object({
  body: z.object({
    ...newTicketFields,
    name: z.string().trim().min(2, 'Enter your name').max(100),
    email: z.string().trim().email('Enter a valid email').max(254),
  }),
});

export const createStaffTicketSchema = z.object({
  body: z.object({
    ...newTicketFields,
    requesterEmail: z.string().trim().email('Enter a valid email').max(254),
    requesterName: z.string().trim().max(100).optional(),
    internalNote: z.string().max(20_000).optional(),
    notifyRequester: bool.optional().default(true),
  }),
});

const idParams = z.object({ id: z.string().min(1).max(64) });

export const ticketIdSchema = z.object({ params: idParams });

export const addMessageSchema = z.object({
  params: idParams,
  body: z.object({
    body: z.string().max(25_000).optional().default(''),
    isInternal: bool.optional().default(false),
    subject: z.string().max(200).optional(),
    macroId: z
      .string()
      .uuid()
      .optional()
      .or(z.literal('').transform(() => undefined)),
    statusAfter: z
      .nativeEnum(TicketStatus)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    attachmentKinds,
  }),
});

export const updateStatusSchema = z.object({
  params: idParams,
  body: z.object({
    status: z.nativeEnum(TicketStatus, { error: 'Invalid ticket status' }),
    note: z.string().max(500).optional(),
  }),
});

export const assignTicketSchema = z.object({
  params: idParams,
  body: z.object({
    assignedToId: z.string().min(1).nullable(),
  }),
});

export const triageTicketSchema = z.object({
  params: idParams,
  body: z
    .object({
      priority: z.nativeEnum(TicketPriority).optional(),
      category: z.nativeEnum(TicketCategory).optional(),
      tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
      subject: z.string().trim().min(3).max(200).optional(),
    })
    .refine((b) => Object.values(b).some((v) => v !== undefined), 'Nothing to change'),
});

export const mergeTicketSchema = z.object({
  params: idParams,
  body: z.object({ target: z.string().trim().min(1).max(64) }),
});

export const spamTicketSchema = z.object({
  params: idParams,
  body: z.object({ spam: z.boolean() }),
});

export const bulkTicketSchema = z.object({
  body: z.object({
    ids: z.array(z.string().min(1).max(64)).min(1).max(100),
    action: z.discriminatedUnion('type', [
      z.object({ type: z.literal('assign'), assignedToId: z.string().min(1).nullable() }),
      z.object({ type: z.literal('status'), status: z.nativeEnum(TicketStatus) }),
      z.object({ type: z.literal('priority'), priority: z.nativeEnum(TicketPriority) }),
      z.object({ type: z.literal('category'), category: z.nativeEnum(TicketCategory) }),
      z.object({ type: z.literal('spam') }),
      // Undoes "spam": reopens them, as each ticket's "Not spam" does
      z.object({ type: z.literal('notSpam') }),
    ]),
  }),
});

export const submitSatisfactionSchema = z.object({
  body: z.object({
    satisfaction: z.nativeEnum(TicketSatisfaction, { error: 'Invalid satisfaction value' }),
    comment: z.string().max(1000).optional(),
  }),
});

export const ticketQuerySchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    status: z.union([z.nativeEnum(TicketStatus), z.literal('ACTIVE')]).optional(),
    priority: z.nativeEnum(TicketPriority, { error: 'Invalid priority' }).optional(),
    category: z.nativeEnum(TicketCategory, { error: 'Invalid category' }).optional(),
    assignedToId: z.string().max(64).optional(),
    search: z.string().max(100).optional(),
    surface: slug.optional(),
    audience: z.enum(['CANDIDATE', 'EMPLOYER', 'GUEST', 'ADMIN']).optional(),
    tag: z.string().max(40).optional(),
    sla: z.enum(['breached', 'due_soon']).optional(),
    spam: z.enum(['exclude', 'only', 'include']).optional(),
    sort: z.enum(['updated', 'created', 'priority', 'due']).optional(),
  }),
});

export const attachmentParamsSchema = z.object({
  params: z.object({
    id: z.string().min(1).max(64),
    attachmentId: z.string().uuid(),
  }),
  query: z.object({ variant: z.enum(['thumb']).optional() }),
});

// ── The emailed access link (/support/ticket/:number?t=…) ──

const publicParams = z.object({
  ticketNumber: z.string().regex(/^TKT-\d{6,}$/i, 'Invalid ticket number'),
});
const tokenQuery = z.object({ t: z.string().length(32) });

export const publicTicketSchema = z.object({ params: publicParams, query: tokenQuery });

export const publicMessageSchema = z.object({
  params: publicParams,
  query: tokenQuery,
  body: z.object({
    body: z.string().max(5000).optional().default(''),
    attachmentKinds,
  }),
});

export const publicSatisfactionSchema = z.object({
  params: publicParams,
  query: tokenQuery,
  body: z.object({
    satisfaction: z.nativeEnum(TicketSatisfaction),
    comment: z.string().max(1000).optional(),
    fromSurvey: z.boolean().optional(),
  }),
});

export const publicAttachmentSchema = z.object({
  params: publicParams.extend({ attachmentId: z.string().uuid() }),
  query: tokenQuery.extend({ variant: z.enum(['thumb']).optional() }),
});

// ── Canned replies ──

const words = (max: number, each = 40) => z.array(z.string().trim().min(1).max(each)).max(max);

const macroFields = {
  title: z.string().trim().min(2).max(120),
  body: z.string().min(1).max(20_000),
  shortcut: z
    .string()
    .trim()
    .max(40)
    .regex(/^\/?[a-zA-Z0-9-]*$/, 'Letters, numbers and dashes only')
    .nullable()
    .optional(),
  categories: z.array(z.nativeEnum(TicketCategory)).max(30).optional(),
  audiences: z
    .array(z.enum(['CANDIDATE', 'EMPLOYER', 'GUEST']))
    .max(3)
    .optional(),
  keywords: words(30).optional(),
  setStatus: z.nativeEnum(TicketStatus).nullable().optional(),
  setPriority: z.nativeEnum(TicketPriority).nullable().optional(),
  addTags: words(10).optional(),
  isActive: z.boolean().optional(),
};

export const createMacroSchema = z.object({ body: z.object(macroFields) });
export const updateMacroSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.object(macroFields).partial(),
});
export const macroIdSchema = z.object({ params: z.object({ id: z.string().uuid() }) });

// ── Auto-reply rules ──

const ruleFields = {
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  trigger: z.enum(['TICKET_CREATED', 'REQUESTER_REPLIED']),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
  categories: z.array(z.nativeEnum(TicketCategory)).max(30).optional(),
  audiences: z
    .array(z.enum(['CANDIDATE', 'EMPLOYER', 'GUEST']))
    .max(3)
    .optional(),
  surfaces: words(20, 60).optional(),
  priorities: z.array(z.nativeEnum(TicketPriority)).max(4).optional(),
  keywords: words(40, 60).optional(),
  keywordScope: z.enum(['SUBJECT', 'BODY', 'BOTH']).optional(),
  businessHours: z.enum(['ANY', 'INSIDE', 'OUTSIDE']).optional(),
  replyBody: z.string().max(20_000).nullable().optional(),
  setPriority: z.nativeEnum(TicketPriority).nullable().optional(),
  assignToId: z.string().min(1).max(64).nullable().optional(),
  addTags: words(10).optional(),
};

export const createRuleSchema = z.object({ body: z.object(ruleFields) });
export const updateRuleSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.object(ruleFields).partial(),
});
export const ruleIdSchema = z.object({ params: z.object({ id: z.string().uuid() }) });

// ── Help desk settings (the service validates the merged document) ──

export const updateSupportSettingsSchema = z.object({
  body: z.record(z.string(), z.unknown()),
});
