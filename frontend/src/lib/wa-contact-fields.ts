import type {
  WaContactField,
  WaFieldType,
  WaScoreEventName,
  WaScoreLimit,
  WaScoreMatch,
} from '@/types/whatsapp';

/**
 * Contact fields and lead scoring, the words for them: field types, the segment
 * operators each type offers, how a stored value reads, and how a scoring rule
 * reads in a list.
 */

export const FIELD_TYPE_OPTIONS: ReadonlyArray<{ value: WaFieldType; label: string }> = [
  { value: 'TEXT', label: 'Text' },
  { value: 'NUMBER', label: 'Number' },
  { value: 'DATE', label: 'Date' },
  { value: 'BOOLEAN', label: 'Yes / no' },
  { value: 'SELECT', label: 'Choice' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'URL', label: 'Web address' },
  { value: 'PHONE', label: 'Phone number' },
];

export const fieldTypeLabel = (type: WaFieldType): string =>
  FIELD_TYPE_OPTIONS.find((o) => o.value === type)?.label ?? type;

/** A key for a label, as the server makes it: "Renewal date" → "renewal_date" */
export function keyFromLabel(label: string): string {
  const k = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'f_$1')
    .slice(0, 40);
  return k || 'field';
}

/** How a stored value reads: Yes/No for a yes/no, 15 Nov 2026 for a date */
export function fieldDisplay(
  field: Pick<WaContactField, 'type'> | null | undefined,
  value: unknown,
): string {
  if (value === null || value === undefined || value === '') return '';
  if (field?.type === 'BOOLEAN') {
    if (value === true || value === 'true') return 'Yes';
    if (value === false || value === 'false') return 'No';
  }
  if (field?.type === 'DATE' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const d = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }
  }
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** Whether a stored value is what its field's type stores (an import may have kept text) */
export function fieldValueFits(field: Pick<WaContactField, 'type' | 'options'>, value: unknown) {
  if (value === null || value === undefined) return true;
  switch (field.type) {
    case 'NUMBER':
      return typeof value === 'number';
    case 'BOOLEAN':
      return typeof value === 'boolean';
    case 'DATE':
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
    case 'SELECT':
      return typeof value === 'string' && field.options.includes(value);
    default:
      return typeof value === 'string';
  }
}

/* ── Segment operators per field type ── */

export type FieldOperator = { value: string; label: string; needsValue: boolean };

const SET: FieldOperator[] = [
  { value: 'exists', label: 'is set', needsValue: false },
  { value: 'notExists', label: 'is not set', needsValue: false },
];

export function fieldOperators(type: WaFieldType): FieldOperator[] {
  switch (type) {
    case 'NUMBER':
      return [
        { value: 'equals', label: '=', needsValue: true },
        { value: 'not', label: '≠', needsValue: true },
        { value: 'gt', label: '>', needsValue: true },
        { value: 'gte', label: '≥', needsValue: true },
        { value: 'lt', label: '<', needsValue: true },
        { value: 'lte', label: '≤', needsValue: true },
        ...SET,
      ];
    case 'DATE':
      return [
        { value: 'equals', label: 'is on', needsValue: true },
        { value: 'before', label: 'is before', needsValue: true },
        { value: 'after', label: 'is after', needsValue: true },
        { value: 'withinLastDays', label: 'in the last (days)', needsValue: true },
        { value: 'withinNextDays', label: 'in the next (days)', needsValue: true },
        ...SET,
      ];
    case 'BOOLEAN':
      return [
        { value: 'isTrue', label: 'is yes', needsValue: false },
        { value: 'isFalse', label: 'is no', needsValue: false },
        ...SET,
      ];
    case 'SELECT':
      return [
        { value: 'in', label: 'is any of', needsValue: true },
        { value: 'notIn', label: 'is none of', needsValue: true },
        ...SET,
      ];
    default:
      return [
        { value: 'equals', label: 'is', needsValue: true },
        { value: 'not', label: 'is not', needsValue: true },
        { value: 'contains', label: 'contains', needsValue: true },
        ...SET,
      ];
  }
}

/** The score's operators in a segment */
export const SCORE_OPERATORS: FieldOperator[] = [
  { value: 'gte', label: 'is at least', needsValue: true },
  { value: 'lte', label: 'is at most', needsValue: true },
  { value: 'gt', label: 'is more than', needsValue: true },
  { value: 'lt', label: 'is less than', needsValue: true },
  { value: 'equals', label: 'is exactly', needsValue: true },
];

/** An operator's words, whatever the field (the saved-segment summaries use it) */
export const OPERATOR_WORDS: Record<string, string> = {
  equals: 'is',
  not: 'is not',
  contains: 'contains',
  exists: 'is set',
  notExists: 'is not set',
  gt: 'is more than',
  gte: 'is at least',
  lt: 'is less than',
  lte: 'is at most',
  before: 'is before',
  after: 'is after',
  withinLastDays: 'is in the last (days)',
  withinNextDays: 'is in the next (days)',
  isTrue: 'is yes',
  isFalse: 'is no',
  in: 'is any of',
  notIn: 'is none of',
};

/* ── Lead scoring ── */

export const SCORE_EVENT_OPTIONS: ReadonlyArray<{ value: WaScoreEventName; label: string }> = [
  { value: 'message_received', label: 'Sends us a message' },
  { value: 'campaign_replied', label: 'Replies to a campaign' },
  { value: 'link_clicked', label: 'Opens a tracked link' },
  { value: 'flow_submitted', label: 'Submits a form (WhatsApp Flow)' },
  { value: 'order_placed', label: 'Places an order' },
  { value: 'conversion', label: 'Converts (a recorded conversion)' },
  { value: 'tag_added', label: 'Gets a tag' },
  { value: 'field_changed', label: 'A contact field is set' },
  { value: 'lifecycle_changed', label: 'Reaches a lifecycle stage' },
  { value: 'rated', label: 'Rates a conversation' },
  { value: 'opted_out', label: 'Opts out' },
];

export const scoreEventLabel = (e: string): string =>
  SCORE_EVENT_OPTIONS.find((o) => o.value === e)?.label ?? e;

export const SCORE_LIMIT_OPTIONS: ReadonlyArray<{ value: WaScoreLimit; label: string }> = [
  { value: 'each', label: 'Every time' },
  { value: 'daily', label: 'At most once a day' },
  { value: 'once', label: 'Only the first time' },
];

/** What a rule's match says, in words (the names of links and forms come from the caller) */
export function describeScoreMatch(
  match: WaScoreMatch | null | undefined,
  names: { link?: string; flow?: string; campaign?: string; field?: string } = {},
): string {
  if (!match) return '';
  const bits: string[] = [];
  if (match.text) bits.push(`containing “${match.text}”`);
  if (match.linkId) bits.push(`link ${names.link ?? 'chosen'}`);
  if (match.flowId) bits.push(`form ${names.flow ?? 'chosen'}`);
  if (match.campaignId) bits.push(`campaign ${names.campaign ?? 'chosen'}`);
  if (match.tag) bits.push(`tag “${match.tag}”`);
  if (match.key) bits.push(`${names.field ?? match.key}${match.value ? ` = ${match.value}` : ''}`);
  if (match.stage) bits.push(`stage ${match.stage}`);
  if (typeof match.maxScore === 'number') bits.push(`${match.maxScore} or less`);
  if (typeof match.minScore === 'number') bits.push(`${match.minScore} or more`);
  return bits.join(', ');
}
