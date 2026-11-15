/**
 * QR codes and short chat links (`/{phone_number_id}/message_qrdls`).
 *
 * Each code is a `https://wa.me/message/<code>` link that opens a chat with the
 * number and types a prefilled message for the customer. The text lives at
 * Meta, so a printed code can be re-worded or switched off later without
 * reprinting, and the link does not expose the phone number.
 *
 * Meta is the only store: listing reads Meta, so a code made in WhatsApp
 * Manager shows up here too. The QR image is drawn here from the link rather
 * than fetched from Meta's `qr_image_url`, whose lifetime Meta does not state.
 */
import QRCode from 'qrcode';
import { AppError } from '../middleware/error';
import { channelWithToken } from './whatsapp-channel.service';
import { graphRequest } from './whatsapp-graph';

/* eslint-disable @typescript-eslint/no-explicit-any -- Meta's response shapes */

export const QR_PREFILLED_MAX = 140;
export const QR_CODES_PER_NUMBER = 2000;

export interface WaQrCode {
  code: string;
  prefilledMessage: string;
  deepLinkUrl: string;
}

function toQr(row: any): WaQrCode | null {
  const code = typeof row?.code === 'string' ? row.code : '';
  if (!code) return null;
  return {
    code,
    prefilledMessage: typeof row.prefilled_message === 'string' ? row.prefilled_message : '',
    deepLinkUrl:
      typeof row.deep_link_url === 'string' && row.deep_link_url
        ? row.deep_link_url
        : `https://wa.me/message/${code}`,
  };
}

const ERRORS: Record<number, string> = {
  100: 'Meta refused the request — check the message (up to 140 characters)',
};

/** Every code on the number. Meta pages the list; this walks every page. */
export async function listQrCodes(channelId?: string): Promise<WaQrCode[]> {
  const { channel, token } = await channelWithToken(channelId);
  const out: WaQrCode[] = [];
  let after: string | undefined;
  // 2,000 codes at most per number, 100 a page
  for (let page = 0; page < 25; page += 1) {
    const res = await graphRequest({
      path: `${channel.phoneNumberId}/message_qrdls`,
      token,
      query: { limit: 100, ...(after ? { after } : {}) },
    });
    for (const row of Array.isArray(res?.data) ? res.data : []) {
      const qr = toQr(row);
      if (qr) out.push(qr);
    }
    after = res?.paging?.cursors?.after;
    if (!after || !res?.paging?.next) break;
  }
  return out;
}

export async function getQrCode(channelId: string | undefined, code: string): Promise<WaQrCode> {
  const { channel, token } = await channelWithToken(channelId);
  const res = await graphRequest({
    path: `${channel.phoneNumberId}/message_qrdls/${encodeURIComponent(code)}`,
    token,
  });
  // Meta's example wraps one code in a one-item `data` array; accept either
  const qr = toQr(Array.isArray(res?.data) ? res.data[0] : res);
  if (!qr) throw new AppError('QR code not found', 404, 'WA_QR_NOT_FOUND');
  return qr;
}

export async function createQrCode(
  channelId: string | undefined,
  prefilledMessage: string
): Promise<WaQrCode> {
  const { channel, token } = await channelWithToken(channelId);
  const res = await graphRequest({
    method: 'POST',
    path: `${channel.phoneNumberId}/message_qrdls`,
    token,
    body: { prefilled_message: prefilledMessage },
    errors: ERRORS,
    errorCode: 'WA_QR_CREATE_FAILED',
  });
  const qr = toQr(res);
  if (!qr) throw new AppError('Meta did not return a code', 502, 'WA_QR_CREATE_FAILED');
  return qr;
}

export async function updateQrCode(
  channelId: string | undefined,
  code: string,
  prefilledMessage: string
): Promise<WaQrCode> {
  const { channel, token } = await channelWithToken(channelId);
  const res = await graphRequest({
    method: 'POST',
    path: `${channel.phoneNumberId}/message_qrdls`,
    token,
    body: { code, prefilled_message: prefilledMessage },
    errors: ERRORS,
    errorCode: 'WA_QR_UPDATE_FAILED',
  });
  return toQr(res) ?? { code, prefilledMessage, deepLinkUrl: `https://wa.me/message/${code}` };
}

export async function deleteQrCode(channelId: string | undefined, code: string): Promise<void> {
  const { channel, token } = await channelWithToken(channelId);
  await graphRequest({
    method: 'DELETE',
    path: `${channel.phoneNumberId}/message_qrdls/${encodeURIComponent(code)}`,
    token,
    errorCode: 'WA_QR_DELETE_FAILED',
  });
}

/**
 * The QR image for a link. Only Meta's own wa.me links are drawn, so this cannot
 * be used to make a QR code for an arbitrary address.
 */
export async function renderQrImage(
  link: string,
  format: 'png' | 'svg',
  size: number
): Promise<{ body: Buffer | string; contentType: string }> {
  // 1,000 characters is well inside what a level-H code holds (about 1,270)
  if (link.length > 1000 || !/^https:\/\/wa\.me\/[\w\-./?=&%+!~*'()]+$/.test(link)) {
    throw new AppError('Only wa.me links can be drawn', 400, 'WA_QR_LINK_INVALID');
  }
  const width = Math.min(Math.max(Math.trunc(size) || 512, 128), 2048);
  // H: a printed code survives a logo sticker or wear
  const opts = { errorCorrectionLevel: 'H' as const, margin: 2, width };
  if (format === 'svg') {
    return {
      body: await QRCode.toString(link, { ...opts, type: 'svg' }),
      contentType: 'image/svg+xml',
    };
  }
  return { body: await QRCode.toBuffer(link, { ...opts, type: 'png' }), contentType: 'image/png' };
}

/**
 * A plain wa.me link with the message in the URL: no Meta call and no limit,
 * but the number is visible and the text cannot be changed after printing.
 */
export function plainChatLink(displayPhone: string, text?: string): string {
  const digits = displayPhone.replace(/\D/g, '');
  const q = text?.trim() ? `?text=${encodeURIComponent(text.trim())}` : '';
  return `https://wa.me/${digits}${q}`;
}
