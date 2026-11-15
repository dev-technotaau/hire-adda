/**
 * Welcome message sequences for click-to-WhatsApp ads
 * (`/{WABA_ID}/welcome_message_sequences`).
 *
 * The first thing a person sees after tapping a click-to-WhatsApp ad: a greeting,
 * the text typed into their composer for them, and up to a few suggested
 * questions to tap. A sequence made here is picked in Ads Manager (Message
 * template → Partner app) or set on an ad as
 * `asset_feed_spec.additional_data.partner_app_welcome_message_flow_id`.
 *
 * Meta is the only store. A sequence attached to a running ad cannot be changed
 * or deleted until it is detached in Ads Manager (error 4027012).
 */
import { AppError } from '../middleware/error';
import { graphRequest } from './whatsapp-graph';
import { wabaAccess } from './whatsapp-waba';

/* eslint-disable @typescript-eslint/no-explicit-any -- Meta's response shapes */

export const WELCOME_ICE_BREAKERS_MAX = 4;

const ERRORS: Record<number, string> = {
  4027001: 'Meta refused the sequence: a field is missing or in the wrong format',
  4027005: 'Meta could not create the sequence — check the token can manage this account',
  4027006: 'Meta could not update the sequence — check it still exists',
  4027007: 'Welcome message sequences are not available for this account yet — try later',
  4027010: 'A required field is missing',
  4027012: 'This sequence is attached to an ad. Detach it in Ads Manager first',
  4027017: 'Meta could not find this sequence (deleted, or not visible to this token)',
};

export interface WelcomeSequenceInput {
  name: string;
  text: string;
  autofillMessage?: string | null;
  iceBreakers?: string[];
}

export interface WaWelcomeSequence {
  sequenceId: string;
  name: string;
  text: string;
  autofillMessage: string | null;
  iceBreakers: string[];
  isUsedInAd: boolean;
}

function parseSpec(raw: unknown): any {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }
  return raw && typeof raw === 'object' ? raw : {};
}

function toSequence(row: any): WaWelcomeSequence | null {
  const id = row?.sequence_id ?? row?.id;
  if (!id) return null;
  const spec = parseSpec(row.welcome_message_sequence);
  return {
    sequenceId: String(id),
    name: typeof row.name === 'string' ? row.name : '',
    text: typeof spec?.text === 'string' ? spec.text : '',
    autofillMessage:
      typeof spec?.autofill_message?.content === 'string' ? spec.autofill_message.content : null,
    iceBreakers: Array.isArray(spec?.ice_breakers)
      ? spec.ice_breakers
          .map((b: any) => (typeof b?.title === 'string' ? b.title : ''))
          .filter(Boolean)
      : [],
    isUsedInAd: row.is_used_in_ad === true,
  };
}

/** Meta's documented shape: sent as JSON text, the way its own samples send it */
function specJson(input: WelcomeSequenceInput): string {
  const autofill = input.autofillMessage?.trim();
  const breakers = (input.iceBreakers ?? []).map((t) => t.trim()).filter(Boolean);
  return JSON.stringify({
    text: input.text,
    ...(autofill ? { autofill_message: { content: autofill } } : {}),
    ...(breakers.length ? { ice_breakers: breakers.map((title) => ({ title })) } : {}),
  });
}

function rows(res: any): any[] {
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.data)) return res.data;
  return [];
}

export async function listWelcomeSequences(channelId?: string): Promise<WaWelcomeSequence[]> {
  const { wabaId, token } = await wabaAccess(channelId);
  const res = await graphRequest({
    path: `${wabaId}/welcome_message_sequences`,
    token,
    query: { limit: 100 },
    errors: ERRORS,
  });
  return rows(res)
    .map(toSequence)
    .filter((s): s is WaWelcomeSequence => s !== null);
}

export async function getWelcomeSequence(
  channelId: string | undefined,
  sequenceId: string
): Promise<WaWelcomeSequence> {
  const { wabaId, token } = await wabaAccess(channelId);
  const res = await graphRequest({
    path: `${wabaId}/welcome_message_sequences`,
    token,
    query: { sequence_id: sequenceId },
    errors: ERRORS,
  });
  const found = rows(res)
    .map(toSequence)
    .find((s) => s?.sequenceId === sequenceId);
  if (!found) throw new AppError('Sequence not found', 404, 'WA_WELCOME_SEQUENCE_NOT_FOUND');
  return found;
}

export async function createWelcomeSequence(
  channelId: string | undefined,
  input: WelcomeSequenceInput
): Promise<WaWelcomeSequence> {
  const { wabaId, token } = await wabaAccess(channelId);
  const res = await graphRequest({
    method: 'POST',
    path: `${wabaId}/welcome_message_sequences`,
    token,
    body: { name: input.name, welcome_message_sequence: specJson(input) },
    errors: ERRORS,
    errorCode: 'WA_WELCOME_SEQUENCE_FAILED',
  });
  const sequenceId = String(res?.sequence_id ?? res?.id ?? '');
  if (!sequenceId) {
    throw new AppError('Meta did not return the new sequence', 502, 'WA_WELCOME_SEQUENCE_FAILED');
  }
  return {
    sequenceId,
    name: input.name,
    text: input.text,
    autofillMessage: input.autofillMessage?.trim() || null,
    iceBreakers: (input.iceBreakers ?? []).map((t) => t.trim()).filter(Boolean),
    isUsedInAd: false,
  };
}

export async function updateWelcomeSequence(
  channelId: string | undefined,
  sequenceId: string,
  input: WelcomeSequenceInput
): Promise<WaWelcomeSequence> {
  const { wabaId, token } = await wabaAccess(channelId);
  await graphRequest({
    method: 'POST',
    path: `${wabaId}/welcome_message_sequences`,
    token,
    body: {
      sequence_id: sequenceId,
      name: input.name,
      welcome_message_sequence: specJson(input),
    },
    errors: ERRORS,
    errorCode: 'WA_WELCOME_SEQUENCE_FAILED',
  });
  return {
    sequenceId,
    name: input.name,
    text: input.text,
    autofillMessage: input.autofillMessage?.trim() || null,
    iceBreakers: (input.iceBreakers ?? []).map((t) => t.trim()).filter(Boolean),
    isUsedInAd: false,
  };
}

export async function deleteWelcomeSequence(
  channelId: string | undefined,
  sequenceId: string
): Promise<void> {
  const { wabaId, token } = await wabaAccess(channelId);
  await graphRequest({
    method: 'DELETE',
    path: `${wabaId}/welcome_message_sequences`,
    token,
    query: { sequence_id: sequenceId },
    errors: ERRORS,
    errorCode: 'WA_WELCOME_SEQUENCE_FAILED',
  });
}
