/**
 * How the place search compares names (services/places)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One spelling of a name for comparing ("Gautam Buddh Nagar" and "gautam
 * buddh nagar"), one without spaces and filler words for names that
 * sources write apart or together ("Gandhi Nagar" and "Gandhinagar",
 * "Dadra & Nagar Haveli" and "Dadra and Nagar Haveli"), and the slug that
 * place ids are made of.
 */

/** Lower case, accents dropped, anything but letters and digits a space. */
export function placeKey(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * A name as sources write it apart, together or with filler words:
 * "Gandhi Nagar" = "Gandhinagar", "Dadra & Nagar Haveli" = "Dadra Nagar
 * Haveli", "Pune District" = "Pune".
 */
export function compactKey(text: string): string {
  return placeKey(text)
    .replace(/\b(and|district|dist|the)\b/g, ' ')
    .replace(/\s+/g, '');
}

/** The part of an id a name makes: "Navi Mumbai" → "navi-mumbai". */
export function placeSlug(text: string): string {
  return placeKey(text).replace(/\s+/g, '-') || 'x';
}

/**
 * An India Post office's name as a place: "Hinjawadi S.O" → "Hinjawadi",
 * "Gandhibazar S.O (Ananthapur)" → "Gandhibazar", "ANDHERI EAST H.O" →
 * "Andheri East". Null for names that aren't places ("Mumbai G.P.O.").
 */
export function postOfficePlaceName(office: string): string | null {
  const name = office
    .replace(/\([^)]*\)/g, ' ')
    // The office's kind, with or without dots, and anything after it
    // ("Malviya Nagar SO South Delhi")
    .replace(
      /\s+(?:s\.?\s?o|h\.?\s?o|b\.?\s?o|g\.?\s?p\.?\s?o|n\.?\s?d\.?\s?s\.?\s?o|mdg|e\.?\s?d\.?\s?s\.?\s?o)\.?(?=\s|$).*$/i,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[a-z]/i.test(name) || name.length < 2) return null;
  return name === name.toUpperCase() ? titleCaseName(name) : name;
}

/** "ANDHERI EAST" → "Andheri East", "navi mumbai" → "Navi Mumbai". */
export function titleCaseName(text: string): string {
  return text
    .toLowerCase()
    .replace(/(^|[\s\-.(])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}
