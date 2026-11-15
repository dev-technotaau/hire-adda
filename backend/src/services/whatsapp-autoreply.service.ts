import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { businessClock, withinBusinessHours } from '../utils/whatsapp-business-hours';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { waAutomationTotal } from '../utils/whatsapp-metrics';
import { emitWa, emitWaToOperator } from '../utils/whatsapp-realtime';
import { isAssignableAgent } from './whatsapp-agents';
import { alertConversationAssigned } from './whatsapp-staff-alerts';
import { windowOpen } from './whatsapp-conversation.service';
import {
  sendSessionMessage,
  sendTemplateToConversation,
  sendInteractiveMessage,
} from './whatsapp-send.service';
import { resolveTemplateVars } from './whatsapp-campaign.service';
import {
  faqAnswerContent,
  faqMenuInteractive,
  listActiveFaqsForMenu,
} from './whatsapp-faq.service';
import { sendReplyContent } from './whatsapp-reply-content.service';
import {
  readReplyContent,
  type StoredInteractive,
  type StoredInteractiveHeader,
} from '../utils/wa-reply-content';
import { isRetryableErrorCode } from './whatsapp-error-codes';
import {
  readFlowState,
  saveFlowState,
  interpolate,
  validateAnswer,
  entryStep,
  menuStep,
  stepChoices,
  BOT_MENU_MAX_BUTTONS,
  BOT_MENU_MAX_OPTIONS,
  BOT_BUTTON_LABEL_MAX,
  BOT_LIST_LABEL_MAX,
  BOT_LIST_DESCRIPTION_MAX,
  BOT_LIST_BUTTON_MAX,
  BOT_MAX_FAILED_ANSWERS,
  pickBranch,
  stepBranches,
  readApiConfig,
  readPath,
  type BranchContext,
} from './whatsapp-botflow.service';
import { stepDropped, stepReached } from './whatsapp-bot-stats';
import { loadRuntimeFlow, loadRuntimeFlowsFor } from './whatsapp-bot-versions.service';
import {
  assistIndex,
  asksForPerson,
  confidentFaq,
  looksLikeQuestion,
  noteHandoffSummary,
} from './whatsapp-assist.service';
import { outboundRequest } from '../utils/wa-outbound-http';
import { hasContactTokens, resolveContactTokens } from '../utils/wa-contact-tokens';
import type { WaFlowState } from './whatsapp-botflow.service';
import type { WaBotFlow, WaBotStep, WaSettings } from '@prisma/client';

/**
 * Expand `{{name}}`-style tokens in a keyword rule's reply.
 *
 * The rule's text was sent verbatim, so a reply written as "Hi {{name}}, your
 * order is on the way" reached the customer with the braces intact — the
 * operator's own personalisation rendered to them as markup.
 *
 * The contact is fetched only when the text actually carries a token, so the
 * overwhelmingly common plain reply costs no extra round trip.
 */
async function expandRuleText(text: string, conversationId: string): Promise<string> {
  if (!hasContactTokens(text)) return text;
  const conv = await prisma.waConversation
    .findUnique({
      where: { id: conversationId },
      select: {
        contact: { select: { name: true, profileName: true, phone: true, attributes: true } },
      },
    })
    .catch(() => null);
  return resolveContactTokens(text, conv?.contact ?? null);
}

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Fallback away debounce, used only when the settings row carries no
 * `awayDebounceMinutes` (a fresh install, or a row written before the column
 * existed). The operator-facing value lives on WaSettings: 30 minutes is far too
 * long for a busy desk and far too short for a number that is staffed weekly,
 * and it used to be this constant with no way to see or change it.
 */
const AWAY_DEBOUNCE_MINUTES_DEFAULT = 30;

/** Never let the configured interval go below a minute — see awayDebounceSeconds. */
const AWAY_DEBOUNCE_MIN_SECONDS = 60;

/**
 * The away debounce for this settings row, in seconds.
 *
 * Floored at 60s deliberately: the claim is also what stops two messages that
 * arrive together from both being answered, so a zero/negative interval would
 * turn every inbound burst into a burst of identical away replies.
 */
function awayDebounceSeconds(settings: { awayDebounceMinutes?: number | null }): number {
  const minutes = settings.awayDebounceMinutes ?? AWAY_DEBOUNCE_MINUTES_DEFAULT;
  return Math.max(AWAY_DEBOUNCE_MIN_SECONDS, Math.round(minutes * 60));
}

/** How recently a human reply suppresses the bot on that thread. */
const AGENT_ACTIVE_MS = 30 * 60 * 1000;

/**
 * How long a 'handoff' rule silences the bot on the thread it escalated.
 *
 * Escalating and then immediately answering the next message with a canned reply
 * is worse than not escalating at all — the customer has been told a human is
 * coming and the bot keeps talking over them. Long enough for an agent to pick
 * the thread up; an agent reply extends it via the recent-reply guard anyway.
 */
const HANDOFF_PAUSE_MS = 60 * 60 * 1000;

/**
 * Loop protection.
 *
 * The engine had exactly one throttle — a 30-minute debounce on the AWAY branch —
 * and none at all on the FAQ menu or on keyword rules. Two automated systems
 * talking to each other (an IVR bridge, a shared inbox with its own bot, a
 * customer's out-of-office) therefore ping-ponged indefinitely: each inbound
 * produced an outbound, which produced an inbound. Every message is billable and
 * counts toward the number's quality rating.
 *
 * Fails OPEN on a Redis error — the same trade the inbound dedup makes: missing a
 * throttle is better than dropping every automated reply.
 */
const AUTO_REPLY_PER_10MIN = 5;
const AUTO_REPLY_PER_DAY = 20;
const RULE_COOLDOWN_SECONDS = 60;

async function allowAutoReply(conversationId: string, ruleKey?: string): Promise<boolean> {
  try {
    const bucket = Math.floor(Date.now() / 600_000);
    const shortKey = `wa:auto:${conversationId}:${bucket}`;
    const shortCount = await redis.incr(shortKey);
    await redis.expire(shortKey, 900);
    if (shortCount > AUTO_REPLY_PER_10MIN) return false;

    const day = new Date().toISOString().slice(0, 10);
    const dayKey = `wa:auto:day:${conversationId}:${day}`;
    const dayCount = await redis.incr(dayKey);
    await redis.expire(dayKey, 86_400);
    if (dayCount > AUTO_REPLY_PER_DAY) return false;

    if (ruleKey) {
      const claimed = await redis.set(
        `wa:auto:rule:${ruleKey}:${conversationId}`,
        '1',
        'EX',
        RULE_COOLDOWN_SECONDS,
        'NX'
      );
      if (!claimed) return false;
    }
    return true;
  } catch {
    return true;
  }
}

/**
 * The budget for a running flow's answers, apart from the one above.
 *
 * Every tap through a menu is a reply, and under the general budget (5 in 10
 * minutes, 20 a day) a customer going into a menu, a sub-menu and back was cut
 * off at the sixth tap, in silence. Answers inside a session spend this larger
 * budget instead. What still keeps two bots from answering each other forever:
 * a step ends the session after BOT_MAX_FAILED_ANSWERS answers in a row it
 * cannot use, and starting a session again spends the general budget.
 */
const FLOW_REPLY_PER_10MIN = 30;
const FLOW_REPLY_PER_DAY = 200;

async function allowFlowReply(conversationId: string): Promise<boolean> {
  try {
    const shortKey = `wa:auto:flow:${conversationId}:${Math.floor(Date.now() / 600_000)}`;
    const shortCount = await redis.incr(shortKey);
    await redis.expire(shortKey, 900);
    if (shortCount > FLOW_REPLY_PER_10MIN) return false;

    const dayKey = `wa:auto:flow:day:${conversationId}:${new Date().toISOString().slice(0, 10)}`;
    const dayCount = await redis.incr(dayKey);
    await redis.expire(dayKey, 86_400);
    return dayCount <= FLOW_REPLY_PER_DAY;
  } catch {
    return true; // fails open, as allowAutoReply does
  }
}

/** DECR a spent budget counter, deleting it at zero so it never outlives its TTL. */
async function unspend(key: string): Promise<void> {
  if ((await redis.decr(key)) <= 0) await redis.del(key);
}

/**
 * Hand back the loop-protection budget an attempt spent when it turned out to
 * send nothing.
 *
 * The claims above are taken BEFORE the send, which is the only way two inbound
 * messages arriving together cannot both reply. That is only safe if a failed
 * attempt gives them back: this now runs as a BullMQ job that retries within
 * seconds, and a rule still sitting on the 60s cooldown its own failed attempt
 * took would answer the retry with "throttled" — the retry would look like a
 * success while the customer went on waiting for a reply that was never sent.
 */
async function releaseAutoReply(conversationId: string, ruleKey?: string): Promise<void> {
  try {
    if (ruleKey) await redis.del(`wa:auto:rule:${ruleKey}:${conversationId}`);
    // Recomputed rather than remembered: an attempt that straddles a bucket
    // boundary refunds the new bucket instead, which costs at most one extra
    // allowed reply in that window.
    await unspend(`wa:auto:${conversationId}:${Math.floor(Date.now() / 600_000)}`);
    await unspend(`wa:auto:day:${conversationId}:${new Date().toISOString().slice(0, 10)}`);
  } catch {
    // Best-effort, like the claim itself: a stale claim costs one throttled retry.
  }
}

/** Hand back what a flow answer spent when it turned out to send nothing. */
async function releaseFlowReply(conversationId: string): Promise<void> {
  try {
    await unspend(`wa:auto:flow:${conversationId}:${Math.floor(Date.now() / 600_000)}`);
    await unspend(`wa:auto:flow:day:${conversationId}:${new Date().toISOString().slice(0, 10)}`);
  } catch {
    // Best-effort, like releaseAutoReply
  }
}

/**
 * Claim the right to send THE away message on this conversation for the next
 * `ttlSeconds`. False means someone else already holds it.
 *
 * This replaced a read of persisted state — "is there any OUTBOUND row in the
 * last 30 minutes?" — which was wrong in both directions. It only became true
 * once a send had been written, so two messages landing together (the inbound
 * worker runs at concurrency 10) both saw an empty window and both sent the away
 * message; and because a failed send persists a FAILED row too, one Graph hiccup
 * suppressed the away reply for the next half hour and the customer got silence.
 * SET NX is decided by Redis, so exactly one caller can win.
 *
 * The TTL comes from WaSettings rather than a module constant, so the interval is
 * whatever the operator set on the Auto-reply card.
 */
async function claimAwayReply(conversationId: string, ttlSeconds: number): Promise<boolean> {
  try {
    const claimed = await redis.set(`wa:away:${conversationId}`, '1', 'EX', ttlSeconds, 'NX');
    return claimed !== null;
  } catch {
    return true; // fails OPEN, the same trade allowAutoReply makes
  }
}

/** Give the away claim back when the reply did not actually go out. */
async function releaseAwayReply(conversationId: string): Promise<void> {
  try {
    await redis.del(`wa:away:${conversationId}`);
  } catch {
    // Best-effort — worst case the next away waits out the 30-minute TTL.
  }
}

/**
 * Turn a transient send failure into a throw.
 *
 * `dispatchOutbound` persists a FAILED WaMessage and RETURNS it rather than
 * throwing, so from in here a Meta 500 or a 15s Graph timeout was
 * indistinguishable from a delivered reply. Now that the engine runs as a queued
 * job, throwing is what buys the retry — without this the one reply the customer
 * was owed is dropped on the first blip and nothing ever tries again. Permanent
 * errors are deliberately NOT thrown: re-sending those cannot succeed.
 */
function assertDelivered(kind: string, sent: { status?: string; errorCode?: string | null }): void {
  if (sent?.status === 'FAILED' && isRetryableErrorCode(sent.errorCode)) {
    throw new Error(`${kind} failed transiently (${sent.errorCode})`);
  }
}

/**
 * Send the FAQ interactive list (one row per active FAQ). Returns false when
 * there are no FAQs to show. WhatsApp caps list-row titles at 24 chars, so the
 * (short) question is the title and its longer form goes into the description.
 *
 * `known` lets a caller that has already read the live list hand it over rather
 * than pay for the same query twice — handleMissingFaq reads it to decide
 * whether there is anything left to offer at all.
 */
async function sendFaqMenu(
  conversationId: string,
  known?: Awaited<ReturnType<typeof listActiveFaqsForMenu>>
): Promise<boolean> {
  const faqs = known ?? (await listActiveFaqsForMenu());
  if (faqs.length === 0) return false;
  const sent = await sendInteractiveMessage(conversationId, null, faqMenuInteractive(faqs));
  assertDelivered('WhatsApp FAQ menu', sent);
  return true;
}

/** Said when a customer taps an FAQ row the operator has retired, and no
 *  replacement sentence is configured. */
const FAQ_MISSING_FALLBACK =
  'Sorry — that topic is no longer available. Here are the ones we can help with right now.';

/**
 * Answer a tap on an FAQ row that no longer exists (deleted) or has been
 * switched off, and say how it went.
 *
 * Returns false only when there is genuinely nothing to say — no fallback text
 * and no active FAQs left — so the caller can fall through to the rest of the
 * ladder instead of ending the pass in the same silence this exists to remove.
 */
async function handleMissingFaq(
  conversationId: string,
  settings: { faqFallbackMessage?: string | null; faqFallbackContent?: unknown } | null
): Promise<boolean> {
  const configured = settings?.faqFallbackMessage?.trim();
  // The whole reply when it is more than text (a photo, buttons...)
  const configuredContent = readReplyContent(settings?.faqFallbackContent);
  // What is left to offer, read BEFORE allowAutoReply: that call INCRs the
  // thread's budget counters, so spending it here and then handing the pass
  // back would silence the keyword or away reply we are handing it back TO.
  const liveFaqs = await listActiveFaqsForMenu();
  // Nothing to say at all. FAQ_MISSING_FALLBACK ends by promising the topics
  // that ARE available, so sending it once every FAQ has been retired leaves
  // the customer reading "here are the ones we can help with right now" with
  // nothing after it — a worse answer than the away message or a keyword rule,
  // which is what the ladder below will now get to give them. Counted so an
  // operator can still see stale-menu taps the FAQ layer could not answer.
  if (!configured && !configuredContent && liveFaqs.length === 0) {
    waAutomationTotal.inc({ kind: 'faq_answer', outcome: 'unanswered' });
    return false;
  }
  const text = configured || FAQ_MISSING_FALLBACK;
  if (!(await allowAutoReply(conversationId, 'faq_missing'))) {
    waAutomationTotal.inc({ kind: 'faq_answer', outcome: 'throttled' });
    return true; // budget spent talking on this thread already — say nothing more
  }
  try {
    const sent = configuredContent
      ? await sendReplyContent(conversationId, configuredContent)
      : await sendSessionMessage(conversationId, null as any, { type: 'text', text });
    assertDelivered('WhatsApp FAQ fallback', sent);
    // Counted separately from a served answer: a menu whose rows point at
    // retired topics is an operator problem, and without this the miss looked
    // exactly like nothing having happened at all.
    waAutomationTotal.inc({ kind: 'faq_answer', outcome: 'missing' });
    // Re-offer the live list, reusing the rows read above. Best-effort — the
    // apology has already landed, and failing the job here would re-send it on
    // the retry. Skipped outright when the operator's own sentence is standing
    // in for an empty list, which is the one case that gets this far with none.
    if (liveFaqs.length > 0) await sendFaqMenu(conversationId, liveFaqs).catch(() => false);
    return true;
  } catch (e) {
    waAutomationTotal.inc({ kind: 'faq_answer', outcome: 'failed' });
    logger.warn(`WhatsApp FAQ fallback failed: ${(e as Error).message}`);
    await releaseAutoReply(conversationId, 'faq_missing');
    throw e;
  }
}

/**
 * Route a conversation to a human: set the status the rule asks for, assign it,
 * apply the triage label and silence the bot on the thread.
 *
 * The bot had no way to escalate at all. A customer typing "agent" got whatever
 * canned sentence the rule carried and the thread was left exactly as it was —
 * unassigned, unlabelled, indistinguishable in the queue from one nobody had
 * asked about. The `wa:conversation` emit is what makes the routed thread appear
 * in the agent's inbox immediately rather than on their next refresh.
 */
async function handOffToHuman(
  conversationId: string,
  currentLabels: string[],
  rule: {
    handoffAssignee: string | null;
    handoffLabel: string | null;
    handoffStatus: string | null;
  }
): Promise<void> {
  const label = rule.handoffLabel?.trim();
  // Hire Adda: the assignee is an admin user (a foreign key to User), checked
  // again when the handoff fires — the admin a rule named may have left since
  // it was saved. A stale one is skipped: the thread is still routed, labelled
  // and the bot silenced, rather than the whole handoff failing on the write.
  const wanted = rule.handoffAssignee?.trim() || null;
  const assignee = wanted && (await isAssignableAgent(wanted)) ? wanted : null;
  if (wanted && !assignee) {
    logger.warn(
      `WhatsApp handoff on ${conversationId}: assignee ${wanted} is not an active admin; left unassigned`
    );
  }
  const before = assignee
    ? await prisma.waConversation.findUnique({
        where: { id: conversationId },
        select: {
          assignedTo: true,
          contact: { select: { name: true, profileName: true, phone: true } },
        },
      })
    : null;
  const conversation = await prisma.waConversation.update({
    where: { id: conversationId },
    data: {
      ...(rule.handoffStatus === 'OPEN' || rule.handoffStatus === 'PENDING'
        ? { status: rule.handoffStatus }
        : {}),
      ...(assignee ? { assignedTo: assignee } : {}),
      ...(label && !currentLabels.includes(label) ? { labels: [...currentLabels, label] } : {}),
      botPausedUntil: new Date(Date.now() + HANDOFF_PAUSE_MS),
    },
  });
  emitWa('wa:conversation', { conversationId, conversation }, conversationId);
  // What the customer wants and said, as a note for whoever picks it up (setting)
  void noteHandoffSummary(conversationId);
  // Hire Adda (D5): the agent the bot handed the thread to hears about it, on
  // the bell, FCM and web push as well as the open inbox.
  if (assignee && before?.assignedTo !== assignee) {
    const contactName =
      before?.contact?.name?.trim() ||
      before?.contact?.profileName?.trim() ||
      before?.contact?.phone ||
      'a conversation';
    emitWaToOperator(assignee, 'wa:assigned', { conversationId, contactName });
    alertConversationAssigned(assignee, conversationId, contactName);
  }
}

/**
 * The FAQ assistant (WaSettings.assistFaqAnswer): a question in the customer's
 * own words, answered with the FAQ that clearly covers it (whatsapp-assist:
 * local word matching, nothing sent anywhere). True when it answered, or when
 * the reply budget says nothing more may be sent now.
 */
async function answerWithFaq(
  conversationId: string,
  text: string,
  minConfidencePercent: number
): Promise<boolean> {
  const match = confidentFaq(await assistIndex(), text, minConfidencePercent / 100);
  if (!match) return false;
  const faq = await prisma.waFaq.findUnique({ where: { id: match.doc.id } });
  if (!faq?.isActive) return false;
  if (!(await allowAutoReply(conversationId))) {
    waAutomationTotal.inc({ kind: 'faq_answer', outcome: 'throttled' });
    return true;
  }
  try {
    const sent = await sendReplyContent(conversationId, faqAnswerContent(faq));
    assertDelivered(`WhatsApp FAQ assistant ${faq.id}`, sent);
    waAutomationTotal.inc({ kind: 'faq_answer', outcome: 'sent' });
    void prisma.waFaq
      .update({
        where: { id: faq.id },
        data: { hitCount: { increment: 1 }, lastHitAt: new Date() },
      })
      .catch(() => {});
  } catch (e) {
    waAutomationTotal.inc({ kind: 'faq_answer', outcome: 'failed' });
    logger.warn(`WhatsApp FAQ assistant ${faq.id} failed: ${(e as Error).message}`);
    // Nothing was said, so hold nothing back from the retry
    await releaseAutoReply(conversationId);
    throw e;
  }
  return true;
}

/**
 * The assistant hands a chat to a person (WaSettings.assistHandoff): routed as a
 * keyword handoff is (the bot silenced, the summary note left, routing picks
 * someone), and the customer is told so when a reply is set, unless the away
 * or the welcome message is about to speak. A reply that fails is logged, not
 * retried: the handoff itself has happened.
 */
async function assistHandOver(
  conversationId: string,
  labels: string[],
  settings: Pick<
    WaSettings,
    | 'assistHandoffReply'
    | 'autoReplyEnabled'
    | 'awayMessage'
    | 'awayMode'
    | 'businessHours'
    | 'welcomeMessage'
  >,
  opts: { isNewConversation: boolean; why: 'asked' | 'unanswered' }
): Promise<boolean> {
  await handOffToHuman(conversationId, labels, {
    handoffAssignee: null,
    handoffLabel: null,
    handoffStatus: 'OPEN',
  });
  waAutomationTotal.inc({ kind: 'assist_handoff', outcome: opts.why });
  const reply = settings.assistHandoffReply?.trim();
  const awayWillSpeak =
    settings.autoReplyEnabled &&
    !!settings.awayMessage &&
    (settings.awayMode || !withinBusinessHours(settings.businessHours, new Date()));
  const welcomeWillSpeak =
    opts.isNewConversation && settings.autoReplyEnabled && !!settings.welcomeMessage;
  if (!reply || awayWillSpeak || welcomeWillSpeak) return true;
  if (!(await allowAutoReply(conversationId))) return true;
  try {
    const sent = await sendReplyContent(conversationId, { type: 'text', text: reply });
    assertDelivered('WhatsApp assistant handoff', sent);
  } catch (e) {
    logger.warn(`WhatsApp assistant handoff reply failed: ${(e as Error).message}`);
    await releaseAutoReply(conversationId);
  }
  return true;
}

/* ── Bot flows ────────────────────────────────────────────────────────────── */

/** A location the customer shared (an answer to an ask_location step). */
export interface InboundLocation {
  latitude: number;
  longitude: number;
  name?: string | null;
  address?: string | null;
}

/** A WhatsApp Flow the customer submitted (an answer to an ask_flow step). */
export interface InboundFlowReply {
  flowToken?: string | null;
  answers: Record<string, unknown>;
}

/**
 * Steps executed in one turn before the engine gives up.
 *
 * `nextStepKey` is operator-authored and nothing stops it pointing backwards, so
 * a flow can contain a cycle of `message` steps that never waits for input. A
 * bound turns that authoring mistake into one truncated conversation and a log
 * line, instead of an unbounded loop billing a message per iteration.
 */
const MAX_FLOW_STEPS_PER_TURN = 12;

const CONTACT_TOKEN = /^(?:name|phone|attr\..+|attributes\..+)$/i;

/**
 * A bot's template parameters: its answers first (a missing one is blank, as it
 * always was), then the contact's own tokens, whole (`{{attr.city|Pune}}`) or
 * inside a value ("Hi {{name}}"), as a campaign fills them.
 */
export async function botTemplateParams(
  mapping: string[],
  slots: Record<string, string>,
  contactId: string
): Promise<string[]> {
  const withSlots = mapping.map((m) =>
    String(m).replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (whole, key: string) =>
      CONTACT_TOKEN.test(key) ? whole : (slots[key] ?? '')
    )
  );
  if (!withSlots.some((p) => p.includes('{{'))) return withSlots;
  const contact = await prisma.waContact.findUnique({
    where: { id: contactId },
    select: { name: true, profileName: true, phone: true, attributes: true },
  });
  if (!contact) return withSlots;
  const { resolveTemplateVars } = await import('./whatsapp-campaign.service');
  const whole = resolveTemplateVars(withSlots, {
    // The customer's own WhatsApp name when the team has not named them
    name: contact.name?.trim() || contact.profileName?.trim() || null,
    phone: contact.phone,
    attributes: contact.attributes,
  });
  return whole.map((p) => resolveContactTokens(p, contact));
}

/** Interpolate an operator-authored line with everything captured so far. */
function flowText(raw: string | null | undefined, slots: Record<string, string>): string {
  return raw ? interpolate(raw, slots).trim() : '';
}

/**
 * Send a choice step's menu: reply buttons for up to 3 options, a list for 4 to
 * 10 (WhatsApp's own limits). Every option's id names the step it belongs to,
 * so a tap on an older menu still in the chat cannot answer whatever step the
 * customer is on now.
 */
async function sendChoiceMenu(
  conversationId: string,
  flowId: string,
  step: WaBotStep,
  bodyText: string,
  slots: Record<string, string> = {}
): Promise<void> {
  const choices = stepChoices(step).slice(0, BOT_MENU_MAX_OPTIONS);
  const body = bodyText || 'Please choose:';
  const asList = choices.length > BOT_MENU_MAX_BUTTONS;
  // A header above the menu (text on a list; a photo, video or document too on
  // buttons) and small print under it
  const header = step.menuHeader as StoredInteractiveHeader | null;
  const extras = {
    ...(header && (header.type === 'text' || !asList) ? { header } : {}),
    ...(step.menuFooter?.trim() ? { footerText: step.menuFooter.trim() } : {}),
  };
  const interactive: StoredInteractive = asList
    ? {
        kind: 'list',
        bodyText: body,
        listButton: step.listButtonText?.trim().slice(0, BOT_LIST_BUTTON_MAX) || 'Choose',
        sections: [
          {
            rows: choices.map((c, i) => ({
              id: `flow_${step.key}_${i}`,
              title: c.label.slice(0, BOT_LIST_LABEL_MAX),
              ...(c.description
                ? { description: c.description.slice(0, BOT_LIST_DESCRIPTION_MAX) }
                : {}),
            })),
          },
        ],
        ...extras,
      }
    : {
        kind: 'button',
        bodyText: body,
        buttons: choices.map((c, i) => ({
          id: `flow_${step.key}_${i}`,
          title: c.label.slice(0, BOT_BUTTON_LABEL_MAX),
        })),
        ...extras,
      };
  const sent = await sendReplyContent(
    conversationId,
    { type: 'interactive', interactive },
    { transform: (t) => interpolate(t, slots) }
  );
  assertDelivered(`WhatsApp bot flow ${flowId}`, sent);
}

/**
 * A step's message: its whole message (a photo, buttons, a link button, a
 * location...) when it has one, else its text, with the session's {{slots}}.
 * Nothing when it has neither.
 */
async function sendStepMessage(
  conversationId: string,
  flowId: string,
  step: WaBotStep,
  slots: Record<string, string>
): Promise<void> {
  const content = readReplyContent(step.content);
  if (content) {
    const sent = await sendReplyContent(conversationId, content, {
      transform: (t) => interpolate(t, slots),
    });
    assertDelivered(`WhatsApp bot flow ${flowId}`, sent);
    return;
  }
  const line = flowText(step.prompt, slots);
  if (!line) return;
  const sent = await sendSessionMessage(conversationId, null as any, { type: 'text', text: line });
  assertDelivered(`WhatsApp bot flow ${flowId}`, sent);
}

/** Ask for the customer's location: WhatsApp's one-tap "Send location". */
async function sendLocationRequest(
  conversationId: string,
  flowId: string,
  bodyText: string
): Promise<void> {
  const sent = await sendReplyContent(conversationId, {
    type: 'interactive',
    interactive: {
      kind: 'location_request_message',
      bodyText: bodyText || 'Please share your location.',
    },
  });
  assertDelivered(`WhatsApp bot flow ${flowId}`, sent);
}

/**
 * Send a step's WhatsApp Flow (with `bodyText` in place of its own when the
 * step is asking again). Returns the token it went out with: the submission
 * echoes it, which is how the step knows the form it is waiting for came back.
 */
async function sendStepFlow(
  conversationId: string,
  flowId: string,
  step: WaBotStep,
  slots: Record<string, string>,
  bodyText?: string
): Promise<string | null> {
  const content = readReplyContent(step.content);
  if (content?.type !== 'interactive' || content.interactive.kind !== 'flow') return null;
  const sent = await sendReplyContent(
    conversationId,
    bodyText ? { type: 'interactive', interactive: { ...content.interactive, bodyText } } : content,
    { transform: (t) => interpolate(t, slots) }
  );
  assertDelivered(`WhatsApp bot flow ${flowId}`, sent);
  return ((sent as { flowToken?: string | null }).flowToken ?? null) || null;
}

/**
 * A flow's cancel message: the whole message when it is more than text (a
 * photo, buttons...), else its words; nothing when it has neither. With the
 * session's {{slots}} either way.
 */
async function sendCancelMessage(
  conversationId: string,
  flow: WaBotFlow,
  slots: Record<string, string>
): Promise<void> {
  const content = readReplyContent(flow.cancelContent);
  if (content) {
    const sent = await sendReplyContent(conversationId, content, {
      transform: (t) => interpolate(t, slots),
    });
    assertDelivered(`WhatsApp bot flow ${flow.id}`, sent);
    return;
  }
  const bye = flowText(flow.cancelMessage, slots);
  if (!bye) return;
  const sent = await sendSessionMessage(conversationId, null as any, { type: 'text', text: bye });
  assertDelivered(`WhatsApp bot flow ${flow.id}`, sent);
}

/**
 * A step's "answer not accepted" message when it is more than text (a photo,
 * buttons...): sent on its own, and true, so the question is then asked again
 * as it was first asked. Text alone is left to the caller, which puts it in the
 * question's place.
 */
async function sendRichRetry(
  conversationId: string,
  flowId: string,
  step: WaBotStep,
  slots: Record<string, string>
): Promise<boolean> {
  const content = readReplyContent(step.retryContent);
  if (!content) return false;
  const sent = await sendReplyContent(conversationId, content, {
    transform: (t) => interpolate(t, slots),
  });
  assertDelivered(`WhatsApp bot flow ${flowId}`, sent);
  return true;
}

/** Finish a session: clear the state and, when it ran to the end, count it. */
async function endFlow(
  conversationId: string,
  flowId: string,
  completed: boolean,
  /** The step an unfinished session ended at (the drop-off report counts it) */
  atStep?: string
): Promise<void> {
  await saveFlowState(conversationId, null);
  if (!completed) {
    if (atStep) stepDropped(flowId, atStep);
    return;
  }
  void prisma.waBotFlow
    .update({ where: { id: flowId }, data: { completedCount: { increment: 1 } } })
    .catch(() => {});
}

/**
 * Run a flow from `startStep` until it needs the customer to say something.
 *
 * Everything that does NOT wait for input (message, set_attribute,
 * send_template) is executed in this one turn, which is what makes "thanks —
 * one moment" followed by a template feel like a single reply rather than three
 * messages spread across three inbound messages the customer never sent.
 *
 * Sends inside a flow are exempt from the per-rule cooldown but NOT from the
 * per-conversation budget: `allowAutoReply` is taken once for the turn by the
 * caller, so a flow cannot become the loop the throttle exists to prevent.
 */
async function runFlow(
  conversationId: string,
  contactId: string,
  labels: string[],
  flow: WaBotFlow & { steps: WaBotStep[] },
  state: WaFlowState,
  startStep: WaBotStep | null,
  /** Flows entered by go_to_flow in this turn (a loop between flows stops) */
  hops = 0
): Promise<void> {
  let step: WaBotStep | null = startStep;
  let guard = 0;
  while (step) {
    if (++guard > MAX_FLOW_STEPS_PER_TURN) {
      logger.warn(
        `WhatsApp bot flow ${flow.id} exceeded ${MAX_FLOW_STEPS_PER_TURN} steps in one turn ` +
          `(a nextStepKey cycle?) — the session was ended at step "${step.key}"`
      );
      await endFlow(conversationId, flow.id, false, step.key);
      return;
    }
    const nextOf = (s: WaBotStep): WaBotStep | null =>
      s.nextStepKey ? (flow.steps.find((x) => x.key === s.nextStepKey) ?? null) : null;
    stepReached(flow.id, step.key);

    switch (step.kind) {
      case 'ask': {
        const prompt = flowText(step.prompt, state.slots);
        if (prompt) {
          const sent = await sendSessionMessage(conversationId, null as any, {
            type: 'text',
            text: prompt,
          });
          assertDelivered(`WhatsApp bot flow ${flow.id}`, sent);
        }
        // Parked. The state is written AFTER the send so a failed send (which
        // throws for the retry) cannot leave the customer waiting on a question
        // they were never asked.
        await saveFlowState(conversationId, { ...state, stepKey: step.key, retries: 0 });
        return;
      }
      case 'choice': {
        await sendChoiceMenu(
          conversationId,
          flow.id,
          step,
          flowText(step.prompt, state.slots),
          state.slots
        );
        await saveFlowState(conversationId, { ...state, stepKey: step.key, retries: 0 });
        return;
      }
      case 'ask_location': {
        await sendLocationRequest(conversationId, flow.id, flowText(step.prompt, state.slots));
        await saveFlowState(conversationId, { ...state, stepKey: step.key, retries: 0 });
        return;
      }
      case 'ask_flow': {
        const token = await sendStepFlow(conversationId, flow.id, step, state.slots);
        if (token === null && !readReplyContent(step.content)) {
          // Nothing to wait for (its Flow was removed): carry on
          step = nextOf(step);
          continue;
        }
        await saveFlowState(conversationId, {
          ...state,
          stepKey: step.key,
          retries: 0,
          ...(token ? { flowToken: token } : {}),
        });
        return;
      }
      case 'set_attribute': {
        const key = step.saveAs?.trim();
        if (key) {
          // A contact field's type, when the key is one; a value that does not
          // fit is kept as the customer wrote it
          const { normaliseAttributes } = await import('./whatsapp-contact-fields.service');
          const typed = (
            await normaliseAttributes(
              { [key]: flowText(step.value, state.slots) },
              { strict: false }
            )
          ).patch[key];
          const value = typed ?? null;
          // Read-modify-write on a jsonb column the import path also writes.
          // Merged rather than replaced: a flow that captured an email must not
          // erase the tags and attributes an import put there.
          const contact = await prisma.waContact.findUnique({
            where: { id: contactId },
            select: { attributes: true },
          });
          const attrs =
            contact?.attributes && typeof contact.attributes === 'object'
              ? (contact.attributes as Record<string, unknown>)
              : {};
          // An empty value for a typed field clears it (no JSON null left behind)
          const next: Record<string, unknown> = { ...attrs };
          if (value === null) delete next[key];
          else next[key] = value;
          await prisma.waContact.update({
            where: { id: contactId },
            data: { attributes: next as any },
          });
          const { announceAttributeChanges } = await import('./whatsapp-contact-events');
          announceAttributeChanges(contactId, attrs, { [key]: value });
        }
        step = nextOf(step);
        continue;
      }
      case 'send_template': {
        if (step.templateId) {
          const mapping = Array.isArray(step.templateVariables)
            ? (step.templateVariables as string[])
            : [];
          // Template parameters come from the slots this session captured, so a
          // flow can hand what it just collected straight to an approved
          // template — the only way to say anything once the 24h window shuts —
          // and from the contact: {{name}}, {{phone}}, {{attr.<field>}} (with a
          // |fallback), as campaigns read them. A contact token used to be
          // blanked like a missing answer, and Meta refuses an empty parameter.
          const bodyParams = await botTemplateParams(mapping, state.slots, contactId);
          const sent = await sendTemplateToConversation(conversationId, null, {
            templateId: step.templateId,
            bodyParams,
          });
          assertDelivered(`WhatsApp bot flow ${flow.id}`, sent);
        }
        step = nextOf(step);
        continue;
      }
      case 'handoff': {
        await handOffToHuman(conversationId, labels, {
          handoffAssignee: step.handoffAssignee,
          handoffLabel: step.handoffLabel,
          handoffStatus: step.handoffStatus,
        });
        await sendStepMessage(conversationId, flow.id, step, state.slots);
        // Reaching a human IS the successful outcome of a qualification flow.
        await endFlow(conversationId, flow.id, true);
        return;
      }
      case 'condition': {
        const to = pickBranch(
          stepBranches(step),
          await branchContext(conversationId, contactId, labels, state.slots)
        );
        step = to ? (flow.steps.find((s) => s.key === to) ?? null) : nextOf(step);
        continue;
      }
      case 'wait': {
        if (!nextOf(step)) {
          // Waiting with nothing after it is the end
          await endFlow(conversationId, flow.id, true);
          return;
        }
        // Parked on the wait step; the minute tick carries on from its next
        const minutes = Math.max(1, step.waitMinutes ?? 1);
        await prisma.waConversation.update({
          where: { id: conversationId },
          data: {
            flowState: { ...state, stepKey: step.key, retries: 0 } as never,
            flowStateUpdatedAt: new Date(),
            flowWaitUntil: new Date(Date.now() + minutes * 60_000),
          },
        });
        return;
      }
      case 'api_call': {
        const called = await callStepApi(step, state.slots);
        if (called.ok) {
          state.slots = { ...state.slots, ...called.slots };
          step = nextOf(step);
        } else {
          state.slots = { ...state.slots, ...called.slots };
          step = step.failStepKey
            ? (flow.steps.find((s) => s.key === step!.failStepKey) ?? null)
            : nextOf(step);
        }
        continue;
      }
      case 'label': {
        const label = flowText(step.value, state.slots).trim().toLowerCase();
        const conv = await prisma.waConversation.findUnique({
          where: { id: conversationId },
          select: { labels: true },
        });
        const cur = conv?.labels ?? [];
        const next =
          step.action === 'remove'
            ? cur.filter((l) => l !== label)
            : cur.includes(label)
              ? cur
              : [...cur, label];
        if (label && next.length !== cur.length) {
          const { setLabels } = await import('./whatsapp-conversation.service');
          await setLabels(conversationId, next);
        }
        step = nextOf(step);
        continue;
      }
      case 'tag': {
        const tag = flowText(step.value, state.slots).trim();
        const contact = await prisma.waContact.findUnique({
          where: { id: contactId },
          select: { tags: true },
        });
        const cur = contact?.tags ?? [];
        const next =
          step.action === 'remove'
            ? cur.filter((x) => x !== tag)
            : cur.includes(tag)
              ? cur
              : [...cur, tag];
        if (tag && next.length !== cur.length) {
          await prisma.waContact.update({
            where: { id: contactId },
            data: { tags: { set: next } },
          });
          const { announceTagChanges } = await import('./whatsapp-contact-events');
          announceTagChanges(contactId, cur, next);
        }
        step = nextOf(step);
        continue;
      }
      case 'go_to_flow': {
        const target =
          step.targetFlowId && hops < 5 ? await loadRuntimeFlow(step.targetFlowId) : null;
        const first = target?.isActive ? entryStep(target) : null;
        if (!target || !first) {
          // Gone, off or empty: this flow carries on
          step = nextOf(step);
          continue;
        }
        await endFlow(conversationId, flow.id, true);
        await runFlow(
          conversationId,
          contactId,
          labels,
          target,
          {
            flowId: target.id,
            stepKey: first.key,
            slots: { ...state.slots },
            startedAt: new Date().toISOString(),
            retries: 0,
          },
          first,
          hops + 1
        );
        return;
      }
      case 'end':
      case 'message':
      default: {
        await sendStepMessage(conversationId, flow.id, step, state.slots);
        if (step.kind === 'end') {
          await endFlow(conversationId, flow.id, true);
          return;
        }
        step = nextOf(step);
        continue;
      }
    }
  }
  // Ran off the end of the graph — a step with no `nextStepKey` finishes the
  // flow, which is how a simple linear script terminates without an `end` step.
  await endFlow(conversationId, flow.id, true);
}

/** What a condition step's rules read: the answers, the contact, labels, business hours */
async function branchContext(
  conversationId: string,
  contactId: string,
  labels: string[],
  slots: Record<string, string>
): Promise<BranchContext> {
  const [contact, conv, settings] = await Promise.all([
    prisma.waContact.findUnique({
      where: { id: contactId },
      select: { tags: true, attributes: true, score: true },
    }),
    prisma.waConversation.findUnique({ where: { id: conversationId }, select: { labels: true } }),
    prisma.waSettings.findUnique({ where: { id: 'default' }, select: { businessHours: true } }),
  ]);
  return {
    slots,
    tags: contact?.tags ?? [],
    labels: conv?.labels ?? labels,
    attributes:
      contact?.attributes &&
      typeof contact.attributes === 'object' &&
      !Array.isArray(contact.attributes)
        ? (contact.attributes as Record<string, unknown>)
        : {},
    score: contact?.score ?? 0,
    open: withinBusinessHours(settings?.businessHours ?? null, new Date()),
    // For time-of-day and day-of-week conditions
    ...businessClock(settings?.businessHours ?? null, new Date()),
  };
}

/**
 * An api_call step's request, with the answers filled in: URL-encoded in the
 * address, JSON-escaped in a JSON body, on one line in a header. The parts of
 * the answer it keeps become answers; `saveAs` (when set) holds the HTTP status.
 */
async function callStepApi(
  step: WaBotStep,
  slots: Record<string, string>
): Promise<{ ok: boolean; slots: Record<string, string> }> {
  const config = readApiConfig(step.apiConfig);
  if (!config) return { ok: false, slots: {} };
  const token = /\{\{\s*([\w.-]+)\s*\}\}/g;
  const url = config.url.replace(token, (_m, k: string) => encodeURIComponent(slots[k] ?? ''));
  const jsonBody = /^\s*[[{]/.test(config.body ?? '');
  const body = config.body
    ? config.body.replace(token, (_m, k: string) =>
        jsonBody ? JSON.stringify(slots[k] ?? '').slice(1, -1) : (slots[k] ?? '')
      )
    : undefined;
  const headers = Object.fromEntries(
    (config.headers ?? [])
      .filter((h) => h.name.trim())
      .map((h) => [h.name.trim(), interpolate(h.value, slots).replace(/[\r\n]+/g, ' ')])
  );
  if (body && jsonBody && !Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) {
    headers['Content-Type'] = 'application/json';
  }
  const result = await outboundRequest({
    url,
    method: config.method,
    headers,
    body,
    timeoutMs: config.timeoutMs ?? 10_000,
  });
  const kept: Record<string, string> = {};
  const status = step.saveAs?.trim();
  if (status) kept[status] = String(result.status ?? 0);
  if (result.ok) {
    const answer = result.json ?? result.text;
    for (const m of config.map ?? []) {
      const v = readPath(answer, m.path);
      if (v !== undefined && v !== null) {
        kept[m.slot] = (typeof v === 'object' ? JSON.stringify(v) : String(v)).slice(0, 1000);
      }
    }
  } else {
    logger.info(`WhatsApp bot step ${step.key}: the API call failed (${result.error ?? 'error'})`);
  }
  return { ok: result.ok, slots: kept };
}

/**
 * Bot flows whose wait is over carry on from the step after it (the minute
 * tick). A failure ends the session where it was.
 */
export async function resumeWaitingBotFlows(): Promise<number> {
  const due = await prisma.waConversation.findMany({
    where: { flowWaitUntil: { lte: new Date() } },
    select: { id: true, contactId: true, labels: true, flowState: true, flowWaitUntil: true },
    take: 50,
  });
  let n = 0;
  for (const c of due) {
    // Claimed: one server carries each wait on
    const claimed = await prisma.waConversation.updateMany({
      where: { id: c.id, flowWaitUntil: c.flowWaitUntil },
      data: { flowWaitUntil: null },
    });
    if (claimed.count === 0) continue;
    const state = readFlowState(c.flowState);
    if (!state) continue;
    const flow = await loadRuntimeFlow(state.flowId);
    if (!flow || !flow.isActive) {
      await saveFlowState(c.id, null);
      continue;
    }
    const waiting = flow.steps.find((s) => s.key === state.stepKey);
    const next = waiting?.nextStepKey
      ? (flow.steps.find((s) => s.key === waiting.nextStepKey) ?? null)
      : null;
    try {
      await runFlow(c.id, c.contactId, c.labels, flow, { ...state, retries: 0 }, next);
      n++;
    } catch (e) {
      logger.warn(
        `WhatsApp bot flow ${flow.id} could not carry on after a wait: ${(e as Error).message}`
      );
      await endFlow(c.id, flow.id, false, state.stepKey).catch(() => undefined);
    }
  }
  return n;
}

/**
 * End a session after BOT_MAX_FAILED_ANSWERS answers in a row its step could not
 * use, with the flow's cancel message when it has one.
 *
 * Asking again forever is how this bot and one on the other end (an
 * auto-responder, another company's assistant) would answer each other without
 * end, and somebody who keeps typing what the menu does not offer is better let
 * go (and told how to come back) than shown the same menu a fourth time.
 */
async function endAfterFailedAnswers(
  conversationId: string,
  flow: WaBotFlow,
  state: WaFlowState
): Promise<void> {
  await endFlow(conversationId, flow.id, false, state.stepKey);
  await sendCancelMessage(conversationId, flow, state.slots);
  waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'gave_up' });
}

/**
 * Apply the customer's message to the flow they are already in.
 *
 * Returns false when nothing was running (or the session had gone stale), which
 * tells the caller to carry on down the normal ladder.
 */
async function advanceBotFlow(opts: {
  conversationId: string;
  contactId: string;
  labels: string[];
  state: WaFlowState;
  text: string | null;
  buttonId?: string | null;
  buttonTitle?: string | null;
  /** The customer shared a location (an answer to ask_location) */
  location?: InboundLocation | null;
  /** The customer submitted a WhatsApp Flow (an answer to ask_flow) */
  flowReply?: InboundFlowReply | null;
}): Promise<boolean> {
  const flow = await loadRuntimeFlow(opts.state.flowId);
  // The flow was deleted or switched off underneath a live session. Ending it
  // silently is the only safe move: every further message would otherwise be
  // read as an answer to a question that no longer exists.
  if (!flow || !flow.isActive) {
    await saveFlowState(opts.conversationId, null);
    return false;
  }
  const step = flow.steps.find((s) => s.key === opts.state.stepKey) ?? null;
  if (!step) {
    await saveFlowState(opts.conversationId, null);
    return false;
  }
  // Waiting (a wait step): the flow carries on at its time. What the customer
  // writes meanwhile is for the inbox, not an answer, and nothing automatic
  // talks over the waiting flow.
  if (step.kind === 'wait') return true;

  const answerRaw = (opts.buttonTitle || opts.text || '').trim();

  // An answer to the menu on screen comes first: one of its options tapped (by
  // the id we minted, a button or a list row alike), its label or value typed,
  // or its position (1 to 10). Customers do all three. Read before the menu
  // and exit words, so an option called "Menu" (a restaurant's) or "Stop" is
  // the option it says rather than a way back or out.
  const choices = step.kind === 'choice' ? stepChoices(step) : [];
  const tapped = opts.buttonId?.startsWith(`flow_${step.key}_`)
    ? choices[Number(opts.buttonId.slice(`flow_${step.key}_`.length))]
    : undefined;
  const picked =
    tapped ??
    choices.find(
      (c) =>
        keywordMatches('exact', c.label, answerRaw) ||
        (c.value ? keywordMatches('exact', c.value, answerRaw) : false)
    ) ??
    (/^(?:[1-9]|10)$/.test(answerRaw) ? choices[Number(answerRaw) - 1] : undefined);

  // BACK TO THE MENU, read before the exit words. "menu" used to be one of
  // them, so a customer two levels down who asked for the menu was put out of
  // the flow altogether instead of being taken back to it.
  if (
    !picked &&
    answerRaw &&
    (flow.menuKeywords ?? []).some((kw) => keywordMatches('exact', kw, answerRaw))
  ) {
    await runFlow(
      opts.conversationId,
      opts.contactId,
      opts.labels,
      flow,
      { ...opts.state, retries: 0 },
      menuStep(flow)
    );
    waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
    return true;
  }

  // ESCAPE. A flow with no way out is a trap: without this, every message the
  // customer sends is swallowed as an answer and they cannot reach the FAQ menu,
  // a keyword rule or a human — they are stuck talking to a form.
  if (
    !picked &&
    answerRaw &&
    (flow.escapeKeywords ?? []).some((kw) => keywordMatches('exact', kw, answerRaw))
  ) {
    await saveFlowState(opts.conversationId, null);
    stepDropped(flow.id, opts.state.stepKey);
    await sendCancelMessage(opts.conversationId, flow, opts.state.slots);
    waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
    return true;
  }

  if (step.kind === 'choice') {
    if (!picked) {
      const retries = (opts.state.retries ?? 0) + 1;
      if (retries >= BOT_MAX_FAILED_ANSWERS) {
        await endAfterFailedAnswers(opts.conversationId, flow, opts.state);
        return true;
      }
      // Unrecognised: re-offer rather than guess. Guessing is worse than asking
      // again — it silently routes the customer down a branch they did not pick.
      // More than text goes on its own, and the menu follows as first asked
      const rich = await sendRichRetry(opts.conversationId, flow.id, step, opts.state.slots);
      const retry = rich ? '' : flowText(step.retryMessage, opts.state.slots);
      await sendChoiceMenu(
        opts.conversationId,
        flow.id,
        step,
        retry || flowText(step.prompt, opts.state.slots),
        opts.state.slots
      );
      await saveFlowState(opts.conversationId, { ...opts.state, retries });
      waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
      return true;
    }
    const slots = { ...opts.state.slots };
    if (step.saveAs) slots[step.saveAs] = picked.value ?? picked.label;
    const next =
      (picked.next ? flow.steps.find((s) => s.key === picked.next) : null) ??
      (step.nextStepKey ? (flow.steps.find((s) => s.key === step.nextStepKey) ?? null) : null);
    await runFlow(
      opts.conversationId,
      opts.contactId,
      opts.labels,
      flow,
      { ...opts.state, slots },
      next
    );
    waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
    return true;
  }

  // A location asked for: the pin the customer shared, by its coordinates
  if (step.kind === 'ask_location') {
    if (!opts.location) {
      const retries = (opts.state.retries ?? 0) + 1;
      if (retries >= BOT_MAX_FAILED_ANSWERS) {
        await endAfterFailedAnswers(opts.conversationId, flow, opts.state);
        return true;
      }
      const rich = await sendRichRetry(opts.conversationId, flow.id, step, opts.state.slots);
      await sendLocationRequest(
        opts.conversationId,
        flow.id,
        (rich ? '' : flowText(step.retryMessage, opts.state.slots)) ||
          flowText(step.prompt, opts.state.slots)
      );
      await saveFlowState(opts.conversationId, { ...opts.state, retries });
      waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
      return true;
    }
    const slots = { ...opts.state.slots };
    const key = step.saveAs?.trim();
    if (key) {
      const { latitude, longitude, name, address } = opts.location;
      slots[key] = `${latitude},${longitude}`;
      slots[`${key}.latitude`] = String(latitude);
      slots[`${key}.longitude`] = String(longitude);
      if (name) slots[`${key}.name`] = name;
      if (address) slots[`${key}.address`] = address;
    }
    await runFlow(
      opts.conversationId,
      opts.contactId,
      opts.labels,
      flow,
      { ...opts.state, slots, retries: 0 },
      step.nextStepKey ? (flow.steps.find((s) => s.key === step.nextStepKey) ?? null) : null
    );
    waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
    return true;
  }

  // A WhatsApp Flow sent: its submission, matched by the token it went out
  // with (an older form of the same kind submitted late is not this answer)
  if (step.kind === 'ask_flow') {
    const reply = opts.flowReply;
    const matches =
      !!reply &&
      (!opts.state.flowToken || !reply.flowToken || reply.flowToken === opts.state.flowToken);
    if (!matches) {
      const retries = (opts.state.retries ?? 0) + 1;
      if (retries >= BOT_MAX_FAILED_ANSWERS) {
        await endAfterFailedAnswers(opts.conversationId, flow, opts.state);
        return true;
      }
      const rich = await sendRichRetry(opts.conversationId, flow.id, step, opts.state.slots);
      const token = await sendStepFlow(
        opts.conversationId,
        flow.id,
        step,
        opts.state.slots,
        (rich ? '' : flowText(step.retryMessage, opts.state.slots)) || undefined
      );
      await saveFlowState(opts.conversationId, {
        ...opts.state,
        retries,
        ...(token ? { flowToken: token } : {}),
      });
      waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
      return true;
    }
    const slots = { ...opts.state.slots };
    const key = step.saveAs?.trim();
    if (key && reply) {
      slots[key] = 'submitted';
      for (const [field, value] of Object.entries(reply.answers)) {
        if (field === 'flow_token' || value === null || value === undefined) continue;
        slots[`${key}.${field}`] = Array.isArray(value)
          ? value.map(String).join(', ')
          : typeof value === 'object'
            ? JSON.stringify(value)
            : String(value);
      }
    }
    const { flowToken: _done, ...rest } = opts.state;
    void _done;
    await runFlow(
      opts.conversationId,
      opts.contactId,
      opts.labels,
      flow,
      { ...rest, slots, retries: 0 },
      step.nextStepKey ? (flow.steps.find((s) => s.key === step.nextStepKey) ?? null) : null
    );
    waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
    return true;
  }

  // `ask` — everything else is executed without waiting, so a session can only
  // ever be parked on `ask`, `choice`, `ask_location` or `ask_flow`.
  if (!validateAnswer(step.validation, answerRaw)) {
    const retries = (opts.state.retries ?? 0) + 1;
    if (retries >= BOT_MAX_FAILED_ANSWERS) {
      await endAfterFailedAnswers(opts.conversationId, flow, opts.state);
      return true;
    }
    await saveFlowState(opts.conversationId, { ...opts.state, retries });
    if (await sendRichRetry(opts.conversationId, flow.id, step, opts.state.slots)) {
      waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
      return true;
    }
    const retry =
      flowText(step.retryMessage, opts.state.slots) ||
      'Sorry, that does not look right — could you try again?';
    const sent = await sendSessionMessage(opts.conversationId, null as any, {
      type: 'text',
      text: retry,
    });
    assertDelivered(`WhatsApp bot flow ${flow.id}`, sent);
    waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
    return true;
  }

  const slots = { ...opts.state.slots };
  if (step.saveAs) slots[step.saveAs] = answerRaw;
  const next = step.nextStepKey
    ? (flow.steps.find((s) => s.key === step.nextStepKey) ?? null)
    : null;
  await runFlow(
    opts.conversationId,
    opts.contactId,
    opts.labels,
    flow,
    { ...opts.state, slots },
    next
  );
  waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
  return true;
}

/**
 * The live flow this message starts, if any: `keyword`, one whose trigger
 * words it matches (oldest first); `any`, the flow that starts on any message.
 */
async function flowToStart(
  trigger: 'keyword' | 'any',
  candidates: string[]
): Promise<(WaBotFlow & { steps: WaBotStep[] }) | null> {
  // As customers get them: a published flow's trigger is its live version's
  const flows = await loadRuntimeFlowsFor(trigger);
  for (const flow of flows) {
    // A flow with no steps would match and then have nothing to say. It must
    // not swallow the message: passing it on lets a keyword rule or the away
    // message answer instead of the customer getting silence.
    if (!entryStep(flow)) continue;
    if (trigger === 'any') return flow;
    const matched = (flow.triggerKeywords ?? []).some((kw) =>
      candidates.some((c) => keywordMatches(flow.triggerMatchType, kw, c))
    );
    if (matched) return flow;
  }
  return null;
}

/**
 * Start the flow this message triggers, if one does.
 *
 * Returns false when no flow wants the message, so the caller goes on down the
 * ladder; true when the pass is over (a session started, or one would have and
 * the budget refused it). The budget is claimed only once a flow has matched:
 * claiming it first held the 60-second flow cooldown over every message, so a
 * message within a minute of any flow starting, flow or not, went unanswered.
 *
 * A message that is one of the flow's menu words starts it at its main menu
 * rather than at its first step: "menu" means the menu whether or not a
 * session is running.
 */
async function startTriggeredFlow(
  trigger: 'keyword' | 'any',
  opts: { conversationId: string; contactId: string; labels: string[]; candidates: string[] }
): Promise<boolean> {
  const flow = await flowToStart(trigger, opts.candidates);
  if (!flow) return false;
  if (!(await allowAutoReply(opts.conversationId, 'bot_flow'))) {
    waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'throttled' });
    return true;
  }
  try {
    const askedForMenu = opts.candidates.some((c) =>
      (flow.menuKeywords ?? []).some((kw) => keywordMatches('exact', kw, c))
    );
    const first = (askedForMenu ? menuStep(flow) : null) ?? entryStep(flow);
    const state: WaFlowState = {
      flowId: flow.id,
      stepKey: first!.key,
      slots: {},
      startedAt: new Date().toISOString(),
      retries: 0,
    };
    await runFlow(opts.conversationId, opts.contactId, opts.labels, flow, state, first);
    void prisma.waBotFlow
      .update({
        where: { id: flow.id },
        data: { hitCount: { increment: 1 }, lastHitAt: new Date() },
      })
      .catch(() => {});
    waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
    return true;
  } catch (e) {
    waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'failed' });
    logger.warn(`WhatsApp bot flow ${flow.id} failed to start: ${(e as Error).message}`);
    await releaseAutoReply(opts.conversationId, 'bot_flow');
    throw e;
  }
}

/**
 * Business-hours logic lives in a dependency-free util now.
 *
 * Re-exported rather than moved outright: the campaign worker and the drip loop
 * both need to ask "is the desk open?", and importing this service to get it
 * closed a cycle (campaign.service -> sequence.service -> here -> campaign.service).
 * The pure-logic suite asserts them through this module, which keeps working.
 */
export {
  parseHmToMinutes,
  nowInTz,
  withinBusinessHours,
  nextOpenAt,
} from '../utils/whatsapp-business-hours';

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Longest inbound message we will run a rule pattern against (ReDoS bound). */
const MAX_MATCH_LEN = 4000;

/** Every matchType the engine implements — mirrored by the zod enums. */
const VALID_MATCH_TYPES = ['exact', 'contains', 'starts', 'substring', 'regex'] as const;
/** Bad matchType values already reported, so the warn is once per value, not per message. */
const warnedMatchTypes = new Set<string>();

/**
 * Match an inbound message against one rule.
 *
 * Normalisation matters more than it looks: WhatsApp clients emit full-width and
 * composed forms freely, and `exact` compared raw strings — so a customer whose
 * keyboard produced "ＳＴＯＰ", or who typed "price?" instead of "price", simply
 * never matched a rule the operator had tested by hand.
 *
 * `contains` is now word-boundary aware. It used to be a bare `includes`, so a
 * rule on "no" fired on "notes", "now" and "another" — and because the loop
 * returns after the first hit, a single over-broad rule silently shadowed every
 * rule below it. The old permissive behaviour is still available, explicitly, as
 * `substring`.
 */
export function keywordMatches(matchType: string, keyword: string, haystack: string): boolean {
  const k = keyword.normalize('NFKC').trim().toLowerCase();
  if (!k) return false;
  const raw = haystack.normalize('NFKC').trim().toLowerCase().slice(0, MAX_MATCH_LEN);
  if (!raw) return false;
  // Strip framing punctuation so "price?" and "«price»" behave like "price".
  const h = raw.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '');
  switch (matchType) {
    case 'exact':
      return h === k;
    case 'starts':
      return h.startsWith(k);
    case 'substring':
      return raw.includes(k);
    case 'regex':
      try {
        // Bounded source length: a rule is operator-authored, but an unbounded
        // pattern over a 4k message is still a cheap way to stall the worker.
        if (k.length > 200) return false;
        return new RegExp(k, 'iu').test(raw);
      } catch {
        return false; // an invalid pattern must not take the engine down
      }
    case 'contains':
      try {
        return new RegExp(`(^|\\P{L})${escapeRegex(k)}(\\P{L}|$)`, 'iu').test(raw);
      } catch {
        return raw.includes(k);
      }
    default:
      // An unrecognised matchType must NOT quietly behave like `contains`: the
      // rule would then fire on inputs the operator never asked for while the
      // row on screen claimed something else. Refuse it and say so once per
      // distinct bad value (this runs per inbound message).
      if (!warnedMatchTypes.has(matchType)) {
        warnedMatchTypes.add(matchType);
        logger.warn(
          `WhatsApp keyword rule has an unknown matchType "${matchType}" — the rule is ignored. ` +
            `Valid values: ${VALID_MATCH_TYPES.join(', ')}.`
        );
      }
      return false;
  }
}

/**
 * Did this human reply come after the flow session started? Only such a reply
 * takes the thread over. A message without its time (or a session whose start
 * cannot be read) counts as a takeover, which is the old, safe behaviour.
 */
function repliedDuringSession(reply: { createdAt?: Date | null }, state: WaFlowState): boolean {
  const started = Date.parse(state.startedAt);
  if (!reply.createdAt || Number.isNaN(started)) return true;
  return reply.createdAt.getTime() >= started;
}

/**
 * Start a bot flow on a conversation by hand, from the inbox.
 *
 * Flows whose trigger is "manual" can only ever start this way, and any other
 * live flow may be started this way too (a customer who never typed the trigger
 * word). It runs exactly as a keyword start does: the steps up to the first
 * question go out now, and the customer's answers are taken by the engine.
 *
 * Refused, rather than half-run:
 *  - when the 24-hour window is closed. A flow talks in free-form messages, so
 *    every step but a template would bounce; a template is the way back in, and
 *    the flow can start once the customer replies.
 *  - for a contact who opted out or is blocked: nothing automatic goes to them.
 *  - for a flow that is switched off or has no steps.
 *
 * Starting replaces a session already running on the thread (ended, not
 * counted as completed), and lifts a bot pause: the admin has just handed the
 * thread to the bot, and a pause would leave the flow unable to hear the
 * customer's answers.
 */
export async function startBotFlowOnConversation(
  conversationId: string,
  flowId: string
): Promise<{ flowId: string; name: string }> {
  const conv = await prisma.waConversation.findUnique({
    where: { id: conversationId },
    select: {
      id: true,
      contactId: true,
      windowExpiresAt: true,
      botPausedUntil: true,
      labels: true,
      flowState: true,
      contact: { select: { optInStatus: true, isBlocked: true } },
    },
  });
  if (!conv) throw new AppError('Conversation not found', 404, 'WA_CONVERSATION_NOT_FOUND');
  if (conv.contact?.isBlocked) {
    throw new AppError('This contact is blocked, so no flow can start.', 409, 'WA_CONTACT_BLOCKED');
  }
  if (conv.contact?.optInStatus === 'OPTED_OUT') {
    throw new AppError(
      'This contact opted out of messages, so no flow can start.',
      409,
      'WA_CONTACT_OPTED_OUT'
    );
  }
  if (!windowOpen(conv.windowExpiresAt)) {
    throw new AppError(
      'The 24-hour window is closed, and a flow talks in free-form messages. Send a template first; once the customer replies, start the flow.',
      409,
      'WA_WINDOW_CLOSED'
    );
  }
  const flow = await loadRuntimeFlow(flowId);
  if (!flow) throw new AppError('Bot flow not found', 404, 'WA_BOT_FLOW_NOT_FOUND');
  if (!flow.isActive) {
    throw new AppError(
      'This flow is switched off. Switch it on in Settings first.',
      409,
      'WA_BOT_FLOW_INACTIVE'
    );
  }
  const first = entryStep(flow);
  if (!first) throw new AppError('This flow has no steps yet.', 409, 'WA_BOT_FLOW_EMPTY');

  // Cleared before the run, so a send that fails part-way leaves no session at
  // all rather than the one being replaced.
  const replaced = readFlowState(conv.flowState);
  if (replaced) stepDropped(replaced.flowId, replaced.stepKey);
  await saveFlowState(conv.id, null);
  if (conv.botPausedUntil && conv.botPausedUntil.getTime() > Date.now()) {
    await prisma.waConversation.update({
      where: { id: conv.id },
      data: { botPausedUntil: null },
    });
  }
  const state: WaFlowState = {
    flowId: flow.id,
    stepKey: first.key,
    slots: {},
    startedAt: new Date().toISOString(),
    retries: 0,
  };
  await runFlow(conv.id, conv.contactId, conv.labels, flow, state, first);
  void prisma.waBotFlow
    .update({
      where: { id: flow.id },
      data: { hitCount: { increment: 1 }, lastHitAt: new Date() },
    })
    .catch(() => {});
  waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'sent' });
  return { flowId: flow.id, name: flow.name };
}

/**
 * End the flow running on a conversation, from the inbox, without a word to
 * the customer: the admin stopping it is about to talk to them. Not counted as
 * completed. Null when nothing was running.
 */
export async function stopBotFlowOnConversation(
  conversationId: string
): Promise<{ flowId: string } | null> {
  const conv = await prisma.waConversation.findUnique({
    where: { id: conversationId },
    select: { flowState: true },
  });
  if (!conv) throw new AppError('Conversation not found', 404, 'WA_CONVERSATION_NOT_FOUND');
  const state = readFlowState(conv.flowState);
  if (!state) return null;
  await saveFlowState(conversationId, null);
  return { flowId: state.flowId };
}

/**
 * Inbound auto-reply engine, run as one BullMQ job per inbound message
 * (whatsapp-autoreply-queue).
 *
 * Failures PROPAGATE. It used to be fired and forgotten from the inbound worker
 * with every error caught and logged, so a Meta 500 or a Prisma pool timeout
 * lost the customer's reply for good and left one warn line behind; throwing is
 * what lets the job retry, and what puts a reply that keeps failing somewhere an
 * operator can see it.
 *
 * Priority — the ladder as the code below actually evaluates it. It is longer
 * than "keyword rules, then welcome, then away", and two of the steps are easy
 * to be surprised by, so it is spelled out in full:
 *
 *   0. Guards, any of which end the pass in silence: the contact opted out, the
 *      master `autoReplyEnabled` switch is off, the 24h session window is shut,
 *      or an agent paused the bot on this thread. The master switch gates
 *      EVERYTHING below it, keyword rules included — the note this block used to
 *      carry, that rules "fire even if autoReplyEnabled is off", describes
 *      behaviour that no longer exists. (With no WaSettings row at all there is
 *      no switch to be off, and the layers that do not read settings still run.)
 *   1. FAQ answer, when the inbound carries a `faq_`-prefixed button id. Answers
 *      and RETURNS — ahead of the agent-active guard below, because a tap on a
 *      menu the bot itself sent is a direct request. A tap on a topic that has
 *      since been deleted or deactivated gets the fallback sentence plus the
 *      current menu, and only falls through to the layers below when there is
 *      nothing left to offer at all.
 *   2. A recent human reply on the thread ends the pass (handoff).
 *   3. A bot-flow session already running on this thread is advanced with this
 *      message and the pass ends. It outranks everything below because the
 *      customer is mid-answer: reading "yes" as a keyword rule when it is the
 *      reply to the question the bot just asked is exactly the failure a
 *      stateful engine exists to prevent. An idle session past its flow's
 *      timeout, or one whose thread a human has taken over, is dropped instead.
 *      Its answers spend the flow budget (allowFlowReply), not the general one,
 *      and the flow's menu words take the customer back to its main menu.
 *   4. FAQ trigger keywords (`faqTriggerKeywords`, "menu"/"faq"/"help" by
 *      default) send the FAQ list and return, so a trigger word SHADOWS any
 *      keyword rule on the same word. The two are edited on different cards of
 *      the Settings page, which is why KeywordRulesManager states this order and
 *      KeywordRuleModal warns on the collision.
 *   5. Bot-flow trigger keywords START a flow, ahead of the keyword rules: a
 *      flow is the longer and more specific interaction on the same word.
 *   6. Active keyword rules, priority desc; the first match that is not on
 *      cooldown replies and returns.
 *   6b. The flow that starts on ANY message (at most one is live): whatever
 *      the customer sent, a photo or a voice note too, that nothing above
 *      answered. After the rules, so the words they were written for keep
 *      their answers; before the welcome and away messages, which it replaces
 *      while it is live. Not for a message that answers something we sent (a
 *      rating, a form, an order: `skipAnyMessageFlows`), nor a chat opened
 *      with nothing typed.
 *   7. First contact -> welcome message (plus the FAQ list when it is enabled).
 *   8. Otherwise away message, when the away toggle is on or we are outside
 *      business hours, debounced by the operator's configured interval.
 *
 * At most one auto-reply is sent per inbound.
 *
 * `chatOpened` is Meta's `request_welcome`: the customer opened a chat with us
 * for the first time and has typed nothing. There is no text for steps 1-6 to
 * match, and the pass ends after step 7: the notice exists to greet them, and an
 * away line to somebody who has not asked anything is not a greeting.
 *
 * A running bot flow (step 3) is dropped by a human reply only when the reply
 * came AFTER the session started. An admin may start a flow by hand in the
 * middle of a conversation they have been typing in (startBotFlowOnConversation);
 * their earlier messages are not a takeover of the flow they just started.
 */
export async function handleInboundAutoReply(opts: {
  conversationId: string;
  contactId: string;
  channelId: string;
  text: string | null;
  buttonId?: string | null;
  /** The label the customer actually saw on the button they tapped. */
  buttonTitle?: string | null;
  isNewConversation: boolean;
  /** Meta's `request_welcome`: greet, nothing else (see the ladder above). */
  chatOpened?: boolean;
  /**
   * The message answers something we sent (a rating, a form, an order), so the
   * flow that starts on any message stays out of it (step 6b).
   */
  skipAnyMessageFlows?: boolean;
  /** A shared location: the answer to a bot step that asked for one */
  location?: InboundLocation | null;
  /** A submitted WhatsApp Flow: the answer to a bot step that sent one */
  flowReply?: InboundFlowReply | null;
}): Promise<void> {
  try {
    const settings = await prisma.waSettings.findUnique({ where: { id: 'default' } });

    const conv = await prisma.waConversation.findUnique({
      where: { id: opts.conversationId },
      select: {
        windowExpiresAt: true,
        botPausedUntil: true,
        labels: true,
        flowState: true,
        flowStateUpdatedAt: true,
        flowWaitUntil: true,
        contact: { select: { optInStatus: true } },
      },
    });
    if (!conv) return;

    // CONSENT. Nothing proactive goes to someone who opted out.
    //
    // The only opt-out awareness lived in the caller, and only for the single
    // message that CONTAINED the keyword — so a customer who replied STOP kept
    // receiving welcome, away and keyword replies on every message after it.
    // optOutContact writes no WaSuppression row either, so the send-time
    // suppression check never caught them: the person had unsubscribed and the bot
    // carried on talking.
    if (conv.contact?.optInStatus === 'OPTED_OUT') return;

    // MASTER SWITCH. The UI presents one "Enable automatic replies" checkbox, but
    // keyword rules ran unconditionally and the FAQ menu gated only on its own
    // flag — so turning automation off left the bot answering. If the operator
    // says off, everything automatic is off.
    if (settings && settings.autoReplyEnabled === false) return;
    // Can't free-form (or send keyword text) outside the open 24h window.
    if (!windowOpen(conv.windowExpiresAt)) return;

    // HANDOFF. The bot had no concept of a human taking over: an agent could be
    // mid-escalation with an angry customer and a keyword rule would still cut in
    // with a canned answer. Two guards - an explicit pause an agent sets from the
    // inbox, and an implicit one whenever a human replied recently on this thread.
    if (conv.botPausedUntil && conv.botPausedUntil.getTime() > Date.now()) return;
    const recentAgentReply = await prisma.waMessage.findFirst({
      where: {
        conversationId: opts.conversationId,
        direction: 'OUTBOUND',
        sentByUserId: { not: null },
        createdAt: { gte: new Date(Date.now() - AGENT_ACTIVE_MS) },
      },
      // The newest one, with its time: a running flow compares it with the
      // moment the session started (step 3 of the ladder).
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true },
    });

    // Candidates in precedence order: the button id (precise), then the button
    // TITLE, then the message text. Rules used to be matched against the id alone
    // whenever one was present, so a quick-reply labelled "Pricing" carrying the
    // composer-generated id `btn_1` could not be matched by any rule an operator
    // would think to write.
    const candidates = [opts.buttonId, opts.buttonTitle, opts.text]
      .map((v) => (v ?? '').trim())
      .filter(Boolean);

    // 0) FAQ answer — the customer tapped an FAQ row in the interactive list.
    //    Deliberately NOT suppressed by agent activity: this is a direct tap on a
    //    menu the bot itself sent, so answering it is what the customer asked for.
    if (opts.buttonId && opts.buttonId.startsWith('faq_')) {
      const faq = await prisma.waFaq.findUnique({ where: { id: opts.buttonId.slice(4) } });
      if (faq?.isActive) {
        if (!(await allowAutoReply(opts.conversationId))) {
          waAutomationTotal.inc({ kind: 'faq_answer', outcome: 'throttled' });
          return;
        }
        try {
          // The whole answer: a photo, a document, buttons... or its text
          const sent = await sendReplyContent(opts.conversationId, faqAnswerContent(faq));
          assertDelivered(`WhatsApp FAQ answer ${faq.id}`, sent);
          waAutomationTotal.inc({ kind: 'faq_answer', outcome: 'sent' });
          void prisma.waFaq
            .update({
              where: { id: faq.id },
              data: { hitCount: { increment: 1 }, lastHitAt: new Date() },
            })
            .catch(() => {});
        } catch (e) {
          waAutomationTotal.inc({ kind: 'faq_answer', outcome: 'failed' });
          logger.warn(`WhatsApp FAQ answer ${faq.id} failed: ${(e as Error).message}`);
          // Nothing was said, so hold nothing back from the retry.
          await releaseAutoReply(opts.conversationId);
          throw e;
        }
        return;
      }
      // The tapped topic is gone or switched off. WhatsApp list menus stay
      // tappable in the customer's chat history indefinitely, so a customer
      // scrolling back to last week's menu and tapping a topic the operator has
      // since retired used to get complete silence — the `return` was outside
      // this branch, so no fallback was sent and no lower layer was reached
      // either. Silence is the worst available answer to somebody who has just
      // visibly interacted, so say the topic is gone and re-offer what is left.
      if (await handleMissingFaq(opts.conversationId, settings)) return;
      // Nothing left to offer (every FAQ has been deleted and no fallback text
      // is configured): fall through to the normal ladder rather than going
      // quiet, so a keyword rule or the away message can still answer.
    }

    // 1) A BOT FLOW ALREADY RUNNING on this thread. It comes first because the
    //    customer is mid-answer: reading "yes" as a keyword rule when it is the
    //    reply to "shall I book that?" is the one failure a stateful engine
    //    exists to prevent.
    const flowState = readFlowState(conv.flowState);
    if (flowState) {
      const flowRow = await prisma.waBotFlow.findUnique({
        where: { id: flowState.flowId },
        select: { timeoutMinutes: true },
      });
      const idleMs = conv.flowStateUpdatedAt
        ? Date.now() - conv.flowStateUpdatedAt.getTime()
        : Infinity;
      const timeoutMs = (flowRow?.timeoutMinutes ?? 60) * 60_000;
      // A flow waiting on purpose (a wait step) has not been walked away from
      const waiting = !!conv.flowWaitUntil && conv.flowWaitUntil.getTime() > Date.now();
      if (idleMs > timeoutMs && !waiting) {
        // Abandoned. Somebody who walked away mid-flow must not have their next
        // message — days later, about something else entirely — read as the
        // answer to a question they have long forgotten.
        await saveFlowState(opts.conversationId, null);
        stepDropped(flowState.flowId, flowState.stepKey);
      } else if (recentAgentReply && repliedDuringSession(recentAgentReply, flowState)) {
        // A human has taken the thread over. Resuming the script afterwards
        // would have the bot talking across an agent mid-conversation, so the
        // session is dropped rather than parked.
        await saveFlowState(opts.conversationId, null);
        stepDropped(flowState.flowId, flowState.stepKey);
        return;
      } else {
        if (!(await allowFlowReply(opts.conversationId))) {
          waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'throttled' });
          return;
        }
        try {
          if (
            await advanceBotFlow({
              conversationId: opts.conversationId,
              contactId: opts.contactId,
              labels: conv.labels,
              state: flowState,
              text: opts.text,
              buttonId: opts.buttonId,
              buttonTitle: opts.buttonTitle,
              location: opts.location ?? null,
              flowReply: opts.flowReply ?? null,
            })
          ) {
            return;
          }
        } catch (e) {
          waAutomationTotal.inc({ kind: 'bot_flow', outcome: 'failed' });
          logger.warn(`WhatsApp bot flow ${flowState.flowId} failed: ${(e as Error).message}`);
          await releaseFlowReply(opts.conversationId);
          throw e;
        }
        // advanceBotFlow returned false: the flow or its step is gone and the
        // session has been cleared, so this message falls through to the ladder
        // below rather than disappearing into a flow that no longer exists.
        await releaseFlowReply(opts.conversationId);
      }
    }

    if (recentAgentReply) return;

    // 1) FAQ menu — show the interactive FAQ list on a configured trigger keyword.
    if (settings?.faqMenuEnabled && candidates.length) {
      const triggers = settings.faqTriggerKeywords ?? [];
      const triggered = triggers.some((kw) =>
        candidates.some((c) => keywordMatches('contains', kw, c))
      );
      if (triggered) {
        if (!(await allowAutoReply(opts.conversationId, 'faq_menu'))) {
          waAutomationTotal.inc({ kind: 'faq_menu', outcome: 'throttled' });
          return;
        }
        try {
          if (await sendFaqMenu(opts.conversationId)) {
            waAutomationTotal.inc({ kind: 'faq_menu', outcome: 'sent' });
            return;
          }
        } catch (e) {
          waAutomationTotal.inc({ kind: 'faq_menu', outcome: 'failed' });
          logger.warn(`WhatsApp FAQ menu failed: ${(e as Error).message}`);
          await releaseAutoReply(opts.conversationId, 'faq_menu');
          throw e;
        }
      }
    }

    // 2) Bot flow triggers — start a multi-step conversation.
    //
    //    Ahead of the keyword rules deliberately: a flow is the longer, more
    //    specific interaction, and an operator who has built one on "book" means
    //    the booking script rather than whatever single canned line a rule on
    //    the same word would send.
    if (
      candidates.length &&
      (await startTriggeredFlow('keyword', {
        conversationId: opts.conversationId,
        contactId: opts.contactId,
        labels: conv.labels,
        candidates,
      }))
    ) {
      return;
    }

    // 3) Keyword rules. Gated by the master switch above, like everything else.
    if (candidates.length) {
      // Same tie-break as the management listing (whatsapp-keyword-rule.service.ts):
      // highest priority first, ties by insertion order. Ordering on priority alone
      // left equal-priority rules in whatever order Postgres happened to return, so
      // two matching rules at the same priority answered the SAME question with
      // different replies on different messages — and the rules screen showed an
      // order the engine did not follow.
      const rules = await prisma.waKeywordRule.findMany({
        where: { isActive: true },
        orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
      });
      for (const rule of rules) {
        if (!candidates.some((c) => keywordMatches(rule.matchType, rule.match, c))) continue;
        // A matching rule that is on cooldown falls through to the NEXT rule
        // rather than ending the pass, so one hot rule cannot mute the others.
        if (!(await allowAutoReply(opts.conversationId, rule.id))) {
          waAutomationTotal.inc({ kind: 'keyword', outcome: 'throttled' });
          continue;
        }
        try {
          if (rule.action === 'handoff') {
            // ESCALATION. Before this, no rule action could do anything except
            // talk: "talk to a human" got a canned sentence, the thread stayed
            // unassigned in the same status with no label, and no agent was ever
            // told a customer had asked for one.
            await handOffToHuman(opts.conversationId, conv.labels, rule);
            // An acknowledgement is optional — a handoff rule with no reply text
            // routes silently.
            const ack = readReplyContent(rule.replyContent);
            if (ack) {
              const sent = await sendReplyContent(opts.conversationId, ack);
              assertDelivered(`WhatsApp keyword rule ${rule.id}`, sent);
            } else if (rule.replyText) {
              const sent = await sendSessionMessage(opts.conversationId, null as any, {
                type: 'text',
                text: await expandRuleText(rule.replyText, opts.conversationId),
              });
              assertDelivered(`WhatsApp keyword rule ${rule.id}`, sent);
            }
          } else if (readReplyContent(rule.replyContent)) {
            // The whole reply: a photo, a document, buttons, a list, a location...
            const sent = await sendReplyContent(
              opts.conversationId,
              readReplyContent(rule.replyContent)!
            );
            assertDelivered(`WhatsApp keyword rule ${rule.id}`, sent);
          } else if (rule.replyTemplateId) {
            // Keyword template replies used to send zero parameters, so a rule
            // pointing at a parameterised template answered with blank placeholders.
            const ruleConv = await prisma.waConversation.findUnique({
              where: { id: opts.conversationId },
              select: { contact: { select: { name: true, phone: true, attributes: true } } },
            });
            const ruleMapping = Array.isArray(rule.replyVariables)
              ? (rule.replyVariables as string[])
              : undefined;
            const sent = await sendTemplateToConversation(opts.conversationId, null, {
              templateId: rule.replyTemplateId,
              bodyParams: ruleConv?.contact
                ? resolveTemplateVars(ruleMapping, ruleConv.contact)
                : [],
            });
            assertDelivered(`WhatsApp keyword rule ${rule.id}`, sent);
          } else if (rule.replyText) {
            const sent = await sendSessionMessage(opts.conversationId, null as any, {
              type: 'text',
              text: await expandRuleText(rule.replyText, opts.conversationId),
            });
            assertDelivered(`WhatsApp keyword rule ${rule.id}`, sent);
          }
          waAutomationTotal.inc({
            kind: rule.action === 'handoff' ? 'handoff' : 'keyword',
            outcome: 'sent',
          });
          void prisma.waKeywordRule
            .update({
              where: { id: rule.id },
              data: { hitCount: { increment: 1 }, lastHitAt: new Date(), lastError: null },
            })
            .catch(() => {});
        } catch (e) {
          // Recorded ON the rule. Failures used to fall through to one catch-all
          // logger.warn at the bottom of this function, so a rule pointing at a
          // template Meta had paused failed on every single inbound message and
          // the console showed nothing at all.
          const message = (e as Error).message ?? String(e);
          waAutomationTotal.inc({ kind: 'keyword', outcome: 'failed' });
          void prisma.waKeywordRule
            .update({
              where: { id: rule.id },
              data: { lastErrorAt: new Date(), lastError: message.slice(0, 300) },
            })
            .catch(() => {});
          logger.warn(`WhatsApp keyword rule ${rule.id} failed: ${message}`);
          // Refund the rule's cooldown: the retry lands inside the 60s window
          // this attempt claimed, and a "throttled" retry sends nothing at all.
          await releaseAutoReply(opts.conversationId, rule.id);
          throw e;
        }
        return; // one auto-reply max
      }
    }

    // 3a) The free assistant, when it is on. A customer asking for a person is
    //     handed to one (WaSettings.assistHandoff); otherwise a question in
    //     their own words that an FAQ clearly covers is answered, and (on
    //     "unanswered") one no FAQ answers goes to a person. After the rules,
    //     so the words they were written for keep their answers; before the
    //     flow that takes any message, which would otherwise answer what an
    //     FAQ already does.
    const typed = !opts.chatOpened && !opts.buttonId && !!opts.text?.trim();
    let handedOver = false;
    if (settings && typed && settings.assistHandoff !== 'off' && asksForPerson(opts.text)) {
      handedOver = await assistHandOver(opts.conversationId, conv.labels, settings, {
        isNewConversation: opts.isNewConversation,
        why: 'asked',
      });
    }
    if (
      !handedOver &&
      settings?.assistFaqAnswer &&
      typed &&
      (await answerWithFaq(opts.conversationId, opts.text ?? '', settings.assistFaqMinConfidence))
    ) {
      return;
    }
    if (
      !handedOver &&
      settings?.assistFaqAnswer &&
      settings.assistHandoff === 'unanswered' &&
      typed &&
      looksLikeQuestion(opts.text)
    ) {
      handedOver = await assistHandOver(opts.conversationId, conv.labels, settings, {
        isNewConversation: opts.isNewConversation,
        why: 'unanswered',
      });
    }

    // 3b) The flow that starts on any message (step 6b of the ladder above):
    //     a photo or a voice note too, whatever no rule answered. Not for a
    //     chat the assistant has just handed to a person.
    if (
      !handedOver &&
      !opts.chatOpened &&
      !opts.skipAnyMessageFlows &&
      (await startTriggeredFlow('any', {
        conversationId: opts.conversationId,
        contactId: opts.contactId,
        labels: conv.labels,
        candidates,
      }))
    ) {
      return;
    }

    if (!settings) return;

    // 3) First contact — welcome (when auto-reply is on) + the FAQ menu (when enabled).
    if (opts.isNewConversation) {
      // Claim the welcome before sending it. The guarded updateMany is atomic in
      // Postgres, so of two workers processing two messages that arrived together
      // exactly one wins — the previous "this conversation has one message" test
      // was read AFTER the row was written and both observers could pass it. The
      // marker is per-CONTACT and permanent, so a dormant customer whose history
      // has aged out of retention is never welcomed a second time either.
      const claim = await prisma.waContact.updateMany({
        where: { id: opts.contactId, welcomedAt: null },
        data: { welcomedAt: new Date() },
      });
      if (claim.count === 1) {
        let sent = false;
        if (settings.autoReplyEnabled && settings.welcomeMessage) {
          try {
            // The whole message (a photo, buttons...) when it is more than text
            // (its {{name}} filled in either way)
            const reply = await sendReplyContent(
              opts.conversationId,
              readReplyContent(settings.welcomeContent) ?? {
                type: 'text',
                text: settings.welcomeMessage,
              }
            );
            assertDelivered('WhatsApp welcome message', reply);
            waAutomationTotal.inc({ kind: 'welcome', outcome: 'sent' });
            sent = true;
          } catch (e) {
            waAutomationTotal.inc({ kind: 'welcome', outcome: 'failed' });
            logger.warn(`WhatsApp welcome message failed: ${(e as Error).message}`);
            // Give the claim back. `welcomedAt` means "this contact HAS been
            // welcomed", so leaving it stamped after a failed send retires the
            // greeting for good: the retry skips this branch, falls through to
            // the away message, and the customer is never actually greeted.
            await prisma.waContact
              .updateMany({ where: { id: opts.contactId }, data: { welcomedAt: null } })
              .catch(() => {});
            throw e;
          }
        }
        if (
          settings.faqMenuEnabled &&
          (await sendFaqMenu(opts.conversationId).catch(() => false))
        ) {
          sent = true;
        }
        if (sent) return;
      }
    }

    // The customer only opened the chat: the welcome above was the whole answer.
    if (opts.chatOpened) return;

    // 4) Away — manual away toggle OR outside business hours, debounced (auto-reply on).
    if (
      settings.autoReplyEnabled &&
      settings.awayMessage &&
      (settings.awayMode || !withinBusinessHours(settings.businessHours, new Date()))
    ) {
      // Debounced by an atomic claim taken BEFORE the send (see claimAwayReply),
      // not by asking the database whether we replied recently. The interval is
      // the operator's, not a constant baked into this file.
      if (!(await claimAwayReply(opts.conversationId, awayDebounceSeconds(settings)))) return;
      if (!(await allowAutoReply(opts.conversationId, 'away'))) {
        waAutomationTotal.inc({ kind: 'away', outcome: 'throttled' });
        await releaseAwayReply(opts.conversationId);
        return;
      }
      try {
        const sent = await sendReplyContent(
          opts.conversationId,
          readReplyContent(settings.awayContent) ?? { type: 'text', text: settings.awayMessage }
        );
        assertDelivered('WhatsApp away message', sent);
        waAutomationTotal.inc({ kind: 'away', outcome: 'sent' });
      } catch (e) {
        waAutomationTotal.inc({ kind: 'away', outcome: 'failed' });
        logger.warn(`WhatsApp away message failed: ${(e as Error).message}`);
        await releaseAwayReply(opts.conversationId);
        await releaseAutoReply(opts.conversationId, 'away');
        throw e;
      }
    }
  } catch (err) {
    // Rethrown, not swallowed — see the contract above. Logged at debug because
    // whichever branch failed has already warned with the rule/FAQ it was on,
    // and the worker logs the failed job; this line only adds the conversation.
    logger.debug(
      `WhatsApp auto-reply failed conv=${opts.conversationId}: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
    throw err;
  }
}
