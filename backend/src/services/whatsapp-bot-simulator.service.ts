import type { WaBotFlow, WaBotStep } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { businessClock, withinBusinessHours } from '../utils/whatsapp-business-hours';
import { readReplyContent, type WaReplyContent } from '../utils/wa-reply-content';
import {
  BOT_MAX_FAILED_ANSWERS,
  entryStep,
  interpolate,
  menuStep,
  pickBranch,
  readApiConfig,
  stepBranches,
  stepChoices,
  validateAnswer,
  type BranchContext,
} from './whatsapp-botflow.service';
import { loadRuntimeFlow } from './whatsapp-bot-versions.service';

/**
 * Try a bot flow without sending anything: what the customer would be sent,
 * step by step, for what they type. Nothing is written — no contact field, tag,
 * label, assignment or message — and an API step is not called (choose whether
 * it succeeds). The draft or the live version can be tried, and a real contact
 * can stand in for the conditions that read contact fields, tags or the score.
 */

type FlowWithSteps = WaBotFlow & { steps: WaBotStep[] };

export interface SimMessage {
  /** bot: what the customer would get; note: what would happen behind the scenes */
  from: 'bot' | 'note';
  text: string;
  /** The options shown with it (a menu) */
  options?: string[];
}

export interface SimState {
  /** The step the flow is waiting on; null when it has ended */
  stepKey: string | null;
  slots: Record<string, string>;
  retries: number;
}

export interface SimInput {
  text?: string;
  /** A tapped option, by its position (0-based) */
  option?: number;
  /** A shared location */
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  /** A submitted form's answers */
  form?: Record<string, string>;
}

const MAX_STEPS = 50;

/** A message's words, for the test chat */
function summary(
  content: WaReplyContent | null,
  fallback: string | null
): { text: string; options?: string[] } {
  if (!content) return { text: fallback ?? '' };
  switch (content.type) {
    case 'text':
      return { text: content.text };
    case 'media':
      return { text: `[${content.kind}]${content.caption ? ` ${content.caption}` : ''}` };
    case 'interactive': {
      const i = content.interactive as unknown as Record<string, unknown>;
      const body = String(i.bodyText ?? i.body ?? '');
      const buttons = Array.isArray(i.buttons)
        ? (i.buttons as Array<Record<string, unknown>>).map((b) => String(b.title ?? b.label ?? ''))
        : undefined;
      return { text: body || `[${String(i.kind ?? 'interactive')}]`, options: buttons };
    }
    case 'template':
      return { text: '[an approved template]' };
    case 'location':
      return { text: `[a location${content.name ? `: ${content.name}` : ''}]` };
    case 'contacts':
      return { text: '[contact cards]' };
    default:
      return { text: fallback ?? '' };
  }
}

async function loadFlow(flowId: string, source: 'draft' | 'live'): Promise<FlowWithSteps> {
  const flow =
    source === 'live'
      ? await loadRuntimeFlow(flowId)
      : await prisma.waBotFlow.findUnique({
          where: { id: flowId },
          include: { steps: { orderBy: [{ order: 'asc' }, { createdAt: 'asc' }] } },
        });
  if (!flow) throw new AppError('Bot flow not found', 404, 'WA_BOT_FLOW_NOT_FOUND');
  return flow;
}

async function contextFor(
  contactId: string | undefined,
  slots: Record<string, string>
): Promise<BranchContext> {
  const [contact, settings] = await Promise.all([
    contactId
      ? prisma.waContact.findUnique({
          where: { id: contactId },
          select: { tags: true, attributes: true, score: true },
        })
      : Promise.resolve(null),
    prisma.waSettings.findUnique({ where: { id: 'default' }, select: { businessHours: true } }),
  ]);
  return {
    slots,
    tags: contact?.tags ?? [],
    labels: [],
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

/** One turn of the test: start (no state), or the customer's answer to where it waits */
export async function simulateBotFlow(
  flowId: string,
  opts: {
    source?: 'draft' | 'live';
    state?: SimState | null;
    input?: SimInput;
    contactId?: string;
    apiOutcome?: 'ok' | 'fail';
  }
): Promise<{ messages: SimMessage[]; state: SimState }> {
  const flow = await loadFlow(flowId, opts.source ?? 'draft');
  const messages: SimMessage[] = [];
  const say = (text: string, options?: string[]) =>
    text.trim() && messages.push({ from: 'bot', text, ...(options?.length ? { options } : {}) });
  const note = (text: string) => messages.push({ from: 'note', text });
  const find = (key: string | null | undefined) =>
    key ? (flow.steps.find((s) => s.key === key) ?? null) : null;
  const slots: Record<string, string> = { ...(opts.state?.slots ?? {}) };
  let retries = opts.state?.retries ?? 0;

  /** Walk from a step until the flow waits for the customer or ends */
  const walk = async (start: WaBotStep | null): Promise<SimState> => {
    let step = start;
    let guard = 0;
    while (step) {
      if (++guard > MAX_STEPS) {
        note(`Stopped after ${MAX_STEPS} steps in one turn: a loop between steps?`);
        return { stepKey: null, slots, retries: 0 };
      }
      const text = (raw: string | null | undefined) => interpolate(raw ?? '', slots);
      const content = readReplyContent(step.content);
      switch (step.kind) {
        case 'ask':
          say(text(step.prompt));
          return { stepKey: step.key, slots, retries: 0 };
        case 'choice': {
          const choices = stepChoices(step);
          say(
            text(step.prompt),
            choices.map((c) => c.label)
          );
          return { stepKey: step.key, slots, retries: 0 };
        }
        case 'ask_location':
          say(text(step.prompt) || 'Please share your location');
          note('Asks for the location (a one-tap button)');
          return { stepKey: step.key, slots, retries: 0 };
        case 'ask_flow':
          note('Sends a WhatsApp Flow (a form) and waits for it');
          return { stepKey: step.key, slots, retries: 0 };
        case 'set_attribute':
          note(`Sets the contact's ${step.saveAs ?? '?'} to "${text(step.value)}"`);
          step = find(step.nextStepKey);
          continue;
        case 'send_template':
          note('Sends an approved template');
          step = find(step.nextStepKey);
          continue;
        case 'condition': {
          const ctx = await contextFor(opts.contactId, slots);
          const branches = stepBranches(step);
          const to = pickBranch(branches, ctx);
          const index = branches.findIndex((b) => b.next === to);
          note(
            to
              ? `Took branch ${index + 1}${branches[index]?.label ? ` (${branches[index].label})` : ''}`
              : 'No branch matched: the next step'
          );
          step = to ? find(to) : find(step.nextStepKey);
          continue;
        }
        case 'wait':
          note(`Waits ${step.waitMinutes ?? 1} minute(s) — not in a test`);
          step = find(step.nextStepKey);
          continue;
        case 'api_call': {
          const c = readApiConfig(step.apiConfig);
          const ok = (opts.apiOutcome ?? 'ok') === 'ok';
          note(
            `Calls ${c?.method ?? 'GET'} ${c?.url ?? '?'} — not in a test; taken as ${ok ? 'succeeding' : 'failing'}`
          );
          if (ok && c?.map?.length) {
            for (const m of c.map) slots[m.slot] = `‹${m.path}›`;
          }
          step = ok ? find(step.nextStepKey) : (find(step.failStepKey) ?? find(step.nextStepKey));
          continue;
        }
        case 'label':
          note(`${step.action === 'remove' ? 'Removes' : 'Adds'} the label "${text(step.value)}"`);
          step = find(step.nextStepKey);
          continue;
        case 'tag':
          note(`${step.action === 'remove' ? 'Removes' : 'Adds'} the tag "${text(step.value)}"`);
          step = find(step.nextStepKey);
          continue;
        case 'go_to_flow': {
          const target = step.targetFlowId
            ? await prisma.waBotFlow.findUnique({
                where: { id: step.targetFlowId },
                select: { name: true },
              })
            : null;
          note(`Carries on in the flow "${target?.name ?? '?'}" (try that flow on its own)`);
          return { stepKey: null, slots, retries: 0 };
        }
        case 'handoff': {
          const s = summary(content, text(step.prompt));
          say(text(s.text), s.options);
          note('Hands the conversation to a person; the flow ends');
          return { stepKey: null, slots, retries: 0 };
        }
        default: {
          const s = summary(content, text(step.prompt));
          say(text(s.text), s.options);
          if (step.kind === 'end') {
            note('The flow ends');
            return { stepKey: null, slots, retries: 0 };
          }
          step = find(step.nextStepKey);
          continue;
        }
      }
    }
    note('The flow ends (no next step)');
    return { stepKey: null, slots, retries: 0 };
  };

  // Start
  if (!opts.state || !opts.state.stepKey) {
    const first = entryStep(flow);
    if (!first) throw new AppError('This flow has no steps yet.', 409, 'WA_BOT_FLOW_EMPTY');
    return { messages, state: await walk(first) };
  }

  // An answer to the step it waits on
  const step = find(opts.state.stepKey);
  if (!step) {
    note('That step is gone: the session ends');
    return { messages, state: { stepKey: null, slots, retries: 0 } };
  }
  const input = opts.input ?? {};
  const answer = (input.text ?? '').trim();
  const lower = answer.toLowerCase();
  const failed = async (): Promise<{ messages: SimMessage[]; state: SimState }> => {
    retries += 1;
    if (retries >= BOT_MAX_FAILED_ANSWERS) {
      note(`${BOT_MAX_FAILED_ANSWERS} answers in a row it could not use: the session ends`);
      if (flow.cancelMessage) say(interpolate(flow.cancelMessage, slots));
      return { messages, state: { stepKey: null, slots, retries: 0 } };
    }
    say(
      interpolate(step.retryMessage ?? '', slots) ||
        'Sorry, that does not look right — could you try again?'
    );
    return { messages, state: { stepKey: step.key, slots, retries } };
  };

  const choices = step.kind === 'choice' ? stepChoices(step) : [];
  const picked =
    (typeof input.option === 'number' ? choices[input.option] : undefined) ??
    choices.find(
      (c) => c.label.toLowerCase() === lower || (c.value ?? '').toLowerCase() === lower
    ) ??
    (/^(?:[1-9]|10)$/.test(answer) ? choices[Number(answer) - 1] : undefined);

  if (!picked && answer && (flow.menuKeywords ?? []).some((k) => k.toLowerCase() === lower)) {
    note('Back to the main menu');
    return { messages, state: await walk(menuStep(flow)) };
  }
  if (!picked && answer && (flow.escapeKeywords ?? []).some((k) => k.toLowerCase() === lower)) {
    note('An exit word: the session ends');
    if (flow.cancelMessage) say(interpolate(flow.cancelMessage, slots));
    return { messages, state: { stepKey: null, slots, retries: 0 } };
  }

  switch (step.kind) {
    case 'choice': {
      if (!picked) return failed();
      if (step.saveAs) slots[step.saveAs] = picked.value ?? picked.label;
      return { messages, state: await walk(find(picked.next) ?? find(step.nextStepKey)) };
    }
    case 'ask_location': {
      if (!input.location) return failed();
      const key = step.saveAs?.trim();
      if (key) {
        slots[key] = `${input.location.latitude},${input.location.longitude}`;
        if (input.location.name) slots[`${key}.name`] = input.location.name;
        if (input.location.address) slots[`${key}.address`] = input.location.address;
      }
      return { messages, state: await walk(find(step.nextStepKey)) };
    }
    case 'ask_flow': {
      if (!input.form) return failed();
      const key = step.saveAs?.trim();
      if (key) {
        slots[key] = 'submitted';
        for (const [f, v] of Object.entries(input.form)) slots[`${key}.${f}`] = String(v);
      }
      return { messages, state: await walk(find(step.nextStepKey)) };
    }
    case 'wait':
      note('Waiting: what they write now goes to the inbox');
      return { messages, state: { stepKey: step.key, slots, retries } };
    default: {
      if (!validateAnswer(step.validation, answer)) return failed();
      if (step.saveAs) slots[step.saveAs] = answer;
      return { messages, state: await walk(find(step.nextStepKey)) };
    }
  }
}
