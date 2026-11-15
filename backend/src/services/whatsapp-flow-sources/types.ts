/**
 * Dynamic WhatsApp Flows: forms whose screens Hire Adda fills in live.
 *
 * A static Flow shows only what its JSON says; nothing calls Hire Adda until the
 * customer submits. A dynamic one asks the encrypted data-exchange endpoint
 * (POST /api/v1/webhooks/flows-data, whatsapp-flow-data.service.ts) what to show
 * between screens: the live jobs in a city, a candidate's applications, the plans
 * that fit a hiring need.
 *
 * Each built-in form is a "data source" owning both halves of itself, the Flow
 * JSON uploaded to Meta (`*.design.ts`) and the code answering its screens, so the
 * screen ids and data fields the endpoint returns can never drift from the ones
 * the design declares. A WaFlow row names its source in `dataSource`.
 */

export const FLOW_DATA_SOURCE_KEYS = [
  'job_finder',
  'application_status',
  'hiring_enquiry',
] as const;
export type FlowDataSourceKey = (typeof FLOW_DATA_SOURCE_KEYS)[number];

export function isFlowDataSourceKey(value: unknown): value is FlowDataSourceKey {
  return typeof value === 'string' && (FLOW_DATA_SOURCE_KEYS as readonly string[]).includes(value);
}

/** Who and what a data-exchange request is about, from its signed flow token. */
export interface FlowSourceContext {
  /** The local WaFlow row the token names */
  flow: { id: string; metaId: string; name: string };
  conversationId: string;
  contactId: string;
  /**
   * The contact's WhatsApp number, E.164. Null for a customer Meta identifies by
   * user ID alone (a WhatsApp username, number withheld): no account can be
   * matched to them, and anything that needs a number has to ask for one.
   */
  phone: string | null;
  /** The token as received: echoed back when the endpoint closes the form itself */
  flowToken: string;
}

/** The same, for a finished form's answers (no token round trip left to make). */
export type FlowCompletionContext = Omit<FlowSourceContext, 'flowToken'>;

/** The endpoint's answer: the screen to show next, and that screen's data. */
export interface FlowScreenReply {
  screen: string;
  data: Record<string, unknown>;
}

/** An option in a Dropdown or RadioButtonsGroup (`data-source` items). */
export interface FlowOption {
  id: string;
  title: string;
  description?: string;
}

/**
 * How one of a form's submitted answers reads on the Flows submissions page,
 * where the design alone can't say: the answer is an id, or a fixed code.
 */
export interface FlowAnswerFieldSpec {
  label?: string;
  /** A fixed answer → its wording */
  values?: Record<string, string>;
  /** The answer is the id of one of these, shown by its name */
  lookup?: 'job' | 'application' | 'plan';
}

export interface FlowDataSource {
  key: FlowDataSourceKey;
  /** As the Flows page names it */
  label: string;
  /** One line for the Flows page: what the form does */
  description: string;
  /** A new flow made from it is called this unless the admin types a name */
  defaultName: string;
  /** Meta's flow categories */
  categories: string[];
  /** Answers the design can't put into words (ids, codes), by submitted key */
  answerFields?: Record<string, FlowAnswerFieldSpec>;
  /** The design uploaded to Meta */
  flowJson(): Record<string, unknown>;
  /** The customer opened the form (INIT, or BACK from a refreshing screen) */
  init(ctx: FlowSourceContext): Promise<FlowScreenReply>;
  /** A screen was submitted (data_exchange) */
  exchange(
    ctx: FlowSourceContext,
    screen: string,
    data: Record<string, unknown>
  ): Promise<FlowScreenReply>;
  /**
   * The customer finished the form and WhatsApp delivered the answers (the
   * nfm_reply message). Runs once per submission: the response row is unique
   * per message, so a re-delivered webhook never reaches it twice.
   */
  complete?(ctx: FlowCompletionContext, answers: Record<string, unknown>): Promise<void>;
}

/**
 * The flow token is missing, not ours, tampered with, too old, or names a flow or
 * conversation that no longer exists. The endpoint answers HTTP 427, which is what
 * Meta documents for "Flow token is no longer valid": the customer sees a generic
 * error and the form's button is disabled, so they ask for a fresh one.
 */
export class FlowTokenInvalidError extends Error {
  constructor(reason: string) {
    super(`WhatsApp Flow token rejected: ${reason}`);
    this.name = 'FlowTokenInvalidError';
  }
}

/**
 * Close the form from the endpoint. WhatsApp ends the flow and delivers `params`
 * to the messages webhook like any completion; `flow_token` is required in them.
 */
export function closeForm(
  ctx: FlowSourceContext,
  params: Record<string, string> = {}
): FlowScreenReply {
  return {
    screen: 'SUCCESS',
    data: { extension_message_response: { params: { flow_token: ctx.flowToken, ...params } } },
  };
}

/** A string field of a submitted screen, trimmed; '' when absent or not a string. */
export function field(data: Record<string, unknown>, name: string): string {
  const value = data[name];
  return typeof value === 'string' ? value.trim() : '';
}
