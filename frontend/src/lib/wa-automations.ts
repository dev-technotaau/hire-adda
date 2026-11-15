import type { WaAutomation, WaAutomationAction, WaAutomationActionType } from '@/types/whatsapp';

/**
 * Automations, in words: the triggers (grouped the way people think of them),
 * the steps, and how one reads in a list.
 */

export const TRIGGER_GROUPS: ReadonlyArray<{
  label: string;
  options: ReadonlyArray<{ value: string; label: string }>;
}> = [
  {
    label: 'Something they do',
    options: [
      { value: 'message_received', label: 'Sends us a message' },
      { value: 'contact_created', label: 'Writes to us for the first time' },
      { value: 'flow_submitted', label: 'Submits a form (WhatsApp Flow)' },
      { value: 'link_clicked', label: 'Opens a tracked link' },
      { value: 'campaign_replied', label: 'Replies to a campaign' },
      { value: 'order_placed', label: 'Places an order' },
      { value: 'rated', label: 'Rates a conversation' },
      { value: 'opted_out', label: 'Opts out' },
      { value: 'opted_in', label: 'Opts in' },
    ],
  },
  {
    label: 'Something that changes',
    options: [
      { value: 'tag_added', label: 'A tag is added' },
      { value: 'tag_removed', label: 'A tag is removed' },
      { value: 'field_changed', label: 'A contact field is set' },
      { value: 'lifecycle_changed', label: 'The lifecycle stage changes' },
      { value: 'score_changed', label: 'The lead score reaches a mark' },
      { value: 'conversion', label: 'A conversion is recorded' },
      { value: 'conversation_resolved', label: 'A conversation is resolved' },
    ],
  },
  {
    label: 'Time',
    options: [
      { value: 'no_reply', label: 'No reply to our message for a while' },
      { value: 'quiet', label: 'Has not written for days' },
      { value: 'field_date', label: 'A date field is coming up (or passed)' },
    ],
  },
];

export const TRIGGER_OPTIONS = TRIGGER_GROUPS.flatMap((g) => g.options);

export const triggerLabel = (t: string): string =>
  TRIGGER_OPTIONS.find((o) => o.value === t)?.label ?? t;

export const ACTION_OPTIONS: ReadonlyArray<{ value: WaAutomationActionType; label: string }> = [
  { value: 'send_message', label: 'Send a message' },
  { value: 'add_tag', label: 'Add a tag' },
  { value: 'remove_tag', label: 'Remove a tag' },
  { value: 'set_field', label: 'Set a contact field' },
  { value: 'set_stage', label: 'Set the lifecycle stage' },
  { value: 'add_score', label: 'Add or take lead points' },
  { value: 'add_label', label: 'Label the conversation' },
  { value: 'remove_label', label: 'Remove a conversation label' },
  { value: 'assign', label: 'Assign the conversation' },
  { value: 'start_bot', label: 'Start a bot flow' },
  { value: 'enroll_sequence', label: 'Put them on a drip' },
  { value: 'notify', label: 'Tell someone' },
  { value: 'webhook', label: 'Call a webhook' },
  { value: 'resolve', label: 'Resolve the conversation' },
  { value: 'wait', label: 'Wait' },
];

export const actionLabel = (t: string): string =>
  ACTION_OPTIONS.find((o) => o.value === t)?.label ?? t;

/** "2 hours", "3 days", "45 minutes" */
export function minutesLabel(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440} day${minutes === 1440 ? '' : 's'}`;
  if (minutes % 60 === 0) return `${minutes / 60} hour${minutes === 60 ? '' : 's'}`;
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/** One step in a few words, for the list */
export function describeAction(a: WaAutomationAction): string {
  switch (a.type) {
    case 'add_tag':
      return `tag “${a.tag}”`;
    case 'remove_tag':
      return `untag “${a.tag}”`;
    case 'set_field':
      return `${a.key} = ${a.value || '(cleared)'}`;
    case 'set_stage':
      return `stage ${a.stage}`;
    case 'add_score':
      return `${(a.points ?? 0) > 0 ? '+' : ''}${a.points} points`;
    case 'add_label':
      return `label “${a.label}”`;
    case 'remove_label':
      return `unlabel “${a.label}”`;
    case 'wait':
      return `wait ${minutesLabel(a.minutes ?? 1)}`;
    default:
      return actionLabel(a.type).toLowerCase();
  }
}

/** The trigger with what it is set to, in a line */
export function describeTrigger(a: Pick<WaAutomation, 'trigger' | 'triggerConfig'>): string {
  const c = (a.triggerConfig ?? {}) as Record<string, unknown>;
  const base = triggerLabel(a.trigger);
  if (a.trigger === 'no_reply' && typeof c.minutes === 'number') {
    return `No reply to our message for ${minutesLabel(c.minutes)}`;
  }
  if (a.trigger === 'quiet' && typeof c.days === 'number') {
    return `Has not written for ${c.days} day${c.days === 1 ? '' : 's'}`;
  }
  if (a.trigger === 'field_date' && typeof c.key === 'string') {
    const d = Number(c.days) || 0;
    const when =
      d === 0
        ? 'on'
        : d > 0
          ? `${d} day${d === 1 ? '' : 's'} before`
          : `${-d} day${d === -1 ? '' : 's'} after`;
    return `${when} the date in ${c.key}`;
  }
  if (a.trigger === 'score_changed' && typeof c.reaches === 'number') {
    return `The lead score reaches ${c.reaches}`;
  }
  const bits: string[] = [];
  if (c.text) bits.push(`containing “${String(c.text)}”`);
  if (c.tag) bits.push(`“${String(c.tag)}”`);
  if (c.key) bits.push(`${String(c.key)}${c.value ? ` = ${String(c.value)}` : ''}`);
  if (c.stage) bits.push(String(c.stage));
  if (typeof c.maxScore === 'number') bits.push(`${c.maxScore} or less`);
  if (typeof c.minScore === 'number') bits.push(`${c.minScore} or more`);
  if (c.linkId || c.flowId || c.campaignId) bits.push('a chosen one');
  return bits.length ? `${base} (${bits.join(', ')})` : base;
}
