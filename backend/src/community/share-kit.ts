import { createHash } from 'crypto';
import QRCode from 'qrcode';
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { readContent } from './content';
import { communityPostUrl } from './fresh';
import { publicPost, viewContext, VIEW_COLUMNS } from './public-view';
import { getSettings } from './settings';
import { makeShareImages, type ShareImages } from './share-images';
import { whatsappText } from './share-text';
import { notFound } from './store';
import { maskContent } from './texts';

/**
 * What staff need to share a live post (docs/community-feed/PLAN.md 6.2):
 * its link, a message for WhatsApp, two pictures and a QR code. None of them
 * has contact details, whatever Settings says. The message and the QR code
 * have their own links, so staff can see how many people each one brings.
 */
export interface ShareKit {
  url: string;
  text: string;
  /** Null: they couldn't be made this time */
  pictures: ShareImages | null;
  /** A PNG, as a data: address */
  qr: string;
}

const CODE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/**
 * A post's link for one of them. Its code never changes, so a message sent
 * weeks ago still counts. If it can't be saved, the plain link still works.
 */
async function kitLink(
  postId: string,
  url: string,
  channel: 'WHATSAPP_TEXT' | 'QR'
): Promise<string> {
  const code = [...createHash('sha256').update(`${channel}:${postId}`).digest().subarray(0, 10)]
    .map((byte) => CODE[byte % CODE.length])
    .join('');
  try {
    await prisma.communityShare.upsert({
      where: { code },
      create: { postId, code, channel, byStaff: true },
      update: {},
    });
    return `${url}?ref=${code}`;
  } catch (err) {
    logger.warn('Community feed: a share kit link was not saved', {
      postId,
      channel,
      err: err instanceof Error ? err.message : err,
    });
    return url;
  }
}

export async function shareKit(postId: string): Promise<ShareKit> {
  const row = await prisma.communityPost.findUnique({
    where: { id: postId },
    select: { ...VIEW_COLUMNS, status: true },
  });
  if (!row) throw notFound();
  if (row.status !== 'PUBLISHED' || !row.slug) {
    throw new AppError(
      'Only a live post can be shared. Publish it first.',
      409,
      'COMMUNITY_NOT_LIVE'
    );
  }
  const url = communityPostUrl(row.slug);
  const ctx = await viewContext([row], await getSettings());
  const post = publicPost(maskContent(readContent(row.content)), row, ctx);
  const [textUrl, qrUrl] = await Promise.all([
    kitLink(postId, url, 'WHATSAPP_TEXT'),
    kitLink(postId, url, 'QR'),
  ]);
  const [pictures, qr] = await Promise.all([
    makeShareImages(postId, { always: true }).catch((err: unknown) => {
      logger.warn('Community feed: a post’s share pictures were not made', {
        postId,
        err: err instanceof Error ? err.message : err,
      });
      return null;
    }),
    QRCode.toDataURL(qrUrl, { width: 900, margin: 3, errorCorrectionLevel: 'M' }),
  ]);
  return { url, text: whatsappText(post, textUrl), pictures, qr };
}
