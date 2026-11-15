import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import type { FlowAnswerOverride } from '../whatsapp-flow-answers';
import { resolveAnswerOverrides } from './answer-fields';
import { applicationStatus } from './application-status';
import { hiringEnquiry } from './hiring-enquiry';
import { jobFinder } from './job-finder';
import { readFlowToken } from './token';
import { builderExchange, builderInit, isBuilderEndpointDesign } from './builder-endpoint';
import {
  FLOW_DATA_SOURCE_KEYS,
  FlowTokenInvalidError,
  isFlowDataSourceKey,
  type FlowDataSource,
  type FlowDataSourceKey,
  type FlowScreenReply,
  type FlowSourceContext,
} from './types';

/**
 * The built-in dynamic forms, and the two ways in to them: the data-exchange
 * endpoint (answerFlowExchange) and a finished form's answers
 * (completeDynamicFlow, from recordFlowResponse).
 */

export const FLOW_DATA_SOURCES: Record<FlowDataSourceKey, FlowDataSource> = {
  job_finder: jobFinder,
  application_status: applicationStatus,
  hiring_enquiry: hiringEnquiry,
};

export function dataSourceFor(key: string | null | undefined): FlowDataSource | null {
  return isFlowDataSourceKey(key) ? FLOW_DATA_SOURCES[key] : null;
}

/** The forms the Flows page offers to create, in a fixed order. */
export function flowDataSourceList() {
  return FLOW_DATA_SOURCE_KEYS.map((key) => {
    const s = FLOW_DATA_SOURCES[key];
    return {
      key: s.key,
      label: s.label,
      description: s.description,
      defaultName: s.defaultName,
      categories: s.categories,
    };
  });
}

/**
 * How a page of submissions' answers read, for the ones a ready-made form sent:
 * ids as names, fixed codes as words. Empty for every other submission.
 */
export function answerOverridesForResponses(
  rows: Array<{ dataSource?: string | null; answers: unknown }>
): Promise<Array<Record<string, FlowAnswerOverride>>> {
  return resolveAnswerOverrides(
    rows.map((row) => ({ spec: dataSourceFor(row.dataSource)?.answerFields, answers: row.answers }))
  );
}

/** A decrypted data-exchange request (whatsapp-flow-data.service FlowRequest). */
export interface FlowExchangeRequest {
  action: string;
  screen?: string;
  data?: Record<string, unknown>;
  flow_token?: string;
}

/**
 * Who is asking, from the token alone: the request carries nothing else we can
 * trust. Every miss is a FlowTokenInvalidError, which the route answers with
 * 427 so the customer is told the form expired instead of seeing a broken screen.
 */
async function contextFor(
  token: unknown
): Promise<{ ctx: FlowSourceContext; source: FlowDataSource }> {
  const claims = readFlowToken(token);
  if (!claims) throw new FlowTokenInvalidError('not ours, altered, or expired');
  const [flow, conversation] = await Promise.all([
    prisma.waFlow.findUnique({
      where: { id: claims.flowId },
      select: { id: true, metaId: true, name: true, dataSource: true },
    }),
    prisma.waConversation.findUnique({
      where: { id: claims.conversationId },
      select: { id: true, contactId: true, contact: { select: { phone: true, isBlocked: true } } },
    }),
  ]);
  if (!flow) throw new FlowTokenInvalidError(`flow ${claims.flowId} no longer exists`);
  const source = dataSourceFor(flow.dataSource);
  if (!source) throw new FlowTokenInvalidError(`flow ${flow.id} is not a ready-made form`);
  if (!conversation) {
    throw new FlowTokenInvalidError(`conversation ${claims.conversationId} no longer exists`);
  }
  // A blocked contact gets no answers from us, in a form or anywhere else
  if (conversation.contact.isBlocked) throw new FlowTokenInvalidError('contact is blocked');
  return {
    ctx: {
      flow: { id: flow.id, metaId: flow.metaId, name: flow.name },
      conversationId: conversation.id,
      contactId: conversation.contactId,
      phone: conversation.contact.phone,
      flowToken: token as string,
    },
    source,
  };
}

/**
 * The design of a builder form the token names, when the flow is one (not a
 * ready-made form) and its conversation can still be answered; null otherwise.
 */
async function builderDesignFor(token: unknown): Promise<Record<string, unknown> | null> {
  const claims = readFlowToken(token);
  if (!claims) return null;
  const flow = await prisma.waFlow.findUnique({
    where: { id: claims.flowId },
    select: { dataSource: true, flowJson: true },
  });
  if (!flow || flow.dataSource || !isBuilderEndpointDesign(flow.flowJson)) return null;
  const conversation = await prisma.waConversation.findUnique({
    where: { id: claims.conversationId },
    select: { contact: { select: { isBlocked: true } } },
  });
  if (!conversation) throw new FlowTokenInvalidError('conversation no longer exists');
  if (conversation.contact.isBlocked) throw new FlowTokenInvalidError('contact is blocked');
  return flow.flowJson as Record<string, unknown>;
}

/**
 * Answer one INIT / BACK / data_exchange request with the next screen.
 *
 * BACK only arrives for a screen marked `refresh_on_back`, which none of the
 * built-in designs is; should a hand-edited design send one, the form starts
 * over rather than guessing which screen the customer is on.
 */
export async function answerFlowExchange(request: FlowExchangeRequest): Promise<FlowScreenReply> {
  // A form built on the Flows page that reads choice lists from us
  const builder = await builderDesignFor(request.flow_token);
  if (builder) {
    const data =
      request.data && typeof request.data === 'object' && !Array.isArray(request.data)
        ? request.data
        : {};
    return request.action === 'data_exchange'
      ? builderExchange(builder, String(request.screen ?? ''), data)
      : builderInit(builder);
  }
  const { ctx, source } = await contextFor(request.flow_token);
  const data =
    request.data && typeof request.data === 'object' && !Array.isArray(request.data)
      ? request.data
      : {};
  if (request.action === 'data_exchange') {
    return source.exchange(ctx, String(request.screen ?? ''), data);
  }
  if (request.action !== 'INIT' && request.action !== 'BACK') {
    logger.warn(`WhatsApp Flow: unknown action "${request.action}" on flow ${ctx.flow.id}`);
  }
  return source.init(ctx);
}

/**
 * A finished dynamic form: hand its answers to the form's completion step. Runs
 * once per submission (recordFlowResponse calls it only after the response row,
 * unique per message, was written). The token must name this flow AND the
 * conversation the answers arrived in, so a token can never act for another
 * chat. Errors are logged, never thrown: message ingestion must not fail on it.
 */
export async function completeDynamicFlow(input: {
  flowId: string;
  conversationId: string;
  contactId: string;
  flowToken: string | null | undefined;
  answers: Record<string, unknown>;
}): Promise<void> {
  const claims = readFlowToken(input.flowToken, { ignoreAge: true });
  if (!claims || claims.flowId !== input.flowId) return;
  if (claims.conversationId !== input.conversationId) {
    logger.warn(
      `WhatsApp Flow ${input.flowId}: answers arrived in conversation ${input.conversationId}, ` +
        `but the form was sent to ${claims.conversationId}; completion skipped`
    );
    return;
  }
  try {
    const flow = await prisma.waFlow.findUnique({
      where: { id: input.flowId },
      select: { id: true, metaId: true, name: true, dataSource: true },
    });
    const source = dataSourceFor(flow?.dataSource);
    if (!flow || !source?.complete) return;
    const contact = await prisma.waContact.findUnique({
      where: { id: input.contactId },
      select: { phone: true },
    });
    if (!contact) return;
    await source.complete(
      {
        flow: { id: flow.id, metaId: flow.metaId, name: flow.name },
        conversationId: input.conversationId,
        contactId: input.contactId,
        phone: contact.phone,
      },
      input.answers
    );
  } catch (err) {
    logger.error(
      `WhatsApp Flow ${input.flowId}: completion step failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

export { FlowTokenInvalidError };
