/**
 * WhatsApp Flow designs (Flow JSON) on the Flows page.
 *
 *  - The visual builder's model, its edits, and the design it writes
 *    (buildFlowJson).
 *  - Reading a design back into the builder, only when the builder can edit it
 *    without losing anything (parseFlowJson).
 *  - The builder's own checks (builderProblems), and a check of any design
 *    against the rules Meta documents (checkFlowJson), before it goes up.
 *  - Meta's validation report, grouped by screen (metaProblemsByScreen).
 *
 * The builder writes what the ready-made forms are written in (backend
 * whatsapp-flow-sources): Flow JSON 7.0, questions straight on each screen, and
 * a button that goes on to a later screen or completes the form. Every answer
 * is carried forward screen by screen, so the completion hands all of them
 * over in the submission. `checkFlowJson` follows the backend's
 * flow-json-check.ts, and adds the components only the builder writes.
 *
 * Meta refuses digits in a screen id ("should only consist of alphabets and
 * underscores"), so the ids and answer names made here are spelled in letters:
 * "Screen 2" becomes SCREEN_TWO, a second "phone" becomes phone_two.
 */

import { versionAtLeast } from './flow-markdown';

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

export const FLOW_JSON_VERSION = '7.0';

export const FIELD_KINDS = [
  'heading',
  'subheading',
  'body',
  'caption',
  'rich',
  'image',
  'text',
  'textarea',
  'dropdown',
  'radio',
  'checkbox',
  'chips',
  'date',
  'calendar',
  'optin',
  'photo',
  'document',
] as const;
export type FlowFieldKind = (typeof FIELD_KINDS)[number];

/** Kinds that show text and ask nothing */
export const TEXT_KINDS: ReadonlySet<FlowFieldKind> = new Set([
  'heading',
  'subheading',
  'body',
  'caption',
  'rich',
]);

/** Kinds that show something and ask nothing (text, and an image) */
export const DISPLAY_KINDS: ReadonlySet<FlowFieldKind> = new Set([...TEXT_KINDS, 'image']);

/**
 * Kinds whose answer is files: WhatsApp never lets them ride from screen to
 * screen, so the finished form reads them off their own screen
 * (`${screen.ID.form.name}`).
 */
export const MEDIA_KINDS: ReadonlySet<FlowFieldKind> = new Set(['photo', 'document']);

/** Kinds whose answer is picked from choices */
export const CHOICE_KINDS: ReadonlySet<FlowFieldKind> = new Set([
  'dropdown',
  'radio',
  'checkbox',
  'chips',
]);

/**
 * Kinds that can be shown only when another answer is something: WhatsApp's
 * `If` takes text, questions, choices, dates, opt-ins and images (not a chips
 * selector before Flow JSON 7.1, a calendar or a file picker).
 */
export const CONDITIONAL_KINDS: ReadonlySet<FlowFieldKind> = new Set([
  'heading',
  'subheading',
  'body',
  'caption',
  'image',
  'text',
  'textarea',
  'dropdown',
  'radio',
  'checkbox',
  'date',
  'optin',
]);

/** The answers a condition can read: one value each */
export const CONDITION_SOURCE_KINDS: ReadonlySet<FlowFieldKind> = new Set([
  'dropdown',
  'radio',
  'optin',
]);

/** Each kind's Flow JSON component */
export const COMPONENT: Record<FlowFieldKind, string> = {
  heading: 'TextHeading',
  subheading: 'TextSubheading',
  body: 'TextBody',
  caption: 'TextCaption',
  rich: 'RichText',
  text: 'TextInput',
  textarea: 'TextArea',
  dropdown: 'Dropdown',
  radio: 'RadioButtonsGroup',
  checkbox: 'CheckboxGroup',
  date: 'DatePicker',
  optin: 'OptIn',
  image: 'Image',
  chips: 'ChipsSelector',
  calendar: 'CalendarPicker',
  photo: 'PhotoPicker',
  document: 'DocumentPicker',
};
const KIND_OF: Record<string, FlowFieldKind> = Object.fromEntries(
  Object.entries(COMPONENT).map(([kind, type]) => [type, kind as FlowFieldKind]),
);

/** Meta's limits, from its components reference (the backend's checker has the same) */
export const TEXT_MAX: Partial<Record<FlowFieldKind, number>> = {
  heading: 80,
  subheading: 80,
  body: 4096,
  caption: 409,
  // Meta documents none for a rich text block; a long text is better sent as data
  rich: 20000,
};
export const LABEL_MAX: Partial<Record<FlowFieldKind, number>> = {
  text: 20,
  textarea: 20,
  dropdown: 20,
  radio: 30,
  checkbox: 30,
  date: 40,
  optin: 120,
  chips: 80,
  calendar: 40,
  photo: 80,
  document: 80,
};
export const OPTIONS_RANGE: Partial<Record<FlowFieldKind, readonly [number, number]>> = {
  dropdown: [1, 200],
  radio: [1, 20],
  checkbox: [1, 20],
  chips: [2, 20],
};
/** A chips selector, a calendar's range and a file picker: the line under the label */
export const DESCRIPTION_MAX = 300;
/** A calendar range's title */
export const CALENDAR_TITLE_MAX = 80;
/** Files on one picker, and how big each may be */
export const UPLOADS_MAX = 30;
export const FILE_KB_MAX = 25600;
/** Images on one screen, and each one's size (Meta: up to 300 KB) */
export const IMAGES_PER_SCREEN = 3;
export const IMAGE_MAX_BYTES = 300 * 1024;
/** A menu (NavigationList): its items and their text */
export const MENU_ITEMS_MAX = 20;
export const MENU_TITLE_MAX = 30;
export const MENU_DESCRIPTION_MAX = 20;
export const MENU_METADATA_MAX = 80;
export const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
/** The file kinds a document picker may take (Meta's list) */
export const DOCUMENT_TYPES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'application/pdf', label: 'PDF' },
  { value: 'application/msword', label: 'Word (.doc)' },
  {
    value: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    label: 'Word (.docx)',
  },
  { value: 'application/vnd.ms-excel', label: 'Excel (.xls)' },
  {
    value: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    label: 'Excel (.xlsx)',
  },
  { value: 'application/vnd.ms-powerpoint', label: 'PowerPoint (.ppt)' },
  {
    value: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    label: 'PowerPoint (.pptx)',
  },
  { value: 'text/plain', label: 'Text' },
  { value: 'image/jpeg', label: 'JPEG image' },
  { value: 'image/png', label: 'PNG image' },
  { value: 'image/heic', label: 'HEIC image' },
  { value: 'application/zip', label: 'ZIP' },
  { value: 'video/mp4', label: 'MP4 video' },
];
export const FOOTER_LABEL_MAX = 35;
export const HELPER_MAX = 80;
export const OPTION_TITLE_MAX = 30;
export const OPTION_DESCRIPTION_MAX = 300;
export const TEXTAREA_MAX_LENGTH = 600;
/** Components on one screen, its button included */
export const MAX_COMPONENTS = 50;

export const INPUT_TYPES = ['text', 'number', 'email', 'phone', 'password', 'passcode'] as const;
export type FlowInputType = (typeof INPUT_TYPES)[number];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Meta: letters and underscores, nothing else */
const SCREEN_ID = /^[A-Za-z_]+$/;
const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
/** What a submission already carries: no answer may take its name */
const RESERVED_NAMES = new Set(['flow_token']);

export interface FlowOption {
  id: string;
  title: string;
  description?: string;
  /** The id follows the title as it is typed (a new choice); builder only */
  autoId?: boolean;
}

/** One thing on a screen: a line of text, or a question */
export interface FlowField {
  /** React's key; not part of the design */
  key: string;
  kind: FlowFieldKind;
  /** heading, subheading, body, caption; a rich text block's markdown */
  text?: string;
  /**
   * Text and small print: Meta's markdown is on (`markdown: true`), so
   * **bold**, *italic*, ~~strikethrough~~, lists and links show as formatting
   */
  markdown?: boolean;
  /** A rich text block the design held as one line per item, written back so */
  richLines?: boolean;
  /** A question's answer is listed under this name in the submission */
  name?: string;
  /** The name follows the label as it is typed (a new question); builder only */
  autoName?: boolean;
  label?: string;
  required?: boolean;
  /** Short answer, paragraph and date */
  helper?: string;
  inputType?: FlowInputType;
  minChars?: number;
  maxChars?: number;
  /** Paragraph */
  maxLength?: number;
  /** Dropdown, single choice and checkboxes */
  options?: FlowOption[];
  minSelected?: number;
  maxSelected?: number;
  /** Date, YYYY-MM-DD */
  minDate?: string;
  maxDate?: string;
  /** Chips, a file picker, a calendar range: the line under the label */
  description?: string;
  /** Photos: from the camera, the gallery or either */
  photoSource?: 'camera_gallery' | 'camera' | 'gallery';
  /** Photos and documents: how many (0 to 30), and how big each may be */
  minUploads?: number;
  maxUploads?: number;
  maxFileKb?: number;
  /** Documents: the file kinds taken (all of Meta's list when empty) */
  mimeTypes?: string[];
  /** Calendar: one date, or a range of two */
  calendarMode?: 'single' | 'range';
  /** Calendar range: the two boxes' labels, and a title above them */
  startLabel?: string;
  endLabel?: string;
  calendarTitle?: string;
  /** Calendar: dates that can't be picked, the weekdays that can, and a range's length */
  unavailableDates?: string[];
  includeDays?: string[];
  minDays?: number;
  maxDays?: number;
  /** Image: the picture (base64 JPEG or PNG), what it shows, how it fits */
  src?: string;
  altText?: string;
  scaleType?: 'cover' | 'contain';
  aspectRatio?: number;
  /** Shown only when another answer (on this screen or an earlier one) is this */
  visibleWhen?: { name: string; equals: string } | null;
  /**
   * The choices come from a list kept on the Flows page, handed over by our
   * endpoint when the screen opens (`${data.list_<key>}`), not written here
   */
  listKey?: string;
}

/** A list's data name on a screen */
const listData = (key: string) => `list_${key}`;
/** Whether a design reads choice lists from our endpoint */
const usesLists = (model: FlowModel) =>
  model.screens.some((s) => s.fields.some((f) => CHOICE_KINDS.has(f.kind) && f.listKey));
/** A screen whose choices come from lists: it is asked of the endpoint */
const screenNeedsLists = (s: FlowScreen | undefined) =>
  !!s && s.fields.some((f) => CHOICE_KINDS.has(f.kind) && f.listKey);

/** One item of a menu screen: tapping it goes on to a screen */
export interface FlowMenuItem {
  key: string;
  /** The answer the submission records for this item */
  id: string;
  title: string;
  description?: string;
  metadata?: string;
  /** The screen it goes on to (a later one) */
  next: string;
}

/** A menu screen (WhatsApp's NavigationList): items that each go on to a screen */
export interface FlowMenu {
  /** The submission records the picked item's id under this name */
  name: string;
  label?: string;
  description?: string;
  items: FlowMenuItem[];
}

export interface FlowScreen {
  key: string;
  /** Letters and _, unique; what next-screen links name */
  id: string;
  title: string;
  fields: FlowField[];
  footerLabel: string;
  /** The screen the button goes on to (always a later one); null completes the form */
  next: string | null;
  /** A menu screen: nothing on it but the menu, and no button (`fields` empty, `next` null) */
  menu?: FlowMenu | null;
}

export interface FlowModel {
  screens: FlowScreen[];
}

let keySeq = 0;
/** A key for a new screen, field or choice (React's, never in the design) */
export function newKey(prefix = 'k'): string {
  keySeq += 1;
  return `${prefix}${keySeq}`;
}

export const isInput = (f: FlowField): boolean => !DISPLAY_KINDS.has(f.kind);

const DIGIT_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
];
const COUNT_WORDS = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
];

/** The n-th copy's suffix, in letters: two, three … twenty, then letter codes */
function copySuffix(n: number): string {
  if (n < COUNT_WORDS.length) return COUNT_WORDS[n];
  let s = '';
  for (let k = n; k > 0; k = Math.floor(k / 26)) s = String.fromCharCode(97 + (k % 26)) + s;
  return `n${s}`;
}

/** Lower-case letters and _, digits spelled out ("Line 2" → line_two) */
function slug(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\d/g, (d) => ` ${DIGIT_WORDS[Number(d)]} `)
    .replace(/[^a-z]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/, '');
}

/** A question's answer name from its label, unlike any in `taken`. */
export function nameFromLabel(label: string, taken: ReadonlySet<string>): string {
  const base = slug(label) || 'answer';
  let name = base;
  for (let i = 2; taken.has(name) || RESERVED_NAMES.has(name); i += 1) {
    name = `${base}_${copySuffix(i)}`;
  }
  return name;
}

/** A screen id from its title, in capitals and unlike any in `taken`. */
export function screenIdFromTitle(title: string, taken: ReadonlySet<string>): string {
  const base = (slug(title) || 'screen').toUpperCase();
  let id = base;
  for (let i = 2; taken.has(id) || id === 'SUCCESS'; i += 1) {
    id = `${base}_${copySuffix(i).toUpperCase()}`;
  }
  return id;
}

/** A choice's id from its title, unlike the others' (any characters will do here). */
export function optionIdFromTitle(title: string, taken: ReadonlySet<string>): string {
  const base = slug(title) || 'option';
  let id = base;
  for (let i = 2; taken.has(id); i += 1) id = `${base}_${i}`;
  return id;
}

/** Every answer name in the model, but the one field's */
export function namesTaken(model: FlowModel, exceptKey?: string): Set<string> {
  const names = new Set<string>();
  for (const s of model.screens) {
    for (const f of s.fields) if (f.key !== exceptKey && isInput(f) && f.name) names.add(f.name);
  }
  return names;
}

function choices(titles: string[]): FlowOption[] {
  const taken = new Set<string>();
  return titles.map((title) => {
    const id = optionIdFromTitle(title, taken);
    taken.add(id);
    return { id, title, autoId: true };
  });
}

/** A new thing of this kind for a screen, its answer name unlike any in `taken`. */
export function newField(kind: FlowFieldKind, taken: ReadonlySet<string>): FlowField {
  const key = newKey('f');
  switch (kind) {
    case 'heading':
      return { key, kind, text: 'Heading' };
    case 'subheading':
      return { key, kind, text: 'Subheading' };
    case 'body':
      return { key, kind, text: 'Some text for the customer', markdown: true };
    case 'caption':
      return { key, kind, text: 'Small print', markdown: true };
    case 'rich':
      return {
        key,
        kind,
        text: '## About this\n\nWrite here. **Bold**, *italic*, lists, links and tables all work.',
      };
    case 'image':
      return { key, kind, src: '', altText: '', scaleType: 'contain' };
    default:
      break;
  }
  const label = {
    text: 'Your answer',
    textarea: 'Your message',
    dropdown: 'Choose one',
    radio: 'Choose one',
    checkbox: 'Choose any',
    chips: 'Pick any',
    date: 'Date',
    calendar: 'Pick a date',
    optin: 'Keep me updated on WhatsApp',
    photo: 'Add photos',
    document: 'Add documents',
  }[
    kind as Exclude<FlowFieldKind, 'heading' | 'subheading' | 'body' | 'caption' | 'rich' | 'image'>
  ];
  const field: FlowField = {
    key,
    kind,
    label,
    name: nameFromLabel(label, taken),
    autoName: true,
    required: kind !== 'optin',
  };
  if (kind === 'text') field.inputType = 'text';
  if (CHOICE_KINDS.has(kind)) field.options = choices(['First choice', 'Second choice']);
  if (kind === 'calendar') field.calendarMode = 'single';
  if (kind === 'photo') {
    field.photoSource = 'camera_gallery';
    field.minUploads = 1;
    field.maxUploads = 3;
  }
  if (kind === 'document') {
    field.minUploads = 1;
    field.maxUploads = 1;
    field.mimeTypes = ['application/pdf'];
  }
  return field;
}

/** A form to start from: one screen with one question. */
export function starterModel(): FlowModel {
  return {
    screens: [
      {
        key: newKey('s'),
        id: 'DETAILS',
        title: 'Your details',
        fields: [
          {
            key: newKey('f'),
            kind: 'text',
            name: 'name',
            autoName: true,
            label: 'Your name',
            required: true,
            inputType: 'text',
          },
        ],
        footerLabel: 'Submit',
        next: null,
      },
    ],
  };
}

/** Where a screen goes on to: its button's screen, or each of its menu's items' */
export function screenTargets(screen: FlowScreen): string[] {
  if (screen.menu) return screen.menu.items.map((i) => i.next).filter(Boolean);
  return screen.next ? [screen.next] : [];
}

/**
 * The screens a customer can reach, in the order they are first met: the
 * first, then where each one goes (a menu's items in their order).
 */
export function screenPath(model: FlowModel): FlowScreen[] {
  const byId = new Map(model.screens.map((s) => [s.id, s]));
  const path: FlowScreen[] = [];
  const seen = new Set<string>();
  const visit = (screen: FlowScreen | undefined) => {
    if (!screen || seen.has(screen.id)) return;
    seen.add(screen.id);
    path.push(screen);
    for (const id of screenTargets(screen)) visit(byId.get(id));
  };
  visit(model.screens[0]);
  return path;
}

/** How many reachable screens and menu items go on to each screen */
function waysIn(model: FlowModel): Map<string, number> {
  const ways = new Map<string, number>();
  for (const s of screenPath(model)) {
    for (const id of screenTargets(s)) ways.set(id, (ways.get(id) ?? 0) + 1);
  }
  return ways;
}

/** Each screen goes on to the one after it, and the last completes the form. */
export function isChain(model: FlowModel): boolean {
  return model.screens.every((s, i) => !s.menu && s.next === (model.screens[i + 1]?.id ?? null));
}

/** Link the screens one after the other; the buttons keep their places' labels. */
function rechain(screens: FlowScreen[], labels: string[]): FlowScreen[] {
  return screens.map((s, i) => ({
    ...s,
    next: screens[i + 1]?.id ?? null,
    footerLabel: labels[i] ?? s.footerLabel,
  }));
}

/**
 * The model with a new screen at the end. When the screens run one after the
 * other, the old last screen now goes on to it (its "Submit" becomes
 * "Continue") and the new one completes the form.
 */
export function addScreen(model: FlowModel): { model: FlowModel; key: string } {
  const taken = new Set(model.screens.map((s) => s.id));
  const title = `Screen ${model.screens.length + 1}`;
  const screen: FlowScreen = {
    key: newKey('s'),
    id: screenIdFromTitle(title, taken),
    title,
    fields: [],
    footerLabel: 'Submit',
    next: null,
  };
  const chained = isChain(model);
  const screens = model.screens.map((s, i) =>
    chained && i === model.screens.length - 1
      ? {
          ...s,
          next: screen.id,
          footerLabel: s.footerLabel.trim() === 'Submit' ? 'Continue' : s.footerLabel,
        }
      : s,
  );
  return { model: { screens: [...screens, screen] }, key: screen.key };
}

/** The model without a screen; whatever went on to it goes on to where it went. */
export function removeScreen(model: FlowModel, key: string): FlowModel {
  const gone = model.screens.find((s) => s.key === key);
  if (!gone) return model;
  const chained = isChain(model);
  const labels = model.screens.filter((s) => s.key !== key).map((s) => s.footerLabel);
  // The last screen's own label goes to the screen that is now last
  if (chained && model.screens[model.screens.length - 1]?.key === key && labels.length > 0) {
    labels[labels.length - 1] = gone.footerLabel;
  }
  const rest = model.screens
    .filter((s) => s.key !== key)
    .map((s) => (s.next === gone.id ? { ...s, next: gone.next } : s))
    .map((s) =>
      s.menu?.items.some((i) => i.next === gone.id)
        ? {
            ...s,
            menu: {
              ...s.menu,
              items: s.menu.items.map((i) =>
                i.next === gone.id ? { ...i, next: gone.next ?? '' } : i,
              ),
            },
          }
        : s,
    );
  return { screens: chained ? rechain(rest, labels) : rest };
}

/**
 * The model with a screen moved up (-1) or down (+1). Screens that ran one
 * after the other still do, in the new order, and each place keeps its
 * button's label (the last one's "Submit" stays last).
 */
export function moveScreen(model: FlowModel, key: string, delta: -1 | 1): FlowModel {
  const from = model.screens.findIndex((s) => s.key === key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= model.screens.length) return model;
  const screens = [...model.screens];
  [screens[from], screens[to]] = [screens[to], screens[from]];
  if (!isChain(model)) return { screens };
  return {
    screens: rechain(
      screens,
      model.screens.map((s) => s.footerLabel),
    ),
  };
}

/** The model with a screen's id changed, the links to it too. */
export function renameScreen(model: FlowModel, key: string, id: string): FlowModel {
  const old = model.screens.find((s) => s.key === key)?.id;
  return {
    screens: model.screens.map((s) => ({
      ...s,
      ...(s.key === key ? { id } : {}),
      ...(old !== undefined && s.next === old ? { next: id } : {}),
      ...(old !== undefined && s.menu?.items.some((i) => i.next === old)
        ? {
            menu: {
              ...s.menu,
              items: s.menu.items.map((i) => (i.next === old ? { ...i, next: id } : i)),
            },
          }
        : {}),
    })),
  };
}

/** How an answer is declared on the screens it is carried into */
function dataSpec(field: FlowField): Json {
  if (field.kind === 'calendar' && field.calendarMode === 'range') {
    return {
      type: 'object',
      properties: { 'start-date': { type: 'string' }, 'end-date': { type: 'string' } },
      __example__: { 'start-date': '2026-01-01', 'end-date': '2026-01-07' },
    };
  }
  if (field.kind === 'chips') {
    const first = field.options?.[0]?.id;
    return { type: 'array', items: { type: 'string' }, __example__: first ? [first] : [] };
  }
  if (field.kind === 'checkbox') {
    const first = field.options?.[0]?.id;
    return { type: 'array', items: { type: 'string' }, __example__: first ? [first] : [] };
  }
  if (field.kind === 'optin') return { type: 'boolean', __example__: true };
  const example =
    field.kind === 'date' || field.kind === 'calendar'
      ? '2026-01-31'
      : (field.options?.[0]?.id ?? (field.label?.trim() || 'Example'));
  return { type: 'string', __example__: example };
}

function optionsJson(field: FlowField): Json[] {
  return (field.options ?? []).map((o) => ({
    id: o.id,
    title: o.title.trim(),
    ...(o.description?.trim() ? { description: o.description.trim() } : {}),
  }));
}

function componentJson(field: FlowField): Json {
  const type = COMPONENT[field.kind];
  if (field.kind === 'image') {
    return {
      type,
      src: field.src ?? '',
      ...(field.altText?.trim() ? { 'alt-text': field.altText.trim() } : {}),
      ...(field.scaleType && field.scaleType !== 'contain'
        ? { 'scale-type': field.scaleType }
        : {}),
      ...(field.aspectRatio !== undefined ? { 'aspect-ratio': field.aspectRatio } : {}),
    };
  }
  if (field.kind === 'photo' || field.kind === 'document') {
    const photo = field.kind === 'photo';
    const min = field.minUploads ?? (field.required ? 1 : 0);
    return {
      type,
      name: field.name ?? '',
      label: (field.label ?? '').trim(),
      ...(field.description?.trim() ? { description: field.description.trim() } : {}),
      ...(photo && field.photoSource && field.photoSource !== 'camera_gallery'
        ? { 'photo-source': field.photoSource }
        : {}),
      ...(field.maxFileKb !== undefined ? { 'max-file-size-kb': field.maxFileKb } : {}),
      [photo ? 'min-uploaded-photos' : 'min-uploaded-documents']: min,
      [photo ? 'max-uploaded-photos' : 'max-uploaded-documents']: field.maxUploads ?? UPLOADS_MAX,
      ...(!photo && field.mimeTypes?.length ? { 'allowed-mime-types': field.mimeTypes } : {}),
    };
  }
  if (field.kind === 'calendar') {
    const range = field.calendarMode === 'range';
    const c: Json = {
      type,
      name: field.name ?? '',
      label: range
        ? {
            'start-date': (field.startLabel ?? '').trim() || 'From',
            'end-date': (field.endLabel ?? '').trim() || 'To',
          }
        : (field.label ?? '').trim(),
      required: field.required === true,
    };
    if (range) {
      c.mode = 'range';
      if (field.calendarTitle?.trim()) c.title = field.calendarTitle.trim();
      if (field.description?.trim()) c.description = field.description.trim();
      if (field.minDays !== undefined) c['min-days'] = field.minDays;
      if (field.maxDays !== undefined) c['max-days'] = field.maxDays;
    }
    if (field.helper?.trim()) c['helper-text'] = field.helper.trim();
    if (field.minDate) c['min-date'] = field.minDate;
    if (field.maxDate) c['max-date'] = field.maxDate;
    if (field.unavailableDates?.length) c['unavailable-dates'] = field.unavailableDates;
    if (field.includeDays?.length && field.includeDays.length < 7) {
      c['include-days'] = field.includeDays;
    }
    return c;
  }
  if (field.kind === 'chips') {
    return {
      type,
      name: field.name ?? '',
      label: (field.label ?? '').trim(),
      required: field.required === true,
      'data-source': field.listKey ? `\${data.${listData(field.listKey)}}` : optionsJson(field),
      ...(field.description?.trim() ? { description: field.description.trim() } : {}),
      ...(field.minSelected !== undefined ? { 'min-selected-items': field.minSelected } : {}),
      ...(field.maxSelected !== undefined ? { 'max-selected-items': field.maxSelected } : {}),
    };
  }
  if (field.kind === 'rich') {
    // A design read as one line per item goes back the same way
    const text = field.richLines ? (field.text ?? '') : (field.text ?? '').trim();
    return { type, text: field.richLines ? text.split('\n') : text };
  }
  if (TEXT_KINDS.has(field.kind)) {
    return {
      type,
      text: (field.text ?? '').trim(),
      ...(field.markdown && (field.kind === 'body' || field.kind === 'caption')
        ? { markdown: true }
        : {}),
    };
  }
  const c: Json = {
    type,
    name: field.name ?? '',
    label: (field.label ?? '').trim(),
    required: field.required === true,
  };
  const helper = field.helper?.trim();
  switch (field.kind) {
    case 'text':
      c['input-type'] = field.inputType ?? 'text';
      if (helper) c['helper-text'] = helper;
      if (field.minChars !== undefined) c['min-chars'] = field.minChars;
      if (field.maxChars !== undefined) c['max-chars'] = field.maxChars;
      break;
    case 'textarea':
      if (helper) c['helper-text'] = helper;
      if (field.maxLength !== undefined) c['max-length'] = field.maxLength;
      break;
    case 'dropdown':
    case 'radio':
      c['data-source'] = field.listKey ? `\${data.${listData(field.listKey)}}` : optionsJson(field);
      break;
    case 'checkbox':
      c['data-source'] = field.listKey ? `\${data.${listData(field.listKey)}}` : optionsJson(field);
      if (field.minSelected !== undefined) c['min-selected-items'] = field.minSelected;
      if (field.maxSelected !== undefined) c['max-selected-items'] = field.maxSelected;
      break;
    case 'date':
      if (helper) c['helper-text'] = helper;
      if (field.minDate) c['min-date'] = field.minDate;
      if (field.maxDate) c['max-date'] = field.maxDate;
      break;
    default:
      break;
  }
  return c;
}

/** A menu's pick, as an answer carried on (its items are its choices) */
function menuAnswer(menu: FlowMenu): FlowField {
  return {
    key: `menu-${menu.name}`,
    kind: 'radio',
    name: menu.name,
    options: menu.items.map((i) => ({ id: i.id, title: i.title })),
  };
}

/**
 * What each reachable screen is handed: the answers carried into it (never a
 * file picker's, which WhatsApp won't carry), and the file pickers on screens
 * before it, read again at the end.
 */
function carriedAnswers(model: FlowModel): {
  carried: Map<string, FlowField[]>;
  files: Map<string, Array<{ field: FlowField; screenId: string }>>;
} {
  const byId = new Map(model.screens.map((s) => [s.id, s]));
  const carried = new Map<string, FlowField[]>();
  const files = new Map<string, Array<{ field: FlowField; screenId: string }>>();
  const visit = (
    screen: FlowScreen | undefined,
    given: FlowField[],
    filed: Array<{ field: FlowField; screenId: string }>,
  ) => {
    if (!screen || carried.has(screen.id)) return;
    carried.set(screen.id, given);
    files.set(screen.id, filed);
    const own = screen.fields.filter(isInput);
    const passOn = [
      ...given,
      ...own.filter((f) => !MEDIA_KINDS.has(f.kind)),
      ...(screen.menu ? [menuAnswer(screen.menu)] : []),
    ];
    const filesOn = [
      ...filed,
      ...own
        .filter((f) => MEDIA_KINDS.has(f.kind))
        .map((field) => ({ field, screenId: screen.id })),
    ];
    for (const id of screenTargets(screen)) visit(byId.get(id), passOn, filesOn);
  };
  visit(model.screens[0], [], []);
  return { carried, files };
}

/** The condition an `If` shows a component on, reading an answer of this screen or carried in */
function conditionFor(
  when: { name: string; equals: string },
  own: FlowField[],
  carried: FlowField[],
): string | null {
  const source = own.find((f) => f.name === when.name) ?? carried.find((f) => f.name === when.name);
  if (!source) return null;
  const ref = own.some((f) => f.name === when.name)
    ? `\${form.${when.name}}`
    : `\${data.${when.name}}`;
  if (source.kind === 'optin') return when.equals === 'false' ? `!${ref}` : ref;
  return `${ref} == '${when.equals.replace(/'/g, '')}'`;
}

/**
 * The design for a builder model.
 *
 * Each screen declares (`data`) every answer given on the screens before it on
 * the customer's way through, and its button passes them all on with its own
 * (`${data.x}` and `${form.x}`): the last screen's completion is the submission.
 * A file picker's answer is never passed on (WhatsApp refuses it in a
 * navigation): the completion reads it off its screen, `${screen.ID.form.x}`.
 * A menu screen's items each pass the answers on, and which item was picked.
 */
export function buildFlowJson(model: FlowModel): Json {
  const { carried: carriedInto, files: filesBefore } = carriedAnswers(model);
  const live = usesLists(model);
  const byId = new Map(model.screens.map((s) => [s.id, s]));
  /** Going on to a screen with lists asks the endpoint for it (`__next` names it) */
  const goTo = (target: string, payload: Json): Json =>
    live && screenNeedsLists(byId.get(target))
      ? { name: 'data_exchange', payload: { ...payload, __next: target } }
      : { name: 'navigate', next: { type: 'screen', name: target }, payload };
  return {
    version: FLOW_JSON_VERSION,
    ...(live
      ? {
          data_api_version: '3.0',
          routing_model: Object.fromEntries(model.screens.map((s) => [s.id, screenTargets(s)])),
        }
      : {}),
    screens: model.screens.map((screen) => {
      const lists = live
        ? [
            ...new Set(
              screen.fields
                .filter((f) => CHOICE_KINDS.has(f.kind) && f.listKey)
                .map((f) => f.listKey as string),
            ),
          ]
        : [];
      const listSpecs = Object.fromEntries(
        lists.map((key) => [
          listData(key),
          {
            type: 'array',
            items: {
              type: 'object',
              properties: { id: { type: 'string' }, title: { type: 'string' } },
            },
            __example__: [{ id: 'example', title: 'Example' }],
          },
        ]),
      );
      const carried = carriedInto.get(screen.id) ?? [];
      const own = screen.fields.filter(isInput);
      const passed = [
        ...carried.map((f) => [f.name ?? '', `\${data.${f.name}}`]),
        ...own
          .filter((f) => !MEDIA_KINDS.has(f.kind))
          .map((f) => [f.name ?? '', `\${form.${f.name}}`]),
      ];
      const data =
        carried.length > 0 || lists.length > 0
          ? {
              data: {
                ...Object.fromEntries(carried.map((f) => [f.name ?? '', dataSpec(f)])),
                ...listSpecs,
              },
            }
          : {};
      if (screen.menu) {
        const menu = screen.menu;
        return {
          id: screen.id,
          title: screen.title.trim(),
          ...data,
          layout: {
            type: 'SingleColumnLayout',
            children: [
              {
                type: 'NavigationList',
                name: menu.name,
                ...(menu.label?.trim() ? { label: menu.label.trim() } : {}),
                ...(menu.description?.trim() ? { description: menu.description.trim() } : {}),
                'list-items': menu.items.map((item) => ({
                  id: item.id,
                  'main-content': {
                    title: item.title.trim(),
                    ...(item.description?.trim() ? { description: item.description.trim() } : {}),
                    ...(item.metadata?.trim() ? { metadata: item.metadata.trim() } : {}),
                  },
                  'on-click-action': goTo(
                    item.next,
                    Object.fromEntries([...passed, [menu.name, item.id]]),
                  ),
                })),
              },
            ],
          },
        };
      }
      const payload = Object.fromEntries(passed);
      const completion = Object.fromEntries([
        ...passed,
        ...(filesBefore.get(screen.id) ?? []).map(({ field, screenId }) => [
          field.name ?? '',
          `\${screen.${screenId}.form.${field.name}}`,
        ]),
        ...own
          .filter((f) => MEDIA_KINDS.has(f.kind))
          .map((f) => [f.name ?? '', `\${form.${f.name}}`]),
      ]);
      return {
        id: screen.id,
        title: screen.title.trim(),
        ...(screen.next ? {} : { terminal: true }),
        ...data,
        layout: {
          type: 'SingleColumnLayout',
          children: [
            ...screen.fields.map((f) => {
              const component = componentJson(f);
              const condition = f.visibleWhen ? conditionFor(f.visibleWhen, own, carried) : null;
              return condition ? { type: 'If', condition, then: [component] } : component;
            }),
            {
              type: 'Footer',
              label: screen.footerLabel.trim(),
              'on-click-action': screen.next
                ? goTo(screen.next, payload)
                : { name: 'complete', payload: completion },
            },
          ],
        },
      };
    }),
  };
}

/** A problem with the builder's model, pinned to the screen and field it is about. */
export interface BuilderProblem {
  screenKey?: string;
  fieldKey?: string;
  message: string;
}

/** What stops the model from becoming a design Meta accepts; empty when nothing does. */
export function builderProblems(model: FlowModel): BuilderProblem[] {
  if (model.screens.length === 0) return [{ message: 'Add a screen' }];
  const problems: BuilderProblem[] = [];
  const ids = new Map<string, number>();
  model.screens.forEach((s) => ids.set(s.id, (ids.get(s.id) ?? 0) + 1));
  const onPath = new Set(screenPath(model).map((s) => s.id));
  const waysInMap = waysIn(model);
  const { carried: carriedInto } = carriedAnswers(model);
  const names = new Map<string, number>();
  for (const s of model.screens) {
    for (const f of s.fields) {
      if (isInput(f) && f.name) names.set(f.name, (names.get(f.name) ?? 0) + 1);
    }
    if (s.menu?.name) names.set(s.menu.name, (names.get(s.menu.name) ?? 0) + 1);
  }

  model.screens.forEach((s, index) => {
    const at = (message: string, fieldKey?: string) =>
      problems.push({ screenKey: s.key, ...(fieldKey ? { fieldKey } : {}), message });
    if (!SCREEN_ID.test(s.id)) {
      at('The screen id takes letters and _ only (no digits or spaces)');
    } else if (s.id.toUpperCase() === 'SUCCESS') at('SUCCESS is a name WhatsApp keeps for itself');
    if ((ids.get(s.id) ?? 0) > 1) at(`Another screen is also called ${s.id}`);
    if (!s.title.trim()) at('The screen needs a title');
    if (s.menu) {
      // A menu screen has no button
    } else if (!s.footerLabel.trim()) at('The button at the bottom needs a label');
    else if (s.footerLabel.trim().length > FOOTER_LABEL_MAX) {
      at(`The button shows ${FOOTER_LABEL_MAX} characters at most`);
    }
    if (s.next !== null) {
      const target = model.screens.findIndex((t) => t.id === s.next);
      if (target < 0) at(`It goes on to ${s.next}, which isn't a screen of this form`);
      else if (target <= index) at('It can only go on to a screen further down');
    }
    if (!onPath.has(s.id)) at('No screen goes on to it, so no customer would ever see it');
    if (index > 0 && (waysInMap.get(s.id) ?? 0) > 1) {
      at('More than one screen or menu item goes on to it: give each path its own screen');
    }

    // A menu screen: the menu alone, no button (WhatsApp's NavigationList)
    if (s.menu) {
      const m = s.menu;
      if (!FIELD_NAME.test(m.name)) {
        at("The menu's answer name takes letters, digits and _, starting with a letter");
      } else if ((names.get(m.name) ?? 0) > 1) at(`Another answer is also called "${m.name}"`);
      if ((m.label ?? '').trim().length > 80) at('The menu title shows 80 characters at most');
      if ((m.description ?? '').trim().length > DESCRIPTION_MAX) {
        at(`The menu's description is ${DESCRIPTION_MAX} characters at most`);
      }
      if (m.items.length < 1 || m.items.length > MENU_ITEMS_MAX) {
        at(`A menu has 1 to ${MENU_ITEMS_MAX} items`);
      }
      const itemIds = new Set<string>();
      m.items.forEach((item, i) => {
        const n = i + 1;
        if (!item.title.trim()) at(`Item ${n} needs a title`);
        else if (item.title.trim().length > MENU_TITLE_MAX) {
          at(`Item ${n}: the title shows ${MENU_TITLE_MAX} characters at most`);
        }
        if ((item.description ?? '').trim().length > MENU_DESCRIPTION_MAX) {
          at(`Item ${n}: the line under it shows ${MENU_DESCRIPTION_MAX} characters at most`);
        }
        if ((item.metadata ?? '').trim().length > MENU_METADATA_MAX) {
          at(`Item ${n}: the small print shows ${MENU_METADATA_MAX} characters at most`);
        }
        if (!item.id || itemIds.has(item.id)) at(`Item ${n} is the same as another`);
        itemIds.add(item.id);
        const target = model.screens.findIndex((x) => x.id === item.next);
        if (!item.next) at(`Item ${n} goes nowhere: pick the screen it opens`);
        else if (target < 0)
          at(`Item ${n} goes on to ${item.next}, which isn't a screen of this form`);
        else if (target <= index) at(`Item ${n} can only go on to a screen further down`);
      });
      return;
    }

    // What WhatsApp allows on one screen
    const count = (kind: FlowFieldKind) => s.fields.filter((f) => f.kind === kind).length;
    if (count('photo') > 1) at('One photo picker per screen');
    if (count('document') > 1) at('One document picker per screen');
    if (count('photo') > 0 && count('document') > 0) {
      at("A photo picker and a document picker can't share a screen");
    }
    if (count('image') > IMAGES_PER_SCREEN) at(`${IMAGES_PER_SCREEN} images per screen at most`);
    // A rich text block shares its screen with nothing but the button (Meta)
    if (s.fields.length > 1) {
      for (const f of s.fields.filter((x) => x.kind === 'rich')) {
        at(
          'A rich text block must be the only thing on its screen (the button aside): move the rest to another screen',
          f.key,
        );
      }
    }
    if (s.fields.length + 1 > MAX_COMPONENTS) {
      at(`A screen holds ${MAX_COMPONENTS - 1} things at most`);
    }

    s.fields.forEach((f, fieldIndex) => {
      const fat = (message: string) => at(message, f.key);
      // Shown only when an earlier answer (this screen's, or carried in) is something
      if (f.visibleWhen) {
        const when = f.visibleWhen;
        const before = [
          ...(carriedInto.get(s.id) ?? []),
          ...s.fields.slice(0, fieldIndex).filter(isInput),
        ];
        const source = before.find((x) => x.name === when.name);
        if (!CONDITIONAL_KINDS.has(f.kind)) fat("This can't be shown only sometimes");
        else if (!source || !CONDITION_SOURCE_KINDS.has(source.kind)) {
          fat('Shown only when: pick a dropdown, single choice or opt-in above it');
        } else if (
          source.kind === 'optin'
            ? !['true', 'false'].includes(when.equals)
            : !(source.options ?? []).some((o) => o.id === when.equals)
        ) {
          fat('Shown only when: pick one of its answers');
        }
      }
      if (f.kind === 'image') {
        if (!f.src) fat('Choose a picture (JPEG or PNG)');
        else if (Math.floor((f.src.length * 3) / 4) > IMAGE_MAX_BYTES) {
          fat('The picture is over 300 KB: use a smaller one');
        }
        if (
          f.aspectRatio !== undefined &&
          !(typeof f.aspectRatio === 'number' && f.aspectRatio > 0 && f.aspectRatio <= 10)
        ) {
          fat('Width to height: a number above 0 (1 is square, 1.78 is 16:9)');
        }
        return;
      }
      if (TEXT_KINDS.has(f.kind)) {
        const text = (f.text ?? '').trim();
        const max = TEXT_MAX[f.kind] ?? 0;
        if (!text) fat('Write the text');
        else if (text.length > max) fat(`${text.length} characters, ${max} at most`);
        return;
      }
      const name = f.name ?? '';
      if (!FIELD_NAME.test(name)) {
        fat('The answer name takes letters, digits and _, starting with a letter');
      } else if (RESERVED_NAMES.has(name)) fat(`"${name}" is a name WhatsApp keeps for itself`);
      if ((names.get(name) ?? 0) > 1) fat(`Another question's answer is also called "${name}"`);
      const label = (f.label ?? '').trim();
      const labelMax = LABEL_MAX[f.kind] ?? 0;
      // A calendar range is labelled by its two dates
      if (f.kind === 'calendar' && f.calendarMode === 'range') {
        // checked below
      } else if (!label) fat('The question needs a label');
      else if (label.length > labelMax) fat(`The label shows ${labelMax} characters at most`);
      if ((f.helper ?? '').trim().length > HELPER_MAX) {
        fat(`The hint shows ${HELPER_MAX} characters at most`);
      }
      if (f.kind === 'text') {
        const { minChars: min, maxChars: max } = f;
        if (min !== undefined && (!Number.isInteger(min) || min < 0)) {
          fat('Fewest characters: a whole number, 0 or more');
        }
        if (max !== undefined && (!Number.isInteger(max) || max < 1)) {
          fat('Most characters: a whole number, 1 or more');
        }
        if (min !== undefined && max !== undefined && min > max) {
          fat('Fewest characters is more than most characters');
        }
      }
      if (f.kind === 'textarea' && f.maxLength !== undefined) {
        if (
          !Number.isInteger(f.maxLength) ||
          f.maxLength < 1 ||
          f.maxLength > TEXTAREA_MAX_LENGTH
        ) {
          fat(`Most characters: 1 to ${TEXTAREA_MAX_LENGTH}`);
        }
      }
      if (CHOICE_KINDS.has(f.kind)) {
        const options = f.options ?? [];
        const [low, high] = OPTIONS_RANGE[f.kind] ?? [1, 20];
        if (options.length < low || options.length > high) fat(`${low} to ${high} choices`);
        const optionIds = new Set<string>();
        options.forEach((o, i) => {
          if (!o.title.trim()) fat(`Choice ${i + 1} needs text`);
          else if (o.title.trim().length > OPTION_TITLE_MAX) {
            fat(`Choice ${i + 1} shows ${OPTION_TITLE_MAX} characters at most`);
          }
          if ((o.description ?? '').trim().length > OPTION_DESCRIPTION_MAX) {
            fat(`Choice ${i + 1}'s description is ${OPTION_DESCRIPTION_MAX} characters at most`);
          }
          if (!o.id || optionIds.has(o.id)) fat(`Choice ${i + 1} is the same as another`);
          optionIds.add(o.id);
        });
        if (f.kind === 'checkbox' || f.kind === 'chips') {
          const { minSelected: min, maxSelected: max } = f;
          const fits = (n: number | undefined) =>
            n === undefined || (Number.isInteger(n) && n >= 1 && n <= Math.max(options.length, 1));
          if (!fits(min)) fat(`Fewest ticks: 1 to ${options.length}`);
          if (!fits(max)) fat(`Most ticks: 1 to ${options.length}`);
          if (min !== undefined && max !== undefined && min > max) {
            fat('Fewest ticks is more than most ticks');
          }
        }
      }
      if (f.kind === 'date') {
        if (f.minDate && !DAY.test(f.minDate)) fat('The earliest date is not a date');
        if (f.maxDate && !DAY.test(f.maxDate)) fat('The latest date is not a date');
        if (f.minDate && f.maxDate && f.minDate > f.maxDate) {
          fat('The earliest date is after the latest');
        }
      }
      if (f.kind === 'photo' || f.kind === 'document') {
        const min = f.minUploads ?? 0;
        const max = f.maxUploads ?? UPLOADS_MAX;
        if (!Number.isInteger(min) || min < 0 || min > UPLOADS_MAX) {
          fat(`Fewest files: 0 to ${UPLOADS_MAX}`);
        }
        if (!Number.isInteger(max) || max < 1 || max > UPLOADS_MAX) {
          fat(`Most files: 1 to ${UPLOADS_MAX}`);
        }
        if (min > max) fat('Fewest files is more than most files');
        if (
          f.maxFileKb !== undefined &&
          (!Number.isInteger(f.maxFileKb) || f.maxFileKb < 1 || f.maxFileKb > FILE_KB_MAX)
        ) {
          fat(`Largest file: 1 to ${FILE_KB_MAX} KB`);
        }
        if ((f.description ?? '').trim().length > DESCRIPTION_MAX) {
          fat(`The line under it is ${DESCRIPTION_MAX} characters at most`);
        }
      }
      if (f.kind === 'chips' && (f.description ?? '').trim().length > DESCRIPTION_MAX) {
        fat(`The line under it is ${DESCRIPTION_MAX} characters at most`);
      }
      if (f.kind === 'calendar') {
        if (f.calendarMode === 'range') {
          const a = (f.startLabel ?? '').trim();
          const b = (f.endLabel ?? '').trim();
          if (!a || !b) fat('Both dates need a label');
          else if (a.length > 40 || b.length > 40)
            fat('Each date label shows 40 characters at most');
          if ((f.calendarTitle ?? '').trim().length > CALENDAR_TITLE_MAX) {
            fat(`The title shows ${CALENDAR_TITLE_MAX} characters at most`);
          }
          if ((f.description ?? '').trim().length > DESCRIPTION_MAX) {
            fat(`The line under it is ${DESCRIPTION_MAX} characters at most`);
          }
          const okDays = (n: number | undefined) =>
            n === undefined || (Number.isInteger(n) && n >= 1);
          if (!okDays(f.minDays) || !okDays(f.maxDays))
            fat('Days in the range: whole numbers, 1 or more');
          if (f.minDays !== undefined && f.maxDays !== undefined && f.minDays > f.maxDays) {
            fat('The shortest range is longer than the longest');
          }
        }
        if (f.minDate && !DAY.test(f.minDate)) fat('The earliest date is not a date');
        if (f.maxDate && !DAY.test(f.maxDate)) fat('The latest date is not a date');
        if (f.minDate && f.maxDate && f.minDate > f.maxDate) {
          fat('The earliest date is after the latest');
        }
        if ((f.unavailableDates ?? []).some((d) => !DAY.test(d))) {
          fat("Dates that can't be picked: YYYY-MM-DD, one per entry");
        }
        if (f.includeDays && f.includeDays.length === 0) fat('Pick at least one weekday');
      }
    });
  });
  return problems;
}

const TOP_KEYS = new Set(['version', 'screens', 'data_api_version', 'routing_model']);
const LIST_SOURCE = /^\$\{data\.list_([a-z][a-z_]{0,39})\}$/;
const SCREEN_KEYS = new Set(['id', 'title', 'terminal', 'data', 'layout']);
const PROPS: Record<string, ReadonlySet<string>> = {
  TextHeading: new Set(['type', 'text']),
  TextSubheading: new Set(['type', 'text']),
  TextBody: new Set(['type', 'text', 'markdown']),
  TextCaption: new Set(['type', 'text', 'markdown']),
  RichText: new Set(['type', 'text']),
  TextInput: new Set([
    'type',
    'name',
    'label',
    'required',
    'input-type',
    'helper-text',
    'min-chars',
    'max-chars',
  ]),
  TextArea: new Set(['type', 'name', 'label', 'required', 'helper-text', 'max-length']),
  Dropdown: new Set(['type', 'name', 'label', 'required', 'data-source']),
  RadioButtonsGroup: new Set(['type', 'name', 'label', 'required', 'data-source']),
  CheckboxGroup: new Set([
    'type',
    'name',
    'label',
    'required',
    'data-source',
    'min-selected-items',
    'max-selected-items',
  ]),
  DatePicker: new Set(['type', 'name', 'label', 'required', 'helper-text', 'min-date', 'max-date']),
  OptIn: new Set(['type', 'name', 'label', 'required']),
  Footer: new Set(['type', 'label', 'on-click-action']),
  Image: new Set(['type', 'src', 'alt-text', 'scale-type', 'aspect-ratio']),
  PhotoPicker: new Set([
    'type',
    'name',
    'label',
    'description',
    'photo-source',
    'max-file-size-kb',
    'min-uploaded-photos',
    'max-uploaded-photos',
  ]),
  DocumentPicker: new Set([
    'type',
    'name',
    'label',
    'description',
    'max-file-size-kb',
    'min-uploaded-documents',
    'max-uploaded-documents',
    'allowed-mime-types',
  ]),
  CalendarPicker: new Set([
    'type',
    'name',
    'label',
    'required',
    'mode',
    'title',
    'description',
    'helper-text',
    'min-date',
    'max-date',
    'unavailable-dates',
    'include-days',
    'min-days',
    'max-days',
  ]),
  ChipsSelector: new Set([
    'type',
    'name',
    'label',
    'required',
    'data-source',
    'description',
    'min-selected-items',
    'max-selected-items',
  ]),
};

/** An `If` the builder writes: `${form.x} == 'y'`, `${data.x}`, `!${form.x}` */
function readCondition(condition: unknown): { name: string; equals: string } | null {
  if (typeof condition !== 'string') return null;
  let m = /^\$\{(?:form|data)\.([A-Za-z][A-Za-z0-9_]*)\} == '([^']*)'$/.exec(condition);
  if (m) return { name: m[1], equals: m[2] };
  m = /^(!?)\$\{(?:form|data)\.([A-Za-z][A-Za-z0-9_]*)\}$/.exec(condition);
  if (m) return { name: m[2], equals: m[1] ? 'false' : 'true' };
  return null;
}

const stringList = (v: unknown): string[] | null =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : null;

const literal = (v: unknown): v is string => typeof v === 'string' && !v.includes('${');
const intOrUndefined = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) ? v : undefined;

/** Equal as data: the same keys holding the same values, in any order. */
function sameJson(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => sameJson(v, b[i]))
    );
  }
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => k in b && sameJson(a[k], b[k]));
  }
  return a === b;
}

export type ParsedDesign = { ok: true; model: FlowModel } | { ok: false; reason: string };

/**
 * A design as a builder model, when the builder can edit it without losing a
 * thing: the components and settings it draws, buttons that go on to a later
 * screen or complete, and answers passed along exactly as it would pass them.
 * Anything else (an endpoint, conditions, images, answers renamed on the way)
 * stays in the JSON editor, and `reason` says why.
 */
export function parseFlowJson(design: unknown): ParsedDesign {
  const no = (reason: string): ParsedDesign => ({ ok: false, reason });
  if (!isObj(design)) return no('it is not a Flow design');
  // Only the endpoint part the builder writes: choice lists (checked whole below)
  if (
    ('data_api_version' in design || 'routing_model' in design) &&
    !(design.data_api_version === '3.0' && JSON.stringify(design).includes('"${data.list_'))
  ) {
    return no('it asks an endpoint for its screens (a dynamic flow)');
  }
  const extraTop = Object.keys(design).filter((k) => !TOP_KEYS.has(k));
  if (extraTop.length > 0) return no(`it uses ${extraTop.join(', ')}`);
  const rawScreens = Array.isArray(design.screens) ? design.screens : [];
  if (rawScreens.length === 0) return no('it has no screens');

  const screens: FlowScreen[] = [];
  for (const raw of rawScreens) {
    if (!isObj(raw)) return no('a screen is not an object');
    const id = String(raw.id ?? '');
    const where = `screen ${id || screens.length + 1}`;
    const extra = Object.keys(raw).filter((k) => !SCREEN_KEYS.has(k));
    if (extra.length > 0) return no(`${where} uses ${extra.join(', ')}`);
    if (raw.title !== undefined && !literal(raw.title)) return no(`${where}'s title shows data`);
    const layout = isObj(raw.layout) ? raw.layout : null;
    if (!layout || layout.type !== 'SingleColumnLayout' || !Array.isArray(layout.children)) {
      return no(`${where} has a layout the builder doesn't draw`);
    }
    const extraLayout = Object.keys(layout).filter((k) => k !== 'type' && k !== 'children');
    if (extraLayout.length > 0) return no(`${where}'s layout uses ${extraLayout.join(', ')}`);

    // A menu screen: its NavigationList alone
    const only =
      layout.children.length === 1 && isObj(layout.children[0]) ? layout.children[0] : null;
    if (only && only.type === 'NavigationList') {
      const extraNav = Object.keys(only).filter(
        (k) => !['type', 'name', 'label', 'description', 'list-items'].includes(k),
      );
      if (extraNav.length > 0) return no(`${where}'s menu uses ${extraNav.join(', ')}`);
      if (typeof only.name !== 'string' || !Array.isArray(only['list-items'])) {
        return no(`${where}'s menu takes its items from data`);
      }
      const items: FlowMenuItem[] = [];
      for (const item of only['list-items']) {
        const main = isObj(item) && isObj(item['main-content']) ? item['main-content'] : null;
        const click =
          isObj(item) && isObj(item['on-click-action']) ? item['on-click-action'] : null;
        // Asked of the endpoint (its screen reads lists): `__next` names it
        const asked =
          click?.name === 'data_exchange' &&
          isObj(click.payload) &&
          typeof click.payload.__next === 'string'
            ? { type: 'screen', name: click.payload.__next }
            : null;
        const to = asked ?? (click && isObj(click.next) ? click.next : null);
        if (
          !isObj(item) ||
          typeof item.id !== 'string' ||
          !main ||
          !literal(main.title) ||
          !click ||
          (click.name !== 'navigate' && !asked) ||
          !to ||
          to.type !== 'screen' ||
          typeof to.name !== 'string' ||
          Object.keys(item).some((k) => !['id', 'main-content', 'on-click-action'].includes(k)) ||
          Object.keys(main).some((k) => !['title', 'description', 'metadata'].includes(k))
        ) {
          return no(`${where}'s menu has an item the builder can't read`);
        }
        items.push({
          key: newKey('m'),
          id: item.id,
          title: main.title,
          ...(literal(main.description) ? { description: main.description } : {}),
          ...(literal(main.metadata) ? { metadata: main.metadata } : {}),
          next: to.name,
        });
      }
      screens.push({
        key: newKey('s'),
        id,
        title: typeof raw.title === 'string' ? raw.title : '',
        fields: [],
        footerLabel: '',
        next: null,
        menu: {
          name: only.name,
          ...(literal(only.label) ? { label: only.label } : {}),
          ...(literal(only.description) ? { description: only.description } : {}),
          items,
        },
      });
      continue;
    }

    const fields: FlowField[] = [];
    let footer: Json | null = null;
    for (const child of layout.children) {
      if (!isObj(child)) return no(`${where} has something that is not a component`);
      // Shown only sometimes: the builder's If holds one component and no else
      let c: Json = child;
      let when: FlowField['visibleWhen'] = null;
      if (child.type === 'If') {
        const keys = Object.keys(child).filter((k) => !['type', 'condition', 'then'].includes(k));
        const then = Array.isArray(child.then) ? child.then : [];
        when = readCondition(child.condition);
        if (keys.length > 0 || then.length !== 1 || !isObj(then[0]) || !when) {
          return no(`${where} shows something on a condition the builder doesn't write`);
        }
        c = then[0];
      }
      const pushField = (f: FlowField) => fields.push(when ? { ...f, visibleWhen: when } : f);
      const type = String(c.type ?? '');
      const allowed = PROPS[type];
      if (!allowed) return no(`${where} uses ${type || 'an unnamed component'}`);
      const unknown = Object.keys(c).filter((k) => !allowed.has(k));
      if (unknown.length > 0) return no(`${where}'s ${type} uses ${unknown.join(', ')}`);
      if (type === 'Footer') {
        if (footer) return no(`${where} has two footers`);
        footer = c;
        continue;
      }
      if (footer) return no(`${where} has something after its footer`);
      const kind = KIND_OF[type];
      if (kind === 'image') {
        if (!literal(c.src) || !c.src) return no(`${where}'s Image shows data or nothing`);
        pushField({
          key: newKey('f'),
          kind,
          src: c.src,
          ...(literal(c['alt-text']) ? { altText: c['alt-text'] } : {}),
          scaleType: c['scale-type'] === 'cover' ? 'cover' : 'contain',
          ...(typeof c['aspect-ratio'] === 'number' ? { aspectRatio: c['aspect-ratio'] } : {}),
        });
        continue;
      }
      if (kind === 'photo' || kind === 'document') {
        const photo = kind === 'photo';
        if (typeof c.name !== 'string' || !literal(c.label)) {
          return no(`${where}'s ${type} has a name or label the builder can't read`);
        }
        const mime = c['allowed-mime-types'];
        if (mime !== undefined && !stringList(mime)) return no(`${where}'s ${type} file kinds`);
        const min = intOrUndefined(c[photo ? 'min-uploaded-photos' : 'min-uploaded-documents']);
        pushField({
          key: newKey('f'),
          kind,
          name: c.name,
          label: c.label,
          required: (min ?? 0) > 0,
          ...(literal(c.description) ? { description: c.description } : {}),
          ...(photo
            ? {
                photoSource: (['camera', 'gallery'].includes(String(c['photo-source']))
                  ? c['photo-source']
                  : 'camera_gallery') as FlowField['photoSource'],
              }
            : {}),
          minUploads: min ?? 0,
          maxUploads:
            intOrUndefined(c[photo ? 'max-uploaded-photos' : 'max-uploaded-documents']) ??
            UPLOADS_MAX,
          ...(intOrUndefined(c['max-file-size-kb']) !== undefined
            ? { maxFileKb: intOrUndefined(c['max-file-size-kb']) }
            : {}),
          ...(stringList(mime) ? { mimeTypes: stringList(mime) as string[] } : {}),
        });
        continue;
      }
      if (kind === 'calendar') {
        if (typeof c.name !== 'string') return no(`${where}'s CalendarPicker has no name`);
        const range = c.mode === 'range';
        const label = c.label;
        if (range) {
          if (!isObj(label) || !literal(label['start-date']) || !literal(label['end-date'])) {
            return no(`${where}'s CalendarPicker range labels can't be read`);
          }
        } else if (!literal(label)) return no(`${where}'s CalendarPicker label shows data`);
        for (const k of ['min-date', 'max-date'] as const) {
          if (k in c && !(typeof c[k] === 'string' && DAY.test(c[k] as string))) {
            return no(`${where}'s CalendarPicker ${k} is not a YYYY-MM-DD date`);
          }
        }
        pushField({
          key: newKey('f'),
          kind,
          name: c.name,
          required: c.required === true,
          calendarMode: range ? 'range' : 'single',
          ...(range && isObj(label)
            ? {
                startLabel: String(label['start-date']),
                endLabel: String(label['end-date']),
                label: '',
              }
            : { label: String(label) }),
          ...(literal(c.title) ? { calendarTitle: c.title } : {}),
          ...(literal(c.description) ? { description: c.description } : {}),
          ...(literal(c['helper-text']) ? { helper: c['helper-text'] } : {}),
          ...(typeof c['min-date'] === 'string' ? { minDate: c['min-date'] } : {}),
          ...(typeof c['max-date'] === 'string' ? { maxDate: c['max-date'] } : {}),
          ...(stringList(c['unavailable-dates'])
            ? { unavailableDates: stringList(c['unavailable-dates']) as string[] }
            : {}),
          ...(stringList(c['include-days'])
            ? { includeDays: stringList(c['include-days']) as string[] }
            : {}),
          ...(intOrUndefined(c['min-days']) !== undefined
            ? { minDays: intOrUndefined(c['min-days']) }
            : {}),
          ...(intOrUndefined(c['max-days']) !== undefined
            ? { maxDays: intOrUndefined(c['max-days']) }
            : {}),
        });
        continue;
      }
      if (kind === 'rich') {
        const text = c.text;
        if (literal(text)) {
          pushField({ key: newKey('f'), kind, text });
        } else if (
          Array.isArray(text) &&
          text.length > 0 &&
          text.every((line) => literal(line) && !line.includes('\n'))
        ) {
          pushField({ key: newKey('f'), kind, text: text.join('\n'), richLines: true });
        } else {
          return no(`${where}'s RichText shows data, or paragraphs the builder would merge`);
        }
        continue;
      }
      if (TEXT_KINDS.has(kind)) {
        if (!literal(c.text)) return no(`${where}'s ${type} shows data rather than text`);
        if ('markdown' in c && typeof c.markdown !== 'boolean') {
          return no(`${where}'s ${type} has a markdown setting that is not true or false`);
        }
        pushField({
          key: newKey('f'),
          kind,
          text: c.text,
          ...(c.markdown === true ? { markdown: true } : {}),
        });
        continue;
      }
      if (typeof c.name !== 'string' || !literal(c.label)) {
        return no(`${where}'s ${type} has a name or label the builder can't read`);
      }
      const field: FlowField = {
        key: newKey('f'),
        kind,
        name: c.name,
        label: c.label,
        required: c.required === true,
      };
      if ('helper-text' in c) {
        if (!literal(c['helper-text'])) return no(`${where}'s ${type} hint shows data`);
        field.helper = c['helper-text'];
      }
      if (kind === 'text') {
        const inputType = String(c['input-type'] ?? 'text');
        if (!(INPUT_TYPES as readonly string[]).includes(inputType)) {
          return no(`${where}'s ${type} is a ${inputType} input`);
        }
        field.inputType = inputType as FlowInputType;
        field.minChars = intOrUndefined(c['min-chars']);
        field.maxChars = intOrUndefined(c['max-chars']);
      }
      if (kind === 'textarea') field.maxLength = intOrUndefined(c['max-length']);
      const listSource =
        typeof c['data-source'] === 'string' ? LIST_SOURCE.exec(c['data-source']) : null;
      if (CHOICE_KINDS.has(kind) && listSource) {
        field.listKey = listSource[1];
        field.options = [];
        if (kind === 'checkbox' || kind === 'chips') {
          field.minSelected = intOrUndefined(c['min-selected-items']);
          field.maxSelected = intOrUndefined(c['max-selected-items']);
        }
        if (kind === 'chips' && literal(c.description)) field.description = c.description;
      } else if (CHOICE_KINDS.has(kind)) {
        const source = c['data-source'];
        if (!Array.isArray(source)) return no(`${where}'s ${type} takes its choices from data`);
        const options: FlowOption[] = [];
        for (const o of source) {
          if (!isObj(o) || typeof o.id !== 'string' || !literal(o.title)) {
            return no(`${where}'s ${type} has a choice the builder can't read`);
          }
          const extraOption = Object.keys(o).filter(
            (k) => k !== 'id' && k !== 'title' && k !== 'description',
          );
          if (extraOption.length > 0) {
            return no(`${where}'s ${type} choices use ${extraOption.join(', ')}`);
          }
          options.push({
            id: o.id,
            title: o.title,
            ...(literal(o.description) ? { description: o.description } : {}),
          });
        }
        field.options = options;
        if (kind === 'checkbox' || kind === 'chips') {
          field.minSelected = intOrUndefined(c['min-selected-items']);
          field.maxSelected = intOrUndefined(c['max-selected-items']);
        }
        if (kind === 'chips' && literal(c.description)) field.description = c.description;
      }
      if (kind === 'date') {
        for (const k of ['min-date', 'max-date'] as const) {
          if (k in c && !(typeof c[k] === 'string' && DAY.test(c[k] as string))) {
            return no(`${where}'s ${type} ${k} is not a YYYY-MM-DD date`);
          }
        }
        if (typeof c['min-date'] === 'string') field.minDate = c['min-date'];
        if (typeof c['max-date'] === 'string') field.maxDate = c['max-date'];
      }
      pushField(field);
    }

    if (!footer) return no(`${where} has no footer`);
    if (!literal(footer.label)) return no(`${where}'s footer label shows data`);
    const action = isObj(footer['on-click-action']) ? footer['on-click-action'] : null;
    if (!action) return no(`${where}'s footer does nothing`);
    const extraAction = Object.keys(action).filter(
      (k) => k !== 'name' && k !== 'next' && k !== 'payload',
    );
    if (extraAction.length > 0) return no(`${where}'s footer uses ${extraAction.join(', ')}`);
    let next: string | null = null;
    if (action.name === 'navigate') {
      const to = isObj(action.next) ? action.next : null;
      if (!to || to.type !== 'screen' || typeof to.name !== 'string') {
        return no(`${where}'s footer goes somewhere other than a screen`);
      }
      next = to.name;
    } else if (
      action.name === 'data_exchange' &&
      isObj(action.payload) &&
      typeof action.payload.__next === 'string'
    ) {
      // Asks the endpoint for the next screen (it reads choice lists)
      next = action.payload.__next;
    } else if (action.name !== 'complete') {
      return no(`${where}'s footer does ${String(action.name)}`);
    }
    screens.push({
      key: newKey('s'),
      id,
      title: typeof raw.title === 'string' ? raw.title : '',
      fields,
      footerLabel: footer.label,
      next,
    });
  }

  const index = new Map(screens.map((s, i) => [s.id, i]));
  for (const [i, s] of screens.entries()) {
    if (s.next !== null && !((index.get(s.next) ?? -1) > i)) {
      return no(`screen ${s.id} goes back or sideways to ${s.next}`);
    }
  }
  const model: FlowModel = { screens };
  const rebuiltDesign = buildFlowJson(model);
  if (
    !sameJson(design.routing_model ?? null, rebuiltDesign.routing_model ?? null) ||
    (design.data_api_version ?? null) !== (rebuiltDesign.data_api_version ?? null)
  ) {
    return no('it routes its screens through the endpoint in its own way');
  }
  // The builder writes every screen's data and every payload itself: a design
  // that passes answers along any other way would change if it were rebuilt
  const rebuilt = buildFlowJson(model).screens as Json[];
  const footerOf = (s: Json) =>
    ((s.layout as Json).children as Json[]).find((c) => c.type === 'Footer') as Json | undefined;
  // A form screen's button payload; a menu's items' payloads
  const payloadOf = (s: Json): unknown => {
    const footer = footerOf(s);
    if (footer) return (footer['on-click-action'] as Json).payload ?? {};
    const nav = ((s.layout as Json).children as Json[]).find((c) => c.type === 'NavigationList');
    const items = nav && Array.isArray(nav['list-items']) ? (nav['list-items'] as Json[]) : [];
    return items.map((i) => (isObj(i['on-click-action']) ? i['on-click-action'].payload : null));
  };
  const dataKeys = (s: Json) => Object.keys(isObj(s.data) ? s.data : {}).sort();
  for (const [i, raw] of rawScreens.entries()) {
    const original = raw as Json;
    const again = rebuilt[i];
    if (!sameJson(dataKeys(original), dataKeys(again))) {
      return no(`screen ${screens[i].id} declares data the builder wouldn't`);
    }
    if (!sameJson(payloadOf(original), payloadOf(again))) {
      return no(`screen ${screens[i].id} passes its answers on in its own way`);
    }
    if ((original.terminal === true) !== (screens[i].next === null && !screens[i].menu)) {
      return no(`screen ${screens[i].id} is marked as the end but goes on, or the other way round`);
    }
  }
  return { ok: true, model };
}

// ── Checking any design against Meta's rules (as the backend's checker) ──

const TEXT_LIMIT: Record<string, number> = {
  TextHeading: 80,
  TextSubheading: 80,
  TextBody: 4096,
  TextCaption: 409,
};
const LABEL_LIMIT: Record<string, number> = {
  ChipsSelector: 80,
  PhotoPicker: 80,
  DocumentPicker: 80,
  TextInput: 20,
  TextArea: 20,
  Dropdown: 20,
  RadioButtonsGroup: 30,
  CheckboxGroup: 30,
  DatePicker: 40,
  OptIn: 120,
  Footer: 35,
};
const OPTION_LIMIT: Record<string, { min: number; max: number }> = {
  Dropdown: { min: 1, max: 200 },
  RadioButtonsGroup: { min: 1, max: 20 },
  CheckboxGroup: { min: 1, max: 20 },
  ChipsSelector: { min: 2, max: 20 },
};
/** The Flow JSON version each newer component needs */
const MIN_VERSION: Record<string, readonly [number, number]> = {
  PhotoPicker: [4, 0],
  DocumentPicker: [4, 0],
  If: [4, 0],
  Switch: [4, 0],
  CalendarPicker: [6, 1],
  NavigationList: [6, 2],
  ChipsSelector: [6, 3],
};
const INPUTS = new Set([
  'PhotoPicker',
  'DocumentPicker',
  'CalendarPicker',
  'ChipsSelector',
  'TextInput',
  'TextArea',
  'Dropdown',
  'RadioButtonsGroup',
  'CheckboxGroup',
  'DatePicker',
  'OptIn',
]);
const FOOTER_ACTIONS = new Set(['navigate', 'complete', 'data_exchange', 'update_data']);
const DATA_REF = /\$\{data\.([A-Za-z0-9_]+)\}/g;
const FORM_REF = /\$\{form\.([A-Za-z0-9_]+)\}/g;
const ONLY_DATA_REF = /^\$\{data\.([A-Za-z0-9_]+)\}$/;

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (isObj(value)) Object.values(value).forEach((v) => strings(v, out));
  return out;
}

/** A layout's components, nested ones too: a Form's children, an If's branches, a Switch's cases */
function walk(list: unknown, out: Json[] = []): Json[] {
  if (!Array.isArray(list)) return out;
  for (const c of list) {
    if (!isObj(c)) continue;
    out.push(c);
    walk(c.children, out);
    walk(c.then, out);
    walk(c.else, out);
    if (isObj(c.cases)) Object.values(c.cases).forEach((v) => walk(v, out));
  }
  return out;
}

function checkOptions(where: string, items: unknown, type: string, problems: string[]): void {
  if (!Array.isArray(items)) {
    problems.push(`${where}: the choices must be a list`);
    return;
  }
  const limit = OPTION_LIMIT[type];
  if (limit && (items.length < limit.min || items.length > limit.max)) {
    problems.push(`${where}: ${items.length} choices (${limit.min} to ${limit.max} allowed)`);
  }
  const ids = new Set<string>();
  items.forEach((item, i) => {
    if (!isObj(item) || typeof item.id !== 'string' || typeof item.title !== 'string') {
      problems.push(`${where}, choice ${i + 1}: needs a text id and title`);
      return;
    }
    if (!item.id) problems.push(`${where}, choice ${i + 1}: empty id`);
    if (ids.has(item.id)) problems.push(`${where}, choice ${i + 1}: id "${item.id}" used twice`);
    ids.add(item.id);
    if (!item.title.trim()) problems.push(`${where}, choice ${i + 1}: empty title`);
    if (item.title.length > OPTION_TITLE_MAX) {
      problems.push(`${where}, choice ${i + 1}: title over ${OPTION_TITLE_MAX} characters`);
    }
    if (typeof item.description === 'string' && item.description.length > OPTION_DESCRIPTION_MAX) {
      problems.push(
        `${where}, choice ${i + 1}: description over ${OPTION_DESCRIPTION_MAX} characters`,
      );
    }
  });
}

/**
 * Problems with any design, by the rules Meta documents (the backend's
 * flow-json-check.ts, and the components the builder adds); empty when none.
 * Meta checks again on upload and has the last word.
 */
export function checkFlowJson(design: unknown): string[] {
  if (!isObj(design)) return ['The design must be a JSON object'];
  const problems: string[] = [];
  if (typeof design.version !== 'string') problems.push('"version" is missing');
  const screens = Array.isArray(design.screens) ? design.screens.filter(isObj) : [];
  if (screens.length === 0) problems.push('There are no screens');
  const ids = screens.map((s) => String(s.id ?? ''));
  const idSet = new Set(ids);
  if (idSet.size !== ids.length) problems.push('Two screens have the same id');

  const usesExchange = strings(design).includes('data_exchange');
  const routing = isObj(design.routing_model) ? design.routing_model : null;
  if (usesExchange) {
    if (design.data_api_version !== '3.0') problems.push('"data_api_version" must be "3.0"');
    if (!routing) problems.push('A flow that asks its endpoint needs a "routing_model"');
  }
  if (routing) {
    const inbound = new Set<string>();
    for (const [from, to] of Object.entries(routing)) {
      if (!idSet.has(from)) problems.push(`routing_model: there is no screen ${from}`);
      if (!Array.isArray(to)) {
        problems.push(`routing_model.${from}: must be a list`);
        continue;
      }
      for (const t of to) {
        if (typeof t !== 'string' || !idSet.has(t)) {
          problems.push(`routing_model.${from}: there is no screen ${String(t)}`);
        }
        if (t === from) problems.push(`routing_model.${from}: goes to itself`);
        inbound.add(String(t));
      }
    }
    for (const id of ids) {
      if (!(id in routing)) problems.push(`routing_model: screen ${id} is missing`);
    }
    if (!ids.some((id) => !inbound.has(id))) problems.push('routing_model: no screen to start at');
  }

  for (const screen of screens) {
    const id = String(screen.id ?? '');
    const where = `Screen ${id}`;
    if (!SCREEN_ID.test(id)) problems.push(`${where}: the id takes letters and _ only`);
    if (id.toUpperCase() === 'SUCCESS') problems.push(`${where}: SUCCESS is reserved`);
    const layout = isObj(screen.layout) ? screen.layout : {};
    if (layout.type !== 'SingleColumnLayout') {
      problems.push(`${where}: the layout must be SingleColumnLayout`);
    }
    const top = Array.isArray(layout.children) ? layout.children.filter(isObj) : [];
    const all = walk(top);
    if (all.length > MAX_COMPONENTS) {
      problems.push(`${where}: more than ${MAX_COMPONENTS} components`);
    }
    // One button on the screen itself (a Form's counts as the screen's); the
    // branches of an If or a Switch each carry their own
    const formChildren = top
      .filter((c) => c.type === 'Form')
      .flatMap((c) => (Array.isArray(c.children) ? c.children.filter(isObj) : []));
    const ownFooters = [...top, ...formChildren].filter((c) => c.type === 'Footer');
    if (ownFooters.length > 1) problems.push(`${where}: more than one Footer`);
    if (screen.terminal === true && !all.some((c) => c.type === 'Footer')) {
      problems.push(`${where}: the last screen needs a Footer`);
    }
    // A rich text block (Flow JSON 5.1): alone on its screen, a Footer aside
    // from 6.3
    if (all.some((c) => c.type === 'RichText')) {
      if (!versionAtLeast(design.version, 5, 1)) {
        problems.push(`${where}: RichText needs Flow JSON 5.1 or later`);
      }
      const others = all.filter((c) => c.type !== 'Footer');
      if (others.length > 1) {
        problems.push(
          `${where}: a RichText must be the only component on its screen (a Footer aside)`,
        );
      }
      if (all.some((c) => c.type === 'Footer') && !versionAtLeast(design.version, 6, 3)) {
        problems.push(`${where}: a RichText beside a Footer needs Flow JSON 6.3 or later`);
      }
    }

    // What one screen may hold (Meta's components reference)
    const countOf = (type: string) => all.filter((c) => c.type === type).length;
    if (countOf('Image') > IMAGES_PER_SCREEN) {
      problems.push(`${where}: ${IMAGES_PER_SCREEN} images at most`);
    }
    if (countOf('PhotoPicker') > 1) problems.push(`${where}: one PhotoPicker at most`);
    if (countOf('DocumentPicker') > 1) problems.push(`${where}: one DocumentPicker at most`);
    if (countOf('PhotoPicker') > 0 && countOf('DocumentPicker') > 0) {
      problems.push(`${where}: a PhotoPicker and a DocumentPicker can't share a screen`);
    }
    if (countOf('NavigationList') > 0) {
      if (countOf('NavigationList') > 2) problems.push(`${where}: two NavigationLists at most`);
      if (all.some((c) => c.type !== 'NavigationList')) {
        problems.push(`${where}: a NavigationList can't share its screen with anything`);
      }
      if (screen.terminal === true) {
        problems.push(`${where}: a NavigationList can't be on the last screen`);
      }
    }

    const declared = isObj(screen.data) ? screen.data : {};
    for (const [name, spec] of Object.entries(declared)) {
      if (!isObj(spec) || !('__example__' in spec)) {
        problems.push(`${where}: data.${name} needs an __example__`);
      }
    }
    const inputNames = new Set(
      all.filter((c) => INPUTS.has(String(c.type))).map((c) => String(c.name ?? '')),
    );
    const refs = new Set<string>();
    for (const s of strings(top)) {
      for (const m of s.matchAll(DATA_REF)) {
        if (!(m[1] in declared)) refs.add(`${where}: \${data.${m[1]}} is not declared`);
      }
      for (const m of s.matchAll(FORM_REF)) {
        if (!inputNames.has(m[1])) refs.add(`${where}: \${form.${m[1]}} is no question on it`);
      }
    }
    problems.push(...refs);

    for (const c of all) {
      const type = String(c.type);
      const cw = `${where}, ${type}${c.name ? ` "${String(c.name)}"` : ''}`;
      const needs = MIN_VERSION[type];
      if (needs && !versionAtLeast(design.version, needs[0], needs[1])) {
        problems.push(`${cw}: needs Flow JSON ${needs[0]}.${needs[1]} or later`);
      }
      if (type === 'Image' && (typeof c.src !== 'string' || !c.src)) {
        problems.push(`${cw}: src (the picture, base64) is required`);
      }
      if (type === 'CalendarPicker') {
        const label = c.label;
        const parts = isObj(label) ? [label['start-date'], label['end-date']] : [label];
        if (parts.some((p) => typeof p !== 'string' || !p.trim())) {
          problems.push(`${cw}: label is required`);
        } else if (parts.some((p) => !ONLY_DATA_REF.test(String(p)) && String(p).length > 40)) {
          problems.push(`${cw}: label over 40 characters`);
        }
      }
      if (type === 'PhotoPicker' || type === 'DocumentPicker') {
        const kind = type === 'PhotoPicker' ? 'photos' : 'documents';
        const min = c[`min-uploaded-${kind}`];
        const max = c[`max-uploaded-${kind}`];
        if (typeof min === 'number' && (min < 0 || min > UPLOADS_MAX)) {
          problems.push(`${cw}: min-uploaded-${kind} must be 0 to ${UPLOADS_MAX}`);
        }
        if (typeof max === 'number' && (max < 1 || max > UPLOADS_MAX)) {
          problems.push(`${cw}: max-uploaded-${kind} must be 1 to ${UPLOADS_MAX}`);
        }
        if (typeof min === 'number' && typeof max === 'number' && min > max) {
          problems.push(`${cw}: min-uploaded-${kind} is more than max`);
        }
      }
      if ((type === 'TextBody' || type === 'TextCaption') && 'markdown' in c) {
        if (typeof c.markdown !== 'boolean') problems.push(`${cw}: markdown must be true or false`);
        else if (c.markdown && !versionAtLeast(design.version, 5, 1)) {
          problems.push(`${cw}: markdown needs Flow JSON 5.1 or later`);
        }
      }
      if (type === 'RichText') {
        const text = c.text;
        const ok =
          (typeof text === 'string' && !!text.trim()) ||
          (Array.isArray(text) && text.length > 0 && text.every((l) => typeof l === 'string'));
        if (!ok) problems.push(`${cw}: text is required (markdown, or a list of lines)`);
      }
      if (type in TEXT_LIMIT) {
        if (typeof c.text !== 'string' || !c.text.trim()) problems.push(`${cw}: text is required`);
        else if (!ONLY_DATA_REF.test(c.text) && c.text.length > TEXT_LIMIT[type]) {
          problems.push(`${cw}: text over ${TEXT_LIMIT[type]} characters`);
        }
      }
      if (type in LABEL_LIMIT) {
        if (typeof c.label !== 'string' || !c.label.trim()) {
          problems.push(`${cw}: label is required`);
        } else if (!ONLY_DATA_REF.test(c.label) && c.label.length > LABEL_LIMIT[type]) {
          problems.push(`${cw}: label over ${LABEL_LIMIT[type]} characters`);
        }
      }
      if (INPUTS.has(type) && (typeof c.name !== 'string' || !c.name)) {
        problems.push(`${cw}: name is required`);
      }
      if (
        typeof c['helper-text'] === 'string' &&
        !ONLY_DATA_REF.test(c['helper-text']) &&
        c['helper-text'].length > HELPER_MAX
      ) {
        problems.push(`${cw}: helper-text over ${HELPER_MAX} characters`);
      }
      if (type in OPTION_LIMIT) {
        const src = c['data-source'];
        if (typeof src === 'string') {
          if (!ONLY_DATA_REF.test(src)) {
            problems.push(`${cw}: data-source must be \${data.x} or a list`);
          }
        } else checkOptions(cw, src, type, problems);
      }
      if (type === 'Footer') {
        const action = isObj(c['on-click-action']) ? c['on-click-action'] : null;
        const name = action ? String(action.name) : '';
        if (!FOOTER_ACTIONS.has(name)) problems.push(`${cw}: unknown action ${name || '(none)'}`);
        if (screen.terminal === true && name === 'navigate') {
          problems.push(`${cw}: the last screen can't go on to another`);
        }
        if (name === 'navigate') {
          const next = action && isObj(action.next) ? String(action.next.name ?? '') : '';
          if (!idSet.has(next)) {
            problems.push(`${cw}: goes to ${next || 'nothing'}, which isn't a screen`);
          }
        }
      }
    }
  }
  return problems;
}

// ── Meta's own report, by screen ──

export interface MetaProblem {
  message: string;
  /** Meta's code for it, e.g. INVALID_PROPERTY_VALUE */
  kind: string | null;
  /** Where in the design, in words: `TextInput "name" › label` */
  where: string | null;
  /** In the JSON as uploaded (the editor's text, once uploaded from here) */
  line: number | null;
  column: number | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Where a pointer's path (`screens[0].layout.children[2].label`) lands, in
 * words: the component it is in and the property after it.
 */
function describePath(path: string, design: unknown): string | null {
  const m = /^screens\[(\d+)\](.*)$/.exec(path);
  if (!m || !isObj(design) || !Array.isArray(design.screens)) return path || null;
  const steps = Array.from(m[2].matchAll(/\.([^.[\]]+)|\[(\d+)\]/g)).map((x) =>
    x[1] !== undefined ? x[1] : Number(x[2]),
  );
  let node: unknown = design.screens[Number(m[1])];
  let component: Json | null = null;
  let after: string[] = [];
  let lastKey = '';
  for (const step of steps) {
    if (typeof step === 'number') {
      node = Array.isArray(node) ? node[step] : undefined;
    } else {
      node = isObj(node) ? node[step] : undefined;
      lastKey = step;
    }
    if (isObj(node) && typeof node.type === 'string' && !['layout', 'next'].includes(lastKey)) {
      component = node;
      after = [];
    } else if (typeof step === 'string') after.push(step);
  }
  if (!component) return after.length > 0 ? after.join(' › ') : null;
  const named = component.name ?? component.label;
  const what = `${String(component.type)}${typeof named === 'string' ? ` "${named}"` : ''}`;
  return after.length > 0 ? `${what} › ${after.join(' › ')}` : what;
}

/**
 * Meta's validation errors grouped by the screen they are about (a pointer's
 * path names `screens[i]`), in the design's screen order; problems with the
 * design as a whole come last, under a null screen.
 */
export function metaProblemsByScreen(
  errors: unknown,
  design: unknown,
): Array<{ screen: string | null; problems: MetaProblem[] }> {
  const list = Array.isArray(errors) ? errors.filter(isObj) : [];
  const ids =
    isObj(design) && Array.isArray(design.screens)
      ? design.screens.map((s) => (isObj(s) ? String(s.id ?? '') : ''))
      : [];
  const groups = new Map<number | null, MetaProblem[]>();
  for (const e of list) {
    const pointers = Array.isArray(e.pointers) ? e.pointers.filter(isObj) : [];
    const path = typeof pointers[0]?.path === 'string' ? pointers[0].path : '';
    const m = /screens\[(\d+)\]/.exec(`${path} ${String(e.message ?? '')}`);
    const index = m ? Number(m[1]) : null;
    const problem: MetaProblem = {
      message: String(e.message ?? e.error ?? 'Meta reported a problem'),
      kind: typeof e.error === 'string' ? e.error : null,
      where: path ? describePath(path, design) : null,
      line: num(e.line_start) ?? num(pointers[0]?.line_start),
      column: num(e.column_start) ?? num(pointers[0]?.column_start),
    };
    groups.set(index, [...(groups.get(index) ?? []), problem]);
  }
  return Array.from(groups.entries())
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a - b))
    .map(([index, problems]) => ({
      screen: index === null ? null : ids[index] || `Screen ${index + 1}`,
      problems,
    }));
}

/** JSON typed into the editor, read: the value, or why it isn't JSON. */
export function readDesignText(
  text: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'That is not valid JSON' };
  }
}

/** A design as the editor shows it, and as the backend uploads it (lines then match Meta's) */
export const designText = (design: unknown): string => JSON.stringify(design, null, 2);

/**
 * The answers a component on this screen may be shown on: a dropdown, single
 * choice or opt-in carried into the screen or asked above it on the screen.
 */
export function conditionSources(
  model: FlowModel,
  screenKey: string,
  fieldKey: string,
): FlowField[] {
  const screen = model.screens.find((s) => s.key === screenKey);
  if (!screen) return [];
  const at = screen.fields.findIndex((f) => f.key === fieldKey);
  const before = [
    ...(carriedAnswers(model).carried.get(screen.id) ?? []),
    ...screen.fields.slice(0, Math.max(0, at)).filter(isInput),
  ];
  return before.filter((f) => CONDITION_SOURCE_KINDS.has(f.kind) && f.name && !f.listKey);
}

/** A new menu for a screen, its answer name unlike any in `taken` */
export function newMenu(taken: ReadonlySet<string>): FlowMenu {
  return {
    name: nameFromLabel('menu choice', taken),
    items: [{ key: newKey('m'), id: 'first', title: 'First item', next: '' }],
  };
}
