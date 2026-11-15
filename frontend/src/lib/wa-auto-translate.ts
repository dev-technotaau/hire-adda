// ── Customers' messages translated as they come ──────────────────────────────
//
// Each agent's own choice, kept in this browser: an agent who reads Hindi does
// not want it, a colleague who does not, does. The translation is Chrome's own,
// on the agent's computer (wa-on-device-ai): free, and the text never leaves it.
// Chrome may only start downloading a language model from a click, so a pair it
// does not have yet is offered as a "Translate" button instead.

import {
  agentLanguage,
  detectLanguageOnDevice,
  translateOnDevice,
  translatorAvailability,
} from './wa-on-device-ai';

const KEY = 'wa:auto-translate';
const listeners = new Set<() => void>();
let enabled: boolean | null = null;

/** Whether this browser translates customers' messages as they come */
export function getAutoTranslate(): boolean {
  if (enabled !== null) return enabled;
  try {
    enabled = typeof window !== 'undefined' && window.localStorage.getItem(KEY) === '1';
  } catch {
    enabled = false;
  }
  return enabled;
}

export function setAutoTranslate(on: boolean): void {
  enabled = on;
  try {
    if (on) window.localStorage.setItem(KEY, '1');
    else window.localStorage.removeItem(KEY);
  } catch {
    /* a private window: it lasts until the page closes */
  }
  listeners.forEach((l) => l());
}

export function subscribeAutoTranslate(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export type IncomingTranslation =
  /** Already in the agent's language, or its language is not known */
  | { state: 'same' }
  /** Chrome cannot translate it on this computer */
  | { state: 'unsupported' }
  /** Chrome has to download the model first, which only a click may start */
  | { state: 'needs-click'; from: string }
  | { state: 'done'; from: string; text: string };

const results = new Map<string, IncomingTranslation>();

/**
 * A customer's message in the agent's language, when Chrome can (remembered per
 * message). `clicked`: called from a click, so a model may be downloaded.
 */
export async function translateIncoming(
  messageId: string,
  text: string,
  opts: { clicked?: boolean } = {},
): Promise<IncomingTranslation> {
  const known = results.get(messageId);
  if (known && !(opts.clicked && known.state === 'needs-click')) return known;
  const remember = (r: IncomingTranslation) => {
    results.set(messageId, r);
    return r;
  };
  const to = agentLanguage();
  const from = await detectLanguageOnDevice(text);
  if (!from || from === to) return remember({ state: 'same' });
  if (!opts.clicked) {
    const availability = await translatorAvailability(from, to);
    if (!availability || availability === 'unavailable') return remember({ state: 'unsupported' });
    if (availability !== 'available') return remember({ state: 'needs-click', from });
  }
  const out = await translateOnDevice(text, from, to);
  return remember(out ? { state: 'done', from, text: out } : { state: 'unsupported' });
}
