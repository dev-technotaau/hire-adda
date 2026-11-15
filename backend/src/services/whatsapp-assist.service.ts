import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { detectLanguage, LANGUAGE_NAMES } from '../utils/wa-language';
import { announceTagChanges } from './whatsapp-contact-events';

/**
 * The free assistant. Everything here runs on this server with word lists and
 * counting: no language model, no outside service, nothing sent anywhere and
 * nothing to pay for. (Translation and the written summary run in the agent's
 * own browser, on Chrome's built-in models, when it has them.)
 *
 * - Suggested replies: the FAQs and saved replies closest to what the customer
 *   just wrote (BM25 over their words, with English, Hindi and Hinglish filler
 *   words dropped and common synonyms folded together).
 * - The FAQ assistant: a question in the customer's own words, answered with
 *   the FAQ that clearly covers it (WaSettings.assistFaqAnswer).
 * - Intent and mood: word lists (English, Hindi, Hinglish, emoji) mark what a
 *   chat is about and how the customer feels; optionally a contact tag
 *   `intent:<key>`, which automations can start on.
 * - A handoff summary: what the customer wants, their mood and their key
 *   messages, as a note when the bot hands the chat to a person.
 */

// ── Words ──

/** Words that carry no meaning for matching (English, Hinglish, Hindi) */
const STOPWORDS = new Set(
  (
    'a an the and or but if then so of to in on at by for with from into about as is are was were be been being ' +
    'am do does did doing have has had having i me my mine we us our you your yours he him his she her it its they ' +
    'them their this that these those there here what which who whom whose when where why how can could would ' +
    'should will shall may might must not no yes ok okay please pls plz kindly sir madam maam mam dear hi hello hey ' +
    'hii namaste thanks thank thx also just only very really any some all more most much many get got want wanted ' +
    'need needed know tell let help info information detail details regarding query question ask asking like ' +
    'one two its im ive id dont doesnt didnt cant cannot wont isnt arent wasnt u ur pls bro bhai ji ' +
    'hai hain ho hu hoon tha thi the kya kyu kyun kaise kaisa kab kahan kaha kon kaun ka ki ke ko se me mein mai main ' +
    'mujhe mujhko mera meri mere hum humein hamara aap aapka aapki aapke tum tumhara yeh ye woh wo vo is us aur ya ' +
    'bhi to toh na nahi nahin haan han ji kuch koi kar karo karna karne kijiye kariye hoga hogi raha rahi rahe ' +
    'chahiye chahte chahta chahti batao bataiye bata please abhi wala wali wale ' +
    'है हैं था थी थे का की के को से में मैं मुझे मेरा मेरी हम आप आपका आपकी यह वह और या भी तो ना नहीं हाँ जी कुछ कोई कर करो करना क्या कैसे कब कहाँ'
  ).split(/\s+/)
);

/** Words folded together, so "fees" finds an FAQ about the price */
const SYNONYMS: Record<string, string> = {
  cost: 'price',
  fee: 'price',
  charge: 'price',
  pricing: 'price',
  rate: 'price',
  kimat: 'price',
  keemat: 'price',
  vacancy: 'job',
  vacancie: 'job',
  opening: 'job',
  naukri: 'job',
  position: 'job',
  salary: 'pay',
  ctc: 'pay',
  wage: 'pay',
  stipend: 'pay',
  refund: 'refund',
  moneyback: 'refund',
  unsubscribe: 'stop',
  optout: 'stop',
  shipping: 'deliver',
  ship: 'deliver',
  delivery: 'deliver',
  courier: 'deliver',
  dispatch: 'deliver',
  signin: 'login',
  logon: 'login',
  password: 'login',
  timing: 'hour',
  hours: 'hour',
  location: 'address',
  branch: 'address',
  office: 'address',
  cv: 'resume',
  biodata: 'resume',
};

/** A light English stem: plurals and -ing/-ed, enough to make "booked" find "booking" */
function stem(w: string): string {
  if (!/^[a-z]+$/.test(w) || w.length <= 3) return w;
  let s = w;
  if (s.length > 4 && s.endsWith('ies')) s = `${s.slice(0, -3)}y`;
  else if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith('ied')) s = `${s.slice(0, -3)}y`;
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2);
  else if (s.endsWith('s') && !s.endsWith('ss') && !s.endsWith('us')) s = s.slice(0, -1);
  // "shipp" → "ship"
  if (/([b-df-hj-np-tv-z])\1$/.test(s) && !/(ll|ss|zz)$/.test(s)) s = s.slice(0, -1);
  return s;
}

/** The meaningful words of a text, stemmed and folded */
export function tokens(text: string | null | undefined): string[] {
  if (!text) return [];
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const out: string[] = [];
  for (const raw of words) {
    if (STOPWORDS.has(raw) || raw.length < 2) continue;
    const w = stem(raw);
    if (STOPWORDS.has(w)) continue;
    out.push(SYNONYMS[w] ?? SYNONYMS[raw] ?? w);
  }
  return out;
}

/** Lower case, punctuation as spaces, padded: for phrase lookups */
function padded(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}'\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;
}

// ── Retrieval (BM25) ──

export interface AssistDoc {
  id: string;
  kind: 'faq' | 'canned';
  title: string;
  text: string;
  /** More than text (a photo, buttons…): sent from its own menu */
  rich: boolean;
}

interface IndexedDoc extends AssistDoc {
  terms: Map<string, number>;
  length: number;
  /** The words of the title alone (an FAQ's question), for how sure a match is */
  titleTerms: Set<string>;
}

export interface AssistIndex {
  docs: IndexedDoc[];
  df: Map<string, number>;
  avgLength: number;
}

const K1 = 1.2;
const B = 0.75;

export function buildIndex(docs: AssistDoc[]): AssistIndex {
  const df = new Map<string, number>();
  const indexed = docs.map((d) => {
    const titleTokens = tokens(d.title);
    // The title counts twice: an FAQ's question says what it is about
    const all = [...titleTokens, ...titleTokens, ...tokens(d.text)];
    const terms = new Map<string, number>();
    for (const t of all) terms.set(t, (terms.get(t) ?? 0) + 1);
    for (const t of terms.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return { ...d, terms, length: all.length, titleTerms: new Set(titleTokens) };
  });
  const avgLength = indexed.length ? indexed.reduce((n, d) => n + d.length, 0) / indexed.length : 0;
  return { docs: indexed, df, avgLength };
}

function idf(index: AssistIndex, term: string): number {
  const n = index.docs.length;
  const df = index.df.get(term) ?? 0;
  return Math.log(1 + (n - df + 0.5) / (df + 0.5));
}

export interface AssistMatch {
  doc: AssistDoc;
  score: number;
  /** 0–1: how much of the question and of the doc's title the two share */
  confidence: number;
}

/** The docs closest to `query`, best first */
export function search(index: AssistIndex, query: string, limit = 5): AssistMatch[] {
  const q = [...new Set(tokens(query))];
  if (!q.length || !index.docs.length) return [];
  const qWeight = q.reduce((n, t) => n + idf(index, t), 0);
  const out: AssistMatch[] = [];
  for (const d of index.docs) {
    let score = 0;
    let shared = 0;
    let sharedTitle = 0;
    for (const t of q) {
      const tf = d.terms.get(t) ?? 0;
      if (!tf) continue;
      const w = idf(index, t);
      score += (w * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * d.length) / (index.avgLength || 1)));
      shared += w;
      if (d.titleTerms.has(t)) sharedTitle += w;
    }
    if (score <= 0) continue;
    const titleWeight = [...d.titleTerms].reduce((n, t) => n + idf(index, t), 0);
    // Of what they asked, how much this covers; of what it is about, how much they asked
    const coverage = qWeight ? shared / qWeight : 0;
    const aboutness = titleWeight ? sharedTitle / titleWeight : 0;
    out.push({ doc: d, score, confidence: Math.sqrt(coverage * aboutness) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

const INDEX_TTL_MS = 60_000;
let cached: { at: number; index: AssistIndex } | null = null;

/** Active FAQs and saved replies, indexed (rebuilt each minute) */
export async function assistIndex(): Promise<AssistIndex> {
  if (cached && Date.now() - cached.at < INDEX_TTL_MS) return cached.index;
  const [faqs, canned] = await Promise.all([
    prisma.waFaq.findMany({
      where: { isActive: true },
      select: { id: true, question: true, answer: true, answerContent: true },
    }),
    prisma.waCannedReply.findMany({
      select: { id: true, title: true, text: true, content: true },
      take: 1000,
    }),
  ]);
  const index = buildIndex([
    ...faqs.map((f) => ({
      id: f.id,
      kind: 'faq' as const,
      title: f.question,
      text: f.answer,
      rich: f.answerContent != null,
    })),
    ...canned.map((c) => ({
      id: c.id,
      kind: 'canned' as const,
      title: c.title,
      text: c.text,
      rich: c.content != null,
    })),
  ]);
  cached = { at: Date.now(), index };
  return index;
}

/** For tests and after an edit: the next lookup rebuilds the index */
export function forgetAssistIndex(): void {
  cached = null;
}

/**
 * The FAQ that clearly answers `question`, if one does: confident enough, and
 * clearly ahead of the next one.
 */
export function confidentFaq(
  index: AssistIndex,
  question: string,
  minConfidence: number
): AssistMatch | null {
  const faqs = search(index, question, 10).filter((m) => m.doc.kind === 'faq');
  const [best, next] = [...faqs].sort((a, b) => b.confidence - a.confidence);
  if (!best || best.confidence < minConfidence) return null;
  if (next && best.confidence - next.confidence < 0.1) return null;
  return best;
}

// ── Intent ──

export interface AssistIntent {
  key: string;
  label: string;
  keywords: string[];
}

/** What a chat can be about, most specific first (ties go to the earlier one) */
export const BUILT_IN_INTENTS: AssistIntent[] = [
  {
    key: 'complaint',
    label: 'Complaint',
    keywords: [
      'complaint',
      'complain',
      'not working',
      'doesnt work',
      "doesn't work",
      'issue',
      'problem',
      'error',
      'bad service',
      'worst',
      'fraud',
      'scam',
      'cheated',
      'cheat',
      'disappointed',
      'shikayat',
      'dhokha',
      'शिकायत',
      'समस्या',
      'धोखा',
    ],
  },
  {
    key: 'refund',
    label: 'Refund or cancellation',
    keywords: [
      'refund',
      'money back',
      'cancel',
      'cancellation',
      'return',
      'paisa wapas',
      'paise wapas',
      'paisa vapas',
      'रिफंड',
      'वापस',
      'कैंसल',
    ],
  },
  {
    key: 'human',
    label: 'Wants a person',
    keywords: [
      'talk to a person',
      'talk to someone',
      'real person',
      'human',
      'agent',
      'representative',
      'executive',
      'customer care',
      'customer service',
      'manager',
      'call me',
      'baat karni',
      'baat karna',
      'baat karao',
    ],
  },
  {
    key: 'payment',
    label: 'Payment',
    keywords: [
      'payment',
      'paid',
      'pay',
      'upi',
      'invoice',
      'receipt',
      'bill',
      'transaction',
      'deducted',
      'gst',
      'card',
      'भुगतान',
      'पेमेंट',
    ],
  },
  {
    key: 'order_status',
    label: 'Order or delivery',
    keywords: [
      'order',
      'delivery',
      'deliver',
      'delivered',
      'shipped',
      'shipping',
      'track',
      'tracking',
      'courier',
      'dispatch',
      'parcel',
      'kab aayega',
      'kab milega',
      'ऑर्डर',
      'डिलीवरी',
    ],
  },
  {
    key: 'pricing',
    label: 'Price or plans',
    keywords: [
      'price',
      'cost',
      'fee',
      'fees',
      'charges',
      'how much',
      'kitna',
      'kitne ka',
      'kitne ki',
      'plan',
      'plans',
      'pricing',
      'discount',
      'subscription',
      'कीमत',
      'दाम',
      'शुल्क',
      'प्लान',
    ],
  },
  {
    key: 'jobs',
    label: 'Jobs',
    keywords: [
      'job',
      'jobs',
      'vacancy',
      'vacancies',
      'opening',
      'openings',
      'hiring',
      'apply',
      'application',
      'resume',
      'cv',
      'naukri',
      'salary',
      'fresher',
      'नौकरी',
      'वैकेंसी',
    ],
  },
  {
    key: 'account',
    label: 'Account or login',
    keywords: [
      'login',
      'log in',
      'sign in',
      'password',
      'otp',
      'account',
      'register',
      'registration',
      'sign up',
      'signup',
      'profile',
      'verify',
      'verification',
      'लॉगिन',
      'अकाउंट',
    ],
  },
  {
    key: 'booking',
    label: 'Booking or appointment',
    keywords: [
      'book',
      'booking',
      'appointment',
      'slot',
      'schedule',
      'reschedule',
      'visit',
      'demo',
      'callback',
      'call back',
    ],
  },
  {
    key: 'unsubscribe',
    label: 'Stop messages',
    keywords: [
      'unsubscribe',
      'opt out',
      "don't message",
      'dont message',
      'do not message',
      'stop sending',
      'band karo',
      'mat bhejo',
      'मत भेजो',
    ],
  },
  {
    key: 'thanks',
    label: 'Thanks',
    keywords: [
      'thanks',
      'thank you',
      'thankyou',
      'thx',
      'dhanyavad',
      'dhanyawad',
      'shukriya',
      'धन्यवाद',
      'शुक्रिया',
    ],
  },
  {
    key: 'greeting',
    label: 'Greeting',
    keywords: [
      'hi',
      'hii',
      'hello',
      'hey',
      'namaste',
      'namaskar',
      'good morning',
      'good afternoon',
      'good evening',
      'नमस्ते',
      'नमस्कार',
    ],
  },
];

/** The built-in intents with the operator's own keywords and intents added */
export function intentsWith(custom: unknown): AssistIntent[] {
  const list = BUILT_IN_INTENTS.map((i) => ({ ...i, keywords: [...i.keywords] }));
  if (!Array.isArray(custom)) return list;
  // The operator's own intents go first: on a tie, theirs is the more specific
  const own: AssistIntent[] = [];
  for (const raw of custom.slice(0, 40)) {
    const key = typeof raw?.key === 'string' ? raw.key.trim().toLowerCase() : '';
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) continue;
    const keywords: string[] = Array.isArray(raw?.keywords)
      ? raw.keywords
          .filter((k: unknown): k is string => typeof k === 'string' && !!k.trim())
          .map((k: string) => k.trim().toLowerCase())
          .slice(0, 100)
      : [];
    const label = typeof raw?.label === 'string' && raw.label.trim() ? raw.label.trim() : key;
    const known = list.find((i) => i.key === key) ?? own.find((i) => i.key === key);
    if (known) {
      known.keywords.push(...keywords);
      if (typeof raw?.label === 'string' && raw.label.trim()) known.label = label;
    } else if (keywords.length) {
      own.push({ key, label, keywords });
    }
  }
  return [...own, ...list];
}

/** What `text` is about, or null */
export function detectIntent(
  text: string | null | undefined,
  intents: AssistIntent[] = BUILT_IN_INTENTS
): { key: string; label: string } | null {
  if (!text?.trim()) return null;
  const hay = padded(text);
  let best: AssistIntent | null = null;
  let bestScore = 0;
  for (const intent of intents) {
    let score = 0;
    for (const kw of intent.keywords) {
      const k = kw.toLowerCase().trim();
      if (!k) continue;
      const single = !k.includes(' ');
      if (hay.includes(` ${k} `) || (single && /^[a-z]+$/.test(k) && hay.includes(` ${k}s `))) {
        score += single ? 1 : 2;
      }
    }
    if (score > bestScore) {
      best = intent;
      bestScore = score;
    }
  }
  return best ? { key: best.key, label: best.label } : null;
}

// ── A person, please ──

const PERSON =
  '(?:a |an |the |your |some |any )?(?:human|person|people|agent|executive|representative|' +
  'rep|someone|somebody|anyone|staff|team|manager|advisor|adviser|counsellor|counselor|support)';
const ASKS_FOR_PERSON: RegExp[] = [
  new RegExp(`\\b(?:talk|speak|chat|connect|transfer)(?: me)? (?:to|with) ${PERSON}\\b`),
  /\b(?:real|live|actual) (?:person|human|agent)\b/,
  /\bcustomer (?:care|service|support)\b/,
  /\bcall me back\b/,
  /\b(?:please|pls|plz) call me\b/,
  // The whole message is the request: "agent", "human please"
  /^(?:(?:please|pls|plz) )?(?:a |an )?(?:human|agent|person|executive|representative|operator|support)(?: (?:please|pls|plz))?\W*$/,
  // Hinglish: "kisi se baat karni hai", "agent se baat karao"
  /\b(?:baat|bat) (?:karni|karna|karao|karwao|karwa do|kara do|karaiye|karwaiye|krni|krna|krao|krwao)\b/,
  /\b(?:insaan|insan|aadmi|banda|koi) (?:se )?(?:baat|bat)\b/,
  // Hindi
  /बात\s*(?:करनी|करना|कराओ|करवाओ|करवा दो|करा दो|कराइए|करवाइए)/,
  /(?:किसी|इंसान|व्यक्ति|एजेंट)\s*से\s*बात/,
];

/**
 * Whether the customer asks for a person rather than for an answer: "can I talk
 * to someone", "agent", "customer care", "kisi se baat karni hai", "किसी से बात
 * कराओ". Stricter than the "Wants a person" topic, whose single words ("agent",
 * "manager") turn up in questions about jobs too.
 */
export function asksForPerson(text: string | null | undefined): boolean {
  const t = (text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!t || t.length > 300) return false;
  return ASKS_FOR_PERSON.some((re) => re.test(t));
}

const QUESTION_START =
  /^(?:what|whats|what's|how|when|where|why|which|who|whom|whose|can|could|will|would|is|are|am|do|does|did|should|shall|may|have|has|any|kya|kab|kaise|kaisa|kahan|kahaan|kidhar|kitna|kitne|kitni|kyun|kyon|kyu|kaun|kon|konsa|kaunsa)\b/;
const QUESTION_WORD =
  /\b(?:kya|kab|kaise|kahan|kahaan|kitna|kitne|kitni|kyun|kyon|kaun|konsa|kaunsa)\b/;
const HINDI_QUESTION = /क्या|कब|कैसे|कहाँ|कहां|कितना|कितने|कितनी|क्यों|कौन/;

/** Whether `text` asks something (a question mark, or a question word in English, Hinglish or Hindi) */
export function looksLikeQuestion(text: string | null | undefined): boolean {
  const t = (text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (t.length < 2) return false;
  return (
    /[?？؟]/.test(t) || QUESTION_START.test(t) || QUESTION_WORD.test(t) || HINDI_QUESTION.test(t)
  );
}

// ── Mood ──

const POSITIVE = new Set(
  (
    'good great excellent awesome amazing nice love loved lovely happy glad satisfied perfect helpful best ' +
    'wonderful superb fantastic brilliant thanks thank appreciate appreciated quick fast smooth easy ' +
    'accha acha achha badhiya badiya mast shandar zabardast sahi khush ' +
    'अच्छा बढ़िया शानदार धन्यवाद खुश'
  ).split(/\s+/)
);
const NEGATIVE = new Set(
  (
    'bad worst terrible horrible awful poor angry upset disappointed disappointing frustrated frustrating ' +
    'annoyed annoying useless fraud scam cheat cheated waste hate broken delay delayed late rude slow ' +
    'pathetic ridiculous unacceptable stuck failed fail wrong problem issue complaint never ' +
    'bekar bakwas ghatiya kharab bura pareshan gussa dhokha ' +
    'बेकार खराब बुरा परेशान गुस्सा धोखा'
  ).split(/\s+/)
);
const NEGATORS = new Set(
  "not no never dont don't didnt didn't isnt isn't wasnt wasn't cant can't wont won't nahi nahin na mat नहीं ना मत".split(
    ' '
  )
);
const BOOSTERS = new Set('very so really too extremely totally bahut bohot bohat बहुत'.split(' '));
const POSITIVE_EMOJI =
  /[\u{1F44D}\u{1F60A}\u{1F642}\u{1F600}\u{1F603}\u{1F604}\u{1F601}\u{2764}\u{1F64F}\u{1F44C}\u{1F4AF}\u{1F970}\u{1F60D}\u{1F389}]/gu;
const NEGATIVE_EMOJI =
  /[\u{1F621}\u{1F620}\u{1F44E}\u{1F61E}\u{1F622}\u{1F62D}\u{1F624}\u{1F92C}\u{1F494}\u{1F612}\u{1F611}\u{1F629}\u{1F62B}]/gu;

export type AssistMood = 'positive' | 'neutral' | 'negative';

/** How the customer feels in `text`: a score from -1 to 1, and its word */
export function detectSentiment(text: string | null | undefined): {
  label: AssistMood;
  score: number;
} {
  if (!text?.trim()) return { label: 'neutral', score: 0 };
  const words = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  let pos = 0;
  let neg = 0;
  words.forEach((w, i) => {
    const isPos = POSITIVE.has(w);
    const isNeg = NEGATIVE.has(w);
    if (!isPos && !isNeg) return;
    const before = words.slice(Math.max(0, i - 3), i);
    // "not good" / "accha nahi" (Hindi puts the negation after)
    const negated =
      before.some((b) => NEGATORS.has(b)) ||
      (words[i + 1] !== undefined && NEGATORS.has(words[i + 1]));
    const weight = before.some((b) => BOOSTERS.has(b)) ? 1.5 : 1;
    if (isPos !== negated) pos += weight;
    else neg += weight;
  });
  pos += (text.match(POSITIVE_EMOJI) ?? []).length;
  neg += (text.match(NEGATIVE_EMOJI) ?? []).length;
  // SHOUTING and !!! make a complaint louder
  const shouting = (text.match(/\b[A-Z]{4,}\b/g) ?? []).length >= 2 || /!{3,}/.test(text);
  if (shouting && neg > 0) neg *= 1.3;
  const total = pos + neg;
  if (!total) return { label: 'neutral', score: 0 };
  const score = Math.max(-1, Math.min(1, (pos - neg) / Math.max(total, 1.5)));
  return { label: score <= -0.25 ? 'negative' : score >= 0.25 ? 'positive' : 'neutral', score };
}

// ── Each message from a customer ──

/**
 * After a customer message: the chat's intent and mood, and (when the setting
 * is on) the contact's `intent:<key>` tag. Never throws.
 */
export async function analyseInbound(opts: {
  conversationId: string;
  contactId: string;
  text: string | null | undefined;
}): Promise<void> {
  try {
    const text = opts.text?.trim();
    if (!text) return;
    const settings = await prisma.waSettings.findUnique({
      where: { id: 'default' },
      select: { assistIntents: true, assistAutoTag: true },
    });
    const intent = detectIntent(text, intentsWith(settings?.assistIntents));
    const mood = detectSentiment(text);
    await prisma.waConversation.update({
      where: { id: opts.conversationId },
      data: {
        // A plain "ok" keeps what the chat was about
        ...(intent && intent.key !== 'greeting' && intent.key !== 'thanks'
          ? { intent: intent.key }
          : {}),
        sentiment: mood.label,
        sentimentScore: Math.round(mood.score * 100) / 100,
        assistAt: new Date(),
      },
    });
    if (settings?.assistAutoTag && intent && intent.key !== 'greeting' && intent.key !== 'thanks') {
      const tag = `intent:${intent.key}`;
      const contact = await prisma.waContact.findUnique({
        where: { id: opts.contactId },
        select: { tags: true },
      });
      if (contact && !contact.tags.includes(tag)) {
        const tags = [...contact.tags, tag];
        await prisma.waContact.update({ where: { id: opts.contactId }, data: { tags } });
        // Automations can start on the tag (tag_added)
        announceTagChanges(opts.contactId, contact.tags, tags);
      }
    }
  } catch (err) {
    logger.debug(`WhatsApp assist: inbound not analysed: ${(err as Error).message}`);
  }
}

// ── The agent's view of a chat ──

const clip = (s: string, n: number) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1).trimEnd()}…` : one;
};

const MOOD_WORDS: Record<AssistMood, string> = {
  positive: 'happy',
  neutral: 'calm',
  negative: 'upset',
};

interface ThreadMessage {
  direction: 'INBOUND' | 'OUTBOUND';
  text: string | null;
  createdAt: Date;
}

/**
 * A few lines a person can take over from: what the customer wants, their
 * mood, the messages that say the most, and the last thing we said.
 */
export function summarise(
  messages: ThreadMessage[],
  opts: {
    name?: string | null;
    intent?: { label: string } | null;
    mood?: AssistMood | null;
  } = {}
): string[] {
  const lines: string[] = [];
  const inbound = messages.filter((m) => m.direction === 'INBOUND' && m.text?.trim());
  if (opts.intent) lines.push(`Wants: ${opts.intent.label}`);
  if (opts.mood && opts.mood !== 'neutral') lines.push(`Mood: ${MOOD_WORDS[opts.mood]}`);
  if (inbound.length) {
    // The messages that say the most: their words shared by the rest of the
    // chat, a question, and being recent
    const counts = new Map<string, number>();
    for (const m of inbound) {
      for (const t of new Set(tokens(m.text))) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    const scored = inbound.map((m, i) => {
      const ws = [...new Set(tokens(m.text))];
      const centrality =
        ws.reduce((n, t) => n + (counts.get(t) ?? 0), 0) / Math.sqrt(ws.length || 1);
      const question = /\?|\b(how|what|when|where|why|can|kya|kaise|kab|kahan|kitna)\b/i.test(
        m.text ?? ''
      )
        ? 1
        : 0;
      const recency = (i + 1) / inbound.length;
      return { m, i, score: ws.length ? centrality + question + recency : 0 };
    });
    const picked = scored
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .sort((a, b) => a.i - b.i);
    const seen = new Set<string>();
    for (const { m } of picked) {
      const said = clip(m.text ?? '', 160);
      if (seen.has(said.toLowerCase())) continue;
      seen.add(said.toLowerCase());
      lines.push(`Said: “${said}”`);
    }
  }
  const lastOut = [...messages].reverse().find((m) => m.direction === 'OUTBOUND' && m.text?.trim());
  if (lastOut) lines.push(`Last from us: “${clip(lastOut.text ?? '', 120)}”`);
  if (opts.name && lines.length) lines.unshift(`Customer: ${opts.name}`);
  return lines;
}

/** The chat's recent messages, oldest first */
async function threadOf(conversationId: string, take = 40): Promise<ThreadMessage[]> {
  const rows = await prisma.waMessage.findMany({
    where: { conversationId, deletedAt: null },
    orderBy: { createdAt: 'desc' },
    take,
    select: { direction: true, text: true, createdAt: true },
  });
  return rows.reverse();
}

/** What the customer has written since we last replied (else their last three messages) */
function customerTurn(messages: ThreadMessage[]): string {
  const lastOut = messages.map((m) => m.direction).lastIndexOf('OUTBOUND');
  let turn = messages.slice(lastOut + 1).filter((m) => m.direction === 'INBOUND');
  if (!turn.length) turn = messages.filter((m) => m.direction === 'INBOUND').slice(-3);
  return turn
    .map((m) => m.text ?? '')
    .filter(Boolean)
    .join('\n');
}

export interface AssistSuggestion {
  kind: 'faq' | 'canned';
  id: string;
  title: string;
  text: string;
  rich: boolean;
  confidence: number;
}

/** Everything the composer's Assist panel shows for a chat */
export async function conversationAssist(conversationId: string) {
  const conv = await prisma.waConversation.findUnique({
    where: { id: conversationId },
    select: {
      id: true,
      intent: true,
      sentiment: true,
      sentimentScore: true,
      language: true,
      contact: { select: { name: true, profileName: true, phone: true } },
    },
  });
  if (!conv) throw new AppError('Conversation not found', 404, 'WA_CONVERSATION_NOT_FOUND');
  const [messages, settings, index] = await Promise.all([
    threadOf(conversationId),
    prisma.waSettings.findUnique({ where: { id: 'default' }, select: { assistIntents: true } }),
    assistIndex(),
  ]);
  const intents = intentsWith(settings?.assistIntents);
  const intent = conv.intent ? (intents.find((i) => i.key === conv.intent) ?? null) : null;
  const turn = customerTurn(messages);
  const suggestions: AssistSuggestion[] = search(index, turn, 6)
    .slice(0, 4)
    .map((m) => ({
      kind: m.doc.kind,
      id: m.doc.id,
      title: m.doc.title,
      text: m.doc.text,
      rich: m.doc.rich,
      confidence: Math.round(m.confidence * 100) / 100,
    }));
  const language = conv.language ?? detectLanguage(turn);
  const name = conv.contact.name ?? conv.contact.profileName ?? conv.contact.phone ?? null;
  return {
    intent: intent ? { key: intent.key, label: intent.label } : null,
    sentiment: conv.sentiment
      ? { label: conv.sentiment as AssistMood, score: conv.sentimentScore ?? 0 }
      : null,
    language: language ? { code: language, name: LANGUAGE_NAMES[language] ?? language } : null,
    /** What the customer wrote since our last reply: what the browser translates */
    customerTurn: turn.slice(0, 4000),
    /** The recent chat as plain lines, for the browser's own summary */
    transcript: messages
      .filter((m) => m.text?.trim())
      .map((m) => `${m.direction === 'INBOUND' ? 'Customer' : 'Us'}: ${clip(m.text ?? '', 400)}`)
      .join('\n')
      .slice(-6000),
    suggestions,
    summary: summarise(messages, {
      name,
      intent,
      mood: (conv.sentiment as AssistMood | null) ?? null,
    }),
  };
}

/** The intents the console offers (built-in plus the operator's), for the settings screen */
export async function listIntents(): Promise<AssistIntent[]> {
  const settings = await prisma.waSettings.findUnique({
    where: { id: 'default' },
    select: { assistIntents: true },
  });
  return intentsWith(settings?.assistIntents);
}

/**
 * The note left when the bot hands a chat to a person (WaSettings.assistHandoffNote).
 * Never throws: a missing note must not undo the handoff.
 */
export async function noteHandoffSummary(conversationId: string): Promise<void> {
  try {
    const settings = await prisma.waSettings.findUnique({
      where: { id: 'default' },
      select: { assistHandoffNote: true },
    });
    if (settings && settings.assistHandoffNote === false) return;
    const assist = await conversationAssist(conversationId);
    if (!assist.summary.length) return;
    const { createNote } = await import('./whatsapp-notes.service');
    await createNote(
      conversationId,
      null,
      ['Handed over by the bot. Summary:', ...assist.summary.map((l) => `• ${l}`)].join('\n')
    );
  } catch (err) {
    logger.warn(
      `WhatsApp assist: no handoff summary for ${conversationId}: ${(err as Error).message}`
    );
  }
}
