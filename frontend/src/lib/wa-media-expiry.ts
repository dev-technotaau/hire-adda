/**
 * How long WhatsApp keeps media, and what a bubble says once it has gone.
 *
 * Meta deletes uploaded and received media about 30 days after the upload. The
 * backend keeps its own copy of what it can (a customer's photos and files, an
 * inbox attachment, a template's header and card media), and the media proxy
 * serves that copy first. A message with no copy of ours that is older than
 * this cannot be fetched from anywhere, so a failed load is final: saying
 * "Couldn't load image" made it look like a network blip worth retrying.
 */
export const WA_MEDIA_KEPT_DAYS = 30;

export const WA_MEDIA_GONE_TEXT = `No longer available (WhatsApp keeps media for ${WA_MEDIA_KEPT_DAYS} days)`;

/**
 * Whether `iso` (a message's time) is past the window WhatsApp keeps media for.
 *
 * Reads the clock, so call it from an event handler (a failed load), never from
 * render code: React wants a render to give the same answer every time.
 */
export function pastWhatsappMediaWindow(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const at = Date.parse(iso);
  return Number.isFinite(at) && Date.now() - at > WA_MEDIA_KEPT_DAYS * 86_400_000;
}
