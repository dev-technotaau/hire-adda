import { prisma } from '../config/prisma';
import { publishAppEvent } from '../config/redis';
import {
  WA_CACHE_INVALIDATE_CHANNEL,
  WA_KEYWORD_CACHE_KEY,
  invalidateOptOutKeywordCache,
} from './whatsapp-contact.service';
import { Prisma } from '@prisma/client';
import { assertAutoMediaUsable, syncAutoMediaOwner } from './whatsapp-auto-media.service';
import {
  readReplyContent,
  splitReplyContent,
  type WaReplyContent,
} from '../utils/wa-reply-content';
import { emitWa } from '../utils/whatsapp-realtime';

/**
 * Singleton WhatsApp settings row (id="default"). Read-side upserts so the row
 * always exists with schema defaults, even on a fresh install.
 */
export async function getWaSettings() {
  return prisma.waSettings.upsert({
    where: { id: 'default' },
    create: { id: 'default' },
    update: {},
  });
}

/**
 * The settings messages that may be any WhatsApp message: the column with the
 * whole message, the text column beside it (its plain form, which also says the
 * message is set) and the owner of its files.
 */
const RICH_SETTINGS_MESSAGES = [
  ['welcomeContent', 'welcomeMessage', 'settings:welcome'],
  ['awayContent', 'awayMessage', 'settings:away'],
  ['optOutConfirmationContent', 'optOutConfirmationMessage', 'settings:opt-out-confirmation'],
  ['faqFallbackContent', 'faqFallbackMessage', 'settings:faq-fallback'],
] as const;

/** Apply a partial patch to the singleton settings row (upsert so it can't 404). */
export async function updateWaSettings(patch: {
  businessHours?: unknown;
  awayMessage?: string | null;
  welcomeMessage?: string | null;
  /** The whole message, when more than text; its plain text goes in the column above */
  awayContent?: WaReplyContent | null;
  welcomeContent?: WaReplyContent | null;
  autoReplyEnabled?: boolean;
  awayMode?: boolean;
  awayDebounceMinutes?: number;
  marketingCapPer24h?: number;
  retentionDays?: number | null;
  optOutKeywords?: string[];
  optInKeywords?: string[];
  optOutConfirmationMessage?: string | null;
  /** More than text: any message but a template */
  optOutConfirmationContent?: WaReplyContent | null;
  faqMenuEnabled?: boolean;
  faqTriggerKeywords?: string[];
  faqFallbackMessage?: string | null;
  faqFallbackContent?: WaReplyContent | null;
  autoAssignEnabled?: boolean;
  autoAssignTrigger?: string;
  autoAssignOnlineOnly?: boolean;
  slaFirstResponseMinutes?: number | null;
  slaNextResponseMinutes?: number | null;
  slaWarnPercent?: number;
  slaBusinessHoursOnly?: boolean;
  slaReassignOnBreach?: boolean;
  csatAlertMax?: number | null;
  scoreWindowDays?: number | null;
  assistFaqAnswer?: boolean;
  assistFaqMinConfidence?: number;
  assistAutoTag?: boolean;
  assistHandoffNote?: boolean;
  assistHandoff?: string;
  assistHandoffReply?: string | null;
  assistIntents?: Array<{ key: string; label?: string; keywords: string[] }> | null;
  campaignApprovalAbove?: number | null;
  fallbackEmailEnabled?: boolean;
}) {
  const data: Prisma.WaSettingsUpdateInput = {};
  if (patch.businessHours !== undefined) {
    data.businessHours =
      patch.businessHours === null
        ? Prisma.JsonNull
        : (patch.businessHours as Prisma.InputJsonValue);
  }
  if (patch.awayMessage !== undefined) data.awayMessage = patch.awayMessage;
  if (patch.welcomeMessage !== undefined) data.welcomeMessage = patch.welcomeMessage;
  if (patch.autoReplyEnabled !== undefined) data.autoReplyEnabled = patch.autoReplyEnabled;
  if (patch.awayMode !== undefined) data.awayMode = patch.awayMode;
  if (patch.awayDebounceMinutes !== undefined) {
    data.awayDebounceMinutes = patch.awayDebounceMinutes;
  }
  if (patch.marketingCapPer24h !== undefined) data.marketingCapPer24h = patch.marketingCapPer24h;
  if (patch.retentionDays !== undefined) data.retentionDays = patch.retentionDays;
  if (patch.optOutKeywords !== undefined) data.optOutKeywords = { set: patch.optOutKeywords };
  if (patch.optInKeywords !== undefined) data.optInKeywords = { set: patch.optInKeywords };
  if (patch.optOutConfirmationMessage !== undefined) {
    data.optOutConfirmationMessage = patch.optOutConfirmationMessage;
  }
  if (patch.faqMenuEnabled !== undefined) data.faqMenuEnabled = patch.faqMenuEnabled;
  if (patch.faqTriggerKeywords !== undefined) {
    data.faqTriggerKeywords = { set: patch.faqTriggerKeywords };
  }
  if (patch.faqFallbackMessage !== undefined) data.faqFallbackMessage = patch.faqFallbackMessage;
  // Routing and SLAs (whatsapp-routing.service)
  if (patch.autoAssignEnabled !== undefined) data.autoAssignEnabled = patch.autoAssignEnabled;
  if (patch.autoAssignTrigger !== undefined) data.autoAssignTrigger = patch.autoAssignTrigger;
  if (patch.autoAssignOnlineOnly !== undefined) {
    data.autoAssignOnlineOnly = patch.autoAssignOnlineOnly;
  }
  if (patch.slaFirstResponseMinutes !== undefined) {
    data.slaFirstResponseMinutes = patch.slaFirstResponseMinutes;
  }
  if (patch.slaNextResponseMinutes !== undefined) {
    data.slaNextResponseMinutes = patch.slaNextResponseMinutes;
  }
  if (patch.slaWarnPercent !== undefined) data.slaWarnPercent = patch.slaWarnPercent;
  if (patch.slaBusinessHoursOnly !== undefined) {
    data.slaBusinessHoursOnly = patch.slaBusinessHoursOnly;
  }
  if (patch.slaReassignOnBreach !== undefined) data.slaReassignOnBreach = patch.slaReassignOnBreach;
  if (patch.csatAlertMax !== undefined) data.csatAlertMax = patch.csatAlertMax;
  if (patch.scoreWindowDays !== undefined) data.scoreWindowDays = patch.scoreWindowDays;
  if (patch.assistFaqAnswer !== undefined) data.assistFaqAnswer = patch.assistFaqAnswer;
  if (patch.assistFaqMinConfidence !== undefined) {
    data.assistFaqMinConfidence = patch.assistFaqMinConfidence;
  }
  if (patch.assistAutoTag !== undefined) data.assistAutoTag = patch.assistAutoTag;
  if (patch.assistHandoffNote !== undefined) data.assistHandoffNote = patch.assistHandoffNote;
  if (patch.assistHandoff !== undefined) data.assistHandoff = patch.assistHandoff;
  if (patch.assistHandoffReply !== undefined) {
    data.assistHandoffReply = patch.assistHandoffReply?.trim() || null;
  }
  if (patch.campaignApprovalAbove !== undefined) {
    data.campaignApprovalAbove = patch.campaignApprovalAbove;
  }
  if (patch.fallbackEmailEnabled !== undefined) {
    data.fallbackEmailEnabled = patch.fallbackEmailEnabled;
  }
  if (patch.assistIntents !== undefined) {
    data.assistIntents =
      patch.assistIntents === null
        ? Prisma.DbNull
        : (patch.assistIntents as unknown as Prisma.InputJsonValue);
  }
  // A message that is more than text: kept whole, its plain text in the text
  // column (which is also what says the message is set at all). After the text
  // columns above, so a whole message's own plain form is what is kept.
  const rich = RICH_SETTINGS_MESSAGES.filter(([field]) => patch[field] !== undefined);
  const before = rich.length
    ? await prisma.waSettings.findUnique({
        where: { id: 'default' },
        select: {
          welcomeContent: true,
          awayContent: true,
          optOutConfirmationContent: true,
          faqFallbackContent: true,
        },
      })
    : null;
  for (const [field, textField, owner] of rich) {
    const content = patch[field];
    if (content === undefined) continue;
    await assertAutoMediaUsable(content, owner);
    const split = splitReplyContent(content);
    data[field] = split.content
      ? (split.content as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull;
    if (content) data[textField] = split.text;
  }

  const saved = await prisma.waSettings.upsert({
    where: { id: 'default' },
    create: { id: 'default', ...(data as Prisma.WaSettingsCreateInput) },
    update: data,
  });
  for (const [field, , owner] of rich) {
    await syncAutoMediaOwner(
      owner,
      readReplyContent(saved[field]),
      readReplyContent(before?.[field])
    );
  }

  // The opt-out detector caches these for 60s; drop the cache now so a keyword
  // the operator just added takes effect on the very next inbound message
  // rather than up to a minute later.
  // One cache invalidator covers both lists (see whatsapp-contact.service).
  //
  // The local call only reaches THIS process, and the process serving this
  // request is not the one running the inbound worker in any multi-process or
  // multi-replica deployment — so the publish is what actually makes the
  // "very next inbound message" promise true for the detector.
  if (patch.optOutKeywords !== undefined || patch.optInKeywords !== undefined) {
    invalidateOptOutKeywordCache();
    publishAppEvent(WA_CACHE_INVALIDATE_CHANNEL, WA_KEYWORD_CACHE_KEY);
  }

  // Settings are a singleton shared by every operator tab/device. Without this
  // fan-out the only refresh was the saving tab's own query invalidation, so one
  // operator flipping Away left the others rendering Online (and the Settings
  // screen showing stale business hours and auto-reply state) until something
  // unrelated happened to refetch — two operators could fight over the same
  // toggle without ever seeing each other's change. No conversationId: this is
  // account-wide, so it goes to the `wa:inbox` room every operator socket joins.
  emitWa('wa:settings', { settings: saved });

  return saved;
}
