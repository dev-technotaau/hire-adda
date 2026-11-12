/**
 * "Use my location" on the job search pages (11 Nov 2026): the person's
 * point, the place it's in ("Koramangala, Bengaluru"), and the label the
 * radius control shows ("Near Koramangala, Bengaluru · within 25 km").
 *
 * - A precise fix first (GPS on a phone), then a coarse one if that fails or
 *   takes too long. Desktops locate by Wi-Fi or IP, so theirs can be off.
 * - The place name comes from OpenStreetMap's Nominatim (allowed in the
 *   site's CSP connect-src, src/proxy.ts): one request per click, as its
 *   usage policy asks.
 * - The search gets the point rounded to two decimals (about 1 km): enough
 *   for a radius of 5 km or more, and the address bar, server logs and
 *   analytics never carry anyone's exact position.
 * - The label is kept in this tab (sessionStorage, by the rounded point), so
 *   a reload still says where; it never goes into the address.
 */
import { useSyncExternalStore } from 'react';

export interface NearMePlace {
  /** Rounded for the search (two decimals) */
  latitude: string;
  longitude: string;
  /** "Koramangala, Bengaluru", "Bengaluru", or null when no name was found */
  label: string | null;
  /** The device gave an approximate position (worse than about 2 km) */
  approximate: boolean;
}

export type NearMeFailure = 'unsupported' | 'insecure' | 'denied' | 'unavailable' | 'timeout';

export class NearMeError extends Error {
  constructor(readonly reason: NearMeFailure) {
    super(reason);
    this.name = 'NearMeError';
  }
}

/** What to tell the person, by what went wrong */
export const NEAR_ME_MESSAGES: Record<NearMeFailure, { title: string; description: string }> = {
  unsupported: {
    title: 'This browser can’t share your location',
    description: 'Type your city in the location box instead.',
  },
  insecure: {
    title: 'Location needs a secure page',
    description: 'Open Hire Adda over https to use your location, or type your city.',
  },
  denied: {
    title: 'Location is blocked for Hire Adda',
    description:
      'Allow it in your browser: click the icon left of the address, open the site’s settings, set Location to Allow, then try again. On a phone, also check that the browser may use location. Or type your city instead.',
  },
  unavailable: {
    title: 'Your device couldn’t find your location',
    description:
      'Turn on location services (on Windows: Settings → Privacy & security → Location; on a phone: the location toggle) and try again, or type your city.',
  },
  timeout: {
    title: 'Finding your location took too long',
    description: 'Try again where the signal is better, or type your city.',
  },
};

/** Two decimals: about 1 km, which a 5 km radius and up doesn't need finer than */
export const roundCoordinate = (value: number) => value.toFixed(2);

function position(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, options),
  );
}

const failureOf = (error: unknown): NearMeFailure => {
  const code = (error as GeolocationPositionError | undefined)?.code;
  if (code === 1) return 'denied';
  if (code === 3) return 'timeout';
  return 'unavailable';
};

/** "Koramangala, Bengaluru" for a point, from OpenStreetMap; null when it can't say. */
async function placeName(lat: number, lng: number, approximate: boolean): Promise<string | null> {
  try {
    // Three decimals (about 110 m) name the area as well as the exact point
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=16&lat=${lat.toFixed(3)}&lon=${lng.toFixed(3)}`,
      { headers: { 'Accept-Language': 'en' } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { address?: Record<string, string | undefined> };
    const a = data.address ?? {};
    const city =
      a.city || a.town || a.municipality || a.county || a.state_district || a.state || null;
    const area =
      a.suburb ||
      a.neighbourhood ||
      a.quarter ||
      a.city_district ||
      a.residential ||
      a.village ||
      a.hamlet ||
      null;
    // An approximate position names the city alone: its area could be wrong
    if (!approximate && area && city && area !== city) return `${area}, ${city}`;
    return city ?? area;
  } catch {
    return null;
  }
}

/**
 * The person's place: a precise fix (GPS) first, else a coarse one, then its
 * name. Asks the browser for permission the first time. Throws NearMeError.
 */
export async function locateMe(): Promise<NearMePlace> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    throw new NearMeError('unsupported');
  }
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    throw new NearMeError('insecure');
  }
  let pos: GeolocationPosition;
  try {
    pos = await position({ enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 });
  } catch (error) {
    if (failureOf(error) === 'denied') throw new NearMeError('denied');
    // No GPS fix in time (indoors, a desktop): the network's position
    try {
      pos = await position({ enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 });
    } catch (coarse) {
      throw new NearMeError(failureOf(coarse));
    }
  }
  const { latitude, longitude, accuracy } = pos.coords;
  const approximate = Number.isFinite(accuracy) && accuracy > 2000;
  const label = await placeName(latitude, longitude, approximate);
  return {
    latitude: roundCoordinate(latitude),
    longitude: roundCoordinate(longitude),
    label,
    approximate,
  };
}

// ─── The label, kept in this tab by the rounded point ───────────────────

const LABELS_KEY = 'ha_near_labels';
const LABEL_EVENT = 'ha:near-label';

interface StoredLabel {
  label: string | null;
  approximate: boolean;
}

const pointKey = (lat: string | number, lng: string | number) =>
  `${Number(lat).toFixed(2)},${Number(lng).toFixed(2)}`;

function readLabels(): Record<string, StoredLabel> {
  try {
    const raw = window.sessionStorage.getItem(LABELS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Remember what a point is called (this tab only). */
export function rememberNearLabel(place: NearMePlace): void {
  try {
    const labels = readLabels();
    labels[pointKey(place.latitude, place.longitude)] = {
      label: place.label,
      approximate: place.approximate,
    };
    // A handful is plenty: the last few places this tab searched near
    const kept = Object.entries(labels).slice(-10);
    window.sessionStorage.setItem(LABELS_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Storage off: the label just isn't kept past this page
  }
  try {
    window.dispatchEvent(new Event(LABEL_EVENT));
  } catch {
    // Nothing listening
  }
}

/** "Koramangala, Bengaluru" (or null) for a point this tab located. */
function nearLabelSnapshot(lat?: string | null, lng?: string | null): string {
  if (typeof window === 'undefined' || !lat || !lng) return '';
  const stored = readLabels()[pointKey(lat, lng)];
  return stored ? JSON.stringify(stored) : '';
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(LABEL_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(LABEL_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/**
 * The place a search point is near, as this tab located it: its label and
 * whether it's approximate; null for a point found another way (a map's
 * "Search this area", a shared link).
 */
export function useNearLabel(lat?: string | null, lng?: string | null): StoredLabel | null {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => nearLabelSnapshot(lat, lng),
    () => '',
  );
  if (!snapshot) return null;
  try {
    return JSON.parse(snapshot) as StoredLabel;
  } catch {
    return null;
  }
}

/** Name a search point that didn't come from "Use my location" (the map's "Search this area"). */
export function rememberPointLabel(
  lat: string | number,
  lng: string | number,
  label: string,
): void {
  rememberNearLabel({
    latitude: roundCoordinate(Number(lat)),
    longitude: roundCoordinate(Number(lng)),
    label,
    approximate: false,
  });
}

/**
 * "Near Koramangala, Bengaluru" for a search point; "Near the chosen place"
 * for one this tab didn't locate (a shared link, another tab).
 */
export function nearText(stored: StoredLabel | null): string {
  return stored?.label ? `Near ${stored.label}` : 'Near the chosen place';
}
