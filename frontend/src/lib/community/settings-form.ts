import type { CommunitySettings } from '@/types/community-admin';

/**
 * The community feed's Settings while they're being changed
 * (docs/community-feed/PLAN.md 6.9): a number can be empty until it's typed.
 * The limits are the API's own (backend src/community/settings.ts), which
 * checks them again. Here they say what's wrong in plain words.
 */

type Loose<T> = {
  [K in keyof T]: T[K] extends number
    ? T[K] | number | null
    : T[K] extends string[]
      ? string[]
      : T[K] extends object
        ? Loose<T[K]>
        : T[K];
};
export type SettingsForm = Loose<CommunitySettings>;

/** The shortest and longest each text can be */
export const TEXT_LIMITS = {
  'page.heading': [1, 90],
  'page.intro': [1, 240],
  'page.seoTitle': [1, 70],
  'page.seoDescription': [1, 200],
  'page.offMessage': [1, 300],
  'publisher.name': [2, 60],
  'publisher.line': [0, 80],
  'safety.message': [1, 160],
} as const satisfies Record<string, readonly [min: number, max: number]>;
export type TextPath = keyof typeof TEXT_LIMITS;

/** The least and most each number can be */
export const NUMBER_LIMITS = {
  'feed.cardEvery': [3, 20],
  'posting.maxMedia': [1, 20],
  'posting.maxText': [500, 20_000],
  'posting.duplicateDays': [0, 180],
  'endDates.openDays': [1, 365],
  'endDates.archiveDays': [0, 365],
  'scheduling.gapMinutes': [1, 720],
  'scheduling.lateHours': [1, 72],
  'safety.hideAfterReports': [0, 50],
  'seo.minWords': [0, 500],
  'trash.days': [1, 365],
} as const satisfies Record<string, readonly [least: number, most: number]>;
export type NumberPath = keyof typeof NUMBER_LIMITS;

/** Numbers that only matter while a switch is on. While it's off they're hidden, so not checked. */
const ONLY_WHILE: Partial<Record<NumberPath, (form: SettingsForm) => boolean>> = {
  'feed.cardEvery': (form) => form.feed.cards,
  // Missing from an older API: closed posts do move
  'endDates.archiveDays': (form) => form.endDates.autoArchive !== false,
};

/** Whether a number is on the page now */
export const numberShown = (form: SettingsForm, path: NumberPath): boolean =>
  ONLY_WHILE[path]?.(form) ?? true;

export const LIST_LIMITS = {
  labels: { items: 30, length: 30 },
  sources: { items: 100, length: 80 },
} as const;

/** A setting by its path: "page.heading" */
export function valueAt(form: SettingsForm, path: string): unknown {
  const [section, name] = path.split('.') as [keyof SettingsForm, string];
  return (form[section] as Record<string, unknown>)[name];
}

/** What's wrong with each setting, by its path. Empty: they can be saved. */
export function settingsProblems(form: SettingsForm): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const [path, [min, max]] of Object.entries(TEXT_LIMITS)) {
    const { length } = String(valueAt(form, path)).trim();
    if (length < min) {
      problems[path] = length === 0 ? 'Write something here.' : `Use at least ${min} characters.`;
    } else if (length > max) problems[path] = `Use up to ${max} characters.`;
  }
  for (const [path, [least, most]] of Object.entries(NUMBER_LIMITS)) {
    if (!numberShown(form, path as NumberPath)) continue;
    if (!numberFits(form, path as NumberPath)) {
      problems[path] =
        `Choose a number from ${least.toLocaleString('en-IN')} to ${most.toLocaleString('en-IN')}.`;
    }
  }
  if (!(form.scheduling.from < form.scheduling.to)) {
    problems['scheduling.to'] = 'Posting hours must end after they start.';
  }
  return problems;
}

function numberFits(form: SettingsForm, path: NumberPath): boolean {
  const [least, most] = NUMBER_LIMITS[path];
  const value = valueAt(form, path) as number | null;
  return value !== null && value >= least && value <= most;
}

/**
 * The settings to save. A hidden number that isn't right keeps its saved
 * value: nobody can see it to fix it, and it only matters once it's shown.
 */
export function settingsToSave(form: SettingsForm, saved: CommunitySettings): CommunitySettings {
  const next = Object.fromEntries(
    Object.entries(form).map(([section, values]) => [section, { ...values }]),
  ) as Record<string, Record<string, unknown>>;
  for (const path of Object.keys(NUMBER_LIMITS) as NumberPath[]) {
    if (numberShown(form, path) || numberFits(form, path)) continue;
    const [section, name] = path.split('.');
    next[section][name] = valueAt(saved, path);
  }
  return next as unknown as CommunitySettings;
}

/** The same settings, as they'd be saved */
export function sameSettings(a: SettingsForm, b: SettingsForm): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The API's own complaints ("settings.page.heading"), by path */
export function serverProblems(details: unknown): Record<string, string> {
  if (!Array.isArray(details)) return {};
  return Object.fromEntries(
    details.flatMap((issue: { field?: unknown; message?: unknown } | null) =>
      typeof issue?.field === 'string' && typeof issue.message === 'string'
        ? [
            [
              // A list's complaint is about one of its items
              issue.field
                .replace(/^settings\./, '')
                .split('.')
                .slice(0, 2)
                .join('.'),
              issue.message,
            ],
          ]
        : [],
    ),
  );
}
