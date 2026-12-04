import { showToast } from '@/components/ui/Toast';
import {
  canUseShareSheet,
  channelHref,
  copyText,
  newShareCode,
  SHARE_REF_PARAM,
} from '@/lib/job-share';
import { communityApi } from './api';
import { factsLine, postPath } from './format';
import { countShare } from './live';
import type { CommunityPost, ShareChannel } from './types';
import { rememberShared, sharedHere } from './visitor';

/**
 * Sharing a community post (docs/community-feed/PLAN.md 5.6), the same ways
 * as a job (lib/job-share.ts). Each link has its own code, so shares and
 * the visits they bring are counted. Nothing says who shared it.
 */

/** A post's public address. Null: it hasn't been published yet. */
export const postUrl = (post: Pick<CommunityPost, 'slug'>): string | null =>
  post.slug ? new URL(postPath(post.slug), window.location.origin).toString() : null;

const cut = (text: string, most: number): string =>
  text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text;

/** "Field Sales Executive in Indore at ABC · ₹18,000 a month · Freshers can apply" */
export function shareText(post: CommunityPost): string {
  // The title already names its place
  const facts = factsLine(post, 2);
  return cut(facts ? `${post.title} · ${facts}` : post.title, 220);
}

/**
 * Share a post one way: a new code, its link, then the way itself. It has to
 * start inside the tap: the share sheet and the clipboard need it. Says
 * whether it was shared.
 */
export function sharePostVia(channel: ShareChannel, post: CommunityPost): Promise<boolean> {
  const address = postUrl(post);
  if (!address) return Promise.resolve(false);
  const code = newShareCode();
  const url = `${address}?${SHARE_REF_PARAM}=${code}`;
  const text = shareText(post);

  const count = (as: ShareChannel = channel) => {
    rememberShared(code);
    communityApi.share(post.id, { code, channel: as }).then(
      ({ recorded }) => recorded && countShare(post.id),
      // It was still shared
      () => undefined,
    );
  };
  const copy = () =>
    copyText(url).then((ok) => {
      if (ok) {
        count('COPY_LINK');
        showToast.success('Link copied', 'Paste it anywhere to share this post.');
      } else showToast.error('Couldn’t copy the link', url);
      return ok;
    });

  if (channel === 'COPY_LINK') return copy();
  if (channel === 'NATIVE') {
    if (!canUseShareSheet()) return copy();
    return navigator.share({ title: post.title, text, url }).then(
      () => {
        count();
        return true;
      },
      // Closing it without choosing anything isn't a share
      (err: unknown) => ((err as { name?: string })?.name === 'AbortError' ? false : copy()),
    );
  }
  if (channel === 'EMAIL') {
    window.location.href = `mailto:?subject=${encodeURIComponent(
      cut(post.title, 120),
    )}&body=${encodeURIComponent(`I saw this on the Hire Adda Community Feed:\n\n${text}\n${url}`)}`;
  } else {
    window.open(channelHref(channel, url, text), '_blank', 'noopener,noreferrer');
  }
  count();
  return Promise.resolve(true);
}

/** Copy a post's plain link, without a code. */
export async function copyPostLink(post: CommunityPost): Promise<void> {
  const url = postUrl(post);
  if (!url) return;
  if (await copyText(url)) showToast.success('Link copied');
  else showToast.error('Couldn’t copy the link', url);
}

const CODE = /^[A-Za-z0-9]{10}$/;
const counted = new Set<string>();

/**
 * On a page opened from a shared link: count it once, and take the code out
 * of the address. So a reload isn't another visit, and a copied address
 * isn't someone else's link.
 */
export function countSharedVisit(): void {
  const url = new URL(window.location.href);
  const code = url.searchParams.get(SHARE_REF_PARAM);
  if (!code) return;
  url.searchParams.delete(SHARE_REF_PARAM);
  // Null, not the current state: Next.js skips changes that carry its own
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  if (!CODE.test(code) || counted.has(code) || sharedHere(code)) return;
  counted.add(code);
  communityApi.opened(code).catch(() => undefined);
}
