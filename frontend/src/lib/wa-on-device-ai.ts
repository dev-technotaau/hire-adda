/**
 * Chrome's built-in AI, on the agent's own device: the Translator, Language
 * Detector and Summarizer APIs (desktop Chrome 138 and later, models Chrome
 * downloads once). Free and private: the text never leaves the browser.
 *
 * Everything is feature-detected. Where the browser has none of it the console
 * just says so; the server's own assistant (suggestions, intent, mood, the
 * summary lines) works everywhere.
 *
 * A model Chrome still has to download can only be started from a click, so
 * the functions that may start one are meant to be called from a click handler.
 */

export type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

interface TranslatorSession {
  translate(text: string): Promise<string>;
  destroy?(): void;
}
interface TranslatorApi {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<Availability>;
  create(o: { sourceLanguage: string; targetLanguage: string }): Promise<TranslatorSession>;
}
interface DetectorSession {
  detect(text: string): Promise<Array<{ detectedLanguage: string; confidence: number }>>;
  destroy?(): void;
}
interface DetectorApi {
  availability(): Promise<Availability>;
  create(): Promise<DetectorSession>;
}
interface SummarizerSession {
  summarize(text: string, o?: { context?: string }): Promise<string>;
  destroy?(): void;
}
interface SummarizerApi {
  availability(): Promise<Availability>;
  create(o?: {
    type?: 'key-points' | 'tldr' | 'teaser' | 'headline';
    format?: 'markdown' | 'plain-text';
    length?: 'short' | 'medium' | 'long';
    sharedContext?: string;
    outputLanguage?: string;
  }): Promise<SummarizerSession>;
}

const api = <T>(name: string): T | undefined =>
  typeof globalThis === 'undefined'
    ? undefined
    : ((globalThis as unknown as Record<string, unknown>)[name] as T | undefined);

/** Which of Chrome's on-device tools this browser has at all */
export function onDeviceAi(): { translate: boolean; detect: boolean; summarize: boolean } {
  return {
    translate: !!api<TranslatorApi>('Translator'),
    detect: !!api<DetectorApi>('LanguageDetector'),
    summarize: !!api<SummarizerApi>('Summarizer'),
  };
}

/** A language code as its English name ("hi" → "Hindi") */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * Whether Chrome can translate that pair here: now, after a download (which only
 * a click may start), or not at all. Null when the browser has no translator.
 */
export async function translatorAvailability(
  from: string,
  to: string,
): Promise<Availability | null> {
  const Translator = api<TranslatorApi>('Translator');
  if (!Translator) return null;
  try {
    return await Translator.availability({ sourceLanguage: from, targetLanguage: to });
  } catch {
    return null;
  }
}

/** Start Chrome's language detector, from a click: the first time it has to download */
export async function prepareLanguageDetector(): Promise<boolean> {
  const Detector = api<DetectorApi>('LanguageDetector');
  if (!Detector) return false;
  try {
    if ((await Detector.availability()) === 'unavailable') return false;
    const session = await Detector.create();
    session.destroy?.();
    return true;
  } catch {
    return false;
  }
}

/** The agent's own language, as a two-letter code (en, hi …) */
export function agentLanguage(): string {
  if (typeof navigator === 'undefined') return 'en';
  return (navigator.language || 'en').split('-')[0].toLowerCase() || 'en';
}

/** The language `text` is written in (a BCP 47 code), or null when unsure or unsupported */
export async function detectLanguageOnDevice(text: string): Promise<string | null> {
  const Detector = api<DetectorApi>('LanguageDetector');
  if (!Detector || !text.trim()) return null;
  try {
    if ((await Detector.availability()) === 'unavailable') return null;
    const session = await Detector.create();
    const [best] = await session.detect(text);
    session.destroy?.();
    if (!best || best.detectedLanguage === 'und' || best.confidence < 0.5) return null;
    return best.detectedLanguage.split('-')[0].toLowerCase();
  } catch {
    return null;
  }
}

const translators = new Map<string, Promise<TranslatorSession>>();

/**
 * `text` from one language into another, on the device. Null when Chrome
 * cannot translate that pair (or has no translator at all).
 */
export async function translateOnDevice(
  text: string,
  from: string,
  to: string,
): Promise<string | null> {
  if (!text.trim()) return text;
  if (from === to) return text;
  const Translator = api<TranslatorApi>('Translator');
  if (!Translator) return null;
  const key = `${from}>${to}`;
  try {
    let session = translators.get(key);
    if (!session) {
      const availability = await Translator.availability({
        sourceLanguage: from,
        targetLanguage: to,
      });
      if (availability === 'unavailable') return null;
      session = Translator.create({ sourceLanguage: from, targetLanguage: to });
      translators.set(key, session);
    }
    return await (await session).translate(text);
  } catch {
    translators.delete(key);
    return null;
  }
}

/** A few key points of `text`, written on the device; null when Chrome cannot */
export async function summariseOnDevice(text: string, context?: string): Promise<string | null> {
  const Summarizer = api<SummarizerApi>('Summarizer');
  if (!Summarizer || !text.trim()) return null;
  try {
    if ((await Summarizer.availability()) === 'unavailable') return null;
    const session = await Summarizer.create({
      type: 'key-points',
      format: 'plain-text',
      length: 'short',
      outputLanguage: 'en',
      ...(context ? { sharedContext: context } : {}),
    });
    const summary = await session.summarize(text);
    session.destroy?.();
    return summary.trim() || null;
  } catch {
    return null;
  }
}
