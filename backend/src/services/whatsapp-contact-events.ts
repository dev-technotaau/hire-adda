import logger from '../config/logger';

/**
 * Things that happen to a contact, announced once and heard by everything that
 * acts on them: lead scoring (points per event) and automations (when this
 * happens, if that holds, do something). Each place that makes something happen
 * calls `contactEvent` and moves on; it never waits for, or fails because of,
 * what listens.
 */

export const WA_CONTACT_EVENTS = [
  /** The contact sent us a message */
  'message_received',
  /** They placed an order from the catalog */
  'order_placed',
  /** They answered a campaign (within its reply window) */
  'campaign_replied',
  /** They opened a tracked link */
  'link_clicked',
  /** They submitted a WhatsApp Flow (a form) */
  'flow_submitted',
  'tag_added',
  'tag_removed',
  /** A contact field (an attribute) was set or changed */
  'field_changed',
  'lifecycle_changed',
  'opted_out',
  'opted_in',
  /** They rated a conversation */
  'rated',
  /** A conversion was recorded for them */
  'conversion',
  /** Their lead score changed */
  'score_changed',
  /** A conversation with them was resolved */
  'conversation_resolved',
  /** We heard from someone new */
  'contact_created',
] as const;
export type WaContactEventName = (typeof WA_CONTACT_EVENTS)[number];

export interface WaContactEventFacts {
  conversationId?: string | null;
  campaignId?: string | null;
  linkId?: string | null;
  flowId?: string | null;
  tag?: string;
  /** field_changed: the attribute's key, and its value now (null when cleared) */
  key?: string;
  value?: unknown;
  /** lifecycle_changed: the stage now (null when cleared) and before */
  stage?: string | null;
  /** The value before: a previous stage, field value or score */
  from?: unknown;
  /** rated: 1–5; score_changed: the score now */
  score?: number;
  /** message_received: what they wrote (text messages) */
  text?: string;
  /** message_received: the message type (TEXT, IMAGE, …) */
  type?: string;
  /** flow_submitted: the answers */
  answers?: Record<string, unknown>;
  /**
   * How many events deep this is: an automation's action announcing another
   * event (a tag it added) is one deeper, and the chain stops at MAX_DEPTH.
   */
  depth?: number;
}

/** A chain longer than this is a loop between rules, not a business process */
export const MAX_EVENT_DEPTH = 3;

type Listener = (
  name: WaContactEventName,
  contactId: string,
  facts: WaContactEventFacts
) => Promise<void>;

/**
 * The listeners, loaded on first use: they import the send services, which
 * import the contact service, which announces events here.
 */
async function listeners(): Promise<Array<{ label: string; run: Listener }>> {
  const [scoring, automations] = await Promise.all([
    import('./whatsapp-scoring.service'),
    import('./whatsapp-automation.service'),
  ]);
  return [
    { label: 'scoring', run: scoring.applyScoreEvent },
    { label: 'automations', run: automations.onContactEvent },
  ];
}

/** Whether anything acts on this event (bulk paths skip the walk when nothing does) */
export async function hasContactEventListeners(name: WaContactEventName): Promise<boolean> {
  const [scoring, automations] = await Promise.all([
    import('./whatsapp-scoring.service'),
    import('./whatsapp-automation.service'),
  ]);
  if (await scoring.scoresEvent(name)) return true;
  return automations.automatesEvent(name);
}

/* A few at a time: a burst of events (a busy inbound minute) must not become a
   burst of parallel database work. Each entry is a small closure. */
const CONCURRENCY = 4;
let running = 0;
const waiting: Array<() => Promise<void>> = [];

function schedule(task: () => Promise<void>): void {
  waiting.push(task);
  pump();
}

function pump(): void {
  while (running < CONCURRENCY && waiting.length > 0) {
    const task = waiting.shift()!;
    running++;
    void task()
      .catch((e) => logger.warn(`WhatsApp contact event failed: ${(e as Error).message}`))
      .finally(() => {
        running--;
        pump();
      });
  }
}

/** Run every listener for one event, each failure logged and contained. */
async function deliver(
  name: WaContactEventName,
  contactId: string,
  facts: WaContactEventFacts
): Promise<void> {
  for (const l of await listeners()) {
    try {
      await l.run(name, contactId, facts);
    } catch (e) {
      logger.warn(`WhatsApp contact event ${name} (${l.label}) failed: ${(e as Error).message}`);
    }
  }
}

/** Announce an event. Fire-and-forget: never throws, never delays the caller. */
export function contactEvent(
  name: WaContactEventName,
  contactId: string | null | undefined,
  facts: WaContactEventFacts = {}
): void {
  if (!contactId) return;
  if ((facts.depth ?? 0) > MAX_EVENT_DEPTH) {
    logger.warn(`WhatsApp contact event ${name} for ${contactId} dropped: too deep a chain`);
    return;
  }
  schedule(() => deliver(name, contactId, facts));
}

/**
 * The same event for many contacts (a bulk tag): one background task that
 * works through them one at a time, so a selection of fifty thousand is fifty
 * thousand small steps rather than fifty thousand at once. Nothing is done when
 * nothing listens.
 */
export function announceMany(
  name: WaContactEventName,
  contactIds: string[],
  facts: WaContactEventFacts = {}
): void {
  if (contactIds.length === 0) return;
  schedule(async () => {
    if (!(await hasContactEventListeners(name))) return;
    for (const id of contactIds) await deliver(name, id, facts);
  });
}

/** Announce a field change for each key of a patch whose value moved */
export function announceAttributeChanges(
  contactId: string,
  before: Record<string, unknown> | null | undefined,
  patch: Record<string, unknown>,
  depth = 0
): void {
  const prev = before ?? {};
  for (const [key, value] of Object.entries(patch)) {
    const was = prev[key] ?? null;
    const now = value ?? null;
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    if (key === 'lifecycle') {
      contactEvent('lifecycle_changed', contactId, {
        stage: typeof now === 'string' ? now : null,
        from: was,
        depth,
      });
    }
    contactEvent('field_changed', contactId, { key, value: now, from: was, depth });
  }
}

/** Announce tags added and removed between two lists */
export function announceTagChanges(
  contactId: string,
  before: string[],
  after: string[],
  depth = 0
): void {
  const was = new Set(before);
  const now = new Set(after);
  for (const tag of now) if (!was.has(tag)) contactEvent('tag_added', contactId, { tag, depth });
  for (const tag of was) if (!now.has(tag)) contactEvent('tag_removed', contactId, { tag, depth });
}
