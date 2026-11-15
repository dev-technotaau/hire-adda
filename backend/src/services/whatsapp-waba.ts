/**
 * Which WhatsApp Business Account (WABA) a WABA-level call goes to, and with
 * what token.
 *
 * Templates have always been read from META_WHATSAPP_WABA_ID with the env token
 * (whatsapp-template.service), so anything that names a template — template
 * groups, a template's optimisation settings — must use the same account or the
 * ids will not exist there. Everything else follows the number: a caller that
 * names a channel gets that channel's WABA and token.
 */
import { env } from '../config/env';
import { AppError } from '../middleware/error';
import { channelWithToken } from './whatsapp-channel.service';

export interface WabaAccess {
  wabaId: string;
  token: string;
  /** The number the account was resolved through, when one was */
  channelId: string | null;
}

/** The account templates live in (META_WHATSAPP_WABA_ID), else the default number's. */
export async function templateWaba(): Promise<WabaAccess> {
  if (env.META_WHATSAPP_WABA_ID && env.META_WHATSAPP_TOKEN) {
    return { wabaId: env.META_WHATSAPP_WABA_ID, token: env.META_WHATSAPP_TOKEN, channelId: null };
  }
  return wabaAccess();
}

/** A named number's account, or the template account when none is named. */
export async function wabaAccess(channelId?: string): Promise<WabaAccess> {
  if (!channelId && env.META_WHATSAPP_WABA_ID && env.META_WHATSAPP_TOKEN) {
    return { wabaId: env.META_WHATSAPP_WABA_ID, token: env.META_WHATSAPP_TOKEN, channelId: null };
  }
  const { channel, token } = await channelWithToken(channelId);
  if (!channel.wabaId) {
    throw new AppError(
      'This number has no WhatsApp Business Account id yet — sync the number first',
      400,
      'WA_NOT_CONFIGURED'
    );
  }
  return { wabaId: channel.wabaId, token, channelId: channel.id };
}
