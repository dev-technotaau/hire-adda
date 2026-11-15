import { prisma } from '../config/prisma';
import {
  assertAutoMediaUsable,
  releaseAutoMediaOwner,
  syncAutoMediaOwner,
} from './whatsapp-auto-media.service';
import {
  fileAsContent,
  readReplyContent,
  splitReplyContent,
  type StoredFileRef,
  type WaReplyContent,
} from '../utils/wa-reply-content';
import { AppError } from '../middleware/error';
import { checkOutboundUrl } from '../utils/wa-outbound-http';
import { Prisma } from '@prisma/client';
import type { WaBotFlow, WaBotStep } from '@prisma/client';
import { isAssignableAgent } from './whatsapp-agents';
import { emitWa } from '../utils/whatsapp-realtime';

/**
 * A handoff assignee is an admin user here (`WaConversation.assignedTo` is a
 * foreign key to User): one that isn't would fail every handoff the step runs.
 */
async function assertHandoffAssignee(id: string | null | undefined): Promise<void> {
  if (id && !(await isAssignableAgent(id))) {
    throw new AppError('Handoff assignee must be an active admin user', 400, 'WA_INVALID_ASSIGNEE');
  }
}

/**
 * Conversational bot flows — the stateful half of the automation tier.
 *
 * The engine could only do "one keyword in, one canned message out": nothing
 * carried state between two messages, so capturing a name and then an email,
 * qualifying a lead before routing it, or a menu that branches on the previous
 * answer were all impossible, and an operator comparing this console against a
 * WATI/Interakt-class product found the whole automation tier missing.
 *
 * A flow is a small graph of steps (WaBotStep) belonging to a WaBotFlow. The
 * customer's position in it — the current step and every answer captured so far
 * — lives on `WaConversation.flowState`, so a session survives across messages,
 * across workers and across a restart, which a memory-resident session store
 * would not.
 *
 * This module owns BOTH the CRUD the console edits flows through and the runtime
 * the auto-reply engine calls. They are together because the runtime's rules
 * (which step kinds exist, how `nextStepKey` resolves, what a slot is) are the
 * validation the editor has to enforce, and splitting them is how the two drift.
 */

/* ── Step kinds ───────────────────────────────────────────────────────────── */

/**
 * The step kinds the engine implements.
 *
 *  - `message`       say something and move on
 *  - `ask`           say something and WAIT for a typed answer, saved to a slot
 *  - `choice`        offer a menu and wait for a pick (up to 3 options as reply
 *                    buttons, 4 to 10 as a list); each option can branch
 *  - `set_attribute` write a captured value onto the contact (no message)
 *  - `send_template` send an approved template (works outside the 24h window)
 *  - `handoff`       route the thread to a human and end the flow
 *  - `end`           finish, optionally with a closing message
 *  - `ask_location`  ask for the customer's location (WhatsApp's one-tap
 *                      "Send location") and wait for it; saved as "lat,long",
 *                      with `<saveAs>.latitude`, `.longitude`, `.name`, `.address`
 *  - `ask_flow`      send a WhatsApp Flow (a form) and wait for it to be
 *                      submitted; each answer saved as `<saveAs>.<field>`
 *  - `condition`     go one way or another: the first branch whose rules
 *                      hold (an answer, a contact field, a tag, the score, the
 *                      stage, a label, business hours), else `nextStepKey`
 *  - `wait`          pause for `waitMinutes`, then carry on (a minute tick)
 *  - `api_call`      call an outside API (HTTPS, public hosts) and keep parts
 *                      of its answer as answers; `failStepKey` on failure
 *  - `label`         add or remove a conversation label (`action`, `value`)
 *  - `tag`           add or remove a contact tag (`action`, `value`)
 *  - `go_to_flow`    carry on in another flow, from its first step
 *
 * `message`, `handoff` and `end` may send any WhatsApp message (`content`:
 * a photo, video, audio, document or sticker, buttons, a list, a link button,
 * a location, contact cards, a template), not only text.
 */
export const WA_BOT_STEP_KINDS = [
  'message',
  'ask',
  'choice',
  'set_attribute',
  'send_template',
  'handoff',
  'end',
  'ask_location',
  'ask_flow',
  'condition',
  'wait',
  'api_call',
  'label',
  'tag',
  'go_to_flow',
] as const;
export type WaBotStepKind = (typeof WA_BOT_STEP_KINDS)[number];

/** What a condition's rule looks at */
export interface WaBotBranchRule {
  /** slot:<answer>, attr:<field>, tag, label, score, stage, business_hours, time, weekday */
  subject: string;
  /**
   * equals, not, contains, gt, gte, lt, lte, exists, notExists, has, notHas, in,
   * isTrue, isFalse; for time: between, notBetween ("09:00-18:00"); for
   * weekday: in, notIn ("sat,sun")
   */
  operator: string;
  value?: string;
}

/** One way out of a condition step */
export interface WaBotBranch {
  label?: string;
  op?: 'and' | 'or';
  rules: WaBotBranchRule[];
  next: string;
}

/** An api_call step's request, and what of the answer it keeps */
export interface WaBotApiConfig {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Array<{ name: string; value: string }>;
  /** Sent as it is, after {{answers}} are filled in (JSON for a JSON API) */
  body?: string;
  /** Parts of the answer kept as answers: `data.status` → {{order_status}} */
  map?: Array<{ path: string; slot: string }>;
  timeoutMs?: number;
}

export const BOT_MAX_BRANCHES = 10;
export const BOT_WAIT_MAX_MINUTES = 60 * 24 * 30;

/** Validators an `ask` step can apply to the answer before accepting it. */
export const WA_BOT_VALIDATIONS = ['text', 'number', 'email', 'phone'] as const;
export type WaBotValidation = (typeof WA_BOT_VALIDATIONS)[number];

/**
 * How a flow starts: on its trigger words, on any message the customer sends
 * (photos and voice notes too) that no keyword rule answers, or only by hand.
 */
export const WA_BOT_TRIGGER_TYPES = ['keyword', 'any', 'manual'] as const;
export type WaBotTriggerType = (typeof WA_BOT_TRIGGER_TYPES)[number];

/**
 * A choice step's menu, inside WhatsApp's own limits: up to 3 options go out as
 * reply buttons (20 characters each), 4 to 10 as a list (24-character titles
 * with an optional 72-character description, behind a 20-character button).
 */
export const BOT_MENU_MAX_BUTTONS = 3;
export const BOT_MENU_MAX_OPTIONS = 10;
export const BOT_BUTTON_LABEL_MAX = 20;
export const BOT_LIST_LABEL_MAX = 24;
export const BOT_LIST_DESCRIPTION_MAX = 72;
export const BOT_LIST_BUTTON_MAX = 20;

/** Answers in a row a step cannot use before the session ends (see the engine). */
export const BOT_MAX_FAILED_ANSWERS = 3;

/** One option on a `choice` step. */
export interface WaBotChoice {
  label: string;
  /** Stored in the slot when chosen; defaults to the label. */
  value?: string;
  /** Step to jump to; falls back to the step's `nextStepKey`. */
  next?: string;
  /** A line under the option, shown when the menu goes out as a list. */
  description?: string;
}

/**
 * A live session, as persisted on `WaConversation.flowState`.
 *
 * Deliberately small and self-describing: it is read back by a different process
 * than the one that wrote it, possibly after a deploy that changed the flow, so
 * every field it needs to recover from that is here.
 */
export interface WaFlowState {
  flowId: string;
  /** Step the customer is currently waiting on. */
  stepKey: string;
  /** Answers captured so far, keyed by each step's `saveAs`. */
  slots: Record<string, string>;
  startedAt: string;
  /** Consecutive validation failures on the current step. */
  retries?: number;
  /** ask_flow: the token the step's WhatsApp Flow went out with (its submission echoes it) */
  flowToken?: string;
}

/* ── CRUD ─────────────────────────────────────────────────────────────────── */

export function listBotFlows() {
  return prisma.waBotFlow.findMany({
    orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    include: { steps: { orderBy: [{ order: 'asc' }, { createdAt: 'asc' }] } },
  });
}

export async function getBotFlow(id: string) {
  const flow = await prisma.waBotFlow.findUnique({
    where: { id },
    include: { steps: { orderBy: [{ order: 'asc' }, { createdAt: 'asc' }] } },
  });
  if (!flow) throw new AppError('Bot flow not found', 404, 'WA_BOT_FLOW_NOT_FOUND');
  return flow;
}

export interface BotFlowInput {
  name: string;
  description?: string | null;
  isActive?: boolean;
  triggerType?: string;
  triggerKeywords?: string[];
  triggerMatchType?: string;
  entryStepKey?: string | null;
  timeoutMinutes?: number;
  escapeKeywords?: string[];
  menuKeywords?: string[];
  menuStepKey?: string | null;
  cancelMessage?: string | null;
  /** The whole cancel message when it is more than text (a photo, buttons...) */
  cancelContent?: WaReplyContent | null;
  createdBy?: string | null;
}

/** Trimmed, empty entries dropped, repeats (in any case) kept once. */
function cleanWords(words: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const word of words) {
    const w = word.trim();
    if (!w || seen.has(w.toLowerCase())) continue;
    seen.add(w.toLowerCase());
    out.push(w);
  }
  return out;
}

/** The exit words without the menu words: one word cannot take the customer both back and out. */
function exitWordsWithoutMenuWords(exits: string[], menu: string[]): string[] {
  const taken = new Set(menu.map((w) => w.trim().toLowerCase()));
  return exits.filter((w) => !taken.has(w.trim().toLowerCase()));
}

/**
 * One flow at a time may start on any message: two would race for every
 * message, and which one answered would depend on nothing the operator chose.
 */
async function assertAnyMessageFlowFree(
  flowId: string | null,
  next: { isActive: boolean; triggerType: string }
): Promise<void> {
  if (!next.isActive || next.triggerType !== 'any') return;
  const other = await prisma.waBotFlow.findFirst({
    where: { isActive: true, triggerType: 'any', ...(flowId ? { id: { not: flowId } } : {}) },
    select: { name: true },
  });
  if (other) {
    throw new AppError(
      `Only one flow can start on any message. Switch off "${other.name}" first.`,
      409,
      'WA_BOT_FLOW_ANY_TAKEN'
    );
  }
}

/** A flow's start and menu steps must be steps it has. */
function assertFlowStepKeys(
  known: Set<string>,
  keys: { entryStepKey?: string | null; menuStepKey?: string | null }
): void {
  const named: Array<[string, string | null | undefined]> = [
    ['First step', keys.entryStepKey],
    ['Main menu', keys.menuStepKey],
  ];
  for (const [what, key] of named) {
    if (key && !known.has(key)) {
      throw new AppError(
        `${what}: there is no step "${key}" in this flow`,
        400,
        'WA_BOT_UNKNOWN_STEP'
      );
    }
  }
}

export async function createBotFlow(input: BotFlowInput) {
  // A new flow has no steps yet, so it cannot name one to start at
  assertFlowStepKeys(new Set(), input);
  await assertAnyMessageFlowFree(null, {
    isActive: input.isActive ?? false,
    triggerType: input.triggerType ?? 'keyword',
  });
  const menuWords = input.menuKeywords !== undefined ? cleanWords(input.menuKeywords) : undefined;
  const exitWords =
    input.escapeKeywords !== undefined || menuWords !== undefined
      ? exitWordsWithoutMenuWords(
          cleanWords(input.escapeKeywords ?? ['cancel', 'stop', 'exit']),
          menuWords ?? ['menu', 'main menu']
        )
      : undefined;
  await assertAutoMediaUsable(input.cancelContent ?? null, null);
  const created = await prisma.waBotFlow.create({
    data: {
      name: input.name,
      description: input.description ?? null,
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.triggerType !== undefined ? { triggerType: input.triggerType } : {}),
      ...(input.triggerKeywords !== undefined ? { triggerKeywords: input.triggerKeywords } : {}),
      ...(input.triggerMatchType !== undefined ? { triggerMatchType: input.triggerMatchType } : {}),
      ...(input.timeoutMinutes !== undefined ? { timeoutMinutes: input.timeoutMinutes } : {}),
      ...(exitWords !== undefined ? { escapeKeywords: exitWords } : {}),
      ...(menuWords !== undefined ? { menuKeywords: menuWords } : {}),
      ...(input.cancelMessage !== undefined ? { cancelMessage: input.cancelMessage } : {}),
      ...cancelColumns(input),
      createdBy: input.createdBy ?? null,
    },
    include: { steps: true },
  });
  await syncAutoMediaOwner(flowOwner(created.id), readReplyContent(created.cancelContent));
  return created;
}

/**
 * Patch a flow.
 *
 * The telemetry columns (hitCount, completedCount, lastHitAt) are deliberately
 * absent from the accepted patch: they are the engine's record of what actually
 * happened, and a console that could rewrite them would make "this flow has
 * never fired" a claim nobody can trust.
 */
export async function updateBotFlow(id: string, patch: Partial<BotFlowInput>) {
  const existing = await getBotFlow(id);
  assertFlowStepKeys(new Set(existing.steps.map((s) => s.key)), patch);
  await assertAnyMessageFlowFree(id, {
    isActive: patch.isActive ?? existing.isActive,
    triggerType: patch.triggerType ?? existing.triggerType,
  });
  const data: Prisma.WaBotFlowUpdateInput = {};
  if (patch.name !== undefined) data.name = patch.name;
  if (patch.description !== undefined) data.description = patch.description;
  if (patch.isActive !== undefined) data.isActive = patch.isActive;
  if (patch.triggerType !== undefined) data.triggerType = patch.triggerType;
  if (patch.triggerKeywords !== undefined) data.triggerKeywords = { set: patch.triggerKeywords };
  if (patch.triggerMatchType !== undefined) data.triggerMatchType = patch.triggerMatchType;
  if (patch.entryStepKey !== undefined) data.entryStepKey = patch.entryStepKey;
  if (patch.timeoutMinutes !== undefined) data.timeoutMinutes = patch.timeoutMinutes;
  if (patch.escapeKeywords !== undefined || patch.menuKeywords !== undefined) {
    const menuWords = cleanWords(patch.menuKeywords ?? existing.menuKeywords);
    data.menuKeywords = { set: menuWords };
    data.escapeKeywords = {
      set: exitWordsWithoutMenuWords(
        cleanWords(patch.escapeKeywords ?? existing.escapeKeywords),
        menuWords
      ),
    };
  }
  if (patch.menuStepKey !== undefined) data.menuStepKey = patch.menuStepKey;
  if (patch.cancelMessage !== undefined) data.cancelMessage = patch.cancelMessage;
  Object.assign(data, cancelColumns(patch));
  if (patch.cancelContent !== undefined) {
    await assertAutoMediaUsable(patch.cancelContent, flowOwner(id));
  }
  const saved = await prisma.waBotFlow.update({
    where: { id },
    data,
    include: { steps: { orderBy: [{ order: 'asc' }, { createdAt: 'asc' }] } },
  });
  if (patch.cancelContent !== undefined) {
    await syncAutoMediaOwner(
      flowOwner(id),
      readReplyContent(saved.cancelContent),
      readReplyContent(existing.cancelContent)
    );
  }
  return saved;
}

/**
 * Delete a flow and every session sitting inside it.
 *
 * The sessions matter: `flowState` names a flowId, and a conversation left
 * pointing at a deleted flow would have every subsequent message read as an
 * answer to a question that no longer exists — the customer's thread would go
 * silent, because the engine short-circuits on a live session before it reaches
 * any other layer.
 */
export async function deleteBotFlow(id: string) {
  const flow = await getBotFlow(id);
  await clearSessionsForFlow(id);
  await prisma.waBotFlow.delete({ where: { id } });
  // Its steps went with it (cascade), and their files go too
  for (const step of flow.steps) await releaseAutoMediaOwner(stepOwner(step.id));
  await releaseAutoMediaOwner(flowOwner(id));
  return { id };
}

/** A choice menu's header: a title, or (reply buttons only) an image, video or document. */
export interface BotMenuHeader {
  type: 'text' | 'image' | 'video' | 'document';
  text?: string;
  link?: string;
  file?: StoredFileRef;
  filename?: string;
}

const stepOwner = (id: string) => `botstep:${id}`;
/** Who a flow's own files (its cancel message's) belong to */
const flowOwner = (id: string) => `botflow:${id}`;

/**
 * Everything a step sends that may name our files: its message, its menu
 * header and its "answer not accepted" message.
 */
function stepMedia(step: {
  content?: unknown;
  menuHeader?: unknown;
  retryContent?: unknown;
}): Array<WaReplyContent | null> {
  const header = step.menuHeader as BotMenuHeader | null | undefined;
  return [
    readReplyContent(step.content),
    fileAsContent(header?.file),
    readReplyContent(step.retryContent),
  ];
}

export interface BotStepInput {
  key: string;
  kind?: string;
  prompt?: string | null;
  /** message / handoff / end: the message as any WhatsApp message; ask_flow: the Flow */
  content?: WaReplyContent | null;
  /** choice: a header above the menu, and small print under it */
  menuHeader?: BotMenuHeader | null;
  menuFooter?: string | null;
  saveAs?: string | null;
  validation?: string;
  choices?: WaBotChoice[] | null;
  listButtonText?: string | null;
  retryMessage?: string | null;
  /** The whole "answer not accepted" message when it is more than text */
  retryContent?: WaReplyContent | null;
  value?: string | null;
  templateId?: string | null;
  templateVariables?: string[] | null;
  handoffAssignee?: string | null;
  handoffLabel?: string | null;
  handoffStatus?: string | null;
  nextStepKey?: string | null;
  order?: number;
  /** condition */
  branches?: WaBotBranch[] | null;
  /** api_call */
  apiConfig?: WaBotApiConfig | null;
  failStepKey?: string | null;
  /** wait */
  waitMinutes?: number | null;
  /** go_to_flow */
  targetFlowId?: string | null;
  /** label, tag */
  action?: string | null;
}

/** Reject a step the engine could not run, at the point the operator can fix it. */
function assertStepUsable(input: Partial<BotStepInput>): void {
  if (input.kind !== undefined && !WA_BOT_STEP_KINDS.includes(input.kind as WaBotStepKind)) {
    throw new AppError(
      `Unknown step kind "${input.kind}". Valid: ${WA_BOT_STEP_KINDS.join(', ')}`,
      400,
      'WA_BOT_STEP_KIND'
    );
  }
  if (
    input.validation !== undefined &&
    !WA_BOT_VALIDATIONS.includes(input.validation as WaBotValidation)
  ) {
    throw new AppError(
      `Unknown validation "${input.validation}". Valid: ${WA_BOT_VALIDATIONS.join(', ')}`,
      400,
      'WA_BOT_STEP_VALIDATION'
    );
  }
  // A choice step with no options is a dead end that swallows every reply: the
  // customer answers, nothing matches, and the step re-asks forever.
  if (input.kind === 'choice' && (!input.choices || input.choices.length === 0)) {
    throw new AppError('A choice step needs at least one option', 400, 'WA_BOT_STEP_CHOICES');
  }
  // Up to 3 options are reply buttons and 4 to 10 a list, each with WhatsApp's
  // own text limits; a menu past them is refused by Meta mid-conversation.
  if (input.choices) {
    if (input.choices.length > BOT_MENU_MAX_OPTIONS) {
      throw new AppError(
        `A menu holds ${BOT_MENU_MAX_OPTIONS} options at most (the most a WhatsApp list shows)`,
        400,
        'WA_BOT_STEP_CHOICES'
      );
    }
    const asList = input.choices.length > BOT_MENU_MAX_BUTTONS;
    const labelMax = asList ? BOT_LIST_LABEL_MAX : BOT_BUTTON_LABEL_MAX;
    const seen = new Set<string>();
    input.choices.forEach((choice, i) => {
      const label = (choice.label ?? '').trim();
      if (!label) {
        throw new AppError(`Option ${i + 1} needs a label`, 400, 'WA_BOT_STEP_CHOICES');
      }
      if (label.length > labelMax) {
        throw new AppError(
          asList
            ? `Option ${i + 1} ("${label}"): a list shows ${BOT_LIST_LABEL_MAX} characters at most`
            : `Option ${i + 1} ("${label}"): a reply button shows ${BOT_BUTTON_LABEL_MAX} characters at most. With 4 options or more the menu goes out as a list, where ${BOT_LIST_LABEL_MAX} fit.`,
          400,
          'WA_BOT_STEP_CHOICES'
        );
      }
      if ((choice.description ?? '').length > BOT_LIST_DESCRIPTION_MAX) {
        throw new AppError(
          `Option ${i + 1}: a description is ${BOT_LIST_DESCRIPTION_MAX} characters at most`,
          400,
          'WA_BOT_STEP_CHOICES'
        );
      }
      // A typed answer is matched by label: two the same could not be told apart
      if (seen.has(label.toLowerCase())) {
        throw new AppError(
          `Two options are called "${label}". Give each its own label.`,
          400,
          'WA_BOT_STEP_CHOICES'
        );
      }
      seen.add(label.toLowerCase());
    });
  }
  if ((input.listButtonText ?? '').trim().length > BOT_LIST_BUTTON_MAX) {
    throw new AppError(
      `The button that opens the list shows ${BOT_LIST_BUTTON_MAX} characters at most`,
      400,
      'WA_BOT_STEP_CHOICES'
    );
  }
  if (input.kind === 'send_template' && !input.templateId) {
    throw new AppError('A send_template step needs a template', 400, 'WA_BOT_STEP_TEMPLATE');
  }
  // A Flow step sends a Flow: one that names none has nothing to wait for
  if (
    input.kind === 'ask_flow' &&
    !(
      input.content?.type === 'interactive' &&
      input.content.interactive.kind === 'flow' &&
      input.content.interactive.flowId
    )
  ) {
    throw new AppError('A Flow step needs a Flow to send', 400, 'WA_BOT_STEP_FLOW');
  }
  if (input.kind === 'condition') {
    const branches = input.branches ?? [];
    if (branches.length === 0) {
      throw new AppError('A condition step needs at least one branch', 400, 'WA_BOT_STEP_BRANCHES');
    }
    if (branches.length > BOT_MAX_BRANCHES) {
      throw new AppError(`At most ${BOT_MAX_BRANCHES} branches`, 400, 'WA_BOT_STEP_BRANCHES');
    }
    branches.forEach((b, i) => {
      if (!b.next) {
        throw new AppError(`Branch ${i + 1}: where does it go?`, 400, 'WA_BOT_STEP_BRANCHES');
      }
      if (!Array.isArray(b.rules) || b.rules.length === 0 || b.rules.length > 10) {
        throw new AppError(`Branch ${i + 1}: 1 to 10 rules`, 400, 'WA_BOT_STEP_BRANCHES');
      }
    });
  }
  if (input.kind === 'wait') {
    const m = input.waitMinutes ?? 0;
    if (!Number.isInteger(m) || m < 1 || m > BOT_WAIT_MAX_MINUTES) {
      throw new AppError('A wait is 1 minute to 30 days', 400, 'WA_BOT_STEP_WAIT');
    }
  }
  if (input.kind === 'api_call') {
    const c = input.apiConfig;
    if (!c?.url) throw new AppError('An API step needs a URL', 400, 'WA_BOT_STEP_API');
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(c.method)) {
      throw new AppError('Unknown method', 400, 'WA_BOT_STEP_API');
    }
    // The URL may carry {{answers}}: checked with them standing in
    const shape = checkOutboundUrl(c.url.replace(/\{\{[^}]*\}\}/g, 'x'));
    if (!shape.ok) throw new AppError(shape.reason, 400, 'WA_BOT_STEP_API');
    if ((c.map?.length ?? 0) > 20 || (c.headers?.length ?? 0) > 10) {
      throw new AppError('At most 20 kept values and 10 headers', 400, 'WA_BOT_STEP_API');
    }
  }
  if ((input.kind === 'label' || input.kind === 'tag') && !input.value?.trim()) {
    throw new AppError(`Which ${input.kind}?`, 400, 'WA_BOT_STEP_VALUE');
  }
  if (
    (input.kind === 'label' || input.kind === 'tag') &&
    input.action &&
    !['add', 'remove'].includes(input.action)
  ) {
    throw new AppError('Add or remove?', 400, 'WA_BOT_STEP_VALUE');
  }
  if (input.kind === 'go_to_flow' && !input.targetFlowId) {
    throw new AppError('Which flow to go to?', 400, 'WA_BOT_STEP_TARGET_FLOW');
  }
  // WhatsApp shows a list's header as text only: a photo above 4 to 10 options
  // is refused by Meta mid-conversation
  if (
    input.menuHeader &&
    input.menuHeader.type !== 'text' &&
    (input.choices?.length ?? 0) > BOT_MENU_MAX_BUTTONS
  ) {
    throw new AppError(
      `A menu of more than ${BOT_MENU_MAX_BUTTONS} options goes out as a list, whose header can only be text`,
      400,
      'WA_BOT_STEP_HEADER'
    );
  }
}

/** A step's message columns: content (when more than text) and its plain text in `prompt`. */
/** A flow's cancel message: the whole message when more than text, its plain form beside it. */
function cancelColumns(input: { cancelContent?: WaReplyContent | null }): {
  cancelContent?: Prisma.InputJsonValue | typeof Prisma.DbNull;
  cancelMessage?: string | null;
} {
  if (input.cancelContent === undefined) return {};
  const split = splitReplyContent(input.cancelContent);
  return {
    cancelContent: split.content
      ? (split.content as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull,
    ...(input.cancelContent ? { cancelMessage: split.text } : {}),
  };
}

/** A step's "answer not accepted" message, the same way. */
function retryColumns(input: { retryContent?: WaReplyContent | null }): {
  retryContent?: Prisma.InputJsonValue | typeof Prisma.DbNull;
  retryMessage?: string | null;
} {
  if (input.retryContent === undefined) return {};
  const split = splitReplyContent(input.retryContent);
  return {
    retryContent: split.content
      ? (split.content as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull,
    ...(input.retryContent ? { retryMessage: split.text } : {}),
  };
}

function messageColumns(input: { content?: WaReplyContent | null }): {
  content?: Prisma.InputJsonValue | typeof Prisma.DbNull;
  prompt?: string | null;
} {
  if (input.content === undefined) return {};
  const split = splitReplyContent(input.content);
  return {
    content: split.content ? (split.content as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
    ...(input.content ? { prompt: split.text } : {}),
  };
}

/**
 * Refuse a `send_template` step whose template the engine could not fill in.
 *
 * A bot step stores a template id and an ordered list of {{n}} values, so a
 * template that also needs a header, a link value, a coupon or an offer expiry
 * is answered by Meta with (#131008) and the customer, mid-flow, simply receives
 * nothing. Checked where the step is SAVED, which is the only point the operator
 * can still choose a different template.
 *
 * The template service is loaded on demand rather than imported at the top:
 * this module's pure helpers (`interpolate`, `validateAnswer`, `entryStep`) are
 * pulled into the inbound auto-reply engine, and a static import would drag the
 * Graph/template stack into every consumer of those.
 */
async function assertStepTemplateUsable(input: Partial<BotStepInput>): Promise<void> {
  if (input.kind !== 'send_template' || !input.templateId) return;
  const { assertTemplateSendableWithBodyParamsOnly } = await import('./whatsapp-template.service');
  await assertTemplateSendableWithBodyParamsOnly(input.templateId, 'a bot-flow step');
}

/**
 * Refuse a next step, or an option's, that is not a step of this flow.
 *
 * Keys were typed by hand and saved unchecked, and a key that matched nothing
 * ended the flow at that point for every customer who reached it, with nothing
 * anywhere saying why. A step may name itself (ask again, show this menu again):
 * `ownKeys` are the names it goes by, before and after a rename.
 */
async function assertStepTargets(
  flowId: string,
  ownKeys: string[],
  input: {
    nextStepKey?: string | null;
    choices?: WaBotChoice[] | null;
    branches?: WaBotBranch[] | null;
    failStepKey?: string | null;
  }
): Promise<void> {
  const targets: Array<[string, string]> = [];
  if (input.nextStepKey) targets.push(['Then go to', input.nextStepKey]);
  (input.choices ?? []).forEach((c, i) => {
    if (c.next) targets.push([`Option ${i + 1} ("${c.label}")`, c.next]);
  });
  (input.branches ?? []).forEach((b, i) => {
    if (b.next) targets.push([`Branch ${i + 1}`, b.next]);
  });
  if (input.failStepKey) targets.push(['If the call fails', input.failStepKey]);
  if (targets.length === 0) return;
  const steps = await prisma.waBotStep.findMany({ where: { flowId }, select: { key: true } });
  const known = new Set([...steps.map((s) => s.key), ...ownKeys]);
  for (const [what, key] of targets) {
    if (!known.has(key)) {
      throw new AppError(
        `${what}: there is no step "${key}" in this flow`,
        400,
        'WA_BOT_UNKNOWN_STEP'
      );
    }
  }
}

/** A go_to_flow step's flow: another flow that exists. */
async function assertTargetFlow(
  flowId: string,
  targetFlowId: string | null | undefined
): Promise<void> {
  if (!targetFlowId) return;
  if (targetFlowId === flowId) {
    throw new AppError(
      'A flow cannot go to itself (use a step of it)',
      400,
      'WA_BOT_STEP_TARGET_FLOW'
    );
  }
  const exists = await prisma.waBotFlow.findUnique({
    where: { id: targetFlowId },
    select: { id: true },
  });
  if (!exists) throw new AppError('That flow no longer exists', 400, 'WA_BOT_STEP_TARGET_FLOW');
}

/** Mark a flow's draft as changed (later than its published version: unpublished changes). */
async function touchDraft(flowId: string): Promise<void> {
  await prisma.waBotFlow
    .update({ where: { id: flowId }, data: { draftUpdatedAt: new Date() } })
    .catch(() => undefined);
}

/** Where a step is named, other than by itself: for a refusal the operator can act on. */
async function stepReferences(flowId: string, key: string, ownId: string): Promise<string[]> {
  const [flow, steps] = await Promise.all([
    prisma.waBotFlow.findUnique({
      where: { id: flowId },
      select: { entryStepKey: true, menuStepKey: true },
    }),
    prisma.waBotStep.findMany({
      where: { flowId, id: { not: ownId } },
      select: { key: true, nextStepKey: true, choices: true, branches: true, failStepKey: true },
    }),
  ]);
  const uses: string[] = [];
  if (flow?.entryStepKey === key) uses.push("the flow's first step");
  if (flow?.menuStepKey === key) uses.push("the flow's main menu");
  for (const s of steps) {
    if (s.nextStepKey === key) uses.push(`step "${s.key}" (then go to)`);
    for (const c of stepChoices(s)) {
      if (c.next === key) uses.push(`step "${s.key}" (option "${c.label}")`);
    }
    stepBranches(s).forEach((b, i) => {
      if (b.next === key) uses.push(`step "${s.key}" (branch ${i + 1})`);
    });
    if (s.failStepKey === key) uses.push(`step "${s.key}" (if the call fails)`);
  }
  return uses;
}

/**
 * Carry a step's new key everywhere the old one was named: other steps' next
 * steps and options, the flow's first step and main menu, and the customers
 * parked on it, whose next answer would otherwise find no step and end the
 * session.
 */
async function renameStepReferences(
  tx: Prisma.TransactionClient,
  flowId: string,
  from: string,
  to: string
): Promise<void> {
  await tx.waBotStep.updateMany({
    where: { flowId, nextStepKey: from },
    data: { nextStepKey: to },
  });
  await tx.waBotStep.updateMany({
    where: { flowId, failStepKey: from },
    data: { failStepKey: to },
  });
  // A condition's branches name steps too
  const conditioned = await tx.waBotStep.findMany({
    where: { flowId, kind: 'condition' },
    select: { id: true, branches: true },
  });
  for (const s of conditioned) {
    const branches = stepBranches(s);
    if (!branches.some((b) => b.next === from)) continue;
    await tx.waBotStep.update({
      where: { id: s.id },
      data: {
        branches: branches.map((b) =>
          b.next === from ? { ...b, next: to } : b
        ) as unknown as Prisma.InputJsonValue,
      },
    });
  }
  const steps = await tx.waBotStep.findMany({
    where: { flowId },
    select: { id: true, choices: true },
  });
  for (const s of steps) {
    if (!Array.isArray(s.choices)) continue;
    let changed = false;
    const choices = s.choices.map((c) => {
      if (c && typeof c === 'object' && !Array.isArray(c) && c.next === from) {
        changed = true;
        return { ...c, next: to };
      }
      return c;
    });
    if (changed) await tx.waBotStep.update({ where: { id: s.id }, data: { choices } });
  }
  await tx.waBotFlow.updateMany({
    where: { id: flowId, entryStepKey: from },
    data: { entryStepKey: to },
  });
  await tx.waBotFlow.updateMany({
    where: { id: flowId, menuStepKey: from },
    data: { menuStepKey: to },
  });
  await tx.$executeRaw`
    UPDATE "WaConversation"
       SET "flowState" = jsonb_set("flowState", '{stepKey}', to_jsonb(${to}::text))
     WHERE "flowState" ->> 'flowId' = ${flowId}
       AND "flowState" ->> 'stepKey' = ${from}
  `;
}

export async function createBotStep(flowId: string, input: BotStepInput) {
  await getBotFlow(flowId);
  assertStepUsable(input);
  await assertTargetFlow(flowId, input.targetFlowId);
  await assertStepTemplateUsable(input);
  await assertStepTargets(flowId, [input.key], input);
  await assertHandoffAssignee(input.handoffAssignee);
  await assertAutoMediaUsable(stepMedia(input), null);
  const created = await prisma.waBotStep.create({
    data: {
      flowId,
      key: input.key,
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
      ...messageColumns(input),
      ...(input.menuHeader !== undefined
        ? {
            menuHeader: input.menuHeader
              ? (input.menuHeader as unknown as Prisma.InputJsonValue)
              : Prisma.DbNull,
          }
        : {}),
      ...(input.menuFooter !== undefined ? { menuFooter: input.menuFooter?.trim() || null } : {}),
      ...(input.saveAs !== undefined ? { saveAs: input.saveAs } : {}),
      ...(input.validation !== undefined ? { validation: input.validation } : {}),
      // Nullable Json: an explicit clear has to go through Prisma.DbNull.
      ...(input.choices !== undefined
        ? { choices: (input.choices ?? Prisma.DbNull) as unknown as Prisma.InputJsonValue }
        : {}),
      ...(input.listButtonText !== undefined ? { listButtonText: input.listButtonText } : {}),
      ...(input.retryMessage !== undefined ? { retryMessage: input.retryMessage } : {}),
      ...retryColumns(input),
      ...(input.value !== undefined ? { value: input.value } : {}),
      ...(input.templateId !== undefined ? { templateId: input.templateId } : {}),
      ...(input.templateVariables !== undefined
        ? {
            templateVariables: (input.templateVariables ??
              Prisma.DbNull) as unknown as Prisma.InputJsonValue,
          }
        : {}),
      ...(input.handoffAssignee !== undefined ? { handoffAssignee: input.handoffAssignee } : {}),
      ...(input.handoffLabel !== undefined ? { handoffLabel: input.handoffLabel } : {}),
      ...(input.handoffStatus !== undefined ? { handoffStatus: input.handoffStatus } : {}),
      ...(input.nextStepKey !== undefined ? { nextStepKey: input.nextStepKey } : {}),
      ...(input.order !== undefined ? { order: input.order } : {}),
      ...newColumns(input),
    },
  });
  await syncAutoMediaOwner(stepOwner(created.id), stepMedia(created));
  await touchDraft(flowId);
  return created;
}

export async function updateBotStep(flowId: string, stepId: string, patch: Partial<BotStepInput>) {
  const existing = await prisma.waBotStep.findFirst({ where: { id: stepId, flowId } });
  if (!existing) throw new AppError('Bot step not found', 404, 'WA_BOT_STEP_NOT_FOUND');
  await assertHandoffAssignee(patch.handoffAssignee);
  // Validate the MERGED step, not the patch: a request that only flips `kind` to
  // `choice` has no `choices` of its own, and the row's existing options are
  // what the engine would actually run.
  const merged = {
    kind: patch.kind ?? existing.kind,
    validation: patch.validation ?? existing.validation,
    choices:
      patch.choices !== undefined ? patch.choices : (existing.choices as WaBotChoice[] | null),
    templateId: patch.templateId !== undefined ? patch.templateId : existing.templateId,
    listButtonText:
      patch.listButtonText !== undefined ? patch.listButtonText : existing.listButtonText,
    content: patch.content !== undefined ? patch.content : readReplyContent(existing.content),
    menuHeader:
      patch.menuHeader !== undefined
        ? patch.menuHeader
        : (existing.menuHeader as BotMenuHeader | null),
    retryContent:
      patch.retryContent !== undefined
        ? patch.retryContent
        : readReplyContent(existing.retryContent),
    branches: patch.branches !== undefined ? patch.branches : stepBranches(existing),
    apiConfig: patch.apiConfig !== undefined ? patch.apiConfig : readApiConfig(existing.apiConfig),
    waitMinutes: patch.waitMinutes !== undefined ? patch.waitMinutes : existing.waitMinutes,
    targetFlowId: patch.targetFlowId !== undefined ? patch.targetFlowId : existing.targetFlowId,
    value: patch.value !== undefined ? patch.value : existing.value,
    action: patch.action !== undefined ? patch.action : existing.action,
  };
  assertStepUsable(merged);
  if (patch.targetFlowId !== undefined) await assertTargetFlow(flowId, patch.targetFlowId);
  if (
    patch.content !== undefined ||
    patch.menuHeader !== undefined ||
    patch.retryContent !== undefined
  ) {
    await assertAutoMediaUsable(stepMedia(merged), stepOwner(stepId));
  }
  const renaming = patch.key !== undefined && patch.key !== existing.key;
  if (renaming) {
    const clash = await prisma.waBotStep.findFirst({
      where: { flowId, key: patch.key },
      select: { id: true },
    });
    if (clash) {
      throw new AppError(
        `There is already a step "${patch.key}" in this flow`,
        409,
        'WA_BOT_STEP_KEY_TAKEN'
      );
    }
  }
  await assertStepTargets(flowId, [existing.key, patch.key ?? existing.key], patch);
  // Only when the operator is actually CHOOSING the template — a new one, or a
  // step that has just become a `send_template`. The step editor has no template
  // picker (these are set through the API), so re-validating on every save would
  // let an unsendable template block edits to the prompt or the retry message
  // with no way to fix it from that screen.
  const choosingTemplate =
    (merged.kind === 'send_template' && existing.kind !== 'send_template') ||
    (patch.templateId !== undefined && patch.templateId !== existing.templateId);
  if (choosingTemplate) await assertStepTemplateUsable(merged);
  const data: Prisma.WaBotStepUpdateInput = {};
  if (patch.key !== undefined) data.key = patch.key;
  if (patch.kind !== undefined) data.kind = patch.kind;
  if (patch.prompt !== undefined) data.prompt = patch.prompt;
  Object.assign(data, messageColumns(patch));
  if (patch.menuHeader !== undefined) {
    data.menuHeader = patch.menuHeader
      ? (patch.menuHeader as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull;
  }
  if (patch.menuFooter !== undefined) data.menuFooter = patch.menuFooter?.trim() || null;
  if (patch.saveAs !== undefined) data.saveAs = patch.saveAs;
  if (patch.validation !== undefined) data.validation = patch.validation;
  if (patch.choices !== undefined) {
    data.choices = (patch.choices ?? Prisma.DbNull) as unknown as Prisma.InputJsonValue;
  }
  if (patch.listButtonText !== undefined) data.listButtonText = patch.listButtonText;
  if (patch.retryMessage !== undefined) data.retryMessage = patch.retryMessage;
  Object.assign(data, retryColumns(patch));
  if (patch.value !== undefined) data.value = patch.value;
  if (patch.templateId !== undefined) data.templateId = patch.templateId;
  if (patch.templateVariables !== undefined) {
    data.templateVariables = (patch.templateVariables ??
      Prisma.DbNull) as unknown as Prisma.InputJsonValue;
  }
  if (patch.handoffAssignee !== undefined) data.handoffAssignee = patch.handoffAssignee;
  if (patch.handoffLabel !== undefined) data.handoffLabel = patch.handoffLabel;
  if (patch.handoffStatus !== undefined) data.handoffStatus = patch.handoffStatus;
  if (patch.nextStepKey !== undefined) data.nextStepKey = patch.nextStepKey;
  if (patch.order !== undefined) data.order = patch.order;
  Object.assign(data, newColumns(patch));
  const saved = !renaming
    ? await prisma.waBotStep.update({ where: { id: stepId }, data })
    : await prisma.$transaction(async (tx) => {
        await tx.waBotStep.update({ where: { id: stepId }, data });
        await renameStepReferences(tx, flowId, existing.key, patch.key as string);
        // Read back: its own options may have named its old key
        return tx.waBotStep.findUniqueOrThrow({ where: { id: stepId } });
      });
  if (
    patch.content !== undefined ||
    patch.menuHeader !== undefined ||
    patch.retryContent !== undefined
  ) {
    await syncAutoMediaOwner(
      stepOwner(stepId),
      stepMedia(saved),
      stepMedia(existing),
      await versionMediaKeys(flowId)
    );
  }
  await touchDraft(flowId);
  return saved;
}

/** The new kinds' columns, from a create or a patch */
function newColumns(input: Partial<BotStepInput>): {
  branches?: Prisma.InputJsonValue | typeof Prisma.DbNull;
  apiConfig?: Prisma.InputJsonValue | typeof Prisma.DbNull;
  failStepKey?: string | null;
  waitMinutes?: number | null;
  targetFlowId?: string | null;
  action?: string | null;
} {
  const data: ReturnType<typeof newColumns> = {};
  if (input.branches !== undefined) {
    data.branches = input.branches?.length
      ? (input.branches as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull;
  }
  if (input.apiConfig !== undefined) {
    data.apiConfig = input.apiConfig
      ? (input.apiConfig as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull;
  }
  if (input.failStepKey !== undefined) data.failStepKey = input.failStepKey || null;
  if (input.waitMinutes !== undefined) data.waitMinutes = input.waitMinutes;
  if (input.targetFlowId !== undefined) data.targetFlowId = input.targetFlowId || null;
  if (input.action !== undefined) data.action = input.action || null;
  return data;
}

/**
 * The files the flow's published versions use: kept when a draft step drops
 * them, since customers still get the live version (whatsapp-bot-versions).
 */
async function versionMediaKeys(flowId: string): Promise<Set<string>> {
  const { versionFileKeys } = await import('./whatsapp-bot-versions.service');
  return versionFileKeys(flowId);
}

export async function deleteBotStep(flowId: string, stepId: string) {
  const existing = await prisma.waBotStep.findFirst({ where: { id: stepId, flowId } });
  if (!existing) throw new AppError('Bot step not found', 404, 'WA_BOT_STEP_NOT_FOUND');
  // A step something still points at would leave that path ending in nothing
  const uses = await stepReferences(flowId, existing.key, stepId);
  if (uses.length > 0) {
    throw new AppError(
      `"${existing.key}" is still used by ${uses.join(', ')}. Point those at another step first.`,
      409,
      'WA_BOT_STEP_IN_USE'
    );
  }
  // The files a published version still shows stay; read before anything changes
  const keep = await versionMediaKeys(flowId);
  await prisma.waBotStep.delete({ where: { id: stepId } });
  await releaseAutoMediaOwner(stepOwner(stepId), keep);
  await touchDraft(flowId);
  // Anyone parked on the deleted step can no longer be advanced — their next
  // message would match no step and stall silently — so their session goes too.
  await clearSessionsForStep(flowId, existing.key);
  return { id: stepId };
}

/* ── Session bookkeeping ──────────────────────────────────────────────────── */

/**
 * Drop every live session belonging to a flow.
 *
 * Raw SQL because the predicate is inside a jsonb column, which Prisma's filter
 * builder cannot express against a nullable Json field, and this must be ONE
 * statement: iterating conversations to find the handful in a flow would scan
 * the whole table on any real deployment.
 */
async function clearSessionsForFlow(flowId: string): Promise<number> {
  return prisma.$executeRaw`
    UPDATE "WaConversation"
       SET "flowState" = NULL, "flowStateUpdatedAt" = NULL
     WHERE "flowState" ->> 'flowId' = ${flowId}
  `;
}

/** Same, narrowed to the customers parked on one step. */
async function clearSessionsForStep(flowId: string, stepKey: string): Promise<number> {
  return prisma.$executeRaw`
    UPDATE "WaConversation"
       SET "flowState" = NULL, "flowStateUpdatedAt" = NULL
     WHERE "flowState" ->> 'flowId' = ${flowId}
       AND "flowState" ->> 'stepKey' = ${stepKey}
  `;
}

/** Read a conversation's session back, or null when nothing is running. */
export function readFlowState(raw: unknown): WaFlowState | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<WaFlowState>;
  if (typeof s.flowId !== 'string' || typeof s.stepKey !== 'string') return null;
  return {
    flowId: s.flowId,
    stepKey: s.stepKey,
    slots: (s.slots && typeof s.slots === 'object' ? s.slots : {}) as Record<string, string>,
    startedAt: typeof s.startedAt === 'string' ? s.startedAt : new Date().toISOString(),
    retries: typeof s.retries === 'number' ? s.retries : 0,
    // Read back, or a Flow step would forget which form it is waiting for
    ...(typeof s.flowToken === 'string' && s.flowToken ? { flowToken: s.flowToken } : {}),
  };
}

export async function saveFlowState(
  conversationId: string,
  state: WaFlowState | null
): Promise<void> {
  await prisma.waConversation.update({
    where: { id: conversationId },
    data: {
      flowState: state === null ? Prisma.DbNull : (state as unknown as Prisma.InputJsonValue),
      flowStateUpdatedAt: state === null ? null : new Date(),
      // Moving on (or ending) is never waiting: a wait step sets this itself
      flowWaitUntil: null,
    },
  });
  // The inbox shows the running flow in the conversation's details, and a
  // session also ends without any message (a timeout, a human taking over), so
  // the open thread is told to re-read itself.
  emitWa('wa:conversation', { conversationId }, conversationId);
}

/**
 * The flows an admin can start on a conversation (live, with steps), and the
 * one running there now, named. A session can outlive its flow being switched
 * off until the customer's next message ends it, so the name is looked up by id
 * rather than from the live list.
 */
export async function botFlowsForConversation(conversationId: string) {
  const conv = await prisma.waConversation.findUnique({
    where: { id: conversationId },
    select: { flowState: true, flowStateUpdatedAt: true },
  });
  if (!conv) throw new AppError('Conversation not found', 404, 'WA_CONVERSATION_NOT_FOUND');
  const flows = await prisma.waBotFlow.findMany({
    where: { isActive: true, steps: { some: {} } },
    orderBy: [{ name: 'asc' }],
    select: { id: true, name: true, description: true, triggerType: true, triggerKeywords: true },
  });
  const state = readFlowState(conv.flowState);
  let running: {
    flowId: string;
    name: string | null;
    stepKey: string;
    startedAt: string;
    updatedAt: string | null;
  } | null = null;
  if (state) {
    const flow = await prisma.waBotFlow.findUnique({
      where: { id: state.flowId },
      select: { name: true },
    });
    running = {
      flowId: state.flowId,
      name: flow?.name ?? null,
      stepKey: state.stepKey,
      startedAt: state.startedAt,
      updatedAt: conv.flowStateUpdatedAt ? conv.flowStateUpdatedAt.toISOString() : null,
    };
  }
  return { running, flows };
}

/* ── Runtime helpers ──────────────────────────────────────────────────────── */

/** Substitute `{{slot}}` references in operator-authored text. */
export function interpolate(text: string, slots: Record<string, string>): string {
  return text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_m, key: string) => slots[key] ?? '');
}

/** Does an answer satisfy the step's validator? */
export function validateAnswer(validation: string, answer: string): boolean {
  const v = answer.trim();
  if (!v) return false;
  switch (validation) {
    case 'number':
      return /^-?\d+(\.\d+)?$/.test(v);
    case 'email':
      // Deliberately permissive: the point is to catch "no thanks" typed into an
      // email question, not to adjudicate RFC 5322.
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
    case 'phone':
      return /^\+?[\d\s()-]{7,20}$/.test(v);
    default:
      return true;
  }
}

/** The step a flow starts at: its declared entry, else the lowest-ordered one. */
export function entryStep(flow: WaBotFlow & { steps: WaBotStep[] }): WaBotStep | null {
  if (flow.entryStepKey) {
    const named = flow.steps.find((s) => s.key === flow.entryStepKey);
    if (named) return named;
  }
  return flow.steps[0] ?? null;
}

/** The step the menu words go back to: the flow's main menu, else where it starts. */
export function menuStep(flow: WaBotFlow & { steps: WaBotStep[] }): WaBotStep | null {
  if (flow.menuStepKey) {
    const named = flow.steps.find((s) => s.key === flow.menuStepKey);
    if (named) return named;
  }
  return entryStep(flow);
}

/** Read a step's options back off the jsonb column, defensively. */
export function stepChoices(step: Pick<WaBotStep, 'choices'>): WaBotChoice[] {
  const raw = step.choices;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) =>
      entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : null
    )
    .filter((c): c is Record<string, unknown> => c !== null && !Array.isArray(c))
    .map((c) => ({
      label: String(c.label ?? ''),
      value: c.value === undefined || c.value === null ? undefined : String(c.value),
      next: c.next === undefined || c.next === null ? undefined : String(c.next),
      description:
        c.description === undefined || c.description === null ? undefined : String(c.description),
    }))
    .filter((c) => c.label);
}

/** Read a condition step's branches back off the jsonb column, defensively. */
export function stepBranches(step: { branches?: Prisma.JsonValue | null }): WaBotBranch[] {
  const raw = step.branches;
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter((b): b is Record<string, unknown> => !!b && typeof b === 'object' && !Array.isArray(b))
    .map((b) => ({
      label: typeof b.label === 'string' ? b.label : undefined,
      op: b.op === 'or' ? ('or' as const) : ('and' as const),
      rules: (Array.isArray(b.rules) ? b.rules : [])
        .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
        .map((r) => ({
          subject: String(r.subject ?? ''),
          operator: String(r.operator ?? 'equals'),
          value: r.value === undefined || r.value === null ? undefined : String(r.value),
        })),
      next: String(b.next ?? ''),
    }))
    .filter((b) => b.next && b.rules.length > 0);
}

/** Read an api_call step's request back, defensively. */
export function readApiConfig(raw: Prisma.JsonValue | null | undefined): WaBotApiConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const c = raw as Record<string, unknown>;
  if (typeof c.url !== 'string' || !c.url) return null;
  const method = String(c.method ?? 'GET').toUpperCase();
  return {
    method: (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
      ? method
      : 'GET') as WaBotApiConfig['method'],
    url: c.url,
    headers: Array.isArray(c.headers)
      ? (c.headers as Array<Record<string, unknown>>)
          .filter((h) => h && typeof h.name === 'string')
          .map((h) => ({ name: String(h.name), value: String(h.value ?? '') }))
      : [],
    body: typeof c.body === 'string' ? c.body : undefined,
    map: Array.isArray(c.map)
      ? (c.map as Array<Record<string, unknown>>)
          .filter((m) => m && typeof m.path === 'string' && typeof m.slot === 'string')
          .map((m) => ({ path: String(m.path), slot: String(m.slot) }))
      : [],
    timeoutMs: typeof c.timeoutMs === 'number' ? c.timeoutMs : undefined,
  };
}

/** A value inside a JSON answer by a dotted path: `data.items.0.name` */
export function readPath(value: unknown, path: string): unknown {
  let cur: unknown = value;
  for (const part of path.split('.').filter(Boolean)) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) cur = cur[Number(part)];
    else if (typeof cur === 'object') cur = (cur as Record<string, unknown>)[part];
    else return undefined;
  }
  return cur;
}

/** What a condition's rules read: the session's answers and the contact */
export interface BranchContext {
  slots: Record<string, string>;
  tags: string[];
  labels: string[];
  attributes: Record<string, unknown>;
  score: number;
  /** Within business hours now */
  open: boolean;
  /** The business's clock now (businessClock): minutes since midnight, and the weekday (0 = Sunday) */
  minutes?: number;
  weekday?: number;
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const HM = /^(\d{1,2}):(\d{2})$/;
const hmMinutes = (s: string | undefined): number | null => {
  const m = HM.exec((s ?? '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
};

const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v ?? '').replace(/[,\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};

/** Whether one rule holds */
export function ruleHolds(rule: WaBotBranchRule, ctx: BranchContext): boolean {
  const want = (rule.value ?? '').trim();
  const op = rule.operator;
  if (rule.subject === 'business_hours') return op === 'isFalse' ? !ctx.open : ctx.open;
  // The time of day, "09:00-18:00" (an evening-to-morning window wraps midnight)
  if (rule.subject === 'time') {
    const [from, to] = want.split('-').map(hmMinutes);
    if (from == null || to == null || from === to || ctx.minutes === undefined) return false;
    const inside =
      from < to ? ctx.minutes >= from && ctx.minutes < to : ctx.minutes >= from || ctx.minutes < to;
    return op === 'notBetween' ? !inside : inside;
  }
  // The day of the week, "sat,sun"
  if (rule.subject === 'weekday') {
    const days = want
      .toLowerCase()
      .split(',')
      .map((d) => WEEKDAYS.indexOf(d.trim().slice(0, 3)))
      .filter((d) => d >= 0);
    if (days.length === 0 || ctx.weekday === undefined) return false;
    const on = days.includes(ctx.weekday);
    return op === 'notIn' ? !on : on;
  }
  if (rule.subject === 'tag' || rule.subject === 'label') {
    const list = (rule.subject === 'tag' ? ctx.tags : ctx.labels).map((x) => x.toLowerCase());
    const has = list.includes(want.toLowerCase());
    return op === 'notHas' || op === 'not' ? !has : has;
  }
  let actual: unknown;
  if (rule.subject === 'score') actual = ctx.score;
  else if (rule.subject === 'stage') actual = ctx.attributes.lifecycle;
  else if (rule.subject.startsWith('slot:')) actual = ctx.slots[rule.subject.slice(5)];
  else if (rule.subject.startsWith('attr:')) actual = ctx.attributes[rule.subject.slice(5)];
  else return false;
  const present = actual !== undefined && actual !== null && String(actual).trim() !== '';
  const text = present ? String(actual).trim() : '';
  switch (op) {
    case 'exists':
      return present;
    case 'notExists':
      return !present;
    case 'isTrue':
      return ['true', 'yes', 'y', '1'].includes(text.toLowerCase());
    case 'isFalse':
      return ['false', 'no', 'n', '0'].includes(text.toLowerCase());
    case 'contains':
      return present && text.toLowerCase().includes(want.toLowerCase());
    case 'in':
      return (
        present &&
        want
          .split(',')
          .map((w) => w.trim().toLowerCase())
          .filter(Boolean)
          .includes(text.toLowerCase())
      );
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const a = num(actual);
      const b = num(want);
      if (a === null || b === null) {
        // Dates (YYYY-MM-DD) compare as text
        if (!present || !want) return false;
        return op === 'gt'
          ? text > want
          : op === 'gte'
            ? text >= want
            : op === 'lt'
              ? text < want
              : text <= want;
      }
      return op === 'gt' ? a > b : op === 'gte' ? a >= b : op === 'lt' ? a < b : a <= b;
    }
    case 'not': {
      const a = num(actual);
      const b = num(want);
      if (a !== null && b !== null) return a !== b;
      return text.toLowerCase() !== want.toLowerCase();
    }
    default: {
      const a = num(actual);
      const b = num(want);
      if (a !== null && b !== null) return a === b;
      return present && text.toLowerCase() === want.toLowerCase();
    }
  }
}

/** The step a condition goes to: the first branch whose rules hold, or null for its next step */
export function pickBranch(branches: WaBotBranch[], ctx: BranchContext): string | null {
  for (const b of branches) {
    const results = b.rules.map((r) => ruleHolds(r, ctx));
    if (b.op === 'or' ? results.some(Boolean) : results.every(Boolean)) return b.next;
  }
  return null;
}
