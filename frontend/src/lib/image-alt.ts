/**
 * Alt text for the pictures employers, vendors and staff upload (4 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One rule for each kind of picture, so every page describes it the same way.
 * Before this, each page wrote its own: "{name}", "{name} logo", "{name}
 * cover", "{name} office" or nothing, and community photos usually had none.
 *
 *   The main picture of a page   "{name} logo": the logo at the top of a
 *                                company, job or vendor page.
 *   The same logo again          alt="" where it sits beside the name (cards,
 *                                lists, "About the company"): the name is
 *                                right there, and a screen reader would say
 *                                it twice. These pages write "" themselves.
 *   A cover                      "{name} cover photo"; "" for the pattern
 *                                drawn for a company that has none
 *                                (`coverDrawn`).
 *   An office photo              its caption and place, as the page shows
 *                                them; else "{Company} office in {place},
 *                                photo 2 of 5".
 *   A person                     "{Name}, {role} at {Company}".
 *   A community photo or GIF     staff's own words, else the caption, else
 *                                "{post heading}, photo 2 of 4".
 *   A community video's picture  "{caption or post heading} (video)".
 *   A post card's small picture  staff's words, else "": the post's heading
 *                                is beside it.
 *
 * A picture that means something never ends up with an empty alt: a missing
 * name still gives "Company logo".
 */

/** Text as it reads: spaces collapsed, ends trimmed */
const clean = (text: string | null | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim();

/** ", photo 2 of 5", or nothing for the only one */
const position = (what: string, index: number, count: number): string =>
  count > 1 ? `, ${what} ${index + 1} of ${count}` : '';

/** The main logo of a page: "Infosys logo" (a vendor's: `logoAlt(name, 'Vendor')`) */
export function logoAlt(name: string | null | undefined, unnamed = 'Company'): string {
  return `${clean(name) || unnamed} logo`;
}

/** A company's cover: "Infosys cover photo", or "" for a pattern drawn for it */
export function coverAlt(name: string | null | undefined, drawn = false): string {
  return drawn ? '' : `${clean(name) || 'Company'} cover photo`;
}

/** One of a company's office photos, of `count` */
export function officePhotoAlt({
  company,
  caption,
  location,
  city,
  index,
  count,
}: {
  company: string | null | undefined;
  caption?: string | null;
  /** Where this photo was taken, as the employer typed it */
  location?: string | null;
  /** The company's own city, for a photo with no place of its own */
  city?: string | null;
  index: number;
  count: number;
}): string {
  const words = clean(caption);
  const place = clean(location);
  // As the page shows it under the photo: "caption · place"
  if (words) return place ? `${words} · ${place}` : words;
  const where = place || clean(city);
  return `${clean(company) || 'Company'} office${where ? ` in ${where}` : ''}${position('photo', index, count)}`;
}

/** A person's photo: "Asha Rao, Head of HR at Infosys" */
export function personAlt({
  name,
  role,
  company,
}: {
  name: string | null | undefined;
  role?: string | null;
  company?: string | null;
}): string {
  const who = clean(name);
  const job = clean(role);
  const org = clean(company);
  if (!who) return org ? `Team member at ${org}` : 'Team member';
  if (job) return org ? `${who}, ${job} at ${org}` : `${who}, ${job}`;
  return org ? `${who} at ${org}` : who;
}

/** What a community post's media item is, as its alt needs */
interface MediaWords {
  kind: string;
  alt?: string | null;
  caption?: string | null;
}

/**
 * A community photo or GIF: the words staff gave it, else its caption, else
 * the post's heading and where it is among the post's media.
 */
export function communityPhotoAlt(
  media: MediaWords,
  { about, index, count }: { about?: string | null; index: number; count: number },
): string {
  const own = clean(media.alt) || clean(media.caption);
  if (own) return own;
  const what = media.kind === 'GIF' ? 'GIF' : 'photo';
  const heading = clean(about);
  if (heading) return `${heading}${position(what, index, count)}`;
  return `${what === 'GIF' ? 'GIF' : 'Photo'}${count > 1 ? ` ${index + 1} of ${count}` : ''}`;
}

/** The picture shown for a community video before it plays */
export function communityVideoAlt(media: MediaWords, about?: string | null): string {
  const words = clean(media.caption) || clean(media.alt) || clean(about);
  return words ? `${words} (video)` : 'Video';
}

/**
 * A card's small picture of a post, beside the post's heading: only words
 * staff gave it, else "" (the heading beside it already says what it is).
 */
export function communityThumbAlt(media: MediaWords | undefined): string {
  if (!media) return '';
  if (media.kind === 'VIDEO') {
    const words = clean(media.caption);
    return words ? `${words} (video)` : '';
  }
  return clean(media.alt) || clean(media.caption);
}
